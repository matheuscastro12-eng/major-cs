// Cosméticos de status. Nenhum item tem número de jogo: nada aqui entra na força, na química nem no sorteio.
import type { StickerTier, WeaponSticker } from '../render3d/stickers.ts';
import type { ViewmodelCosmetics } from '../render3d/cosmeticSkins.ts';
import type { UtResult, UtState } from './types.ts';

export type UtCosmeticKind = 'STICKER' | 'GLOVE' | 'KNIFE' | 'BANNER';
export type UtCosmeticSource = 'LOJA' | 'PASSE' | 'PASSE_PREMIUM' | 'DME' | 'WEEKEND_MAJOR';

interface CosmeticBase {
  id: string;
  name: string;
  description: string;
  source: UtCosmeticSource;
  /** Só os da loja têm preço. */
  price: number | null;
  /** Coleção cara, para quem já montou o quinteto. Só visual, como todo o resto. */
  prestige?: boolean;
}
export type UtCosmeticItem = CosmeticBase & (
  | { kind: 'STICKER'; sticker: { text: string; label: string; tier: StickerTier; color: string } }
  | { kind: 'GLOVE'; glove: NonNullable<ViewmodelCosmetics['glove']> }
  | { kind: 'KNIFE'; knife: NonNullable<ViewmodelCosmetics['knife']> }
  | { kind: 'BANNER'; banner: { from: string; to: string; accent: string } }
);

export interface UtEquippedCosmetics {
  stickerId: string | null;
  gloveId: string | null;
  knifeId: string | null;
  bannerId: string | null;
}

const SLOT: Record<UtCosmeticKind, keyof UtEquippedCosmetics> = { STICKER: 'stickerId', GLOVE: 'gloveId', KNIFE: 'knifeId', BANNER: 'bannerId' };
export const NO_COSMETICS: UtEquippedCosmetics = { stickerId: null, gloveId: null, knifeId: null, bannerId: null };

