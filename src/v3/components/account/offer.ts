// O que se sabe da conta antes de alguém entrar: se este endereço tem uma, e quantos selos de Fundador restam.
import { create } from "zustand";
import { priceCents, setPriceCents, usePrice } from "../../../state/price";
import { useI18n } from "../../i18n";

const KEY = "rtm-v3-conta";
function remembered(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
function remember(up: boolean) {
  try {
    if (up) localStorage.setItem(KEY, "1");
  } catch {
    // Sem armazenamento, pergunta de novo na próxima visita.
  }
}

export const useOffer = create<{
  /** null: ainda não se sabe. false: este endereço não tem conta (link de teste sem banco), e ela some da tela. */
  up: boolean | null;
  seats: number;
}>(() => ({ up: remembered() || null, seats: 0 }));

async function get(path: string): Promise<Record<string, unknown>> {
  const r = await fetch(path, { signal: AbortSignal.timeout(10_000) }),
    d = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (d && "priceCents" in d) setPriceCents(d.priceCents);
  return r.ok && d ? d : {};
}

let asked = false;
/**
 * Uma vez por visita. A primeira pergunta não passa pelo banco; servidor que ainda não responde `accounts` nela precisa da
 * segunda. Sem rede, vale o que se sabia.
 */
export async function askOffer(): Promise<void> {
  if (asked) return;
  asked = true;
  try {
    const { accounts } = await get("/api/account?price=1"),
      up = typeof accounts === "boolean" ? accounts : await askSeats();
    remember(up);
    // Um tropeço do servidor não esconde a conta de quem já a viu aqui.
    useOffer.setState({ up: up || remembered() });
  } catch {
    asked = false;
    if (useOffer.getState().up === null) useOffer.setState({ up: false });
  }
}
/** true quando a conta respondeu. */
export async function askSeats(): Promise<boolean> {
  const { limit, founders } = await get("/api/account");
  if (typeof limit !== "number") return false;
  useOffer.setState({ seats: Math.max(0, limit - Number(founders)) });
  return true;
}

/** O preço que o servidor cobra, no formato do idioma. Vazio enquanto ele não chega: nenhum outro valor aparece no lugar. */
export function usePriceTag(): string {
  const { formatCurrency } = useI18n(),
    known = useOffer((o) => o.up) !== null;
  usePrice();
  return known ? formatCurrency(priceCents() / 100, "BRL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
}
