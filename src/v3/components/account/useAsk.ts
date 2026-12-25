// Um pedido por vez à conta. Enquanto ele anda o botão espera; se for recusado, a tela diz o que fazer.
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { troubleOf } from "./trouble";
import type { Doing, Trouble } from "./trouble";

export function useAsk(form?: RefObject<HTMLElement | null>) {
  /** O pedido que está andando. */
  const [busy, hold] = useState<string | null>(null),
    [trouble, tell] = useState<Trouble | null>(null),
    on = useRef(false);
  useEffect(() => {
    if (trouble?.field) form?.current?.querySelector<HTMLElement>("[aria-invalid]")?.focus();
  }, [trouble, form]);
  async function ask(doing: Doing, what: string, run: () => Promise<unknown>): Promise<boolean> {
    if (on.current) return false;
    on.current = true;
    hold(what);
    tell(null);
    try {
      await run();
      return true;
    } catch (e) {
      tell(troubleOf(doing, e));
      return false;
    } finally {
      on.current = false;
      hold(null);
    }
  }
  return { busy, trouble, tell, ask };
}
