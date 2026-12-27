import { useEffect } from "react";
import type { GameResult } from "../../../engine/career/offgame/games/types";
import { useI18n } from "../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../i18n";

// ─── O relógio dos jogos ─────────────────────────────────────────────────────
// Só há uma noite aberta por vez. Enquanto a pergunta de sair está na tela, este relógio não anda, e nada que espera por ele vence.

let heldAt: number | null = null, lost = 0;
const waiting = new Set<() => void>();
/** A hora do jogo, em ms: a de verdade menos as paradas. */
export const clock = (): number => (heldAt ?? performance.now()) - lost;
export const isHeld = (): boolean => heldAt !== null;
export function hold(on: boolean): void {
  if (on === isHeld()) return;
  if (on) heldAt = performance.now();
  else { lost += performance.now() - heldAt!; heldAt = null; }
  for (const arm of [...waiting]) arm();
}
/** setTimeout no relógio do jogo. Devolve como desistir. */
export function later(run: () => void, ms: number): () => void {
  const due = clock() + ms;
  let id: ReturnType<typeof setTimeout> | undefined;
  const drop = () => { clearTimeout(id); waiting.delete(arm); };
  const arm = () => {
    clearTimeout(id);
    if (!isHeld()) id = setTimeout(() => { drop(); run(); }, Math.max(0, due - clock()));
  };
  waiting.add(arm);
  arm();
  return drop;
}

/** O resultado vale assim que aparece: fechar a aba na tela do fim não apaga a noite. */
export function useEnded(result: GameResult | null | undefined, ended: (r: GameResult) => void): void {
  useEffect(() => { if (result) ended(result); });
}

/** Texto de um jogo: a chave só existe no arquivo dele. */
export function useSay(id: string) {
  const { t } = useI18n();
  return (key: string, params?: TranslationParams) => t(`offgame.${id}.${key}` as TranslationKey, params);
}
