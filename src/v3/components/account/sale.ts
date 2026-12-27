// Quem vê uma oferta, e por quanto.
import { useEffect } from "react";
import { useAccount } from "../../../state/account";
import { usePaywallGate } from "../../../state/paywallGate";
import { askOffer, useOffer, usePriceTag } from "./offer";

/** O preço, para quem pode comprar agora; null para quem já pagou ou está num endereço que não vende a conta. */
export function useBuyer(): string | null {
  const { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = usePriceTag();
  useEffect(() => void askOffer(), []);
  return up && ready && !account?.paid && price ? price : null;
}
/** O mesmo, só onde os campeonatos grátis acabam. */
export function useSale(): string | null {
  const price = useBuyer(),
    gated = usePaywallGate(true);
  return gated ? price : null;
}
