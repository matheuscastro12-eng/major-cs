// O que falta para usar um benefício, no lugar em que ele aparece: o que a conta dá, o preço e o caminho.
import { useEffect } from "react";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import { useI18n } from "../../i18n";
import "./perks.css";

export default function PerkOffer({ src, text, price, act, onLeave }: { /** Para a medição. */ src: string; text: string; price: string; act: string; /** Antes de sair para a compra. */ onLeave?: () => void }) {
  const { t } = useI18n();
  useEffect(() => trackPaywallView(src), [src]);
  return (
    <div className="perk-offer">
      <p>{text}</p>
      <a className="fm-cta" href="#entrar/criar" onClick={() => { setCheckoutSrc(src); onLeave?.(); }}>{act}</a>
      <p className="perk-price" data-wait={!price || undefined}><b>{price || "0"}</b> {t("account.once")}</p>
    </div>
  );
}
