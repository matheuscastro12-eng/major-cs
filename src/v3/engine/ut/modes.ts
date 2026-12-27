// Os cinco modos lado a lado: contra quem é a próxima de cada um, com que chance, o que a vitória paga e quanto falta para o
// prêmio. Só lê o clube: quem abre e quem fecha a partida são as funções de cada modo.
import type { MapId } from '../../types.ts';
import { ARENA_TABLE_REWARDS, ARENA_TABLES, arenaTableRival, getArenaTables } from './arenaTables.ts';
import type { ArenaTable } from './arenaTables.ts';
import { DRAFT_ENTRY_COINS, DRAFT_REWARDS, draftForecast, draftPicksMade, draftRivals, startUtDraft } from './draft.ts';
import type { DraftStatus } from './draft.ts';
import { enterBattles, FEATURED_DIFFICULTIES, featuredPay, featuredRival, getFeaturedSquads, getSquadBattlesWeek, squadBattlesStanding } from './featuredBattles.ts';
import type { FeaturedDifficultyInfo, FeaturedSquad } from './featuredBattles.ts';
import type { UtRival } from './matchFlow.ts';
import { utChance } from './matchFlow.ts';
import type { UtReward } from './rewards.ts';
import { getRivalsWeek, RIVALS_STREAK_MULTIPLIER, rivalsLadder } from './rivals.ts';
import { RIVALS_HOUSE_COINS, RIVALS_HOUSE_POINTS, rivalsFixture } from './rivalsMatch.ts';
import { swissWindow } from './swiss.ts';
import type { UtState } from './types.ts';
import { clubFixture } from './utEngine.ts';
import { enterWeekend, WEEKEND_MAJOR_MATCHES, WEEKEND_MAJOR_TIERS, WEEKEND_MAJOR_WIN, weekendMajorFixture } from './weekendMajor.ts';

export interface ModeGoal {
  /** Quanto já fez e quanto precisa. */
  at: number;
  target: number;
  unit: 'WINS' | 'POINTS';
  /** O nome da faixa ou da divisão que paga. */
  label?: string;
  reward: UtReward;
}

interface Mode {
  /** A próxima partida. Sem `mapId`, o veto ainda decide; `chance` é null com vaga aberta. null com o modo fechado. */
  game: { rival: UtRival; mapId?: MapId; chance: number | null } | null;
  /** O que a vitória põe no clube na hora. */
  win: { coins: number; points: number };
  /** O próximo prêmio. null quando já saíram todos. */
  goal: ModeGoal | null;
}

export interface UtModes {
  /** `double`: a sequência dobra os pontos da próxima vitória. */
  RIVALS: Mode & { double: boolean };
  /** `state`: o clube com os elencos que esta partida pede. `points` e `position` são da liga, e os de `win` também. */
  BATTLES: Mode & { state: UtState; squad: FeaturedSquad; difficulty: FeaturedDifficultyInfo; points: number; position: number };
  /** `state`: o clube já inscrito. `open`: ainda dá para jogar neste fim de semana. `turnsAt`: quando fecha ou, sem `open`, quando abre o próximo. */
  WEEKEND: Mode & { state: UtState; played: number; open: boolean; turnsAt: number };
  /** `picks`: quantas das sete escolhas já foram feitas. FORA é o próximo Draft, com a chave que a inscrição abre. */
  DRAFT: Mode & { status: DraftStatus | 'FORA'; round: number; picks: number };
  ARENA: Mode & { table: ArenaTable };
}
export type UtModeId = keyof UtModes;

const WEEK_MS = 7 * 86_400_000;
/** O clube ainda é o favorito. */
const FAVORITE = 0.5;

const against = (state: UtState, rival: UtRival, now: number) => ({ rival, chance: utChance(clubFixture(state, rival, undefined, now)) });

export const utModes = (state: UtState, now = Date.now()): UtModes => ({
  RIVALS: rivalsMode(state, now), BATTLES: battlesMode(state, now), WEEKEND: weekendMode(state, now), DRAFT: draftMode(state, now), ARENA: arenaMode(state, now),
});

function rivalsMode(state: UtState, now: number): UtModes['RIVALS'] {
  const ladder = rivalsLadder(state, now), double = ladder.streak.bonusActive;
  const week = ladder.weekly.find((m) => m.status === 'BLOQUEADO');
  // As três metas da semana pagas: o que falta agora é o checkpoint de divisão.
  const step = ladder.steps.find((s) => s.checkpoint?.status === 'BLOQUEADO');
  return {
    game: against(state, rivalsFixture(state, now).rival, now), double,
    win: { coins: RIVALS_HOUSE_COINS, points: RIVALS_HOUSE_POINTS * (double ? RIVALS_STREAK_MULTIPLIER : 1) },
    goal: week ? { at: getRivalsWeek(state, now).wins, target: week.milestone, unit: 'WINS', reward: week.current }
      : step ? { at: ladder.points, target: step.threshold, unit: 'POINTS', label: step.label, reward: step.checkpoint!.reward } : null,
  };
}

