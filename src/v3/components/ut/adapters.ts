import photos from "../../../data/bo3-photos.json";
import liquipediaLocal from "../../data/liquipediaLocal";
import { ACTIVE_DUTY_MAPS } from "../../data/maps";
import { getClubById } from "../../data/realTeams";
import type { MapId, MapMeta } from "../../types";
import type { WeaponSticker } from "../../engine/render3d/stickers";
import * as U from "../../engine/ut/utEngine";
export const cardClubs = new Map(
  U.UT_CARD_CATALOG.map((c) => [c.playerId, c.realClubId]),
);
export type Run = (r: U.UtResult) => void;
export const CAPSULE_TIER: Record<U.CapsuleTier, string> = {
  PAPER: "Papel",
  FOIL: "Foil",
  HOLO: "Holo",
  GOLD: "Ouro",
  ICONE: "Ícone histórico",
};
/** Só o que o treino offline precisa: a cena 3D do mapa fica fora. */
export async function loadMapMeta(mapId: MapId): Promise<MapMeta> {
  const response = await fetch(`/maps3d/${mapId}_meta.json`);
  if (!response.ok) throw new Error(`meta de ${mapId}: ${response.status}`);
  return (await response.json()) as MapMeta;
}
/** O sticker cosmético equipado; sem ele, o adesivo da carta escolhida. */
export function cardSticker(s: U.UtState): WeaponSticker | null {
  const cosmetic = U.cosmeticSticker(s);
  if (cosmetic) return cosmetic;
  const card = s.clubCards.find((c) => c.id === s.stickerCardId);
  if (!card) return null;
  const tier = U.capsuleTierOf(card.rarity);
  return {
    nick: card.nick,
    tier:
      tier === "PAPER"
        ? "PAPER"
        : tier === "GOLD" || tier === "ICONE"
          ? "GOLD"
          : "HOLO",
    clubColor: getClubById(card.realClubId)?.primaryColor ?? "#ff6a1a",
    majorLabel: card.realClubName,
  };
}
/** Campeão do suíço: o troféu vai ao perfil mesmo quando a resposta da última rodada se perdeu na rede. */
export const swissProfileMatch = (
  state: U.UtState,
  run: U.SwissRun,
  trophy: string | null,
) => {
  const last = run.rounds.at(-1);
  if (!last || !trophy) return null;
  return (
    U.toProfileMatch(state, last.matchId, trophy) ?? {
      id: last.matchId,
      mode: "UT_SQUAD_BATTLE" as const,
      won: true,
      trophy,
    }
  );
};

export const num = (n: number) => n.toLocaleString("pt-BR");
export const signed = (n: number) => (n > 0 ? "+" : "") + num(n);
export const pct = (p: number) =>
  (p * 100).toLocaleString("pt-BR", {
    maximumFractionDigits: p < 0.01 ? 2 : 1,
  }) + "%";
export const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
export const ROLES = ["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"] as const;
export const MODE_LABEL: Record<U.UtMatchRecord["mode"], string> = {
  PVP: "Rivals ao vivo",
  RIVALS: "Rivals contra a casa",
  SQUAD_BATTLE: "Squad Battle",
  ARENA: "Arena",
  SUICO: "Suíço",
  WEEKEND_MAJOR: "Weekend Major",
  DRAFT: "Draft",
};
const photographed = new Set(
  [...Object.keys(photos), ...Object.keys(liquipediaLocal)].map((k) =>
    k.trim().toLowerCase(),
  ),
);
/** Nas vitrines, quem tem foto de verdade vem antes de quem só tem silhueta. */
export const photoFirst = <T extends { nick: string }>(list: T[]): T[] => {
  const has = (t: T) => photographed.has(t.nick.trim().toLowerCase());
  return [...list.filter(has), ...list.filter((t) => !has(t))];
};
