import { useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import type { RealPlayer } from "../../../data/realTeams";
import { td, useI18n } from "../../../i18n";
import { RoleBadgeIcon } from "../../CsIcons";
import Portrait from "../../PlayerJerseyPortrait";
import { TrainAlone } from "../Grow";
import { InTraining, RoleForm } from "../RolePlan";
import { ROLE } from "../roles";
import TacticTabs from "./TacticTabs";
import "./calls.css";

/** O treino de função: o elenco com a função de cada um, e o jogador escolhido por extenso. */
export default function RolesScreen({ s, set, initial = "" }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; initial?: string }) {
  const { t } = useI18n(),
    squad = F.getUserClub(s).players.filter((p) => !p.loan && !F.hasLeft(p)),
    [picked, pick] = useState(initial),
    // Sem escolha, abre em quem já está treinando.
    p = squad.find((x) => x.id === picked) ?? squad.find((x) => F.rolePlanOf(s, x.id)) ?? squad[0],
    face = (x: RealPlayer) => <Portrait nick={x.nick} playerId={x.id} displayClubId={x.clubId} clubs={s.clubs} size="sm" />,
    role = (x: RealPlayer) => <span className="fm-role" data-role={x.role}><RoleBadgeIcon role={x.role} /> {td(ROLE[x.role])}</span>;
  return (
    <div className="cl-page">
      <div className="cl-head">
        <h1>{t("career.taticaETreino")}</h1>
        <TacticTabs on="ROLES" />
        <p>{t("funcao.lead")}</p>
      </div>
      <div className="cl-stage cl-roles">
        <div>
          {[true, false].map((starts) => (
            <section key={String(starts)} className="cl-list">
              <h2>{t(starts ? "roster.titulares" : "roster.banco")}</h2>
              <ul>
                {squad.filter((x) => x.isStarter === starts).map((x) => {
                  const plan = F.rolePlanOf(s, x.id);
                  return (
                    <li key={x.id}>
                      <button type="button" aria-pressed={x.id === p?.id} onClick={() => pick(x.id)}>
                        {face(x)}
                        <span>{x.nick} <InTraining s={s} id={x.id} /></span>
                        {role(x)}
                        {plan && <i aria-hidden="true"><em style={{ transform: `scaleX(${Math.min(1, plan.done / plan.weeks)})` }} /></i>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        {p && (
          <section className="cl-detail">
            <div className="cl-who">
              {face(p)}
              <h2>{p.nick}</h2>
              <p>{role(p)} {F.rolePlanOf(s, p.id) && <>→ <InTraining s={s} id={p.id} /></>}</p>
            </div>
            <div className="fm-grow" key={`${p.id}-${p.role}`}>
              <RoleForm s={s} set={set} p={p}><TrainAlone s={s} set={set} p={p} /></RoleForm>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
