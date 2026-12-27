// Montar o time: as cinco vagas no alto, quem pode ocupar a que está aberta e o que cada nome muda. Fica no lugar da Visão
// Geral até o quinto assinar. A conversa é a mesma mesa do Mercado.
import { useState } from "react";
import type { ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { PlayerRole } from "../../../types";
import { RoleBadgeIcon } from "../../CsIcons";
import Portrait from "../../PlayerJerseyPortrait";
import NumberShift from "../../motion/NumberShift";
import type { PortalWorld } from "../../portal/worlds";
import { willText } from "../deal/dealText";
import { sit } from "../deal/sit";
import { LaterButton } from "../Desk";
import FmNews from "../FmNews";
import { fmHref } from "../fmRoutes";
import { deskLine } from "../fmText";
import { moneyK, weekOf } from "../fmWeek";
import { Waiting } from "../market/Market";
import { moneyRange } from "../market/marketText";
import { ROLE } from "../roles";
import { drawLines } from "./assemblyText";
import "../market/market.css";
import "./assembly.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };
const SHOWN = 6;
const mid = (r: readonly [number, number] | null) => (r ? (r[0] + r[1]) / 2 : 0);

/** `shortcut`: lugar de um caminho mais curto, como comprar a linha inteira de outro clube. Entra ao lado da base. */
export default function Assembly({ s, set, world, shortcut }: Props & { world: PortalWorld; shortcut?: ReactNode }) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    slots = F.lineSlots(club),
    holes = slots.filter((x) => !x.player).map((x) => x.role),
    [wanted, want] = useState<PlayerRole | null>(null),
    // Vaga que fechou sai da vez: a próxima aberta assume.
    role = wanted && holes.includes(wanted) ? wanted : holes[0],
    weeks = F.weeksLeft(s);
  return (
    <div className="mkt asm">
      <div className="asm-top">
        <h1 data-fm-focus tabIndex={-1}>{t("montar.title")}</h1>
        <p>{t(club.players.length ? "montar.helpNext" : "montar.helpFirst")}</p>
        <dl>
          <div><dt>{t("montar.closed")}</dt><dd><NumberShift value={club.players.length} memory={`${club.id}:montagem`} place="above" /><small>/{F.LINE_SIZE}</small></dd></div>
          <div><dt>{t("montar.until", { week: weekOf(s.rebuild!.due) })}</dt><dd>{t(weeks === 1 ? "montar.weekOne" : "montar.weeks", { count: weeks })}</dd></div>
          <div><dt>{t("career.caixa")}</dt><dd>{moneyK(club.balanceK)}</dd><dd>{t("montar.each", { value: moneyK(club.balanceK / Math.max(1, holes.length)) })}</dd></div>
          <div><dt>{t("mesa.close.payroll")}</dt><dd>{moneyK(s.finances.monthlyPayrollK)}</dd><dd>{t("mkt.ofSponsor", { value: moneyK(club.monthlySponsorK) })}</dd></div>
        </dl>
      </div>
      <ol className="asm-line" aria-label={t("montar.line")}>
        {slots.map((x) => <Slot key={x.role} s={s} slot={x} on={x.role === role} pick={() => want(x.role)} />)}
      </ol>
      <Waiting s={s} set={set} contracts={[]} />
      <div className="asm-work">
        <Names key={role} s={s} set={set} role={role} left={holes.length} />
        <div className="asm-side">
          {shortcut}
          <Home s={s} set={set} left={holes.length} />
          <FmNews world={world} />
        </div>
      </div>
    </div>
  );
}

/** Uma das cinco vagas: quem assinou, quem está perto, ou o convite para procurar. */
function Slot({ s, slot: { role, player: p, off }, on, pick }: { s: F.FmCareerState; slot: F.LineSlot; on: boolean; pick: () => void }) {
  const { t } = useI18n();
  if (p) {
    const from = s.rebuild!.signed.find((f) => f.id === p.id)?.from;
    return (
      <li data-signed>
        <a href={fmHref("elenco", p.id)}>
          <Portrait nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="lg" />
          <span className="asm-role">{td(ROLE[p.role])}</span>
          <b>{p.nick}</b>
          <small>{off ? t("montar.off", { role: td(ROLE[role]) }) : from ? t("montar.from", { club: from }) : t("montar.signed")}</small>
          <strong>{p.overall}</strong>
        </a>
      </li>
    );
  }
  const talks = F.openTables(s).filter((x) => F.findPlayer(s, x.playerId)?.player.role === role),
    near = talks.find((x) => x.status === "ACORDO") ?? talks[0];
  return (
    <li>
      <button type="button" aria-pressed={on} onClick={pick}>
        <span className="asm-hole">
          {near ? <Portrait nick={near.playerNick} playerId={near.playerId} displayClubId={F.findPlayer(s, near.playerId)?.player.clubId ?? s.userClubId} clubs={s.clubs} size="lg" /> : <RoleBadgeIcon role={role} />}
        </span>
        <span className="asm-role">{td(ROLE[role])}</span>
        <b>{near ? near.playerNick : t("montar.open")}</b>
        <small>{near ? t(near.status === "ACORDO" ? "montar.toSign" : "montar.talking") : t("montar.look")}</small>
      </button>
    </li>
  );
}