/** O primeiro elenco por jogar, na dificuldade mais alta em que o clube ainda é favorito. */
export function battlesMode(state: UtState, now = Date.now()): UtModes['BATTLES'] {
  const at = enterBattles(state, now);
  const squad = getFeaturedSquads(at, now).find((s) => !s.played)!;
  const levels = FEATURED_DIFFICULTIES.map((difficulty) => ({ difficulty, game: against(at, featuredRival(squad, difficulty.level), now) }));
  const { difficulty, game } = levels.findLast((l) => (l.game.chance ?? 0) >= FAVORITE) ?? levels[0];
  const win = featuredPay(difficulty.multiplier), week = getSquadBattlesWeek(at, now), { points } = week;
  const today = squadBattlesStanding(at, now), after = squadBattlesStanding({ ...at, featuredBattles: { ...week, points: points + win.points } }, now);
  // A faixa que a vitória já alcança; se ela não basta para mudar de faixa, a próxima.
  const [tier, target] = after.tier === today.tier ? [today.next, today.ceiling] : [after.tier, after.floor];
  return {
    state: at, squad, difficulty, points, position: today.position, game, win,
    goal: tier && !today.claimed ? { at: points, target: target!, unit: 'POINTS', label: tier.label, reward: tier.reward } : null,
  };
}

function weekendMode(state: UtState, now: number): UtModes['WEEKEND'] {
  const slot = swissWindow(now), at = slot.open ? enterWeekend(state, now) : state;
  const next = weekendMajorFixture(at, now), run = at.weekendMajor?.week === slot.week ? at.weekendMajor : null, played = run?.results.length ?? 0;
  const open = slot.open && !run?.claimed && played < WEEKEND_MAJOR_MATCHES, wins = (open && run?.wins) || 0;
  // Aberto, a próxima faixa que ainda dá para alcançar; fechado, a mais alta, que é o que espera na sexta.
  const tier = open ? WEEKEND_MAJOR_TIERS.find((t) => t.minWins > wins && t.minWins - wins <= WEEKEND_MAJOR_MATCHES - played) : WEEKEND_MAJOR_TIERS.at(-1);
  return {
    state: at, played, open, game: next && against(at, next.rival, now), win: WEEKEND_MAJOR_WIN,
    turnsAt: open ? slot.closesAt : slot.open ? slot.opensAt + WEEK_MS : slot.opensAt,
    goal: tier ? { at: wins, target: tier.minWins, unit: 'WINS', label: tier.label, reward: tier.reward } : null,
  };
}

function draftMode(state: UtState, now: number): UtModes['DRAFT'] {
  const mine = state.draft && !state.draft.claimed ? state.draft : null;
  // O próximo Draft sai da semente do clube: a inscrição abre exatamente esta chave.
  const at = mine ? state : startUtDraft({ ...state, liveMatch: null, utCoins: DRAFT_ENTRY_COINS }, now).state;
  const open = at.draft!, round = open.results.length, status = mine?.status ?? 'FORA';
  const target = status === 'JOGANDO' ? open.wins + 1 : DRAFT_REWARDS.length - 1;
  return {
    status, round, picks: draftPicksMade(open), win: { coins: 0, points: 0 },
    game: status === 'ENCERRADO' ? null
      : { rival: draftRivals(at)[round], chance: draftForecast(open, draftRivals(at), now).chances[round], ...(open.mapId && { mapId: open.mapId }) },
    goal: status === 'ENCERRADO' ? null : { at: open.wins, target, unit: 'WINS', reward: DRAFT_REWARDS[target] },
  };
}

function arenaMode(state: UtState, now: number): UtModes['ARENA'] {
  const [table] = ARENA_TABLES, { wins } = getArenaTables(state, now);
  const next = ARENA_TABLE_REWARDS.find((r) => r.wins > wins);
  return {
    table, game: against(state, arenaTableRival(state, table.id, now), now), win: { coins: table.payout - table.stake, points: 0 },
    goal: next ? { at: wins, target: next.wins, unit: 'WINS', reward: next.reward } : null,
  };
}

/**
 * O modo da vez, na mesma urgência da Casa: a primeira partida do clube, que é no Rivals; o que tem hora para fechar, a meta
 * da semana a uma vitória, o Draft que já foi pago. Depois, o Rivals enquanto houver meta da semana; sem ela, os elencos do
 * dia, que pagam mais.
 */
export function modeOfNow({ RIVALS, WEEKEND, DRAFT }: UtModes): UtModeId {
  const week = RIVALS.goal?.unit === 'WINS' ? RIVALS.goal.target - RIVALS.goal.at : 0;
  if (!WEEKEND.state.history.length) return 'RIVALS';
  if (WEEKEND.game) return 'WEEKEND';
  if (week === 1) return 'RIVALS';
  if (DRAFT.status === 'MONTANDO' || DRAFT.status === 'JOGANDO') return 'DRAFT';
  return week ? 'RIVALS' : 'BATTLES';
}
