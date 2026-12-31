import { assetUrl } from "../../assets";
import { formatNumber, td, tk } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { playerPhoto } from "../../data/playerPhotos";
import { ACTIVE_DUTY_MAPS } from "../../data/maps";
import { getClubById } from "../../data/realTeams";
import type { MapId, MapMeta, PlayerRole } from "../../types";
import { ROLE } from "../career/roles";
import type { WeaponSticker } from "../../engine/render3d/stickers";
import * as U from "../../engine/ut/utEngine";
import { battleKey } from "../../engine/ut/featuredBattles";
import { painted } from "../motion/painted";
import { utRoute } from "./pages";
export const cardClubs = new Map(
  U.UT_CARD_CATALOG.map((c) => [c.playerId, c.realClubId]),
);
/** Aplica o que a engine devolveu e mostra: cartas novas abrem o palco, partida fechada abre o recibo, o resto é uma frase. */
export type Run = (r: U.UtResult & { cards?: U.UtCard[]; rewardCards?: U.UtCard[] }, title?: string) => void;
export const CAPSULE_TIER: Record<U.CapsuleTier, string> = {
  PAPER: tk("hall.papel"),
  FOIL: "Foil",
  HOLO: tk("hall.holo"),
  GOLD: tk("hall.ouro"),
  ICONE: tk("ut.iconeHistorico"),
};
/** Só o que o treino offline precisa: a cena 3D do mapa fica fora. A simulação vem logo atrás e segura a tela: o botão já mudou. */
export async function loadMapMeta(mapId: MapId): Promise<MapMeta> {
  const [response] = await Promise.all([fetch(assetUrl(`maps3d/${mapId}_meta.json`)), painted()]);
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

export const num = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });
export const signed = (n: number) => (n > 0 ? "+" : "") + num(n);
/** Quase certo não é certo: 100% só quando é. */
export const pct = (p: number) =>
  formatNumber((p < 1 ? Math.min(p, 0.999) : p) * 100, { maximumFractionDigits: p < 0.01 ? 2 : 1 }) + "%";
export const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
export const ROLES = ["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"] as const;
/** O nome da função na tela, igual ao resto do jogo: ANCHOR é o código do motor, e quem joga lê Support. */
export const roleName = (role: PlayerRole): string => td(ROLE[role]);
export const MODE_LABEL: Record<U.UtMatchRecord["mode"], string> = {
  PVP: "Rivals ao vivo",
  RIVALS: "Rivals contra a casa",
  SQUAD_BATTLE: "Squad Battle",
  ARENA: "Arena",
  SUICO: "Suíço",
  WEEKEND_MAJOR: "Weekend Major",
  DRAFT: "Draft",
};
export const SEAL_NAME: Record<U.UtSealId, TranslationKey> = { VETERAN: tk("ut.log.VETERAN"), CLUTCH: tk("ut.log.CLUTCH"), MVP: tk("ut.log.MVP") };
/** O que cada selo conta. */
export const SEAL_COUNT: Record<U.UtSeal["counts"], TranslationKey> = { games: tk("hltv.partidas"), clutches: tk("hltv.clutches"), mvps: tk("ut.log.MVP") };
/** Nas vitrines, os retratos reais disponíveis localmente vêm primeiro. */
export const photoFirst = <T extends { nick: string }>(list: T[]): T[] => {
  const photos: T[] = [], avatars: T[] = [];
  for (const item of list) (playerPhoto(item.nick) ? photos : avatars).push(item);
  return [...photos, ...avatars];
};

/** A partida aberta pela Casa ou pelo Jogar, que jogam qualquer modo. Só vive com a página aberta: recarregou no meio, vale a tela do modo. */
let front = { match: "", page: "" };
export const openedAt = (matchId: string, hash: string) => {
  const [, tab, sub] = hash.split("/"),
    [page] = utRoute(tab, sub);
  front = { match: page === "hub" || page === "jogar" ? battleKey(matchId) : "", page };
};
/** Tela para onde a partida devolve: a que a abriu, se serve a todos os modos, ou a do modo, onde está a próxima. */
export function utHome(matchId: string): string {
  if (battleKey(matchId) === front.match) return "#ut/" + front.page;
  const [mode] = matchId.split("-");
  if (mode === "wm") return "#ut/major";
  if (mode === "draft") return "#ut/draft";
  if (mode === "rv") return "#ut/online";
  if (mode === "mesa") return "#ut/arena/mesas";
  if (mode === "tre") return "#ut/arena";
  // O mata-mata leva no nome qual Major é: o que paga ou o de treino.
  if (mode === "tsw" || mode === "mpo") return matchId.includes("-ONLINE-") ? "#ut/major/suico" : "#ut/major/treino";
  if (mode === "fsb") return "#ut/battles";
  return matchId.includes("-totw-") ? "#ut/totw" : "#ut/battles/nivel";
}
