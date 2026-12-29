// Division Rivals: metas semanais de vitória, com prêmio maior quanto mais alta a divisão.
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { DIVISION_THRESHOLDS, divisionLabel, UT_DIVISIONS } from './divisions.ts';
import { nextWeekReset, weekOf } from './totw.ts';
import type { UtCard, UtDivision, UtResult, UtState } from './types.ts';

export const RIVALS_WEEKLY_MILESTONES = [3, 7, 12] as const;
export type RivalsMilestone = (typeof RIVALS_WEEKLY_MILESTONES)[number];

export interface RivalsWeek {
  week: string;
  wins: number;
  losses: number;
  /** Metas já resgatadas. */
  claimed: number[];
  /** Divisão mais alta da semana: é ela que define o prêmio. */
  division: UtDivision;
}

/** O mesmo prêmio para todos da divisão. */
export function rivalsWeeklyReward(division: UtDivision, milestone: RivalsMilestone): UtReward {
  const index = UT_DIVISIONS.indexOf(division);
  const coins = { 3: 2_000 + index * 400, 7: 4_000 + index * 800, 12: 7_000 + index * 1_400 }[milestone];
  if (milestone === 3) return { coins, packs: { BRONZE: 1 } };
  if (milestone === 7) return { coins, packs: { OURO_RMR: 1 } };
  return { coins, packs: index >= 5 ? { MAJOR_FOIL: 1 } : { OURO_RMR: 2 }, ...(index >= 8 ? { draw: 'TOTW' as const } : {}) };
}

export function getRivalsWeek(state: UtState, now = Date.now()): RivalsWeek {
  const week = weekOf(now);
  return state.rivalsWeek?.week === week ? state.rivalsWeek : { week, wins: 0, losses: 0, claimed: [], division: state.division };
}

const ready = (w: RivalsWeek) => RIVALS_WEEKLY_MILESTONES.filter((m) => w.wins >= m && !w.claimed.includes(m));

function pay(state: UtState, w: RivalsWeek, now: number): { state: UtState; cards: UtCard[]; messages: string[] } {
  let next = state;
  const cards: UtCard[] = [];
  const messages: string[] = [];
  for (const milestone of ready(w)) {
    const reward = rivalsWeeklyReward(w.division, milestone);
    const granted = grantReward(next, reward, `rivals-${w.week}-${milestone}`, now);
    next = granted.state;
    cards.push(...granted.cards);
    messages.push(`${milestone} vitórias: ${describeReward(reward)}`);
  }
  return { state: next, cards, messages };
}

/** Semana nova: o que a passada deixou por resgatar entra no clube. */
function roll(state: UtState, now: number): UtState {
  const old = state.rivalsWeek;
  const paid = old && old.week !== weekOf(now) ? pay(state, old, now).state : state;
  return { ...paid, rivalsWeek: getRivalsWeek(state, now) };
}

export function recordRivalsResult(state: UtState, won: boolean, now: number): UtState {
  const rolled = roll(state, now);
  const w = rolled.rivalsWeek!;
  const division = UT_DIVISIONS.indexOf(state.division) > UT_DIVISIONS.indexOf(w.division) ? state.division : w.division;
  return { ...rolled, rivalsWeek: { ...w, division, wins: w.wins + Number(won), losses: w.losses + Number(!won) } };
}

/** Resgata de uma vez todas as metas batidas nesta semana. */
export function claimRivalsWeeklyReward(state: UtState, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  const w = getRivalsWeek(state, now);
  const due = ready(w);
  if (!due.length) {
    const next = RIVALS_WEEKLY_MILESTONES.find((m) => w.wins < m);
    return { state, ok: false, cards: [], message: next ? `Faltam ${next - w.wins} vitórias para a meta de ${next}.` : 'As três metas da semana já foram resgatadas.' };
  }
  const paid = pay(roll(state, now), w, now);
  return { state: { ...paid.state, rivalsWeek: { ...w, claimed: [...w.claimed, ...due] } }, cards: paid.cards, ok: true, message: `${paid.messages.join('. ')}.` };
}

// ─── Sequência de vitórias ───────────────────────────────────────────────────

/** Com esta sequência aberta, a próxima vitória contra a casa vale o dobro de pontos. */
export const RIVALS_STREAK_FROM = 2;
export const RIVALS_STREAK_MULTIPLIER = 2;

export interface RivalsStreak {
  current: number;
  /** A maior que ainda está no histórico do clube. */
  best: number;
  bonusActive: boolean;
  /** Vitórias que faltam para ligar o bônus. */
  toBonus: number;
}

/** Só partidas de Rivals contam, ao vivo ou contra a casa. */
export function rivalsStreak(state: Pick<UtState, 'history'>): RivalsStreak {
  const results = state.history.filter((h) => (h.mode === 'PVP' || h.mode === 'RIVALS') && !h.voided).map((h) => h.result);
  const firstLoss = results.indexOf('D');
  const current = firstLoss < 0 ? results.length : firstLoss;
  let [best, run] = [0, 0];
  for (const r of results) {
    run = r === 'V' ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current, best, bonusActive: current >= RIVALS_STREAK_FROM, toBonus: Math.max(0, RIVALS_STREAK_FROM - current) };
}

