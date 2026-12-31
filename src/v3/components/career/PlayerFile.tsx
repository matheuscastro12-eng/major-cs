// A ficha de um jogador do clube: o que rende, o lugar dele no time, o contrato e o que dá para fazer com ele.
import { useState } from "react";
import type { CSSProperties } from "react";
import * as F from "../../engine/career/fmCareer";
import { ageText, worthK } from "../../data/realTeams";
import type { RealPlayer } from "../../data/realTeams";
import { formatNumber, td, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { Icon, RoleBadgeIcon } from "../CsIcons";
import NumberShift from "../motion/NumberShift";
import Portrait from "../PlayerJerseyPortrait";
import { StayWord } from "./arrival/Remembered";
import { blockText } from "./deal/dealText";
import { SaleEffects } from "./deal/Effect";
import { sit } from "./deal/sit";
import { LaterButton } from "./Desk";
import { clubOf, deskLine, saleReason, signed as plus, termText, untilText } from "./fmText";
import { decimal, moneyK, weekOf } from "./fmWeek";
import { BaseCare } from "./Grow";
import GrowPlan from "./GrowPlan";
import { lineupSwap } from "./lineupSwap";
import type { LineupSwap } from "./lineupSwap";
import { InTraining, RolePlan } from "./RolePlan";
import { ATTRS, ROLE } from "./roles";
import { Bond } from "./story/parts";
import { bondNow, featText, whyText } from "./story/storyText";
import "./playerFile.css";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };

const signed = (n: number) => (n > 0 ? "+" : "") + decimal(n, 1);
const VERDICT = { VALEU: "mesa.verdict.VALEU", NORMAL: "mesa.verdict.NORMAL", PESOU: "mesa.verdict.PESOU" } as const satisfies Record<NonNullable<F.Arrival["verdict"]>, TranslationKey>;

/** Barra de 0 a 100 embaixo do número. */
const bar = (value: number) => ({ "--at": Math.max(0, Math.min(1, value / 100)) }) as CSSProperties;

