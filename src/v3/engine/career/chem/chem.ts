// A química como conta: o que subiu, o que caiu, por que cada dupla está assim e o que ela muda no jogo.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { clamp } from '../../career.ts';
import { getDepth, hash01, pct, round1, withDepth } from '../depth/state.ts';
import { affinityOf, getLanguageAdaptation, getPairChemistry, nativeLanguageOf, pairKey, pairsOf } from '../depth/lockerRoom.ts';
import type { PairChemistry, TrainingBlockKind } from '../depth/types.ts';
import { getDiary } from '../diary.ts';
import type { OutingId } from '../offgame/types.ts';
import { wereMates } from '../rebuild/will.ts';
import { absWeek, getUserClub, isBuilding, mean, shiftChemistry, staffLevel, startersOf } from '../shared.ts';
import { frictionOf } from '../story/people.ts';
import type { FmCareerState } from '../types.ts';
import type { ChemNote, ChemState } from './types.ts';

export const chemOf = (state: FmCareerState): ChemState => getDepth(state).chem ?? { log: [], plans: [], nights: [], known: {} };
export const withChem = (state: FmCareerState, change: Partial<ChemState>): FmCareerState => withDepth(state, { chem: { ...chemOf(state), ...change } });

/** Dois jeitos que batem de frente a partir daqui; abaixo do outro, se dão sem esforço. */
const CLASH = 0.6, EASY = 0.28;

/** Quem já jogava junto quando o técnico chegou: a casa conta, e o jeito também. */
function settledAffinity(state: FmCareerState, a: RealPlayer, b: RealPlayer): number {
  const { joinedAbsWeek } = getDepth(state);
  const now = absWeek(state);
  const together = now - Math.max(joinedAbsWeek[a.id] ?? now, joinedAbsWeek[b.id] ?? now);
  return Math.round(54 + Math.min(16, together / 6) + (hash01(`${pairKey(a.id, b.id)}-casa`) - 0.5) * 6 - Math.max(0, frictionOf(a, b) - 0.5) * 16);
}
/**
 * Liga o extrato. LINHA: o elenco já jogava junto. NOVOS: ninguém se conhece, e cada dupla começa do que tem em comum.
 * COMO_ESTA: save de antes do extrato, com cada dupla exatamente onde estava.
 */
export function openChem(state: FmCareerState, how: 'LINHA' | 'NOVOS' | 'COMO_ESTA'): FmCareerState {
  if (getDepth(state).chem) return state;
  const now = pairsOf(getUserClub(state).players);
  const { pairAffinity } = getDepth(state);
  const pairs = how === 'NOVOS' ? {} : Object.fromEntries(now.map(([a, b]) => [pairKey(a.id, b.id), how === 'LINHA' ? settledAffinity(state, a, b) : affinityOf(state, a, b)]));
  // Org recém-criada: ninguém tem casa ali, a contagem começa hoje.
  const joinedAbsWeek = how === 'NOVOS' ? Object.fromEntries(getUserClub(state).players.map((p) => [p.id, absWeek(state)])) : getDepth(state).joinedAbsWeek;
  return markChemWeek(withDepth(state, { joinedAbsWeek, pairAffinity: { ...pairAffinity, ...pairs }, chem: { log: [], plans: [], nights: [], known: {} } }));
}

/** Retrato da segunda-feira: é contra ele que a tela mostra o que a semana mudou. */
export function markChemWeek(state: FmCareerState): FmCareerState {
  if (!getDepth(state).chem) return state;
  return withChem(state, { week: { absWeek: absWeek(state), chemistry: state.chemistry, pairs: Object.fromEntries(pairsOf(getUserClub(state).players).map(([a, b]) => [pairKey(a.id, b.id), affinityOf(state, a, b)])) } });
}

// ─── A semana ────────────────────────────────────────────────────────────────

/** Treinar junto leva o grupo ao normal do circuito. Dali em diante é a comissão, a convivência e a vitória. */
export const USUAL_CHEMISTRY = 70, WORKED_CHEMISTRY = 90;
const TOGETHER = new Set<TrainingBlockKind>(['SCRIM', 'UTILITARIO', 'RETAKE', 'BOOTCAMP']);
/** Dias de treino em grupo que a semana pede. */
export const TOGETHER_DAYS = 2;
/** Abaixo disto a dupla mal se fala, e o time sente. */
export const STRANGE = 28;
const LOOSE = 40;
/** O que a semana tira de uma dupla de jeitos opostos que já se dava bem. */
const RUB = 0.5;

