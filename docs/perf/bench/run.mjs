// Mede a cena 3D no Chrome headless pelo DevTools Protocol. Uso:
//   npx vite build -c docs/perf/bench/vite.config.ts            (BENCH_OUT=/tmp/perf3d/antes)
//   node docs/perf/bench/run.mjs <pasta do build> <saida.json> [casos, separados por vírgula]
// BENCH_PARTS="tudo,sem luzes apagadas" limita o caso mundo; BENCH_SHOT=<pasta> guarda a tela; BENCH_QUERY="&map=de_nuke&check=1" soma à página (map, check, gi=off); BENCH_LOG=1 conta o andamento.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import WebSocket from 'ws';

const [dist, out, only] = process.argv.slice(2);
const PORT = 47613;
const SIZE = { width: 1280, height: 720 };
const SMALL = { width: 640, height: 360 };
/** cpu = a placa não desenha (sobra só o custo de JavaScript); throttle = processador N vezes mais lento. */
const CASES = {
  'tela-cpu': { q: 'screen=live&gpu=off', seconds: 20 },
  'tela-cpu-4x': { q: 'screen=live&gpu=off', seconds: 20, throttle: 4 },
  'cena-cpu': { q: 'screen=scene&gpu=off&view=BROADCAST', seconds: 20 },
  'cena-perfil': { q: 'screen=live&gpu=off', seconds: 20, profile: true },
  'carga': { q: 'screen=live&gpu=off', load: true },
  'tela-soft': { q: 'screen=live', seconds: 20 },
  'tela-soft-baixo': { q: 'screen=live&quality=low', seconds: 20 },
  // A pessoa que nunca mexeu no gráfico: primeiro com o nome verdadeiro da placa, depois fingindo uma boa que não dá conta.
  'automatico': { q: 'screen=live&graphics=auto', seconds: 15 },
  'automatico-pesado': { q: 'screen=live&graphics=auto&renderer=GeForce%20RTX%203060', seconds: 10, wait: 150_000 },
  // Quadro congelado, sempre a mesma imagem, esperando a placa terminar cada um. Tela menor: aqui o quadro leva mais de meio segundo.
  'quadro': { q: 'screen=scene&skip=14&pov=1&scale=1', isolate: 0, size: SMALL },
  'quadro-baixo': { q: 'screen=scene&skip=14&pov=1&scale=1&quality=low', isolate: 0, size: SMALL },
  'inferno': { q: 'screen=scene&skip=14&pov=1&scale=1&map=de_inferno', isolate: 0, size: SMALL },
  'inferno-baixo': { q: 'screen=scene&skip=14&pov=1&scale=1&quality=low&map=de_inferno', isolate: 0, size: SMALL },
  'mundo': { q: 'screen=scene&skip=14&pov=1&scale=1', isolate: 1, size: SMALL },
};
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const round = (n, d = 1) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const at = (list, p) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = join(dist, path === '/' ? 'index.html' : path);
  if (!file.startsWith(normalize(dist)) || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': statSync(file).size });
  createReadStream(file).pipe(res);
});
await new Promise((r) => { server.listen(PORT, '127.0.0.1', r); });

async function open() {
  const dir = mkdtempSync(join(tmpdir(), 'rtm-bench-'));
  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--no-first-run', '--enable-precise-memory-info',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${SIZE.width},${SIZE.height}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  // Interrompido no meio, fecha o navegador que ele mesmo abriu.
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { chrome.kill('SIGKILL'); process.exit(1); });
  const root = await new Promise((resolve, reject) => {
    let text = '';
    chrome.stderr.on('data', (d) => { text += d; const m = /ws:\/\/\S+/.exec(text); if (m) resolve(m[0]); });
    chrome.on('exit', () => reject(new Error('O Chrome fechou: ' + text.slice(-400))));
  });
  const port = new URL(root).port;
  let page;
  for (let n = 0; n < 40 && !page; n++) {
    page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
    if (!page) await sleep(250);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 1e9 });
  await new Promise((r) => { ws.once('open', r); });
  let id = 0;
  const waiting = new Map(), errors = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { waiting.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const close = async () => {
    ws.close();
    const gone = new Promise((r) => { chrome.once('exit', r); });
    chrome.kill('SIGTERM');
    await Promise.race([gone, sleep(5000).then(() => chrome.kill('SIGKILL'))]);
    await sleep(500);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  };
  // O processo da placa: no SwiftShader quem desenha é ele, e o tempo de CPU dele não muda com a carga dos outros programas.
  const gpu = readdirSync('/proc').filter((p) => /^\d+$/.test(p)).find((p) => { try { const line = readFileSync(`/proc/${p}/cmdline`, 'utf8'); return line.includes('--type=gpu-process') && line.includes(dir); } catch { return false; } });
  /** Milissegundos de CPU gastos pela placa até agora. */
  const spent = () => { const f = readFileSync(`/proc/${gpu}/stat`, 'utf8').split(') ')[1].split(' '); return (Number(f[11]) + Number(f[12])) * 10; };
  return { send, run, close, errors, spent };
}

