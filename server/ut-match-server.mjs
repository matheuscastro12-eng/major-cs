// Servidor autoritativo do PvP do Ultimate Team.
//
//   npm run ut-server            porta 8787, ou PORT
//   GET /health                  { ok, rooms, queue }
//
// Roda a MESMA engine da partida 3D, importada em TypeScript: precisa de Node 22.18 ou mais novo, que remove os tipos
// sozinho. O cliente manda só intenções e ids de cartas; overall, química, sorteio e placar nascem aqui.
// Limite conhecido: não há contas, então ELO e posse das cartas são os que o cliente declara.
import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createVetoState } from '../src/v3/data/initialState.ts';
import { findPlan, MAP_IDS } from '../src/v3/data/maps.ts';
import { applyVeto } from '../src/v3/engine/career.ts';
import {
  applyLiveQuickCall, applyTacticalTimeout, createLiveMatchFromLineups, startNextRound, tickLiveMatch,
} from '../src/v3/engine/liveMatch.ts';
import {
  buildOnlineResult, comparePlans, isBuyType, mirrorMatch, mirrorVeto, redactMatch, utClubInfo, utLineup, verifyOnlineClub,
} from '../src/v3/engine/ut/pvp.ts';
import { ROOM_CODE_PATTERN } from '../src/v3/engine/ut/protocol.ts';

const DEFAULTS = {
  vetoTurnMs: 15_000,
  freezeMs: 10_000,
  timeoutMs: 30_000,
  timeoutsPerTeam: 2,
  tickMs: 200,
  /** Segundos de jogo por segundo real. */
  simSpeed: 2,
  queueTimeoutMs: 45_000,
  /** Tempo total que cada jogador pode passar desconectado numa partida. */
  reconnectGraceMs: 45_000,
  maxRooms: 500,
};
const LOBBY_TTL_MS = 10 * 60_000;
const FINISHED_TTL_MS = 60_000;
const HEARTBEAT_MS = 15_000;
const MAX_MESSAGES_PER_SEC = 25;
const MAX_CALLS_PER_ROUND = 3;
/** Com a rede do cliente entupida, pula instantâneos em vez de acumular memória. */
const MAX_BUFFERED_BYTES = 512 * 1024;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const QUICK_CALLS = ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', 'SAVE'];

const metas = new Map(MAP_IDS.map((id) => [
  id, JSON.parse(readFileSync(new URL(`../public/maps3d/${id}_meta.json`, import.meta.url), 'utf8')),
]));

const seconds = (ms) => Math.max(0, Math.ceil(ms / 1000));

// ─── Sala ────────────────────────────────────────────────────────────────────

class Room {
  constructor(code, options, onClose) {
    this.code = code;
    this.options = options;
    this.onClose = onClose;
    this.matchId = `pvp-${randomUUID()}`;
    this.phase = 'LOBBY';
    this.clockMs = LOBBY_TTL_MS;
    /** seats[0] é o USER da engine: bane primeiro e começa de TR. */
    this.seats = [];
    this.veto = null;
    this.match = null;
    this.timeoutBy = null;
    this.seq = 0;
    this.sinceBroadcastMs = 0;
    this.closed = false;
  }

  // Envio

  send(seat, message) {
    seat.client?.send(message);
  }

  sendAll(build) {
    for (const seat of this.seats) this.send(seat, build(seat));
  }

  rival(seat) {
    return this.seats.find((s) => s !== seat);
  }

  joinMessage(seat) {
    return { type: 'ROOM_JOINED', roomCode: this.code, token: seat.token, opponent: this.rival(seat).profile };
  }

  // Entrada

  addSeat(client, club) {
    const seat = {
      ...club, client, token: randomUUID(), graceMs: this.options.reconnectGraceMs, timeoutsLeft: this.options.timeoutsPerTeam,
      decision: null, planId: null, comms: [], calls: 0,
    };
    client.room = this;
    client.seat = seat;
    this.seats.push(seat);
    return seat;
  }

  start() {
    // Moeda para quem bane primeiro e começa de TR.
    if (randomInt(2)) this.seats.reverse();
    this.sendAll((seat) => this.joinMessage(seat));
    this.phase = 'VETO';
    this.veto = createVetoState('BO1');
    this.clockMs = this.options.vetoTurnMs;
    this.sendVeto(false);
  }

  // Veto

