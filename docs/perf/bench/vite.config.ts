// Build de produção só para medir: não entra no build do jogo. BENCH_SRC aponta para outra árvore (comparar commits).
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));
const tree = process.env.BENCH_SRC ?? resolve(here, '../../..');
export default defineConfig({
  root: here,
  publicDir: resolve(tree, 'public'),
  plugins: [react()],
  resolve: { alias: { '@game': resolve(tree, 'src') }, dedupe: ['three', 'react', 'react-dom'] },
  define: { __RTM_BUILD__: JSON.stringify({ sha: 'bench', alpha: false }) },
  // Sem minificar: o perfil de CPU sai com os nomes das funções.
  build: { outDir: process.env.BENCH_OUT ?? '/tmp/perf3d/dist', emptyOutDir: true, minify: false, reportCompressedSize: false },
});
