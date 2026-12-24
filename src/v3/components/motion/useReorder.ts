import { useCallback, useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { calm, ms, token } from "./tokens";

/** Quantas linhas andam. Numa tabela longa, o resto está fora da tela ou não diz nada. */
const MOST = 40;
const rowsIn = (root: Element | null) => [...(root?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].slice(0, MOST);

/**
 * Lista que se reordena: cada linha anda do lugar velho ao novo, e a que chegou agora aparece.
 * Marque as linhas com `data-row={id}` e chame a função devolvida logo antes de mudar o estado:
 *
 *   const reorder = useReorder(table);
 *   <button onClick={() => { reorder(); sort("ovr"); }}>
 *
 * Mede uma vez antes e uma depois; o caminho é só transform. Duas listas trocando linhas servem, se a `ref` abraçar as duas.
 */
export function useReorder(root: RefObject<Element | null>): () => void {
  const before = useRef<Map<string, DOMRect> | null>(null);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was) return;
    const now = rowsIn(root.current).map((el) => [el, el.getBoundingClientRect()] as const),
      [out, both] = [token("--m-out"), token("--m-both")],
      duration = ms("--m-move");
    for (const [el, r] of now) {
      const old = was.get(el.dataset.row!);
      if (!old) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: out });
        continue;
      }
      const [x, y] = [old.left - r.left, old.top - r.top];
      if (x || y) el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration, easing: both });
    }
  });
  return useCallback(() => {
    before.current = calm() ? null : new Map(rowsIn(root.current).map((el) => [el.dataset.row!, el.getBoundingClientRect()]));
  }, [root]);
}
