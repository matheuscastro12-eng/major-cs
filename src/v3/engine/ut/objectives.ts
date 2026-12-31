// Trilha de Estreia do Clube (primeiros 30 minutos) e Central Unificada de Objetivos (Diários, Semanais e Marcos).
import { computeCsChemistry } from './chemistry.ts';
import { chemistryContext, getActiveSquad } from './club.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { addSeasonPassXp } from './seasonPass.ts';
import { weekOf } from './totw.ts';
import type { UtCard, UtMatchRecord, UtResult, UtState } from './types.ts';

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

// ─── Trilha de Estreia do Clube ──────────────────────────────────────────────

export type DebutStepId =
  | 'squad-chem'
  | 'first-battle'
  | 'first-pack'
  | 'first-market-sbc'
  | 'first-rivals';

export interface DebutTrailState {
  claimed: DebutStepId[];
  dismissed?: boolean;
  /** Movimentos no Mercado (compra, lance ou anúncio) registrados desde o início do clube. */
  marketMoves?: number;
  /** Pacotes abertos pelo clube. */
  packsOpened?: number;
}

export interface DebutStepSpec {
  id: DebutStepId;
  order: number;
  href: string;
  altHref?: string;
  reward: UtReward;
  xp: number;
}

export const DEBUT_STEPS: readonly DebutStepSpec[] = [
  { id: 'squad-chem', order: 1, href: '#ut/elenco', reward: { coins: 2_500 }, xp: 100 },
  { id: 'first-battle', order: 2, href: '#ut/battles', reward: { coins: 3_000 }, xp: 150 },
  { id: 'first-pack', order: 3, href: '#ut/packs', reward: { coins: 3_000, packs: { BRONZE: 1 } }, xp: 150 },
  { id: 'first-market-sbc', order: 4, href: '#ut/mercado', altHref: '#ut/dmes', reward: { coins: 4_000 }, xp: 200 },
  { id: 'first-rivals', order: 5, href: '#ut/online', reward: { coins: 6_000, packs: { OURO_RMR: 1 } }, xp: 300 },
];

export interface DebutStepView extends DebutStepSpec {
  done: boolean;
  claimed: boolean;
  claimable: boolean;
}

export interface DebutTrailView {
  steps: DebutStepView[];
  completedCount: number;
  claimedCount: number;
  total: number;
  dismissed: boolean;
  allClaimed: boolean;
  claimableCount: number;
  /** Primeiro passo ainda não resgatado (priorizando um pronto para resgate, ou o próximo pendente). */
  nextStep: DebutStepView | null;
}

function isDebutStepDone(state: UtState, id: DebutStepId): boolean {
  if (id === 'squad-chem') {
    const five = getActiveSquad(state);
    if (five.length < 5) return false;
    const chem = computeCsChemistry(five, chemistryContext(state));
    return chem.total >= 12 || chem.boost >= 1;
  }
  if (id === 'first-battle') {
    return state.history.some((m) => m.mode === 'SQUAD_BATTLE')
      || Object.keys(state.featuredBattles?.played ?? {}).length > 0;
  }
  if (id === 'first-pack') {
    const opened = state.debutTrail?.packsOpened ?? 0;
    const milestonePacks = state.seasonPass?.milestones?.['t-packs'] ?? 0;
    return opened >= 1 || milestonePacks >= 1 || state.firstPack === undefined && state.nextSerial > 12;
  }
  if (id === 'first-market-sbc') {
    const moves = state.debutTrail?.marketMoves ?? 0;
    const activeMarket = state.market.listings.some((l) => l.isUserListing || l.userIsHighBidder);
    return moves >= 1 || activeMarket || Object.values(state.completedSbcs).reduce((sum, n) => sum + n, 0) >= 1;
  }
  // Sair no meio não é jogar Rivals.
  return state.history.some((m) => (m.mode === 'RIVALS' || m.mode === 'PVP') && !m.voided && !(m.forfeit && m.result === 'D'));
}

