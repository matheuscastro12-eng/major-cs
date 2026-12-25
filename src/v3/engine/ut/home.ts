// A casa do clube: o que vale fazer agora e por quê, e o que mudou desde a última visita. Só a regra: a tela desenha o que
// sai daqui, e agir é sempre pelas funções de cada modo.
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import type { PlayerRole } from '../../types.ts';
import { ARENA_TABLE_REWARDS, claimArenaTableReward, getArenaTables } from './arenaTables.ts';
import { EVO_TRACKS, evoObjectives, previewCardEvolution, startCardEvolution } from './cardEvo.ts';
import type { EvoMetric, EvoObjective } from './cardEvo.ts';
import { capsuleResale, getUtCapsule, UT_CAPSULE_CATALOG } from './capsules.ts';
import type { UtCapsuleId } from './capsules.ts';
import { createUtCard, getUtTemplate, squadProblem, utMarketValue } from './cards.ts';
import { findCoach } from './chemistry.ts';
import type { UtCoach } from './chemistry.ts';
import { getActiveSquad } from './club.ts';
import { coachesOf, coachValue, evenPoints } from './coaching.ts';
import { claimDraftReward, DRAFT_REWARDS } from './draft.ts';
import { claimRivalsCheckpoint, claimRivalsWeeklyReward, getRivalsWeek, rivalsLadder } from './rivals.ts';
import type { RivalsMilestone } from './rivals.ts';
import { rewardPool } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { auctionNet } from './market.ts';
import { dailyPackDeal, packResale } from './packs.ts';
import type { PackDeal } from './packs.ts';
import { cardPoints, clubPower, powerContext, TEAM_WORTH } from './power.ts';
import { completeSbc, getSbcChallenge, listSbcs, suggestSbcCards } from './sbcChallenges.ts';
import { claimAllSeasonPass, getSeasonPass, SEASON_PASS_TIERS, seasonPassLevel } from './seasonPass.ts';
import { getUtPack, UT_PACK_CATALOG } from './store.ts';
import { swissWindow } from './swiss.ts';
import { teamOfTheWeek, weekOf } from './totw.ts';
import type { UtAuctionEvent, UtCard, UtCardTemplate, UtDivision, UtPackId, UtResult, UtSquad, UtState } from './types.ts';
import { autoBuildSquad, setCoach } from './utEngine.ts';
import { claimWeekendMajorReward, enterWeekend, WEEKEND_MAJOR_MATCHES, weekendMajorFixture, weekendMajorTier } from './weekendMajor.ts';

// ─── Prêmio pronto ───────────────────────────────────────────────────────────

/** Já ganho, esperando só o toque. */
export type UtDue = { rewards: UtReward[] } & (
  | { id: 'RIVALS' | 'WEEKEND' | 'DRAFT'; wins: number }
  | { id: 'CHECKPOINT'; division: UtDivision }
  | { id: 'TABLE'; wins: number }
  | { id: 'PASS'; levels: number[] }
);

/** Dois prêmios do mesmo modo são prêmios diferentes. */
export const dueKey = (due: UtDue) => `${due.id}-${due.id === 'CHECKPOINT' ? due.division : due.id === 'PASS' ? '' : due.wins}`;

/** Tudo o que o clube já ganhou e ainda não pegou, na ordem em que faz mais falta. */
export function dueRewards(state: UtState, now = Date.now()): UtDue[] {
  const due: UtDue[] = [];
  const ladder = rivalsLadder(state, now);
  const week = ladder.weekly.filter((m) => m.status === 'LIBERADO');
  if (week.length) due.push({ id: 'RIVALS', wins: week.at(-1)!.milestone, rewards: week.map((m) => m.current) });
  for (const { division, checkpoint } of ladder.steps) if (checkpoint?.status === 'LIBERADO') due.push({ id: 'CHECKPOINT', division, rewards: [checkpoint.reward] });
  const major = state.weekendMajor;
  if (major && !major.claimed && major.results.length && (major.results.length >= WEEKEND_MAJOR_MATCHES || now >= major.closesAt)) {
    due.push({ id: 'WEEKEND', wins: major.wins, rewards: [weekendMajorTier(major.wins).reward] });
  }
  if (state.draft?.status === 'ENCERRADO' && !state.draft.claimed) due.push({ id: 'DRAFT', wins: state.draft.wins, rewards: [DRAFT_REWARDS[state.draft.wins]] });
  const tables = getArenaTables(state, now);
  for (const { wins, reward } of ARENA_TABLE_REWARDS) if (tables.wins >= wins && !tables.claimed.includes(wins)) due.push({ id: 'TABLE', wins, rewards: [reward] });
  const pass = getSeasonPass(state, now);
  const reached = SEASON_PASS_TIERS.filter((t) => t.level <= seasonPassLevel(pass));
  const free = reached.filter((t) => !pass.claimed.includes(t.level));
  const premium = pass.premiumUnlocked ? reached.filter((t) => !pass.premiumClaimed?.includes(t.level)) : [];
  if (free.length + premium.length) {
    due.push({ id: 'PASS', levels: [...new Set([...free, ...premium].map((t) => t.level))], rewards: [...free.map((t) => t.reward), ...premium.map((t) => t.premiumReward)] });
  }
  return due;
}

