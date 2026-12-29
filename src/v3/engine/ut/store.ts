// Loja de packs e DMEs.
import { makeRng, weightedIndex } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { hashSeed } from '../career.ts';
import {
  averageOverall, computeUtChemistry, createUtCard, drawWeights, getUtTemplate, parseEvolved, PRINT_RUN, pullWeight, rarityRank, squadProblem, UT_CARD_CATALOG, UT_RARITIES,
} from './cards.ts';
import { grantPacks, holdCards } from './pacing.ts';
import type { UtCard, UtCardTemplate, UtPack, UtPackId, UtRarity, UtResult, UtSbc, UtSbcEvaluation, UtState } from './types.ts';

// ─── Packs ───────────────────────────────────────────────────────────────────

const odds = (base: number, destaque: number, mvp: number, foil: number, lenda: number): Record<UtRarity, number> =>
  ({ BASE: base, DESTAQUE: destaque, 'MVP EVENTO': mvp, 'MAJOR FOIL': foil, LENDA: lenda });

/** As chances são por carta e são exatamente as do sorteio: não há garantia escondida nem ajuste por sorte. Só o pack de boas-vindas traz garantia, escrita nele (packs.ts). */
export const UT_PACK_CATALOG: UtPack[] = [
  { id: 'BRONZE', name: 'Pack Bronze', description: 'Três cartas para começar o clube.', price: 9_400, cards: 3, odds: odds(0.87, 0.115, 0.0125, 0.0022, 0.0003) },
  { id: 'OURO_RMR', name: 'Pack Ouro RMR', description: 'Quatro cartas do nível que disputa vaga no Major.', price: 31_250, cards: 4, odds: odds(0.66, 0.275, 0.053, 0.0105, 0.0015) },
  { id: 'MAJOR_FOIL', name: 'Pack Major Foil', description: 'Cinco cartas, com a melhor chance de Foil da loja.', price: 81_250, cards: 5, odds: odds(0.39, 0.415, 0.145, 0.043, 0.007) },
  { id: 'LENDAS_BR', name: 'Pack Lendas BR', description: 'Três cartas, todas brasileiras. A lenda pode ser sua.', price: 118_750, cards: 3, odds: odds(0, 0.5, 0.29, 0.14, 0.07), nationality: 'BR' },
];

export const getUtPack = (id: UtPackId) => UT_PACK_CATALOG.find((p) => p.id === id);

/** Chance de sair ao menos uma carta desta raridade ou melhor no pack inteiro. */
export function packChanceOf(pack: UtPack, rarity: UtRarity): number {
  const perCard = UT_RARITIES.slice(rarityRank(rarity)).reduce((s, r) => s + pack.odds[r], 0);
  return 1 - (1 - perCard) ** pack.cards;
}

export const packPool = (pack: UtPack, rarity: UtRarity) =>
  UT_CARD_CATALOG.filter((t) => t.rarity === rarity && (!pack.nationality || t.nationality === pack.nationality));

/** O peso de cada carta de uma raridade neste pack. O sorteio e a chance mostrada usam esta conta. */
export const packWeights = (pack: UtPack, pool: UtCardTemplate[]): number[] => drawWeights(pool, pullWeight(pack.pull));

export function rollPack(pack: UtPack, rng: Rng): UtCardTemplate[] {
  const pulled: UtCardTemplate[] = [];
  while (pulled.length < pack.cards) {
    const rarity = UT_RARITIES[weightedIndex(rng, UT_RARITIES.map((r) => pack.odds[r]))];
    // Sem carta repetida no mesmo pack. O sorteio da raridade não muda por isso.
    const pool = packPool(pack, rarity).filter((t) => !pulled.includes(t));
    if (pool.length) pulled.push(pool[weightedIndex(rng, packWeights(pack, pool))]);
  }
  return pulled;
}

