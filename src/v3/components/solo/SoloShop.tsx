// O dinheiro do atleta: quatro compras, com o que cada uma faz e por quanto tempo.
import { formatCurrency, td, useI18n } from "../../i18n";
import * as S from "../../engine/solo/soloCareer";
import NumberShift from "../motion/NumberShift";
import { ChoiceHead, SoloEffects } from "./SoloReceipts";

export default function SoloShop({ s, set }: { s: S.SoloCareerState; set: (s: S.SoloCareerState) => void }) {
  const { t } = useI18n();
  /** O preço, quanto falta ou quando dá para comprar de novo. */
  const status = (id: S.SoloBuyId): string => {
    const wait = S.soloBuyWait(s, id),
      price = S.soloBuyPrice(s, id);
    if (wait === null) return t("solo.buy.owned");
    if (wait) return id === "EQUIPAMENTO" ? t(wait === 1 ? "solo.buy.onOne" : "solo.buy.on", { n: wait }) : t(wait === 1 ? "solo.buy.waitOne" : "solo.buy.wait", { n: wait });
    return price > s.wealth ? t("solo.buy.missing", { price: formatCurrency(price), missing: formatCurrency(price - s.wealth) }) : formatCurrency(price);
  };
  return (
    <section className="routine solo-shop">
      <h2>{t("solo.buy.title")}{" "}<b><NumberShift value={s.wealth} format={(n) => formatCurrency(Math.round(n))} place="below" /></b></h2>
      <div className="choices">
        {(Object.keys(S.SOLO_BUYS) as S.SoloBuyId[]).map((id) => {
          const bought = S.soloBuyWait(s, id) !== 0,
            { rows, points } = S.previewSoloBuy(s, id);
          return (
            <button key={id} className={bought ? "on" : ""} disabled={!S.canBuySolo(s, id)} onClick={() => set(S.buySolo(s, id))}>
              <ChoiceHead label={td(S.SOLO_BUYS[id].label)} points={bought ? 0 : points} />
              <small>{td(S.SOLO_BUYS[id].description)}</small>
              {!bought && <SoloEffects rows={rows} />}
              <strong className="solo-price">{status(id)}</strong>
            </button>
          );
        })}
      </div>
    </section>
  );
}
