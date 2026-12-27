// No fim de um campeonato, para quem ainda não tem a conta: a campanha que acabou de acontecer é o que ela guarda, e quantos ainda
// são grátis.
// Só um convite embaixo da campanha: a carreira segue do mesmo jeito.
import { useEffect } from "react";
import { useAccount } from "../../../state/account";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import { usePaywallGate } from "../../../state/paywallGate";
import { useI18n } from "../../i18n";
import { askOffer, useOffer, usePriceTag } from "./offer";
import { PLANS } from "./plan";

export default function KeepRun({ club, moment, played }: { club: string; moment: "titulo" | "major" | "campeonato"; /** Campeonatos que a carreira já jogou até o fim. */ played: number }) {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = usePriceTag(),
    gated = usePaywallGate(true),
    // Sem a trava, só as campanhas que ninguém quer perder pedem a conta.
    offers = !!up && ready && !account?.paid && !!price && (gated || moment !== "campeonato");
  // Esta tela ocupa a página inteira: a porta da conta, que costuma perguntar, não está nela.
  useEffect(() => void askOffer(), []);
  useEffect(() => {
    if (offers) trackPaywallView("v3-campanha", { moment });
  }, [offers, moment]);
  if (!offers) return null;
  return (
    <section className="run-keep" aria-labelledby="run-keep">
      <div>
        <h3 id="run-keep">{t(moment === "titulo" ? "account.keepTrophy" : "account.keepRun")}</h3>
        {gated && <p><b>{t("account.freeCups", { n: Math.min(played, PLANS.free.cups), total: PLANS.free.cups })}</b></p>}
        <p>{t("account.keepRunText", { club })}</p>
      </div>
      <a href="#entrar/criar" onClick={() => setCheckoutSrc("v3-campanha")}>{t("account.keep")}</a>
      <p><b>{price}</b> {t("account.once")}</p>
    </section>
  );
}
