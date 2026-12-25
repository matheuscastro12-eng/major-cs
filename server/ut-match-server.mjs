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
import { randomInt, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createVetoState } from '../src/v3/data/initialState.ts';
import { findPlan } from '../src/v3/data/maps.ts';
import { callWait, openCall } from '../src/v3/engine/calls.ts';
import { applyVeto } from '../src/v3/engine/career.ts';
import { matchupPp, TEAM_STYLES } from '../src/v3/engine/coach.ts';
import {
  applyLiveQuickCall, applyTacticalTimeout, createLiveMatchFromLineups, startNextRound, tickLiveMatch,
} from '../src/v3/engine/liveMatch.ts';
import { readRoundFacts } from '../src/v3/engine/matchCauses.ts';
import { swapsBy } from '../src/v3/engine/overtime.ts';
import { compact, diff } from '../src/v3/engine/ut/delta.ts';
import {
  buildOnlineResult, chemistryCard, chemistryPp, comparePlans, isBuyType, mirrorMatch, mirrorVeto, redactMatch, utClubInfo, utLineup, utTeamwork,
} from '../src/v3/engine/ut/pvp.ts';
import { PROTOCOL, ROOM_CODE_PATTERN } from '../src/v3/engine/ut/protocol.ts';
import { RoundTape, SeatTape } from '../src/v3/engine/ut/tapeWriter.ts';
import { weekOf } from '../src/v3/engine/ut/totw.ts';
import { Arena, ARENA_DEFAULTS } from './ut-arena.mjs';
import { createHttpHandler } from './ut-http.mjs';
import { clientIp, TokenBuckets } from './ut-limits.mjs';
import { loadStages, stagedMeta } from './ut-stage.mjs';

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
  lobbyTtlMs: 10 * 60_000,
  finishedTtlMs: 60_000,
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
  now: Date.now,
  ...ARENA_DEFAULTS,
};
/** Recusas seguidas antes de derrubar quem não para de mandar. */
const MAX_REFUSED = 100;
/** Quanto pesa cada mensagem no limite. As que não estão aqui custam 1. */
const MESSAGE_COST = { RESYNC: 5, JOIN_QUEUE: 5, CREATE_ROOM: 5, JOIN_ROOM: 5, REJOIN: 3 };
/** Segundos de jogo que o round ainda roda depois de decidido: a queda, o estouro e o desfecho da chamada na tela. */
const AFTER_SEC = 2.4;
/** Quem cai até este tempo depois de um travamento caiu por causa dele. */
const EXCUSE_MS = 10_000;
/** Com a rede do cliente entupida, pula instantâneos em vez de acumular memória. */
const MAX_BUFFERED_BYTES = 512 * 1024;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const QUICK_CALLS = ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', 'SAVE'];

const seconds = (ms) => Math.max(0, Math.ceil(ms / 1000));

// ─── Sala ────────────────────────────────────────────────────────────────────

class Room {
  /** arena só vem nas salas da fila: é ela que soma a partida nas contas. */
  constructor(code, options, onClose, arena = null) {
    this.arena = arena;
    this.code = code;
    this.options = options;
    this.onClose = onClose;
    this.matchId = `pvp-${randomUUID()}`;
    this.phase = 'LOBBY';
    this.clockMs = options.lobbyTtlMs;
    /** seats[0] é o USER da engine: bane primeiro e começa de TR. */
    this.seats = [];
    this.veto = null;
    this.match = null;
    this.timeoutBy = null;
    /** O que a engine grava a cada passo, e o que o round já rodou depois de decidido. */
    this.tape = new RoundTape();
    this.afterSec = 0;
    /** O que cada round teve, do lado de seats[1]. A engine só anota do lado do USER dela. */
    this.awayFacts = [];
    /** Cartas Em Chamas da semana em que a sala abriu. */
    this.week = weekOf(options.now());
    this.seq = 0;
    this.sinceBroadcastMs = 0;
    /** O servidor travou há pouco: quanto falta para uma queda voltar a ser de quem caiu. */
    this.excuseMs = 0;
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
    return { type: 'ROOM_JOINED', protocol: PROTOCOL, roomCode: this.code, token: seat.token, reconnectToken: seat.token, opponent: this.rival(seat).profile };
  }

  createdMessage(seat) {
    return { type: 'ROOM_CREATED', protocol: PROTOCOL, roomCode: this.code, token: seat.token, reconnectToken: seat.token };
  }

