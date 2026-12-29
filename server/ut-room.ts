import type { UtQueueMode } from '../src/v3/engine/ut/protocol.ts';
// A sala do PvP: veto, freeze-time, round, pausa e resultado. Não sabe por onde os jogadores chegam: o servidor de WebSocket
// (ut-match-server.mjs) e a função da Vercel (ut-online.ts) sentam nela o mesmo tipo de conexão e adiantam o relógio com update().
import { randomInt, randomUUID } from 'node:crypto';
import { createVetoState } from '../src/v3/data/initialState.ts';
import { bookBlocker, CALL_BOOK, isBookCall, QUICK_FOUR } from '../src/v3/engine/callBook.ts';
import { callWait, openCall } from '../src/v3/engine/calls.ts';
import { applyVeto } from '../src/v3/engine/career.ts';
import { applyLiveQuickCall, createLiveMatchFromLineups, startNextRound, tickLiveMatch } from '../src/v3/engine/liveMatch.ts';
import { readRoundFacts } from '../src/v3/engine/matchCauses.ts';
import { DemoLog } from '../src/v3/engine/cs/demo.ts';
import { isOpening } from '../src/v3/engine/openings.ts';
import { isPistolRound, swapsBy } from '../src/v3/engine/overtime.ts';
import type { ChemistryContext } from '../src/v3/engine/ut/chemistry.ts';
import { compact, diff } from '../src/v3/engine/ut/delta.ts';
import {
  buildOnlineResult, chemistryCard, chemistryPp, isBuyType, mirrorMatch, mirrorVeto, redactMatch, utClubInfo, utLineup, utTeamwork,
} from '../src/v3/engine/ut/pvp.ts';
import type { VerifiedClub } from '../src/v3/engine/ut/pvp.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type {
  ClientMessage, OnlineDuel, OnlineErrorCode, OnlineMatchResult, OnlinePhase, ServerMessage, VoidedReason,
} from '../src/v3/engine/ut/protocol.ts';
import { RoundTape, SeatTape } from '../src/v3/engine/ut/tapeWriter.ts';
import type { Slice } from '../src/v3/engine/ut/tapeWriter.ts';
import type { TapePacket } from '../src/v3/engine/ut/tape.ts';
import { weekOf } from '../src/v3/engine/ut/totw.ts';
import type { UtCard } from '../src/v3/engine/ut/types.ts';
import type {
  BuyType, CtOpening, LiveComm, LiveMatchState, LiveQuickCall, MapId, OpeningCall, PrepCard, RoundOrders, Side, TrOpening, VetoState,
} from '../src/v3/types.ts';
import { UtBot } from './ut-bot.ts';
import { stagedMeta } from './ut-stage.ts';
import type { StagedMeta } from './ut-stage.ts';

/** Segundos de jogo que o round ainda roda depois de decidido: a queda, o estouro e o desfecho da chamada na tela. */
const AFTER_SEC = 2.4;
/** Quanto do freeze-time sobra, no mínimo, para quem volta de uma pausa. */
const LEAST_FREEZE_MS = 5000;
const seconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

export interface RoomOptions {
  vetoTurnMs: number;
  freezeMs: number;
  timeoutMs: number;
  timeoutsPerTeam: number;
  /** Contagem antes de o round voltar a andar, quando alguém volta de uma queda. */
  resumeMs: number;
  /** Segundos de jogo por segundo real. */
  simSpeed: number;
  /** Tempo total que cada jogador pode passar desconectado numa partida. */
  reconnectGraceMs: number;
  lobbyTtlMs: number;
  finishedTtlMs: number;
  now: () => number;
}
export const ROOM_DEFAULTS: RoomOptions = {
  vetoTurnMs: 15_000,
  freezeMs: 15_000,
  timeoutMs: 30_000,
  timeoutsPerTeam: 4,
  resumeMs: 3000,
  simSpeed: 2,
  reconnectGraceMs: 45_000,
  lobbyTtlMs: 10 * 60_000,
  finishedTtlMs: 60_000,
  now: Date.now,
};

/** Quem está do outro lado: um WebSocket, ou a caixa de saída de quem pergunta por HTTP. */
export interface Link {
  room: Room | null;
  seat: Seat | null;
  send(message: ServerMessage): void;
  congested(): boolean;
  /** Levanta da sala sem fechar a conexão. */
  stand(): void;
  close(code?: number, reason?: string): void;
}

export interface RoundDecision { buyType: BuyType; opening: OpeningCall }