export function claimDue(state: UtState, due: UtDue, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  if (due.id === 'RIVALS') return claimRivalsWeeklyReward(state, now);
  if (due.id === 'CHECKPOINT') return claimRivalsCheckpoint(state, due.division, now);
  if (due.id === 'WEEKEND') return claimWeekendMajorReward(state, now);
  if (due.id === 'DRAFT') return claimDraftReward(state, now);
  return due.id === 'TABLE' ? claimArenaTableReward(state, due.wins, now) : claimAllSeasonPass(state, now);
}

const addAll = <K extends string>(all: (Partial<Record<K, number>> | undefined)[]): Partial<Record<K, number>> | undefined => {
  const sum: Partial<Record<K, number>> = {};
  for (const counts of all) for (const [id, n] of Object.entries(counts ?? {}) as [K, number][]) sum[id] = (sum[id] ?? 0) + n;
  return Object.keys(sum).length ? sum : undefined;
};

/** O que se conta somado: moedas, packs, cápsulas e tickets. Carta e cosmético continuam um a um em `rewards`. */
export const sumRewards = (rewards: UtReward[]): Pick<UtReward, 'coins' | 'packs' | 'capsules' | 'evoTickets'> => ({
  coins: rewards.reduce((n, r) => n + (r.coins ?? 0), 0), packs: addAll(rewards.map((r) => r.packs)), capsules: addAll(rewards.map((r) => r.capsules)),
  evoTickets: rewards.reduce((n, r) => n + (r.evoTickets ?? 0), 0),
});

// ─── Banco melhor que o quinteto ─────────────────────────────────────────────

export interface BenchPick {
  /** O clube com o quinteto trocado. */
  state: UtState;
  /** Quem entra, e no lugar de quem. */
  swaps: { card: UtCard; out: UtCard | undefined }[];
  /** O que o quinteto novo põe num jogo parelho, em pontos de chance. */
  points: number;
}
/** Cada nome do quinteto novo precisa valer ao menos isto, e o quinteto inteiro, TEAM_WORTH: insistir em menos só atrapalha. */
const SWAP_WORTH = 1;

/** O melhor quinteto do clube, quando ele joga bem mais do que o de hoje. Titular subindo numa trilha fica: foi escolha. */
export function benchPick(state: UtState, now = Date.now()): BenchPick | null {
  const five = getActiveSquad(state);
  const climbing = five.filter((c) => c.evo && !c.evo.completed);
  const free = state.clubCards.filter((c) => !climbing.some((up) => up.role === c.role && up !== c));
  const built = autoBuildSquad({ ...state, clubCards: free }, 'FORCA', now);
  if (!built.ok || five.length < 5) return null;
  let next = { ...state, activeSquad: built.state.activeSquad };
  for (const role of PLAYER_ROLES) {
    const kept = { ...next, activeSquad: { ...next.activeSquad, [role]: state.activeSquad[role] } };
    if (!squadProblem(getActiveSquad(kept)) && evenPoints(clubPower(next, now) - clubPower(kept, now)) < SWAP_WORTH) next = kept;
  }
  const points = evenPoints(clubPower(next, now) - clubPower(state, now));
  if (points < TEAM_WORTH) return null;
  const find = (squad: UtSquad, role: PlayerRole) => state.clubCards.find((c) => c.id === squad[role]);
  const swaps = PLAYER_ROLES.flatMap((role) => {
    const card = find(next.activeSquad, role);
    return !card || five.includes(card) ? [] : [{ card, out: find(state.activeSquad, role) }];
  });
  return { state: next, swaps, points };
}

