// O dinheiro do atleta: o que ele compra e o que entra toda semana.
import * as S from "../../engine/solo/soloCareer";
import { formatCurrency, formatNumber, td, useI18n } from "../../i18n";
import Fill from "../motion/Fill";
import SoloReceipts from "./SoloReceipts";
import SoloShop from "./SoloShop";
import type { SoloPanel } from "./SoloWeek";
import "./solo.css";

export default function SoloMoney({ s, set }: SoloPanel) {
  const { t } = useI18n();
  const mine = S.SOLO_SPONSORS.filter((x) => s.sponsors.includes(x.id)),
    next = S.SOLO_SPONSORS.find((x) => !s.sponsors.includes(x.id)),
    salary = S.soloWeekSalary(s);
  return (
    <div className="solo-money">
      <SoloShop s={s} set={set} />
      <section className="solo-income">
        <h2>{t("solo.mn.week")} <b>{formatCurrency(salary + mine.reduce((sum, x) => sum + x.weeklyIncome, 0))}</b></h2>
        <ul>
          <li><span>{t("mkt.col.salary")}</span> <b>{formatCurrency(salary)}</b></li>
          {mine.map((x) => <li key={x.id}><span>{td(x.name)}</span> <b>{formatCurrency(x.weeklyIncome)}</b></li>)}
          {next && (
            <li data-next>
              <span>{t("solo.mn.sponsor", { name: td(next.name), n: formatNumber(next.minFollowers) })}</span> <b>{formatCurrency(next.weeklyIncome)}</b>
              <Fill value={s.followers} max={next.minFollowers} label={t("solo.mn.followers", { n: formatNumber(s.followers), of: formatNumber(next.minFollowers) })} />
            </li>
          )}
        </ul>
      </section>
      <SoloReceipts s={s} list={(s.receipts ?? []).filter((r) => r.kind === "COMPRA")} />
    </div>
  );
}
