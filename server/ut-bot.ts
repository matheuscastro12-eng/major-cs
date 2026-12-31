// A máquina do treino: ocupa o lugar do rival e joga pelas mesmas portas que uma pessoa. Decide só com o que o time dela sabe,
// então o que o jogador chamou em segredo continua segredo aqui também.
import { callWait } from '../src/v3/engine/calls.ts';
import { pathMetres, siteLandmark } from '../src/v3/engine/liveMatch.ts';
import { freshMoney, isPistolRound } from '../src/v3/engine/overtime.ts';
import { openingsFor } from '../src/v3/engine/openings.ts';
import { BOT_CLUBS, buildBotSquad } from '../src/v3/engine/ut/bots.ts';
import { verifyOnlineClub } from '../src/v3/engine/ut/pvp.ts';
import type { ClientMessage } from '../src/v3/engine/ut/protocol.ts';
import type { BuyType, LiveMatchState, OpeningCall, Side } from '../src/v3/types.ts';
import { handleSeat } from './ut-room.ts';
import type { Room, Seat } from './ut-room.ts';
import { stagedMeta } from './ut-stage.ts';

type Moment = 'VETO' | 'FREEZE' | 'LIVE' | 'TIMEOUT';
/** Quanto ela pensa antes de agir em cada momento, em milissegundos: base e folga. */
const PACE: Record<Moment, readonly [number, number]> = { VETO: [1200, 1600], FREEZE: [2500, 3500], LIVE: [4000, 4500], TIMEOUT: [1000, 1000] };
/** Rival visto a até estes metros de um bomb está indo para lá. */
const HEADING_M = 45;
/** Rounds do rival de que ela se lembra. */
const MEMORY = 4;

const flip = (site: 'A' | 'B') => (site === 'A' ? 'B' : 'A');
const pickOne = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

export class UtBot {
  private waitMs = 0;
  /** O bomb das últimas chamadas do rival, por lado dele. Só entra aqui o que o duelo do round já mostrou. */
  private readonly habits: { side: Side; site: 'A' | 'B' }[] = [];
  private readRound = 0;

  think(moment: Moment): void {
    const [base, spread] = PACE[moment];
    this.waitMs = base + Math.random() * spread;
  }

  update(room: Room, seat: Seat, dtMs: number): void {
    this.waitMs -= dtMs;
    if (this.waitMs > 0) return;
    const message = this.decide(room, seat);
    const moment = room.phase;
    if (message) handleSeat(room, seat, message);
    if (room.phase === moment && (moment === 'VETO' || moment === 'LIVE')) this.think(moment);
  }

  private decide(room: Room, seat: Seat): Parameters<typeof handleSeat>[2] | null {
    switch (room.phase) {
      case 'VETO': return (room.veto.nextTurn === 'USER') === (seat === room.seats[0]) ? { type: 'VETO_BAN', mapId: pickOne(room.veto.available) } : null;
      case 'FREEZE': return seat.decision ? null : { type: 'FREEZE_DECISION', round: room.nextRound, ...this.plan(room, seat) };
      // Quem parou foi a pessoa: a máquina já está pronta para voltar.
      case 'TIMEOUT': return { type: 'RESUME_TIMEOUT' };
      case 'LIVE': return room.rolling ? this.call(room, seat) : null;
      default: return null;
    }
  }

