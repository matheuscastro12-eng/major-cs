// O que se sabe da conta antes de alguém entrar: se este endereço tem uma, e quanto ela custa.
import { create } from "zustand";
import { priceCents, promoNow, takePrice, usePrice } from "../../../state/price";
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
}>(() => ({ up: remembered() || null }));

async function get(path: string): Promise<Record<string, unknown>> {
  const r = await fetch(path, { signal: AbortSignal.timeout(10_000) }),
    d = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (d && "priceCents" in d) takePrice(d);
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
      up = typeof accounts === "boolean" ? accounts : typeof (await get("/api/account")).limit === "number";
    remember(up);
    // Um tropeço do servidor não esconde a conta de quem já a viu aqui.
    useOffer.setState({ up: up || remembered() });
  } catch {
    asked = false;
    if (useOffer.getState().up === null) useOffer.setState({ up: false });
  }
}

const VALUE = { minimumFractionDigits: 2, maximumFractionDigits: 2 } as const;
/** O preço que o servidor cobra, no formato do idioma. Vazio enquanto ele não chega: nenhum outro valor aparece no lugar. */
export function usePriceTag(): string {
  const { formatCurrency } = useI18n(),
    known = useOffer((o) => o.up) !== null;
  usePrice();
  return known ? formatCurrency(priceCents() / 100, "BRL", VALUE) : "";
}
/** O mesmo preço sem os centavos zerados, para caber num botão do topo. */
export function useShortPrice(): string {
  const { formatCurrency } = useI18n(),
    known = useOffer((o) => o.up) !== null;
  usePrice();
  const cents = priceCents();
  return known ? formatCurrency(cents / 100, "BRL", cents % 100 ? VALUE : { minimumFractionDigits: 0, maximumFractionDigits: 0 }) : "";
}
/** A promoção que o servidor anunciou, enquanto ela vale: o preço cheio, para riscar, e o último dia. */
export function usePromo(): { full: string; until: string } | null {
  const { formatCurrency, formatDate } = useI18n(),
    known = useOffer((o) => o.up) !== null;
  usePrice();
  const promo = promoNow();
  // O fim é o último segundo do dia em Brasília: noutro fuso, o dia continua sendo o de lá.
  return known && promo ? { full: formatCurrency(promo.fullCents / 100, "BRL", VALUE), until: formatDate(new Date(promo.endsAt), { day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }) } : null;
}
