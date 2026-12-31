// Servidor autoritativo do Ultimate Team: PvP ao vivo por WebSocket e Arena Assíncrona por HTTP, na mesma porta.
//
//   npm run ut-server            porta 8787, ou PORT
//   UT_DATA_DIR=/var/lib/rtm     onde ficam as contas da Arena. Sem isto, elas somem ao reiniciar
//   UT_TRUST_PROXY=1             atrás de nginx ou Caddy: usa o IP que o proxy informa
//   UT_MAX_ROOMS=30              teto de partidas simultâneas
//   GET /health                  salas, fila, contas e memória
//
// Roda a MESMA engine da partida 3D, importada em TypeScript: precisa de Node 22.18 ou mais novo, que remove os tipos
// sozinho. O cliente manda só intenções e ids de cartas; overall, química, sorteio e placar nascem aqui.
// Limite conhecido: o servidor não sabe quais cartas cada clube tem. Ele garante que a carta existe, que os números são
// os do catálogo e que a Cria da Base está no nível da conta; a posse é a que o cliente declara.
import { randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { PROTOCOL, ROOM_CODE_PATTERN } from '../src/v3/engine/ut/protocol.ts';
import { Arena, ARENA_DEFAULTS } from './ut-arena.mjs';
import { createHttpHandler } from './ut-http.mjs';
import { clientIp, TokenBuckets } from './ut-limits.mjs';
import { canMeet, eloGap, roomCode } from './ut-queue.ts';
import { seatBot } from './ut-bot.ts';
import { handleSeat, isSeatMessage, Room, ROOM_DEFAULTS } from './ut-room.ts';
import { loadStages } from './ut-stage.ts';

const DEFAULTS = {
  ...ROOM_DEFAULTS,
  tickMs: 200,
  queueTimeoutMs: 45_000,
  /** Relógio parado por mais que isto: o servidor travou. Fica abaixo dos 6 s em que o cliente larga a conexão. */
  stallMs: 5000,
  /**
   * Tudo roda num núcleo só. Medido na engine nova: 1,7% a 2,5% de um núcleo por sala, e 280 MB de memória com 20 salas.
   * Trinta usam de metade a três quartos do núcleo; o resto é folga para os rounds que começam juntos.
   */
  maxRooms: 30,
  maxClients: 1000,
  /** Operadora de celular põe muita gente atrás do mesmo IP. */
  maxClientsPerIp: 40,
  /** Espera na fila até oferecer adversários da Arena. */
  arenaOfferMs: 12_000,
  /** Conexão aberta sem fila nem sala. */
  idleClientMs: 120_000,
  heartbeatMs: 15_000,
  gcMs: 30_000,
  /** Conexão HTTP parada fecha depois deste tempo. */
  keepAliveMs: 5000,
  /** Mensagens por conexão: rajada aceita e tempo para voltar cada uma. */
  messageBurst: 40,
  messageRefillMs: 50,
  /** Pedidos HTTP e conexões novas, por IP. */
  requestBurst: 120,
  requestRefillMs: 250,
  registerBurst: 20,
  registerRefillMs: 60_000,
  trustProxy: false,
  ...ARENA_DEFAULTS,
};
/** Recusas seguidas antes de derrubar quem não para de mandar. */
const MAX_REFUSED = 100;
/** Quanto pesa cada mensagem no limite. As que não estão aqui custam 1. */
const MESSAGE_COST = { RESYNC: 5, JOIN_QUEUE: 5, CREATE_ROOM: 5, CREATE_BOT: 5, JOIN_ROOM: 5, REJOIN: 3 };
/** Quem cai até este tempo depois de um travamento caiu por causa dele. */
const EXCUSE_MS = 10_000;
/** Com a rede do cliente entupida, pula instantâneos em vez de acumular memória. */
const MAX_BUFFERED_BYTES = 512 * 1024;

// ─── Conexão ─────────────────────────────────────────────────────────────────

class Client {
  constructor(socket, ip, options) {
    this.socket = socket;
    this.ip = ip;
    this.now = options.now;
    this.room = null;
    this.seat = null;
    this.alive = true;
    this.idleSince = options.now();
    this.bucket = new TokenBuckets(options.messageBurst, options.messageRefillMs, options.now);
    this.refused = 0;
  }

  send(message) {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(message));
  }

  error(code, message) {
    this.send({ type: 'ERROR', code, message });
  }

  close(code, reason) {
    this.socket.close(code, reason);
  }

  /** Levanta da sala sem fechar a conexão. */
  stand() {
    this.room = null;
    this.seat = null;
    this.idleSince = this.now();
  }

  congested() {
    return this.socket.bufferedAmount > MAX_BUFFERED_BYTES;
  }

  /** false quando passou do limite. Avisa uma vez por rajada e derruba quem insiste. */
  allow(cost) {
    if (this.bucket.take('mensagens', cost)) {
      this.refused = 0;
      return true;
    }
    if (++this.refused === 1) this.error('RATE_LIMIT', 'Mensagens demais.');
    else if (this.refused > MAX_REFUSED) this.socket.terminate();
    return false;
  }
}

