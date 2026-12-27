// Botão que fecha negócio: o clique tem que ser resposta ao que está na tela agora.
import { useEffect, useRef } from "react";
import type { KeyboardEvent, MouseEvent } from "react";

/** Tempo que uma fala nova fica na tela antes de o botão valer, em ms. */
export const SETTLE_MS = 400;
/** O segundo clique de um duplo chega com detail 2, mesmo quando demora. */
export const isDeliberate = (detail: number, shownFor: number) => detail < 2 && shownFor >= SETTLE_MS;

/** `turn` muda a cada fala. Sem isto, o segundo clique em Enviar aceita a contraproposta que acabou de chegar. */
export function usePress(turn: string) {
  const since = useRef(0);
  useEffect(() => {
    since.current = performance.now();
  }, [turn]);
  return (run: () => void) => ({
    onClick: (e: MouseEvent) => {
      if (isDeliberate(e.detail, performance.now() - since.current)) run();
    },
    // Enter segurado repete o clique.
    onKeyDown: (e: KeyboardEvent) => {
      if (e.repeat) e.preventDefault();
    },
  });
}

/** Um clique por gesto: o botão que nasce no lugar do que foi apertado não ouve o segundo clique nem o Enter segurado. */
export const once = (run: () => void) => ({
  onClick: (e: MouseEvent) => {
    if (e.detail < 2) run();
  },
  onKeyDown: (e: KeyboardEvent) => {
    if (e.repeat) e.preventDefault();
  },
});
