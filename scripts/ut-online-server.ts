// O online do Road to Ultimate num servidor ligado o tempo todo (docs/ONLINE-HOSPEDAGEM.md). O mesmo protocolo por HTTP da função da
// Vercel, com as salas e a fila na memória: o Postgres só é consultado para conferir a conta e gravar o resultado.
//   node scripts/ut-online-server.ts
//   PORT=8787 HOST=127.0.0.1   onde escuta
//   DATABASE_URL               contas e resultados. Sem ele, só amistoso e treino: as filas ranqueadas são recusadas
//   UT_WORKERS=3               processos de partida, um por núcleo. Por padrão, os núcleos menos um, no máximo quatro
//   UT_MAX_ROOMS=200           teto de salas, somando todos
//   UT_ORIGINS=https://...     sites que podem chamar, separados por vírgula
//   UT_TRUST_PROXY=1           atrás do Caddy: usa o IP que o proxy informa
//   GET /health                200 com todos os processos respondendo; 503 se algum parou
//
// A sala é do processo que o código dela indica. A fila inteira fica no primeiro, que entrega cada par ao dono da sala.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { registerHooks } from 'node:module';
import type { AddressInfo } from 'node:net';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { OnlineErrorCode } from '../src/v3/engine/ut/protocol.ts';

type Answer = { status: number; body: string };
type Counts = { rooms: number; playing: number; queue: number };
type ToWorker = { id: number; body: Record<string, unknown>; ip: string } | { id: number; health: true } | { adopt: string; state: string; ack: number } | { handed: number } | { stop: true };
type FromWorker = { ready: true } | { id: number; answer: Answer } | { id: number; counts: Counts } | { hand: string; state: string; ack: number } | { adopted: number } | { stopped: true };

const MAX_BODY = 64 * 1024, ANSWER_MS = 15_000;
/** De qual processo é a sala. Os dois lados fazem a mesma conta. */
const ownerOf = (code: string, workers: number): number => [...code].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % workers;

// ─── Processo de partida ─────────────────────────────────────────────────────

async function serve(): Promise<void> {
  const { index, workers, maxRooms } = workerData as { index: number; workers: number; maxRooms: number }, port = parentPort!;
  // Parte do servidor importa './x.js' de um arquivo x.ts, como a Vercel publica. Sem o .js no disco, vale o .ts ao lado.
  registerHooks({
    resolve(specifier, context, next) {
      if (/^\.{1,2}\/.*\.js$/.test(specifier) && context.parentURL?.startsWith('file:')) {
        const url = new URL(specifier, context.parentURL), source = new URL(url.href.replace(/\.js$/, '.ts'));
        if (!existsSync(fileURLToPath(url)) && existsSync(fileURLToPath(source))) return next(source.href, context);
      }
      return next(specifier, context);
    },
  });
  const [{ neon }, { createOnline }, { loadStages }] = await Promise.all([import('@neondatabase/serverless'), import('../server/ut-online.ts'), import('../server/ut-stage.ts')]);
  type Sql = Parameters<typeof createOnline>[0]['sql'];
  const url = process.env.DATABASE_URL?.replace(/^\uFEFF/, '').trim();
  const sql = url ? neon(url) as unknown as Sql : (() => Promise.reject(new Error('sem banco'))) as Sql;
  const handed = new Map<number, () => void>();
  let acks = 0;
  const say = (message: FromWorker) => port.postMessage(message);
  const online = createOnline({
    sql, maxRooms: Math.ceil(maxRooms / workers), requireAuthForRanked: true,
    memory: {
      owns: (code) => ownerOf(code, workers) === index,
      hand: (code, state) => new Promise((done) => {
        handed.set(++acks, done);
        say({ hand: code, state, ack: acks });
      }),
    },
  });
  // Os mapas entram antes de aceitar gente: no meio das partidas, cada um travaria todas as salas do processo.
  loadStages();
  port.on('message', (m: ToWorker) => {
    if ('handed' in m) {
      handed.get(m.handed)?.();
      handed.delete(m.handed);
    } else if ('adopt' in m) {
      online.adopt(m.adopt, m.state);
      say({ adopted: m.ack });
    } else if ('stop' in m) {
      online.closeAll();
      say({ stopped: true });
    } else if ('health' in m) say({ id: m.id, counts: online.counts() });
    else {
      const { id } = m;
      online.ask(m.body, m.ip).then(({ status, reply }) => say({ id, answer: { status, body: JSON.stringify(reply) } }), (error: unknown) => {
        console.error('ut-online:', error);
        say({ id, answer: { status: 500, body: '{"error":"internal"}' } });
      });
    }
  });
  say({ ready: true });
}

// ─── Porta de entrada ────────────────────────────────────────────────────────

