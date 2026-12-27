/**
 * Junta o motor da sala num arquivo só, server/room-engine.js. A Vercel transpila as funções arquivo por arquivo e o motor importa
 * com `.ts`: solto, ele não carrega lá. O arquivo gerado vai no commit, e server/room-engine.test.ts acusa quando ele fica velho.
 * Uso: node scripts/build-room-engine.ts
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import type { Rolldown } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
export const ROOM_ENGINE = `${root}server/room-engine.js`;

export async function roomEngineCode(): Promise<string> {
  const out = await build({
    root, configFile: false, logLevel: 'error', publicDir: false,
    build: { ssr: 'src/v3/engine/career/room/host.ts', write: false, minify: true, target: 'node22', rolldownOptions: { output: { codeSplitting: false } } },
    ssr: { noExternal: true },
  }) as Rolldown.RolldownOutput;
  if (out.output.length !== 1) throw new Error(`Esperava um arquivo só, saíram ${out.output.length}.`);
  return `// Gerado por scripts/build-room-engine.ts. Não edite: mude src/v3/engine/career/room e gere de novo.\n${out.output[0].code}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = await roomEngineCode();
  writeFileSync(ROOM_ENGINE, code);
  console.log(`server/room-engine.js: ${Math.round(code.length / 1024)} KB`);
}
