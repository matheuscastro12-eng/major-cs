import { td, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { YearVerdict } from "../../engine/career/types";
import { signed } from "./fmText";
import { weekOf } from "./fmWeek";
import { cash } from "./spotText";
import "./advance.css";
import "./trustNotes.css";

/** O pedido do ano antes da virada: o que falta, até quando, e quanto vale cumprir, cumprir em parte ou falhar. */
export function YearTerms({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const ask = F.yearAsk(s),
    sides = F.yearSides(s),
    { met, inside = 0, startRank } = s.boardroom,
    { vrsRank: rank } = F.getUserClub(s),
    { weeks, until } = F.EARLY_ASK,
    // Quem já começou o ano dentro da posição pedida só tem de segurar.
    early = !met && s.week <= until && (ask.major !== null || startRank > ask.rank!),
    worth = (verdict: YearVerdict) => {
      const { trust, sponsorK } = F.yearTerms(s, verdict);
      return t("board.ano.vale", { trust: trust ? signed(trust) : t("board.nota.igual"), money: cash(sponsorK) });
    };
  return (
    <div className="year-terms">
      <h3>{t("board.ano.title", { season: ask.lastSeason })}</h3>
      {met && <p>{t("board.ano.maior", { week: weekOf(met.abs), ask: td(met.ask) })}</p>}
      <dl className="fm-terms">
        {ask.major && sides.map(({ kind, done }) => (
          <div key={kind}>
            <dt>{kind === "MAJOR" ? "Major" : t("board.ano.posicao")}</dt>
            <dd>
              {kind === "MAJOR" ? t(`board.ano.major.${ask.major!}`) : t("board.ano.top", { asked: ask.rank!, rank })}{" "}
              <b className={done ? "good" : undefined}>{t(done ? "board.ano.feito" : "board.ano.falta")}</b>
            </dd>
          </div>
        ))}
        {(["CUMPRIU", ...(sides.length > 1 ? ["EM_PARTE" as const] : []), "NAO"] as const).map((verdict) => (
          <div key={verdict}>
            <dt>{t(`board.ano.${verdict}`)}</dt>
            <dd>{worth(verdict)}</dd>
          </div>
        ))}
        {early && (
          <div>
            <dt>{t("board.ano.cedo")}</dt>
            <dd>
              {t("board.ano.cedoVale", { weeks, until, trust: signed(F.YEAR_TRUST.early) })}
              {inside > 0 && ` ${t("board.ano.contagem", { inside, weeks })}`}
            </dd>
          </div>
        )}
      </dl>
      <p>{t("board.ano.hoje")}</p>
    </div>
  );
}
