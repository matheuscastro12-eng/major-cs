// Um convite só conta como visto quando está mesmo na tela: nem no fim de uma página que ninguém rolou, nem escondido pela folha de estilo.
import { useEffect, useState } from "react";
import type { RefObject } from "react";

/** O elemento já apareceu na tela? on false: ele ainda não existe. */
export function useSeen(el: RefObject<HTMLElement | null>, on: boolean): boolean {
  const [seen, see] = useState(false);
  useEffect(() => {
    if (!on || seen || !el.current) return;
    const eye = new IntersectionObserver((hits) => hits.some((h) => h.isIntersecting) && see(true), { threshold: 0.4 });
    eye.observe(el.current);
    return () => eye.disconnect();
  }, [el, on, seen]);
  return seen;
}
