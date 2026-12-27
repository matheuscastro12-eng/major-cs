// As teclas das chamadas, num lugar só: o que cada uma faz, as que não podem ser usadas, e a troca que fica no aparelho.
import type { GuideDuty } from "../types";
import { readKeys, saveKeys } from "./viewPrefs";

/** Três painéis, cada um com as letras dele: o de sempre, e o livro de cada lado. No livro aberto só as dele valem. */
export type KeyGroup = "MAIN" | "TR" | "CT";
export const GUIDE_KEYS = { AVANCA: "GUIDE_AVANCA", SEGURA: "GUIDE_SEGURA", APOIA: "GUIDE_APOIA" } as const satisfies Record<GuideDuty, string>;
const DEFAULTS = {
  MAIN: { Z: "Z", C: "C", V: "V", B: "B", G: "G", BOOK: "F", GUIDE_AVANCA: "J", GUIDE_SEGURA: "K", GUIDE_APOIA: "L" },
  TR: { EXECUTAR_A: "Z", EXECUTAR_B: "C", SPLIT_A: "V", SPLIT_B: "B", CONTATO_A: "R", CONTATO_B: "T", MEIO: "M", PICK: "P", LURK: "L", POS_CRUZADO: "U", JOGAR_BOMBA: "J" },
  CT: { AVANCO: "V", CEDER_A: "R", CEDER_B: "T", INFO: "I", ROTACAO_CEDO: "O", CRUZADO_A: "Z", CRUZADO_B: "C", DOBRAR_AWP: "G", CACAR_ECO: "H" },
} as const satisfies Record<KeyGroup, Record<string, string>>;
export type CallKeys = Record<KeyGroup, Record<string, string>>;
export const KEY_GROUPS: readonly KeyGroup[] = ["MAIN", "TR", "CT"];
export const defaultKeys = (): CallKeys => ({ MAIN: { ...DEFAULTS.MAIN }, TR: { ...DEFAULTS.TR }, CT: { ...DEFAULTS.CT } });

/** Raio-X, próximo round e a câmera livre. Número é sempre a câmera de um jogador. */
export const TAKEN = ["X", "N", "W", "A", "S", "D", "Q", "E"];
export const isFreeKey = (key: string): boolean => /^[A-Z]$/.test(key) && !TAKEN.includes(key);

/** O que está guardado, só se ainda servir: letra livre, sem repetir no mesmo painel. */
export function parseKeys(saved: string | null): CallKeys {
  const keys = defaultKeys();
  try {
    const own = JSON.parse(saved ?? "{}") as Partial<Record<KeyGroup, Record<string, unknown>>>;
    for (const group of KEY_GROUPS) {
      const next = { ...keys[group] };
      for (const id of Object.keys(next)) {
        const key = own?.[group]?.[id];
        if (typeof key === "string" && isFreeKey(key)) next[id] = key;
      }
      if (new Set(Object.values(next)).size === Object.keys(next).length) keys[group] = next;
    }
  } catch {
    // Guardado estragado vale como nada guardado.
  }
  return keys;
}
export const loadKeys = (): CallKeys => parseKeys(readKeys());

/** Troca a tecla de uma chamada. A que já usava a letra fica com a antiga desta. Letra reservada não muda nada. */
export function rebind(keys: CallKeys, group: KeyGroup, id: string, key: string): CallKeys {
  if (!isFreeKey(key) || !(id in keys[group])) return keys;
  const old = keys[group][id], same = Object.keys(keys[group]).find((x) => keys[group][x] === key);
  return { ...keys, [group]: { ...keys[group], ...(same && { [same]: old }), [id]: key } };
}
export const storeKeys = (keys: CallKeys): void => saveKeys(JSON.stringify(keys));
/** O que esta letra faz neste painel. */
export const actionOf = (keys: CallKeys, group: KeyGroup, letter: string): string | undefined => Object.keys(keys[group]).find((id) => keys[group][id] === letter);
