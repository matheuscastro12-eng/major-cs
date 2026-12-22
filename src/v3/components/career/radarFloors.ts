// Enquadramento e pisos dos radares da prancheta.
import type { MapId } from "../../types";

export type Floor = "upper" | "lower";

/** Área desenhada de cada radar (alfa > 200), em milésimos da imagem: esquerda, topo, direita, base. */
export const BOUNDS: Record<MapId, [number, number, number, number]> = {
  de_mirage: [102, 97, 966, 906],
  de_inferno: [68, 64, 950, 927],
  de_dust2: [53, 14, 951, 981],
  de_ancient: [125, 75, 853, 915],
  de_anubis: [149, 27, 864, 962],
  de_nuke: [61, 274, 976, 752],
  de_train: [28, 67, 982, 934],
};
export const LOWER_BOUNDS: Partial<Record<MapId, [number, number, number, number]>> = {
  de_nuke: [482, 274, 713, 747],
  de_train: [28, 67, 982, 934],
};
/** Pontos que só existem em um dos pisos, pela altura dos landmarks nos metadados. */
const LOWER_ONLY: Partial<Record<MapId, string[]>> = {
  de_nuke: [
    "BombsiteB",
    "Decon",
    "Tunnels",
    "Observation",
    "Vents",
    "Secret",
  ],
};
const BOTH: Partial<Record<MapId, string[]>> = { de_nuke: ["Ramp"] };
const UPPER_ONLY: Partial<Record<MapId, string[]>> = {
  de_train: ["TSideUpper"],
};
export const hasFloors = (map: MapId) => !!LOWER_BOUNDS[map];
export function onFloor(map: MapId, spot: string, floor: Floor) {
  if (!hasFloors(map)) return true;
  const lower = LOWER_ONLY[map];
  if (lower && !BOTH[map]?.includes(spot))
    return lower.includes(spot) === (floor === "lower");
  return floor === "upper" || !UPPER_ONLY[map]?.includes(spot);
}
/** Piso em que o ponto aparece, mantendo o atual quando serve. */
export const floorOf = (map: MapId, spot: string, now: Floor): Floor =>
  onFloor(map, spot, now) ? now : now === "upper" ? "lower" : "upper";