  vetoMessage(seat, autoBan) {
    const first = seat === this.seats[0];
    return {
      type: 'VETO_STATE', veto: first ? this.veto : mirrorVeto(this.veto), autoBan, secondsLeft: this.veto.completed ? 0 : seconds(this.clockMs),
      yourTurn: !this.veto.completed && (this.veto.nextTurn === 'USER') === first,
    };
  }

  sendVeto(autoBan) {
    this.sendAll((seat) => this.vetoMessage(seat, autoBan));
  }

  ban(mapId, autoBan = false) {
    this.veto = applyVeto(this.veto, mapId);
    this.clockMs = this.options.vetoTurnMs;
    this.sendVeto(autoBan);
    if (!this.veto.completed) return;
    this.seed = randomInt(2 ** 32);
    this.match = this.createMatch();
    this.beginFreeze();
  }

  createMatch(orders) {
    const [home, away] = this.seats;
    return createLiveMatchFromLineups({
      id: this.matchId, mapId: this.veto.pickedMaps[0], opponent: this.clubInfo(away), stageLabel: 'RIVALS • PVP AO VIVO',
      user: utLineup(home.squad, 'a'), rival: utLineup(away.squad, 'b'), userMorale: 70, startRound: 1, seed: this.seed, orders,
    });
  }

  clubInfo(seat) {
    const { clubName, clubTag, elo } = seat.profile;
    return utClubInfo(`ut-${seat === this.seats[0] ? 'a' : 'b'}`, clubName, clubTag, elo);
  }

  // Freeze-time

  get nextRound() {
    return this.match.roundPhase === 'ended' ? this.match.round + 1 : this.match.round;
  }

  /** Lado do jogador no round pedido. A troca é depois do 12. */
  sideOf(seat, round) {
    return (seat === this.seats[0]) === (round <= 12) ? 'TR' : 'CT';
  }

  beginFreeze() {
    this.phase = 'FREEZE';
    this.clockMs = this.options.freezeMs;
    for (const seat of this.seats) Object.assign(seat, { decision: null, planId: null, calls: 0 });
    this.sendAll((seat) => this.freezeMessage(seat));
    this.broadcast();
  }

  freezeMessage(seat) {
    const { match, nextRound: round } = this;
    const mine = seat === this.seats[0] ? match.userSide : match.userSide === 'TR' ? 'CT' : 'TR';
    const [scoreYou, scoreOpponent] = mine === 'TR' ? [match.scoreTR, match.scoreCT] : [match.scoreCT, match.scoreTR];
    return { type: 'FREEZE_START', round, mapId: match.mapId, side: this.sideOf(seat, round), secondsLeft: seconds(this.clockMs), scoreYou, scoreOpponent };
  }

  startRound() {
    const round = this.nextRound;
    const buy = {};
    for (const seat of this.seats) {
      seat.planId = seat.decision?.planId ?? null;
      // Quem não decidiu a tempo compra o completo, sem plano.
      buy[this.sideOf(seat, round)] = seat.decision?.buyType ?? 'FULL';
    }
    const attacker = this.seats.find((s) => this.sideOf(s, round) === 'TR');
    const orders = { buy, trPlanId: attacker.planId };
    this.match = this.match.roundPhase === 'ended' ? startNextRound(this.match, orders) : this.createMatch(orders);
    this.applyPlanBonus();
    this.phase = 'LIVE';
    this.broadcast();
  }

  /** O bônus dos dois planos entra num número só, na perspectiva do USER da engine. */
  applyPlanBonus() {
    const [home, away] = this.seats;
    const homeAttacks = this.match.userSide === 'TR';
    const [attacker, defender] = homeAttacks ? [home, away] : [away, home];
    const bonus = comparePlans(this.match.mapId, attacker.planId, defender.planId);
    this.match = { ...this.match, tacticalBonus: homeAttacks ? bonus : 0 - bonus, activePlanId: null, activeCalloutLabel: null };
  }

  // Ao vivo

  /** Roda uma ação da engine e devolve a fala nova do IGL, que não pode aparecer para o rival. */
  runPrivately(change) {
    const before = this.match.liveComms;
    const next = change(this.match);
    const [line] = next.liveComms.length && next.liveComms[0] !== before[0] ? next.liveComms : [];
    this.match = { ...next, liveComms: before };
    return line;
  }

  quickCall(seat, call) {
    const { match } = this;
    if (seat.calls >= MAX_CALLS_PER_ROUND) return 'Limite de chamadas neste round.';
    const line = this.runPrivately((m) => applyLiveQuickCall(m, this.sideOf(seat, m.round), call));
    if (!line) return 'Ninguém vivo para ouvir a chamada.';
    seat.calls++;
    seat.comms = [line, ...seat.comms].slice(0, 12);
    this.send(seat, { type: 'QUICK_CALL_ACK', call, round: match.round });
    return null;
  }