// ─── Escada ──────────────────────────────────────────────────────────────────

/** Prêmio único por chegar à divisão. */
export const RIVALS_CHECKPOINTS: { division: UtDivision; reward: UtReward }[] = [
  { division: 'DIV_8', reward: { coins: 4_000, packs: { BRONZE: 1 }, evoTickets: 1 } },
  { division: 'DIV_5', reward: { coins: 10_000, packs: { OURO_RMR: 1 }, evoTickets: 1 } },
  { division: 'DIV_3', reward: { coins: 18_000, packs: { MAJOR_FOIL: 1 }, evoTickets: 2 } },
  { division: 'DIV_1', reward: { coins: 30_000, packs: { MAJOR_FOIL: 1 }, draw: 'MAJOR_MVP' } },
];

export interface RivalsStep {
  division: UtDivision;
  label: string;
  /** Pontos de entrada. */
  threshold: number;
  status: 'PASSADA' | 'ATUAL' | 'FUTURA';
  checkpoint: { reward: UtReward; status: 'BLOQUEADO' | 'LIBERADO' | 'RESGATADO' } | null;
}

export interface RivalsLadder {
  steps: RivalsStep[];
  /** 0 na Divisão 10, 10 na Elite. */
  position: number;
  points: number;
  /** Pontos da entrada da divisão atual e da próxima. No topo, ceiling é null. */
  floor: number;
  ceiling: number | null;
  toNext: number;
  /** 0..1 dentro da divisão. */
  progress: number;
  next: UtDivision | null;
  streak: RivalsStreak;
  /** Vira na segunda-feira, 00:00 UTC. */
  resetsAt: number;
  /** A meta semanal nesta divisão e na próxima, lado a lado. */
  weekly: { milestone: RivalsMilestone; current: UtReward; next: UtReward | null; status: 'BLOQUEADO' | 'LIBERADO' | 'RESGATADO' }[];
}

export function rivalsLadder(state: UtState, now = Date.now()): RivalsLadder {
  const position = UT_DIVISIONS.indexOf(state.division);
  const w = getRivalsWeek(state, now);
  const floor = DIVISION_THRESHOLDS[position];
  const ceiling = DIVISION_THRESHOLDS[position + 1] ?? null;
  const next = UT_DIVISIONS[position + 1] ?? null;
  const claimed = state.rivalsCheckpoints ?? [];
  // O prêmio da semana segue a divisão mais alta dela.
  const weeklyNext = UT_DIVISIONS[UT_DIVISIONS.indexOf(w.division) + 1];
  return {
    position, points: state.rivalsPoints, floor, ceiling, next,
    toNext: ceiling === null ? 0 : Math.max(0, ceiling - state.rivalsPoints),
    progress: ceiling === null ? 1 : Math.min(1, Math.max(0, (state.rivalsPoints - floor) / (ceiling - floor))),
    streak: rivalsStreak(state), resetsAt: nextWeekReset(now),
    steps: UT_DIVISIONS.map((division, i) => {
      const checkpoint = RIVALS_CHECKPOINTS.find((c) => c.division === division);
      return {
        division, label: divisionLabel(division), threshold: DIVISION_THRESHOLDS[i], status: i < position ? 'PASSADA' : i === position ? 'ATUAL' : 'FUTURA',
        checkpoint: checkpoint ? { reward: checkpoint.reward, status: claimed.includes(division) ? 'RESGATADO' : i <= position ? 'LIBERADO' : 'BLOQUEADO' } : null,
      };
    }),
    weekly: RIVALS_WEEKLY_MILESTONES.map((milestone) => ({
      milestone, current: rivalsWeeklyReward(w.division, milestone), next: weeklyNext ? rivalsWeeklyReward(weeklyNext, milestone) : null,
      status: w.claimed.includes(milestone) ? 'RESGATADO' : w.wins >= milestone ? 'LIBERADO' : 'BLOQUEADO',
    })),
  };
}

/** Resgata um checkpoint alcançado, uma vez por clube. Quem já passou por ele também recebe. */
export function claimRivalsCheckpoint(state: UtState, division: UtDivision, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  const refuse = (message: string) => ({ state, ok: false, message, cards: [] });
  const checkpoint = RIVALS_CHECKPOINTS.find((c) => c.division === division);
  if (!checkpoint) return refuse('Esta divisão não tem checkpoint.');
  if (state.rivalsCheckpoints?.includes(division)) return refuse('Checkpoint já resgatado.');
  if (UT_DIVISIONS.indexOf(state.division) < UT_DIVISIONS.indexOf(division)) return refuse(`Chegue à ${divisionLabel(division)} para resgatar.`);
  const granted = grantReward({ ...state, rivalsCheckpoints: [...(state.rivalsCheckpoints ?? []), division] }, checkpoint.reward, `checkpoint-${division}`, now);
  return { ...granted, ok: true, message: `Checkpoint ${divisionLabel(division)}: ${describeReward(checkpoint.reward)}.` };
}
