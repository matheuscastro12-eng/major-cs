// Quem quer uma segunda carreira sem apagar a primeira: a saída, com o preço, ao lado da pergunta.
import { useEffect } from "react";
import { trackPaywallCta, trackPaywallView } from "../../../state/track";
import { useI18n } from "../../i18n";
import { askOffer, useOffer, usePriceTag } from "./offer";
import { PLANS } from "./plan";
import { Was } from "./Price";

export default function SlotOffer() {
  const { t } = useI18n(),
    up = useOffer((o) => o.up),
    price = usePriceTag();
  useEffect(() => void askOffer(), []);
  useEffect(() => {
    if (up) trackPaywallView("v3-vaga");
  }, [up]);
  return up !== false && <a href="#entrar/criar" onClick={() => trackPaywallCta("v3-vaga")}>{t("saves.more", { limit: PLANS.paid.saves })}{price && <> · <Was />{price}</>}</a>;
}