export const UT_COSMETICS: UtCosmeticItem[] = [
  { id: 'sticker-clutch-holo', kind: 'STICKER', name: 'Clutch (Holo)', description: 'Para quem pede a bola no 1v3.', source: 'LOJA', price: 18_000, sticker: { text: 'CLUTCH', label: 'Ultimate Team', tier: 'HOLO', color: '#5b2ee6' } },
  { id: 'sticker-rush-holo', kind: 'STICKER', name: 'Rush B (Holo)', description: 'Plano A, B e C.', source: 'PASSE', price: null, sticker: { text: 'RUSH B', label: 'Passe de Temporada', tier: 'HOLO', color: '#e2483d' } },
  { id: 'sticker-professor-holo', kind: 'STICKER', name: 'O Professor (Holo)', description: 'Aula dada em DME.', source: 'DME', price: null, sticker: { text: 'Professor', label: 'DME Lendário', tier: 'HOLO', color: '#1d9e63' } },
  { id: 'sticker-champions-ouro', kind: 'STICKER', name: 'Champions (Ouro)', description: 'Só para o topo do Weekend Major.', source: 'WEEKEND_MAJOR', price: null, sticker: { text: 'Champion', label: 'Weekend Major', tier: 'GOLD', color: '#d9a93a' } },
  { id: 'luva-carmesim', kind: 'GLOVE', name: 'Luvas Carmesim', description: 'Malha vermelha com proteção preta.', source: 'LOJA', price: 30_000, glove: { main: '#8f1d24', pad: '#141416', trim: '#e8e4da' } },
  { id: 'luva-lagoa', kind: 'GLOVE', name: 'Luvas Lagoa', description: 'Azul fundo com vivo turquesa.', source: 'PASSE', price: null, glove: { main: '#12506b', pad: '#0d2430', trim: '#4fd6c5' } },
  { id: 'luva-legends', kind: 'GLOVE', name: 'Luvas Legends', description: 'Brancas com vivo dourado, para quem fecha 10 vitórias.', source: 'WEEKEND_MAJOR', price: null, glove: { main: '#d9d6cc', pad: '#2a2722', trim: '#d9a93a' } },
  { id: 'faca-noturna', kind: 'KNIFE', name: 'Karambit Noturna', description: 'Lâmina azul-aço, cabo preto.', source: 'LOJA', price: 60_000, knife: { blade: '#26386b', handle: '#141518', metalness: 0.95, roughness: 0.22 } },
  { id: 'faca-rubi', kind: 'KNIFE', name: 'Karambit Rubi', description: 'Vermelho translúcido no nível 15 do passe.', source: 'PASSE', price: null, knife: { blade: '#a3102a', handle: '#1b1416', metalness: 0.9, roughness: 0.12 } },
  { id: 'faca-ouro', kind: 'KNIFE', name: 'Karambit Campeã', description: 'Dourada. Só Champions tem.', source: 'WEEKEND_MAJOR', price: null, knife: { blade: '#d9a93a', handle: '#2b2210', metalness: 1, roughness: 0.18 } },
  { id: 'banner-mirage', kind: 'BANNER', name: 'Pôr do sol na Mirage', description: 'Areia e céu laranja.', source: 'LOJA', price: 8_000, banner: { from: '#b4612a', to: '#2a1a24', accent: '#ffd08a' } },
  { id: 'banner-arena', kind: 'BANNER', name: 'Noite de Arena', description: 'O palco apagado antes da final.', source: 'PASSE', price: null, banner: { from: '#14213d', to: '#0a0d14', accent: '#4c8dff' } },
  { id: 'banner-veterano', kind: 'BANNER', name: 'Veterano de Major', description: 'Prêmio do DME dos veteranos.', source: 'DME', price: null, banner: { from: '#31453a', to: '#10170f', accent: '#e3b23c' } },
  { id: 'sticker-dinastia-ouro', kind: 'STICKER', name: 'Dinastia (Ouro)', description: 'Para quem ficou no topo a temporada inteira.', source: 'LOJA', price: 80_000, prestige: true, sticker: { text: 'DINASTIA', label: 'Coleção Prestígio', tier: 'GOLD', color: '#c9952e' } },
  { id: 'banner-camarote', kind: 'BANNER', name: 'Camarote', description: 'Vinho, veludo e vista para o palco.', source: 'LOJA', price: 80_000, prestige: true, banner: { from: '#5a1530', to: '#12070c', accent: '#e8c27a' } },
  { id: 'luva-obsidiana', kind: 'GLOVE', name: 'Luvas Obsidiana', description: 'Couro negro com costura prateada.', source: 'LOJA', price: 85_000, prestige: true, glove: { main: '#1b1c21', pad: '#0b0b0e', trim: '#c4c9d4' } },
  { id: 'banner-aurora-boreal', kind: 'BANNER', name: 'Aurora Boreal', description: 'Verde e violeta sobre a noite do norte.', source: 'LOJA', price: 90_000, prestige: true, banner: { from: '#145c52', to: '#1a1236', accent: '#8ff0c8' } },
  { id: 'sticker-intocavel-ouro', kind: 'STICKER', name: 'Intocável (Ouro)', description: 'Ninguém passou pelo bomb.', source: 'LOJA', price: 95_000, prestige: true, sticker: { text: 'INTOCÁVEL', label: 'Coleção Prestígio', tier: 'GOLD', color: '#b8892b' } },
  { id: 'luva-imperial', kind: 'GLOVE', name: 'Luvas Imperiais', description: 'Roxo profundo com vivo dourado.', source: 'LOJA', price: 100_000, prestige: true, glove: { main: '#3d1f5c', pad: '#17101f', trim: '#d9a93a' } },
  { id: 'faca-safira', kind: 'KNIFE', name: 'Karambit Safira', description: 'Azul translúcido, polida à mão.', source: 'LOJA', price: 105_000, prestige: true, knife: { blade: '#1747c4', handle: '#11141c', metalness: 0.95, roughness: 0.1 } },
  { id: 'banner-hall-da-fama', kind: 'BANNER', name: 'Hall da Fama', description: 'Mármore escuro e letras de ouro.', source: 'LOJA', price: 110_000, prestige: true, banner: { from: '#3a3a40', to: '#0e0e11', accent: '#f0c75e' } },
  { id: 'luva-marfim', kind: 'GLOVE', name: 'Luvas Marfim', description: 'Claras, com vivo de cobre.', source: 'LOJA', price: 120_000, prestige: true, glove: { main: '#e6dfcf', pad: '#3a332a', trim: '#b86b3a' } },
  { id: 'faca-esmeralda', kind: 'KNIFE', name: 'Karambit Esmeralda', description: 'Verde de joia, cabo de carbono.', source: 'LOJA', price: 130_000, prestige: true, knife: { blade: '#0f8a4d', handle: '#141815', metalness: 0.95, roughness: 0.1 } },
  { id: 'faca-eclipse', kind: 'KNIFE', name: 'Karambit Eclipse', description: 'Lâmina negra com brilho de brasa.', source: 'LOJA', price: 140_000, prestige: true, knife: { blade: '#1a0f12', handle: '#6b1f16', metalness: 1, roughness: 0.16 } },
  { id: 'sticker-imortal-ouro', kind: 'STICKER', name: 'Imortal (Ouro)', description: 'O último item da coleção.', source: 'LOJA', price: 150_000, prestige: true, sticker: { text: 'IMORTAL', label: 'Coleção Prestígio', tier: 'GOLD', color: '#e0b04a' } },
];

