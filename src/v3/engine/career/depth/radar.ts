// Radar: o que falta no time, por que olhar para cada nome agora e quanto ele deve custar, só com o que o clube sabe.
import { ageText, PLAYER_ROLES } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import type { PlayerRole } from '../../../types.ts';
import { clamp } from '../../career.ts';
import { benchOf, getUserClub, mean, rungOf, startersOf } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { getPlayerKnowledge, getScoutedLevels } from './scouting.ts';
import { shelfOf } from './shelf.ts';
import { huntsOf } from './squadCalls.ts';
import { getDepth } from './state.ts';
import { blockerFor, creditLeftK, opensLater, priceRange, salaryRange, slotFor, tableKindOf } from './table.ts';
import type { TableBlocker } from './table.ts';
import { activeRumors } from './transfers.ts';
import type { MarketMove, ScoutedLevels, ShelfNote } from './types.ts';
import { getPlayerWill, isInCrisis, payrollOf } from './valuation.ts';
import type { PlayerWill } from './valuation.ts';

type Range = [low: number, high: number];
const mid = ([low, high]: Range) => (low + high) / 2;

// ─── O que falta no time ─────────────────────────────────────────────────────

/** PROCURA: a análise do elenco mandou achar outro para a função. */
export type NeedCode = 'PROCURA' | 'VAGA' | 'ELO_FRACO' | 'CONTRATO' | 'IDADE' | 'SEM_RESERVA';
export interface SquadNeed {
  code: NeedCode;
  /** Função que resolve. null: qualquer uma serve. */
  role: PlayerRole | null;
  player: { id: string; nick: string } | null;
  /** Pontos abaixo dos vizinhos de ranking, meses de contrato, idade ou gente no elenco, conforme o código. */
  value: number;
}
const NEEDS_LIMIT = 3;
/** Quem está a até seis degraus de nós no ranking: é com eles que se disputa vaga. */
const NEIGHBOURS = 6;
const WEAK_GAP = 2;
const VETERAN = 30;
const FULL_BENCH = 6;

const neighboursOf = (state: FmCareerState): RealPlayer[] => {
  const user = getUserClub(state);
  return state.clubs.filter((c) => c.id !== user.id && Math.abs(rungOf(c.vrsRank) - rungOf(user.vrsRank)) <= NEIGHBOURS).flatMap(startersOf);
};

/** As três necessidades que mais pesam, da mais urgente à menos. Uma por jogador. */
export function squadNeeds(state: FmCareerState): SquadNeed[] {
  const user = getUserClub(state);
  const lineup = startersOf(user);
  const near = neighboursOf(state);
  const hunts = huntsOf(state);
  const found: (SquadNeed & { weight: number })[] = hunts.map(({ role, id, nick }) => ({ code: 'PROCURA', role, player: { id, nick }, value: 0, weight: 200 }));
  for (const role of PLAYER_ROLES.filter((r) => !hunts.some((h) => h.role === r))) {
    const holder = lineup.filter((p) => p.role === role).sort((a, b) => a.overall - b.overall)[0];
    if (!holder) {
      found.push({ code: 'VAGA', role, player: null, value: 0, weight: 100 });
      continue;
    }
    const need = (code: NeedCode, value: number, weight: number) => found.push({ code, role, player: { id: holder.id, nick: holder.nick }, value, weight });
    const gap = Math.round(mean(near.filter((p) => p.role === role).map((p) => p.overall)) - holder.overall);
    if (gap >= WEAK_GAP) need('ELO_FRACO', gap, 30 + gap * 8);
    if (!holder.loan && holder.contractMonths <= 6) need('CONTRATO', holder.contractMonths, 74 - holder.contractMonths * 4);
    if (holder.age >= VETERAN && !benchOf(user).some((p) => p.role === role && p.age <= 23)) need('IDADE', holder.age, 20 + (holder.age - VETERAN) * 4);
  }
  if (user.players.length < FULL_BENCH) found.push({ code: 'SEM_RESERVA', role: null, player: null, value: user.players.length, weight: 34 });
  const seen = new Set<string>();
  return found.sort((a, b) => b.weight - a.weight)
    .filter((n) => !n.player || (!seen.has(n.player.id) && seen.add(n.player.id))).slice(0, NEEDS_LIMIT).map(({ code, role, player, value }) => ({ code, role, player, value }));
}