export default function PlayerFile({ s, set, id }: Props & { id: string }) {
  const { t } = useI18n();
  // O que acabou de acontecer com ele, dito no lugar do clique.
  const [said, say] = useState<{ key: "roster.trocou" | "roster.subiu"; nick: string; nick2: string }>(),
    [gone, leave] = useState("");
  const club = F.getUserClub(s),
    mine = club.players.find((x) => x.id === id),
    prospect = mine ? undefined : s.academy.find((x) => x.id === id),
    p = mine ?? prospect;
  if (!p)
    return (
      <p role="status" tabIndex={-1} data-fm-focus className="fm-note">
        {gone ? t("roster.rescindiu", { nick: gone, value: moneyK(s.finances.monthlyPayrollK) }) : t("roster.jogadorNaoEncontradoNoElenco")}
      </p>
    );
  const delta = F.playerMetaDelta(p, s.meta.current),
    arrival = F.getDepth(s).arrivals.find((a) => a.playerId === p.id),
    clauseK = F.getPlayerClauses(s, p.id).releaseClauseK,
    settling = F.baseOf(s).adapting?.[p.id];
  return (
    <div className="fm-player-file">
      <div className="fm-file-head">
        <Portrait nick={p.nick} playerId={p.id} displayClubId={mine ? p.clubId : club.id} clubs={s.clubs} size="lg" showOrgBadge />
        <div>
          <h2 tabIndex={-1} data-fm-focus>{p.nick}</h2>
          {p.name && <p>{p.name}</p>}
          <small>{t("roster.anos2", { nationality: p.nationality, age: ageText(p), value: mine ? club.tag : t("academy.title") })}</small>
          <span className="fm-role" data-role={p.role}>
            <RoleBadgeIcon role={p.role} /> {td(ROLE[p.role])}
            {p.role === "ANCHOR" && (" " + t("roster.ancoraNaDefesa"))}
          </span>
          {mine && !mine.loan ? <InTraining s={s} id={p.id} /> : <small>{t("roster.funcaoFixa")}</small>}
        </div>
        <p className="fm-file-ovr"><b>{p.overall}</b> {t("roster.ovrPotencial", { potential: p.potential })}</p>
      </div>
      <dl className="fm-file-numbers">
        <div><dt>{t("hltv.rating21")}</dt><dd>{decimal(p.stats.rating, 2)}</dd></div>
        <div><dt>{t("roster.adr")}</dt><dd>{decimal(p.stats.adr, 1)}</dd></div>
        <div><dt>{t("roster.kast2")}</dt><dd>{Math.round(p.stats.kast)}%</dd></div>
        <div><dt>{t("hltv.impact")}</dt><dd>{decimal(p.stats.impact, 2)}</dd></div>
        <div style={bar(p.morale)} data-bar={p.morale < 45 ? "bad" : ""}>
          <dt>{t("career.moral")}</dt>
          <dd><NumberShift value={Math.round(p.morale)} /></dd>
        </div>
        <div style={bar(p.fatigue)} data-bar={p.fatigue > 65 ? "bad" : ""}><dt>{t("roster.fadiga")}</dt><dd>{Math.round(p.fatigue)}</dd></div>
        {!!settling && <div><dt>{t("sede.adaptShort")}</dt><dd>{settling}</dd></div>}
        {delta !== 0 && <div><dt>{t("roster.patch2")}</dt><dd className={delta > 0 ? "good" : "bad"}>{signed(delta)}</dd></div>}
      </dl>
      <dl className="fm-file-attrs">
        {ATTRS.map((a, i) => (
          <div key={a} style={bar(p.attributes[i])} data-bar="">
            <dt>{td(a)}</dt>
            <dd>{p.attributes[i]}</dd>
          </div>
        ))}
      </dl>
      {mine && !F.hasLeft(mine) && <Plans s={s} set={set} p={mine} />}
      <div className="fm-file-sides">
        <div>
          <section>
            <h3>{t("roster.lugar")} <small>{t(!mine ? "academy.title" : p.isStarter ? "solo.titular" : "solo.reserva")}</small></h3>
            {mine
              ? <Place s={s} p={p} go={(x) => { say({ key: "roster.trocou", nick: x.up.nick, nick2: x.down.nick }); set(x.next); }} />
              : <Promote s={s} p={p} go={(next) => { say({ key: "roster.subiu", nick: p.nick, nick2: "" }); set(next); }} />}
            {mine && <SendBack s={s} set={set} p={mine} />}
            <p role="status" className="fm-file-said">{said && t(said.key, { nick: said.nick, nick2: said.nick2 })}</p>
          </section>
          {mine && <WithYou s={s} id={p.id} />}
        </div>
        {prospect && <BaseCare s={s} set={set} p={prospect} />}
        {mine && (
          <section>
            <h3>{t("roster.contrato")}</h3>
            <dl className="fm-file-rows">
              <div><dt>{t("mkt.col.salary")}</dt><dd>{t("roster.usMilMes", { salaryK: formatNumber(p.salaryK) })}</dd></div>
              <div data-warn={(!p.loan && p.contractMonths <= 6) || undefined}><dt>{t("roster.prazo")}</dt><dd>{termText(s, p.contractMonths, F.contractEnd(s, p))}</dd></div>
              {p.loan
                ? <div><dt>{t("hltv.loan")}</dt><dd>{t("roster.termo", { months: t("roster.nSemanas", { weeks: p.loan.weeksLeft }), until: untilText(s, F.loanEnd(s, p.loan)) })}</dd></div>
                : !F.hasLeft(p) && (
                  <>
                    <div><dt>{t("roster.valorDeMercado")}</dt><dd>{moneyK(worthK(p))}</dd></div>
                    <div><dt>{t("mesa.lever.releaseClauseK")}</dt><dd>{clauseK ? moneyK(clauseK) : t("roster.semMulta")}</dd></div>
                  </>
                )}
            </dl>
            {p.loan && <p className="fm-note">{t("roster.emprestadoVolta", { club: clubOf(s, p.loan.ownerClubId)?.name ?? "" })}</p>}
            <StayWord s={s} id={p.id} />
            {!p.loan && <Deal p={p} s={s} set={set} onLeave={() => leave(p.nick)} />}
          </section>
        )}
      </div>
      {mine && arrival && <SinceArrival arrival={arrival} />}
    </div>
  );
}

/** O que ele treina: evoluir ou aprender outra função. O treino de função em andamento vem primeiro. */
function Plans(props: Props & { p: RealPlayer }) {
  const { s, p } = props,
    grow = <GrowPlan key={p.id} {...props} />;
  if (p.loan) return grow;
  const role = <RolePlan key={`${p.id}-${p.role}`} {...props} />;
  return F.rolePlanOf(s, p.id) ? <>{role}{grow}</> : <>{grow}{role}</>;
}

