import { memo } from "react";
import type { ReactNode } from "react";

/**
 * Bloco da HUD que só se refaz quando algum valor de `deps` muda.
 *
 * A partida muda de 15 a 19 vezes por segundo e a tela inteira renderizava junto. Aqui o JSX
 * do bloco nem é montado enquanto `deps` não muda. Regra: tudo que o bloco MOSTRA entra em
 * `deps`; o que ele só USA num clique tem de ser lido no clique (setState ou ref), senão fica velho.
 */
export const Frozen = memo(
  function Frozen({ render }: { deps: readonly unknown[]; render: () => ReactNode }) {
    return render();
  },
  (a, b) =>
    a.deps.length === b.deps.length &&
    a.deps.every((v, i) => Object.is(v, b.deps[i])),
);