export interface Seat extends VerifiedClub {
  accountId?: string | null;
  pairGames?: ChemistryContext['pairGames'];
  client: Link | null;
  /** Lugar da máquina: não tem conexão, e a falta dela não é queda. */
  bot: UtBot | null;
  delta: boolean;
  /** Último estado que saiu, para a diferença partir dele. */
  sent: ReturnType<typeof compact> | null;
  sentSeq: number;
  delivered: boolean;
  token: string;
  /** E-mail da conta oficial (rtm_accounts) para gravação autoritativa no Postgres. */
  email?: string | null;
  graceMs: number;
  excused: boolean;
  ending: ServerMessage | null;
  result: OnlineMatchResult | null;
  timeoutsLeft: number;
  /** draft é o que está marcado na tela: vale se o tempo acabar antes de ele confirmar. */
  decision: RoundDecision | null;
  draft: RoundDecision | null;
  opening: OpeningCall;
  comms: LiveComm[];
  tape: SeatTape | null;
  behind: boolean;
  duel: OnlineDuel | null;
  prep: PrepCard[];
}

/** Quem soma a partida nas contas. Só o servidor de WebSocket tem uma. */
interface Ledger {
  judgeLive(winner: string | null | undefined, loser: string | null | undefined, rounds: number, matchId: string): VoidedReason | undefined;
  rankLivePair(a: string | null | undefined, b: string | null | undefined): boolean;
  settleLive(accountId: string, squad: UtCard[], result: OnlineMatchResult, ranked: boolean): OnlineMatchResult['account'] | null;
}
export type LiveClub = VerifiedClub & Pick<Seat, 'accountId' | 'pairGames'>;
/** Código e texto de quem teve o pedido negado. */
export type Refusal = [OnlineErrorCode, string];
type State = Extract<ServerMessage, { type: 'MATCH_STATE' }>;

/** O que a sala guarda entre um pedido e outro quando ela não mora na memória de ninguém. */
const KEPT = [
  'matchId', 'phase', 'clockMs', 'veto', 'match', 'mapId', 'seed', 'afterSec', 'awayFacts', 'week', 'seq', 'sinceBroadcastMs', 'excuseMs', 'closed', 'practice', 'friendly', 'queueMode', 'recorded',
  'pauseQueue', 'pauseBy', 'pauseReady', 'freezeLeftMs', 'resumeMs',
] as const satisfies readonly (keyof Room)[];

// ─── Sala ────────────────────────────────────────────────────────────────────

export class Room {
  readonly code: string;
  readonly options: RoomOptions;
  private readonly onClose: (room: Room) => void;
  private readonly arena: Ledger | null;
  matchId = `pvp-${randomUUID()}`;
  phase: OnlinePhase = 'LOBBY';
  clockMs: number;
  /** seats[0] é o USER da engine: bane primeiro e começa de TR. */
  seats: Seat[] = [];
  veto: VetoState = createVetoState('BO1');
  match: LiveMatchState | null = null;
  mapId: MapId | null = null;
  seed = 0;
  /** O que a engine grava a cada passo, e o que o round já rodou depois de decidido. */
  private tape = new RoundTape();
  afterSec = 0;
  /** O que cada round teve, do lado de seats[1]. A engine só anota do lado do USER dela. */
  awayFacts: ReturnType<typeof readRoundFacts>[] = [];
  /** Cartas Em Chamas da semana em que a sala abriu. */
  week: string;
  seq = 0;
  sinceBroadcastMs = 0;
  /** O servidor travou há pouco: quanto falta para uma queda voltar a ser de quem caiu. */
  excuseMs = 0;
  closed = false;
  /** Contra a máquina: não paga nada. */
  practice = false;
  /** Sala privada por código: amistoso com amigo. Não vale ELO, pontos, moedas nem metas. */
  friendly = false;
  /** Fila competitiva desta sala (rivals, weekend ou draft). */
  queueMode: UtQueueMode = 'rivals';
  /** Resultado já gravado de forma autoritativa em rtm_ult_matches/rtm_ult_clubs. */
  recorded = false;
  /** Lugares que pediram pausa com o round rolando, na ordem. Cada um tem a sua no próximo freeze-time. */
  pauseQueue: number[] = [];
  /** Lugar que está gastando a pausa, e quem já disse que pode voltar. */
  pauseBy: number | null = null;
  pauseReady: boolean[] = [false, false];
  /** O que faltava do freeze-time quando a pausa começou. */
  freezeLeftMs = 0;
  /** Contagem para o round voltar a andar depois de uma queda. */
  resumeMs = 0;

  /** arena só vem nas salas da fila: é ela que soma a partida nas contas. */
  constructor(code: string, options: RoomOptions, onClose: (room: Room) => void = () => {}, arena: Ledger | null = null) {
    this.code = code;
    this.options = options;
    this.onClose = onClose;
    this.arena = arena;
    this.clockMs = options.lobbyTtlMs;
    this.week = weekOf(options.now());
  }

