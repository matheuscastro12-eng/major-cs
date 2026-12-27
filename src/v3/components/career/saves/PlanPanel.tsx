// O que o plano guarda, em números, e como guardar mais.
import { useEffect } from "react";
import { usePaywallGate } from "../../../../state/paywallGate";
import { formatNumber, useI18n } from "../../../i18n";
import { trackPaywallCta, trackPaywallView } from "../../../../state/track";
import { askOffer, useOffer } from "../../account/offer";
import { PLANS, usePlan } from "../../account/plan";
import SupporterCard from "../../account/SupporterCard";
import { Cost, PromoNote } from "../../account/Price";
import "./saves.css";

export default function PlanPanel({ used }: { used: number }) {
  const { t } = useI18n(),
    { paid, saves } = usePlan(),
    up = useOffer((o) => o.up),
    // Trava desligada, a carreira segue para todo mundo: a tabela não anuncia um limite que não existe.
    cups = usePaywallGate(true),
    full = used >= saves,
    count = (n: number) => (Number.isFinite(n) ? formatNumber(n) : t("saves.noLimit"));
  // Sem a barra do jogo, ninguém perguntou ainda se este endereço vende a conta, nem por quanto.
  useEffect(() => void askOffer(), []);
  useEffect(() => {
    if (up && !paid) trackPaywallView("v3-carreiras");
  }, [up, paid]);
  if (paid)
    return (
      <div className="saves-side">
        {full && <p className="saves-full" role="status">{t("saves.full", { limit: saves })}</p>}
        <SupporterCard />
      </div>
    );
  return (
    <section className="saves-plan" aria-labelledby="saves-plan">
      <h2 id="saves-plan">{t(full ? "saves.planFull" : "saves.planTitle")}</h2>
      <table>
        <thead>
          <tr><td /><th scope="col">{t("saves.planFree")}</th><th scope="col">{t("account.lifetime")}</th></tr>
        </thead>
        <tbody>
          <tr><th scope="row">{t("saves.planSaves")}</th><td>{count(PLANS.free.saves)}</td><td>{count(PLANS.paid.saves)}</td></tr>
          {cups && <tr><th scope="row">{t("saves.planSeasons")}</th><td>{count(PLANS.free.cups)}</td><td>{count(PLANS.paid.cups)}</td></tr>}
          <tr><th scope="row">{t("perk.sync")}</th><td>{t("perk.no")}</td><td>{t("perk.yes")}</td></tr>
          <tr><th scope="row">{t("perk.compare")}</th><td>{t("perk.no")}</td><td>{t("perk.yes")}</td></tr>
          <tr><th scope="row">{t("look.title")}</th><td>{t("perk.no")}</td><td>{t("perk.yes")}</td></tr>
          <tr><th scope="row">{t("hist.whole")}</th><td>{t("perk.no")}</td><td>{t("perk.yes")}</td></tr>
        </tbody>
      </table>
      {up && (
        <>
          <div className="saves-price"><Cost className="perk-price" /><PromoNote /></div>
          <a className="fm-cta" href="#entrar/criar" onClick={() => trackPaywallCta("v3-carreiras")}>{t("saves.buy")}</a>
          <a className="fm-textlink" href="#entrar">{t("saves.have")}</a>
        </>
      )}
    </section>
  );
}