// ─── Evolução ────────────────────────────────────────────────────────────────

export interface EvoPick {
  card: UtCard;
  after: UtCard;
  trackId: string;
  /** O que ela passa a pôr num jogo parelho, em pontos de chance. */
  points: number;
  /** Moedas da entrada. 0 com um Ticket EVO na mão. */
  cost: number;
}

/** O titular que mais cresce com o que o clube tem hoje. null quando nada compensa ou não dá para pagar. */
export function bestEvo(state: UtState, now = Date.now()): EvoPick | null {
  let best: EvoPick | null = null;
  for (const card of getActiveSquad(state)) {
    for (const track of EVO_TRACKS) {
      if (!startCardEvolution(state, card.id, track.id).ok) continue;
      const { after } = previewCardEvolution(card, track);
      const points = cardPoints(state, after, now)?.points ?? 0;
      if (points > (best?.points ?? 0)) best = { card, after, trackId: track.id, points, cost: state.evoTickets ? 0 : track.cost };
    }
  }
  return best;
}

/** O que um titular costuma fazer numa partida: serve só para dizer "sai hoje". */
const USUAL: Record<EvoMetric, number> = { KILLS: 15, HEADSHOTS: 7, AWP_KILLS: 8, ENTRY_KILLS: 3, FLASH_ASSISTS: 2, CLUTCHES: 1, WINS: 1, MATCHES: 1 };

export interface EvoNear {
  card: UtCard;
  /** A carta depois da etapa. */
  after: UtCard;
  /** O que falta, já descontado o que ela fez. */
  left: (EvoObjective & { current: number })[];
}

/** Titular a uma partida comum de subir. Objetivo preso a um mapa fica de fora: o mapa ainda não saiu. */
export function evoNear(state: UtState): EvoNear | null {
  for (const card of getActiveSquad(state)) {
    const left = evoObjectives(card).filter((o) => o.current < o.target);
    const track = EVO_TRACKS.find((t) => t.id === card.evo?.trackId);
    if (!track || !left.length || left.some((o) => o.mapId || o.target - o.current > USUAL[o.metric])) continue;
    return { card, left, after: previewCardEvolution(card, track).stages[0] };
  }
  return null;
}

// ─── DME que já fecha ────────────────────────────────────────────────────────

export interface ReadyDme {
  challengeId: string;
  /** As cinco reservas que saem do clube. */
  ids: string[];
  reward: UtReward;
  /** O que o prêmio deixa em moedas e o que as cinco cartas deixariam no leilão. */
  gets: number;
  gives: number;
}

/** A conta do pack é uma média: a troca precisa compensar também para quem abre um pouco pior. */
const DME_MARGIN = 1.1;

/**
 * As moedas que o prêmio deixa em média, com pack e cápsula abertos e vendidos. Carta, técnico, cosmético e ticket não se
 * vendem: não entram na conta.
 */
export const rewardResale = (reward: UtReward): number => (reward.coins ?? 0)
  + Object.entries(reward.packs ?? {}).reduce((sum, [id, n]) => sum + packResale(getUtPack(id as UtPackId)!) * n, 0)
  + Object.entries(reward.capsules ?? {}).reduce((sum, [id, n]) => sum + capsuleResale(getUtCapsule(id as UtCapsuleId)!) * n, 0);

/** Quais DMEs ainda valem a busca: `readyDme` custa alguns milissegundos por desafio, e a tela faz um por vez. */
export const openDmes = (state: UtState, now = Date.now()): string[] => listSbcs(state, now).filter((e) => !e.completed).map((e) => e.challenge.id);

/** O clube sem o melhor quinteto dele: a reserva que joga mais do que o titular entra em campo, não num DME. */
function spares(state: UtState, now: number): UtState {
  const best = Object.values(autoBuildSquad(state, 'FORCA', now).state.activeSquad);
  return { ...state, clubCards: state.clubCards.filter((c) => !best.includes(c.id)) };
}
/** As cinco mais baratas que fecham o desafio, e o que elas deixariam no leilão. */
function fiveFor(club: UtState, challengeId: string, now: number): { ids: string[]; gives: number } | null {
  const { ids, valid } = suggestSbcCards(club, challengeId, now);
  return valid ? { ids, gives: club.clubCards.filter((c) => ids.includes(c.id)).reduce((sum, c) => sum + auctionNet(c), 0) } : null;
}

