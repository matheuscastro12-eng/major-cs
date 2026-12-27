// O preço e o que ele quer dizer, igual na trava e na compra: uma vez só, sem mensalidade, no Pix ou no cartão.
import { useI18n } from "../../i18n";
import { usePriceTag } from "./offer";

export default function Price() {
  const { t } = useI18n(),
    price = usePriceTag();
  return (
    <div className="enter-cost">
      <p className="enter-price" data-wait={!price || undefined}>
        <b>{price || "0"}</b> {t("account.once")}
      </p>
      <p>{t("account.noFee")}</p>
    </div>
  );
}