const metrics = async (send) => Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

function summary(frames, seconds) {
  const gaps = frames.map((f) => f.gap).filter((g) => g > 0), js = frames.map((f) => f.js);
  return {
    quadros: frames.length, fps: round(frames.length / seconds), quadroP50: round(at(gaps, 0.5)), quadroP95: round(at(gaps, 0.95)), quadroP99: round(at(gaps, 0.99)), quadroMax: round(Math.max(...gaps)),
    jsMedio: round(mean(js), 2), jsP95: round(at(js, 0.95), 2), jsP99: round(at(js, 0.99), 2), jsMax: round(Math.max(...js)),
    desenhos: Math.round(mean(frames.map((f) => f.calls))), desenhosP95: at(frames.map((f) => f.calls), 0.95), triangulos: Math.round(mean(frames.map((f) => f.tris))), triangulosP95: Math.round(at(frames.map((f) => f.tris), 0.95)),
    alvos: Math.round(mean(frames.map((f) => f.binds))),
  };
}

/** Tempo próprio de cada função, em ms por segundo de partida. */
function hot({ profile }, seconds) {
  const self = new Map(), names = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
  profile.samples.forEach((node, i) => {
    const f = names.get(node), key = `${f.functionName || '(anônima)'}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + profile.timeDeltas[i] / 1000);
  });
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, 45).map(([name, ms]) => [name, round(ms / seconds, 2)]);
}

/** Quadro congelado: CPU da placa por quadro inteiro e, com `isolate` acima de zero, por desenho do mundo sem cada parte. */
async function isolate(run, spent, rounds) {
  while (!(await run('__probe.marks.frozen ?? 0'))) await sleep(200);
  step('congelada');
  await sleep(4000);
  const [from, clock] = [spent(), Date.now()];
  await run('__probe.frames.length = 0');
  while ((await run('__probe.frames.length')) < 5 && Date.now() - clock < 20_000) await sleep(100);
  const frames = await run('__probe.frames');
  const out = { cpuDaPlacaPorQuadro: Math.round((spent() - from) / frames.length), msPorQuadro: Math.round((Date.now() - clock) / frames.length), quadros: frames.length, desenhos: frames.at(-1).calls, triangulos: Math.round(frames.at(-1).tris), alvos: frames.at(-1).binds, porParte: await run('__bench.parts()') };
  if (!rounds) return out;
  const pick = process.env.BENCH_PARTS?.split(',');
  const names = (await run('__bench.trial()')).filter((n) => !pick || pick.includes(n)), cost = Object.fromEntries(names.map((n) => [n, []]));
  await sleep(1500);
  for (let n = 0; n < rounds; n++) for (const name of names) {
    // O primeiro monta o que a troca pede; só o segundo conta.
    if (!n) await run(`__bench.shoot('${name}', 1)`);
    const before = spent(), calls = await run('__probe.total.calls');
    await run(`__bench.shoot('${name}', 1)`);
    cost[name].push([spent() - before, (await run('__probe.total.calls')) - calls]);
  }
  await run('__bench.rest()');
  return { ...out, mundo: cost };
}

const step = (...a) => { if (process.env.BENCH_LOG) console.error(new Date().toISOString().slice(14, 19), ...a); };
const results = { quando: new Date().toISOString(), tela: SIZE, casos: {} };
for (const [name, c] of Object.entries(CASES)) {
  if (only && !only.split(',').includes(name)) continue;
  const begun = Date.now(), { send, run, close, errors, spent } = await open();
  try {
    await Promise.all(['Runtime.enable', 'Page.enable', 'Performance.enable'].map((m) => send(m)));
    await send('Emulation.setDeviceMetricsOverride', { ...(c.size ?? SIZE), deviceScaleFactor: 1, mobile: false });
    if (c.throttle) await send('Emulation.setCPUThrottlingRate', { rate: c.throttle });
    if (c.load) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 500 }); await send('Profiler.start'); }
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/?${c.q}${process.env.BENCH_QUERY ?? ''}` });
    const began = Date.now();
    while (!(await run('window.__probe?.marks.ready ?? 0'))) {
      if (Date.now() - began > (c.wait ?? 100_000)) throw new Error('A cena não ficou pronta: ' + errors.join(' | '));
      await sleep(250);
    }
    const carga = await run(`(() => { const p = __probe, end = p.marks.ready, l = p.long.filter((x) => x.t < end);
      return { prontaMs: Math.round(end - p.marks.mount), tarefasLongas: l.length, somaMs: Math.round(l.reduce((s, x) => s + x.ms, 0)), bloqueioMs: Math.round(l.reduce((s, x) => s + x.ms - 50, 0)), maiorMs: Math.round(Math.max(0, ...l.map((x) => x.ms))),
        piores: p.loaf.filter((x) => x.t < end).sort((a, b) => b.ms - a.ms).slice(0, 6).map((x) => [Math.round(x.t - p.marks.mount), Math.round(x.ms), x.top]),
        baixouMB: +(performance.getEntriesByType('resource').reduce((s, r) => s + r.decodedBodySize, 0) / 1e6).toFixed(1) }; })()`);
    step(name, 'pronta', carga.prontaMs);
    const caso = { carga };
    if (c.load) caso.perfil = hot(await send('Profiler.stop'), 1);
    else if (c.isolate !== undefined) caso.isolado = await isolate(run, spent, c.isolate);
    else {
      await sleep(3000);
      if (c.profile) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 250 }); await send('Profiler.start'); }
      await run('__probe.frames.length = 0');
      const [from, clock] = [await metrics(send), await run('performance.now()')];
      const cpu = spent();
      let top = 0;
      for (let s = 0; s < c.seconds; s++) { await sleep(1000); top = Math.max(top, (await metrics(send)).JSHeapUsedSize); }
      const seconds = (await run('performance.now()') - clock) / 1000, to = await metrics(send);
      if (c.profile) caso.perfil = hot(await send('Profiler.stop'), seconds);
      caso.partida = summary(await run('__probe.frames'), seconds);
      const long = await run(`__probe.long.filter((x) => x.t > ${clock})`);
      caso.partida.cpuDaPlacaPorQuadro = Math.round((spent() - cpu) / caso.partida.quadros);
      caso.partida.tarefasLongas = long.length;
      caso.partida.maiorTarefa = Math.round(Math.max(0, ...long.map((x) => x.ms)));
      caso.partida.piores = await run(`__probe.loaf.filter((x) => x.t > ${clock}).sort((a, b) => b.ms - a.ms).slice(0, 5).map((x) => [Math.round(x.t - ${clock}), Math.round(x.ms), x.top])`);
      const per = (k) => round(((to[k] - from[k]) / seconds) * 1000);
      caso.threadMsPorSegundo = { script: per('ScriptDuration'), estilo: per('RecalcStyleDuration'), layout: per('LayoutDuration'), total: per('TaskDuration') };
      caso.memoriaMB = { pico: round(top / 1e6), fim: round(to.JSHeapUsedSize / 1e6) };
    }
    caso.placa = await run('__bench.info()');
    caso.cargaDaMaquina = round(loadavg()[0]);
    if (errors.length) caso.avisos = [...new Set(errors)].slice(0, 6);
    results.casos[name] = caso;
    writeFileSync(out, JSON.stringify(results, null, 1));
    caso.levou = round((Date.now() - begun) / 1000);
    console.log(name, JSON.stringify(caso));
    if (process.env.BENCH_SHOT) writeFileSync(join(process.env.BENCH_SHOT, `${name}.png`), Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  } catch (error) {
    results.casos[name] = { erro: String(error) };
    console.error(name, error);
  } finally {
    await close();
  }
  writeFileSync(out, JSON.stringify(results, null, 1));
}
server.close();