  /** Tudo o que faz a sala continuar de onde está em outro processo. As conexões ficam de fora. */
  save(): object {
    const kept = Object.fromEntries(KEPT.map((key) => [key, this[key]]));
    return { ...kept, code: this.code, tape: this.tape, seats: this.seats.map((seat) => ({ ...seat, client: null })) };
  }

  static restore(saved: object, options: RoomOptions): Room {
    const { code, tape, seats, ...kept } = saved as Pick<Room, (typeof KEPT)[number] | 'code' | 'seats'> & { tape: RoundTape };
    const room = Object.assign(new Room(code, options), kept);
    // O que foi gravado perde a classe no caminho; os campos continuam lá.
    room.tape = Object.setPrototypeOf(tape, RoundTape.prototype);
    if (room.match?.sim?.log) Object.setPrototypeOf(room.match.sim.log, DemoLog.prototype);
    room.seats = seats;
    for (const seat of seats) {
      if (seat.tape) Object.setPrototypeOf(seat.tape, SeatTape.prototype);
      if (seat.bot) Object.setPrototypeOf(seat.bot, UtBot.prototype);
    }
    return room;
  }

  private get meta(): StagedMeta {
    return stagedMeta(this.mapId!);
  }

  // Envio

  send(seat: Seat, message: ServerMessage): void {
    seat.client?.send(message);
  }

  sendAll(build: (seat: Seat) => ServerMessage): void {
    for (const seat of this.seats) this.send(seat, build(seat));
  }

  /** Pessoa sem conexão. A máquina nunca cai. */
  private gone(seat: Seat): boolean {
    return !seat.client && !seat.bot;
  }

  rival(seat: Seat): Seat {
    return this.seats.find((s) => s !== seat)!;
  }

  /** Ranked só na fila: nem treino, nem amistoso por código. */
  get ranked(): boolean {
    return !this.practice && !this.friendly;
  }

  joinMessage(seat: Seat): ServerMessage {
    return {
      type: 'ROOM_JOINED', protocol: PROTOCOL, roomCode: this.code, token: seat.token, reconnectToken: seat.token, opponent: this.rival(seat).profile,
      ranked: this.ranked, friendly: this.friendly,
    };
  }

  createdMessage(seat: Seat): ServerMessage {
    return { type: 'ROOM_CREATED', protocol: PROTOCOL, roomCode: this.code, token: seat.token, reconnectToken: seat.token, ranked: false, friendly: true };
  }

  // Entrada

  addSeat(client: Link | null, club: LiveClub, delta: boolean, bot: UtBot | null = null): Seat {
    const seat: Seat = {
      ...club, client, bot, delta, sent: null, sentSeq: 0, delivered: false, token: randomUUID(), graceMs: this.options.reconnectGraceMs, excused: false,
      ending: null, result: null, timeoutsLeft: this.options.timeoutsPerTeam, decision: null, draft: null, opening: 'DEFAULT', comms: [], tape: null, behind: false, duel: null, prep: [],
    };
    if (client) Object.assign(client, { room: this, seat });
    if (bot) this.practice = true;
    this.seats.push(seat);
    return seat;
  }

  start(): void {
    // Moeda para quem bane primeiro e começa de TR.
    if (randomInt(2)) this.seats.reverse();
    this.sendAll((seat) => this.joinMessage(seat));
    for (const seat of this.seats) {
      // O tempo fora esperando o amigo não desconta do saldo da partida.
      seat.graceMs = this.options.reconnectGraceMs;
      if (this.gone(seat)) this.sendGone(seat);
    }
    this.phase = 'VETO';
    this.clockMs = this.options.vetoTurnMs;
    this.sendVeto(false);
  }

  // Veto

  vetoMessage(seat: Seat, autoBan: boolean): ServerMessage {
    const first = seat === this.seats[0];
    return {
      type: 'VETO_STATE', veto: first ? this.veto : mirrorVeto(this.veto), autoBan, secondsLeft: this.veto.completed ? 0 : seconds(this.clockMs),
      yourTurn: !this.veto.completed && (this.veto.nextTurn === 'USER') === first,
    };
  }

  sendVeto(autoBan: boolean): void {
    this.sendAll((seat) => this.vetoMessage(seat, autoBan));
  }

  ban(mapId: MapId, autoBan = false): void {
    this.veto = applyVeto(this.veto, mapId);
    this.clockMs = this.options.vetoTurnMs;
    this.sendVeto(autoBan);
    if (!this.veto.completed) return;
    this.seed = randomInt(2 ** 32);
    [this.mapId] = this.veto.pickedMaps;
    this.seats.forEach((seat, i) => { seat.tape = new SeatTape(i as 0 | 1); });
    this.match = this.createMatch();
    const [home, away] = this.seats;
    const pp = chemistryPp(home.squad, away.squad, home, away);
    if (pp) [home.prep, away.prep] = [[chemistryCard(pp)], [chemistryCard(0 - pp)]];
    this.beginFreeze();
  }

