// Teste de carga LOCAL do online: sobe `scripts/ut-online-server.ts` (ou o de desenvolvimento) numa porta livre e joga partidas de
// verdade contra ele, com o mesmo PollSocket do navegador. Nada sai da máquina e o Neon nunca é consultado.
//   node scripts/ut-online-load.ts --niveis 10,50,100,200 --segundos 45 [--servidor scripts/ut-online-local.ts] [--saida /tmp/carga.jsonl]
// Cada sala tem dois jogadores que banem mapas, compram, abrem o round, chamam no meio dele e pedem pausa.
import { fork, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { PollSocket } from '../src/v3/engine/ut/pollSocket.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { ClientMessage, ServerMessage } from '../src/v3/engine/ut/protocol.ts';

const sleep = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
const any = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

// ─── Jogadores (processo filho) ──────────────────────────────────────────────

interface Sample { at: number; ms: number; ok: boolean; bytes: number }
interface Report { samples: Sample[]; rounds: number; calls: number; pauses: number; vetoes: number; playing: number; dropped: number; refused: Record<string, number>; lagMs: number }

const TR = ['DEFAULT', 'VAI_A', 'VAI_B', 'SPLIT_A', 'SPLIT_B', 'RUSH_B', 'MEIO'] as const, CT = ['DEFAULT', 'STACK_A', 'STACK_B', 'MEIO', 'AGRESSIVO', 'RECUADO'] as const;

async function players(url: string, rooms: number, first: number, rampMs: number): Promise<void> {
  const { createUtState, toOnlineClub } = await import('../src/v3/engine/ut/utEngine.ts');
  const clubs = Array.from({ length: 24 }, (_, i) => toOnlineClub(createUtState({ clubName: `Clube ${i}`, clubTag: 'CRG', seed: i + 1 }))!);
  const report: Report = { samples: [], rounds: 0, calls: 0, pauses: 0, vetoes: 0, playing: 0, dropped: 0, refused: {}, lagMs: 0 };
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  // O PollSocket usa o fetch global: aqui ele ganha um cronômetro e o IP de cada jogador, como o proxy informaria.
  const send = globalThis.fetch, owner = new Map<string, number>();
  globalThis.fetch = async (input, init) => {
    const { conn } = JSON.parse(String(init?.body)) as { conn: string }, at = Date.now(), t = performance.now();
    if (!owner.has(conn)) owner.set(conn, owner.size + first * 2);
    const n = owner.get(conn)!;
    try {
      const res = await send(input, { ...init, headers: { ...init?.headers as Record<string, string>, 'X-Forwarded-For': `10.${n >> 16 & 255}.${n >> 8 & 255}.${n & 255}` } });
      const text = await res.text();
      report.samples.push({ at, ms: performance.now() - t, ok: res.status === 200, bytes: text.length });
      return new Response(text, { status: res.status });
    } catch (error) {
      report.samples.push({ at, ms: performance.now() - t, ok: false, bytes: 0 });
      throw error;
    }
  };

  let over = false;
  function sit(entry: ClientMessage, onRoom?: (code: string) => void): void {
    const socket = new PollSocket(url), say = (m: ClientMessage) => socket.send(JSON.stringify(m));
    let live = false, side = 'TR', timer: ReturnType<typeof setTimeout> | undefined;
    socket.onopen = () => say(entry);
    socket.onclose = () => {
      clearTimeout(timer);
      if (!over) report.dropped++;
    };
    const call = () => {
      if (live) {
        report.calls++;
        say({ type: 'QUICK_CALL', call: any(['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB'] as const), wanted: any(['A', 'B'] as const) });
        if (Math.random() < 0.04) say({ type: 'REQUEST_TIMEOUT' });
      }
      timer = setTimeout(call, 6000 + Math.random() * 6000);
    };
    timer = setTimeout(call, 5000);
    socket.onmessage = ({ data }) => {
      const m = JSON.parse(String(data)) as ServerMessage;
      if (m.type === 'ROOM_CREATED') onRoom?.(m.roomCode);
      if (m.type === 'ERROR') report.refused[m.code] = (report.refused[m.code] ?? 0) + 1;
      if (m.type === 'VETO_STATE' && m.yourTurn) {
        report.vetoes++;
        const { available } = m.veto;
        setTimeout(() => say({ type: 'VETO_BAN', mapId: any(available) }), 300 + Math.random() * 900);
      }
      if (m.type === 'FREEZE_START') {
        live = false;
        side = m.side;
        report.rounds++;
        const pick = { round: m.round, buyType: m.round === 1 || m.round === 13 ? 'FORCE' as const : any(['FULL', 'FORCE', 'HALF', 'ECO'] as const), opening: any(side === 'TR' ? TR : CT) };
        setTimeout(() => say({ type: 'FREEZE_DECISION', ...pick, draft: true }), 500 + Math.random() * 1000);
        setTimeout(() => say({ type: 'FREEZE_DECISION', ...pick }), 2000 + Math.random() * 3000);
      }
      if (m.type === 'TIMEOUT_START') {
        report.pauses++;
        setTimeout(() => say({ type: 'RESUME_TIMEOUT' }), 3000 + Math.random() * 3000);
      }
      const phase = m.type === 'MATCH_STATE' ? m.phase : m.type === 'DELTA' ? m.patch?.s?.phase : undefined;
      if (phase) live = phase === 'LIVE';
      if (m.type === 'MATCH_END') say({ type: 'LEAVE' });
    };
  }
  for (let i = 0; i < rooms; i++) {
    const [home, away] = [any(clubs), any(clubs)];
    sit({ type: 'CREATE_ROOM', protocol: PROTOCOL, delta: true, club: home }, (roomCode) => {
      report.playing++;
      sit({ type: 'JOIN_ROOM', protocol: PROTOCOL, delta: true, club: away, roomCode });
    });
    await sleep(rampMs / rooms);
  }
  process.on('message', () => {
    over = true;
    report.lagMs = Math.round(lag.percentile(99) / 1e6);
    process.send!(report, () => process.exit(0));
  });
}

// ─── Medição (processo principal) ────────────────────────────────────────────

/** Processador (segundos) e memória (MB) do servidor e dos filhos dele. */
function usage(pid: number): { cpu: number; rss: number } {
  const total = { cpu: 0, rss: 0 }, todo = [pid];
  while (todo.length) {
    const p = todo.pop()!;
    try {
      const stat = readFileSync(`/proc/${p}/stat`, 'utf8'), f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      total.cpu += (Number(f[11]) + Number(f[12])) / 100;
      total.rss += Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p}/status`, 'utf8'))?.[1] ?? 0) / 1024;
      for (const t of readdirSync(`/proc/${p}/task`)) todo.push(...readFileSync(`/proc/${p}/task/${t}/children`, 'utf8').trim().split(' ').filter(Boolean).map(Number));
    } catch {
      // Saiu entre uma leitura e outra.
    }
  }
  return total;
}
const quantile = (sorted: number[], q: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0);

async function level(rooms: number, seconds: number, script: string) {
  // Sem as variáveis do ambiente: nem endereço de banco, nem carregador.
  const server = spawn(process.execPath, [script], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, PORT: '0', UT_TRUST_PROXY: '1', UT_MAX_ROOMS: String(rooms + 50), ...(process.env.UT_WORKERS && { UT_WORKERS: process.env.UT_WORKERS }) },
  });
  let log = '';
  server.stderr.on('data', (d) => { log += d; });
  const url = await new Promise<string>((resolve, reject) => {
    server.stdout.on('data', (d) => {
      log += d;
      const found = /http:\/\/[\d.]+:\d+/.exec(log);
      if (found) resolve(found[0].replace('0.0.0.0', '127.0.0.1'));
    });
    server.once('exit', () => reject(new Error(log)));
  });
  const crews: ChildProcess[] = [], each = 60, rampMs = Math.min(20_000, 4000 + rooms * 60);
  try {
    for (let at = 0; at < rooms; at += each) {
      crews.push(fork(fileURLToPath(import.meta.url), ['--jogadores', url, String(Math.min(each, rooms - at)), String(at), String(rampMs)], { env: { PATH: process.env.PATH } }));
    }
    // Só conta depois que todos entraram e passaram do veto.
    await sleep(rampMs + 14_000);
    const from = Date.now(), before = usage(server.pid!);
    let peak = before.rss;
    while (Date.now() - from < seconds * 1000) {
      await sleep(1000);
      peak = Math.max(peak, usage(server.pid!).rss);
    }
    const till = Date.now(), after = usage(server.pid!), health = await (await fetch(`${url}/health`)).json().catch(() => null);
    const reports = await Promise.all(crews.map((c) => new Promise<Report>((done) => { c.once('message', (r) => done(r as Report)); c.send('fim'); })));
    const samples = reports.flatMap((r) => r.samples).filter((s) => s.at >= from && s.at < till), ms = samples.map((s) => s.ms).sort((a, b) => a - b);
    const sum = (key: 'rounds' | 'calls' | 'pauses' | 'vetoes' | 'playing' | 'dropped') => reports.reduce((n, r) => n + r[key], 0);
    const refused: Record<string, number> = {};
    for (const r of reports) for (const [k, n] of Object.entries(r.refused)) refused[k] = (refused[k] ?? 0) + n;
    return {
      salas: rooms, jogadores: rooms * 2, abertas: sum('playing'), reqPorSeg: Math.round(samples.length / ((till - from) / 1000)),
      p50: quantile(ms, 0.5), p95: quantile(ms, 0.95), p99: quantile(ms, 0.99), max: Math.round(ms.at(-1) ?? 0),
      errosPct: Math.round(samples.filter((s) => !s.ok).length / Math.max(1, samples.length) * 10_000) / 100, quedas: sum('dropped'),
      cpuNucleos: Math.round((after.cpu - before.cpu) / ((till - from) / 1000) * 100) / 100, rssMb: Math.round(peak),
      kbPorSeg: Math.round(samples.reduce((n, s) => n + s.bytes, 0) / 1024 / ((till - from) / 1000)),
      rounds: sum('rounds'), chamadas: sum('calls'), pausas: sum('pauses'), vetos: sum('vetoes'), recusas: refused, atrasoClienteMs: Math.max(...reports.map((r) => r.lagMs)), health,
    };
  } finally {
    for (const c of crews) c.kill('SIGKILL');
    server.kill('SIGTERM');
    await Promise.race([new Promise((done) => { server.once('exit', done); }), sleep(8000)]);
    if (server.exitCode === null) server.kill('SIGKILL');
  }
}

const args = process.argv.slice(2), flag = (name: string, or: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : or);
if (args[0] === '--jogadores') await players(`${args[1]}/api/ut-online`, Number(args[2]), Number(args[3]), Number(args[4]));
else {
  const out = flag('saida', '');
  console.log(`${availableParallelism()} núcleos nesta máquina`);
  for (const rooms of flag('niveis', '10,50,100,200').split(',').map(Number)) {
    const row = await level(rooms, Number(flag('segundos', '45')), flag('servidor', 'scripts/ut-online-server.ts'));
    console.log(JSON.stringify(row));
    if (out) appendFileSync(out, `${JSON.stringify(row)}\n`);
  }
}
