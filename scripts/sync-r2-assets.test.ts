import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REMOTE_ROOTS } from '../src/v3/assetGroups.ts';
import { BUCKET, contentType, credentials, forUpload, parseArgs, sync, uploadHeaders } from './sync-r2-assets.ts';

const mesh = Buffer.from('malha '.repeat(4_000)), noise = randomBytes(5_000), zipped = gzipSync(mesh);

describe('o que vai para o R2', () => {
  it('binário que já é gzip não é comprimido de novo', () => {
    expect(forUpload('maps3d/de_train_dress.bin', zipped)).toBe(zipped);
  });

  it('binário que encolhe pelo menos 10% vira gzip, e abre igual', () => {
    for (const path of ['maps3d/a.bin', 'models/a.glb', 'models/a.hdr']) {
      const data = forUpload(path, mesh);
      expect([data[0], data[1]]).toEqual([0x1f, 0x8b]);
      expect(gunzipSync(data).equals(mesh)).toBe(true);
    }
  });

  it('binário que não encolhe fica como está', () => {
    expect(forUpload('models/a.glb', noise)).toBe(noise);
  });

  it('json, webp, png, ogg e mp3 nunca são comprimidos', () => {
    for (const path of ['maps3d/a.json', 'models/a.webp', 'models/a.png', 'textures/pbr/a/diff.webp', 'audio/sfx/a.ogg', 'audio/sfx/a.mp3']) expect(forUpload(path, mesh)).toBe(mesh);
  });

  it('o .hdr do céu vai em gzip, como no build: o jogo o abre por assetBytes', () => {
    const data = forUpload('textures/sky/dust2_1k.hdr', mesh);
    expect([data[0], data[1]]).toEqual([0x1f, 0x8b]);
  });

  it('todo arquivo de public/ que vai para o R2 tem Content-Type, inclusive texturas e o mp3 do Safari', () => {
    const files = REMOTE_ROOTS.flatMap((dir) => readdirSync(join('public', dir), { recursive: true, encoding: 'utf8' }).map((file) => join(dir, file)))
      .filter((key) => statSync(join('public', key)).isFile() && !key.split(sep).some((part) => part.startsWith('.')));
    expect(REMOTE_ROOTS).toContain('textures');
    expect(files.some((key) => key.endsWith('.hdr'))).toBe(true);
    expect(files.filter((key) => key.endsWith('.mp3')).length).toBe(files.filter((key) => key.endsWith('.ogg')).length);
    for (const key of files) expect(contentType(key)).toBeTruthy();
  });

  it('Content-Type por extensão, sem Content-Encoding; extensão nova é erro', () => {
    expect(['a.bin', 'a.glb', 'a.json', 'a.webp', 'a.png', 'a.ogg', 'a.mp3', 'a.hdr', 'CREDITS.txt', 'README.md'].map(contentType)).toEqual(['application/octet-stream', 'model/gltf-binary', 'application/json', 'image/webp', 'image/png', 'audio/ogg', 'audio/mpeg', 'application/octet-stream', 'text/plain; charset=utf-8', 'text/markdown; charset=utf-8']);
    expect(uploadHeaders('a.bin')).toEqual({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' });
    expect(() => contentType('a.ktx2')).toThrow('a.ktx2');
  });
});

it('argumento mal escrito não vira envio, e o --dry-run que o npm engole vale', () => {
  expect(() => parseArgs(['--dryrun'], {})).toThrow('--dryrun');
  expect(parseArgs([], { npm_config_dry_run: 'true' })).toEqual({ dryRun: true, prune: false });
  expect(parseArgs(['--prune'], {})).toEqual({ dryRun: false, prune: true });
});

it('credenciais: nenhuma é null, pela metade é erro', () => {
  expect(credentials({})).toBeNull();
  expect(() => credentials({ R2_ACCESS_KEY_ID: 'a' })).toThrow('CLOUDFLARE_ACCOUNT_ID, R2_SECRET_ACCESS_KEY');
});

describe('envio, contra um bucket de mentira', () => {
  const root = mkdtempSync(join(tmpdir(), 'r2-test-'));
  const objects = new Map<string, { data: Buffer; headers: IncomingHttpHeaders }>();
  const writes: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://r2'), key = decodeURIComponent(url.pathname).slice(BUCKET.length + 2);
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => {
      if (!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')) return void res.writeHead(403).end();
      if (req.method === 'GET') {
        // Uma chave por página, para a listagem precisar seguir o token.
        const keys = [...objects.keys()].filter((k) => k.startsWith(url.searchParams.get('prefix')!)).sort(), at = Number(url.searchParams.get('continuation-token') ?? 0);
        return void res.end(`${keys[at] ? `<Key>${keys[at]}</Key>` : ''}${at + 1 < keys.length ? `<NextContinuationToken>${at + 1}</NextContinuationToken>` : ''}`);
      }
      if (req.method !== 'HEAD') writes.push(`${req.method} ${key}`);
      if (req.method === 'PUT') objects.set(key, { data: Buffer.concat(chunks), headers: req.headers });
      if (req.method === 'DELETE') return void res.writeHead(objects.delete(key) ? 204 : 404).end();
      const object = objects.get(key);
      if (!object) return void res.writeHead(404).end();
      const { 'content-type': type, 'cache-control': cache, 'content-encoding': encoding } = object.headers;
      res.writeHead(200, { etag: `"${createHash('md5').update(object.data).digest('hex')}"`, 'content-type': type, 'cache-control': cache, ...(encoding && { 'content-encoding': encoding }) }).end();
    });
  });
  const run = (options: { dryRun?: boolean; prune?: boolean } = {}) =>
    sync({ root, creds: { accessKeyId: 'a', secretAccessKey: 'b', endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }, dryRun: false, prune: false, log: () => {}, ...options });

  beforeAll(async () => {
    for (const [path, data] of [['maps3d/a.bin', mesh], ['maps3d/a_dress.bin', zipped], ['models/props/b.glb', noise], ['models/c.json', '{}'], ['textures/sky/e.hdr', mesh], ['textures/pbr/f/diff.webp', mesh], ['audio/sfx/d.ogg', mesh], ['audio/sfx/d.mp3', mesh]] as const) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), data);
    }
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  });
  afterAll(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  beforeEach(() => void (writes.length = 0));

  it('--dry-run não envia nada; o envio põe tudo na chave certa, sem Content-Encoding, e não mexe em public/', async () => {
    expect((await run({ dryRun: true })).changed).toHaveLength(8);
    expect(writes).toEqual([]);
    await run();
    expect([...objects.keys()].sort()).toEqual(['audio/sfx/d.mp3', 'audio/sfx/d.ogg', 'maps3d/a.bin', 'maps3d/a_dress.bin', 'models/c.json', 'models/props/b.glb', 'textures/pbr/f/diff.webp', 'textures/sky/e.hdr']);
    expect(gunzipSync(objects.get('textures/sky/e.hdr')!.data).equals(mesh)).toBe(true);
    expect(objects.get('textures/pbr/f/diff.webp')!.data.equals(mesh)).toBe(true);
    expect(objects.get('audio/sfx/d.mp3')!.headers['content-type']).toBe('audio/mpeg');
    expect(gunzipSync(objects.get('maps3d/a.bin')!.data).equals(mesh)).toBe(true);
    expect(objects.get('models/props/b.glb')!.data.equals(noise)).toBe(true);
    expect(objects.get('audio/sfx/d.ogg')!.data.equals(mesh)).toBe(true);
    expect(objects.get('audio/sfx/d.ogg')!.headers['content-type']).toBe('audio/ogg');
    for (const { headers } of objects.values()) expect(headers).not.toHaveProperty('content-encoding');
    expect(readFileSync(join(root, 'maps3d/a.bin')).equals(mesh)).toBe(true);
  });

  it('pula o que já está igual e reenvia o que mudou ou está com cabeçalho errado', async () => {
    await run();
    writes.length = 0;
    expect((await run()).changed).toEqual([]);
    objects.get('maps3d/a_dress.bin')!.headers['content-encoding'] = 'gzip';
    objects.get('models/c.json')!.data = Buffer.from('velho');
    await run();
    expect(writes.sort()).toEqual(['PUT maps3d/a_dress.bin', 'PUT models/c.json']);
  });

  it('avisa do que sobra no bucket e só apaga com --prune, sem sair das pastas do jogo', async () => {
    await run();
    for (const key of ['maps3d/velho.bin', 'models/velho.glb', 'textures/velho.webp', 'audio/velho.ogg', 'outra/coisa.txt']) objects.set(key, { data: noise, headers: {} });
    writes.length = 0;
    expect((await run()).orphans).toEqual(['maps3d/velho.bin', 'models/velho.glb', 'textures/velho.webp', 'audio/velho.ogg']);
    await run({ dryRun: true, prune: true });
    expect(writes).toEqual([]);
    await run({ prune: true });
    expect(writes.sort()).toEqual(['DELETE audio/velho.ogg', 'DELETE maps3d/velho.bin', 'DELETE models/velho.glb', 'DELETE textures/velho.webp']);
    expect(objects.has('outra/coisa.txt')).toBe(true);
  });

  it('sem credenciais, só --dry-run', async () => {
    await expect(sync({ root, creds: null, dryRun: false, prune: false })).rejects.toThrow('R2_ACCESS_KEY_ID');
  });
});
