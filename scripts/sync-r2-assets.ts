// Deixa o bucket do R2 igual a public/maps3d, public/models, public/textures e public/audio. O site baixa essas pastas de lá, e não da Vercel.
// Uso: npm run r2:sync -- [--dry-run] [--prune]
//   --dry-run  só mostra o que subiria. Sem credenciais, compara pelo endereço público.
//   --prune    apaga do bucket o que não existe mais em public/. Só depois do deploy: o site no ar ainda pode pedir o arquivo.
// Credenciais, só no ambiente: CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID e R2_SECRET_ACCESS_KEY.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AwsClient } from 'aws4fetch';
import { gzip } from 'pako';
import { REMOTE_ROOTS } from '../src/v3/assetGroups.ts';
import { packed, R2_URL } from './heavy-assets.ts';

export const BUCKET = 'road-to-major-assets';
const CACHE = 'public, max-age=31536000, immutable';
const TYPES: Record<string, string> = {
  '.bin': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ogg': 'audio/ogg',
  /** Par de cada .ogg para Safari e iOS, que não abrem Vorbis em decodeAudioData. */
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export function contentType(path: string): string {
  const type = TYPES[extname(path)];
  if (!type) throw new Error(`Sem Content-Type para ${path}: acrescente a extensão em scripts/sync-r2-assets.ts.`);
  return type;
}

/** Nunca leva Content-Encoding: o jogo descomprime na mão, e quebraria se o navegador já tivesse descomprimido. */
export const uploadHeaders = (path: string): Record<string, string> => ({ 'Content-Type': contentType(path), 'Cache-Control': CACHE });

/** O gzip do Node muda de bytes conforme a versão dele. O pako é o zlib original em qualquer máquina, e o ETag só muda se o arquivo mudar. */
export const forUpload = (path: string, raw: Uint8Array): Uint8Array => packed(path, raw, (data) => gzip(data, { level: 9 }));

export interface Upload { key: string; file: string; before: number; after: number; md5: string }

/** Monta em `out` o que vai para o bucket. `root` (public/) não é tocado. */
export function prepare(root: string, out: string): Upload[] {
  return REMOTE_ROOTS.flatMap((dir) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).map((file) => join(dir, file).replaceAll('\\', '/')))
    .filter((key) => !key.split('/').some((part) => part.startsWith('.')) && statSync(join(root, key)).isFile())
    .sort()
    .map((key) => {
      contentType(key);
      const raw = readFileSync(join(root, key)), data = forUpload(key, raw), file = join(out, key);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
      return { key, file, before: raw.length, after: data.length, md5: createHash('md5').update(data).digest('hex') };
    });
}

export interface Credentials { accessKeyId: string; secretAccessKey: string; endpoint: string }

/** null se não há nenhuma; erro se faltar só uma parte. */
export function credentials(env: Record<string, string | undefined>): Credentials | null {
  const names = ['CLOUDFLARE_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'];
  if (!env.R2_ACCESS_KEY_ID && !env.R2_SECRET_ACCESS_KEY) return null;
  const missing = names.filter((name) => !env[name]);
  if (missing.length) throw new Error(`Falta no ambiente: ${missing.join(', ')}.`);
  return { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY!, endpoint: `https://${env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com` };
}

async function each<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
  }));
}

