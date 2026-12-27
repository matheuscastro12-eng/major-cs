import { useMemo } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { Logo } from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { moneyRange } from "../market/marketText";
import { lineBlockText } from "./lineText";
import "../market/market.css";

/** As lines que o caixa de hoje alcança, com o caminho para olhar qualquer outra. Serve ao Mercado e a quem ainda monta o time. */
export function LineShortcut({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    list = useMemo(() => F.linesInReach(s), [s]),
    gate = F.lineGate(s);
  // A conversa aberta já aparece em "Em andamento".
  if (gate === "OUTRA_ABERTA") return null;
  return (
    <div className="mkt-block">
      <h2>{t("line.mkt")}</h2>
      <p className="fm-note">{gate ? lineBlockText(s, "", [], gate) : t(list.length ? "line.mkt.note" : "line.mkt.none")}</p>
      {list.length > 0 && (
        <ul className="mkt-lines">
          {list.map(({ club, quote, bond }) => (
            <li key={club.id}>
              <span className="mkt-line-crest"><Logo id={club.id} clubs={s.clubs} /></span>
              <span><b>{club.name}</b><small>VRS #{club.vrsRank}</small><small>{t("line.mkt.chem", { whole: bond.whole, solo: bond.solo })}</small></span>
              <b>{moneyRange(quote.range)}</b>
              <a className="fm-choice" href={fmHref("mercado", club.id)}>{t("line.mkt.see")}</a>
            </li>
          ))}
        </ul>
      )}
      <a className="fm-goto" href={fmHref("hltv", "times")}>{t("line.mkt.find")} →</a>
    </div>
  );
}
