import type { ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { ageText } from "../../../data/realTeams";
import type { RealClub, RealPlayer } from "../../../data/realTeams";
import ClubLink from "../../ClubLink";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { Effect, WordEffects } from "../deal/Effect";
import { blockText, ppRange, willText } from "../deal/dealText";
import { once } from "../deal/press";
import { sit } from "../deal/sit";
import { LaterButton } from "../Desk";
import { fmHref } from "../fmRoutes";
import { languageText, monthsText, signed } from "../fmText";
import { decimal, moneyK, weekOf } from "../fmWeek";
import { ROLE } from "../roles";
import { scoutShut } from "../scoutText";
import { moneyRange, whyText } from "./marketText";
import "./market.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };

/** Um nome do mercado frente a frente com quem sairia: em campo, no bolso, e o que ele pensa de vir. */
export default function Dossier({ s, set, player: p, club }: Props & { player: RealPlayer; club: RealClub | null }) {
  const { t } = useI18n();
  const target = F.marketTargets(s).find((x) => x.player.id === p.id),
    slot = F.slotFor(s, p),
    view = F.getScoutedPlayerView(s, p),
    knows = Math.round(F.getPlayerKnowledge(s, p)),
    salaryK = target?.salaryK ?? F.salaryRange(s, p),
    midK = (salaryK[0] + salaryK[1]) / 2,
    [low, high] = F.arrivalRange(s, p, midK),
    impact = F.arrivalImpact(s, p, midK, true),
    will = F.getPlayerWill(s, p),
    talk = F.tableFor(s, p.id),
    blocker = talk ? null : F.tableBlocker(s, F.tableKindOf(s, p), p.id),
    loanBlocked = !club || !!talk || !!F.tableBlocker(s, "EMPRESTIMO", p.id),
    mission = F.getDepth(s).scouts.find((m) => m.playerId === p.id),
    trial = F.getDepth(s).trials.find((x) => x.playerId === p.id && x.status === "EM_TESTE"),
    watch = F.assignScoutToPlayer(s, p.id),
    rows: [string, ReactNode, ReactNode][] = [
      [t("mkt.col.level"), F.formatScoutedRange(view.overall), slot?.overall],
      ["Rating", decimal(p.stats.rating, 2), slot && decimal(slot.stats.rating, 2)],
      [t("mkt.age"), ageText(p), slot && ageText(slot)],
      [t("mkt.col.salary"), moneyRange(salaryK), slot && moneyK(slot.salaryK)],
      [t("roster.contrato"), p.contractMonths > 0 ? monthsText(p.contractMonths) : "—", slot && monthsText(slot.contractMonths)],
    ];
  return (
    <div className="mkt mkt-dossier">
      <a className="fm-goto" href={fmHref("mercado")}>← {t("career.mercado")}</a>
      <div className="mkt-hero">
        <Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} size="lg" />
        <div>
          <p>{club && <span className="fm-crest"><Logo id={club.id} clubs={s.clubs} /></span>} {club ? <><ClubLink id={club.id} clubs={s.clubs}>{club.name}</ClubLink> · VRS #{club.vrsRank}</> : t("market.agenteLivre")}</p>
          <h1 tabIndex={-1} data-fm-focus>{p.nick}</h1>
          <p>{t("solo.anos", { role: td(ROLE[p.role]), age: ageText(p) })}</p>
          {target && target.interests.length > 0 && <ul>{target.interests.slice(0, 3).map((x) => <li key={x.code}>{whyText(x)}</li>)}</ul>}
        </div>
        <div className="mkt-act">
          <span>{t(club ? "mkt.col.fee" : "mkt.col.salary")}</span>
          <b>{club && target?.priceK ? moneyRange(target.priceK) : moneyRange(salaryK)}</b>
          {F.opensLater(blocker) ? <LaterButton s={s} set={set} id={p.id} main />
            : <button type="button" className="fm-choice" data-main disabled={!!blocker} onClick={() => sit({ s, set }, p.id)}>{t(talk ? "mesa.sitAgain" : "mesa.sit")}</button>}
          {blocker && <small role="status">{blockText(s, blocker, p.id)}</small>}
          {!loanBlocked && <button type="button" className="fm-choice" onClick={() => sit({ s, set }, p.id, "EMPRESTIMO")}>{t("mkt.loan", { weeks: F.loanWeeks(s) })}</button>}
          {trial && <small role="status">{t("mkt.trialOn", { week: weekOf(F.absWeek(s) + trial.weeksLeft) })}</small>}
          {F.canTrial(s, p.id) && <button type="button" className="fm-choice" onClick={() => set(F.startPlayerTrial(s, p.id))}>{t("mkt.trial", { value: moneyK(F.TRIAL_COST_K) })}</button>}
        </div>
      </div>
      <div className="mkt-pair">
        <div className="mkt-block">
          <h2>{slot ? t("mkt.compare", { nick: slot.nick }) : t("mesa.will.VAGA_LIVRE")}</h2>
          <table className="mkt-versus">
            <thead><tr><td /><th scope="col">{p.nick}</th>{slot && <th scope="col">{slot.nick}</th>}</tr></thead>
            <tbody>{rows.map(([label, a, b]) => <tr key={label}><th scope="row">{label}</th><td>{a}</td>{slot && <td>{b}</td>}</tr>)}</tbody>
          </table>
          <ul className="deal-effects">
            <Effect
              label={t("mesa.close.field")}
              value={ppRange(low, high)}
              tone={low > 0 ? "up" : high < 0 ? "down" : undefined}
              note={t("mesa.close.fieldNote")}
            />
            <WordEffects words={impact.words} />
            <Effect
              label={t("career.quimica")}
              value={signed(impact.chemistry)}
              tone={impact.chemistry < 0 ? "down" : impact.chemistry > 0 ? "up" : undefined}
              note={languageText(s, p)}
            />
            <Effect label={t("mesa.close.payroll")} value={`${moneyK(impact.payrollK[0])} → ${moneyK(impact.payrollK[1])}`} note={t("mesa.close.rank", { rank: impact.wageRank })} />
          </ul>
        </div>
        <div>
          <div className="mkt-block">
            <h2>{t("mesa.willCome")} <b data-tone={will.score >= 60 ? "up" : will.score < 40 ? "down" : undefined}>{will.score}</b></h2>
            <ul className="mkt-reasons">
              {will.reasons.slice(0, 5).map((r) => <li key={r.code} data-tone={r.delta > 0 ? "up" : "down"}><b>{r.delta > 0 ? "+" : "−"}{Math.abs(r.delta)}</b> {willText(r)}</li>)}
            </ul>
          </div>
          <div className="mkt-block">
            <h2>{t("career.olheiros")} <b>{knows}%</b></h2>
            <progress max={100} value={knows} aria-hidden="true" />
            <p className="fm-note">{knows >= 100 ? t("mkt.scoutFull") : mission ? `${t("mkt.scouting", { gain: F.weeklyScoutGain(s, "JOGADOR") })} ${t("mkt.scoutCancel", { value: moneyK(F.PLAYER_SCOUT_COST_K) })}` : t("mkt.scoutGain", { gain: F.weeklyScoutGain(s, "JOGADOR") })}</p>
            {mission ? <button type="button" className="fm-choice" {...once(() => set(F.cancelScout(s, mission.id)))}>{t("depth.cancelarObservacao")}</button>
              : knows < 100 && <button type="button" className="fm-choice" disabled={watch === s} {...once(() => set(watch))}>{t("mkt.scout", { value: moneyK(F.PLAYER_SCOUT_COST_K) })}</button>}
            {!mission && knows < 100 && watch === s && <p className="fm-note">{scoutShut(s, F.PLAYER_SCOUT_COST_K)}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
