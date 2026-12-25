// A volta do cartão. O Stripe devolve a pessoa com ?conta=ok&cs=…, e a confirmação pode demorar um pouco mais que ela.
import { create } from "zustand";
import { claim, getToken, refreshAccount } from "../../../state/account";
import { go } from "../motion/screen";

export const useCard = create<{
  /** late: passou do tempo, e a tela mostra com quem falar. */
  state: "wait" | "late" | "paid" | null;
}>(() => ({ state: null }));

const EVERY = 5_000,
  PATIENCE = 60_000;

/** Uma vez por carregamento. O endereço fica limpo: recarregar não confirma de novo. */
export async function settleCard(): Promise<void> {
  const url = new URL(location.href);
  if (url.searchParams.get("conta") !== "ok") return;
  const cs = url.searchParams.get("cs");
  url.searchParams.delete("conta");
  url.searchParams.delete("cs");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  useCard.setState({ state: "wait" });
  go("#entrar/criar", undefined, { instead: true });
  let claimed = false;
  for (const until = Date.now() + PATIENCE; Date.now() < until; await new Promise((ok) => setTimeout(ok, EVERY))) {
    if (!claimed && cs && getToken()) claimed = await claim(cs);
    // O aviso do Stripe ao servidor também confirma sozinho.
    if ((await refreshAccount())?.paid) return useCard.setState({ state: "paid" });
  }
  useCard.setState({ state: "late" });
}
