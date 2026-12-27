// HTTP do servidor de UT: saúde e Arena. Resposta sempre { ok: true, data } ou { ok: false, code, message, retryAfterSec? }.
// A chave vai em "Authorization: Bearer <playerId>.<segredo>". Não há cookie, então o CORS pode ser aberto.
import { ArenaError } from './ut-arena.mjs';

const MAX_BODY_BYTES = 8 * 1024;
const CORS = {
  'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST',
  'access-control-max-age': '86400',
};

/** Método e caminho → o que fazer. auth: exige conta; maybe: usa a conta, se vier. */
const ROUTES = {
  'POST /arena/register': { limit: 'register', run: (arena, _, body) => arena.register(body) },
  'GET /arena/me': { auth: true, run: (arena, account) => ({ profile: arena.profile(account) }) },
  'POST /arena/squad': { auth: true, run: (arena, account, body) => arena.setDefense(account, body) },
  'POST /arena/evolution': { auth: true, run: (arena, account, body) => arena.activateEvolution(account, body) },
  'GET /arena/opponents': { auth: true, run: (arena, account) => ({ opponents: arena.opponents(account) }) },
  'POST /arena/attack': { auth: true, run: async (arena, account, body) => ({ result: await arena.attack(account, body) }) },
  'GET /arena/defenses': { auth: true, run: (arena, account, _, query) => arena.defenses(account, Number(query.get('since')) || 0) },
  'GET /arena/ranking': { maybe: true, run: (arena, account) => arena.ranking(account) },
  'GET /arena/swiss': { auth: true, run: (arena, account) => arena.swiss(account) },
  'POST /arena/swiss/play': { auth: true, run: async (arena, account, body) => ({ result: await arena.playSwiss(account, body) }) },
};

export function credentialsOf(header) {
  const match = /^Bearer ([0-9a-f]{16})\.([\w-]{1,100})$/.exec(header ?? '');
  return match && { playerId: match[1], secret: match[2] };
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new ArenaError('BAD_MESSAGE', 'Pedido grande demais.', 413);
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    body = null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ArenaError('BAD_MESSAGE', 'Pedido malformado.');
  return body;
}

/** health: função que descreve o servidor. limits: { requests, register }, por IP. */
export function createHttpHandler({ arena, health, limits, ipOf }) {
  function reply(response, status, body, headers = {}) {
    if (response.destroyed || response.headersSent) return;
    response.writeHead(status, { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
    response.end(JSON.stringify(body));
  }

  const limited = (bucket, ip) => {
    if (!bucket.take(ip)) throw new ArenaError('RATE_LIMIT', 'Pedidos demais. Respire e tente de novo.', 429, bucket.waitSec(ip));
  };

  async function handle(request, response) {
    if (request.method === 'OPTIONS') {
      response.writeHead(204, CORS);
      return void response.end();
    }
    const ip = ipOf(request);
    limited(limits.requests, ip);
    const [path, search = ''] = request.url.split('?');
    const name = `${request.method} ${path}`;
    if (name === 'GET /health') return void reply(response, 200, health());
    if (!Object.hasOwn(ROUTES, name)) throw new ArenaError('NOT_FOUND', 'Endereço desconhecido.', 404);
    const route = ROUTES[name];
    if (route.limit) limited(limits[route.limit], ip);
    const account = route.auth || route.maybe ? arena.authenticate(credentialsOf(request.headers.authorization)) : null;
    if (route.auth && !account) throw new ArenaError('BAD_ACCOUNT', 'Conta da Arena não reconhecida.', 401);
    const body = request.method === 'POST' ? await readBody(request) : null;
    return void reply(response, 200, { ok: true, data: await route.run(arena, account, body, new URLSearchParams(search)) });
  }

  return (request, response) => {
    // Quem desiste no meio do envio não é erro do servidor.
    request.on('error', () => {});
    handle(request, response).catch((error) => {
      const known = error instanceof ArenaError;
      if (!known && !request.destroyed) console.error('[ut-server] http', error);
      const { code, message, status, retryAfterSec } = known ? error : new ArenaError('SERVER_ERROR', 'O servidor tropeçou. Tente de novo.', 500);
      reply(response, status, { ok: false, code, message, ...(retryAfterSec === undefined ? {} : { retryAfterSec }) }, {
        ...(retryAfterSec === undefined ? {} : { 'retry-after': String(retryAfterSec) }),
        // Corpo que não foi lido até o fim não pode sobrar para o próximo pedido da mesma conexão.
        ...(request.complete ? {} : { connection: 'close' }),
      });
    });
  };
}
