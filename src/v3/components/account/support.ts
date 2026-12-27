// O apoio mensal de quem já é vitalício: quem vê o convite, uma vez só no Hub, e a volta do cartão.
import { useEffect } from "react";
import type { RefObject } from "react";
import { askSupporter, refreshAccount } from "../../../state/account";
import type { Account } from "../../../state/account";
import { track } from "../../../state/track";
import { formatCurrency } from "../../i18n";
import { openSupport, say } from "./ui";
import { useSeen } from "./useSeen";

/** Quem apoia todo mês, enquanto o mês está pago. */
export const isSupporter = (of: Pick<Account, "supporter"> | null | undefined): boolean => of?.supporter?.state === "active" || of?.supporter?.state === "ending";

/** O valor do convite, em centavos. 0: não há convite. Quem ainda não tem a vitalícia nunca o vê, e quem já apoia também não. */
export const inviteSupport = (account: Account | null): number => (account?.paid && !account.supporter ? account.supporterOffer ?? 0 : 0);

/** Sempre com os centavos: sem eles, o formato da casa arredondaria 9,90 para 10. */
export const brl = (cents: number): string => formatCurrency(cents / 100, "BRL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const READ = "rtm-v3-apoio-visto";
/** O convite do Hub já foi respondido neste aparelho: ele não volta. */
export function readSupportNote(): boolean {
  try {
    return localStorage.getItem(READ) === "1";
  } catch {
    // Sem onde lembrar a resposta, é melhor nem perguntar.
    return true;
  }
}
export function inviteSeen(): void {
  try {
    localStorage.setItem(READ, "1");
  } catch {
    // Sem armazenamento, o convite nem aparece.
  }
}

/** O convite apareceu mesmo na tela: uma vez por visita em cada lugar. */
export function useSupportView(surface: "hub" | "conta" | "saves", el: RefObject<HTMLElement | null>, on: boolean): void {
  const seen = useSeen(el, on);
  useEffect(() => {
    if (seen) track("supporter_view", { surface });
  }, [surface, seen]);
}

const EVERY = 3_000,
  PATIENCE = 30_000;
/** Uma vez por carregamento. O endereço fica limpo: recarregar não confere de novo. */
export async function settleSupport(): Promise<void> {
  const url = new URL(location.href),
    back = url.searchParams.get("apoio");
  if (!back) return;
  url.searchParams.delete("apoio");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  if (back !== "ok") return;
  for (const until = Date.now() + PATIENCE; Date.now() < until; await new Promise((ok) => setTimeout(ok, EVERY))) {
    try {
      // O aviso do Stripe pode ter chegado antes da pessoa. Se não, o servidor pergunta a ele.
      if ((await refreshAccount())?.supporter) return openSupport("volta");
      await askSupporter("Sync");
      if ((await refreshAccount())?.supporter) return openSupport("volta");
    } catch {
      // Sem resposta agora: tenta de novo até a paciência acabar.
    }
  }
  say("slow");
}
