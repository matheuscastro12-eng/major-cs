// Depois de um título ou de um Major, para quem ainda não tem a conta: a campanha que acabou de acontecer é o que ela guarda.
// Só um convite embaixo da campanha: a carreira segue do mesmo jeito.
import { useEffect } from "react";
import { useAccount } from "../../../state/account";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import { useI18n } from "../../i18n";
import { askOffer, useOffer, usePriceTag } from "./offer";

export default function KeepRun({ club, moment }: { club: string; moment: "titulo" | "major" }) {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = usePriceTag(),
    offers = !!up && ready && !account?.paid && !!price;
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
        <p>{t("account.keepRunText", { club })}</p>
      </div>
      <a href="#entrar/criar" onClick={() => setCheckoutSrc("v3-campanha")}>{t("account.keep")}</a>
      <p><b>{price}</b> {t("account.once")}</p>
    </section>
  );
}
