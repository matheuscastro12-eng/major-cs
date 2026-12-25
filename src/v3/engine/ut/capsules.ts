// Cápsulas de Major com roleta e contrato de troca. Só moeda ganha jogando: não existe compra com dinheiro.
import { makeRng, pick, weightedIndex } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { hashSeed } from '../career.ts';
import { drawWeights, getUtTemplate, rarityRank, UT_CARD_CATALOG, UT_RARITIES } from './cards.ts';
import { auctionNet } from './market.ts';
import { addCards, isEvolving } from './store.ts';
import type { UtCard, UtCardTemplate, UtRarity, UtResult, UtState } from './types.ts';

/** O acabamento do adesivo. Cada um é uma raridade de carta. */
export type CapsuleRarity = 'PAPER' | 'FOIL' | 'HOLO' | 'GOLD';
/** Ícone Histórico é o topo: acabamento GOLD, carta LENDA. */
export type CapsuleTier = CapsuleRarity | 'ICONE';
export type UtCapsuleId = 'MAJOR' | 'AUTOGRAFOS' | 'ICONES' | 'SUICO';

const TIERS: CapsuleTier[] = ['PAPER', 'FOIL', 'HOLO', 'GOLD', 'ICONE'];
/** PAPER = BASE, FOIL = DESTAQUE, HOLO = MVP EVENTO, GOLD = MAJOR FOIL, ICONE = LENDA. */
export const capsuleTierOf = (rarity: UtRarity): CapsuleTier => TIERS[rarityRank(rarity)];
export const cardRarityOf = (tier: CapsuleTier): UtRarity => UT_RARITIES[TIERS.indexOf(tier)];

export interface UtCapsule {
  id: UtCapsuleId;
  name: string;
  description: string;
  /** null: não está à venda, só se ganha. */
  price: number | null;
  /** Somam exatamente 1, e são as do sorteio. */
  odds: Record<CapsuleTier, number>;
}

const odds = (paper: number, foil: number, holo: number, gold: number, icone: number): Record<CapsuleTier, number> =>
  ({ PAPER: paper, FOIL: foil, HOLO: holo, GOLD: gold, ICONE: icone });

export const UT_CAPSULE_CATALOG: UtCapsule[] = [
  { id: 'MAJOR', name: 'Cápsula do Major', description: 'Um adesivo por giro, do papel ao ouro.', price: 6_000, odds: odds(0.65, 0.26, 0.07, 0.017, 0.003) },
  { id: 'AUTOGRAFOS', name: 'Cápsula de Autógrafos', description: 'Assinaturas de quem joga o Major. Nunca sai papel.', price: 14_000, odds: odds(0, 0.72, 0.22, 0.052, 0.008) },
  { id: 'ICONES', name: 'Cápsula Ícones Históricos', description: 'A maior chance de FalleN 2016, coldzera 2016, s1mple 2021 e donk 2024.', price: 45_000, odds: odds(0, 0.45, 0.35, 0.13, 0.07) },
  { id: 'SUICO', name: 'Cápsula do Major de Fim de Semana', description: 'Só para quem fecha 3 vitórias no suíço. No mínimo HOLO.', price: null, odds: odds(0, 0, 0.55, 0.33, 0.12) },
];

/** Estes quatro têm vaga garantida entre os ícones. */
export const HISTORIC_ICONS = ['lenda-fallen', 'lenda-coldzera', 'lenda-s1mple', 'lenda-donk'];

export interface CapsuleDrop {
  templateId: string;
  nick: string;
  /** "FalleN • SK 2016" */
  label: string;
  nationality: string;
  role: UtCardTemplate['role'];
  overall: number;
  /** Acabamento, para a cor da roleta. */
  finish: CapsuleRarity;
  isIcon: boolean;
  rarity: UtRarity;
}

export interface CapsuleSpin {
  /** A tira inteira, da esquerda para a direita. */
  reel: CapsuleDrop[];
  /** Onde a roleta para. */
  winnerIndex: number;
  /** O mesmo item de reel[winnerIndex]. */
  reward: CapsuleDrop;
}

