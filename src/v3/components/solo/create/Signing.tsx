// O fim da criação: o primeiro contrato. A camisa do clube, a assinatura e o que vem na primeira semana. A carreira já está gravada.
import { useLayoutEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import * as S from "../../../engine/solo/soloCareer";
import { formatPercent, td, useI18n } from "../../../i18n";
import { mapName } from "../../career/fmWeek";
import { ROLE } from "../../career/roles";
import { Logo } from "../../PlayerJerseyPortrait";
import { scribble } from "../../scribble";
import { chanceText, salaryText } from "../soloText";
import Camera from "./Camera";
import "./create.css";

/** Uma coisa por linha: o assunto, o fato e o número dele. */
const Line = ({ about, children, figure, unit }: { about: string; children: ReactNode; figure?: ReactNode; unit?: string }) => (
  <li><small>{about}</small> <b>{children}</b> {figure !== undefined && <strong>{figure} <small>{unit}</small></strong>}</li>
);

export default function Signing({ s, begin }: { s: S.SoloCareerState; begin: () => void }) {
  const { t } = useI18n(),
    title = useRef<HTMLHeadingElement>(null),
    { player, contract, nemesis } = s,
    { nick, age, role } = player,
    club = S.getSoloClub(s) ?? undefined,
    holder = club && S.soloHolder(club, role),
    fixture = S.getSoloFixture(s),
    chance = S.getSoloChance(s),
    goal = S.getSoloTrustGoal(s),
    duel = S.soloDuelIn(s);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main data-screen-in>
      <div className="cr cr-sign">
        <div className="cr-left">
          <Camera who={player} club={club} ovr={S.getSoloOverall(player)} ceiling={player.potential}><strong className="cr-name">{nick}</strong></Camera>
          {/* Clique duplo em assinar não atravessa o contrato: o botão deste lugar já é outro. */}
          <div className="cr-go"><button className="action" onClick={(e) => e.detail < 2 && begin()}>{t("solo.cr.first")}</button></div>
        </div>
        <div className="cr-right cr-deal" style={club && { "--club": club.primaryColor } as CSSProperties}>
          <div className="cr-deal-head">
            {club && <span data-travel="solo-clube"><Logo id={club.id} /></span>}
            <h1 ref={title} tabIndex={-1}>{club ? t("solo.cr.signed", { nick, club: club.name }) : t("solo.cr.queued", { nick })}</h1>
            <p>
              {!holder ? t("solo.cr.mix")
                : age < 18 ? t("solo.cr.minor", { age })
                  : t("solo.cr.adult", { age, role: td(ROLE[role]), holder: holder.nick, n: holder.overall })}
            </p>
          </div>
          <dl className="cr-terms">
            {contract ? (
              <>
                <div><dt>{t("solo.cr.place")}</dt><dd>{t("roster.academia")}</dd></div>
                <div><dt>{t("mkt.col.salary")}</dt><dd>{t("solo.cr.pay", { value: salaryText(contract.salaryK) })}</dd></div>
                <div><dt>{t("solo.cr.term")}</dt><dd>{t("mesa.piece.months", { value: contract.monthsLeft })}</dd></div>
                <div className="cr-ink"><span role="img" aria-label={t("mesa.signature", { nick })}><svg viewBox="0 0 190 56"><path d={scribble(nick)} /></svg></span></div>
              </>
            ) : (
              <>
                <div><dt>ELO</dt><dd>{s.elo}</dd></div>
                <div><dt>{t("mkt.col.salary")}</dt><dd>{salaryText(0)}</dd></div>
              </>
            )}
          </dl>
          <ul className="cr-next">
            {fixture && chance && (
              <Line about={t("solo.cr.debut")} figure={chanceText(chance.chance)} unit={t("solo.cr.win")}>
                {t("solo.cr.versus", { club: td(fixture.opponentName), map: mapName(chance.mapId) })}
              </Line>
            )}
            {goal?.maps ? (
              <Line about={t("solo.cr.way")} figure={formatPercent(s.coachTrust / 100)} unit={t("solo.cr.trust")}>
                {t("solo.cr.wayBase", { pct: formatPercent(goal.pct / 100), need: goal.maps.need })}
              </Line>
            ) : <Line about={t("solo.cr.call")}>{t("solo.cr.wayMix")}</Line>}
            <Line about={t("solo.cr.rival")} figure={nemesis.overall} unit="OVR">
              {nemesis.nick}. {duel === 0 ? t("solo.duel.now") : duel === 1 ? t("solo.duel.nextOne") : duel !== null && t("solo.duel.next", { n: duel })}
            </Line>
          </ul>
        </div>
      </div>
    </main>
  );
}
