// O que cada plano leva. É o único lugar do jogo com estes números: a trava, a lista de carreiras e os textos leem daqui.
import { useEffect } from "react";
import { useAccount } from "../../../state/account";
import type { Account } from "../../../state/account";
import { askOffer, useOffer, usePriceTag } from "./offer";

export interface Plan {
  /** Carreiras de Manager guardadas ao mesmo tempo. */
  saves: number;
  /** Campeonatos inteiros numa mesma carreira. A copa de domingo não conta. */
  cups: number;
  /** O escudo e as cores do clube, desenhados pela pessoa. */
  dress: boolean;
  /** A história inteira: o time de cada campeonato, quem mais jogou e a imagem para postar. */
  history: boolean;
}
export const PLANS = {
  free: { saves: 1, cups: 3, dress: false, history: false },
  paid: { saves: 5, cups: Infinity, dress: true, history: true },
} as const satisfies Record<string, Plan>;

/** Quem paga é quem o servidor diz que pagou. Sem rede, vale a última resposta dele neste aparelho. */
export const planOf = (account: Pick<Account, "paid"> | null | undefined): Plan => (account?.paid ? PLANS.paid : PLANS.free);
export function usePlan(): Plan & { paid: boolean } {
  const { account } = useAccount();
  return { ...planOf(account), paid: !!account?.paid };
}

/** Um benefício da conta, para quem está jogando agora. Endereço que não vende a conta não tranca nada. */
export function usePerk(perk: "dress" | "history"): { open: boolean; price: string } {
  const plan = usePlan(),
    up = useOffer((o) => o.up),
    price = usePriceTag();
  // A tela da carreira não passa pela porta da conta, que costuma perguntar.
  useEffect(() => void askOffer(), []);
  return { open: plan[perk] || up === false, price };
}
