// No fim de um campeonato, para quem ainda não tem a conta: a campanha que acabou de acontecer é o que ela guarda, e quantos ainda
// são grátis.
// Só um convite embaixo da campanha: a carreira segue do mesmo jeito.
import { useEffect, useRef } from "react";
import { useAccount } from "../../../state/account";
import { trackPaywallCta, trackPaywallView } from "../../../state/track";
import { usePaywallGate } from "../../../state/paywallGate";
import { useI18n } from "../../i18n";
import { askOffer, useOffer, usePriceTag } from "./offer";
import { useMoment } from "./moments";
import { PLANS } from "./plan";
import { Cost, PromoNote } from "./Price";
import { useSeen } from "./useSeen";

export default function KeepRun({ id, club, moment, played }: { /** Qual campanha. */ id: string; club: string; moment: "titulo" | "major" | "campeonato"; /** Campeonatos que a carreira já jogou até o fim. */ played: number }) {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = usePriceTag(),
    gated = usePaywallGate(true),
    // Sem a trava, só as campanhas que ninguém quer perder pedem a conta.
    offers = !!up && ready && !account?.paid && !!price && (gated || moment !== "campeonato"),
    card = useRef<HTMLElement>(null),
    seen = useSeen(card, offers);
  // Esta tela ocupa a página inteira: a porta da conta, que costuma perguntar, não está nela.
  useEffect(() => void askOffer(), []);
  // Aqui o convite sempre fala, e o próximo momento da carreira fica quieto.
  useMoment({ key: `fim-${id}`, always: true }, "", offers);
  useEffect(() => {
    if (seen) trackPaywallView("v3-campanha", { moment });
  }, [seen, moment]);
  if (!offers) return null;
  return (
    <section className="run-keep" ref={card} aria-labelledby="run-keep">
      <div>
        <h3 id="run-keep">{t("perk.buyTitle")}</h3>
        {gated && <p><b>{t("account.freeCups", { n: Math.min(played, PLANS.free.cups), total: PLANS.free.cups })}</b></p>}
        <p>{t("account.keepRunText", { club })} {t("perk.also")}</p>
      </div>
      <a href="#entrar/criar" onClick={() => trackPaywallCta("v3-campanha", moment)}>{t("saves.buy")}</a>
      <div><Cost className="run-price" /><PromoNote /></div>
    </section>
  );
}
