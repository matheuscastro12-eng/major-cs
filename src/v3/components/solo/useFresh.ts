import { useEffect, useState } from "react";

/** Recibos que já rolaram os números nesta visita: voltar à tela não repete a animação. */
const shown = new Set<string>();
export function useFresh(key: string): boolean {
  const [fresh] = useState(() => !shown.has(key));
  useEffect(() => void shown.add(key), [key]);
  return fresh;
}