  // Entrada

  addSeat(client, club, delta) {
    const seat = {
      ...club, client, delta, sent: null, sentSeq: 0, delivered: false, token: randomUUID(), graceMs: this.options.reconnectGraceMs, excused: false, ending: null, timeoutsLeft: this.options.timeoutsPerTeam,
      // draft é o que está marcado na tela: vale se o tempo acabar antes de ele confirmar.
      decision: null, draft: null, planId: null, style: 'PADRAO', comms: [], tape: null, behind: false, duel: null, prep: [],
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
    for (const seat of this.seats) {
      // O tempo fora esperando o amigo não desconta do saldo da partida.
      seat.graceMs = this.options.reconnectGraceMs;
      if (!seat.client) this.sendGone(seat);
    }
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
    this.meta = stagedMeta(this.veto.pickedMaps[0]);
    this.seats.forEach((seat, i) => { seat.tape = new SeatTape(i); });
    this.match = this.createMatch();
    const [home, away] = this.seats;
    const pp = chemistryPp(home.squad, away.squad, home, away);
    if (pp) [home.prep, away.prep] = [[chemistryCard(pp)], [chemistryCard(0 - pp)]];
    this.beginFreeze();
  }

  createMatch(orders) {
    const [home, away] = this.seats;
    return createLiveMatchFromLineups({
      id: this.matchId, mapId: this.veto.pickedMaps[0], opponent: this.clubInfo(away), stageLabel: 'RIVALS • PVP AO VIVO',
      user: this.lineup(home, 'a'), rival: this.lineup(away, 'b'), userMorale: 70, startRound: 1, seed: this.seed, orders,
      ...utTeamwork(this.veto.pickedMaps[0], home.squad, away.squad, home, away),
    });
  }

  lineup({ squad, coachId, pairGames }, prefix) {
    return utLineup(squad, prefix, { coachId, pairGames, week: this.week });
  }

  clubInfo(seat) {
    const { clubName, clubTag, elo } = seat.profile;
    return utClubInfo(`ut-${seat === this.seats[0] ? 'a' : 'b'}`, clubName, clubTag, elo);
  }

  // Freeze-time

  get nextRound() {
    return this.match.roundPhase === 'ended' ? this.match.round + 1 : this.match.round;
  }

  /** Lado do jogador no round pedido, prorrogação incluída. */
  sideOf(seat, round) {
    return (seat === this.seats[0]) === (swapsBy(round) % 2 === 0) ? 'TR' : 'CT';
  }

  beginFreeze() {
    this.phase = 'FREEZE';
    this.clockMs = this.options.freezeMs;
    this.afterSec = 0;
    const duels = this.seats.map((seat) => this.duelOf(seat));
    this.seats.forEach((seat, i) => Object.assign(seat, { decision: null, draft: null, planId: null, duel: duels[i] }));
    this.sendAll((seat) => this.freezeMessage(seat));
    this.broadcast();
  }

  /** O que os dois planos e os dois estilos valeram no round que acabou. Já não é segredo: é assim que se lê o rival. */
  duelOf(seat) {
    const { match } = this;
    if (match.roundPhase !== 'ended') return null;
    const rival = this.rival(seat);
    const plans = this.sideOf(seat, match.round) === 'TR' ? comparePlans(match.mapId, seat.planId, rival.planId) : 0 - comparePlans(match.mapId, rival.planId, seat.planId);
    return {
      round: match.round, won: (match.roundLog.at(-1).winner === 'USER') === (seat === this.seats[0]),
      plan: { you: seat.planId, opponent: rival.planId, pp: plans }, style: { you: seat.style, opponent: rival.style, pp: matchupPp(seat.style, rival.style) },
    };
  }

  freezeMessage(seat) {
    const { match, nextRound: round } = this;
    const mine = seat === this.seats[0] ? match.userSide : match.userSide === 'TR' ? 'CT' : 'TR';
    const [scoreYou, scoreOpponent] = mine === 'TR' ? [match.scoreTR, match.scoreCT] : [match.scoreCT, match.scoreTR];
    return { type: 'FREEZE_START', round, mapId: match.mapId, side: this.sideOf(seat, round), secondsLeft: seconds(this.clockMs), scoreYou, scoreOpponent,
      // O estilo do round que já acabou não é mais segredo. No primeiro, null.
      rivalStyle: match.roundLog.length ? this.rival(seat).style : null, duel: seat.duel };
  }

  startRound() {
    const round = this.nextRound;
    const buy = {};
    const styles = {};
    for (const seat of this.seats) {
      const side = this.sideOf(seat, round);
      // Quem não confirmou a tempo joga com o que tinha marcado, e compra o completo.
      const choice = seat.decision ?? seat.draft;
      seat.planId = choice?.planId ?? null;
      styles[side] = seat.style = choice?.style ?? 'PADRAO';
      buy[side] = choice?.buyType ?? 'FULL';
    }
    const attacker = this.seats.find((s) => this.sideOf(s, round) === 'TR');
    const orders = { buy, trPlanId: attacker.planId, styles };
    this.match = this.match.roundPhase === 'ended' ? startNextRound(this.match, orders) : this.createMatch(orders);
    this.applyPlanBonus();
    // Quem avisa que o round abriu é o primeiro passo dele, já com o lugar de cada um.
    this.phase = 'LIVE';
  }

  /** O bônus dos dois planos e o confronto de estilos entram num número só, na perspectiva do USER da engine. */
  applyPlanBonus() {
    const [home, away] = this.seats;
    const homeAttacks = this.match.userSide === 'TR';
    const [attacker, defender] = homeAttacks ? [home, away] : [away, home];
    const plans = comparePlans(this.match.mapId, attacker.planId, defender.planId);
    const bonus = (homeAttacks ? plans : 0 - plans) + matchupPp(home.style, away.style);
    this.match = { ...this.match, tacticalBonus: bonus, activePlanId: null, activeCalloutLabel: null };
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

  /** A mesma regra da carreira: uma chamada a cada dez segundos de round, e salvar a qualquer hora. */
  quickCall(seat, call, wanted) {
    const { match } = this;
    const side = this.sideOf(seat, match.round);
    if (call === 'SAVE' ? openCall(match, side)?.call === 'SAVE' : callWait(match, side) > 0) return 'O time ainda está cumprindo a última chamada.';
    const line = this.runPrivately((m) => applyLiveQuickCall(m, side, call, wanted));
    if (!line) return 'Ninguém vivo para ouvir a chamada.';
    seat.comms = [line, ...seat.comms].slice(0, 12);
    this.send(seat, { type: 'QUICK_CALL_ACK', call, round: match.round, site: openCall(this.match, side).site });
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
      this.runPrivately((m) => (first ? applyTacticalTimeout(m, planId)
        // A engine só aplica plano para o USER: espelha, aplica e desfaz o espelho.
        : mirrorMatch(applyTacticalTimeout(mirrorMatch(m, this.clubInfo(this.seats[0])), planId), this.clubInfo(this.seats[1]))));
      seat.planId = planId;
      this.applyPlanBonus();
    }
    this.timeoutBy = null;
    this.phase = 'LIVE';
    this.sendAll(() => ({ type: 'TIMEOUT_END' }));
    this.broadcast();
  }

  simulate(dtMs) {
    let left = (dtMs / 1000) * this.options.simSpeed;
    // Decidido o round, a engine ainda roda um pouco e para: o próximo só começa depois do freeze-time.
    while (left > 1e-9 && this.afterSec < AFTER_SEC) {
      const step = Math.min(0.4, left);
      this.match = tickLiveMatch(this.match, step, this.meta);
      if (this.match.roundPhase === 'ended') this.afterSec += step;
      left -= step;
    }
    const { match } = this;
    const ended = match.roundPhase === 'ended';
    if (ended && this.awayFacts.length < match.roundLog.length) this.awayFacts.push(readRoundFacts(mirrorMatch(match, match.opponent)));
    this.broadcast(this.tape.take(match));
    if (!ended || this.afterSec < AFTER_SEC) return;
    if (match.finished) this.finish(match.winner === 'USER' ? this.seats[0] : this.seats[1], false);
    else this.beginFreeze();
  }

  viewFor(seat, match = this.match) {
    if (seat === this.seats[0]) return match;
    const view = mirrorMatch(match, this.clubInfo(this.seats[0]));
    return { ...view, roundLog: view.roundLog.map((r, i) => ({ ...r, facts: this.awayFacts[i] })) };
  }

  /** O que este jogador pode ver agora. light é a partida sem os quadros de replay, que não saem do servidor. */
  viewState(seat, light) {
    const match = redactMatch(this.viewFor(seat, light), { planId: seat.planId, comms: seat.comms, sight: seat.tape.sight(this.meta.stage, this.match), prep: seat.prep });
    // O round que decide a partida também roda até o fim na tela: a taça só aparece depois dele.
    const over = this.phase === 'FINISHED';
    return {
      phase: this.phase, secondsLeft: seconds(this.clockMs), opponentConnected: !!this.rival(seat).client, timeoutsLeft: this.timeoutsFor(seat),
      match: { ...match, speed: this.options.simSpeed, paused: this.phase !== 'LIVE' || this.seats.some((s) => !s.client), ...(over ? {} : { finished: false, winner: undefined }) },
    };
  }

  /** `slice` é o que a engine gravou desde o último envio. */
  broadcast(slice = null) {
    this.sinceBroadcastMs = 0;
    // No veto ainda não há partida, e quem espera a vez do outro precisa saber que a sala está viva.
    if (!this.match) return void this.sendAll(() => ({ type: 'BEAT' }));
    this.seq++;
    const light = { ...this.match, replayBuffer: [], highlights: [] };
    for (const seat of this.seats) {
      // O time dele vê e ouve o round mesmo com a rede fora.
      const tape = slice && seat.tape.cut(slice, this.match, this.meta.stage);
      // Rede entupida: pula. A próxima diferença parte do último estado que saiu, e o registro recomeça do último quadro.
      if (seat.client && !seat.client.congested()) this.sendState(seat, light, tape);
      else if (tape) seat.behind = true;
    }
  }

  /** Inteiro para quem não pediu delta ou ainda não tem base; para os outros, só o que mudou desde o último envio. */
  sendState(seat, light, fresh = null) {
    const state = this.viewState(seat, light);
    const tape = (seat.behind ? seat.tape.still(this.meta.stage, this.match.sim?.t ?? 0) : fresh) ?? undefined;
    seat.behind = false;
    if (!seat.delta) return void this.send(seat, { type: 'MATCH_STATE', seq: this.seq, ...state, tape });
    const next = compact(state, seat.sent);
    const patch = seat.sent && diff(seat.sent, next);
    if (!seat.sent) this.send(seat, { type: 'MATCH_STATE', seq: this.seq, ...next, tape });
    else if (patch || tape) this.send(seat, { type: 'DELTA', seq: this.seq, base: seat.sentSeq, patch: patch ?? undefined, tape });
    else return undefined;
    seat.sent = next;
    seat.sentSeq = this.seq;
    return undefined;
  }

  resync(seat) {
    Object.assign(seat, { sent: null, behind: true });
    if (this.match) this.sendState(seat, { ...this.match, replayBuffer: [], highlights: [] });
  }

  // Fim

  finish(winner, forfeit) {
    this.phase = 'FINISHED';
    this.clockMs = this.options.finishedTtlMs;
    // Quem fica precisa ver que acabou, mesmo com o round no meio.
    if (this.match && !this.match.finished) this.match = { ...this.match, finished: true, winner: winner === this.seats[0] ? 'USER' : 'OPPONENT' };
    this.broadcast();
    const light = this.match && { ...this.match, replayBuffer: [], highlights: [] };
    for (const seat of this.seats) {
      // Quem voltar agora vê o fim da partida, e não o round em que a conexão morreu.
      seat.ending = light && { type: 'MATCH_STATE', seq: this.seq, ...this.viewState(seat, light), tape: seat.tape.still(this.meta.stage, light.sim?.t ?? 0) };
      seat.result = buildOnlineResult(
        this.matchId, this.match && this.viewFor(seat), seat === winner, seat.profile, this.rival(seat).profile, forfeit,
      );
    }
    if (this.arena) {
      const ranked = this.arena.rankLivePair(this.seats[0].accountId, this.seats[1].accountId);
      for (const seat of this.seats) {
        const account = seat.accountId && this.arena.settleLive(seat.accountId, seat.squad, seat.result, ranked);
        if (account) seat.result.account = account;
      }
    }
    // A partida é o maior objeto da sala, e daqui em diante só o resultado interessa.
    this.match = null;
    for (const seat of this.seats) {
      seat.sent = null;
      this.deliver(seat);
    }
  }

  /** Enviar não prova que chegou: a conexão pode já ter morrido do outro lado. Quem recebe confirma com LEAVE. */
  deliver(seat) {
    if (seat.client) this.send(seat, { type: 'MATCH_END', result: seat.result });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const seat of this.seats) {
      if (!seat.client) continue;
      this.send(seat, { type: 'ROOM_CLOSED' });
      seat.client.stand();
      seat.client = null;
    }
    this.onClose(this);
  }