// ─── Por que olhar para ele agora ────────────────────────────────────────────

export type InterestCode = 'RUMOR' | 'FORA_DOS_PLANOS' | 'LIVRE' | 'FIM_CONTRATO' | 'CRISE' | 'RESERVA' | 'INSATISFEITO' | 'JOVEM' | 'EM_ALTA';
export interface Interest { code: InterestCode; data: Record<string, string | number> }

const GROWTH = 6;
const HOT_RATING = 1.12;
const UNHAPPY = 66;

/** Do motivo mais urgente ao menos. Potencial só entra com o que o relatório já permite dizer. */
function interestsOf(player: RealPlayer, club: RealClub | null, view: ScoutedLevels, rumor: MarketMove | undefined, shelf: ShelfNote | null): Interest[] {
  const all: (Interest | false | null)[] = [
    !!rumor && { code: 'RUMOR', data: { club: rumor.toName } },
    !!shelf && { code: 'FORA_DOS_PLANOS', data: { reason: shelf.reason, since: shelf.since } },
    !club && { code: 'LIVRE', data: {} },
    !!club && player.contractMonths <= 6 && shelf?.reason !== 'SAINDO' && { code: 'FIM_CONTRATO', data: { months: player.contractMonths, club: club.name } },
    !!club && isInCrisis(club) && { code: 'CRISE', data: { club: club.name } },
    !!club && !player.isStarter && !shelf && { code: 'RESERVA', data: { club: club.name } },
    !!club && player.morale < UNHAPPY && { code: 'INSATISFEITO', data: { club: club.name } },
    player.age <= 21 && !!view.potential && !!view.overall && mid(view.potential) - mid(view.overall) >= GROWTH && { code: 'JOVEM', data: { age: ageText(player), low: view.potential[0], high: view.potential[1] } },
    player.stats.rating >= HOT_RATING && { code: 'EM_ALTA', data: { rating: player.stats.rating } },
  ];
  return all.filter((x): x is Interest => !!x);
}

// ─── A lista ─────────────────────────────────────────────────────────────────

export interface MarketTarget {
  player: RealPlayer;
  club: RealClub | null;
  view: ScoutedLevels;
  /** Entre quanto e quanto o clube dele deve fechar: a faixa com que a mesa abre. null para quem chega livre. */
  priceK: Range | null;
  salaryK: Range;
  will: PlayerWill;
  interests: Interest[];
  /** A necessidade do time que ele resolve. */
  need: SquadNeed | null;
  blocker: TableBlocker | null;
  /** Cabe no caixa com o que ainda dá para parcelar? */
  fits: boolean;
  /** Ordem da lista: quanto maior, mais serve a este time agora. */
  score: number;
}

const INTEREST_SCORE: Record<InterestCode, number> = { RUMOR: 3, FORA_DOS_PLANOS: 9, LIVRE: 5, FIM_CONTRATO: 7, CRISE: 6, RESERVA: 5, INSATISFEITO: 5, JOVEM: 6, EM_ALTA: 4 };

const lists = new WeakMap<FmCareerState, MarketTarget[]>();
/** Todo mundo que dá para contratar, com o que se sabe de cada um. Quem mais serve ao time vem primeiro. */
export function marketTargets(state: FmCareerState): MarketTarget[] {
  // A lista, a ficha e a análise do elenco leem o mesmo save: a conta de novecentos nomes sai uma vez.
  let list = lists.get(state);
  if (!list) lists.set(state, (list = readTargets(state)));
  return list;
}

