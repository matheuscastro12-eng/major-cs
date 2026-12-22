// Division Rivals: metas semanais de vitória, com prêmio maior quanto mais alta a divisão.
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { UT_DIVISIONS } from './divisions.ts';
import { weekOf } from './totw.ts';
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