/** O desafio fecha com quem não faz falta ao quinteto, e a pessoa termina com mais moedas do que se vendesse as cinco. */
export function readyDme(state: UtState, challengeId: string, now = Date.now()): ReadyDme | null {
  const challenge = getSbcChallenge(challengeId, now), five = challenge && fiveFor(spares(state, now), challengeId, now);
  if (!five) return null;
  const { reward } = challenge, gets = rewardResale(reward);
  return gets > 0 && gets >= five.gives * DME_MARGIN ? { challengeId, reward, gets, ...five } : null;
}

export const deliverDme = (state: UtState, dme: Pick<ReadyDme, 'challengeId' | 'ids'>, now = Date.now()) => completeSbc(state, dme.challengeId, dme.ids, { now });

// ─── DME que paga em quem joga ───────────────────────────────────────────────

/** O desafio que paga em carta ou técnico, medido pelo que ele muda na partida. */
export interface StarDme {
  challengeId: string;
  /** As cinco reservas que saem do clube, e o que elas deixariam no leilão. */
  ids: string[];
  gives: number;
  reward: UtReward;
  /** O que o prêmio põe num jogo parelho, em pontos de chance, contra o quinteto de hoje. No sorteio, a média. */
  points: number;
  /** Quem pode vir, com chances iguais, no lugar de quem e com quantos pontos. Quem ficaria no banco soma 0. */
  cards: { card: UtCardTemplate; out: UtCard | null; points: number }[];
  /** O técnico que assina, e o melhor que o clube já pode chamar: é contra ele que os pontos contam. */
  coach?: { signs: UtCoach; best: UtCoach };
}

/** O que o prêmio muda na partida. null quando ele não traz ninguém. */
function prizePlay(state: UtState, { coachId, templateId, draw }: UtReward, now: number): Pick<StarDme, 'points' | 'cards' | 'coach'> | null {
  const signs = findCoach(coachId);
  if (signs) {
    const five = getActiveSquad(state), context = powerContext(state, now);
    const even = (coach: UtCoach) => coachValue(coach, five, context).even;
    const best = coachesOf(state).reduce((a, b) => (even(b) > even(a) ? b : a));
    return { points: even(signs) - even(best), cards: [], coach: { signs, best } };
  }
  const pool = templateId ? [getUtTemplate(templateId)!] : draw ? rewardPool(draw, now) : [];
  const cards = pool.map((card) => {
    const plays = cardPoints(state, createUtCard(card, 1, 'premio'), now);
    return { card, out: plays?.out ?? null, points: Math.max(0, plays?.points ?? 0) };
  });
  return cards.length ? { points: cards.reduce((sum, c) => sum + c.points, 0) / cards.length, cards } : null;
}

/** O que o prêmio custaria comprado, com o sorteio na média. Técnico não tem preço. */
const prizeCost = ({ reward, cards }: Pick<StarDme, 'reward' | 'cards'>): number =>
  (cards.length ? (reward.coins ?? 0) + cards.reduce((sum, c) => sum + utMarketValue(c.card), 0) / cards.length : Infinity);

/**
 * O que fecha com quem não faz falta e mais melhora o time. null quando nenhum chega a se sentir na partida, ou quando as
 * cinco valem mais do que quem viria: ninguém queima uma lenda para ganhar outra.
 */
export function starDme(state: UtState, now = Date.now()): StarDme | null {
  if (state.liveMatch || getActiveSquad(state).length < 5) return null;
  const stars = openDmes(state, now).flatMap((challengeId) => {
    const { reward } = getSbcChallenge(challengeId, now)!, play = prizePlay(state, reward, now);
    return play && play.points >= TEAM_WORTH ? { challengeId, reward, ...play } : [];
  }).sort((a, b) => b.points - a.points);
  const club = stars.length ? spares(state, now) : state;
  for (const star of stars) {
    const five = fiveFor(club, star.challengeId, now);
    if (five && five.gives <= prizeCost(star)) return { ...star, ...five };
  }
  return null;
}

/** Entrega as cinco. O técnico já assume a prancheta: foi por ele que elas saíram. */
export function deliverStar(state: UtState, star: StarDme, now = Date.now()): ReturnType<typeof deliverDme> {
  const done = deliverDme(state, star, now);
  return done.ok && star.coach ? { ...done, state: setCoach(done.state, star.coach.signs.id).state } : done;
}