  createMatch(orders?: RoundOrders): LiveMatchState {
    const [home, away] = this.seats;
    return createLiveMatchFromLineups({
      id: this.matchId, mapId: this.mapId!, opponent: this.clubInfo(away), stageLabel: this.practice ? 'TREINO CONTRA A MÁQUINA' : this.friendly ? 'AMISTOSO • NÃO VALE PONTOS' : 'RIVALS • PVP AO VIVO',
      user: this.lineup(home, 'a'), rival: this.lineup(away, 'b'), userMorale: 70, startRound: 1, seed: this.seed, orders,
      ...utTeamwork(this.mapId!, home.squad, away.squad, home, away),
    });
  }

  lineup({ squad, coachId, pairGames }: Seat, prefix: string) {
    return utLineup(squad, prefix, { coachId, pairGames, week: this.week });
  }

  clubInfo(seat: Seat) {
    const { clubName, clubTag, elo } = seat.profile;
    return utClubInfo(`ut-${seat === this.seats[0] ? 'a' : 'b'}`, clubName, clubTag, elo);
  }

  // Freeze-time

  get nextRound(): number {
    const { round, roundPhase } = this.match!;
    return roundPhase === 'ended' ? round + 1 : round;
  }

  /** Lado do jogador no round pedido, prorrogação incluída. */
  sideOf(seat: Seat, round: number): Side {
    return (seat === this.seats[0]) === (swapsBy(round) % 2 === 0) ? 'TR' : 'CT';
  }

  beginFreeze(): void {
    this.phase = 'FREEZE';
    this.clockMs = this.options.freezeMs;
    this.afterSec = 0;
    const duels = this.seats.map((seat) => this.duelOf(seat));
    this.seats.forEach((seat, i) => Object.assign(seat, { decision: null, draft: null, duel: duels[i] }));
    for (const seat of this.seats) seat.bot?.think('FREEZE');
    this.sendAll((seat) => this.freezeMessage(seat));
    // Pausa pedida com o round rolando: chegou a hora dela.
    if (this.pauseQueue.length) this.startPause(this.pauseQueue.shift()!);
    else this.broadcast();
  }

  /** O que cada um chamou no round que acabou. Já não é segredo: é assim que se lê o rival. */
  duelOf(seat: Seat): OnlineDuel | null {
    const match = this.match!;
    if (match.roundPhase !== 'ended') return null;
    return {
      round: match.round, won: (match.roundLog.at(-1)!.winner === 'USER') === (seat === this.seats[0]),
      opening: { you: seat.opening, opponent: this.rival(seat).opening },
    };
  }

  freezeMessage(seat: Seat): ServerMessage {
    const { nextRound: round } = this, match = this.match!;
    const mine = seat === this.seats[0] ? match.userSide : match.userSide === 'TR' ? 'CT' : 'TR';
    const [scoreYou, scoreOpponent] = mine === 'TR' ? [match.scoreTR, match.scoreCT] : [match.scoreCT, match.scoreTR];
    return { type: 'FREEZE_START', round, mapId: match.mapId, side: this.sideOf(seat, round), secondsLeft: seconds(this.clockMs), scoreYou, scoreOpponent, duel: seat.duel };
  }

  /** As duas decisões viram compra, posição e ritmo dentro da engine. Nenhuma soma chance: quem ganha se decide em campo. */
  startRound(): void {
    const round = this.nextRound;
    const buy: Partial<Record<Side, BuyType>> = {};
    const calls: Partial<Record<Side, OpeningCall>> = {};
    for (const seat of this.seats) {
      const side = this.sideOf(seat, round);
      // Quem não confirmou a tempo joga com o que tinha marcado. Em pistol o padrão é colete (FORCE), nunca rifle (FULL).
      const choice = seat.decision ?? seat.draft;
      const pistol = isPistolRound(round);
      calls[side] = seat.opening = choice?.opening ?? 'DEFAULT';
      buy[side] = choice?.buyType && !(pistol && choice.buyType === 'FULL') ? choice.buyType : (pistol ? 'FORCE' : 'FULL');
    }
    const orders: RoundOrders = { buy, openings: { TR: calls.TR as TrOpening, CT: calls.CT as CtOpening } };
    this.match = this.match!.roundPhase === 'ended' ? startNextRound(this.match!, orders) : this.createMatch(orders);
    for (const seat of this.seats) seat.bot?.think('LIVE');
    // Quem avisa que o round abriu é o primeiro passo dele, já com o lugar de cada um.
    this.phase = 'LIVE';
  }

  // Ao vivo

