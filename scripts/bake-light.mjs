// Assa a luz global dos mapas (atlas de luz e grade) na GPU, num Chromium sem janela.
//   node scripts/bake-light.mjs --maps de_dust2,de_mirage [--port 5433] [--spp 256] [--q 'sky=1&density=16']
// Precisa do vite rodando na porta, do playwright-core e de um Chromium ou do Chrome.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const o = { maps: 'de_dust2', port: 5433, spp: 256, q: '', out: new URL('../public/maps3d/', import.meta.url).pathname, ...args };
const load = (from) => { try { return createRequire(from)('playwright-core'); } catch { return null; } };
const playwright = load(import.meta.url) ?? load(`${process.env.HOME}/node_modules/`);
if (!playwright) throw new Error('playwright-core não encontrado');
// O Chromium do Playwright, ou o Chrome instalado quando ele não está no cache.
const exe = execSync('ls -d ~/Library/Caches/ms-playwright/chromium-*/*/*.app/Contents/MacOS/* 2>/dev/null | sort | tail -1').toString().trim() || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await playwright.chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', '--enable-features=WebGPU', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
try {
  for (const map of o.maps.split(',')) {
    const page = await browser.newPage();
    let failed = null;
    let alive = Date.now();
    page.on('pageerror', (e) => { failed = e; console.error('ERRO', e.message); });
    // Erro de sintaxe num módulo chega como 500 do vite, sem erro na página.
    page.on('response', (r) => { if (r.status() >= 500) { failed = r; console.error('ERRO', r.status(), r.url()); } });
    page.on('console', (m) => { alive = Date.now(); if (m.text().startsWith('[b]')) console.log(m.text().slice(4)); else if (m.type() === 'error') console.error(m.text().slice(0, 300)); });
    // `.tmp` é rascunho para ferramenta de teste: não vai para o jogo.
    await page.exposeFunction('save', (name, data) => writeFileSync(name.endsWith('.tmp') ? `${tmpdir()}/${name}` : `${o.out}${name}`, Buffer.from(data, 'base64')));
    await page.goto(`http://localhost:${o.port}/scripts/bake-light/index.html?map=${map}&spp=${o.spp}${o.q ? `&${o.q}` : ''}`);
    // O limite conta desde a última notícia: com a placa dividida, um bake inteiro pode levar bem mais que o normal.
    while (!failed && !(await page.evaluate(() => window.__DONE === true))) {
      if (Date.now() - alive > 300000) throw new Error('Sem notícia do bake há 5 minutos');
      await new Promise((r) => setTimeout(r, 500));
    }
    await page.close();
    if (failed) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