/** Quem cabe no caixa e ouve hoje. Embaixo, os maiores que ainda não ouvem e o motivo: é o que o primeiro nome grande muda. */
function Names({ s, set, role, left }: Props & { role: PlayerRole; left: number }) {
  const { t } = useI18n(),
    all = F.marketTargets(s),
    pool = all.map((x) => x.player),
    mine = all.filter((x) => x.player.role === role),
    list = mine.filter((x) => (x.fits && (!x.blocker || F.opensLater(x.blocker))) || F.tableFor(s, x.player.id)).slice(0, SHOWN),
    far = mine.filter((x) => x.blocker === "NAO_QUER").sort((a, b) => b.player.overall - a.player.overall).slice(0, 3),
    lock = F.deskLock(s),
    cash = F.getUserClub(s).balanceK;
  return (
    <div className="mkt-block asm-names">
      <h2>{t("montar.names", { role: td(ROLE[role]) })} <a className="fm-textlink" href={fmHref("mercado")}>{t("montar.all")}</a></h2>
      {lock && <p className="fm-note" role="status">{deskLine(s)}</p>}
      {list.length ? (
        <ul>
          {list.map((x) => {
            const { player: p, club, will } = x,
              after = cash - mid(x.priceK),
              talk = F.tableFor(s, p.id),
              keen = will.reasons.find((r) => r.delta > 0);
            return (
              <li key={p.id}>
                <Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} />
                <div className="asm-who">
                  <a href={fmHref("mercado", p.id)}>{p.nick}</a>
                  <small>{club?.name ?? t("market.agenteLivre")} · {p.nationality}</small>
                  <ul>
                    {drawLines(F.drawOf(s, p, pool)).slice(0, 2).map((line) => <li key={line}>{line}</li>)}
                    <li>{after < 0 ? t("montar.over", { value: moneyK(-after) }) : left > 1 ? t(left === 2 ? "montar.leftOne" : "montar.left", { value: moneyK(after), count: left - 1 }) : t("montar.leftNone", { value: moneyK(after) })}</li>
                  </ul>
                </div>
                <dl>
                  <div><dt>{t("mkt.col.level")}</dt><dd>{F.formatScoutedRange(x.view.overall)}</dd></div>
                  <div><dt>{t("mkt.col.fee")}</dt><dd>{x.priceK ? moneyRange(x.priceK) : t("mesa.noFee")}</dd></div>
                  <div><dt>{t("mkt.col.salary")}</dt><dd>{moneyRange(x.salaryK)}</dd></div>
                  <div><dt>{t("mkt.col.will")}</dt><dd data-tone={will.score >= 60 ? "up" : will.score < 40 ? "down" : undefined}>{will.score}</dd></div>
                </dl>
                <div className="asm-act">
                  {!talk && F.opensLater(x.blocker) ? <LaterButton s={s} set={set} id={p.id} short />
                    : <button type="button" className="fm-choice" onClick={() => sit({ s, set }, p.id)}>{t(talk ? "mesa.sitAgain" : "mesa.sit")}</button>}
                  {keen && <small>{willText(keen)}</small>}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="fm-note" role="status">{t("montar.none")}</p>}
      {far.length > 0 && (
        <>
          <h3>{t("montar.far")}</h3>
          <ul className="asm-far">
            {far.map(({ player: p, will }) => {
              const no = will.reasons.filter((r) => r.delta < 0).sort((a, b) => a.delta - b.delta)[0];
              return (
                <li key={p.id}>
                  <Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} size="sm" />
                  <span><a href={fmHref("mercado", p.id)}>{p.nick}</a><small>{no && willText(no)}</small></span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** A base: promover um nome conhecido, ou completar tudo de uma vez. É a saída que sempre existe. */
function Home({ s, set, left }: Props & { left: number }) {
  const { t } = useI18n(),
    [asking, ask] = useState(false);
  return (
    <div className="mkt-block asm-home">
      <h2>{t("montar.home")}</h2>
      {s.academy.length > 0 && (
        <ul className="mkt-feed">
          {s.academy.slice(0, 4).map((a) => (
            <li key={a.id}>
              <Portrait nick={a.nick} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
              <span><b>{a.nick}</b><small>{t("market.anosOvrPotencial", { role: td(ROLE[a.role]), age: a.age, overall: a.overall, potential: a.potential })}</small></span>
              <button type="button" className="fm-choice" onClick={() => set(F.promoteAcademyProspect(s, a.id))}>{t("roster.promover")}</button>
            </li>
          ))}
        </ul>
      )}
      <p>{t(left === 1 ? "montar.youthOne" : "montar.youth", { count: left })}</p>
      {asking ? (
        <div role="alert" className="asm-ask">
          <p>{t("montar.youthSure")}</p>
          <button type="button" className="fm-choice" onClick={() => set(F.completeWithYouths(s))}>{t("montar.youthYes")}</button>
          <button type="button" className="fm-goto" autoFocus onClick={() => ask(false)}>{t("montar.youthNo")}</button>
        </div>
      ) : <button type="button" className="fm-choice" onClick={() => ask(true)}>{t("montar.youthGo")}</button>}
    </div>
  );
}
