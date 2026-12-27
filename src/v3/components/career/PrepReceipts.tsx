import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import type { FmPrepReceipt } from "../../engine/career/fmCareer";
import { TallyPips } from "../MatchCauses";
import { cardName, decidedText, pp, whenText } from "./prepText";
import "./prep.css";

/** Fichas à vista: as que mais mexeram no jogo. O resto fica recolhido. */
const TOP = 3;

function Receipt({ s, r }: { s: F.FmCareerState; r: FmPrepReceipt }) {
  const { t } = useI18n();
  const verdict = F.receiptVerdict(r),
    day = decidedText(s, r.day);
  return (
    <li data-verdict={verdict}>
      <b>{r.total ? <>{r.won}<small>/{r.total}</small></> : "–"}</b>
      <span>
        <strong>{cardName(r)}</strong>
        <small>
          {pp(r.pp)} {whenText(r)}
          {day && ` · ${day}`}
        </small>
      </span>
      <em>{t(`prep.fired.${verdict}`)}</em>
      {r.total > 0 && <TallyPips won={r.won} total={r.total} />}
    </li>
  );
}

/** O que cada preparo rendeu: quantos rounds pegou, quantos o time ganhou neles e quando foi decidido. */
export default function PrepReceipts({ s, list, week }: { s: F.FmCareerState; list: FmPrepReceipt[] | undefined; week?: boolean }) {
  const { t } = useI18n();
  if (!list?.length) return null;
  const rest = list.slice(TOP);
  return (
    <section className="prep prep-fired">
      <h3>{t(week ? "prep.fired.week" : "prep.fired.title")}</h3>
      <p>{t("prep.fired.unit")}</p>
      <ul className="prep-list">
        {list.slice(0, TOP).map((r) => <Receipt key={r.id + r.label} s={s} r={r} />)}
      </ul>
      {!week && rest.length > 0 && (
        <details className="prep-more">
          <summary>{t("prep.more", { n: rest.length })}</summary>
          <ul className="prep-list">
            {rest.map((r) => <Receipt key={r.id + r.label} s={s} r={r} />)}
          </ul>
        </details>
      )}
    </section>
  );
}
