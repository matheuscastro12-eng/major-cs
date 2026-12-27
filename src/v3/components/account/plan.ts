// O que cada plano leva. É o único lugar do jogo com estes números: a trava, a lista de carreiras e os textos leem daqui.
import { useAccount } from "../../../state/account";
import type { Account } from "../../../state/account";

export interface Plan {
  /** Carreiras de Manager guardadas ao mesmo tempo. */
  saves: number;
  /** Campeonatos inteiros numa mesma carreira. A copa de domingo não conta. */
  cups: number;
}
export const PLANS = {
  free: { saves: 1, cups: 3 },
  paid: { saves: 5, cups: Infinity },
} as const satisfies Record<string, Plan>;

/** Quem paga é quem o servidor diz que pagou. Sem rede, vale a última resposta dele neste aparelho. */
export const planOf = (account: Pick<Account, "paid"> | null | undefined): Plan => (account?.paid ? PLANS.paid : PLANS.free);
export function usePlan(): Plan & { paid: boolean } {
  const { account } = useAccount();
  return { ...planOf(account), paid: !!account?.paid };
}
