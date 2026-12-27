// Os arquivos pesados da partida em 3D, no build do site: versão no endereço e gzip nos binários que ainda encolhem.
// A Vercel só comprime sozinha os tipos da lista dela (texto, JSON, fontes, WASM), e .bin, .glb e .hdr não estão lá.
// public/ não muda: scripts e testes continuam lendo os arquivos abertos. O jogo abre os dois jeitos (assetBytes, src/v3/assets.ts).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ASSET_ROOTS, assetGroup } from '../src/v3/assetGroups.ts';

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

/** Comprime no lugar o que perde pelo menos 10%. Devolve os bytes de antes e de depois dos arquivos que mudaram. */
export function packAssets(root: string): { files: number; before: number; after: number } {
  const sum = { files: 0, before: 0, after: 0 };
  for (const path of filesIn(root)) {
    if (!BINARY.test(path)) continue;
    const raw = readFileSync(join(root, path));
    if (raw[0] === 0x1f && raw[1] === 0x8b) continue;
    const small = gzipSync(raw, { level: 9 });
    if (small.length > raw.length * 0.9) continue;
    writeFileSync(join(root, path), small);
    sum.files++;
    sum.before += raw.length;
    sum.after += small.length;
  }
  return sum;
}
