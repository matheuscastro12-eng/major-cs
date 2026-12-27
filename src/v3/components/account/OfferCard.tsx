// O convite para a conta vitalícia dentro da carreira de quem joga de graça: quantos campeonatos grátis já foram, o que a conta
// abre e quanto custa. O selo fica sempre à vista; o card só aparece nos momentos de moments.ts, e "Depois" o cala até a outra semana.
import { useEffect, useRef, useState } from "react";
import { useAccount } from "../../../state/account";
import { usePaywallGate } from "../../../state/paywallGate";
import { trackPaywallCta, trackPaywallView } from "../../../state/track";
import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { bigWin } from "../invite/bigWin";
import { cupsPlayed } from "./gate";
import Gives from "./Gives";
import { putOff, useMoment } from "./moments";
import { askOffer, useOffer, usePriceTag } from "./offer";
import { PLANS } from "./plan";
import { Cost, PromoNote, Was } from "./Price";
import { milestone } from "./milestone";
import { useSeen } from "./useSeen";
import "./perks.css";

/** O preço, para quem pode comprar agora; null para quem já pagou ou está num endereço que não vende a conta. */
function useBuyer(): string | null {
  const { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = usePriceTag();
  useEffect(() => void askOffer(), []);
  return up && ready && !account?.paid && price ? price : null;
}
/** O mesmo, só onde os campeonatos grátis acabam. */
function useSale(): string | null {
  const price = useBuyer(),
    gated = usePaywallGate(true);
  return gated ? price : null;
}
const weekOf = (s: F.FmCareerState) => `${F.getUserClub(s).id}-${s.season}-${s.week}`;

/**
 * Quantos campeonatos grátis já foram, um traço para cada, e a compra a um toque. No pé do menu em todas as telas; onde o menu
 * vira trilho ou gaveta, no alto da Visão Geral.
 */
export function OfferPlate({ s, chip }: { s: F.FmCareerState; chip?: boolean }) {
  const { t } = useI18n(),
    price = useSale(),
    src = chip ? "v3-selo" : "v3-menu",
    total = PLANS.free.cups,
    n = Math.min(cupsPlayed(s).length, total),
    plate = useRef<HTMLAnchorElement>(null),
    // Os dois existem ao mesmo tempo, e a folha de estilo mostra um.
    seen = useSeen(plate, !!price);
  useEffect(() => {
    if (seen) trackPaywallView(src);
  }, [seen, src]);
  if (!price) return null;
  return (
    <a className={chip ? "offer-chip" : "offer-plate"} ref={plate} href="#entrar/criar" onClick={() => trackPaywallCta(src)}>
      <span className="offer-free">
        <span aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} data-done={i < n || undefined} />)}</span>
        {t("offer.free", { n, total })}
      </span>
      <span className="offer-go"><b>{t("offer.open")}</b> {!chip && <span><Was /><strong>{price}</strong></span>}</span>
    </a>
  );
}

export default function OfferCard({ s, src }: { s: F.FmCareerState; src: "v3-visao" | "v3-resultado" }) {
  const { t } = useI18n(),
    price = useSale(),
    club = F.getUserClub(s).name,
    week = weekOf(s),
    last = s.matchHistory[0],
    won = src === "v3-resultado" ? milestone(s) : null,
    // Antes do primeiro jogo não há o que continuar. Campeonato que acabou fala no balanço, e a vitória grande já tem o pedido de apoio.
    quiet = !last || !!F.cupWaits(s) || (src === "v3-visao" && !!bigWin(s)),
    card = useRef<HTMLElement>(null),
    [on, put] = useState(false),
    seen = useSeen(card, on),
    shows = useMoment(quiet ? null : { key: src === "v3-visao" ? `semana-${week}` : `jogo-${last.id}`, big: !!won }, week, !!price, seen);
  if (shows !== on) put(shows);
  useEffect(() => {
    if (seen) trackPaywallView(src, { moment: won ?? "semana" });
  }, [src, seen, won]);
  if (!shows) return null;
  return (
    <section className="offer-card" ref={card} aria-labelledby={src}>
      <div>
        <h2 id={src}>{won ? t(won === "vitoria" ? "offer.firstWin" : "offer.phase", { club }) : t("perk.buyTitle")}</h2>
        <p>{t("offer.text", { club, n: PLANS.free.cups })}</p>
        <Gives short />
      </div>
      <div className="offer-buy">
        <Cost className="perk-price" />
        <PromoNote />
        <a className="fm-cta" href="#entrar/criar" onClick={() => trackPaywallCta(src, won ?? "semana")}>{t("saves.buy")}</a>
        <button type="button" className="fm-textlink" onClick={() => putOff(week)}>{t("account.later")}</button>
      </div>
    </section>
  );
}

/** Do lado de "salva neste navegador": o caminho para continuar em outro aparelho. */
export function CloudLink() {
  const { t } = useI18n(),
    price = useBuyer();
  useEffect(() => {
    if (price) trackPaywallView("v3-nuvem");
  }, [price]);
  return price && <a href="#entrar/criar" onClick={() => trackPaywallCta("v3-nuvem")}>{t("offer.cloud")}</a>;
}
