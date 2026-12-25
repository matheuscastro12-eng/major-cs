import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { calm, ms, token } from "./tokens";

export type Place = readonly [x: number, y: number];
/** Quem andou, com a distância até o lugar velho, e quem chegou agora (sem distância). */
export function arrivals(was: ReadonlyMap<string, Place>, now: ReadonlyMap<string, Place>): Map<string, Place | null> {
  const out = new Map<string, Place | null>();
  for (const [id, [x, y]] of now) {
    const old = was.get(id);
    if (!old) out.set(id, null);
    else if (old[0] !== x || old[1] !== y) out.set(id, [old[0] - x, old[1] - y]);
  }
  return out;
}

/** Quantas linhas olhar: abaixo disso, está fora da tela. */
const MOST = 30;
/**
 * Lista que muda sem a pessoa pedir: o dia trouxe uma carta, a partida deixou um resultado. Quem já estava anda até o
 * lugar novo, e quem chegou entra por cima. Marque as linhas com `data-row={id}`. Se foi a pessoa que reordenou, `useReorder`.
 */
export function useArrivals(root: RefObject<Element | null>) {
  const was = useRef<Map<string, Place> | null>(null);
  useLayoutEffect(() => {
    const rows = [...(root.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].slice(0, MOST),
      // Lugar dentro da lista: rolar a página não conta como mudança.
      now = new Map<string, Place>(rows.map((el) => [el.dataset.row!, [el.offsetLeft, el.offsetTop]])),
      old = was.current;
    was.current = now;
    if (!old || calm()) return;
    const go = arrivals(old, now),
      easing = token("--m-out"),
      duration = ms("--m-move");
    for (const el of go.size ? rows : []) {
      const from = go.get(el.dataset.row!);
      if (from) el.animate([{ translate: `${from[0]}px ${from[1]}px` }, { translate: "0 0" }], { duration, easing });
      else if (from === null) el.animate([{ opacity: 0, translate: "0 calc(var(--m-near) * -1)" }, { opacity: 1, translate: "0 0" }], { duration, easing });
    }
  });
}
