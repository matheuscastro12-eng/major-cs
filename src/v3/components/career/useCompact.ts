import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

/** Largura do próprio painel, não da janela: a barra lateral muda a área útil. */
export function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(() => innerWidth);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = () => setWidth(el.clientWidth);
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}
export const useCompact = (ref: RefObject<HTMLElement | null>, limit: number) => useWidth(ref) < limit;