/** Dias de treino em grupo já feitos nesta semana. */
export function togetherDays(state: FmCareerState): number {
  const week = getDiary(state).weekTraining;
  return week?.weekAbs === absWeek(state) ? week.applied.filter((b) => TOGETHER.has(b.kind) && !b.playerId).length : 0;
}

/** A dupla titular que menos se dá, se ela já pesa no time. */
function worstPair(state: FmCareerState): [RealPlayer, RealPlayer] | null {
  const [worst] = pairsOf(startersOf(getUserClub(state))).map((pair) => ({ pair, value: affinityOf(state, ...pair) })).sort((x, y) => x.value - y.value);
  return worst && worst.value < STRANGE ? worst.pair : null;
}

/** Fecha a conta do entrosamento da semana. */
export function closeChemWeek(input: FmCareerState): FmCareerState {
  let state = openChem(input, 'COMO_ESTA');
  if (isBuilding(state)) return state;
  const days = togetherDays(state);
  if (days >= TOGETHER_DAYS && state.chemistry < USUAL_CHEMISTRY) state = shiftChemistry(state, 1, 'TREINO');
  else if (!days && state.lastMatchAbsWeek !== absWeek(state) && state.chemistry > LOOSE) state = shiftChemistry(state, -1, 'SEM_TREINO');
  const staff = state.chemistry < WORKED_CHEMISTRY ? Math.ceil(staffLevel(state, 'ASSISTENTE_TATICO') / 2) : 0;
  if (staff) state = shiftChemistry(state, staff, 'COMISSAO');
  const cold = worstPair(state);
  if (cold) state = shiftChemistry(state, -1, 'ESTRANHOS', cold.map((p) => p.nick).join(' × '));
  const { pairAffinity } = getDepth(state);
  const rubbed = pairsOf(getUserClub(state).players).flatMap(([a, b]) => {
    const now = affinityOf(state, a, b);
    return frictionOf(a, b) >= CLASH && now > 45 ? [[pairKey(a.id, b.id), round1(now - RUB)] as const] : [];
  });
  return rubbed.length ? withDepth(state, { pairAffinity: { ...pairAffinity, ...Object.fromEntries(rubbed) } }) : state;
}

// ─── Leitura ─────────────────────────────────────────────────────────────────

/** O extrato de uma semana, do que mais pesou ao que menos pesou. */
export const chemLedger = (state: FmCareerState, week = absWeek(state)): ChemNote[] =>
  chemOf(state).log.filter((n) => n.absWeek === week).sort((a, b) => Math.abs(b.by) - Math.abs(a.by));

export type PairLevel = 'FECHADA' | 'BOA' | 'NORMAL' | 'FRIA' | 'ESTRANHA';
export const pairLevel = (affinity: number): PairLevel => (affinity >= 75 ? 'FECHADA' : affinity >= 58 ? 'BOA' : affinity >= 45 ? 'NORMAL' : affinity >= 32 ? 'FRIA' : 'ESTRANHA');
export type PairWhy = 'COLEGAS' | 'CASA' | 'NOVOS' | 'LINGUA' | 'SEM_LINGUA' | 'IDADE' | 'JEITO_BATE' | 'JEITO_CASA' | 'FUNCAO' | 'POUCO';
export type PairTip = { do: 'IDIOMA' } | { do: 'SAIR'; what: OutingId } | { do: 'SCRIM' } | { do: 'MANTER' };
export interface PairRead extends PairChemistry {
  key: string;
  level: PairLevel;
  /** O que mudou desde segunda. null sem retrato da semana. */
  moved: number | null;
  /** Semanas no mesmo elenco. */
  weeks: number;
  good: PairWhy[];
  bad: PairWhy[];
  tip: PairTip;
  /** Trocas de abate entre os dois no último mapa jogado na tela. */
  trades: number;
}