  get playing() {
    return this.phase !== 'LOBBY' && this.phase !== 'FINISHED';
  }

  /** O round está em jogo: nem parado, nem já decidido. */
  get rolling() {
    return this.phase === 'LIVE' && this.match.roundPhase !== 'ended';
  }

  // Conexão

  sendGone(seat) {
    this.send(this.rival(seat), { type: 'OPPONENT_DISCONNECTED', graceSeconds: seconds(seat.graceMs), excused: seat.excused });
  }

  disconnect(seat) {
    seat.client = null;
    seat.sent = null;
    seat.excused = this.excuseMs > 0;
    if (seat.excused) seat.graceMs = this.options.reconnectGraceMs;
    if (this.playing) {
      this.sendGone(seat);
      this.broadcast();
    } else if (this.phase === 'FINISHED' && this.seats.every((s) => !s.client && s.delivered)) this.close();
    // Na espera do amigo a sala continua: no celular, sair para mandar o código derruba a conexão.
  }

  leave(seat) {
    if (this.phase === 'LOBBY') return void this.close();
    if (this.playing) this.finish(this.rival(seat), true);
    seat.delivered = true;
    seat.client?.stand();
    return void this.disconnect(seat);
  }

  rejoin(seat, client, delta) {
    const previous = seat.client;
    if (previous) {
      // Aba nova com a mesma chave: a antiga sai sem contar como queda.
      previous.stand();
      previous.close();
    }
    client.room = this;
    client.seat = seat;
    Object.assign(seat, { client, delta, sent: null, behind: true, excused: false });
    if (this.phase === 'LOBBY') return void this.send(seat, this.createdMessage(seat));
    this.send(seat, this.joinMessage(seat));
    if (!previous && this.playing) this.send(this.rival(seat), { type: 'OPPONENT_RECONNECTED' });
    if (this.phase === 'FINISHED') {
      if (seat.ending) this.send(seat, seat.ending);
      this.deliver(seat);
    } else if (this.phase === 'VETO') this.send(seat, this.vetoMessage(seat, false));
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
    return undefined;
  }

