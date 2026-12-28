// A janela entre um campeonato grátis e o outro: quantos ainda restam, o que a conta libera e quanto custa hoje. Fechar é seguir jogando.
import { useEffect, useRef } from "react";
import { trackPaywallCta, trackPaywallView } from "../../../state/track";
import { useI18n } from "../../i18n";
import { afterExit } from "../motion/afterExit";
import { leftKey } from "./cupBreak";
import type { CupBreak } from "./cupBreak";
import { PLANS } from "./plan";
import { Cost, PromoNote } from "./Price";
import { usePriceTag } from "./offer";
import "./perks.css";

const SRC = "v3-entre-campeonatos";

export default function CupBreakDialog({ at, club, done }: { at: CupBreak; club: string; /** Fechou, ou foi comprar. */ done: () => void }) {
  const { t, locale } = useI18n(),
    price = usePriceTag(),
    sheet = useRef<HTMLDialogElement>(null),
    { played, left } = at,
    total = PLANS.free.cups,
    moment = `restam-${left}`;
  useEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal();
    trackPaywallView(SRC, { moment });
  }, [moment]);
  return (
    <dialog ref={sheet} className="sheet cup-break" aria-labelledby="cup-break" onClose={afterExit(done)}>
      <p className="offer-free">
        <span aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} data-done={i < played || undefined} />)}</span>
        {t("account.freeCups", { n: played, total })}
      </p>
      <h2 id="cup-break">{t(leftKey(locale, left), { n: left })}</h2>
      <p>{t("account.keepRunText", { club })}</p>
      <Cost className="perk-price" />
      <PromoNote />
      <div className="cup-break-acts">
        <a className="fm-cta" href="#entrar/criar" onClick={() => { trackPaywallCta(SRC, moment); done(); }}>{t("gate.buy", { price })}</a>
        <button type="button" onClick={() => sheet.current?.close()}>{t("offer.keepFree")}</button>
      </div>
    </dialog>
  );
}
