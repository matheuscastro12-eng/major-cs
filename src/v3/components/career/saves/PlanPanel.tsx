// O que o plano guarda, em números, e como guardar mais.
import { useEffect } from "react";
import { usePaywallGate } from "../../../../state/paywallGate";
import { formatNumber, useI18n } from "../../../i18n";
import { askOffer, useOffer, usePriceTag } from "../../account/offer";
import { PLANS, usePlan } from "../../account/plan";
import "./saves.css";

export default function PlanPanel({ used }: { used: number }) {
  const { t } = useI18n(),
    { paid, saves } = usePlan(),
    up = useOffer((o) => o.up),
    price = usePriceTag(),
    // Trava desligada, a temporada 2 abre para todo mundo: a tabela não anuncia um limite que não existe.
    seasons = usePaywallGate(true),
    full = used >= saves,
    count = (n: number) => (Number.isFinite(n) ? formatNumber(n) : t("saves.noLimit"));
  // Sem a barra do jogo, ninguém perguntou ainda se este endereço vende a conta, nem por quanto.
  useEffect(() => void askOffer(), []);
  if (paid) return full ? <p className="saves-full" role="status">{t("saves.full", { limit: saves })}</p> : null;
  return (
    <section className="saves-plan" aria-labelledby="saves-plan">
      <h2 id="saves-plan">{t(full ? "saves.planFull" : "saves.planTitle")}</h2>
      <table>
        <thead>
          <tr><td /><th scope="col">{t("saves.planFree")}</th><th scope="col">{t("account.lifetime")}</th></tr>
        </thead>
        <tbody>
          <tr><th scope="row">{t("saves.planSaves")}</th><td>{count(PLANS.free.saves)}</td><td>{count(PLANS.paid.saves)}</td></tr>
          {seasons && <tr><th scope="row">{t("saves.planSeasons")}</th><td>{count(PLANS.free.seasons)}</td><td>{count(PLANS.paid.seasons)}</td></tr>}
        </tbody>
      </table>
      {up && (
        <>
          <p className="saves-price" data-wait={!price || undefined}><b>{price || "0"}</b> {t("account.once")}</p>
          <a className="fm-cta" href="#entrar/criar">{t("saves.buy")}</a>
          <a className="fm-textlink" href="#entrar">{t("saves.have")}</a>
        </>
      )}
    </section>
  );
}
