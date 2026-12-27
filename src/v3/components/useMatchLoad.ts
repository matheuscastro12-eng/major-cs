import { useEffect, useRef, useSyncExternalStore } from "react";
import { isReady, loadStep, onMatchLoad, readMatchLoad } from "../engine/matchLoad";
import type { MatchLoad } from "../engine/matchLoad";
import type { LiveMatchState } from "../types";

export const useMatchLoad = (): MatchLoad => useSyncExternalStore(onMatchLoad, readMatchLoad, readMatchLoad);
const attempt = () => readMatchLoad().attempt;
/** Muda quando a pessoa pede para tentar de novo: ponha nas dependências do efeito que baixa. */
export const useLoadAttempt = (): number => useSyncExternalStore(onMatchLoad, attempt, attempt);
const flat = () => readMatchLoad().flat;
/** A pessoa pediu o minimapa enquanto esperava o 3D. */
export const useFlatAsked = (): boolean => useSyncExternalStore(onMatchLoad, flat, flat);

const open = () => !readMatchLoad().id || isReady(readMatchLoad());
/** A partida está à vista: a tela de carregamento saiu da frente, ou nem houve uma. */
export const useMatchOpen = (): boolean => useSyncExternalStore(onMatchLoad, open, open);

/** Sem o primeiro passo do round neste tempo, a tela abre assim mesmo: a partida pode estar esperando o servidor. */
const ROUND_WAIT_MS = 1500;

/** Quem desenha a partida chama isto: avisa que a cena está na tela e, depois, que o round começou a andar. */
export function useStaged(drawing: boolean, match: LiveMatchState): void {
  const first = useRef<LiveMatchState | null>(null);
  useEffect(() => {
    if (!drawing) {
      first.current = null;
      return;
    }
    first.current ??= match;
    for (const step of ["map", "teams", "light"] as const) loadStep(step);
    if (match !== first.current || match.paused || match.finished) loadStep("round");
  }, [drawing, match]);
  useEffect(() => {
    if (!drawing) return;
    const id = setTimeout(() => loadStep("round"), ROUND_WAIT_MS);
    return () => clearTimeout(id);
  }, [drawing]);
}