/** Exclusivos da trilha Premium do passe. Ficam fora de UT_COSMETICS, que só tem o que se compra ou se ganha jogando. */
export const UT_PREMIUM_COSMETICS: UtCosmeticItem[] = [
  { id: 'banner-ouro-negro', kind: 'BANNER', name: 'Ouro Negro', description: 'Preto fosco com filete dourado.', source: 'PASSE_PREMIUM', price: null, banner: { from: '#2a2418', to: '#07080a', accent: '#e0b04a' } },
  { id: 'sticker-gg-ouro', kind: 'STICKER', name: 'GG WP (Ouro)', description: 'Para fechar a partida com educação.', source: 'PASSE_PREMIUM', price: null, sticker: { text: 'GG WP', label: 'Passe Premium', tier: 'GOLD', color: '#d9a93a' } },
  { id: 'luva-aurora', kind: 'GLOVE', name: 'Luvas Aurora', description: 'Verde-boreal sobre grafite.', source: 'PASSE_PREMIUM', price: null, glove: { main: '#1f7a63', pad: '#15191d', trim: '#a8f0d0' } },
  { id: 'faca-aurora', kind: 'KNIFE', name: 'Karambit Aurora', description: 'Lâmina verde-água do nível 15 Premium.', source: 'PASSE_PREMIUM', price: null, knife: { blade: '#2fb89a', handle: '#15191d', metalness: 1, roughness: 0.14 } },
];

export const getUtCosmetic = (id: string | null | undefined) => UT_COSMETICS.find((c) => c.id === id) ?? UT_PREMIUM_COSMETICS.find((c) => c.id === id);
export const ownsCosmetic = (state: UtState, id: string): boolean => !!state.unlockedCosmetics?.includes(id);
export const getEquippedCosmetics = (state: UtState): UtEquippedCosmetics => ({ ...NO_COSMETICS, ...state.equippedCosmetics });

/** Entrega sem cobrar. É o caminho dos prêmios; repetido não muda nada. */
export const grantCosmetic = (state: UtState, id: string): UtState =>
  (!getUtCosmetic(id) || ownsCosmetic(state, id) ? state : { ...state, unlockedCosmetics: [...(state.unlockedCosmetics ?? []), id] });

/** Compra na loja, com moedas ganhas jogando. Item de passe, DME ou Weekend Major só sai no próprio desafio. */
export function unlockUtCosmetic(state: UtState, id: string): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  const item = getUtCosmetic(id);
  if (!item) return refuse('Cosmético desconhecido.');
  if (ownsCosmetic(state, id)) return refuse(`Item já desbloqueado: ${item.name}.`);
  if (item.price === null) {
    return refuse(`${item.name} não está à venda: ${{ LOJA: '', PASSE: 'suba no Passe de Temporada', PASSE_PREMIUM: 'exclusivo da trilha Premium do passe', DME: 'complete o DME', WEEKEND_MAJOR: 'conquiste no Weekend Major' }[item.source]}.`);
  }
  if (state.utCoins < item.price) return refuse(`Faltam ${(item.price - state.utCoins).toLocaleString('pt-BR')} moedas.`);
  return { state: grantCosmetic({ ...state, utCoins: state.utCoins - item.price }, id), ok: true, message: `Item desbloqueado: ${item.name}.` };
}

/** Equipa no espaço do próprio tipo. Com null, kind diz qual espaço esvaziar. */
export function equipUtCosmetic(state: UtState, id: string | null, kind?: UtCosmeticKind): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  const equip = (slot: keyof UtEquippedCosmetics, value: string | null, message: string): UtResult =>
    ({ state: { ...state, equippedCosmetics: { ...getEquippedCosmetics(state), [slot]: value } }, ok: true, message });
  if (id === null) return kind ? equip(SLOT[kind], null, 'Item guardado.') : refuse('Diga qual item guardar.');
  const item = getUtCosmetic(id);
  if (!item || !ownsCosmetic(state, id)) return refuse('Você ainda não tem este item.');
  return equip(SLOT[item.kind], id, `Item equipado: ${item.name}.`);
}

const equippedOf = <K extends UtCosmeticKind>(state: UtState, kind: K): Extract<UtCosmeticItem, { kind: K }> | null => {
  const id = getEquippedCosmetics(state)[SLOT[kind]];
  const item = id && ownsCosmetic(state, id) ? getUtCosmetic(id) : undefined;
  return item?.kind === kind ? (item as Extract<UtCosmeticItem, { kind: K }>) : null;
};

export const getProfileBanner = (state: UtState) => equippedOf(state, 'BANNER');

/** Sticker equipado, no formato da arma 3D. */
export function cosmeticSticker(state: UtState): WeaponSticker | null {
  const sticker = equippedOf(state, 'STICKER')?.sticker;
  return sticker ? { nick: sticker.text, tier: sticker.tier, clubColor: sticker.color, majorLabel: sticker.label } : null;
}

/** Luvas e faca para MatchViewport3D. null quando não há nada equipado. */
export function viewmodelCosmetics(state: UtState): ViewmodelCosmetics | null {
  const glove = equippedOf(state, 'GLOVE')?.glove;
  const knife = equippedOf(state, 'KNIFE')?.knife;
  return glove || knife ? { ...(glove ? { glove } : {}), ...(knife ? { knife } : {}) } : null;
}
