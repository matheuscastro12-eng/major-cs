// A sala: como ela nasce e como a semana vira. O mundo anda uma vez; cada mesa, uma vez.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { rebaseDiary } from '../day.ts';
import { advanceNews } from '../dailyEvents.ts';
import { advanceRumors, advanceTables, runHomeDay, runWeeklySchedule } from '../depth/index.ts';
import { absDay, CLOSING_DAY, firstDayOf, MATCH_DAY } from '../diary.ts';
import { closeWeek, createFmCareer, openFixture, simulateSeries } from '../fmCareer.ts';
import type { WeekRun, WeekStep } from '../fmCareer.ts';
import { currentFixtureNode, entryOf } from '../competition.ts';
import type { FixtureNode } from '../competition.ts';
import { settleNode } from '../formats.ts';
import { completeLineup, negotiateContractRenewal, renewalAskFor } from '../market.ts';
import { absWeek, getUserClub, isHuman, pushInbox, rankClubs } from '../shared.ts';
import type { FmCareerState, FmMatchRecord, FmNode } from '../types.ts';
import { resolveDuel, sideOf } from './duel.ts';
import type { DuelResult } from './duel.ts';
import { resolveMarket } from './offers.ts';
import type { RoomOffer } from './offers.ts';
import { deskOf, keepView, NO_ORDERS, viewFor, viewsOf, worldOf } from './state.ts';
import type { Room, RoomWorld } from './state.ts';

/** Avisa quando duas mesas viram mundos diferentes no mesmo passo. Só os testes escutam: na sala vale o do primeiro assento. */
export type Audit = (what: string) => void;

/** Duas carreiras no mesmo circuito. A semente é da sala e nunca vai ao navegador. */
export function createRoom(seed: string, clubIds: readonly string[]): Room {
  if (new Set(clubIds).size !== clubIds.length || !seed) throw new Error('A sala pede semente e um clube por técnico.');
  const views = clubIds.map((id) => createFmCareer(id, { seed, humanClubIds: [...clubIds] }));
  return { world: joinWorlds(views), seats: views.map((v) => ({ desk: deskOf(v), orders: NO_ORDERS })) };
}

/** O mundo depois de um passo que todas as mesas deram a partir do mesmo ponto: cada técnico responde pelo próprio clube. */
function joinWorlds(runs: FmCareerState[], before?: RoomWorld, audit?: Audit): RoomWorld {
  const worlds = runs.map(worldOf);
  const [world] = worlds;
  const owner = new Map(runs.map((r, i) => [r.userClubId, worlds[i]]));
  const own = (id: string) => (owner.get(id) ?? world).clubs.find((c) => c.id === id)!;
  if (audit) for (const other of worlds.slice(1)) {
    const seen = (w: RoomWorld) => ({ ...w, freeAgents: null, clubs: w.clubs.map((c) => (owner.has(c.id) ? c.vrsRank : c)) });
    const [a, b] = [seen(world), seen(other)] as Record<string, unknown>[];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) audit(key);
  }
  // Quem ficou livre na mesa de um técnico fica livre para os dois; quem saiu do mercado, também.
  const had = new Set((before ?? world).freeAgents.map((p) => p.id));
  const lists = worlds.map((w) => new Set(w.freeAgents.map((p) => p.id)));
  const free = new Map<string, RealPlayer>();
  for (const w of worlds) for (const p of w.freeAgents) if (!free.has(p.id) && (!had.has(p.id) || lists.every((l) => l.has(p.id)))) free.set(p.id, p);
  return { ...world, clubs: world.clubs.map((c) => own(c.id)), freeAgents: [...free.values()] };
}

/** Quem dá os passos da virada quando há um mundo e várias mesas. */
function roomRun(start: Room, audit?: Audit): WeekRun & { room: () => Room } {
  let room = start;
  const opened = viewsOf(start);
  const world = (step: WeekStep) => {
    const runs = viewsOf(room).map((v, i) => step(v, opened[i]));
    room = { world: joinWorlds(runs, room.world, audit), seats: room.seats.map((s, i) => ({ ...s, desk: deskOf(runs[i]) })) };
  };
  return {
    room: () => room, world,
    desk: (step) => room.seats.forEach((_, i) => { room = keepView(room, i, step(viewFor(room.world, room.seats[i].desk), opened[i])); }),
    enter: (step) => {
      const roomEntries = Object.fromEntries(viewsOf(room).map((v) => [v.userClubId, entryOf(v)]));
      world((s, from) => step({ ...s, roomEntries }, from));
    },
  };
}

