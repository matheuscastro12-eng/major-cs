// De onde ele é, quantos anos tem e como começa. O país decide o circuito, quem procura e onde a arquibancada é dele.
import { useState } from "react";
import { regionOfNation } from "../../../data/realTeams";
import * as S from "../../../engine/solo/soloCareer";
import { formatNumber, getLocale, useI18n } from "../../../i18n";
import { countryName } from "../../../i18n/country";
import { REGION, REGIONS } from "../../career/pick/pickText";
import Flag from "../../Flag";
import { salaryText } from "../soloText";
import type { Panel } from "./GamePanel";

export default function OriginPanel({ d, set }: Panel) {
  const { t } = useI18n(),
    [region, see] = useState(() => regionOfNation(d.nationality)),
    [first, ...rest] = S.homeEvents(d.nationality),
    countries = S.SOLO_COUNTRIES.filter((code) => regionOfNation(code) === region).map((code) => ({ code, name: countryName(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, getLocale()));
  return (
    <>
      <div className="cr-pair">
        <fieldset className="cr-pick cr-ages">
          <legend>{t("solo.idade")}</legend>
          {S.SOLO_AGES.map((age) => {
            const { overall, potential } = S.soloStart({ ...d, age });
            return (
              <label key={age}>
                <input type="radio" name="age" checked={d.age === age} onChange={() => set({ ...d, age })} />
                <b>{age}</b>{" "}
                <span>OVR <b>{overall}</b></span>{" "}
                <span>{t("depth.teto")} <b>{potential}</b></span>
              </label>
            );
          })}
        </fieldset>
        <fieldset className="cr-pick cr-starts">
          <legend>{t("solo.cr.begin")}</legend>
          {(["ACADEMIA", "MIX"] as const).map((startPath) => (
            <label key={startPath}>
              <input type="radio" name="start" checked={d.startPath === startPath} onChange={() => set({ ...d, startPath })} />
              <b>{t(`solo.cr.${startPath}`)}</b>{" "}
              <span>{startPath === "MIX" ? t("solo.cr.MIX.fact") : t("solo.cr.ACADEMIA.fact", { salary: salaryText(S.ACADEMY_DEAL.salaryK) })}</span>
            </label>
          ))}
        </fieldset>
      </div>
      <div className="cr-regions" role="group" aria-label={t("solo.pais")}>
        {REGIONS.map((id) => (
          <button type="button" key={id} aria-pressed={region === id} onClick={() => see(id)}>
            <b>{t(REGION[id])}</b> <small>{t("solo.cr.academies", { count: S.soloAcademies(id) })}</small>
          </button>
        ))}
      </div>
      <p className="cr-home">
        <Flag code={d.nationality} />
        <span>
          <b>{!first ? t("solo.cr.away") : rest.length > 1 ? t("solo.cr.homeMore", { events: `${first.name}, ${rest[0].name}`, n: rest.length - 1 }) : t("solo.cr.home", { events: [first, ...rest].map((e) => e.name).join(", ") })}</b>{" "}
          {first ? t("solo.cr.homeLine", { toll: first.toll }) : t("solo.cr.awayLine", { toll: S.STAGE_PRESSURE.MAXIMA })}
        </span>
        {first && <em>+{formatNumber(first.push)}</em>}
      </p>
      <fieldset className="cr-pick cr-nations">
        <legend>{t("solo.pais")}</legend>
        {countries.map(({ code, name }) => (
          <label key={code}>
            <input type="radio" name="nation" checked={d.nationality === code} onChange={() => set({ ...d, nationality: code })} />
            <Flag code={code} /> <span>{name}</span>
          </label>
        ))}
      </fieldset>
    </>
  );
}