export const REEL_LENGTH = 60;
/** Sobra tira dos dois lados do marcador. */
const WINNER_RANGE = [48, 53] as const;

const byRarity = new Map(UT_RARITIES.map((r) => [r, UT_CARD_CATALOG.filter((t) => t.rarity === r)]));
const iconWeight = (t: UtCardTemplate) => (HISTORIC_ICONS.includes(t.templateId) ? 2 : 1);
const poolWeights = (tier: CapsuleTier) => drawWeights(byRarity.get(cardRarityOf(tier))!, tier === 'ICONE' ? iconWeight : undefined);

function toDrop(t: UtCardTemplate): CapsuleDrop {
  const tier = capsuleTierOf(t.rarity);
  return {
    templateId: t.templateId, nick: t.nick, label: `${t.nick} • ${t.realClubName}`, nationality: t.nationality, role: t.role, overall: t.overall,
    finish: tier === 'ICONE' ? 'GOLD' : tier, isIcon: tier === 'ICONE', rarity: t.rarity,
  };
}

function rollDrop(capsule: UtCapsule, rng: Rng): CapsuleDrop {
  const tier = TIERS[weightedIndex(rng, TIERS.map((t) => capsule.odds[t]))];
  const pool = byRarity.get(cardRarityOf(tier))!;
  return toDrop(pool[weightedIndex(rng, poolWeights(tier))]);
}

export const getUtCapsule = (id: UtCapsuleId) => UT_CAPSULE_CATALOG.find((c) => c.id === id);

/**
 * Gira a roleta. A mesma seed dá sempre a mesma tira. Todos os itens, inclusive os vizinhos do prêmio, saem das
 * chances publicadas: não há "quase" fabricado.
 */
export function spinCapsule(capsuleId: UtCapsuleId, seed: number): CapsuleSpin | null {
  const capsule = getUtCapsule(capsuleId);
  if (!capsule) return null;
  const rng = makeRng(seed);
  const reel = Array.from({ length: REEL_LENGTH }, () => rollDrop(capsule, rng));
  const winnerIndex = WINNER_RANGE[0] + Math.floor(rng() * (WINNER_RANGE[1] - WINNER_RANGE[0] + 1));
  return { reel, winnerIndex, reward: reel[winnerIndex] };
}

/** Os melhores itens que esta cápsula pode dar, com a chance exata de cada um por giro. */
export function capsuleHighlights(capsuleId: UtCapsuleId, count = 6): (CapsuleDrop & { chance: number })[] {
  const capsule = getUtCapsule(capsuleId);
  if (!capsule) return [];
  return TIERS.filter((t) => capsule.odds[t] > 0).flatMap((tier) => {
    const pool = byRarity.get(cardRarityOf(tier))!;
    const weights = poolWeights(tier), total = weights.reduce((sum, w) => sum + w, 0);
    return pool.map((t, i) => ({ ...toDrop(t), chance: (capsule.odds[tier] * weights[i]) / total }));
  }).sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || b.overall - a.overall)
    .filter((d, i, all) => all.findIndex((x) => x.nick === d.nick) === i).slice(0, count);
}

/** Quanto a cápsula deixa em média, aberta e vendida no leilão. A carta da que não está à venda é intransferível. */
export function capsuleResale(capsule: UtCapsule): number {
  if (capsule.price === null) return 0;
  return TIERS.filter((t) => capsule.odds[t] > 0).reduce((all, tier) => {
    const weights = poolWeights(tier), total = weights.reduce((sum, w) => sum + w, 0);
    return all + capsule.odds[tier] * byRarity.get(cardRarityOf(tier))!.reduce((sum, t, i) => sum + (auctionNet(t) * weights[i]) / total, 0);
  }, 0);
}

type SpinResult = UtResult<{ reel: CapsuleDrop[]; winnerIndex: number; reward: CapsuleDrop | null; card: UtCard | null }>;