async function listen(): Promise<void> {
  const workers = Math.max(1, Number(process.env.UT_WORKERS) || Math.min(4, availableParallelism() - 1)), maxRooms = Number(process.env.UT_MAX_ROOMS) || 200;
  const origins = new Set((process.env.UT_ORIGINS ?? 'https://roadtomajor.com.br,https://www.roadtomajor.com.br').split(',').map((o) => o.trim()).filter(Boolean));
  const startedAt = Date.now(), pending = new Map<number, (m: Answer | Counts) => void>();
  let count = 0, turn = 0, stopping = false, stopped = 0;

  const crew = await Promise.all(Array.from({ length: workers }, (_, index) => new Promise<Worker>((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { index, workers, maxRooms } });
    // Um processo caído leva as salas dele. Sair de uma vez deixa o systemd ou o Docker subir tudo limpo.
    worker.on('error', (error) => {
      console.error(`processo ${index} caiu:`, error);
      fail(error);
      process.exit(1);
    });
    worker.on('message', (m: FromWorker) => {
      if ('ready' in m) done(worker);
      else if ('answer' in m) settle(m.id, m.answer);
      else if ('counts' in m) settle(m.id, m.counts);
      else if ('hand' in m) {
        const to = crew[ownerOf(m.hand, workers)], relay = (back: FromWorker) => {
          if (!('adopted' in back) || back.adopted !== key) return;
          to.off('message', relay);
          tell(worker, { handed: m.ack });
        }, key = ++count;
        to.on('message', relay);
        tell(to, { adopt: m.hand, state: m.state, ack: key });
      } else if ('stopped' in m) stopped++;
    });
  })));
  const tell = (worker: Worker, message: ToWorker) => worker.postMessage(message);
  function settle(id: number, message: Answer | Counts): void {
    pending.get(id)?.(message);
    pending.delete(id);
  }
  function call(worker: Worker, message: { health: true } | { body: Record<string, unknown>; ip: string }, ms: number): Promise<Answer | Counts | null> {
    const id = ++count;
    return new Promise((done) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        done(null);
      }, ms);
      pending.set(id, (m) => {
        clearTimeout(timer);
        done(m);
      });
      tell(worker, { id, ...message });
    });
  }

  function workerFor(body: Record<string, unknown>): Worker {
    const first = (Array.isArray(body.send) && Array.isArray(body.send[0]) ? body.send[0][1] : null) as { type?: unknown; roomCode?: unknown } | null;
    const code = typeof body.room === 'string' ? body.room : typeof first?.roomCode === 'string' ? first.roomCode.toUpperCase() : null;
    if (code) return crew[ownerOf(code, workers)];
    if (first?.type === 'CREATE_ROOM' || first?.type === 'CREATE_BOT') return crew[turn++ % workers];
    return crew[0];
  }

  async function health(): Promise<Answer> {
    const all = await Promise.all(crew.map((w) => call(w, { health: true }, 3000))) as (Counts | null)[], ok = !stopping && all.every(Boolean);
    const sum = (key: keyof Counts) => all.reduce((n, c) => n + (c?.[key] ?? 0), 0);
    return {
      status: ok ? 200 : 503,
      body: JSON.stringify({ ok, storage: 'MEMORY', ranked: !!process.env.DATABASE_URL, workers, rooms: sum('rooms'), playing: sum('playing'), queue: sum('queue'), maxRooms, uptimeSec: Math.round((Date.now() - startedAt) / 1000), rssMb: Math.round(process.memoryUsage.rss() / 2 ** 20) }),
    };
  }

  const goodbye = (code: OnlineErrorCode, message: string): Answer => ({ status: 200, body: JSON.stringify({ heard: 0, out: [[1, { type: 'ERROR', code, message }]], closed: true }) });
  const refusal = (status: number, error: string): Answer => ({ status, body: JSON.stringify({ error }) });
  const ipOf = (req: IncomingMessage): string =>
    ((process.env.UT_TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()) || req.socket.remoteAddress || 'desconhecido').slice(0, 64);

  async function answer(req: IncomingMessage): Promise<Answer> {
    const path = req.url?.split('?')[0];
    if (path === '/health') return req.method === 'GET' ? health() : refusal(405, 'method not allowed');
    if (path !== '/api/ut-online') return refusal(404, 'not found');
    if (req.method !== 'POST') return refusal(405, 'method not allowed');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_BODY) return refusal(413, 'too large');
      chunks.push(chunk);
    }
    let body: unknown;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
    } catch {
      return refusal(400, 'invalid json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return refusal(400, 'invalid json');
    if (stopping) return goodbye('SERVER_FULL', 'O servidor está reiniciando. Tente de novo em um minuto.');
    return await call(workerFor(body as Record<string, unknown>), { body: body as Record<string, unknown>, ip: ipOf(req) }, ANSWER_MS) as Answer | null ?? refusal(503, 'busy');
  }

  const server = createServer(async (req, res: ServerResponse) => {
    const { origin } = req.headers;
    const cors: Record<string, string> = origin && origins.has(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }).end();
      return;
    }
    const out = await answer(req).catch((error: unknown) => {
      console.error('ut-online:', error);
      return refusal(500, 'internal');
    });
    res.writeHead(out.status, { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(out.body);
  });
  // Quem pergunta duas vezes por segundo reaproveita a conexão; pedido que não termina de chegar cai.
  server.keepAliveTimeout = 65_000;
  server.requestTimeout = 10_000;
  server.on('error', (error) => {
    console.error(`o online não abriu: ${error.message}`);
    process.exit(1);
  });
  server.listen(Number(process.env.PORT ?? 8787), process.env.HOST ?? '127.0.0.1', () => {
    const { address, port } = server.address() as AddressInfo;
    console.log(`online em http://${address}:${port} com ${workers} processos e até ${maxRooms} salas`);
  });

  async function stop(): Promise<void> {
    if (stopping) return;
    stopping = true;
    for (const w of crew) tell(w, { stop: true });
    for (let i = 0; i < 20 && stopped < workers; i++) await new Promise((r) => { setTimeout(r, 100); });
    const closed = new Promise((r) => { server.close(r); });
    server.closeAllConnections();
    await closed;
    await Promise.all(crew.map((w) => w.terminate()));
    console.log('online encerrado');
    process.exit(0);
  }
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
}

await (isMainThread ? listen() : serve());
