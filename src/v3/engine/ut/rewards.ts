// Prêmio dos modos: um formato só para passe, Rivals, Weekend Major, Draft, DME e Squad Battles.
import { makeRng, pick } from '../../../engine/rng.ts';
import { hashSeed } from '../career.ts';
import { getUtCapsule } from './capsules.ts';
import type { UtCapsuleId } from './capsules.ts';
import { getUtTemplate, UT_ICON_CATALOG, UT_MAJOR_MVP_CATALOG } from './cards.ts';
import { findCoach } from './chemistry.ts';
import { getUtCosmetic, grantCosmetic } from './cosmetics.ts';
import { grantPacks, holdCards } from './pacing.ts';
import { addCards, getUtPack } from './store.ts';
import { teamOfTheWeek, weekOf } from './totw.ts';
import type { UtCard, UtCardTemplate, UtPackId, UtState } from './types.ts';

export type UtRewardDraw = 'ICONE' | 'MAJOR_MVP' | 'TOTW';

export interface UtReward {
  coins?: number;
  packs?: Partial<Record<UtPackId, number>>;
  capsules?: Partial<Record<UtCapsuleId, number>>;
  /** Carta certa. */
  templateId?: string;
  /** Uma carta sorteada desta edição, com chances iguais. */
  draw?: UtRewardDraw;
  cosmeticIds?: string[];
  coachId?: string;
  /** Entradas de trilha EVO. */
  evoTickets?: number;
}

/** As cartas que podem sair em cada sorteio. */
export function rewardPool(draw: UtRewardDraw, now: number): UtCardTemplate[] {
  if (draw === 'ICONE') return UT_ICON_CATALOG;
  if (draw === 'MAJOR_MVP') return UT_MAJOR_MVP_CATALOG;
  return teamOfTheWeek(weekOf(now)).map((p) => getUtTemplate(`totw-${p.playerId}`)!);
}

const addCounts = <K extends string>(owned: Partial<Record<K, number>> = {}, extra: Partial<Record<K, number>>): Partial<Record<K, number>> => {
  const next = { ...owned };
  for (const [id, n] of Object.entries(extra) as [K, number][]) next[id] = (next[id] ?? 0) + n;
  return next;
};

/** Credita tudo. Num clube novo, packs e cartas entram na fila de chegada (pacing.ts). As cartas são intransferíveis. A mesma key no mesmo save sorteia sempre a mesma carta. */
export function grantReward(state: UtState, reward: UtReward, key: string, now: number): { state: UtState; cards: UtCard[] } {
  let next: UtState = { ...state, utCoins: state.utCoins + (reward.coins ?? 0) };
  if (reward.packs) next = grantPacks(next, reward.packs, now);
  if (reward.capsules) next = { ...next, unopenedCapsules: addCounts(next.unopenedCapsules, reward.capsules) };
  if (reward.evoTickets) next = { ...next, evoTickets: (next.evoTickets ?? 0) + reward.evoTickets };
  for (const id of reward.cosmeticIds ?? []) next = grantCosmetic(next, id);
  if (reward.coachId && !next.unlockedCoaches?.includes(reward.coachId)) next = { ...next, unlockedCoaches: [...(next.unlockedCoaches ?? []), reward.coachId] };
  const rng = makeRng(hashSeed(`${state.seed}-premio-${key}`));
  const templates = [reward.templateId ? getUtTemplate(reward.templateId) : undefined, reward.draw ? pick(rng, rewardPool(reward.draw, now)) : undefined]
    .filter((t) => t !== undefined);
  if (!templates.length) return { state: next, cards: [] };
  const held = holdCards(next, templates, now);
  return held.now.length ? addCards(held.state, held.now, rng, true) : { state: held.state, cards: [] };
}

/** Lista curta para a tela: "15.000 moedas, Pack Major Foil". */
export function describeReward(reward: UtReward): string {
  const many = (n: number, name: string) => (n > 1 ? `${n}× ${name}` : name);
  const card = reward.templateId && getUtTemplate(reward.templateId);
  return [
    reward.coins && `${reward.coins.toLocaleString('pt-BR')} moedas`,
    ...Object.entries(reward.packs ?? {}).map(([id, n]) => many(n, getUtPack(id as UtPackId)!.name)),
    ...Object.entries(reward.capsules ?? {}).map(([id, n]) => many(n, getUtCapsule(id as UtCapsuleId)!.name)),
    reward.evoTickets && many(reward.evoTickets, 'Ticket EVO'),
    card && `carta ${card.editionTitle ?? card.nick}`,
    reward.draw && { ICONE: 'um Ícone sorteado', MAJOR_MVP: 'um Major MVP sorteado', TOTW: 'uma carta da Seleção da Semana' }[reward.draw],
    ...(reward.cosmeticIds ?? []).map((id) => getUtCosmetic(id)!.name),
    reward.coachId && `coach ${findCoach(reward.coachId)!.nick}`,
  ].filter(Boolean).join(', ');
}

/** Quanto a loja cobraria pelas moedas, packs e cápsulas do prêmio. Carta, cosmético e ticket não têm preço: ficam de fora. */
export const rewardStoreValue = (reward: UtReward): number => (reward.coins ?? 0)
  + Object.entries(reward.packs ?? {}).reduce((sum, [id, n]) => sum + getUtPack(id as UtPackId)!.price * n, 0)
  + Object.entries(reward.capsules ?? {}).reduce((sum, [id, n]) => sum + (getUtCapsule(id as UtCapsuleId)!.price ?? 0) * n, 0);