/** Usa uma cápsula ganha, se houver; senão cobra moedas. */
export function openCapsule(state: UtState, capsuleId: UtCapsuleId, seed?: number): SpinResult {
  const refuse = (message: string): SpinResult => ({ state, ok: false, message, reel: [], winnerIndex: -1, reward: null, card: null });
  const capsule = getUtCapsule(capsuleId);
  if (!capsule) return refuse('Cápsula desconhecida.');
  const owned = state.unopenedCapsules?.[capsuleId] ?? 0;
  if (!owned && capsule.price === null) return refuse('Esta cápsula não está à venda: feche 3 vitórias no Major de Fim de Semana.');
  if (!owned && state.utCoins < capsule.price!) return refuse(`Faltam ${(capsule.price! - state.utCoins).toLocaleString('pt-BR')} moedas.`);
  const finalSeed = seed ?? hashSeed(`${state.seed}-capsula-${capsuleId}-${state.nextSerial}`);
  const spin = spinCapsule(capsuleId, finalSeed)!;
  const paid: UtState = owned
    ? { ...state, unopenedCapsules: { ...state.unopenedCapsules, [capsuleId]: owned - 1 } } : { ...state, utCoins: state.utCoins - capsule.price! };
  const added = addCards(paid, [getUtTemplate(spin.reward.templateId)!], makeRng(finalSeed ^ 0x9e3779b9), capsule.price === null);
  return { ...spin, state: added.state, card: added.cards[0], ok: true, message: `${capsule.name}: ${spin.reward.label}.` };
}

// ─── Contrato de troca ───────────────────────────────────────────────────────

export const TRADE_UP_SIZES = [5, 10];

/** Raridade que o contrato entrega, ou null no topo. */
export const tradeUpTarget = (rarity: UtRarity): UtRarity | null => UT_RARITIES[rarityRank(rarity) + 1] ?? null;

/**
 * Cinco ou dez cartas da mesma raridade viram uma da raridade seguinte, garantida. Com dez, ela sai da metade de cima
 * por overall. O prêmio é intransferível: trocar carta barata para revender não vira máquina de moedas.
 */
export function tradeUp(state: UtState, cardIds: string[], seed?: number): UtResult<{ card: UtCard | null }> {
  const refuse = (message: string) => ({ state, ok: false, message, card: null });
  if (!TRADE_UP_SIZES.includes(cardIds.length)) return refuse('O contrato de troca leva 5 ou 10 cartas.');
  const ids = new Set(cardIds);
  if (ids.size !== cardIds.length) return refuse('A mesma carta foi enviada duas vezes.');
  const cards = state.clubCards.filter((c) => ids.has(c.id));
  if (cards.length !== ids.size) return refuse('Uma das cartas não é do seu clube.');
  if (Object.values(state.activeSquad).some((id) => id && ids.has(id))) return refuse('Tire a carta do quinteto titular antes de trocar.');
  const evolving = cards.find((c) => isEvolving(state, c));
  if (evolving) return refuse(`Carta ${evolving.evo ? 'em trilha EVO' : 'da Cria da Base'} não entra em contrato.`);
  const [{ rarity }] = cards;
  if (cards.some((c) => c.rarity !== rarity)) return refuse('Todas as cartas precisam ser da mesma raridade.');
  const target = tradeUpTarget(rarity);
  if (!target) return refuse('Ícone Histórico já é o topo.');
  const rng = makeRng(seed ?? hashSeed(`${state.seed}-contrato-${state.nextSerial}-${cards.map((c) => c.id).join()}`));
  const pool = [...byRarity.get(target)!].sort((a, b) => b.overall - a.overall);
  const template = cards.length === 10 ? pick(rng, pool.slice(0, Math.ceil(pool.length / 2))) : pool[weightedIndex(rng, drawWeights(pool))];
  const added = addCards({ ...state, clubCards: state.clubCards.filter((c) => !ids.has(c.id)) }, [template], rng, true);
  return { state: added.state, card: added.cards[0], ok: true, message: `Contrato fechado: ${template.nick} ${template.rarity} de overall ${template.overall}.` };
}
