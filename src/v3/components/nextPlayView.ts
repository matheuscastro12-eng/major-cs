import { MAP_UNIT_POSITIONS } from "../data/maps";
import { PLAY_ROLES } from "../data/plays";
import type { Play } from "../data/plays";
import type { NextPlays } from "../engine/nextPlay";
import { playWay } from "../engine/plays";
import type { BoardPlay } from "../types";
import type { Spots } from "./career/plays/ways";

/** As teclas das chamadas, na mesma ordem: deixar com o IGL e as jogadas do livro. */
export const KEYS = ["Z", "C", "V", "B", "G", "H", "J"];
/** A escolha que a tecla faz. undefined: ela não é de nenhuma. */
export function pickOf(view: NextPlays, key: string): string | null | undefined {
  const at = view.shut ? -1 : KEYS.indexOf(key);
  return at === 0 ? null : at > 0 ? view.rows[at - 1]?.id : undefined;
}

/** De onde cada um sai nesta jogada, com as trocas que a pessoa fez na prancheta. */
export const ownSpots = (play: Play, spots?: BoardPlay["spots"]) => Object.fromEntries(PLAY_ROLES.map((slot) => [slot, playWay(play, slot, spots)[0]])) as Spots;
/** As letras que acendem com ela: o bomb em que o time entra e, de CT, os que têm alguém nosso desde o começo. */
export function litSites(play: Play, spots?: BoardPlay["spots"]): ("A" | "B")[] {
  const { siteA, siteB } = MAP_UNIT_POSITIONS[play.mapId],
    held = play.side === "CT" ? Object.values(ownSpots(play, spots)) : [];
  return (["A", "B"] as const).filter((site) => play.site === site || held.includes(site === "A" ? siteA : siteB));
}
