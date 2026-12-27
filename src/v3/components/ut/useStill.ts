import { useEffect, useRef } from "react";
import type { UtState } from "../../engine/ut/utEngine";
/** O clube ainda é o de quando a espera começou? Simulação que termina atrasada não passa por cima de partida aberta, compra ou troca de aba. */
export function useStill(s: UtState): () => boolean {
  const current = useRef<UtState | null>(s);
  useEffect(() => {
    current.current = s;
    return () => {
      current.current = null;
    };
  }, [s]);
  return () => current.current === s;
}
