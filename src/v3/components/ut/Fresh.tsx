import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

/** Mais que o intervalo de um toque duplo, menos que o de quem leu. */
export const FRESH_MS = 400;
/**
 * Botão que acabou de tomar o lugar de outro ignora o toque: o segundo de um toque duplo cairia nele, e ele pode gastar moeda ou
 * carta. Troque a `key` junto com o assunto.
 */
export default function Fresh({ className, children }: { className?: string; children: ReactNode }) {
  const since = useRef(Infinity);
  useEffect(() => {
    since.current = performance.now();
  }, []);
  return (
    <div
      className={className}
      onClickCapture={(e) => {
        if (performance.now() - since.current >= FRESH_MS) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}