  private plan(room: Room, seat: Seat): { buyType: BuyType; opening: OpeningCall } {
    const round = room.nextRound, side = room.sideOf(seat, round);
    const { duel } = seat;
    if (duel && duel.round !== this.readRound) {
      this.readRound = duel.round;
      const site = /_([AB])$/.exec(duel.opening.opponent)?.[1] as 'A' | 'B' | undefined;
      if (site) this.habits.push({ side: room.sideOf(room.rival(seat), duel.round), site });
      if (this.habits.length > MEMORY) this.habits.shift();
    }
    const mine = room.viewFor(seat).units.slice(0, 5);
    // Metade nova: o dinheiro do round que acabou não vale mais.
    const purse = freshMoney(round) ?? mine.reduce((sum, u) => sum + u.money, 0) / 5;
    const buyType: BuyType = isPistolRound(round)
      ? pickOne(['FORCE', 'FORCE', 'HALF', 'ECO'] as const)
      : purse >= 4200 ? 'FULL' : purse >= 2900 ? pickOne(['FORCE', 'HALF']) : purse >= 2000 ? pickOne(['HALF', 'ECO']) : 'ECO';
    const book = openingsFor(room.mapId!, side);
    // O hábito do rival: contra defesa que empilha um bomb, ataca o outro; contra ataque que repete um bomb, reforça.
    const last = this.habits.filter((h) => h.side !== side);
    const [a, b] = (['A', 'B'] as const).map((site) => last.filter((h) => h.site === site).length);
    const favourite = Math.abs(a - b) >= 2 ? (a > b ? 'A' : 'B') : null;
    if (favourite && Math.random() < 0.55) {
      const site = side === 'TR' ? flip(favourite) : favourite;
      return { buyType, opening: pickOne(book.filter((call) => call.endsWith(`_${site}`))) };
    }
    return { buyType, opening: Math.random() < 0.35 ? 'DEFAULT' : pickOne(book) };
  }

  /** Quantos rivais o time dela vê indo para cada bomb. */
  private seen(room: Room, seat: Seat, m: LiveMatchState): Record<'A' | 'B', number> {
    const sight = seat.tape!.sight(stagedMeta(room.mapId!).stage, room.match!);
    const count = { A: 0, B: 0 };
    m.units.forEach((u, i) => {
      if (i < 5 || !u.alive || !sight.sees(i)) return;
      const [a, b] = (['A', 'B'] as const).map((site) => pathMetres(m.mapId, sight.place(i), siteLandmark(m.mapId, site)));
      if (Math.min(a, b) <= HEADING_M) count[a < b ? 'A' : 'B']++;
    });
    return count;
  }

  private call(room: Room, seat: Seat): Extract<ClientMessage, { type: 'QUICK_CALL' }> | null {
    const m = room.viewFor(seat), side = m.userSide;
    if (callWait(m, side) > 0) return null;
    const say = (call: Extract<ClientMessage, { type: 'QUICK_CALL' }>['call'], wanted?: 'A' | 'B') => ({ type: 'QUICK_CALL' as const, call, ...(wanted && { wanted }) });
    const [us, them] = [m.units.slice(0, 5), m.units.slice(5)].map((team) => team.filter((u) => u.alive).length);
    if (m.c4State === 'planted') {
      if (side === 'TR') return us >= 2 && Math.random() < 0.4 ? say('POS_CRUZADO') : null;
      return us === 1 && them >= 4 ? say('SAVE') : us >= 2 && Math.random() < 0.5 ? say('ROTACIONAR') : null;
    }
    const seen = this.seen(room, seat, m);
    if (side === 'TR') {
      const target = m.targetSite;
      if (us === 1 && them >= 4 && m.roundClockSec < 35) return say('SAVE');
      if (seen[target] >= 2 && m.roundPhase === 'setup' && m.roundClockSec > 40) return Math.random() < 0.6 ? say('ROTACIONAR') : say('FAKE');
      if (m.roundPhase === 'setup' && m.roundClockSec < 45 && us >= 2) return say('EXECUTAR', target);
      return m.roundPhase === 'setup' && Math.random() < 0.12 ? say(pickOne(['CONTATO', 'EXECUTAR'] as const), target) : null;
    }
    for (const site of ['A', 'B'] as const) if (seen[site] >= 2 && !m.ctRotated) return say('ROTACIONAR', site);
    return m.roundElapsedSec < 30 && us >= 4 && Math.random() < 0.1 ? say(pickOne(['AVANCO', 'INFO'] as const)) : null;
  }
}

/** Senta a máquina na sala com um quinteto da casa no nível de quem criou. */
export function seatBot(room: Room): void {
  const [{ profile }] = room.seats;
  const [clubName, clubTag] = pickOne(BOT_CLUBS);
  const squad = buildBotSquad(profile.avgOverall, Math.random, 'bot').map((card) => card.id);
  room.addSeat(null, verifyOnlineClub({ clubName, clubTag, elo: profile.elo, division: profile.division, squad })!, false, new UtBot());
}