/** Quem se perde na call não se entende nem saindo junto. */
const HEARS = 45;
export function readPair(state: FmCareerState, a: RealPlayer, b: RealPlayer): PairRead {
  const key = pairKey(a.id, b.id), base = getPairChemistry(state, a, b), chem = chemOf(state), now = absWeek(state), { joinedAbsWeek } = getDepth(state);
  const was = chem.week?.absWeek === now ? chem.week.pairs[key] : undefined;
  const weeks = Math.max(0, now - Math.max(joinedAbsWeek[a.id] ?? now, joinedAbsWeek[b.id] ?? now));
  const friction = frictionOf(a, b), same = nativeLanguageOf(a.nationality) === nativeLanguageOf(b.nationality);
  const lost = Math.min(getLanguageAdaptation(state, a), getLanguageAdaptation(state, b)) < HEARS;
  const good: PairWhy[] = [], bad: PairWhy[] = [];
  if (weeks >= 26) good.push('CASA'); else if (wereMates(a.id, b.id)) good.push('COLEGAS'); else if (weeks < 8) bad.push('NOVOS');
  if (friction >= CLASH) bad.push('JEITO_BATE'); else if (friction < EASY) good.push('JEITO_CASA');
  if (lost) bad.push('SEM_LINGUA'); else if (same) good.push('LINGUA');
  if (base.synergy >= 1.3) good.push('FUNCAO');
  if (Math.abs(a.age - b.age) <= 3) good.push('IDADE');
  if (!bad.length && base.affinity < 50) bad.push('POUCO');
  const tip: PairTip = lost ? { do: 'IDIOMA' } : base.affinity < 45 ? { do: 'SAIR', what: 'karaoke' } : base.affinity < 65 ? { do: 'SCRIM' } : { do: 'MANTER' };
  return {
    ...base, key, level: pairLevel(base.affinity), moved: was === undefined ? null : Math.round(affinityOf(state, a, b) - was), weeks, good, bad, tip, trades: chem.field?.trades[key] ?? 0,
  };
}
/** As dez duplas titulares, da mais para a menos entrosada. */
export const readPairs = (state: FmCareerState): PairRead[] =>
  pairsOf(startersOf(getUserClub(state))).map(([a, b]) => readPair(state, a, b)).sort((x, y) => y.affinity - x.affinity || (x.key < y.key ? -1 : 1));

// ─── Em campo ────────────────────────────────────────────────────────────────

const HEAR_CAP = 6;
/**
 * Quanto a química ajuda este jogador a ouvir a chamada, de -6 a 6, em pontos de clareza (a escala de obeyOdds): metade é o grupo,
 * metade é como ele se dá com quem puxa a call. Quem puxa conta só o grupo.
 */
export function callHearing(state: FmCareerState, playerId: string): number {
  const five = startersOf(getUserClub(state));
  const me = five.find((p) => p.id === playerId), caller = five.find((p) => p.role === 'IGL');
  const group = (state.chemistry - 60) * 0.1;
  const own = me && caller && me !== caller ? (affinityOf(state, me, caller) - 50) * 0.12 : 0;
  return round1(clamp(group + own, -HEAR_CAP, HEAR_CAP));
}
/** O que cada dupla leva para a partida: a troca de cada uma, no lugar da média, e a clareza da chamada para cada um. */
export function matchBonds(state: FmCareerState): { duos: Record<string, number>; hear: Record<string, number> } {
  const five = startersOf(getUserClub(state));
  return {
    duos: Object.fromEntries(pairsOf(five).map(([a, b]) => [pairKey(a.id, b.id), getPairChemistry(state, a, b).tradeKillBonus])),
    hear: Object.fromEntries(five.map((p) => [p.id, callHearing(state, p.id)])),
  };
}
/** Guarda as trocas do mapa que acabou de ser jogado na tela. */
export const fileDuoTrades = (state: FmCareerState, trades: Record<string, number> | undefined): FmCareerState =>
  (trades && getDepth(state).chem ? withChem(state, { field: { absWeek: absWeek(state), trades } }) : state);

/** Média das dez duplas, 0..100. */
export const duoMean = (state: FmCareerState): number => Math.round(pct(mean(readPairs(state).map((p) => p.affinity))));