export function getDebutTrail(state: UtState): DebutTrailView {
  const claimedSet = new Set(state.debutTrail?.claimed ?? []);
  const steps: DebutStepView[] = DEBUT_STEPS.map((spec) => {
    const claimed = claimedSet.has(spec.id);
    const done = claimed || isDebutStepDone(state, spec.id);
    return { ...spec, done, claimed, claimable: done && !claimed };
  });
  const completedCount = steps.filter((s) => s.done).length;
  const claimedCount = steps.filter((s) => s.claimed).length;
  const claimableCount = steps.filter((s) => s.claimable).length;
  const nextStep = steps.find((s) => s.claimable) ?? steps.find((s) => !s.claimed) ?? null;
  return {
    steps,
    completedCount,
    claimedCount,
    total: steps.length,
    dismissed: !!state.debutTrail?.dismissed,
    allClaimed: claimedCount >= steps.length,
    claimableCount,
    nextStep,
  };
}

export function setDebutTrailDismissed(state: UtState, dismissed: boolean): UtResult {
  const prev = state.debutTrail ?? { claimed: [] };
  return {
    state: { ...state, debutTrail: { ...prev, dismissed } },
    ok: true,
    message: '',
  };
}

export function claimDebutStep(
  state: UtState,
  stepId: DebutStepId,
  now = Date.now(),
): UtResult<{ rewardCards?: UtCard[] }> {
  const trail = getDebutTrail(state);
  const step = trail.steps.find((s) => s.id === stepId);
  if (!step) return { state, ok: false, message: 'Passo da trilha não encontrado.' };
  if (step.claimed) return { state, ok: false, message: 'Recompensa já resgatada.' };
  if (!step.done) return { state, ok: false, message: 'Conclua este marco antes de resgatar.' };

  const prev = state.debutTrail ?? { claimed: [] };
  const marked: UtState = {
    ...state,
    debutTrail: { ...prev, claimed: [...prev.claimed, stepId] },
  };
  const granted = grantReward(marked, step.reward, `estreia-${stepId}`, now);
  const withXp = addSeasonPassXp(granted.state, step.xp, now);
  return {
    state: withXp,
    ok: true,
    rewardCards: granted.cards,
    message: `Trilha de Estreia: ${describeReward(step.reward)} + ${step.xp} XP.`,
  };
}

// ─── Central Unificada de Objetivos ──────────────────────────────────────────

export type ObjectivePeriod = 'DIARIA' | 'SEMANAL' | 'MARCO';

export interface UtObjectivesState {
  day: string;
  week: string;
  dailyClaimed: string[];
  weeklyClaimed: string[];
  milestoneClaimed: string[];
  dailyProgress: Record<string, number>;
  weeklyProgress: Record<string, number>;
}

export type ObjectiveMetric =
  | 'dailyMatches'
  | 'dailyWins'
  | 'dailyClubAction'
  | 'weeklyBattles'
  | 'weeklyRivalsWins'
  | 'weeklySbcs'
  | 'weeklyMarket'
  | 'totalWins'
  | 'squadChem'
  | 'completedEvos'
  | 'totalSbcs';

export interface UtObjectiveSpec {
  id: string;
  period: ObjectivePeriod;
  metric: ObjectiveMetric;
  target: number;
  coins: number;
  xp: number;
  href: string;
}

export const UT_OBJECTIVES: readonly UtObjectiveSpec[] = [
  // Diários
  { id: 'obj-d-play', period: 'DIARIA', metric: 'dailyMatches', target: 1, coins: 1_000, xp: 100, href: '#ut/jogar' },
  { id: 'obj-d-win', period: 'DIARIA', metric: 'dailyWins', target: 1, coins: 1_500, xp: 120, href: '#ut/jogar' },
  { id: 'obj-d-club', period: 'DIARIA', metric: 'dailyClubAction', target: 1, coins: 1_000, xp: 100, href: '#ut/elenco' },
  // Semanais
  { id: 'obj-w-battles', period: 'SEMANAL', metric: 'weeklyBattles', target: 3, coins: 4_000, xp: 250, href: '#ut/battles' },
  { id: 'obj-w-rivals', period: 'SEMANAL', metric: 'weeklyRivalsWins', target: 3, coins: 5_000, xp: 300, href: '#ut/online' },
  { id: 'obj-w-sbc', period: 'SEMANAL', metric: 'weeklySbcs', target: 1, coins: 3_500, xp: 250, href: '#ut/dmes' },
  { id: 'obj-w-market', period: 'SEMANAL', metric: 'weeklyMarket', target: 2, coins: 3_000, xp: 200, href: '#ut/mercado' },
  // Marcos do Clube
  { id: 'obj-m-wins-10', period: 'MARCO', metric: 'totalWins', target: 10, coins: 6_000, xp: 350, href: '#ut/jogar' },
  { id: 'obj-m-wins-30', period: 'MARCO', metric: 'totalWins', target: 30, coins: 12_000, xp: 500, href: '#ut/jogar' },
  { id: 'obj-m-chem-24', period: 'MARCO', metric: 'squadChem', target: 24, coins: 4_000, xp: 250, href: '#ut/elenco' },
  { id: 'obj-m-evo-1', period: 'MARCO', metric: 'completedEvos', target: 1, coins: 5_000, xp: 300, href: '#ut/evolucoes' },
  { id: 'obj-m-sbc-3', period: 'MARCO', metric: 'totalSbcs', target: 3, coins: 6_000, xp: 350, href: '#ut/dmes' },
];