  /** Roda uma ação da engine e devolve a fala nova do IGL, que não pode aparecer para o rival. */
  runPrivately(change: (m: LiveMatchState) => LiveMatchState): LiveComm | undefined {
    const before = this.match!.liveComms;
    const next = change(this.match!);
    const [line] = next.liveComms.length && next.liveComms[0] !== before[0] ? next.liveComms : [];
    this.match = { ...next, liveComms: before };
    return line;
  }

  /** A mesma regra da carreira: uma chamada a cada dez segundos de round, e salvar a qualquer hora. */
  quickCall(seat: Seat, call: LiveQuickCall, wanted?: 'A' | 'B'): string | null {
    const match = this.match!;
    const side = this.sideOf(seat, match.round);
    if (call === 'SAVE' ? openCall(match, side)?.call === 'SAVE' : callWait(match, side) > 0) return 'O time ainda está cumprindo a última chamada.';
    if (isBookCall(call) && bookBlocker(match, side, call, wanted)) return 'Essa chamada não dá para fazer agora.';
    const line = this.runPrivately((m) => applyLiveQuickCall(m, side, call, wanted));
    if (!line) return 'Ninguém vivo para ouvir a chamada.';
    seat.comms = [line, ...seat.comms].slice(0, 12);
    this.send(seat, { type: 'QUICK_CALL_ACK', call, round: match.round, site: openCall(this.match!, side)!.site });
    return null;
  }

  timeoutsFor(seat: Seat) {
    return { you: seat.timeoutsLeft, opponent: this.rival(seat).timeoutsLeft };
  }

  // Pausa

  timeoutMessage(seat: Seat): ServerMessage {
    return {
      type: 'TIMEOUT_START', by: seat === this.seats[this.pauseBy!] ? 'YOU' : 'OPPONENT', secondsLeft: seconds(this.clockMs), timeoutsLeft: this.timeoutsFor(seat),
    };
  }

  /** Em freeze-time para na hora. Com o round rolando ou outra pausa em andamento, entra na fila, e os dois ficam sabendo. */
  requestTimeout(seat: Seat): void {
    const i = this.seats.indexOf(seat);
    seat.timeoutsLeft--;
    if (this.phase === 'FREEZE') return this.startPause(i);
    this.pauseQueue.push(i);
    this.sendAll((s) => ({ type: 'TIMEOUT_SCHEDULED', by: s === seat ? 'YOU' : 'OPPONENT', timeoutsLeft: this.timeoutsFor(s) }));
    return this.broadcast();
  }

  private startPause(by: number): void {
    // Duas seguidas: o que vale é o que faltava antes da primeira.
    if (this.phase === 'FREEZE') this.freezeLeftMs = this.clockMs;
    this.phase = 'TIMEOUT';
    this.pauseBy = by;
    this.pauseReady = [false, false];
    this.clockMs = this.options.timeoutMs;
    for (const seat of this.seats) seat.bot?.think('TIMEOUT');
    this.sendAll((s) => this.timeoutMessage(s));
    this.broadcast();
  }

  /** Um pronto só avisa. Com os dois, a pausa acaba antes da hora. */
  readyToResume(seat: Seat): void {
    this.pauseReady[this.seats.indexOf(seat)] = true;
    if (this.pauseReady.every(Boolean)) this.endPause();
    else this.broadcast();
  }

  private endPause(): void {
    if (this.pauseQueue.length) return this.startPause(this.pauseQueue.shift()!);
    this.phase = 'FREEZE';
    this.pauseBy = null;
    this.clockMs = Math.min(this.options.freezeMs, Math.max(LEAST_FREEZE_MS, this.freezeLeftMs));
    this.sendAll(() => ({ type: 'TIMEOUT_END' }));
    return this.broadcast();
  }

  simulate(dtMs: number): void {
    let left = (dtMs / 1000) * this.options.simSpeed;
    // Decidido o round, a engine ainda roda um pouco e para: o próximo só começa depois do freeze-time.
    while (left > 1e-9 && this.afterSec < AFTER_SEC) {
      const step = Math.min(0.4, left);
      this.match = tickLiveMatch(this.match!, step, this.meta);
      if (this.match.roundPhase === 'ended') this.afterSec += step;
      left -= step;
    }
    const match = this.match!;
    const ended = match.roundPhase === 'ended';
    if (ended && this.awayFacts.length < match.roundLog.length) this.awayFacts.push(readRoundFacts(mirrorMatch(match, match.opponent)));
    this.broadcast(this.tape.take(match));
    if (!ended || this.afterSec < AFTER_SEC) return;
    if (match.finished) this.finish(match.winner === 'USER' ? this.seats[0] : this.seats[1], false);
    else this.beginFreeze();
  }

