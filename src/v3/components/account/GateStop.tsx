// A parada da trava de pagamento: o save está inteiro, e aqui está o que falta para seguir.
import { useEffect } from "react";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import * as F from "../../engine/career/fmCareer";
import { tk, useI18n } from "../../i18n";
import InviteStop from "../invite/InviteStop";
import { SAVES } from "../career/fmRoutes";
import { moneyK } from "../career/fmWeek";
import type { GateAt } from "./gate";
import { usePriceTag } from "./offer";
import { PLANS } from "./plan";
import SaveFace from "./SaveFace";
import { managerCard } from "./slots";
import type { Cards } from "./slots";
import Stage from "./Stage";
import "./account.css";

const TITLE = { "temporada-2": tk("account.gateSeason"), "solo-semana-4": tk("account.gateSolo"), online: tk("account.gateOnline") };

/** O ano que acabou, no palco: é o que a pessoa construiu e o que continua. */
function YearStage({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    r = s.seasonReview;
  return (
    <aside className="enter-stage" aria-labelledby="gate-year">
      <h2 id="gate-year">{t("pickem.temporada", { season: r?.season ?? s.season - 1 })}</h2>
      {r && (
        <dl className="gate-year">
          <div><dt>{t("saves.rank")}</dt><dd>#{r.fromRank} → #{r.toRank}</dd></div>
          <div><dt>{t("season.series")}</dt><dd>{r.wins}/{r.series}</dd></div>
          <div><dt>{t("season.titles")}</dt><dd>{F.seasonTitles(s, r.season).length}</dd></div>
          <div><dt>{t("season.prizes")}</dt><dd>{moneyK(r.prizeK)}</dd></div>
        </dl>
      )}
      <SaveFace slot="manager" card={managerCard(s)} />
    </aside>
  );
}

export default function GateStop({ at, cards, career }: { at: GateAt; cards: Cards; /** A carreira aberta. */ career: F.FmCareerState | null }) {
  const { t } = useI18n(),
    price = usePriceTag(),
    season = at === "temporada-2" ? career : null;
  useEffect(() => {
    trackPaywallView(`v3-${at}`);
    setCheckoutSrc(`v3-${at}`);
  }, [at]);
  return (
    <main className="enter">
      <div className="enter-form" data-screen-in>
        <h1>{t(TITLE[at])}</h1>
        {season && <p>{t("saves.gateKept", { club: F.getUserClub(season).name })}</p>}
        <p>{season ? t("saves.gateGives", { limit: PLANS.paid.saves }) : t("account.gives")}</p>
        <p className="enter-price" data-wait={!price || undefined}>
          <b>{price || "0"}</b> {t("account.once")}
        </p>
        <div className="enter-acts">
          <a className="action" href="#entrar/criar">{t(season ? "saves.buy" : "account.create")}</a>
          <a className="second" href="#entrar">{t("account.enter")}</a>
          {season ? <a className="link" href={SAVES}>{t("saves.choose")}</a> : <a className="link" href="#hub">{t("account.later")}</a>}
        </div>
        <InviteStop at={at} />
      </div>
      {season ? <YearStage s={season} /> : <Stage cards={cards} />}
    </main>
  );
}
