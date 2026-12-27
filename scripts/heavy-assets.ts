// Os arquivos pesados da partida em 3D, no build do site: versão no endereço e gzip nos binários que ainda encolhem.
// A Vercel só comprime sozinha os tipos da lista dela (texto, JSON, fontes, WASM), e .bin, .glb e .hdr não estão lá.
// public/ não muda: scripts e testes continuam lendo os arquivos abertos. O jogo abre os dois jeitos (assetBytes, src/v3/assets.ts).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ASSET_ROOTS, assetGroup, REMOTE_ROOTS } from '../src/v3/assetGroups.ts';

/** Mudou o jeito de empacotar: suba o número, e todo endereço muda junto. */
const FORMAT = 'gz1';
const BINARY = /\.(bin|glb|hdr)$/;

function filesIn(root: string): string[] {
  return ASSET_ROOTS.filter((dir) => existsSync(join(root, dir)))
    .flatMap((dir) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' }).map((file) => join(dir, file).replaceAll('\\', '/')))
    .filter((path) => statSync(join(root, path)).isFile())
    .sort();
}

/** Versão de cada grupo, tirada do nome e do conteúdo dos arquivos dele. */
export function assetVersions(root: string): Record<string, string> {
  const groups = new Map<string, ReturnType<typeof createHash>>();
  for (const path of filesIn(root)) {
    const group = assetGroup(path);
    let hash = groups.get(group);
    if (!hash) groups.set(group, (hash = createHash('sha256').update(FORMAT)));
    hash.update(`\0${path}\0`).update(readFileSync(join(root, path)));
  }
  return Object.fromEntries([...groups].map(([group, hash]) => [group, hash.digest('hex').slice(0, 10)]));
}

/**
 * Endereço público do bucket do R2 com maps3d/, models/, textures/ e audio/. Quem o abastece é scripts/sync-r2-assets.ts.
 * O domínio próprio está ativo no bucket. O r2.dev (https://pub-3ab0edd673bf468d9c1d5202f725669d.r2.dev) continua
 * funcionando como alternativa: basta apontar VITE_R2_ASSETS_URL para ele. O connect-src do vercel.json libera os dois.
 */
export const R2_URL = 'https://assets.roadtomajor.com.br';

/** De onde o site baixa mapas, modelos, texturas e sons. VITE_R2_ASSETS_URL troca o bucket; vazia, volta para a própria origem (''). */
export const remoteHost = (override: string | undefined): string => (override ?? R2_URL).trim().replace(/\/+$/, '');

/** Tamanho de cada arquivo que vem do R2, por caminho. É o de public/, aberto: o download é menor, e a barra de carga só precisa da ordem de grandeza. */
export const remoteSizes = (root: string): Record<string, number> =>
  Object.fromEntries(filesIn(root).filter((path) => REMOTE_ROOTS.some((dir) => path.startsWith(`${dir}/`))).map((path) => [path, statSync(join(root, path)).size]));

/** Tira do site pronto o que vem do R2. Só do build: public/ continua inteiro. */
export function dropRemote(root: string): void {
  for (const dir of REMOTE_ROOTS) rmSync(join(root, dir), { recursive: true, force: true });
}

/** O arquivo como deve ser servido: em gzip, se for binário ainda aberto e perder pelo menos 10%. Senão, o mesmo `raw`. */
export function packed(path: string, raw: Uint8Array, gzip: (data: Uint8Array) => Uint8Array = (data) => gzipSync(data, { level: 9 })): Uint8Array {
  if (!BINARY.test(path) || (raw[0] === 0x1f && raw[1] === 0x8b)) return raw;
  const small = gzip(raw);
  return small.length > raw.length * 0.9 ? raw : small;
}

/** Comprime no lugar o que perde pelo menos 10%. Devolve os bytes de antes e de depois dos arquivos que mudaram. */
export function packAssets(root: string): { files: number; before: number; after: number } {
  const sum = { files: 0, before: 0, after: 0 };
  for (const path of filesIn(root)) {
    if (!BINARY.test(path)) continue;
    const raw = readFileSync(join(root, path));
    const small = packed(path, raw);
    if (small === raw) continue;
    writeFileSync(join(root, path), small);
    sum.files++;
    sum.before += raw.length;
    sum.after += small.length;
  }
  return sum;
}
