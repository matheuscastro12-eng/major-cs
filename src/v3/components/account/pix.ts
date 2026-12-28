// O Pix só existe no Brasil. Quem decide é o país de onde vem o pedido, e não o idioma: há brasileiro que joga em inglês.
import { useEffect } from "react";
import { create } from "zustand";

const useCountry = create<{ /** null: ainda não se sabe, ou o servidor não soube dizer. */ country: string | null }>(() => ({ country: null }));

let asked = false;
/** Uma vez por visita. Sem resposta, a tela continua com os dois jeitos de pagar. */
export async function askCountry(): Promise<void> {
  if (asked) return;
  asked = true;
  try {
    const r = await fetch("/api/account?country=1", { signal: AbortSignal.timeout(10_000) }),
      { country } = (await r.json()) as { country?: unknown };
    if (r.ok && typeof country === "string" && country) useCountry.setState({ country: country.toLowerCase() });
  } catch {
    asked = false;
  }
}

/** País desconhecido não tira o Pix de ninguém. */
export const pixIn = (country: string | null) => country === null || country === "br";
export function usePix(): boolean {
  useEffect(() => void askCountry(), []);
  return pixIn(useCountry((c) => c.country));
}
export { useCountry };