// ─── O que fazer agora ───────────────────────────────────────────────────────

export type UtStep =
  | { kind: 'LIVE' }
  /** Vaga aberta no quinteto. `fill`: dá para completar com o que já é do clube. */
  | { kind: 'SQUAD'; missing: PlayerRole[]; fill: boolean }
  | { kind: 'DUE'; due: UtDue }
  | { kind: 'PACK'; packId: UtPackId; total: number }
  | { kind: 'CAPSULE'; capsuleId: UtCapsuleId; total: number }
  | { kind: 'BENCH'; bench: BenchPick }
  | { kind: 'STAR'; star: StarDme }
  /** Weekend Major aberto, com partidas por jogar. */
  | { kind: 'WEEKEND'; left: number; wins: number; closesAt: number; started: boolean }
  | { kind: 'EVO'; evo: EvoPick }
  /** Meta da semana a uma vitória. */
  | { kind: 'GOAL'; milestone: RivalsMilestone; reward: UtReward }
  /** Draft já pago: escolha por fazer, ou a próxima rodada da chave. */
  | { kind: 'DRAFT' }
  | { kind: 'DME'; dme: ReadyDme }
  | { kind: 'RIVALS' }
  /** As três metas da semana já saíram: os elencos do dia pagam mais do que o Rivals. */
  | { kind: 'BATTLES' };

/** Packs e cápsulas à espera de abrir, do mais caro ao mais barato. O que saiu do catálogo não abre e não conta. */
export const waitingPacks = (state: UtState) => UT_PACK_CATALOG.map((p) => [p.id, state.unopenedPacks[p.id] ?? 0] as [UtPackId, number]).filter(([, n]) => n > 0).reverse();
export const waitingCapsules = (state: UtState) =>
  UT_CAPSULE_CATALOG.map((c) => [c.id, state.unopenedCapsules?.[c.id] ?? 0] as [UtCapsuleId, number]).filter(([, n]) => n > 0).reverse();
const countOf = (list: [string, number][]) => list.reduce((sum, [, n]) => sum + n, 0);

export interface UtFound {
  dme?: ReadyDme | null;
  star?: StarDme | null;
  /** A lenda já teve a vez dela no palco e a pessoa seguiu em frente: ela espera como a próxima da fila. */
  starSeen?: boolean;
}

/**
 * O que fazer agora, do mais urgente ao que sempre dá: a primeira é a ação da tela, e as seguintes são o "depois". Prêmio,
 * pack e escalação vêm antes de jogar porque mudam o quinteto que joga; o que tem hora para acabar vem antes do que espera.
 */
export function utSteps(state: UtState, now = Date.now(), { dme, star, starSeen }: UtFound = {}): UtStep[] {
  if (state.liveMatch) return [{ kind: 'LIVE' }];
  const steps: UtStep[] = [];
  const missing = PLAYER_ROLES.filter((r) => !state.clubCards.some((c) => c.id === state.activeSquad[r]));
  if (missing.length) steps.push({ kind: 'SQUAD', missing, fill: autoBuildSquad(state, 'FORCA', now).ok });
  for (const due of dueRewards(state, now)) steps.push({ kind: 'DUE', due });
  const packs = waitingPacks(state), capsules = waitingCapsules(state);
  if (packs.length) steps.push({ kind: 'PACK', packId: packs[0][0], total: countOf(packs) });
  if (capsules.length) steps.push({ kind: 'CAPSULE', capsuleId: capsules[0][0], total: countOf(capsules) });
  if (missing.length) return steps;
  const bench = benchPick(state, now);
  if (bench) steps.push({ kind: 'BENCH', bench });
  // Gastar carta só depois que quem já é do clube entrou em campo: os pontos da lenda contam contra o quinteto de hoje.
  const next: UtStep[] = star && !bench ? [{ kind: 'STAR', star }] : [];
  if (!starSeen) steps.push(...next);
  // A entrada do modo marcou o primeiro jogo no Rivals, com a chance dele: nem o Weekend Major passa na frente.
  const first = !state.history.length;
  if (first) steps.push({ kind: 'RIVALS' });
  const slot = swissWindow(now);
  const weekend = slot.open ? enterWeekend(state, now) : state;
  if (slot.open && weekendMajorFixture(weekend, now)) {
    const run = weekend.weekendMajor!;
    steps.push({ kind: 'WEEKEND', left: WEEKEND_MAJOR_MATCHES - run.results.length, wins: run.wins, closesAt: run.closesAt, started: run.results.length > 0 });
  }
  // Evoluir só pede partida: sem nenhuma carta na trilha, cada jogo é progresso perdido. Com uma já subindo, jogar vem
  // antes. E quem nunca jogou não tem por que pensar nisso.
  const evo = first ? null : bestEvo(state, now);
  const climbing = state.clubCards.some((c) => c.evo && !c.evo.completed);
  if (evo && !climbing) steps.push({ kind: 'EVO', evo });
  const week = getRivalsWeek(state, now);
  const { weekly } = rivalsLadder(state, now);
  const goal = weekly.find((m) => m.milestone - week.wins === 1);
  if (goal) steps.push({ kind: 'GOAL', milestone: goal.milestone, reward: goal.current });
  if (state.draft?.status === 'MONTANDO' || state.draft?.status === 'JOGANDO') steps.push({ kind: 'DRAFT' });
  if (dme) steps.push({ kind: 'DME', dme });
  if (!goal && !first) steps.push({ kind: weekly.some((m) => m.status === 'BLOQUEADO') ? 'RIVALS' : 'BATTLES' });
  if (evo && climbing) steps.push({ kind: 'EVO', evo });
  if (starSeen) steps.splice(1, 0, ...next);
  return steps;
}

