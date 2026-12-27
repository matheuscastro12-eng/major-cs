// O dinheiro do atleta: o contrato, o que entra toda semana, o que ele compra e o extrato.
import * as S from "../../engine/solo/soloCareer";
import { formatCurrency, formatNumber, td, useI18n } from "../../i18n";
import { SOLO_PORTAL } from "../clubHref";
import ClubLink from "../ClubLink";
import Fill from "../motion/Fill";
import { Logo } from "../PlayerJerseyPortrait";
import { SoloEffects } from "./SoloReceipts";
import SoloShop from "./SoloShop";
import { receiptText, roleText, salaryText } from "./soloText";
import type { SoloPanel } from "./SoloWeek";
import "../career/overview.css";
import "./solo.css";

/** Linhas do extrato: um mês e meio de vida. */
const LINES = 12;

/** O que entrou e o que saiu, com o que mais a compra mexeu. */
function Statement({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n(),
    rows = (s.receipts ?? []).flatMap((r) => {
      const cash = r.rows.find((x) => x.gauge === "DINHEIRO"),
        by = cash?.from === undefined ? 0 : cash.to - cash.from;
      return by ? [{ r, by }] : [];
    }).slice(0, LINES);
  return (
    <section className="solo-statement" aria-labelledby="solo-statement">
      <h2 id="solo-statement">{t("rp.ui.statement")}</h2>
      {!rows.length && <p>{t("rp.ui.statementNone")}</p>}
      <ul aria-live="polite">
        {rows.map(({ r, by }) => (
          <li key={r.n}>
            <small>{t("rp.ui.weekN", { n: r.week })}</small>
            <span><b>{receiptText(r).title}</b>{r.kind === "COMPRA" && <SoloEffects rows={r.rows.filter((x) => x.gauge !== "DINHEIRO")} points={r.points} />}</span>
            <strong data-out={by < 0 || undefined}>{by < 0 ? "−" : "+"}{formatCurrency(Math.abs(by))}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function SoloMoney({ s, set }: SoloPanel) {
  const { t } = useI18n();
  const mine = S.SOLO_SPONSORS.filter((x) => s.sponsors.includes(x.id)),
    next = S.SOLO_SPONSORS.find((x) => !s.sponsors.includes(x.id)),
    salary = S.soloWeekSalary(s),
    club = S.getSoloClub(s),
    buyout = S.soloBuyout(s);
  return (
    <div className="solo-page">
      <div className="fm-ov-title"><h1>{t("solo.g.money")}</h1></div>
      <section className="solo-deal-strip" aria-label={t("rp.ui.contract")}>
        {s.contract && club ? (
          <>
            <span className="fm-crest"><Logo id={club.id} /></span>
            <div><h2><ClubLink id={club.id} base={SOLO_PORTAL}>{club.name}</ClubLink></h2><p>{t("solo.n.FUNCAO", { name: roleText(s.contract.rolePromise) })}</p></div>
            <dl>
              <div><dt>{t("mkt.col.salary")}</dt><dd>{t("solo.cr.pay", { value: salaryText(s.contract.salaryK) })}</dd></div>
              <div><dt>{t("solo.cr.term")}</dt><dd>{t("rp.ui.months", { n: s.contract.monthsLeft })}</dd></div>
              {buyout && <div><dt>{t("rp.ui.buyout")}</dt><dd>{formatCurrency(buyout.amount)}<small>{t("rp.ui.buyoutWhy")}</small></dd></div>}
            </dl>
          </>
        ) : <p>{t("rp.ui.noContract")}</p>}
      </section>
      <div className="solo-body">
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
      </div>
      <Statement s={s} />
    </div>
  );
}