  // Relógio

  /** Tudo congela enquanto alguém está fora. O saldo é da partida inteira: cair de propósito não rende pausa infinita. */
  hold(missing, dtMs) {
    for (const seat of missing) seat.graceMs -= dtMs;
    const out = missing.find((s) => s.graceMs <= 0);
    if (out) {
      // Os dois fora, ou um que o servidor derrubou: não há quem tenha perdido.
      if (missing.length > 1 || out.excused) this.close();
      else this.finish(this.rival(out), true);
      return;
    }
    if (this.sinceBroadcastMs < 1000) return;
    this.sinceBroadcastMs = 0;
    for (const seat of missing) this.sendGone(seat);
  }

  update(dtMs) {
    this.excuseMs -= dtMs;
    this.sinceBroadcastMs += dtMs;
    const missing = this.playing ? this.seats.filter((s) => !s.client) : [];
    if (missing.length) return this.hold(missing, dtMs);
    if (this.phase === 'LIVE') return this.simulate(dtMs);
    this.clockMs -= dtMs;
    const expired = this.clockMs <= 0;
    if (this.phase === 'LOBBY') {
      const [host] = this.seats;
      if (!host.client) host.graceMs -= dtMs;
      if (expired || host.graceMs <= 0) this.close();
    } else if (this.phase === 'FINISHED') {
      if (expired) this.close();
    } else if (this.phase === 'VETO' && expired) {
      this.ban(this.veto.available[randomInt(this.veto.available.length)], true);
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
    do code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    while (rooms.has(code));
    const room = new Room(code, options, () => rooms.delete(code), fromQueue ? arena : null);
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

  /** Pareia por ELO. A janela começa em 100 pontos e abre 15 por segundo de espera; na mesma divisão, abre mais. */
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
      const gap = (q) => Math.abs(q.club.profile.elo - entry.club.profile.elo);
      const reach = (q) => 100 + (Math.max(now - q.since, waited) / 1000) * 15 + (q.club.profile.division === entry.club.profile.division ? 100 : 0);
      // Duas abas da mesma conta não jogam uma contra a outra.
      const stranger = (q) => q !== entry && (!q.club.accountId || q.club.accountId !== entry.club.accountId);
      const [rival] = queue.filter((q) => stranger(q) && gap(q) <= reach(q)).sort((a, b) => gap(a) - gap(b));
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
      client.send(room.createdMessage(room.addSeat(client, club, delta)));
    }),
    JOIN_ROOM: (client, message) => enter(client, message, (club, delta) => {
      const room = findRoom(message.roomCode);
      if (!room) return client.error('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');
      if (room.phase !== 'LOBBY' || room.seats.length !== 1) return client.error('ROOM_FULL', 'Esta sala já está completa.');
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

  /** Só para quem está sentado numa sala. Devolve [código, mensagem] quando recusa. */
  const inRoom = {
    VETO_BAN(room, seat, { mapId }) {
      const turn = room.phase === 'VETO' && (room.veto.nextTurn === 'USER') === (seat === room.seats[0]);
      if (!turn) return ['NOT_YOUR_TURN', 'Espere a sua vez no veto.'];
      if (!room.veto.available.includes(mapId)) return ['NOT_ALLOWED', 'Este mapa já saiu.'];
      return room.ban(mapId);
    },
    FREEZE_DECISION(room, seat, { round, buyType, planId = null, style = 'PADRAO', draft = false }) {
      const late = room.phase !== 'FREEZE' || round !== room.nextRound;
      // O rascunho sai a cada clique, sem ninguém esperar resposta: o que chega tarde não vira aviso na tela.
      if (draft && (late || seat.decision)) return undefined;
      if (late) return ['NOT_ALLOWED', 'O freeze-time deste round já acabou.'];
      if (seat.decision) return ['NOT_ALLOWED', 'Sua decisão já está trancada.'];
      if (!isBuyType(buyType) || (planId !== null && (typeof planId !== 'string' || !findPlan(room.match.mapId, planId)))) {
        return ['BAD_MESSAGE', 'Compra ou plano desconhecido.'];
      }
      if (!TEAM_STYLES.includes(style)) return ['BAD_MESSAGE', 'Forma de jogar desconhecida.'];
      if (draft) return void (seat.draft = { buyType, planId, style });
      seat.decision = { buyType, planId, style };
      room.send(seat, { type: 'FREEZE_ACK', round, buyType, planId, style });
      return room.send(room.rival(seat), { type: 'OPPONENT_READY', round });
    },
    QUICK_CALL(room, seat, { call, wanted }) {
      if (!QUICK_CALLS.includes(call) || (wanted !== undefined && wanted !== 'A' && wanted !== 'B')) return ['BAD_MESSAGE', 'Chamada desconhecida.'];
      if (!room.rolling) return ['NOT_ALLOWED', 'A chamada só vale com o round rolando.'];
      const problem = room.quickCall(seat, call, wanted);
      return problem ? ['NOT_ALLOWED', problem] : undefined;
    },
    REQUEST_TIMEOUT(room, seat) {
      if (!room.rolling) return ['NOT_ALLOWED', 'O timeout só pode ser pedido com o round rolando.'];
      if (seat.timeoutsLeft <= 0) return ['NO_TIMEOUTS', 'Seus timeouts acabaram.'];
      return room.requestTimeout(seat);
    },
    RESUME_TIMEOUT(room, seat, { planId = null }) {
      if (room.phase !== 'TIMEOUT' || room.timeoutBy !== seat) return ['NOT_ALLOWED', 'Só quem pediu o timeout pode encerrar.'];
      if (planId !== null && (typeof planId !== 'string' || !findPlan(room.match.mapId, planId))) return ['BAD_MESSAGE', 'Plano desconhecido.'];
      return room.resumeTimeout(planId);
    },
    RESYNC(room, seat) {
      room.resync(seat);
    },
    LEAVE(room, seat) {
      room.leave(seat);
    },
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
    if (typeof type !== 'string' || !Object.hasOwn(inRoom, type)) return client.error('BAD_MESSAGE', 'Mensagem desconhecida.');
    const { room, seat } = client;
    if (!room || !seat) return client.error('NOT_ALLOWED', 'Você não está numa partida.');
    // Quem espera o rival na sala só pode sair.
    if (room.phase === 'LOBBY' && type !== 'LEAVE') return client.error('NOT_ALLOWED', 'Espere o adversário entrar.');
    const refusal = inRoom[type](room, seat, message);
    if (Array.isArray(refusal)) client.error(...refusal);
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
