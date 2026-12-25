// Stickers autografados da carreira e o que está colado em cada arma. O desenho fica em render3d/stickers.ts.
import type { MajorStage } from '../../data/tournaments.ts';
import type { WeaponId } from '../../types.ts';
import type { StickerTier, WeaponSticker } from '../render3d/stickers.ts';

/** M4 vale para a M4A4 e a M4A1-S. */
export type StickerSlot = 'AK-47' | 'M4' | 'AWP' | 'Desert Eagle';
export const STICKER_SLOTS: StickerSlot[] = ['AK-47', 'M4', 'AWP', 'Desert Eagle'];

/** O que a arma 3D lê, mais a origem. */
export interface OwnedSticker extends WeaponSticker {
  id: string;
  season: number;
  /** Pronto para exibir. */
  source: string;
}

export interface StickerInventory {
  /** Mais recente primeiro. */
  owned: OwnedSticker[];
  equipped: Partial<Record<StickerSlot, string>>;
}

const OWNED_LIMIT = 90;

export interface StickerDrop {
  season: number;
  majorLabel: string;
  clubColor: string;
  source: string;
}

function grant(inventory: StickerInventory, drop: StickerDrop, items: [nick: string, tier: StickerTier][]): StickerInventory {
  const known = new Set(inventory.owned.map((s) => s.id));
  const fresh = items.map(([nick, tier]): OwnedSticker => ({
    id: `stk-${drop.season}-${drop.majorLabel}-${tier}-${nick}`, nick, tier, clubColor: drop.clubColor, majorLabel: drop.majorLabel,
    season: drop.season, source: drop.source,
  })).filter((s, i, all) => !known.has(s.id) && all.findIndex((o) => o.id === s.id) === i);
  if (!fresh.length) return inventory;
  const equippedIds = new Set(Object.values(inventory.equipped));
  const all = [...fresh, ...inventory.owned];
  // No limite, sai o mais antigo que não está colado em nada.
  return { ...inventory, owned: all.filter((s, i) => i < OWNED_LIMIT || equippedIds.has(s.id)) };
}

/** Um autógrafo de treino, já colado na AK: dá para ver o sticker na arma desde a primeira partida. */
export function createStickerInventory(nick: string, clubColor: string): StickerInventory {
  const start = grant({ owned: [], equipped: {} }, { season: 1, majorLabel: 'Bootcamp', clubColor, source: 'Presente de boas-vindas' }, [[nick, 'PAPER']]);
  return equipSticker(start, 'AK-47', start.owned[0].id);
}

/**
 * Classificar já libera as três versões: papel do time inteiro, holo e ouro da estrela. Chegar aos playoffs traz o holo de
 * todos, e o título traz o ouro de todos. Chamar de novo com a mesma fase não muda nada.
 * nicks[0] é a estrela.
 */
export function unlockMajorStickers(inventory: StickerInventory, drop: Omit<StickerDrop, 'source'>, nicks: string[], stage: MajorStage): StickerInventory {
  const [star] = nicks;
  if (!star) return inventory;
  const all = (tier: StickerTier) => nicks.map((n): [string, StickerTier] => [n, tier]);
  let next = grant(inventory, { ...drop, source: `Vaga no ${drop.majorLabel}` }, [[star, 'GOLD'], [star, 'HOLO'], ...all('PAPER')]);
  if (stage !== 'CHALLENGERS') next = grant(next, { ...drop, source: `Playoffs no ${drop.majorLabel}` }, all('HOLO'));
  if (stage === 'CHAMPIONS') next = grant(next, { ...drop, source: `Campeão do ${drop.majorLabel}` }, all('GOLD'));
  return next;
}

/** Cola na arma. null descola. O mesmo sticker pode ir em mais de uma arma. */
export function equipSticker(inventory: StickerInventory, slot: StickerSlot, stickerId: string | null): StickerInventory {
  if (stickerId === null) {
    if (!inventory.equipped[slot]) return inventory;
    const equipped = { ...inventory.equipped };
    delete equipped[slot];
    return { ...inventory, equipped };
  }
  if (inventory.equipped[slot] === stickerId || !inventory.owned.some((s) => s.id === stickerId)) return inventory;
  return { ...inventory, equipped: { ...inventory.equipped, [slot]: stickerId } };
}

export function stickerSlotOf(weapon: WeaponId): StickerSlot | null {
  if (weapon === 'M4A4' || weapon === 'M4A1-S') return 'M4';
  return weapon === 'AK-47' || weapon === 'AWP' || weapon === 'Desert Eagle' ? weapon : null;
}

/** Sticker da arma no formato da cena 3D, ou null. */
export function getEquippedSticker(inventory: StickerInventory, weapon: WeaponId): WeaponSticker | null {
  const slot = stickerSlotOf(weapon);
  const found = slot && inventory.owned.find((s) => s.id === inventory.equipped[slot]);
  return found ? { nick: found.nick, tier: found.tier, clubColor: found.clubColor, majorLabel: found.majorLabel } : null;
}
