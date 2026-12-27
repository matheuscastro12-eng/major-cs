// O convite para a conta vitalícia dentro da carreira de quem joga de graça: quantos campeonatos grátis já foram, o que a conta
// abre e quanto custa. O botão diz que é compra. No menu ele fica sempre; na Visão Geral, "Depois" guarda até a outra semana.
import { useEffect, useRef, useState } from "react";
import { useAccount } from "../../../state/account";
import { usePaywallGate } from "../../../state/paywallGate";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { cupsPlayed } from "./gate";
import { askOffer, useOffer, usePriceTag } from "./offer";
import { PLANS } from "./plan";
import "./perks.css";

const LATER = "rtm-v3-oferta-depois";
function store(week: string) {
  try {
    localStorage.setItem(LATER, week);
  } catch {
    // Sem armazenamento, o convite volta na próxima visita.
  }
}
function putOff(): string | null {
  try {
    return localStorage.getItem(LATER);
  } catch {
    return null;
  }
}

/** O preço, para quem pode comprar agora e tem limite; null para todo mundo mais. */
function useSale(): string | null {
  const { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = usePriceTag(),
    gated = usePaywallGate(true);
  useEffect(() => void askOffer(), []);
  return up && ready && gated && !account?.paid && price ? price : null;
}
function useSeen(src: string, on: boolean) {
  useEffect(() => {
    if (on) trackPaywallView(src);
  }, [src, on]);
}
/** Os campeonatos grátis, um traço para cada: cheio é o que já foi jogado. */
function Free({ s, bars }: { s: F.FmCareerState; /** Só os traços: a frase fica para quem ouve a tela. */ bars?: boolean }) {
  const { t } = useI18n(),
    total = PLANS.free.cups,
    n = Math.min(cupsPlayed(s).length, total);
  return (
    <span className="offer-free">
      <span aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} data-done={i < n || undefined} />)}</span>
      {bars ? <span className="fm-sr">{t("account.freeCups", { n, total })}</span> : t("account.freeCups", { n, total })}
    </span>
  );
}

/** No pé do menu, em todas as telas da carreira. */
export function OfferPlate({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    price = useSale(),
    plate = useRef<HTMLAnchorElement>(null);
  // No celular o menu mora na gaveta fechada: placa que ninguém viu não conta como vista.
  useEffect(() => {
    if (price && plate.current?.offsetParent) trackPaywallView("v3-menu");
  }, [price]);
  if (!price) return null;
  return (
    <a className="offer-plate" ref={plate} title={t("perk.buyTitle")} href="#entrar/criar" onClick={() => setCheckoutSrc("v3-menu")}>
      <Free s={s} bars />
      <span className="offer-go"><b>{t("offer.menu")}</b> <strong>{price}</strong></span>
    </a>
  );
}

export default function OfferCard({ s, src }: { s: F.FmCareerState; src: "v3-visao" | "v3-resultado" }) {
  const { t } = useI18n(),
    price = useSale(),
    week = `${F.getUserClub(s).id}-${s.season}-${s.week}`,
    home = src === "v3-visao",
    [later, wait] = useState(putOff),
    shows = !!price && !(home && later === week);
  useSeen(src, shows);
  if (!shows) return null;
  return (
    <section className="offer-card" aria-labelledby={src}>
      <div>
        <h2 id={src}>{t("perk.buyTitle")}</h2>
        <Free s={s} />
        <p>{t("account.keepRunText", { club: F.getUserClub(s).name })} {t("perk.also")}</p>
      </div>
      <p className="perk-price"><b>{price}</b> {t("account.once")}</p>
      <div className="offer-acts">
        <a className="fm-cta" href="#entrar/criar" onClick={() => setCheckoutSrc(src)}>{t("saves.buy")}</a>
        {home && <button type="button" className="fm-textlink" onClick={() => { store(week); wait(week); }}>{t("account.later")}</button>}
      </div>
    </section>
  );
}
