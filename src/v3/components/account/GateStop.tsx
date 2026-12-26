// A parada da trava de pagamento: o save está inteiro, e aqui está o que falta para seguir.
import { useEffect } from "react";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import { tk, useI18n } from "../../i18n";
import InviteStop from "../invite/InviteStop";
import type { GateAt } from "./gate";
import { usePriceTag } from "./offer";
import type { Cards } from "./slots";
import Stage from "./Stage";
import "./account.css";

const TITLE = { "temporada-2": tk("account.gateSeason"), "solo-semana-4": tk("account.gateSolo"), online: tk("account.gateOnline") };

export default function GateStop({ at, cards }: { at: GateAt; cards: Cards }) {
  const { t } = useI18n(),
    price = usePriceTag();
  useEffect(() => {
    trackPaywallView(`v3-${at}`);
    setCheckoutSrc(`v3-${at}`);
  }, [at]);
  return (
    <main className="enter">
      <div className="enter-form" data-screen-in>
        <h1>{t(TITLE[at])}</h1>
        <p>{t("account.gives")}</p>
        <p className="enter-price" data-wait={!price || undefined}>
          <b>{price || "0"}</b> {t("account.once")}
        </p>
        <div className="enter-acts">
          <a className="action" href="#entrar/criar">{t("account.create")}</a>
          <a className="second" href="#entrar">{t("account.enter")}</a>
          <a className="link" href="#hub">{t("account.later")}</a>
        </div>
        <InviteStop at={at} />
      </div>
      <Stage cards={cards} />
    </main>
  );
}