/** Numera e guarda cartas novas no clube. */
export function addCards(state: UtState, templates: UtCardTemplate[], rng: Rng, untradeable = false): { state: UtState; cards: UtCard[] } {
  const cards = templates.map((t, i) => createUtCard(t, 1 + Math.floor(rng() * PRINT_RUN[t.rarity]), state.nextSerial + i, untradeable));
  return { cards, state: { ...state, nextSerial: state.nextSerial + cards.length, clubCards: [...state.clubCards, ...cards] } };
}

/** Abre um pack ganho, se houver; senão cobra moedas. A mesma seed no mesmo save sempre revela as mesmas cartas. */
export function openUtPack(state: UtState, packId: UtPackId, seed?: number, roll = rollPack): UtResult<{ cards: UtCard[] }> {
  const pack = getUtPack(packId);
  if (!pack) return { state, ok: false, message: 'Pack desconhecido.', cards: [] };
  const owned = state.unopenedPacks[packId] ?? 0;
  if (!owned && state.utCoins < pack.price) {
    return { state, ok: false, message: `Faltam ${(pack.price - state.utCoins).toLocaleString('pt-BR')} moedas.`, cards: [] };
  }
  const rng = makeRng(seed ?? hashSeed(`${state.seed}-pack-${packId}-${state.nextSerial}`));
  const paid: UtState = owned
    ? { ...state, unopenedPacks: { ...state.unopenedPacks, [packId]: owned - 1 } }
    : { ...state, utCoins: state.utCoins - pack.price };
  const added = addCards(paid, roll(pack, rng), rng);
  const best = [...added.cards].sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || b.overall - a.overall)[0];
  return { ...added, ok: true, message: `${pack.name}: ${best.nick} ${best.rarity} de overall ${best.overall}.` };
}

/** Carta com trilha, da Cria da Base ou EVO: consumi-la apagaria a evolução junto. */
export const isEvolving = (state: UtState, card: Pick<UtCard, 'id' | 'templateId' | 'evo'>): boolean =>
  !!card.evo || !!parseEvolved(card.templateId) || Object.values(state.evolutions?.cardIds ?? {}).includes(card.id);

// ─── DMEs ────────────────────────────────────────────────────────────────────

const EUROPE_TIER_1 = REAL_CLUBS.filter((c) => c.tier === 1 && c.region === 'EU').map((c) => c.id);

export const UT_SBC_CATALOG: UtSbc[] = [
  {
    id: 'base-ao-palco', name: 'Da Base ao Palco', description: 'Cinco cartas bem encaixadas viram um pack de verdade.',
    minOverall: 72, minChemistry: 14, requiredMinPlayers: 0, maxCompletions: 5, reward: { coins: 1_500, packId: 'BRONZE' },
  },
  {
    id: 'brasil-sub23', name: 'Seleção Brasileira Sub-23', description: 'A próxima geração, inteira de verde e amarelo.',
    minOverall: 73, minChemistry: 18, requiredNationality: 'BR', requiredMaxAge: 23, requiredMinPlayers: 4, maxCompletions: 1,
    reward: { coins: 8_000, packId: 'OURO_RMR' },
  },
  {
    id: 'tier1-europa', name: 'Quinteto Tier 1 Europa', description: 'Quatro titulares da elite europeia no mesmo servidor.',
    minOverall: 82, minChemistry: 9, requiredClubIds: EUROPE_TIER_1, requiredMinPlayers: 4, maxCompletions: 2,
    reward: { coins: 15_000, packId: 'MAJOR_FOIL' },
  },
  {
    id: 'lenda-do-major', name: 'Lenda do Major', description: 'Três cartas de evento abrem a porta do Hall da Fama.',
    minOverall: 86, minChemistry: 12, requiredRarity: 'MVP EVENTO', requiredMinPlayers: 3, maxCompletions: 1,
    reward: { coins: 20_000, templateId: 'lenda-coldzera' },
  },
];

