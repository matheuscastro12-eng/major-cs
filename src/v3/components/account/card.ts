// A volta do cartão. O Stripe devolve a pessoa com ?conta=ok&cs=…, e a confirmação pode demorar um pouco mais que ela.
import { create } from "zustand";
import { claim, getToken, refreshAccount } from "../../../state/account";
import { trackCheckoutCancel } from "../../../state/track";
import { go } from "../motion/screen";

/** O Stripe recarrega o jogo: o lugar de onde a pessoa saiu fica nesta aba. */
const FROM = "rtm-v3-cartao-de";
export function leaveForCard(back: string, url: string): void {
  useCard.setState({ quit: false });
  try {
    sessionStorage.setItem(FROM, back);
  } catch {
    // Sem armazenamento, a volta é para a central.
  }
  location.assign(url);
}
function cardFrom(): string | null {
  try {
    return sessionStorage.getItem(FROM);
  } catch {
    return null;
  }
}

export const useCard = create<{
  /** late: passou do tempo, e a tela mostra com quem falar. */
  state: "wait" | "late" | "paid" | null;
  /** De onde a pessoa saiu para o cartão, até a volta ser resolvida. */
  from: string | null;
  /** Voltou do cartão sem pagar: a tela de compra diz que nada foi cobrado. */
  quit: boolean;
}>(() => ({ state: null, from: cardFrom(), quit: false }));

const EVERY = 5_000,
  PATIENCE = 60_000;

/** Uma vez por carregamento. O endereço fica limpo: recarregar não confirma de novo. */
export async function settleCard(): Promise<void> {
  const url = new URL(location.href),
    back = url.searchParams.get("conta"),
    cs = url.searchParams.get("cs"),
    settled = () => useCard.setState({ from: null });
  try {
    sessionStorage.removeItem(FROM);
  } catch {
    // Nada guardado, nada a limpar.
  }
  if (back !== "ok" && back !== "cancelada") return settled();
  url.searchParams.delete("conta");
  url.searchParams.delete("cs");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  // Quem desistiu no Stripe volta para a compra, de onde escolhe o Pix ou segue o jogo.
  if (back === "ok") useCard.setState({ state: "wait" });
  else {
    useCard.setState({ quit: true });
    trackCheckoutCancel();
  }
  go("#entrar/criar", settled, { instead: true });
  if (back !== "ok") return;
  let claimed = false;
  for (const until = Date.now() + PATIENCE; Date.now() < until; await new Promise((ok) => setTimeout(ok, EVERY))) {
    if (!claimed && cs && getToken()) claimed = await claim(cs);
    // O aviso do Stripe ao servidor também confirma sozinho.
    if ((await refreshAccount())?.paid) return useCard.setState({ state: "paid" });
  }
  useCard.setState({ state: "late" });
}