function readTargets(state: FmCareerState): MarketTarget[] {
  const user = getUserClub(state);
  const needs = squadNeeds(state);
  const rumors = new Map(activeRumors(state).map((m) => [m.playerId, m]));
  const purseK = user.balanceK + creditLeftK(state);
  const roomK = user.monthlySponsorK - payrollOf(user);
  // Quem cada função tiraria do time: igual para todos os nomes dela.
  const slots = Object.fromEntries(PLAYER_ROLES.map((role) => [role, slotFor(state, { role })])) as Record<PlayerRole, RealPlayer | null>;
  const usual = mean(neighboursOf(state).map((p) => p.overall)) - 2;
  const read = (player: RealPlayer, club: RealClub | null): MarketTarget => {
    // O que as contas têm em comum sai uma vez por jogador.
    const knowledge = getPlayerKnowledge(state, player);
    const will = getPlayerWill(state, player);
    const view = getScoutedLevels(state, player, knowledge);
    const priceK = priceRange(state, player, false, knowledge);
    const salaryK = salaryRange(state, player, will, knowledge);
    const interests = interestsOf(player, club, view, rumors.get(player.id), shelfOf(state, player));
    const need = needs.find((n) => n.role === player.role) ?? null;
    const blocker = blockerFor(state, tableKindOf(state, player), player, club, will);
    const slot = slots[player.role];
    const fits = !priceK || priceK[0] <= purseK;
    // Vaga vazia não tem titular para comparar: vale quem joga na nossa altura do ranking.
    const gain = mid(view.overall ?? [player.overall, player.overall]) - (slot?.overall ?? usual);
    const score = clamp(gain * 3, -36, 30) + (need ? 16 - needs.indexOf(need) * 4 : 0) + (will.score - 50) * 0.25
      + interests.slice(0, 2).reduce((s, x) => s + INTEREST_SCORE[x.code], 0) - (fits ? 0 : 40) - (salaryK[0] > roomK ? 14 : 0) - (opensLater(blocker) ? (blocker === 'MESA_FECHADA' ? 0 : 10) : blocker ? 60 : 0);
    return { player, club, view, priceK, salaryK, will, interests, need, blocker, fits, score };
  };
  return [...state.clubs.filter((c) => c.id !== user.id).flatMap((c) => c.players.filter((p) => !p.loan).map((p) => read(p, c))), ...state.freeAgents.map((p) => read(p, null))]
    .sort((a, b) => b.score - a.score || (a.player.id < b.player.id ? -1 : 1));
}

const STORIES = 3;
/** Três nomes que contam histórias diferentes: um motivo, uma função e um clube de cada vez. */
export function marketStories(targets: MarketTarget[]): MarketTarget[] {
  const picked: MarketTarget[] = [];
  for (const t of targets) {
    if (picked.length >= STORIES) break;
    if (t.blocker || !t.fits || !t.interests.length || t.score <= 0) continue;
    if (picked.some((p) => p.interests[0].code === t.interests[0].code || p.player.role === t.player.role || (p.club && p.club.id === t.club?.id))) continue;
    picked.push(t);
  }
  return picked;
}

// ─── O circuito se mexe ──────────────────────────────────────────────────────

const FEED_WEEKS = 8;
/** Rumores primeiro, do que fecha antes; depois os negócios recentes, do mais novo ao mais velho. */
export function marketFeed(state: FmCareerState, now: number): MarketMove[] {
  const closed = getDepth(state).moves.filter((m) => (m.status === 'FECHADO' || m.status === 'NOSSO') && now - m.dueAbsWeek <= FEED_WEEKS);
  return [...activeRumors(state).sort((a, b) => a.dueAbsWeek - b.dueAbsWeek), ...closed.sort((a, b) => b.dueAbsWeek - a.dueAbsWeek)];
}
