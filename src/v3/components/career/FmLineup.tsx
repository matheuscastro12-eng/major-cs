import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import Portrait from "../PlayerJerseyPortrait";
import { Icon } from "../CsIcons";
import NumberShift from "../motion/NumberShift";
import { chemHref, outName } from "./chem/chemText";
import { FormMark } from "./FormMark";
import { decimal } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import { fmHref } from "./fmRoutes";
import { formSlots } from "./overview";
import { ROLE } from "./roles";

/** Quem precisa de atenção antes do próximo mapa. */
export default function FmLineup({ s, w }: { s: F.FmCareerState; w: FmWeek }) {
  const { t } = useI18n();
  const five = F.orderedStarters(s), today = F.outingToday(s);
  return (
    <section className="fm-ov-lineup" aria-labelledby="fm-lineup-title">
      <div className="fm-ov-head">
        <h2 id="fm-lineup-title">{t("fm.overview.lineup")}</h2>
        <a href="#carreira/elenco">{t("career.elenco")}</a>
      </div>
      <table className="fm-lineup">
        <thead>
          <tr>
            <th scope="col">{t("roster.jogador")}</th>
            <th scope="col" title={t("fm.overview.moraleHelp")}>
              {t("career.moral")}
            </th>
            <th scope="col">{t("roster.forma")}</th>
            <th scope="col">
              <abbr title={t("fm.overview.careerRating")}>Rt</abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {five.map((p) => (
            <tr key={p.id}>
              <th scope="row">
                <a className="fm-lineup-who" href={fmHref("elenco", p.id)}>
                  <Portrait nick={p.nick} playerId={p.id} displayClubId={w.club.id} clubs={s.clubs} size="sm" />
                  <b>{p.nick}</b>
                  <small><Icon name={p.role} size={13} />{td(ROLE[p.role])}</small>
                </a>
              </th>
              <td>
                <a
                  className="fm-lineup-morale"
                  href={fmHref("vestiario", p.id)}
                  data-low={p.morale < 45 || undefined}
                  aria-label={t("fm.overview.moraleOf", { nick: p.nick, value: Math.round(p.morale) })}
                >
                  <b>{Math.round(p.morale)}</b>
                  <progress max={100} value={p.morale} aria-hidden="true" />
                  {p.morale < 45 && <small>{t("fm.overview.low")}</small>}
                </a>
              </td>
              <td>
                <span className="fm-formline">
                  {formSlots(p.form).map((r, i) => (
                    <FormMark key={i} r={r} />
                  ))}
                </span>
              </td>
              <td className="fm-lineup-rating">
                {Number.isFinite(p.stats.rating) ? decimal(p.stats.rating, 2) : "—"}
              </td>
            </tr>
          ))}
          {Array.from({ length: Math.max(0, 5 - five.length) }, (_, i) => (
            <tr key={"vaga" + i}>
              <th scope="row" colSpan={4}>
                <a className="fm-lineup-who" data-vacant href="#carreira/elenco">
                  <span aria-hidden="true" />
                  <b>{t("fm.overview.vacancy")}</b>
                </a>
              </th>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="fm-lineup-sum">
        {(
          [
            ["moral", t("career.moral"), w.morale, w.morale < 45],
            ["fadiga", t("roster.fadiga"), w.fatigue, w.fatigue > 65],
            ["quimica", t("career.quimica"), s.chemistry, false],
          ] as const
        ).map(([id, label, value, bad]) => (
          <div key={id}>
            <dt>{id === "quimica" ? <a href={chemHref}>{today ? t("chem.today", { what: outName(today.what) }) : label}</a> : label}</dt>
            <dd className={bad ? "bad" : ""}>
              <NumberShift value={Math.round(value)} memory={`${w.club.id}:${id}`} good={id === "fadiga" ? "down" : "up"} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
