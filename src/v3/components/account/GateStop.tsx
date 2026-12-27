// A parada da trava de pagamento: o save está inteiro, e aqui está o que falta para seguir.
import { useEffect } from "react";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import * as F from "../../engine/career/fmCareer";
import { td, tk, useI18n } from "../../i18n";
import InviteStop from "../invite/InviteStop";
import { SAVES } from "../career/fmRoutes";
import { placeText } from "../career/fmText";
import { cupsPlayed } from "./gate";
import type { GateAt } from "./gate";
import { usePriceTag } from "./offer";
import { PLANS } from "./plan";
import SaveFace from "./SaveFace";
import { managerCard } from "./slots";
import type { Cards } from "./slots";
import Stage from "./Stage";
import "./account.css";

const TITLE = { campeonatos: tk("account.gateSeason"), "solo-semana-4": tk("account.gateSolo"), online: tk("account.gateOnline") };

/** Os campeonatos que ela jogou, no palco: é o que a pessoa construiu e o que continua. */
function CupsStage({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    runs = cupsPlayed(s).slice(0, PLANS.free.cups).flatMap((r) => F.getCompetitionView(s, r.id) ?? []);
  return (
    <aside className="enter-stage" aria-labelledby="gate-year">
      <h2 id="gate-year">{t("saves.gateRuns")}</h2>
      {!!runs.length && (
        <dl className="gate-year">
          {runs.map((v) => (
            <div key={v.id}><dt>{td(v.name)}</dt><dd>{v.status === "CHAMPION" ? t("stage.champions") : v.status === "RUNNER_UP" ? t("fm.status.runnerUp") : v.place ? placeText(v.place) : "—"}</dd></div>
          ))}
        </dl>
      )}
      <SaveFace slot="manager" card={managerCard(s)} />
    </aside>
  );
}

export default function GateStop({ at, cards, career }: { at: GateAt; cards: Cards; /** A carreira aberta. */ career: F.FmCareerState | null }) {
  const { t } = useI18n(),
    price = usePriceTag(),
    season = at === "campeonatos" ? career : null;
  useEffect(() => {
    trackPaywallView(`v3-${at}`);
    setCheckoutSrc(`v3-${at}`);
  }, [at]);
  return (
    <main className="enter">
      <div className="enter-form" data-screen-in>
        <h1>{t(TITLE[at], { n: PLANS.free.cups })}</h1>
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
      {season ? <CupsStage s={season} /> : <Stage cards={cards} />}
    </main>
  );
}
