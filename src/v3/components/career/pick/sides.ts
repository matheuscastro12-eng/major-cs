import { useSyncExternalStore } from "react";

/** Cabem a lista e a ficha: marcar outro clube troca a ficha no lugar. Não cabem: a ficha é um passo adiante, e o Voltar traz a lista. */
const WIDE = "(width >= 1024px)";
export const twoSides = () => matchMedia(WIDE).matches;
function watchSides(tell: () => void) {
  const query = matchMedia(WIDE);
  query.addEventListener("change", tell);
  return () => query.removeEventListener("change", tell);
}
export const useTwoSides = () => useSyncExternalStore(watchSides, twoSides, () => true);