  timeoutsFor(seat) {
    return { you: seat.timeoutsLeft, opponent: this.rival(seat).timeoutsLeft };
  }

  timeoutMessage(seat) {
    return {
      type: 'TIMEOUT_START', by: seat === this.timeoutBy ? 'YOU' : 'OPPONENT', secondsLeft: seconds(this.clockMs), timeoutsLeft: this.timeoutsFor(seat),
    };
  }

  requestTimeout(seat) {
    seat.timeoutsLeft--;
    this.timeoutBy = seat;
    this.phase = 'TIMEOUT';
    this.clockMs = this.options.timeoutMs;
    this.sendAll((s) => this.timeoutMessage(s));
    this.broadcast();
  }

  resumeTimeout(planId) {
    const seat = this.timeoutBy;
    if (planId) {
      const first = seat === this.seats[0];
      const { quickCall } = this.match;
      this.runPrivately((m) => (first ? applyTacticalTimeout(m, planId)
        // A engine só aplica plano para o USER: espelha, aplica e desfaz o espelho.
        : mirrorMatch(applyTacticalTimeout(mirrorMatch(m, this.clubInfo(this.seats[0])), planId), this.clubInfo(this.seats[1]))));
      seat.planId = planId;
      // O plano novo cancela só a chamada de quem pediu a pausa.
      if (quickCall && quickCall.side !== this.sideOf(seat, this.match.round)) this.match = { ...this.match, quickCall };
      this.applyPlanBonus();
    }
    this.timeoutBy = null;
    this.phase = 'LIVE';
    this.sendAll(() => ({ type: 'TIMEOUT_END' }));
    this.broadcast();
  }

  simulate(dtMs) {
    const meta = metas.get(this.match.mapId);
    let left = (dtMs / 1000) * this.options.simSpeed;
    // Para no fim do round: o próximo só começa depois do freeze-time.
    while (left > 1e-9 && !this.match.finished && this.match.roundPhase !== 'ended') {
      this.match = tickLiveMatch(this.match, Math.min(0.4, left), meta);
      left -= 0.4;
    }
    if (this.match.finished) this.finish(this.match.winner === 'USER' ? this.seats[0] : this.seats[1], false);
    else if (this.match.roundPhase === 'ended') this.beginFreeze();
    else this.broadcast();
  }

  viewFor(seat) {
    return seat === this.seats[0] ? this.match : mirrorMatch(this.match, this.clubInfo(this.seats[0]));
  }

  stateMessage(seat) {
    const match = redactMatch(this.viewFor(seat), { planId: seat.planId, comms: seat.comms });
    return {
      type: 'MATCH_STATE', seq: this.seq, phase: this.phase, secondsLeft: seconds(this.clockMs), opponentConnected: !!this.rival(seat).client,
      timeoutsLeft: this.timeoutsFor(seat), match: { ...match, paused: this.phase !== 'LIVE' || this.seats.some((s) => !s.client) },
    };
  }

  broadcast() {
    if (!this.match) return;
    this.seq++;
    this.sinceBroadcastMs = 0;
    for (const seat of this.seats) if (seat.client && !seat.client.congested()) this.send(seat, this.stateMessage(seat));
  }

  // Fim

  finish(winner, forfeit) {
    this.phase = 'FINISHED';
    this.clockMs = FINISHED_TTL_MS;
    this.broadcast();
    for (const seat of this.seats) {
      seat.result = buildOnlineResult(
        this.matchId, this.match && this.viewFor(seat), seat === winner, seat.profile, this.rival(seat).profile, forfeit,
      );
      this.send(seat, { type: 'MATCH_END', result: seat.result });
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const seat of this.seats) {
      if (!seat.client) continue;
      this.send(seat, { type: 'ROOM_CLOSED' });
      seat.client.room = null;
      seat.client.seat = null;
      seat.client = null;
    }
    this.onClose(this);
  }

  get playing() {
    return this.phase !== 'LOBBY' && this.phase !== 'FINISHED';
  }

  // Conexão

  disconnect(seat) {
    seat.client = null;
    if (this.phase === 'LOBBY') this.close();
    else if (this.playing) {
      this.send(this.rival(seat), { type: 'OPPONENT_DISCONNECTED', graceSeconds: seconds(seat.graceMs) });
      this.broadcast();
    } else if (this.seats.every((s) => !s.client)) this.close();
  }

