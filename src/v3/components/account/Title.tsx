// O título de cada assunto da tela de entrar. Quando o botão apertado some junto com o assunto velho, o foco vem para cá.
import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

export default function Title({ children }: { children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, []);
  return (
    <h1 ref={title} tabIndex={-1} data-fm-focus>
      {children}
    </h1>
  );
}
