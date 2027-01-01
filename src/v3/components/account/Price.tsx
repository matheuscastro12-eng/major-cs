// O preço e o que ele quer dizer, igual em todo lugar que vende a conta: uma vez só, sem mensalidade. Na promoção, o preço cheio
// vem riscado do lado e a linha de baixo diz até quando.
import { useI18n } from "../../i18n";
import { usePriceTag, usePromo } from "./offer";
import { usePix } from "./pix";
import "./perks.css";

/** O preço cheio, riscado. Sem promoção, nada. */
export function Was() {
  const { t } = useI18n(),
    promo = usePromo();
  return promo && <><span className="fm-sr">{t("promo.was")} </span><s className="price-was">{promo.full}</s>{" "}</>;
}
/** O preço numa linha. Vazio enquanto o servidor não responde, sem empurrar o que vem depois. */
export function Cost({ className }: { className: string }) {
  const { t } = useI18n(),
    price = usePriceTag();
  return <p className={className} data-wait={!price || undefined}><Was /><b>{price || "0"}</b> <span>{t("account.once")}</span></p>;
}
/** Por que está mais barato, até quando, e para quanto volta. */
export function PromoNote() {
  const { t } = useI18n(),
    promo = usePromo();
  return promo && <p className="promo-note">{t("promo.note", { until: promo.until, price: promo.full })}</p>;
}

export default function Price() {
  const { t } = useI18n(),
    pix = usePix();
  return (
    <div className="enter-cost">
      <Cost className="enter-price" />
      <PromoNote />
      <p>{t(pix ? "account.noFee" : "account.noFeeCard")}</p>
    </div>
  );
}