  leave(seat) {
    if (this.playing) this.finish(this.rival(seat), true);
    if (seat.client) {
      seat.client.room = null;
      seat.client.seat = null;
    }
    this.disconnect(seat);
  }

  rejoin(seat, client) {
    const previous = seat.client;
    if (previous) {
      // Aba nova com a mesma chave: a antiga sai sem contar como queda.
      previous.room = null;
      previous.seat = null;
      previous.close();
    }
    client.room = this;
    client.seat = seat;
    seat.client = client;
    this.send(seat, this.joinMessage(seat));
    if (!previous && this.playing) this.send(this.rival(seat), { type: 'OPPONENT_RECONNECTED' });
    if (this.phase === 'FINISHED') this.send(seat, { type: 'MATCH_END', result: seat.result });
    else if (this.phase === 'VETO') this.send(seat, this.vetoMessage(seat, false));
    else {
      if (this.phase === 'FREEZE') {
        this.send(seat, this.freezeMessage(seat));
        // Quem já tinha decidido precisa saber que a escolha continua trancada, e se o rival está pronto.
        if (seat.decision) this.send(seat, { type: 'FREEZE_ACK', round: this.nextRound, ...seat.decision });
        if (this.rival(seat).decision) this.send(seat, { type: 'OPPONENT_READY', round: this.nextRound });
      }
      if (this.phase === 'TIMEOUT') this.send(seat, this.timeoutMessage(seat));
      this.broadcast();
    }
  }

  // Relógio

  update(dtMs) {
    if (this.playing) {
      const missing = this.seats.filter((s) => !s.client);
      if (missing.length) {
        // Tudo congela enquanto alguém está fora. O saldo é da partida inteira: cair de propósito não rende pausa infinita.
        for (const seat of missing) seat.graceMs -= dtMs;
        const [out] = missing.filter((s) => s.graceMs <= 0).sort((a, b) => a.graceMs - b.graceMs);
        if (out) this.finish(this.rival(out), true);
        return;
      }
    }
    if (this.phase === 'LIVE') return void this.simulate(dtMs);
    this.clockMs -= dtMs;
    this.sinceBroadcastMs += dtMs;
    const expired = this.clockMs <= 0;
    if (this.phase === 'LOBBY' || this.phase === 'FINISHED') {
      if (expired) this.close();
    } else if (this.phase === 'VETO') {
      if (expired) this.ban(this.veto.available[randomInt(this.veto.available.length)], true);
    } else if (this.phase === 'FREEZE' && (expired || this.seats.every((s) => s.decision))) {
      this.startRound();
    } else if (this.phase === 'TIMEOUT' && expired) {
      this.resumeTimeout(null);
    } else if (this.sinceBroadcastMs >= 1000) {
      this.broadcast();
    }
  }
}

// ─── Conexão ─────────────────────────────────────────────────────────────────

class Client {
  constructor(socket) {
    this.socket = socket;
    this.room = null;
    this.seat = null;
    this.alive = true;
    this.windowStart = 0;
    this.messages = 0;
  }

  send(message) {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(message));
  }

  error(code, message) {
    this.send({ type: 'ERROR', code, message });
  }

  close() {
    this.socket.close();
  }

  congested() {
    return this.socket.bufferedAmount > MAX_BUFFERED_BYTES;
  }

  /** true quando passou do limite neste segundo. */
  flooding(now) {
    if (now - this.windowStart >= 1000) {
      this.windowStart = now;
      this.messages = 0;
    }
    return ++this.messages > MAX_MESSAGES_PER_SEC;
  }
}

// ─── Servidor ────────────────────────────────────────────────────────────────

/**
 * Sobe o servidor e resolve quando ele está ouvindo. Porta 0 escolhe uma livre. As opções existem para os testes
 * encurtarem os relógios.
 */