  viewFor(seat: Seat, match = this.match!): LiveMatchState {
    if (seat === this.seats[0]) return match;
    const view = mirrorMatch(match, this.clubInfo(this.seats[0]));
    return { ...view, roundLog: view.roundLog.map((r, i) => ({ ...r, facts: this.awayFacts[i] })) };
  }

  /** O que este jogador pode ver agora. light é a partida sem os quadros de replay, que não saem do servidor. */
  viewState(seat: Seat, light: LiveMatchState): Omit<State, 'type' | 'seq' | 'tape'> {
    const match = redactMatch(this.viewFor(seat, light), { comms: seat.comms, sight: seat.tape!.sight(this.meta.stage, this.match!), prep: seat.prep });
    // O round que decide a partida também roda até o fim na tela: a taça só aparece depois dele.
    const over = this.phase === 'FINISHED';
    return {
      phase: this.phase, secondsLeft: seconds(this.clockMs), opponentConnected: !this.gone(this.rival(seat)), timeoutsLeft: this.timeoutsFor(seat),
      ...this.pauseFor(seat), resumeIn: seconds(this.resumeMs), opening: seat.opening,
      match: { ...match, speed: this.options.simSpeed as LiveMatchState['speed'], paused: this.phase !== 'LIVE' || this.resumeMs > 0 || this.seats.some((s) => this.gone(s)), ...(over ? {} : { finished: false, winner: undefined }) },
    };
  }

  private pauseFor(seat: Seat): Pick<State, 'pauseNext' | 'pause'> {
    const you = this.seats.indexOf(seat);
    const both = (test: (i: number) => boolean) => ({ you: test(you), opponent: test(1 - you) });
    return {
      pauseNext: both((i) => this.pauseQueue.includes(i)),
      pause: this.phase === 'TIMEOUT' ? { by: this.pauseBy === you ? 'YOU' : 'OPPONENT', ready: both((i) => this.pauseReady[i]) } : null,
    };
  }

  /** `slice` é o que a engine gravou desde o último envio. */
  broadcast(slice: Slice | null = null): void {
    this.sinceBroadcastMs = 0;
    // No veto ainda não há partida, e quem espera a vez do outro precisa saber que a sala está viva.
    if (!this.match) return void this.sendAll(() => ({ type: 'BEAT' }));
    this.seq++;
    const light = { ...this.match, replayBuffer: [], highlights: [] };
    for (const seat of this.seats) {
      // O time dele vê e ouve o round mesmo com a rede fora.
      const tape = slice && seat.tape!.cut(slice, this.match, this.meta.stage);
      // Rede entupida: pula. A próxima diferença parte do último estado que saiu, e o registro recomeça do último quadro.
      if (seat.client && !seat.client.congested()) this.sendState(seat, light, tape);
      else if (tape) seat.behind = true;
    }
  }

  /** Inteiro para quem não pediu delta ou ainda não tem base; para os outros, só o que mudou desde o último envio. */
  sendState(seat: Seat, light: LiveMatchState, fresh: TapePacket | null = null): void {
    const state = this.viewState(seat, light);
    const tape = (seat.behind ? seat.tape!.still(this.meta.stage, light.sim?.t ?? 0) : fresh) ?? undefined;
    seat.behind = false;
    if (!seat.delta) return void this.send(seat, { type: 'MATCH_STATE', seq: this.seq, ...state, tape });
    const next = compact(state, seat.sent);
    const patch = seat.sent && diff(seat.sent, next);
    if (!seat.sent) this.send(seat, { type: 'MATCH_STATE', seq: this.seq, ...(next as typeof state), tape });
    else if (patch || tape) this.send(seat, { type: 'DELTA', seq: this.seq, base: seat.sentSeq, patch: patch ?? undefined, tape });
    else return undefined;
    seat.sent = next;
    seat.sentSeq = this.seq;
    return undefined;
  }

  resync(seat: Seat): void {
    Object.assign(seat, { sent: null, behind: true });
    if (this.match) this.sendState(seat, { ...this.match, replayBuffer: [], highlights: [] });
  }

  // Fim