export interface UtObjectiveView extends UtObjectiveSpec {
  current: number;
  done: boolean;
  claimed: boolean;
  claimable: boolean;
}

export function getObjectivesState(state: UtState, now = Date.now()): UtObjectivesState {
  const day = dayOf(now);
  const week = weekOf(now);
  const old = state.objectives;
  if (!old) {
    return {
      day,
      week,
      dailyClaimed: [],
      weeklyClaimed: [],
      milestoneClaimed: [],
      dailyProgress: {},
      weeklyProgress: {},
    };
  }
  const sameDay = old.day === day;
  const sameWeek = old.week === week;
  return {
    day,
    week,
    dailyClaimed: sameDay ? old.dailyClaimed : [],
    weeklyClaimed: sameWeek ? old.weeklyClaimed : [],
    milestoneClaimed: old.milestoneClaimed,
    dailyProgress: sameDay ? old.dailyProgress : {},
    weeklyProgress: sameWeek ? old.weeklyProgress : {},
  };
}

function metricValue(state: UtState, obj: UtObjectivesState, metric: ObjectiveMetric): number {
  switch (metric) {
    case 'dailyMatches':
      return obj.dailyProgress.matches ?? 0;
    case 'dailyWins':
      return obj.dailyProgress.wins ?? 0;
    case 'dailyClubAction':
      return obj.dailyProgress.clubAction ?? 0;
    case 'weeklyBattles':
      return obj.weeklyProgress.battles ?? 0;
    case 'weeklyRivalsWins':
      return obj.weeklyProgress.rivalsWins ?? 0;
    case 'weeklySbcs':
      return obj.weeklyProgress.sbcs ?? 0;
    case 'weeklyMarket':
      return obj.weeklyProgress.market ?? 0;
    case 'totalWins':
      return state.record.wins;
    case 'squadChem': {
      const five = getActiveSquad(state);
      return five.length < 5 ? 0 : computeCsChemistry(five, chemistryContext(state)).total;
    }
    case 'completedEvos':
      return state.clubCards.filter((c) => c.evo?.completed).length;
    case 'totalSbcs':
      return Object.values(state.completedSbcs).reduce((sum, n) => sum + n, 0);
  }
}

export function getObjectives(state: UtState, now = Date.now()): UtObjectiveView[] {
  const obj = getObjectivesState(state, now);
  return UT_OBJECTIVES.map((spec) => {
    const claimedList = spec.period === 'DIARIA'
      ? obj.dailyClaimed
      : spec.period === 'SEMANAL'
        ? obj.weeklyClaimed
        : obj.milestoneClaimed;
    const claimed = claimedList.includes(spec.id);
    const raw = metricValue(state, obj, spec.metric);
    const current = Math.min(spec.target, claimed ? spec.target : raw);
    const done = claimed || raw >= spec.target;
    return { ...spec, current, done, claimed, claimable: done && !claimed };
  });
}

export function claimableObjectivesCount(state: UtState, now = Date.now()): number {
  const objReady = getObjectives(state, now).filter((o) => o.claimable).length;
  const debutReady = getDebutTrail(state).claimableCount;
  return objReady + debutReady;
}

