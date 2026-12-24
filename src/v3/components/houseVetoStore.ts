// O veto contra a casa fica no aparelho até a partida abrir: fechar e voltar não sorteia de novo.
import { MAP_IDS } from "../data/maps";
import type { VetoState } from "../types";

const KEY = "rtm-v3-house-veto";
/** Partidas em aberto ao mesmo tempo: a da semana no Solo e as do Ultimate. */
const KEPT = 8;
type Kept = [id: string, veto: VetoState][];

function load(): Kept {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function save(list: Kept) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, KEPT)));
  } catch {
    // Sem armazenamento, o veto vale enquanto a tela estiver aberta.
  }
}
/** Todo mapa está num passo ou ainda na mesa. Fora disso, o save é de outra lista de mapas. */
const whole = (v: VetoState | undefined): v is VetoState =>
  Array.isArray(v?.steps) && Array.isArray(v.available) && Array.isArray(v.pickedMaps)
  && MAP_IDS.every((id) => v.available.includes(id) || v.steps.some((s) => s.mapId === id))
  && v.steps.length + v.available.length === MAP_IDS.length;

export const readVeto = (id: string): VetoState | undefined => {
  const veto = load().find(([key]) => key === id)?.[1];
  return whole(veto) ? veto : undefined;
};
export const keepVeto = (id: string, veto: VetoState) => save([[id, veto], ...load().filter(([key]) => key !== id)]);
export const dropVeto = (id: string) => save(load().filter(([key]) => key !== id));
