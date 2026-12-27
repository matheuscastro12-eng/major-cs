import type { Achievement } from "./engine/profile";

export type GameMode = "carreira" | "solo" | "ut";
/**
 * Os modos abertos ao jogador, na ordem da tela. O lançamento é só com a Carreira (27/12/2026).
 * Modo fechado some de menus, listas e conquistas, e o endereço dele leva à Central; o save que existir fica guardado.
 */
export const OPEN_MODES: readonly GameMode[] = ["carreira"];
export const isOpen = (mode: GameMode) => OPEN_MODES.includes(mode);
export const oneMode = OPEN_MODES.length === 1;

/** O endereço que o jogo mostra: o de um modo fechado, com tudo o que vem depois dele, vira a Central. */
export const openHash = (hash: string) => {
  const mode = hash.slice(1).split("/")[0];
  return (mode === "solo" || mode === "ut") && !isOpen(mode) ? "#hub" : hash;
};

/** Dá para ganhar esta conquista com os modos abertos? */
export const reachable = ({ id, mode }: Pick<Achievement, "id" | "mode">) =>
  id === "TRES_MUNDOS" ? isOpen("solo") && isOpen("ut") : mode === "SOLO" ? isOpen("solo") : mode === "UT" ? isOpen("ut") : true;
