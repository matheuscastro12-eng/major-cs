import { useId } from "react";
import type { CSSProperties } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { placeName } from "../base/baseText";
import { cash } from "../spotText";
import { ORG_COLORS, tagFrom } from "./pickText";
import type { Org } from "./pickText";

/** Nome, sigla e cor da organização da pessoa. A ficha em volta mostra com o que ela começa enquanto preenche. */
export default function OwnOrg({ s, org, onChange, onCreate, id }: { /** A carreira que vai começar: é ela que diz os preços. null: a jornada brasileira começa no Brasil. */ s: F.FmCareerState | null; org: Org; onChange: (org: Org) => void; onCreate: () => void; /** O comando do rodapé envia por aqui. */ id: string }) {
  const { t } = useI18n(),
    note = useId();
  return (
    <form className="pick-org" id={id} aria-describedby={note} onSubmit={(e) => { e.preventDefault(); if (org.name.trim()) onCreate(); }}>
      <label>
        {t("career.org.name")}
        <input required name="org" maxLength={24} autoComplete="off" value={org.name} onChange={(e) => onChange({ ...org, name: e.target.value })} />
      </label>
      <label>
        {t("career.org.tag")}
        <input name="tag" maxLength={5} autoComplete="off" placeholder={tagFrom(org.name)} value={org.tag} onChange={(e) => onChange({ ...org, tag: e.target.value.toUpperCase() })} />
      </label>
      <fieldset>
        <legend>{t("career.org.color")}</legend>
        {ORG_COLORS.map(([hex, label]) => (
          <label key={hex} style={{ "--ink": hex } as CSSProperties}>
            <input type="radio" name="swatch" aria-label={t(label)} checked={org.color === hex} onChange={() => onChange({ ...org, color: hex })} />
          </label>
        ))}
        <input type="color" aria-label={t("career.org.other")} title={t("career.org.other")} value={org.color} onChange={(e) => onChange({ ...org, color: e.target.value })} />
      </fieldset>
      {s && (
        <label className="pick-base">
          {t("sede.org")}
          <select name="sede" value={org.base} onChange={(e) => onChange({ ...org, base: e.target.value as F.BasePlace })}>
            <option value="HOME">{t("sede.orgHome", { country: placeName(s, "HOME") })}</option>
            {F.CITIES.filter((c) => c.region !== F.getUserClub(s).region).map((c) => (
              <option key={c.id} value={c.id}>{t("sede.orgCity", { city: placeName(s, c.id), cost: cash(F.moveCostK(s, c.id)), rent: cash(F.rentAt(s, c.id)) })}</option>
            ))}
          </select>
          {org.base !== "HOME" && <small>{t("sede.orgCity", { city: placeName(s, org.base), cost: cash(F.moveCostK(s, org.base)), rent: cash(F.rentAt(s, org.base)) })}. {t("sede.orgNote", { week: F.MOVE_WAIT + 1 })}</small>}
        </label>
      )}
      <fieldset className="pick-how">
        <legend>{t("career.org.how")}</legend>
        {([[false, "career.org.ready"], [true, "career.org.empty"]] as const).map(([empty, label]) => (
          <button type="button" key={label} aria-pressed={org.empty === empty} onClick={() => onChange({ ...org, empty })}>{t(label)}</button>
        ))}
      </fieldset>
      <p id={note}>{t(org.empty ? "career.org.emptyStart" : "career.org.start")} {t("career.org.fixed")}</p>
    </form>
  );
}