/** Como ele está com o técnico: o que isso muda hoje, o que levou até aqui e como melhorar. */
function WithYou({ s, id }: { s: F.FmCareerState; id: string }) {
  const { t } = useI18n(),
    value = F.bondOf(s, id),
    notes = F.bondNotes(s, id),
    feat = F.featOf(s, id),
    level = F.bondLevel(value);
  return (
    <section>
      <h3>{t("story.ui.relation")}</h3>
      <Bond value={value} bare />
      <p>{bondNow(s, id)}</p>
      <ul className="fm-file-why">
        {notes.map((n, i) => <li key={i}><span>{whyText(n)}</span><small>{t("story.why.week", { week: weekOf(n.absWeek) })}</small></li>)}
        {feat && <li><span>{featText(feat)}</span></li>}
        {!notes.length && !feat && <li><span>{t("story.why.none")}</span></li>}
      </ul>
      {(level === "FRIO" || level === "ROMPIDO") && <p className="fm-note">{t("story.back", { bond: plus(F.PROMISE_TOLL.CUMPRIDA.bond) })}</p>}
    </section>
  );
}

/** Quem troca de lugar com ele e o que muda no time, antes do clique. */
function Place({ s, p, go }: { s: F.FmCareerState; p: RealPlayer; go: (x: LineupSwap) => void }) {
  const { t } = useI18n();
  const x = lineupSwap(s, p.id);
  if (!x) return <p className="fm-note">{t("roster.semReservaParaEntrar2")}</p>;
  const face = (who: RealPlayer) => (
    <span>
      <Portrait nick={who.nick} playerId={who.id} displayClubId={who.clubId} clubs={s.clubs} size="sm" />
      <span><b>{who.nick}</b><small>{td(ROLE[who.role])} · {who.overall}</small></span>
    </span>
  );
  return (
    <>
      <div className="fm-file-swap">{face(x.up)}<Icon name="Mercado" size={18} />{face(x.down)}</div>
      <dl className="fm-file-rows">
        <div><dt>{t("roster.forca")}</dt><dd><NumberShift value={x.rating[0]} digits={1} /> → {decimal(x.rating[1], 1)}</dd></div>
        <div><dt>{t("career.quimica")}</dt><dd><NumberShift value={x.chemistry[0]} /> → {x.chemistry[1]}</dd></div>
        <div><dt>{t("career.moral")}</dt><dd>{x.up.nick} {plus(x.morale[0])} · {x.down.nick} {plus(x.morale[1])}</dd></div>
      </dl>
      {/* O segundo clique do mesmo gesto desfaria a troca, com outra perda de química. */}
      <button onClick={(e) => e.detail < 2 && go(x)}>{t("roster.colocar", { nick: x.up.nick, nick2: x.down.nick })}</button>
      {x.gap && <p className="fm-note">{t("roster.semFuncao", { role: td(ROLE[x.gap]) })}</p>}
    </>
  );
}

/** Cria da casa que subiu cedo pode voltar a jogar no academy. */
function SendBack({ s, set, p }: { s: F.FmCareerState; set: Props["set"]; p: RealPlayer }) {
  const { t } = useI18n(),
    block = F.backBlocker(s, p.id);
  if (block === "AGE" || block === "LOANED") return null;
  return (
    <>
      <button disabled={!!block} onClick={() => set(F.sendToAcademy(s, p.id))}>{t("academy.back")}</button>
      <small className="fm-note">{block === "CLOSED" || block === "MAJOR" ? deskLine(s) : block ? t(`academy.back.${block}`) : t("academy.back.hint")}</small>
    </>
  );
}

/** Subir da base, com o contrato que ele assina. */
function Promote({ s, p, go }: { s: F.FmCareerState; p: RealPlayer; go: (next: F.FmCareerState) => void }) {
  const { t } = useI18n();
  const { players } = F.getUserClub(s),
    next = F.promoteAcademyProspect(s, p.id),
    full = players.length >= F.MAX_ROSTER;
  return (
    <>
      <button className="action" disabled={next === s} onClick={() => go(next)}>
        {full ? t("roster.elencoCheio", { count: players.length, maxRoster: F.MAX_ROSTER }) : t("roster.promoverKMes24Meses", { salaryK: moneyK(p.salaryK) })}
      </button>
      {!full && next === s && F.deskLock(s) && <p className="fm-note">{deskLine(s)}</p>}
    </>
  );
}

/** O que o reforço rendeu até aqui, com o que custou. Menos de oito séries ainda não dá veredito. */
function SinceArrival({ arrival }: { arrival: F.Arrival }) {
  const { t } = useI18n();
  const { total, won, ratingSum } = arrival.since;
  return (
    <section>
      <h3>{t("mesa.since")}</h3>
      <p>
        <b>{total ? `${t("mesa.since.record", { won, total })} · ${t("mesa.since.rating", { rating: decimal(ratingSum / total, 2) })}` : t("mesa.verdict.noDebut")}</b>
        <br />
        {t("mesa.since.cost", { value: moneyK(arrival.costK), salary: moneyK(arrival.salaryK) })}.{" "}
        {arrival.verdict ? t(VERDICT[arrival.verdict]) : total > 0 && t("mesa.verdict.wait", { n: Math.max(1, F.VERDICT_SERIES - total) })}
      </p>
    </section>
  );
}