// ─── Desde a última vez ──────────────────────────────────────────────────────

const DAY = 86_400_000;

/** O que o clube já viu, anotado a cada visita à Casa. */
export interface UtSeen {
  at: number;
  week: string;
  /** Meus jogadores em chamas naquele dia. */
  fire: string[];
  /** O aviso de leilão mais novo já lido. */
  auction?: string;
}

const auctionKey = (e: UtAuctionEvent | undefined) => e && `${e.kind}:${e.listingId}`;
const mineOnFire = (state: UtState, now: number) => {
  const mine = new Set(state.clubCards.map((c) => c.playerId));
  return teamOfTheWeek(weekOf(now)).filter((p) => mine.has(p.playerId));
};

export const lookAround = (state: UtState, now = Date.now()): UtSeen => {
  const auction = auctionKey(state.market.log?.[0]);
  return { at: now, week: weekOf(now), fire: mineOnFire(state, now).map((p) => p.playerId), ...(auction && { auction }) };
};

export type UtNews =
  | { kind: 'AUCTION'; event: UtAuctionEvent }
  | { kind: 'FIRE_IN' | 'FIRE_OUT'; card: UtCard }
  | { kind: 'WEEKEND'; closesAt: number }
  /** Semana nova: metas do Rivals, liga e missões recomeçam. */
  | { kind: 'WEEK' }
  /** Dia novo: a oferta da loja mudou. */
  | { kind: 'DEAL'; deal: PackDeal };

/** O que mudou entre aquela visita e agora, do que mexe no quinteto ao que só mexe na agenda. */
export function newsSince(state: UtState, seen: UtSeen, now = Date.now()): UtNews[] {
  const news: UtNews[] = [];
  const log = state.market.log ?? [];
  const read = log.findIndex((e) => auctionKey(e) === seen.auction);
  for (const event of log.slice(0, read < 0 ? undefined : read)) news.push({ kind: 'AUCTION', event });
  if (seen.week !== weekOf(now)) {
    const mine = (playerId: string) => state.clubCards.filter((c) => c.playerId === playerId).sort((a, b) => b.overall - a.overall)[0];
    const fire = mineOnFire(state, now).map((p) => p.playerId);
    for (const id of fire.filter((p) => !seen.fire.includes(p))) news.push({ kind: 'FIRE_IN', card: mine(id) });
    for (const id of seen.fire.filter((p) => !fire.includes(p) && mine(p))) news.push({ kind: 'FIRE_OUT', card: mine(id) });
  }
  const slot = swissWindow(now);
  if (slot.open && slot.opensAt > seen.at) news.push({ kind: 'WEEKEND', closesAt: slot.closesAt });
  if (seen.week !== weekOf(now)) news.push({ kind: 'WEEK' });
  const deal = dailyPackDeal(state, now);
  if (Math.floor(seen.at / DAY) < Math.floor(now / DAY) && !deal.used) news.push({ kind: 'DEAL', deal });
  return news;
}
