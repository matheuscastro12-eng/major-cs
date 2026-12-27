// O que falta para usar um benefício, no lugar em que ele aparece: o que a conta dá, o preço e o caminho.
import { useEffect } from "react";
import { trackPaywallCta, trackPaywallView } from "../../../state/track";
import { Cost, PromoNote } from "./Price";
import "./perks.css";

export default function PerkOffer({ src, text, act, onLeave }: { /** Para a medição. */ src: string; text: string; act: string; /** Antes de sair para a compra. */ onLeave?: () => void }) {
  useEffect(() => trackPaywallView(src), [src]);
  return (
    <div className="perk-offer">
      <p>{text}</p>
      <a className="fm-cta" href="#entrar/criar" onClick={() => { trackPaywallCta(src); onLeave?.(); }}>{act}</a>
      <div><Cost className="perk-price" /><PromoNote /></div>
    </div>
  );
}