/** Renovar abre a mesa com ele; colocar à venda custa moral e traz propostas; rescindir custa caixa e tira ele na hora. */
function Deal({ p, s, set, onLeave }: Props & { p: RealPlayer; onLeave: () => void }) {
  const { t } = useI18n();
  const talk = F.tableFor(s, p.id),
    blocker = talk ? null : F.tableBlocker(s, "RENOVACAO", p.id),
    [low, high] = F.salaryRange(s, p),
    listed = F.isListed(s, p.id),
    closed = F.listBlocker(s, p),
    clubs = F.listingClubs(s, p).length,
    worth = F.saleValueK(s, p),
    [cheap, fair] = F.LISTED_PRICE,
    morale = `−${Math.abs(F.listingMorale(p))}`,
    shut = F.releaseBlocker(s, p),
    // O motivo que a renovação ou a venda já escreveu não se repete.
    told = shut === "MAJOR" ? closed === "MAJOR" : shut === "CLOSED" && (F.opensLater(blocker) || (closed === "CLOSED" && !listed));
  return (
    <>
      {F.opensLater(blocker) ? <LaterButton s={s} set={set} id={p.id} /> : (
        <button className="action" disabled={!!blocker} onClick={() => sit({ s, set }, p.id, "RENOVACAO")}>
          {t(talk ? "mesa.sitAgain" : "roster.renovarContrato")}
        </button>
      )}
      <small className="fm-note">{blocker ? blockText(s, blocker, p.id) : !talk && t("roster.renovarFaixa", { low: moneyK(low), high: moneyK(high) })}</small>
      {listed ? (
        <>
          <button onClick={() => set(F.unlistPlayer(s, p.id))}>{t("roster.vitrineSair")}</button>
          <small className="fm-note">{closed === "MAJOR" ? blockText(s, "TRAVA", p.id) : t("roster.vitrineAberta")}</small>
        </>
      ) : closed ? (
        <>
          <button disabled>{t("roster.vitrine")}</button>
          {/* Mercado fechado, ou jogador que já foi embora: o motivo já está logo acima, no contrato. */}
          {!(F.hasLeft(p) || (closed === "CLOSED" && F.opensLater(blocker))) && (
            <small className="fm-note">{closed === "FROZEN" ? t("fm.reason.frozen") : closed === "MAJOR" ? blockText(s, "TRAVA", p.id) : closed === "CLOSED" ? deskLine(s) : t("roster.vitrineSemValor", { weeks: F.RESALE_LOCK })}</small>
          )}
        </>
      ) : F.canList(s, p) && (
        <details>
          <summary>{t("roster.vitrine")}</summary>
          <p>{t(clubs ? "roster.vitrineCusto" : "roster.vitrineVazia", { value: morale, clubs, low: moneyK(Math.round(worth * cheap)), high: moneyK(Math.round(worth * fair)) })}</p>
          <button onClick={() => set(F.listPlayer(s, p.id))}>{t("roster.vitrine")}</button>
        </details>
      )}
      {F.hasLeft(p) ? null : shut ? (
        <>
          <button disabled>{t("roster.rescindir")}</button>
          {!told && <small className="fm-note">{shut === "MAJOR" ? blockText(s, "TRAVA", p.id) : shut === "CLOSED" ? deskLine(s) : saleReason(shut)}</small>}
        </>
      ) : <Release p={p} s={s} go={() => { onLeave(); set(F.releasePlayer(s, p.id)); }} />}
    </>
  );
}

/** Rescindir em dois passos: o que custa, a folha nova e quem sente, e só depois o botão. */
function Release({ p, s, go }: { p: RealPlayer; s: F.FmCareerState; go: () => void }) {
  const { t } = useI18n();
  const costK = F.severanceK(p),
    cost = moneyK(costK),
    left = F.getUserClub(s).balanceK - costK;
  return (
    <details>
      <summary>{t("roster.rescindir")}</summary>
      <p>{t("roster.rescindirConta", { cost, count: formatNumber(F.severanceMonths(p)), rest: moneyK(p.salaryK * p.contractMonths) })}</p>
      <SaleEffects s={s} player={p} cashK={-costK} />
      {left < 0 && <p className="bad">{t("staff.demitirVermelho", { balance: moneyK(left), value: F.DEBT_MONTH })}</p>}
      <button onClick={go}>{t("roster.rescindirPor", { cost })}</button>
    </details>
  );
}