export function claimObjective(state: UtState, objectiveId: string, now = Date.now()): UtResult {
  const list = getObjectives(state, now);
  const item = list.find((o) => o.id === objectiveId);
  if (!item) return { state, ok: false, message: 'Objetivo não encontrado.' };
  if (item.claimed) return { state, ok: false, message: 'Recompensa já resgatada.' };
  if (!item.done) return { state, ok: false, message: 'Objetivo ainda em andamento.' };

  const cur = getObjectivesState(state, now);
  const nextObj: UtObjectivesState = {
    ...cur,
    dailyClaimed: item.period === 'DIARIA' ? [...cur.dailyClaimed, item.id] : cur.dailyClaimed,
    weeklyClaimed: item.period === 'SEMANAL' ? [...cur.weeklyClaimed, item.id] : cur.weeklyClaimed,
    milestoneClaimed: item.period === 'MARCO' ? [...cur.milestoneClaimed, item.id] : cur.milestoneClaimed,
  };
  const paid: UtState = {
    ...state,
    utCoins: state.utCoins + item.coins,
    objectives: nextObj,
  };
  const withXp = addSeasonPassXp(paid, item.xp, now);
  return {
    state: withXp,
    ok: true,
    message: `+${item.coins.toLocaleString('pt-BR')} moedas e +${item.xp} XP resgatados.`,
  };
}

export function claimAllObjectives(state: UtState, now = Date.now()): UtResult {
  const ready = getObjectives(state, now).filter((o) => o.claimable);
  if (!ready.length) return { state, ok: false, message: 'Nenhum objetivo pronto para resgate.' };
  let next = state;
  let totalCoins = 0;
  let totalXp = 0;
  for (const item of ready) {
    const res = claimObjective(next, item.id, now);
    if (res.ok) {
      next = res.state;
      totalCoins += item.coins;
      totalXp += item.xp;
    }
  }
  return {
    state: next,
    ok: true,
    message: `${ready.length} objetivos resgatados: +${totalCoins.toLocaleString('pt-BR')} moedas e +${totalXp} XP.`,
  };
}

// ─── Registro de progresso real ──────────────────────────────────────────────

function bumpObjectives(
  state: UtState,
  now: number,
  daily: Record<string, number>,
  weekly: Record<string, number>,
): UtState {
  const cur = getObjectivesState(state, now);
  const dailyProgress = { ...cur.dailyProgress };
  const weeklyProgress = { ...cur.weeklyProgress };
  for (const [k, v] of Object.entries(daily)) {
    if (v > 0) dailyProgress[k] = (dailyProgress[k] ?? 0) + v;
  }
  for (const [k, v] of Object.entries(weekly)) {
    if (v > 0) weeklyProgress[k] = (weeklyProgress[k] ?? 0) + v;
  }
  return { ...state, objectives: { ...cur, dailyProgress, weeklyProgress } };
}

export function recordObjectiveMatch(
  state: UtState,
  mode: UtMatchRecord['mode'],
  won: boolean,
  now = Date.now(),
): UtState {
  return bumpObjectives(
    state,
    now,
    { matches: 1, wins: won ? 1 : 0 },
    {
      battles: mode === 'SQUAD_BATTLE' ? 1 : 0,
      rivalsWins: (mode === 'RIVALS' || mode === 'PVP') && won ? 1 : 0,
    },
  );
}

export function recordObjectivePack(state: UtState, now = Date.now()): UtState {
  const prev = state.debutTrail ?? { claimed: [] };
  const withDebut: UtState = {
    ...state,
    debutTrail: { ...prev, packsOpened: (prev.packsOpened ?? 0) + 1 },
  };
  return bumpObjectives(withDebut, now, { clubAction: 1 }, {});
}

export function recordObjectiveMarket(state: UtState, now = Date.now()): UtState {
  const prev = state.debutTrail ?? { claimed: [] };
  const withDebut: UtState = {
    ...state,
    debutTrail: { ...prev, marketMoves: (prev.marketMoves ?? 0) + 1 },
  };
  return bumpObjectives(withDebut, now, {}, { market: 1 });
}

export function recordObjectiveSbc(state: UtState, now = Date.now()): UtState {
  return bumpObjectives(state, now, {}, { sbcs: 1 });
}

export function recordObjectiveSquad(state: UtState, now = Date.now()): UtState {
  return bumpObjectives(state, now, { clubAction: 1 }, {});
}