// ─── Servidor ────────────────────────────────────────────────────────────────

const megabytes = (bytes) => Math.round(bytes / 104_857.6) / 10;
/** Processador que o processo já gastou. */
const processorMs = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

/**
 * Sobe o servidor e resolve quando ele está ouvindo. Porta 0 escolhe uma livre. As opções existem para os testes
 * encurtarem os relógios.
 */
export async function startUtMatchServer(port = Number(process.env.PORT ?? 8787), overrides = {}) {
  const options = { ...DEFAULTS, ...overrides };
  const arena = new Arena(options, options.now);
  const rooms = new Map();
  const clients = new Set();
  const clientsPerIp = new Map();
  const limits = {
    requests: new TokenBuckets(options.requestBurst, options.requestRefillMs, options.now),
    register: new TokenBuckets(options.registerBurst, options.registerRefillMs, options.now),
  };
  const ipOf = (request) => clientIp(request, options.trustProxy);
  const startedAt = Date.now();
  let queue = [];

  const stats = () => ({ rooms: rooms.size, queue: queue.length, clients: clients.size, accounts: arena.store.size });
  const health = () => {
    const { rss, heapUsed } = process.memoryUsage();
    return {
      ok: true, ...stats(), pendingSims: arena.pendingSims, uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      memory: { rssMb: megabytes(rss), heapUsedMb: megabytes(heapUsed) },
      // Disco cheio ou sem permissão: as contas seguem na memória, mas se perdem ao reiniciar.
      storage: !options.dataDir ? 'MEMORIA' : arena.store.lastError ? 'FALHA' : 'DISCO',
    };
  };

  const http = createServer({ requestTimeout: 10_000, headersTimeout: 10_000, keepAliveTimeout: options.keepAliveMs, maxHeaderSize: 8 * 1024 },
    createHttpHandler({ arena, health, limits, ipOf }));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });

  // Recusa antes do handshake: conexão a mais não chega a ocupar memória.
  http.on('upgrade', (request, socket, head) => {
    const ip = ipOf(request);
    const full = clients.size >= options.maxClients;
    if (full || (clientsPerIp.get(ip) ?? 0) >= options.maxClientsPerIp || !limits.requests.take(ip)) {
      socket.on('error', () => {});
      socket.end(`HTTP/1.1 ${full ? '503 Service Unavailable' : '429 Too Many Requests'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => connected(ws, ip));
  });

  // ─── Relógio ───────────────────────────────────────────────────────────────

  let loop = null;
  let last = 0;
  let lastSpent = 0;
  let sinceMatching = 0;

  /** O relógio só anda com sala ou fila. Servidor vazio não gasta CPU. */
  function wake() {
    if (loop) return;
    last = performance.now();
    lastSpent = processorMs();
    loop = setInterval(tick, options.tickMs);
  }

  /** O servidor ficou sem rodar e os clientes largaram a conexão: a culpa não é deles. */
  function excuse(now) {
    if (!loop || now - last <= options.stallMs) return false;
    for (const room of rooms.values()) room.excuseMs = EXCUSE_MS;
    return true;
  }

  function tick() {
    const now = performance.now();
    const spent = processorMs();
    // Muita parede e pouco processador é a máquina sem folga; os dois parecidos é conta pesada nossa.
    if (excuse(now)) console.warn(`[ut-server] ${Math.round(now - last)} ms sem rodar, ${Math.round(spent - lastSpent)} ms de processador`);
    // Um engasgo do processo não vira um salto no jogo.
    const dt = Math.min(now - last, options.tickMs * 5);
    last = now;
    lastSpent = spent;
    if (++sinceMatching >= 5) matchQueue(Date.now());
    for (const room of [...rooms.values()]) {
      try {
        room.update(dt);
      } catch (error) {
        // Uma sala com defeito fecha sozinha; as outras continuam.
        console.error(`[ut-server] sala ${room.code}`, error);
        room.close();
      }
    }
    if (rooms.size || queue.length) return;
    clearInterval(loop);
    loop = null;
  }

  // ─── Fila ──────────────────────────────────────────────────────────────────

  function createRoom(fromQueue) {
    let code;
    do code = roomCode(randomInt);
    while (rooms.has(code));
    const room = new Room(code, options, () => rooms.delete(code), fromQueue ? arena : null);
    // Sala por código é amistoso, sem pontos ranked. Só a fila é ranked. O treino se marca sozinho como treino.
    rooms.set(code, room);
    wake();
    return room;
  }

  const queued = (client) => queue.some((q) => q.client === client);
  function leaveQueue(client) {
    if (!queued(client)) return;
    queue = queue.filter((q) => q.client !== client);
    client.idleSince = options.now();
  }

  const arenaFor = ({ club }) => arena.opponents(club.accountId && arena.store.get(club.accountId), club.profile.elo);

  /** Pareia por ELO (ut-queue.ts). */
  function matchQueue(now) {
    sinceMatching = 0;
    for (const entry of [...queue]) {
      if (!queue.includes(entry)) continue;
      const waited = now - entry.since;
      if (waited >= options.queueTimeoutMs) {
        leaveQueue(entry.client);
        entry.client.send({ type: 'QUEUE_TIMEOUT', arena: arenaFor(entry) });
        continue;
      }
      const { profile } = entry.club;
      // Duas abas da mesma conta não jogam uma contra a outra.
      const stranger = (q) => q !== entry && (!q.club.accountId || q.club.accountId !== entry.club.accountId);
      const [rival] = queue.filter((q) => stranger(q) && canMeet(profile, q.club.profile, Math.max(now - q.since, waited)))
        .sort((a, b) => eloGap(profile, a.club.profile) - eloGap(profile, b.club.profile));
      if (rival && rooms.size < options.maxRooms) {
        queue = queue.filter((q) => q !== entry && q !== rival);
        const room = createRoom(true);
        for (const { client, club, delta } of [entry, rival]) room.addSeat(client, club, delta);
        room.start();
      } else if (waited >= options.arenaOfferMs && !entry.offered) {
        entry.offered = true;
        entry.client.send({ type: 'ARENA_OFFER', opponents: arenaFor(entry) });
      }
    }
  }

  // ─── Mensagens ─────────────────────────────────────────────────────────────

  /** Página aberta antes de uma atualização fala outra versão. Melhor um aviso do que uma partida sem ninguém na tela. */
  function outdated(client, { protocol = 1 }) {
    if (protocol === PROTOCOL) return false;
    client.error('OUTDATED', protocol < PROTOCOL ? 'Esta versão do jogo é antiga. Recarregue a página para jogar online.' : 'O servidor ainda está atualizando. Tente de novo em alguns minutos.');
    return true;
  }

  function enter(client, message, use) {
    if (client.room || queued(client)) return client.error('ALREADY_IN_ROOM', 'Você já está numa sala ou na fila.');
    if (outdated(client, message)) return undefined;
    const account = message.account == null ? null : arena.authenticate(message.account);
    if (message.account != null && !account) return client.error('BAD_ACCOUNT', 'Conta da Arena não reconhecida.');
    const club = arena.liveClub(message.club, account);
    if (!club) return client.error('BAD_SQUAD', 'Quinteto inválido: são cinco cartas de jogadores diferentes.');
    if (message.type !== 'JOIN_ROOM' && rooms.size >= options.maxRooms) return client.error('SERVER_FULL', 'Servidor cheio. Tente de novo em instantes.');
    return use(club, message.delta === true);
  }

  const findRoom = (code) => (typeof code === 'string' && ROOM_CODE_PATTERN.test(code.toUpperCase()) ? rooms.get(code.toUpperCase()) : undefined);

  const lobby = {
    JOIN_QUEUE: (client, message) => enter(client, message, (club, delta) => {
      queue.push({ client, club, delta, since: Date.now(), offered: false });
      client.send({ type: 'QUEUED', position: queue.length });
      wake();
      matchQueue(Date.now());
    }),
    LEAVE_QUEUE: (client) => {
      leaveQueue(client);
      client.send({ type: 'QUEUE_LEFT' });
    },
    CREATE_ROOM: (client, message) => enter(client, message, (club, delta) => {
      const room = createRoom(false);
      room.friendly = true;
      client.send(room.createdMessage(room.addSeat(client, club, delta)));
    }),
    CREATE_BOT: (client, message) => enter(client, message, (club, delta) => {
      const room = createRoom(false);
      room.addSeat(client, club, delta);
      seatBot(room);
      room.start();
    }),
    JOIN_ROOM: (client, message) => enter(client, message, (club, delta) => {
      const room = findRoom(message.roomCode);
      if (!room) return client.error('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');
      if (room.phase !== 'LOBBY' || room.seats.length !== 1) return client.error('ROOM_FULL', 'Esta sala já está completa.');
      // Quem espera alguém pelo código abriu um amistoso.
      room.friendly = true;
      room.addSeat(client, club, delta);
      return room.start();
    }),
    REJOIN: (client, message) => {
      const room = findRoom(message.roomCode);
      const token = message.reconnectToken ?? message.token;
      const seat = typeof token === 'string' && room?.seats.find((s) => s.token === token);
      if (!seat || client.room) return client.error('ROOM_NOT_FOUND', 'Esta partida não existe mais.');
      if (outdated(client, message)) return undefined;
      leaveQueue(client);
      return room.rejoin(seat, client, message.delta === true);
    },
    PING: (client) => client.send({ type: 'PONG' }),
  };

  function receive(client, raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      message = null;
    }
    const type = message && typeof message === 'object' ? message.type : null;
    if (!client.allow(typeof type === 'string' && Object.hasOwn(MESSAGE_COST, type) ? MESSAGE_COST[type] : 1)) return undefined;
    if (typeof type === 'string' && Object.hasOwn(lobby, type)) return lobby[type](client, message);
    if (!isSeatMessage(type)) return client.error('BAD_MESSAGE', 'Mensagem desconhecida.');
    const { room, seat } = client;
    if (!room || !seat) return client.error('NOT_ALLOWED', 'Você não está numa partida.');
    const refusal = handleSeat(room, seat, message);
    if (refusal) client.error(...refusal);
    return undefined;
  }

  function connected(socket, ip) {
    const client = new Client(socket, ip, options);
    clients.add(client);
    clientsPerIp.set(ip, (clientsPerIp.get(ip) ?? 0) + 1);
    socket.on('message', (data, isBinary) => {
      client.alive = true;
      try {
        receive(client, isBinary ? '' : data.toString());
      } catch (error) {
        console.error('[ut-server] mensagem', error);
        client.error('BAD_MESSAGE', 'Não foi possível processar a mensagem.');
      }
    });
    socket.on('pong', () => { client.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clients.delete(client);
      const left = clientsPerIp.get(ip) - 1;
      if (left) clientsPerIp.set(ip, left);
      else clientsPerIp.delete(ip);
      leaveQueue(client);
      // Na volta de um travamento, as quedas chegam antes da próxima batida do relógio.
      excuse(performance.now());
      if (client.seat) client.room.disconnect(client.seat);
    });
  }

  // ─── Rotinas ───────────────────────────────────────────────────────────────

  let pinged = performance.now();
  const heartbeat = setInterval(() => {
    const now = performance.now();
    // Se quem travou foi o servidor, as respostas ainda estão por ler: pergunta de novo.
    const late = now - pinged > options.heartbeatMs * 1.5;
    pinged = now;
    for (const client of clients) {
      if (!client.alive && !late) client.socket.terminate();
      else {
        client.alive = false;
        client.socket.ping();
      }
    }
  }, options.heartbeatMs);

  const gc = setInterval(() => {
    const now = options.now();
    for (const client of clients) if (!client.room && !queued(client) && now - client.idleSince > options.idleClientMs) client.close(1000, 'ocioso');
    limits.requests.sweep();
    limits.register.sweep();
    arena.sweep();
  }, options.gcMs);

  await new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, resolve);
  }).catch((error) => {
    clearInterval(heartbeat);
    clearInterval(gc);
    throw error;
  });
  const bound = http.address().port;
  let closing = null;
  return {
    port: bound,
    url: `ws://localhost:${bound}`,
    stats,
    close: () => (closing ??= (async () => {
      for (const timer of [loop, heartbeat, gc]) clearInterval(timer);
      // Quem está jogando sabe na hora que a partida não conta, em vez de tentar voltar a uma sala que sumiu.
      for (const room of [...rooms.values()]) if (room.playing) room.close();
      const stopped = new Promise((resolve) => { http.close(resolve); });
      for (const client of clients) client.socket.terminate();
      // Responde o que está no meio antes de cortar, e grava as contas por último.
      await arena.close();
      http.closeAllConnections();
      await stopped;
    })()),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { UT_DATA_DIR, UT_TRUST_PROXY, UT_MAX_ROOMS } = process.env;
  loadStages();
  const server = await startUtMatchServer(undefined, {
    dataDir: UT_DATA_DIR || null, trustProxy: UT_TRUST_PROXY === '1', ...(Number(UT_MAX_ROOMS) > 0 ? { maxRooms: Number(UT_MAX_ROOMS) } : {}),
  });
  console.log(`[ut-server] Ultimate Team na porta ${server.port}`);
  if (!UT_DATA_DIR) console.warn('[ut-server] UT_DATA_DIR não definido: as contas da Arena ficam só na memória.');
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void server.close().then(() => process.exit(0)));
}