// ─── Jogos da semana ─────────────────────────────────────────────────────────

interface Game { seat: number; view: FmCareerState; at: FixtureNode; duel?: DuelResult }
const play = ({ view, duel }: Game): FmCareerState => simulateSeries(view, duel && sideOf(duel, view.userClubId));
const nodeIn = (state: FmCareerState, { edition, node }: FixtureNode): FmNode => state.competitions!.find((c) => c.id === edition.id)!.nodes.find((n) => n.id === node.id)!;

/** O jogo do amigo, já decidido, na chave que este técnico vai ler. */
const withNode = (view: FmCareerState, { edition: { id } }: FixtureNode, { id: nodeId, winnerId, score, matchId, origin }: FmNode): FmCareerState =>
  ({ ...view, competitions: view.competitions!.map((c) => (c.id === id ? settleNode(c, nodeId, { winnerId, score, matchId, origin }) : c)) });

/**
 * Uma rodada: o próximo jogo de cada técnico que ainda está em pé. Os dois jogam a partir do mesmo mundo, e a chave só anda
 * com os dois resultados: ninguém vê o fim da semana antes da hora. null quando não há mais jogo.
 */
function playRound(room: Room, duels: DuelResult[], audit?: Audit): Room | null {
  const games: Game[] = viewsOf(room).flatMap((v, seat) => {
    const at = currentFixtureNode(v);
    return at ? [{ seat, at, view: v.nextOpponentId === at.opponentId ? v : openFixture({ ...v, nextOpponentId: at.opponentId }) }] : [];
  });
  if (!games.length) return null;
  const [one, two] = games;
  if (two && one.at.node.id === two.at.node.id) {
    const duel = resolveDuel({ view: one.view, orders: room.seats[one.seat].orders }, { view: two.view, orders: room.seats[two.seat].orders }, one.at.bestOf, one.at.node.id);
    duels.push(duel);
    one.duel = two.duel = duel;
  }
  let runs = games.map(play);
  // Dois jogos da mesma rodada na mesma chave: cada um volta a entrar com o resultado do outro já escrito.
  const shared = (g: Game) => games.filter((o) => o !== g && o.at.edition.id === g.at.edition.id && o.at.node.id !== g.at.node.id);
  if (games.some((g) => shared(g).length)) {
    const nodes = runs.map((r, i) => nodeIn(r, games[i].at));
    runs = games.map((g) => play({ ...g, view: shared(g).reduce((v, o) => withNode(v, o.at, nodes[games.indexOf(o)]), g.view) }));
    if (runs.some((r, i) => nodeIn(r, games[i].at).winnerId !== nodes[i].winnerId)) audit?.('rodada');
  }
  // Jogo que não saiu do lugar travaria a semana da sala para sempre.
  const stuck = games.find((g, i) => !nodeIn(runs[i], g.at).winnerId);
  if (stuck) throw new Error(`Jogo sem resultado na sala: ${stuck.at.node.id}`);
  const worlds = runs.map(worldOf);
  if (audit && two && one.at.edition.id === two.at.edition.id) {
    // As duas mesas têm de escrever a mesma chave. O id da partida é de quem jogou, e é a única diferença aceita.
    const [a, b] = worlds.map((w) => JSON.stringify(w.competitions!.find((c) => c.id === one.at.edition.id)!.nodes.map(({ slots, winnerId, score }) => [slots, winnerId, score])));
    if (a !== b) audit('chave');
  }
  // O clube do técnico vem da mesa dele; o rival de IA, da mesa de quem o enfrentou.
  const from = new Map<string, RoomWorld>();
  games.forEach((g, i) => {
    from.set(g.view.userClubId, worlds[i]);
    if (!isHuman(g.view, g.at.opponentId)) from.set(g.at.opponentId, worlds[i]);
  });
  const { world } = room;
  const merge = <T>(pick: (w: RoomWorld) => T[] | undefined, key: (x: T) => string): T[] => {
    const seen = new Set<string>();
    return [...worlds, world].flatMap((w) => pick(w) ?? []).filter((x) => !seen.has(key(x)) && !!seen.add(key(x)));
  };
  const played = new Map(games.map((g, i) => [g.at.edition.id, worlds[i].competitions!.find((c) => c.id === g.at.edition.id)!]));
  return {
    world: {
      ...world,
      clubs: rankClubs(world.clubs.map((c) => from.get(c.id)?.clubs.find((x) => x.id === c.id) ?? c)),
      competitions: world.competitions!.map((c) => played.get(c.id) ?? c),
      honours: merge((w) => w.honours, (h) => h.id),
      spots: merge((w) => w.spots, (s) => `${s.clubId}-${s.season}-${s.week}-${s.tournamentId}`),
    },
    seats: room.seats.map((s, i) => {
      const at = games.findIndex((g) => g.seat === i);
      return at < 0 ? s : { ...s, desk: deskOf(runs[at]) };
    }),
  };
}