  finish(winner: Seat, forfeit: boolean): void {
    this.phase = 'FINISHED';
    this.clockMs = this.options.finishedTtlMs;
    // Quem fica precisa ver que acabou, mesmo com o round no meio.
    if (this.match && !this.match.finished) this.match = { ...this.match, finished: true, winner: winner === this.seats[0] ? 'USER' : 'OPPONENT' };
    this.broadcast();
    const light = this.match && { ...this.match, replayBuffer: [], highlights: [] };
    for (const seat of this.seats) {
      // Quem voltar agora vê o fim da partida, e não o round em que a conexão morreu.
      seat.ending = light && { type: 'MATCH_STATE', seq: this.seq, ...this.viewState(seat, light), tape: seat.tape!.still(this.meta.stage, light.sim?.t ?? 0) ?? undefined };
      seat.result = buildOnlineResult(
        this.matchId, this.match && this.viewFor(seat), seat === winner, seat.profile, this.rival(seat).profile, forfeit, this.practice, this.friendly, this.queueMode,
      );
    }
    // Só a fila ranked liquida nas contas. Amistoso e treino nunca chegam aqui, mesmo que a sala tenha a Arena.
    if (this.arena && this.ranked) {
      const paid = winner.result!;
      const voided = forfeit ? this.arena.judgeLive(winner.accountId, this.rival(winner).accountId, paid.scoreYou + paid.scoreOpponent, this.matchId) : undefined;
      if (voided) winner.result = { ...paid, voided, eloDelta: 0, points: 0, coins: voided === 'REPEAT' ? 0 : paid.coins };
      const ranked = this.arena.rankLivePair(this.seats[0].accountId, this.seats[1].accountId);
      for (const seat of this.seats) {
        const account = seat.accountId && this.arena.settleLive(seat.accountId, seat.squad, seat.result!, ranked && !seat.result!.voided);
        if (account) seat.result!.account = account;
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
  deliver(seat: Seat): void {
    if (seat.client && seat.result) this.send(seat, { type: 'MATCH_END', result: seat.result });
  }

  close(): void {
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

  get playing(): boolean {
    return this.phase !== 'LOBBY' && this.phase !== 'FINISHED';
  }

  /** O round está em jogo: nem parado, nem já decidido. */
  get rolling(): boolean {
    return this.phase === 'LIVE' && this.match!.roundPhase !== 'ended';
  }

  // Conexão

  sendGone(seat: Seat): void {
    this.send(this.rival(seat), { type: 'OPPONENT_DISCONNECTED', graceSeconds: seconds(seat.graceMs), excused: seat.excused });
  }

  disconnect(seat: Seat): void {
    seat.client = null;
    seat.sent = null;
    seat.excused = this.excuseMs > 0;
    if (seat.excused) seat.graceMs = this.options.reconnectGraceMs;
    if (this.playing) {
      this.sendGone(seat);
      this.broadcast();
    } else if (this.phase === 'FINISHED' && this.seats.every((s) => !s.client && (s.bot || s.delivered))) this.close();
    // Na espera do amigo a sala continua: no celular, sair para mandar o código derruba a conexão.
  }

  leave(seat: Seat): void {
    if (this.phase === 'LOBBY') return void this.close();
    if (this.playing) this.finish(this.rival(seat), true);
    seat.delivered = true;
    seat.client?.stand();
    return void this.disconnect(seat);
  }

  rejoin(seat: Seat, client: Link, delta: boolean): void {
    const previous = seat.client;
    if (previous) {
      // Aba nova com a mesma chave: a antiga sai sem contar como queda.
      previous.send({ type: 'ERROR', code: 'REPLACED', message: 'Esta partida foi aberta em outra aba.' });
      previous.stand();
      previous.close();
    }
    client.room = this;
    client.seat = seat;
    Object.assign(seat, { client, delta, sent: null, behind: true, excused: false });
    if (this.phase === 'LOBBY') return void this.send(seat, this.createdMessage(seat));
    this.send(seat, this.joinMessage(seat));
    if (!previous && this.playing) {
      this.send(this.rival(seat), { type: 'OPPONENT_RECONNECTED' });
      // Os dois veem a contagem antes de o round voltar a andar.
      if (this.phase === 'LIVE') this.resumeMs = this.options.resumeMs;
    }
    if (this.phase === 'FINISHED') {
      if (seat.ending) this.send(seat, seat.ending);
      this.deliver(seat);
    } else if (this.phase === 'VETO') this.send(seat, this.vetoMessage(seat, false));
    else {
      if (this.phase === 'FREEZE' || this.phase === 'TIMEOUT') {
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
  hold(missing: Seat[], dtMs: number): void {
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

  update(dtMs: number): void {
    this.excuseMs -= dtMs;
    this.sinceBroadcastMs += dtMs;
    const missing = this.playing ? this.seats.filter((s) => this.gone(s)) : [];
    if (missing.length) return this.hold(missing, dtMs);
    if (this.resumeMs > 0) {
      this.resumeMs -= dtMs;
      if (this.resumeMs <= 0 || this.sinceBroadcastMs >= 1000) this.broadcast();
      return undefined;
    }
    for (const seat of this.seats) seat.bot?.update(this, seat, dtMs);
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
      this.endPause();
    } else if (this.sinceBroadcastMs >= 1000) {
      this.broadcast();
    }
    return undefined;
  }
}

// ─── Pedidos de quem está sentado ────────────────────────────────────────────

/** Metade dos pedidos vale com o relógio do freeze-time parado: a pausa é justamente a hora de combinar a jogada. */
const inFreeze = (room: Room) => room.phase === 'FREEZE' || room.phase === 'TIMEOUT';
type SeatMessage = Extract<ClientMessage, { type: 'VETO_BAN' | 'FREEZE_DECISION' | 'QUICK_CALL' | 'REQUEST_TIMEOUT' | 'RESUME_TIMEOUT' | 'RESYNC' | 'LEAVE' }>;
type Handlers = { [T in SeatMessage['type']]: (room: Room, seat: Seat, message: Extract<SeatMessage, { type: T }>) => Refusal | void };

/** O conteúdo vem de fora: cada campo é conferido aqui antes de chegar à sala. */
const HANDLERS: Handlers = {
  VETO_BAN(room, seat, { mapId }) {
    const turn = room.phase === 'VETO' && (room.veto.nextTurn === 'USER') === (seat === room.seats[0]);
    if (!turn) return ['NOT_YOUR_TURN', 'Espere a sua vez no veto.'];
    if (!room.veto.available.includes(mapId)) return ['NOT_ALLOWED', 'Este mapa já saiu.'];
    return room.ban(mapId);
  },
  FREEZE_DECISION(room, seat, { round, buyType, opening = 'DEFAULT', draft = false }) {
    const late = !inFreeze(room) || round !== room.nextRound;
    // O rascunho sai a cada clique, sem ninguém esperar resposta: o que chega tarde não vira aviso na tela.
    if (draft && (late || seat.decision)) return undefined;
    if (late) return ['NOT_ALLOWED', 'O freeze-time deste round já acabou.'];
    if (seat.decision) return ['NOT_ALLOWED', 'Sua decisão já está trancada.'];
    if (!isBuyType(buyType) || !isOpening(room.mapId!, room.sideOf(seat, round), opening)) return ['BAD_MESSAGE', 'Compra ou chamada desconhecida.'];
    if (isPistolRound(round) && buyType === 'FULL') return ['NOT_ALLOWED', 'Round pistol não permite compra de rifle.'];
    if (draft) return void (seat.draft = { buyType, opening });
    seat.decision = { buyType, opening };
    room.send(seat, { type: 'FREEZE_ACK', round, buyType, opening });
    return room.send(room.rival(seat), { type: 'OPPONENT_READY', round });
  },
  QUICK_CALL(room, seat, { call, wanted }) {
    const known = typeof call === 'string' && ((QUICK_FOUR as readonly string[]).includes(call) || Object.hasOwn(CALL_BOOK, call));
    if (!known || (wanted !== undefined && wanted !== 'A' && wanted !== 'B')) return ['BAD_MESSAGE', 'Chamada desconhecida.'];
    if (isBookCall(call) && CALL_BOOK[call].sites && !wanted) return ['BAD_MESSAGE', 'Diga em qual bomb.'];
    if (!room.rolling) return ['NOT_ALLOWED', 'A chamada só vale com o round rolando.'];
    const problem = room.quickCall(seat, call, wanted);
    return problem ? ['NOT_ALLOWED', problem] : undefined;
  },
  REQUEST_TIMEOUT(room, seat) {
    const i = room.seats.indexOf(seat);
    if (room.phase !== 'LIVE' && !inFreeze(room)) return ['NOT_ALLOWED', 'A pausa só pode ser pedida com a partida rolando.'];
    if (room.pauseQueue.includes(i) || (room.phase === 'TIMEOUT' && room.pauseBy === i)) return ['NOT_ALLOWED', 'Você já pediu a pausa.'];
    if (seat.timeoutsLeft <= 0) return ['NO_TIMEOUTS', 'Suas pausas acabaram.'];
    return room.requestTimeout(seat);
  },
  RESUME_TIMEOUT(room, seat) {
    if (room.phase !== 'TIMEOUT') return ['NOT_ALLOWED', 'Não há pausa em andamento.'];
    return room.readyToResume(seat);
  },
  RESYNC: (room, seat) => room.resync(seat),
  LEAVE: (room, seat) => room.leave(seat),
};
export const isSeatMessage = (type: unknown): type is SeatMessage['type'] => typeof type === 'string' && Object.hasOwn(HANDLERS, type);

/** Faz o que o jogador pediu, ou devolve por que não. */
export function handleSeat(room: Room, seat: Seat, message: SeatMessage): Refusal | undefined {
  // Quem espera o rival na sala só pode sair.
  if (room.phase === 'LOBBY' && message.type !== 'LEAVE') return ['NOT_ALLOWED', 'Espere o adversário entrar.'];
  const handler = HANDLERS[message.type] as (room: Room, seat: Seat, message: SeatMessage) => Refusal | void;
  return handler(room, seat, message) ?? undefined;
}