/** A carta cumpre, sozinha, todos os filtros do DME clássico? */
export const matchesSbc = (sbc: UtSbc, c: Pick<UtCard, 'nationality' | 'rarity' | 'realClubId' | 'age'>): boolean =>
  (!sbc.requiredNationality || c.nationality === sbc.requiredNationality)
  && (!sbc.requiredRarity || rarityRank(c.rarity) >= rarityRank(sbc.requiredRarity))
  && (!sbc.requiredClubIds || sbc.requiredClubIds.includes(c.realClubId))
  && (!sbc.requiredMaxAge || c.age <= sbc.requiredMaxAge);

export function evaluateSbc(sbc: UtSbc, submittedCards: UtCard[]): UtSbcEvaluation {
  const avgOverall = averageOverall(submittedCards);
  const chemistry = computeUtChemistry(submittedCards).total;
  const reasons: string[] = [];
  const problem = squadProblem(submittedCards);
  if (problem) reasons.push(problem);
  if (avgOverall < sbc.minOverall) reasons.push(`Overall médio ${avgOverall} de ${sbc.minOverall}.`);
  if (chemistry < sbc.minChemistry) reasons.push(`Química ${chemistry} de ${sbc.minChemistry}.`);
  const matching = submittedCards.filter((c) => matchesSbc(sbc, c)).length;
  if (matching < sbc.requiredMinPlayers) {
    const what = [
      sbc.requiredNationality && `nacionalidade ${sbc.requiredNationality}`, sbc.requiredMaxAge && `até ${sbc.requiredMaxAge} anos`,
      sbc.requiredRarity && `raridade ${sbc.requiredRarity} ou melhor`, sbc.requiredClubIds && 'clube Tier 1 da Europa',
    ].filter(Boolean).join(', ');
    reasons.push(`${matching} de ${sbc.requiredMinPlayers} cartas com ${what}.`);
  }
  return { valid: !reasons.length, reasons, avgOverall, chemistry };
}

/** Consome as cartas e entrega o prêmio. Só aceita cartas do clube que não estejam no quinteto titular. */
export function completeSbc(state: UtState, sbcId: string, cardIds: string[], now = Date.now()): UtResult<{ rewardCards: UtCard[]; evaluation: UtSbcEvaluation | null }> {
  const fail = (message: string, evaluation: UtSbcEvaluation | null = null) => ({ state, ok: false, message, rewardCards: [], evaluation });
  const sbc = UT_SBC_CATALOG.find((s) => s.id === sbcId);
  if (!sbc) return fail('DME desconhecido.');
  const done = state.completedSbcs[sbcId] ?? 0;
  if (done >= sbc.maxCompletions) return fail('Você já completou este DME.');
  const ids = new Set(cardIds);
  if (ids.size !== cardIds.length) return fail('A mesma carta foi enviada duas vezes.');
  const cards = state.clubCards.filter((c) => ids.has(c.id));
  if (cards.length !== cardIds.length) return fail('Uma das cartas não é do seu clube.');
  if (Object.values(state.activeSquad).some((id) => id && ids.has(id))) return fail('Tire a carta do quinteto titular antes de enviar.');
  const evolving = cards.find((c) => isEvolving(state, c));
  if (evolving) return fail(`Carta ${evolving.evo ? 'em trilha EVO' : 'da Cria da Base'} não entra em DME.`);
  const evaluation = evaluateSbc(sbc, cards);
  if (!evaluation.valid) return fail(evaluation.reasons.join(' '), evaluation);

  const { coins, packId, templateId } = sbc.reward;
  let next: UtState = {
    ...state, utCoins: state.utCoins + coins, clubCards: state.clubCards.filter((c) => !ids.has(c.id)),
    completedSbcs: { ...state.completedSbcs, [sbcId]: done + 1 },
  };
  if (packId) next = grantPacks(next, { [packId]: 1 }, now);
  let rewardCards: UtCard[] = [];
  const template = templateId && getUtTemplate(templateId);
  const held = template && holdCards(next, [template], now);
  if (held) ({ state: next, cards: rewardCards } = addCards(held.state, held.now, makeRng(hashSeed(`${state.seed}-dme-${sbcId}-${done}`)), true));
  return { state: next, ok: true, message: `${sbc.name} concluído.`, rewardCards, evaluation };
}
