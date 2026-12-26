// Função e estilo: o que cada um muda na partida, em número, antes de escolher.
import type { CSSProperties } from "react";
import { PLAYER_ROLES, regionOfNation } from "../../../data/realTeams";
import * as S from "../../../engine/solo/soloCareer";
import { formatDecimal, formatPercent, td, useI18n } from "../../../i18n";
import type { PlayerAttributes } from "../../../types";
import { REGION } from "../../career/pick/pickText";
import { ROLE } from "../../career/roles";
import { Icon } from "../../CsIcons";
import { Logo } from "../../PlayerJerseyPortrait";
import { skillName } from "../soloText";
import { STYLES, topBoosts, withRole, withStyle } from "./draft";
import type { Draft } from "./draft";

export type Panel = { d: Draft; set: (d: Draft) => void };

export default function GamePanel({ d, set }: Panel) {
  const { t } = useI18n(),
    { attributes, added } = S.soloStart(d),
    plain = attributes.map((v, i) => v - added[i]) as PlayerAttributes,
    role = td(ROLE[d.role]);
  return (
    <>
      <fieldset className="cr-pick cr-roles">
        <legend>{t("solo.funcao")}</legend>
        {PLAYER_ROLES.map((id) => (
          <label key={id}>
            <input type="radio" name="role" checked={d.role === id} onChange={() => set(withRole(d, id))} />
            <Icon name={id} size={26} />
            <b>{td(ROLE[id])}</b>{" "}
            <span>OVR <b>{S.soloStart(withRole(d, id)).overall}</b></span>
          </label>
        ))}
      </fieldset>
      <p className="cr-say">{t(`solo.cr.${d.role}`)}</p>
      <div className="cr-what">
        <table>
          <caption>{t("solo.cr.match")}</caption>
          <thead><tr><td /><th scope="col">{t("solo.cr.perMap")}</th><th scope="col">{t("solo.cr.odds")}</th></tr></thead>
          <tbody>
            {S.ROLE_MOMENTS[d.role].map(([kind, perMap]) => {
              const odds = Math.round(S.momentOdds(kind, attributes)),
                by = odds - Math.round(S.momentOdds(kind, plain));
              return (
                <tr key={kind}>
                  <th scope="row">{t(`solo.m.${kind}`)}</th>
                  <td>{formatDecimal(perMap, 1)}</td>
                  <td>{formatPercent(odds / 100)} <em>{by > 0 && `+${by}`}</em></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div>
          <h2>{t("solo.cr.seek", { role })}</h2>
          <p><span>{t(REGION[regionOfNation(d.nationality)])}</span> <span>{t("solo.cr.holder")}</span></p>
          <ul>
            {S.soloSuitors(d).map(({ clubId, clubName, holder }) => (
              <li key={clubId}><Logo id={clubId} /> <b>{clubName}</b> <small>{holder.nick}</small> <strong>{holder.overall}</strong></li>
            ))}
          </ul>
        </div>
      </div>
      <fieldset className="cr-pick cr-styles">
        <legend>{t("solo.cr.style")}</legend>
        {STYLES.map((id) => (
          <label key={id}>
            <input type="radio" name="style" checked={d.archetype === id} onChange={() => set(withStyle(d, id))} />
            <b>{td(S.SOLO_ARCHETYPES[id].label)}</b>{" "}
            <span>{topBoosts(id).map(({ at, by }) => <span key={at}>{skillName(at)} <em>+{by}</em></span>)}</span>
          </label>
        ))}
      </fieldset>
      <dl className="cr-skills">
        {attributes.map((v, i) => (
          <div key={i}>
            <dt>{skillName(i)}</dt>
            <dd>{added[i] > 0 && <em>+{added[i]}</em>} {v}</dd>
            <i style={{ "--v": v / 100, "--b": plain[i] / 100 } as CSSProperties} aria-hidden="true" />
          </div>
        ))}
      </dl>
    </>
  );
}
