// A parada da trava de pagamento: o save está inteiro, e aqui está o que falta para seguir.
import { useEffect } from "react";
import { setCheckoutSrc, trackPaywallCta, trackPaywallView } from "../../../state/track";
import * as F from "../../engine/career/fmCareer";
import { tk, useI18n } from "../../i18n";
import InviteStop from "../invite/InviteStop";
import { SAVES } from "../career/fmRoutes";
import CareerStage from "./CareerStage";
import Gives from "./Gives";
import type { GateAt } from "./gate";
import { usePriceTag } from "./offer";
import { PLANS } from "./plan";
import Price from "./Price";
import type { Cards } from "./slots";
import Stage from "./Stage";
import { hurryToPay } from "./ui";
import "./account.css";

const TITLE = { campeonatos: tk("account.gateSeason"), "solo-semana-4": tk("account.gateSolo"), online: tk("account.gateOnline") };

export default function GateStop({ at, cards, career }: { at: GateAt; cards: Cards; /** A carreira aberta. */ career: F.FmCareerState | null }) {
  const { t } = useI18n(),
    price = usePriceTag(),
    season = at === "campeonatos" ? career : null;
  useEffect(() => {
    trackPaywallView(`v3-${at}`);
    // Só ver a trava não é sair por ela: quem marca a saída é o clique.
    setCheckoutSrc(`v3-${at}`, true);
  }, [at]);
  return (
    <main className="enter" data-gate>
      <div className="enter-form" data-screen-in>
        <h1>{season ? t("gate.title", { club: F.getUserClub(season).name }) : t(TITLE[at], { n: PLANS.free.cups })}</h1>
        {season && <p>{t("gate.text", { n: PLANS.free.cups })}</p>}
        <Price />
        <div className="enter-acts">
          <a className="action" href="#entrar/criar" onClick={() => { trackPaywallCta(`v3-${at}`); hurryToPay(); }}>{season && price ? t("gate.buy", { price }) : t("saves.buy")}</a>
        </div>
        <div className="enter-else">
          <a className="link" href="#entrar">{t("saves.have")}</a>
          {season ? <a className="link" href={SAVES}>{t("saves.choose")}</a> : <a className="link" href="#hub">{t("account.later")}</a>}
        </div>
        <Gives />
        <InviteStop at={at} />
      </div>
      {season ? <CareerStage s={season} /> : <Stage cards={cards} />}
    </main>
  );
}