const unescapeXml = (text: string) => text.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" })[name]!);
const etagOf = (res: Response) => (res.headers.get('etag') ?? '').replace(/^W\//, '').replaceAll('"', '');

export interface Options { root: string; creds: Credentials | null; dryRun: boolean; prune: boolean; log?: (line: string) => void; publicUrl?: string }
export interface Result { files: Upload[]; changed: string[]; orphans: string[] | null }

export async function sync({ root, creds, dryRun, prune, log = console.log, publicUrl = R2_URL }: Options): Promise<Result> {
  if (!creds && (!dryRun || prune)) throw new Error('Defina CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID e R2_SECRET_ACCESS_KEY. Sem elas, só --dry-run.');
  const aws = creds && new AwsClient({ accessKeyId: creds.accessKeyId, secretAccessKey: creds.secretAccessKey, service: 's3', region: 'auto' });
  const base = creds ? `${creds.endpoint}/${BUCKET}` : publicUrl;
  const call = async (method: string, path: string, init: { headers?: Record<string, string>; body?: Uint8Array<ArrayBuffer> } = {}, ok = [200]) => {
    const res = await (aws ? aws.fetch(`${base}${path}`, { method, ...init }) : fetch(`${base}${path}`, { method, ...init }));
    if (!ok.includes(res.status)) throw new Error(`${method} ${path || '/'}: o R2 respondeu ${res.status}. ${(await res.text()).slice(0, 300)}`);
    return res;
  };
  const urlOf = (key: string) => `/${key.split('/').map(encodeURIComponent).join('/')}`;

  const out = mkdtempSync(join(tmpdir(), 'r2-sync-'));
  try {
    const files = prepare(root, out);
    const changed: { upload: Upload; why: string }[] = [];
    await each(files, async (upload) => {
      const res = await call('HEAD', urlOf(upload.key), { headers: { 'Accept-Encoding': 'identity' } }, [200, 404]);
      const wrong = Object.entries(uploadHeaders(upload.key)).some(([name, value]) => res.headers.get(name) !== value) || res.headers.has('content-encoding');
      const why = res.status === 404 ? 'novo' : etagOf(res) !== upload.md5 ? 'mudou' : wrong ? 'cabeçalho errado' : '';
      if (why) changed.push({ upload, why });
    });
    changed.sort((a, b) => (a.upload.key < b.upload.key ? -1 : 1));

    for (const { upload, why } of changed) log(`${dryRun ? 'subiria' : 'sobe'} ${upload.key} (${why}) ${bytes(upload.before)} -> ${bytes(upload.after)}`);
    if (!dryRun) await each(changed, async ({ upload }) => {
      const res = await call('PUT', urlOf(upload.key), { headers: uploadHeaders(upload.key), body: new Uint8Array(readFileSync(upload.file)) });
      if (etagOf(res) !== upload.md5) throw new Error(`${upload.key} chegou diferente ao R2. Rode de novo.`);
    });

    for (const dir of REMOTE_ROOTS) log(total(dir, files.filter(({ key }) => key.startsWith(`${dir}/`))));
    log(total('total', files));
    log(`${changed.length} ${dryRun ? 'subiriam' : 'enviados'}, ${files.length - changed.length} já iguais no bucket`);

    if (!creds) {
      log('Objetos sobrando no bucket: não conferido, porque listar exige credenciais.');
      return { files, changed: changed.map(({ upload }) => upload.key), orphans: null };
    }
    const known = new Set(files.map(({ key }) => key)), orphans: string[] = [];
    for (const dir of REMOTE_ROOTS) {
      for (let token: string | undefined = ''; token !== undefined;) {
        const query = new URLSearchParams({ 'list-type': '2', prefix: `${dir}/`, ...(token ? { 'continuation-token': token } : {}) });
        const xml: string = await (await call('GET', `?${query}`)).text();
        orphans.push(...[...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => unescapeXml(m[1])).filter((key) => !known.has(key)));
        const next: string | undefined = /<NextContinuationToken>([^<]*)</.exec(xml)?.[1];
        token = next && unescapeXml(next);
      }
    }
    for (const key of orphans) log(`sobrando no bucket: ${key}${prune ? (dryRun ? ' (seria apagado)' : ' (apagado)') : ''}`);
    if (orphans.length && !prune) log('Nada foi apagado. Depois do deploy, --prune apaga.');
    if (prune && !dryRun) await each(orphans, async (key) => void (await call('DELETE', urlOf(key), {}, [200, 204])));
    return { files, changed: changed.map(({ upload }) => upload.key), orphans };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const bytes = (n: number) => n.toLocaleString('pt-BR');
const total = (name: string, files: Upload[]) =>
  `${name}: ${files.length} arquivos, ${bytes(files.reduce((sum, f) => sum + f.before, 0))} -> ${bytes(files.reduce((sum, f) => sum + f.after, 0))} bytes`;

/** Argumento desconhecido é erro: um --dryrun mal escrito não pode virar envio. */
export function parseArgs(args: string[], env: Record<string, string | undefined>): { dryRun: boolean; prune: boolean } {
  const unknown = args.filter((arg) => arg !== '--dry-run' && arg !== '--prune');
  if (unknown.length) throw new Error(`Não conheço ${unknown.join(' ')}. Uso: npm run r2:sync -- [--dry-run] [--prune]`);
  // `npm run r2:sync --dry-run`, sem o "--", não chega aqui como argumento: o npm fica com ele.
  return { dryRun: args.includes('--dry-run') || env.npm_config_dry_run === 'true', prune: args.includes('--prune') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await sync({ root: fileURLToPath(new URL('../public', import.meta.url)), creds: credentials(process.env), ...parseArgs(process.argv.slice(2), process.env) });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