// ─── A semana ────────────────────────────────────────────────────────────────

/** Quem sumiu não perde o time: o assistente renova com quem está para sair, enquanto o caixa der. */
function assist(state: FmCareerState): FmCareerState {
  const MONTHS = 12;
  return getUserClub(state).players.filter((p) => !p.loan && p.contractMonths <= 1).reduce((s, p) => {
    const askK = renewalAskFor(s, p, MONTHS);
    return getUserClub(s).balanceK > askK * 3 ? negotiateContractRenewal(s, p.id, askK, MONTHS) : s;
  }, state);
}

/** Na sala ninguém é demitido: o amigo ficaria sem adversário. O conselho cobra em confiança e deixa o técnico continuar. */
function keepJob(state: FmCareerState): FmCareerState {
  if (!state.fired) return state;
  const next = { ...state };
  delete next.fired;
  return pushInbox({ ...next, board: { ...next.board, confidence: Math.max(35, next.board.confidence) } }, {
    from: 'DIRETORIA', senderName: 'Conselho do clube', subject: 'O conselho deu mais uma chance', choices: [], link: 'FINANCAS',
    body: 'O prazo venceu sem as vitórias pedidas. O conselho decidiu manter você no cargo e volta a cobrar nas próximas semanas.',
  });
}

export interface SeatReport { matches: FmMatchRecord[]; rankFrom: number; rankTo: number; balanceFromK: number; balanceToK: number; assisted: boolean }
export interface TurnReport { season: number; week: number; seats: SeatReport[]; duels: DuelResult[] }
export interface TurnInput {
  offers?: RoomOffer[];
  /** Assentos que não marcaram Pronto no prazo. */
  assisted?: readonly number[];
  audit?: Audit;
}

/**
 * Vira a semana da sala: abre os lances, treina, joga e fecha. Não depende de relógio nem de quem chamou: mesma sala e
 * mesmas ordens, mesmo resultado.
 */
export function advanceRoomWeek(start: Room, { offers = [], assisted = [], audit }: TurnInput = {}): { room: Room; offers: RoomOffer[]; report: TurnReport } {
  const before = viewsOf(start);
  const { season, week } = start.world;
  const market = resolveMarket(start, offers);
  const monday = firstDayOf(absWeek(start.world));

  const work = roomRun(market.room, audit);
  work.desk((s) => completeLineup(assisted.includes(s.humanClubIds!.indexOf(s.userClubId)) ? assist(s) : s));
  work.desk(runWeeklySchedule);
  work.world((s) => advanceNews(s, absDay(s) + 1, monday + MATCH_DAY));

  const duels: DuelResult[] = [];
  let played = work.room();
  for (let next: Room | null = played; next; next = playRound(played, duels, audit)) played = next;

  const close = roomRun(played, audit);
  close.desk(runHomeDay);
  close.world((s) => advanceRumors(s, monday + CLOSING_DAY));
  closeWeek(close, { season, week });
  close.desk((s) => keepJob(advanceTables(rebaseDiary(s))));
  close.world((s) => advanceRumors(s));
  const room = close.room();
  return {
    room, offers: market.offers,
    report: {
      season, week, duels,
      seats: viewsOf(room).map((v, i) => ({
        matches: v.matchHistory.filter((m) => m.season === season && m.week === week),
        rankFrom: getUserClub(before[i]).vrsRank, rankTo: getUserClub(v).vrsRank, balanceFromK: getUserClub(before[i]).balanceK, balanceToK: getUserClub(v).balanceK,
        assisted: assisted.includes(i),
      })),
    },
  };
}