export async function startUtMatchServer(port = Number(process.env.PORT ?? 8787), overrides = {}) {
  const options = { ...DEFAULTS, ...overrides };
  const rooms = new Map();
  const clients = new Set();
  let queue = [];

  const http = createServer((request, response) => {
    const healthy = request.method === 'GET' && request.url === '/health';
    response.writeHead(healthy ? 200 : 404, { 'content-type': 'application/json' });
    response.end(JSON.stringify(healthy ? { ok: true, rooms: rooms.size, queue: queue.length } : { ok: false }));
  });
  const wss = new WebSocketServer({ server: http, maxPayload: 16 * 1024 });

  function createRoom() {
    let code;
    do code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    while (rooms.has(code));
    const room = new Room(code, options, () => rooms.delete(code));
    rooms.set(code, room);
    return room;
  }

  const leaveQueue = (client) => { queue = queue.filter((q) => q.client !== client); };

  /** Pareia por ELO. A janela começa em 100 pontos e abre 15 por segundo de espera; na mesma divisão, abre mais. */
  function matchQueue(now) {
    for (const entry of [...queue]) {
      if (!queue.includes(entry)) continue;
      if (now - entry.since >= options.queueTimeoutMs) {
        leaveQueue(entry.client);
        entry.client.send({ type: 'QUEUE_TIMEOUT' });
        continue;
      }
      const gap = (q) => Math.abs(q.club.profile.elo - entry.club.profile.elo);
      const reach = (q) => 100 + (Math.max(now - q.since, now - entry.since) / 1000) * 15
        + (q.club.profile.division === entry.club.profile.division ? 100 : 0);
      const [rival] = queue.filter((q) => q !== entry && gap(q) <= reach(q)).sort((a, b) => gap(a) - gap(b));
      if (!rival || rooms.size >= options.maxRooms) continue;
      leaveQueue(entry.client);
      leaveQueue(rival.client);
      const room = createRoom();
      room.addSeat(entry.client, entry.club);
      room.addSeat(rival.client, rival.club);
      room.start();
    }
  }

  function enter(client, message, use) {
    if (client.room || queue.some((q) => q.client === client)) return client.error('ALREADY_IN_ROOM', 'Você já está numa sala ou na fila.');
    const club = verifyOnlineClub(message.club);
    if (!club) return client.error('BAD_SQUAD', 'Quinteto inválido: são cinco cartas de jogadores diferentes.');
    if (message.type !== 'JOIN_ROOM' && rooms.size >= options.maxRooms) return client.error('SERVER_FULL', 'Servidor cheio. Tente de novo em instantes.');
    return use(club);
  }

  const findRoom = (code) => (typeof code === 'string' && ROOM_CODE_PATTERN.test(code.toUpperCase()) ? rooms.get(code.toUpperCase()) : undefined);

  const lobby = {
    JOIN_QUEUE: (client, message) => enter(client, message, (club) => {
      queue.push({ client, club, since: Date.now() });
      client.send({ type: 'QUEUED', position: queue.length });
      matchQueue(Date.now());
    }),
    LEAVE_QUEUE: (client) => {
      leaveQueue(client);
      client.send({ type: 'QUEUE_LEFT' });
    },
    CREATE_ROOM: (client, message) => enter(client, message, (club) => {
      const room = createRoom();
      const seat = room.addSeat(client, club);
      client.send({ type: 'ROOM_CREATED', roomCode: room.code, token: seat.token });
    }),
    JOIN_ROOM: (client, message) => enter(client, message, (club) => {
      const room = findRoom(message.roomCode);
      if (!room) return client.error('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');
      if (room.phase !== 'LOBBY' || room.seats.length !== 1) return client.error('ROOM_FULL', 'Esta sala já está completa.');
      room.addSeat(client, club);
      return room.start();
    }),
    REJOIN: (client, message) => {
      const room = findRoom(message.roomCode);
      const seat = room?.phase !== 'LOBBY' && room?.seats.find((s) => s.token === message.token);
      if (!seat || client.room) return client.error('ROOM_NOT_FOUND', 'Esta partida não existe mais.');
      leaveQueue(client);
      return room.rejoin(seat, client);
    },
    PING: (client) => client.send({ type: 'PONG' }),
  };

  /** Só para quem está sentado numa sala. Devolve [código, mensagem] quando recusa. */
  const inRoom = {
    VETO_BAN(room, seat, { mapId }) {
      const turn = room.phase === 'VETO' && (room.veto.nextTurn === 'USER') === (seat === room.seats[0]);
      if (!turn) return ['NOT_YOUR_TURN', 'Espere a sua vez no veto.'];
      if (!room.veto.available.includes(mapId)) return ['NOT_ALLOWED', 'Este mapa já saiu.'];
      return room.ban(mapId);
    },
    FREEZE_DECISION(room, seat, { round, buyType, planId = null }) {
      if (room.phase !== 'FREEZE' || round !== room.nextRound) return ['NOT_ALLOWED', 'O freeze-time deste round já acabou.'];
      if (seat.decision) return ['NOT_ALLOWED', 'Sua decisão já está trancada.'];
      if (!isBuyType(buyType) || (planId !== null && (typeof planId !== 'string' || !findPlan(room.match.mapId, planId)))) {
        return ['BAD_MESSAGE', 'Compra ou plano desconhecido.'];
      }
      seat.decision = { buyType, planId };
      room.send(seat, { type: 'FREEZE_ACK', round, buyType, planId });
      return room.send(room.rival(seat), { type: 'OPPONENT_READY', round });
    },
    QUICK_CALL(room, seat, { call }) {
      if (!QUICK_CALLS.includes(call)) return ['BAD_MESSAGE', 'Chamada desconhecida.'];
      if (room.phase !== 'LIVE') return ['NOT_ALLOWED', 'A chamada só vale com o round rolando.'];
      const problem = room.quickCall(seat, call);
      return problem ? ['NOT_ALLOWED', problem] : undefined;
    },
    REQUEST_TIMEOUT(room, seat) {
      if (room.phase !== 'LIVE') return ['NOT_ALLOWED', 'O timeout só pode ser pedido com o round rolando.'];
      if (seat.timeoutsLeft <= 0) return ['NO_TIMEOUTS', 'Seus timeouts acabaram.'];
      return room.requestTimeout(seat);
    },
    RESUME_TIMEOUT(room, seat, { planId = null }) {
      if (room.phase !== 'TIMEOUT' || room.timeoutBy !== seat) return ['NOT_ALLOWED', 'Só quem pediu o timeout pode encerrar.'];
      if (planId !== null && (typeof planId !== 'string' || !findPlan(room.match.mapId, planId))) return ['BAD_MESSAGE', 'Plano desconhecido.'];
      return room.resumeTimeout(planId);
    },
    LEAVE(room, seat) {
      room.leave(seat);
    },
  };

  function receive(client, raw) {
    if (client.flooding(Date.now())) return client.error('RATE_LIMIT', 'Mensagens demais.');
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      message = null;
    }
    const type = message && typeof message === 'object' ? message.type : null;
    if (typeof type === 'string' && Object.hasOwn(lobby, type)) return lobby[type](client, message);
    if (typeof type !== 'string' || !Object.hasOwn(inRoom, type)) return client.error('BAD_MESSAGE', 'Mensagem desconhecida.');
    const { room, seat } = client;
    if (!room || !seat) return client.error('NOT_ALLOWED', 'Você não está numa partida.');
    // Quem espera o rival na sala só pode sair.
    if (room.phase === 'LOBBY' && type !== 'LEAVE') return client.error('NOT_ALLOWED', 'Espere o adversário entrar.');
    const refusal = inRoom[type](room, seat, message);
    if (Array.isArray(refusal)) client.error(...refusal);
    return undefined;
  }

  wss.on('connection', (socket) => {
    const client = new Client(socket);
    clients.add(client);
    socket.on('message', (data) => {
      try {
        receive(client, data.toString());
      } catch (error) {
        console.error('[ut-server] mensagem', error);
        client.error('BAD_MESSAGE', 'Não foi possível processar a mensagem.');
      }
    });
    socket.on('pong', () => { client.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clients.delete(client);
      leaveQueue(client);
      if (client.seat) client.room.disconnect(client.seat);
    });
  });

  let last = performance.now();
  const loop = setInterval(() => {
    const now = performance.now();
    // Um engasgo do processo não vira um salto no jogo.
    const dt = Math.min(now - last, options.tickMs * 5);
    last = now;
    matchQueue(Date.now());
    for (const room of [...rooms.values()]) {
      try {
        room.update(dt);
      } catch (error) {
        // Uma sala com defeito fecha sozinha; as outras continuam.
        console.error(`[ut-server] sala ${room.code}`, error);
        room.close();
      }
    }
  }, options.tickMs);
  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) client.socket.terminate();
      else {
        client.alive = false;
        client.socket.ping();
      }
    }
  }, HEARTBEAT_MS);

  await new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, resolve);
  });
  const bound = http.address().port;
  return {
    port: bound,
    url: `ws://localhost:${bound}`,
    stats: () => ({ rooms: rooms.size, queue: queue.length, clients: clients.size }),
    close: () => {
      clearInterval(loop);
      clearInterval(heartbeat);
      for (const client of clients) client.socket.terminate();
      return new Promise((resolve) => { wss.close(() => http.close(() => resolve())); });
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startUtMatchServer();
  console.log(`[ut-server] PvP do Ultimate Team na porta ${server.port}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void server.close().then(() => process.exit(0)));
}
