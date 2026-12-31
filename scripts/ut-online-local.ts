// O online do Road to Ultimate na sua máquina, sem conta em lugar nenhum: a mesma função da Vercel com um Postgres em memória.
// `npm run ut-online` numa aba do terminal e `npm run dev` na outra; o Vite manda /api/ut-online para cá.
//   POST /api/ut-online   o mesmo pedido da função da Vercel
//   GET  /health          banco, salas, fila e memória
// Roda no Node puro (22.18 ou mais novo, que remove os tipos sozinho), sem tsx e sem build. O Neon nunca é consultado: o driver
// dele fala com o PGlite deste processo, e o endereço abaixo não existe.
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { registerHooks } from 'node:module';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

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

// Import estático seria resolvido antes do gancho acima.
const [{ neon }, { openDb }, { createOnline }] = await Promise.all([
  import('@neondatabase/serverless'), import('../server/pglite.testkit.ts'), import('../server/ut-online.ts'),
]);

const PORT = Number(process.env.PORT ?? 8787);
const MIGRATIONS = ['2026-12-27-ut-online', '2026-12-28-ut-authoritative', '2026-12-28-ut-progression'];
const MAX_BODY = 64 * 1024;

const { db, close } = await openDb();
for (const name of MIGRATIONS) await db.exec(readFileSync(new URL(`./migrations/${name}.sql`, import.meta.url), 'utf8'));
const { ask } = createOnline({
  sql: neon('postgresql://local:local@local.neon.tech/local') as unknown as Parameters<typeof createOnline>[0]['sql'],
  ...(process.env.UT_MAX_ROOMS && { maxRooms: Number(process.env.UT_MAX_ROOMS) }),
});
const startedAt = Date.now();

async function health() {
  const { rows: [counts] } = await db.query<{ rooms: number; queue: number }>(
    'SELECT (SELECT count(*)::int FROM rtm_ult_rooms) AS rooms, (SELECT count(*)::int FROM rtm_ult_queue WHERE room_code IS NULL) AS queue',
  );
  return { ok: true, storage: 'PGLITE', ...counts, uptimeSec: Math.round((Date.now() - startedAt) / 1000), rssMb: Math.round(process.memoryUsage().rss / 2 ** 20) };
}

/** Atrás de um proxy (e no teste de carga), cada jogador tem o IP que ele informa. */
const ipOf = (headers: IncomingHttpHeaders): string => (process.env.UT_TRUST_PROXY === '1' && String(headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()) || 'local';

async function answer(req: AsyncIterable<Buffer> & { method?: string; url?: string; headers: IncomingHttpHeaders }): Promise<{ status: number; reply: unknown }> {
  const path = req.url?.split('?')[0];
  if (path === '/health') return req.method === 'GET' ? { status: 200, reply: await health() } : { status: 405, reply: { error: 'method not allowed' } };
  if (path !== '/api/ut-online') return { status: 404, reply: { error: 'not found' } };
  if (req.method !== 'POST') return { status: 405, reply: { error: 'method not allowed' } };
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return { status: 413, reply: { error: 'too large' } };
    chunks.push(chunk);
  }
  let body: Record<string, unknown> | null;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
  } catch {
    return { status: 400, reply: { error: 'invalid json' } };
  }
  return ask(body, ipOf(req.headers));
}

const server = createServer(async (req, res) => {
  let out: Awaited<ReturnType<typeof answer>>;
  try {
    out = await answer(req);
  } catch (error) {
    console.error(error);
    out = { status: 500, reply: { error: 'internal' } };
  }
  res.writeHead(out.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(out.reply));
});

server.on('error', (error) => {
  console.error(`online local não abriu na porta ${PORT}: ${error.message}`);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`online local em http://127.0.0.1:${(server.address() as AddressInfo).port}`));

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const closed = new Promise((done) => { server.close(done); });
  server.closeAllConnections();
  await closed;
  await close();
  console.log('online local encerrado');
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
