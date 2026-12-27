// O jogador: rosto, habilidades, como ele está, o contrato, a função e o que passou.
import { useState } from "react";
import { getClubById } from "../../data/realTeams";
import * as S from "../../engine/solo/soloCareer";
import { formatCurrency, formatDecimal, formatNumber, formatPercent, td, useI18n } from "../../i18n";
import type { PlayerRole } from "../../types";
import { ROLE } from "../career/roles";
import { SOLO_PORTAL } from "../clubHref";
import ClubLink from "../ClubLink";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Bar } from "../ui";
import SoloReceipts, { SoloEffects } from "./SoloReceipts";
import SoloSkills from "./SoloSkills";
import { roleText, salaryText } from "./soloText";
import type { SoloPanel } from "./SoloWeek";
import "../career/overview.css";
import "./solo.css";

const ROLES: PlayerRole[] = ["ENTRY", "AWP", "LURKER", "ANCHOR", "IGL"];

/** Trocar de função de verdade: quanto ele vale em cada uma e de quem é a vaga. Pede confirmação, porque o coach sente. */
function RoleDesk({ s, set }: SoloPanel) {
  const { t } = useI18n(),
    [picked, pick] = useState<PlayerRole | null>(null),
    club = S.getSoloClub(s),
    wait = S.soloRoleWait(s),
    to = picked && picked !== s.player.role ? picked : null,
    can = !!to && S.canChangeSoloRole(s, to);
  return (
    <section className="solo-roles" aria-labelledby="solo-roles">
      <h2 id="solo-roles">{t("rp.ui.role")}</h2>
      <p>{wait ? t("rp.ui.role.wait", { n: wait }) : t("rp.ui.role.why")}</p>
      <ul>
        {ROLES.map((role) => {
          const holder = club && S.soloHolder(club, role),
            mine = role === s.player.role;
          return (
            <li key={role}>
              <button aria-pressed={mine ? undefined : picked === role} aria-current={mine || undefined} disabled={mine || wait > 0 || !!s.liveMatch} onClick={() => pick(picked === role ? null : role)}>
                <b>{td(ROLE[role])}</b>
                <strong>{S.getSoloOverall({ ...s.player, role })}</strong>
                <small>{mine ? t("rp.ui.role.now") : holder ? t("rp.ui.role.seat", { nick: holder.nick, n: holder.overall }) : "OVR"}</small>
              </button>
            </li>
          );
        })}
      </ul>
      {to && can && (
        <div className="solo-role-ask">
          <SoloEffects rows={S.previewSoloRole(s, to)} />
          <button className="fm-outline" onClick={(e) => { if (e.detail > 1) return; set(S.changeSoloRole(s, to)); pick(null); }}>{t("rp.ui.role.ask", { role: td(ROLE[to]) })}</button>
        </div>
      )}
    </section>
  );
}

export default function SoloAthlete({ s, set }: SoloPanel) {
  const { t } = useI18n();
  const p = s.player,
    c = S.getSoloClub(s),
    trust = S.getSoloTrustGoal(s),
    buyout = S.soloBuyout(s),
    stats = s.careerStats;
  return (
    <div className="solo-page">
      <div className="fm-ov-title">
        <h1>{p.nick}</h1>
        <div className="fm-day-line"><p>{t("solo.anos", { role: td(ROLE[p.role]), age: p.age })}</p></div>
        <dl className="solo-facts">
          <div><dt>OVR</dt><dd>{S.getSoloOverall(p)}</dd></div>
          {stats.maps > 0 && <div><dt>{t("solo.rc.rating")}</dt><dd>{formatDecimal(stats.ratingSum / stats.maps, 2)}</dd></div>}
          <div><dt>{t("rp.ui.followers")}</dt><dd>{formatNumber(s.followers)}</dd></div>
          <div><dt>{t("solo.g.money")}</dt><dd>{formatCurrency(s.wealth)}</dd></div>
        </dl>
      </div>
      <div className="solo-athlete">
        <Portrait size="lg" nick={p.nick} displayClubId={c?.id ?? ""} showOrgBadge={!!c} />
        <SoloSkills s={s} />
        <div className="solo-shape">
          <h2>{t("rp.ui.shape")}</h2>
          <Bar label={t("solo.confiancaDoCoach")} value={s.coachTrust} tone={s.coachTrust < 35 ? "bad" : undefined} />
          {trust && <small className="bar-note">{t(trust.maps ? "solo.trust.BASE" : `solo.trust.${trust.kind}`, { pct: formatPercent(trust.pct / 100), ...trust.maps })}</small>}
          <Bar label={t("career.quimica")} value={s.chemistry} />
          <Bar label={t("solo.hype")} value={s.mediaHype} />
          <Bar label={t("career.moral")} value={p.morale} tone={p.morale < 40 ? "bad" : undefined} />
          <Bar label={t("roster.fadiga")} value={p.fatigue} tone={p.fatigue > 65 ? "bad" : undefined} />
        </div>
      </div>
      <div className="solo-body">
        <RoleDesk s={s} set={set} />
        <section className="solo-contract" aria-labelledby="solo-contract">
          <h2 id="solo-contract">{t("rp.ui.contract")}</h2>
          {s.contract && c ? (
            <>
              <p className="solo-from"><Logo id={c.id} /> <b><ClubLink id={c.id} base={SOLO_PORTAL}>{c.name}</ClubLink></b></p>
              <dl>
                <div><dt>{t("rp.ui.agreed")}</dt><dd>{roleText(s.contract.rolePromise)}</dd></div>
                <div><dt>{t("mkt.col.salary")}</dt><dd>{t("solo.cr.pay", { value: salaryText(s.contract.salaryK) })}</dd></div>
                <div><dt>{t("solo.cr.term")}</dt><dd>{t("rp.ui.months", { n: s.contract.monthsLeft })}</dd></div>
                {buyout && <div><dt>{t("rp.ui.buyout")}</dt><dd>{formatCurrency(buyout.amount)}</dd></div>}
              </dl>
            </>
          ) : <p>{t("rp.ui.noContract")}</p>}
        </section>
      </div>
      <div className="solo-more">
        <section className="solo-last" aria-labelledby="solo-last">
          <h2 id="solo-last">{t("solo.ultimasPartidas")}</h2>
          {!s.history.length && <p>{t("solo.nenhumaAinda")}</p>}
          <ul>
            {s.history.slice(0, 5).map((h) => (
              <li key={h.id}>
                <span className={h.result}>{td(h.result)}</span>
                {getClubById(h.fixture.opponentId) ? <Logo id={h.fixture.opponentId} /> : <i aria-hidden="true" />}
                <span><b>{td(h.fixture.opponentName)}</b> <small>{td(h.fixture.tournamentName)}</small></span>
                <strong>{h.scoreUser}–{h.scoreOpponent}</strong>
                <span>{h.kills}–{h.deaths}</span>
                <strong>{formatDecimal(h.rating, 2)}</strong>
              </li>
            ))}
          </ul>
        </section>
        {/* A partida e o treino da semana têm o próprio lugar, na semana. */}
        <SoloReceipts s={s} list={(s.receipts ?? []).filter((r) => r.kind !== "PARTIDA" && !(r.kind === "ROTINA" && S.soloAbsWeek(r) === S.soloAbsWeek(s)))} empty={t("solo.rc.empty")} />
      </div>
    </div>
  );
}
