import { useState } from "react";
import type { ReactNode } from "react";
import { td, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { ageText } from "../../../data/realTeams";
import type { RealClub, RealPlayer } from "../../../data/realTeams";
import * as F from "../../../engine/career/fmCareer";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { fmHref, goTo } from "../fmRoutes";
import { dayFull } from "../fmText";
import { ROLE } from "../roles";
import { cash as moneyK } from "../spotText";
import { heatText, promiseLabel, snap, stepOf, TEMPER, temperHint, toneOf, withUnit } from "./dealText";
import { Effect } from "./Effect";
import { Lever, Stepper } from "./Levers";
import { bondText, lineBlockText, lineProblemText, lineSay, lineWillText, mateNick, moneyMoved, movedText, reasonText, seatNo, signedText } from "./lineText";
import { usePress } from "./press";
import "./deal.css";
import "./line.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };

/** A line de outro clube: a escolha de quem vem, a conversa com o clube, a conversa com cada um e a assinatura. */
export default function LineScene({ s, set, id }: Props & { id: string }) {
  const club = s.clubs.find((c) => c.id === id),
    open = F.openLineDeal(s),
    deal = F.findLineDeal(s, id) ?? (open?.clubId === id && open.side === "COMPRA" ? open : F.lineDeals(s).find((d) => d.clubId === id && d.side === "COMPRA" && d.closedDay === F.absDay(s)));
  if (deal) return deal.side === "VENDA" ? <OurLine s={s} set={set} deal={deal} /> : <Deal key={deal.id} s={s} set={set} deal={deal} />;
  return club ? <Pick s={s} set={set} club={club} /> : null;
}

function Head({ title, steps, at, due }: { title: string; steps?: TranslationKey[]; at?: number; due?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="deal-head">
      <a className="fm-goto" href={fmHref("mercado")}>← {t("career.mercado")}</a>
      <h1>{title}</h1>
      {steps && (
        <ol className="deal-steps" aria-label={t("mesa.steps")}>
          {steps.map((step, i) => <li key={step} data-done={i < at! || undefined} aria-current={i === at ? "step" : undefined}>{t(step)}</li>)}
        </ol>
      )}
      {due}
    </div>
  );
}
const STEPS: TranslationKey[] = ["line.step.team", "mesa.step.club", "line.step.five", "mesa.step.sign"];

function Due({ s, deal }: { s: F.FmCareerState; deal: F.LineDeal }) {
  const { t } = useI18n(),
    today = F.absDay(s);
  if (deal.status !== "ABERTA") return null;
  return (
    <p className="deal-due" data-today={(deal.heldSince === undefined && deal.dueDay === today) || undefined}>
      {deal.heldSince !== undefined ? t("desk.daysLeft", { days: deal.dueDay - deal.heldSince }) : deal.dueDay === today ? t("mesa.dueToday") : t("mesa.due", { day: dayFull(deal.dueDay) })}
    </p>
  );
}

/** Um dos cinco, em pé ao lado dos outros. */
function Face({ s, p, clubId, state, on, note, sub, onPick, label }: {
  s: F.FmCareerState; p: RealPlayer; clubId: string; state?: "TOPOU" | "NAO" | "FALTA"; on?: boolean; note: ReactNode; sub?: ReactNode; onPick?: () => void; label?: string;
}) {
  const body = (
    <>
      <Portrait nick={p.nick} playerId={p.id} originalClubId={clubId} displayClubId={clubId} size="lg" clubs={s.clubs} />
      <span className="line-who">
        <b>{p.nick}</b>
        <small>{td(ROLE[p.role])} · {F.formatScoutedRange(F.getScoutedLevels(s, p).overall)}</small>
        {sub && <small className="line-tie">{sub}</small>}
      </span>
      <span className="line-note">{note}</span>
    </>
  );
  return (
    <li data-state={state} data-on={on || undefined}>
      {onPick ? <button type="button" aria-pressed={!!on} aria-label={label} onClick={onPick}>{body}</button> : <div>{body}</div>}
    </li>
  );
}

const roleOf = (deal: { captainId?: string; duo?: [string, string]; seats: F.LineSeat[] }, id: string, t: ReturnType<typeof useI18n>["t"]) =>
  (deal.captainId === id ? t("line.captain") : deal.duo?.includes(id) && mateNick(deal, id) ? t("line.duo", { nick: mateNick(deal, id) }) : undefined);

// ─── Quem vem ────────────────────────────────────────────────────────────────

function Pick({ s, set, club }: Props & { club: RealClub }) {
  const { t } = useI18n(),
    five = F.lineOf(club),
    [out, leave] = useState<string[]>([]),
    ids = five.filter((p) => !out.includes(p.id)).map((p) => p.id),
    quote = F.quoteLine(s, club, ids),
    blocker = F.lineBlocker(s, club.id, ids),
    captain = F.captainOf(five),
    temper = F.lineTemper(club),
    bond = F.lineBond(s, club.id, ids),
    toggle = (id: string) => leave(out.includes(id) ? out.filter((x) => x !== id) : [...out, id]);
  return (
    <div className="deal whole">
      <Head title={t("line.title", { club: club.name })} steps={STEPS} at={0} />
      <p className="line-lead" tabIndex={-1} data-fm-focus>{t("line.pick")}</p>
      <ol className="line-five">
        {five.map((p) => {
          const inside = ids.includes(p.id),
            will = F.lineWill(s, { clubId: club.id, playerIds: ids }, p),
            far = F.wontCome(s, { clubId: club.id, playerIds: ids }, p, will);
          return (
            <Face
              key={p.id} s={s} p={p} clubId={club.id} on={inside} state={inside ? (far ? "NAO" : "FALTA") : "NAO"} onPick={() => toggle(p.id)}
              sub={p.id === captain?.id ? t("line.captain") : undefined}
              note={<><b>{t(!inside ? "line.out" : far ? "line.seat.NAO" : "line.in", { club: club.name })}</b><small>{far ? t("line.no.NAO_QUER") : `${t("mesa.willCome")}: ${will.score}`}</small></>}
            />
          );
        })}
      </ol>
      <div className="deal-cols">
        <div className="deal-main">
          <div className="line-quote">
            <b>{t("line.range", { low: moneyK(quote.range[0]), high: moneyK(quote.range[1]) })}</b>
            <span>{t("line.sum", { value: moneyK(quote.sumK) })}</span>
          </div>
          {ids.length >= F.CORE && <div className="line-quote"><b>{t("line.chem.day", { whole: bond.whole })}</b><span>{bondText(bond)}</span></div>}
          <Reasons list={quote.reasons} />
        </div>
        <div className="deal-side">
          <h2>{t("mesa.across")}</h2>
          <ul className="deal-facts">
            <li><b>{t(TEMPER[temper])}</b><span>{temperHint("clube", temper)}</span></li>
            <li><b>{t("career.caixa")}: {moneyK(F.getUserClub(s).balanceK)}</b><span>{t("line.rank.note", { rank: F.getUserClub(s).vrsRank })}</span></li>
          </ul>
        </div>
      </div>
      <div className="deal-foot" data-fm-answers>
        <p className="deal-forecast" data-bad={!!blocker || undefined} role="status">
          <b>{blocker ? lineBlockText(s, club.id, ids, blocker) : t("line.start.note")}</b>
        </p>
        <button type="button" className="fm-choice deal-send" data-main={!(blocker) || undefined} disabled={!!blocker} onClick={() => set(F.openLine(s, club.id, ids))}>{t("line.start")}</button>
      </div>
    </div>
  );
}

function Reasons({ list }: { list: F.LineReason[] }) {
  const { t } = useI18n();
  return (
    <div className="line-why">
      <h2>{t("line.why")}</h2>
      <ul>
        {list.map((r) => <li key={r.code} data-tone={r.pct < 0 ? "up" : "down"}><b>{signedText(r.pct)}%</b><span>{reasonText(r)}</span></li>)}
      </ul>
    </div>
  );
}

// ─── A conversa ──────────────────────────────────────────────────────────────

function Deal({ s, set, deal }: Props & { deal: F.LineDeal }) {
  const { t } = useI18n(),
    live = deal.status === "ABERTA",
    lock = live ? F.lineLock(s, deal) : null,
    pack = deal.playerIds.flatMap((id) => F.findPlayer(s, id)?.player ?? []),
    club = deal.stage === "CLUBE",
    next = deal.seats.find((x) => x.status === "FALTA"),
    [draft, edit] = useState<{ turn: number; terms: F.LineTerms }>(),
    terms = draft?.turn === deal.turns.length ? draft.terms : F.lineDraft(s, deal),
    look = live ? F.previewLine(s, deal.id, club ? terms : undefined) : null,
    [chosen, choose] = useState(""),
    [asking, ask] = useState(false),
    talking = deal.seats.find((x) => x.playerId === chosen && x.status === "FALTA") ?? (deal.captainId && deal.seats.find((x) => x.playerId === deal.captainId && x.status === "FALTA")) ?? next,
    who = talking && pack.find((p) => p.id === talking.playerId),
    at = !live ? 4 : club ? 1 : look && !look.problem ? 3 : 2;
  return (
    <div className="deal whole" data-status={deal.status}>
      <Head title={t("line.title", { club: deal.clubName })} steps={STEPS} at={at} due={<Due s={s} deal={deal} />} />
      {lock && <p className="deal-paused" role="status">{lineBlockText(s, deal.clubId, deal.playerIds, F.deskLock(s) ? "MESA_FECHADA" : F.deskLock(s, deal.clubId) ? "CLUBE_EM_CAMPO" : "TRAVA")}</p>}
      <div className="line-word">
        <span className="fm-crest"><Logo id={deal.clubId} clubs={s.clubs} /></span>
        <p className="deal-line" key={deal.turns.length} tabIndex={-1} data-fm-focus aria-live="polite">
          {live ? lineSay(deal) : t(`line.end.${deal.status}` as TranslationKey, { club: deal.rival?.name ?? deal.clubName })}
        </p>
        {!club && live && (
          <p className="line-tally"><b>{t("line.count", { n: look?.agreed ?? 0, total: deal.seats.length })}</b><span>{t("line.need", { n: F.neededOf(deal.playerIds) })}</span></p>
        )}
      </div>
      <ol className="line-five">
        {pack.map((p) => {
          const seat = deal.seats.find((x) => x.playerId === p.id),
            mate = seat && deal.duo?.includes(p.id) ? deal.seats.find((x) => x.playerId !== p.id && deal.duo!.includes(x.playerId)) : undefined;
          return (
            <Face
              key={p.id} s={s} p={p} clubId={p.clubId} state={seat?.status ?? "FALTA"} on={live && !club && seat === talking} sub={roleOf({ ...deal, seats: seatsOf(deal, pack) }, p.id, t)}
              onPick={live && seat?.status === "FALTA" ? () => { choose(p.id); ask(false); } : undefined}
              note={!seat ? <small>{t("mesa.willCome")}: {F.lineWill(s, deal, p).score}</small>
                : seat.status === "NAO" ? <><b>{t("line.seat.NAO")}</b><small>{seatNo(deal, seat)}</small></>
                  : seat.status === "TOPOU" ? <><b>{t("line.seat.TOPOU", { value: moneyK(seat.terms!.salaryK) })}</b><small>{mate && mate.status !== "TOPOU" ? t("line.seat.wait", { nick: mate.nick }) : t("mesa.piece.months", { value: seat.terms!.months })}</small></>
                    : <b>{seat.counter ? t("line.seat.PEDE", { value: moneyK(seat.counter.salaryK) }) : t("line.seat.FALTA")}</b>}
            />
          );
        })}
      </ol>
      {live && look && (
        <fieldset className="deal-hold" disabled={!!lock}>
          <div className="deal-cols">
            <div className="deal-main">
              {club ? <ClubSide s={s} deal={deal} terms={terms} edit={(next) => edit({ turn: deal.turns.length, terms: next })} />
                : talking && who ? <SeatSide key={`${who.id}-${talking.round}`} s={s} set={set} deal={deal} seat={talking} player={who} />
                  : !look.problem && <p className="line-lead">{t("line.sign.ready")}</p>}
              <Mine s={s} set={set} deal={deal} look={look} />
            </div>
            <After s={s} deal={deal} look={look} />
          </div>
          {club ? <ClubFoot s={s} set={set} deal={deal} terms={terms} veto={look.board.word} asking={asking} ask={ask} /> : <SignFoot s={s} set={set} deal={deal} look={look} asking={asking} ask={ask} />}
        </fieldset>
      )}
      {!live && <p><a className="fm-choice" data-main href={fmHref(deal.status === "ASSINADA" ? "elenco" : "mercado")}>{t(deal.status === "ASSINADA" ? "career.elenco" : "career.mercado")}</a></p>}
    </div>
  );
}
/** Antes de os jogadores sentarem, a dupla já tem nome. */
const seatsOf = (deal: F.LineDeal, pack: RealPlayer[]): F.LineSeat[] =>
  (deal.seats.length ? deal.seats : pack.map((p) => ({ playerId: p.id, nick: p.nick, status: "FALTA", terms: null, counter: null, round: 0, code: "ABERTURA" })));

type Asking = { asking: boolean; ask: (on: boolean) => void };

/** O que custa sair, e a confirmação. */
function Leaving({ s, set, deal, ask }: Props & { deal: F.LineDeal; ask: Asking["ask"] }) {
  const { t } = useI18n(),
    cost = F.leaveCost(deal);
  return (
    <>
      <p className="deal-forecast" role="status">
        <b>{cost.sour ? t("line.leave.cost", { club: deal.clubName, weeks: cost.days / 7 }) : t("line.leave.free")}</b>
        <span>{[cost.agreed > 0 && t("line.leave.agreed", { n: cost.agreed }), cost.rival && t("line.leave.rival", { club: cost.rival })].filter(Boolean).join(" ")}</span>
      </p>
      <button type="button" className="fm-choice" autoFocus onClick={() => ask(false)}>{t("mesa.thinkAgain")}</button>
      <button type="button" className="fm-choice" data-main onClick={() => { set(F.leaveLine(s, deal.id)); goTo(fmHref("mercado")); }}>{t("line.leave")}</button>
    </>
  );
}

function ClubSide({ s, deal, terms, edit }: { s: F.FmCareerState; deal: F.LineDeal; terms: F.LineTerms; edit: (next: F.LineTerms) => void }) {
  const { t } = useI18n(),
    user = F.getUserClub(s),
    seller = s.clubs.find((c) => c.id === deal.clubId)!,
    { range } = F.quoteLine(s, seller, deal.playerIds, deal.origin),
    worth = F.lineWorth(s, deal, terms),
    credit = F.lineCreditK(s),
    purse = F.linePurseK(s, deal),
    owners = F.lineBackingK(s, deal),
    coach = F.lineCoach(s, seller),
    move = (k: "cashK" | "laterK", max: number) => (dir: 1 | -1) => {
      const step = stepOf(dir < 0 ? terms[k] - 0.1 : terms[k]);
      edit({ ...terms, [k]: Math.min(max, Math.max(0, snap(terms[k] + dir * step, step))) });
    };
  return (
    <>
      <div className="line-quote">
        <b>{t("line.range", { low: moneyK(range[0]), high: moneyK(range[1]) })}</b>
        <span>{t("line.worth", { value: moneyK(Math.round(worth.totalK)) })}</span>
      </div>
      <div className="deal-levers">
        <h2>{t("mesa.ourOffer")}</h2>
        <Lever label={t("mesa.lever.cashK")} hint={[t("mesa.hint.cash", { cash: moneyK(user.balanceK) }), owners > 0 && t("line.owners.hint", { limit: moneyK(owners), rank: F.askedRank(s.rebuild!, true) })].filter(Boolean).join(" ")} main>
          <Stepper label={t("mesa.lever.cashK")} value={moneyK(terms.cashK)} less={terms.cashK > 0} more={terms.cashK < purse} onMove={move("cashK", purse)} />
        </Lever>
        {credit >= 6 && (
          <Lever label={t("line.later")} hint={t("line.later.note", { month: moneyK(Math.round((terms.laterK / F.LINE_MONTHS) * 2) / 2), limit: moneyK(Math.floor(credit)) })}>
            <Stepper label={t("line.later")} value={moneyK(terms.laterK)} less={terms.laterK > 0} more={terms.laterK < Math.floor(credit)} onMove={move("laterK", Math.floor(credit))} />
          </Lever>
        )}
        <Lever label={t("line.swaps")} hint={t("mesa.hint.swap")}>
          <span className="deal-seg line-swaps">
            {F.swappable(s).map((p) => {
              const on = terms.swapIds.includes(p.id);
              return <button key={p.id} type="button" aria-pressed={on} onClick={() => edit({ ...terms, swapIds: on ? terms.swapIds.filter((x) => x !== p.id) : [...terms.swapIds, p.id] })}>{p.nick} <small>{p.overall}</small></button>;
            })}
          </span>
        </Lever>
        {coach && (
          <Lever label={t("line.coach")} hint={t("line.coach.note", { level: coach.level, value: moneyK(F.coachPriceK(coach)), salary: moneyK(coach.salaryK) })}>
            <span className="deal-seg"><button type="button" aria-pressed={terms.coach} onClick={() => edit({ ...terms, coach: !terms.coach })}>{t("line.coach.take", { name: coach.name })}</button></span>
          </Lever>
        )}
      </div>
    </>
  );
}

function ClubFoot({ s, set, deal, terms, veto, asking, ask }: Props & Asking & { deal: F.LineDeal; terms: F.LineTerms; veto: F.BoardWord }) {
  const { t } = useI18n(),
    press = usePress(`${deal.turns.length}`),
    problem = F.lineTermsProblem(s, deal, terms),
    [worst, best] = F.forecastLine(s, deal, terms),
    same = !!deal.counter && JSON.stringify(deal.counter) === JSON.stringify(terms);
  return (
    <div className="deal-foot" data-fm-answers data-asking={asking ? "SAIDA" : undefined}>
      {asking ? <Leaving s={s} set={set} deal={deal} ask={ask} /> : (
        <>
          <p className="deal-forecast" data-bad={!!problem || undefined} role="status">
            <b>{problem ? t(`line.problem.${problem}` as TranslationKey, { max: F.MAX_ROSTER }) : same ? t("mesa.send.accept") : worst === best ? t("mesa.send.one", { a: heatText(best) }) : t("mesa.send.range", { a: heatText(worst), b: heatText(best) })}</b>
            <span>{t("mesa.patience", { n: deal.patience, total: F.TABLE_ROUNDS })}</span>
            {/* Depois do acerto o preço não muda: o veto aparece antes. */}
            {!problem && (veto === "VETO_CAIXA" || veto === "VETO_FOLHA") && <em>{t(`line.problem.${veto}`)}</em>}
            {!same && !problem && deal.patience <= 1 && <em>{t("mesa.risk.last")}</em>}
          </p>
          <button type="button" className="fm-choice" onClick={() => ask(true)}>{t("line.leave")}</button>
          <button type="button" className="fm-choice deal-send" data-main={!(problem) || undefined} disabled={!!problem} {...press(() => set(same ? F.acceptLineCounter(s, deal.id) : F.sendLineTerms(s, deal.id, terms)))}>
            {same ? t("mesa.accept", { value: moneyK(terms.cashK) }) : t("mesa.send")}
          </button>
        </>
      )}
    </div>
  );
}

function SeatSide({ s, set, deal, seat, player: p }: Props & { deal: F.LineDeal; seat: F.LineSeat; player: RealPlayer }) {
  const { t } = useI18n(),
    range = F.seatRange(s, deal, p),
    [terms, edit] = useState<F.PlayerTerms>(seat.counter ?? seat.terms ?? F.draftSeat(s, deal, p)),
    press = usePress(`${p.id}-${seat.round}`),
    same = !!seat.counter && JSON.stringify(seat.counter) === JSON.stringify(terms),
    problem = F.seatProblem(s, p, terms),
    promises = F.promiseOptions(s, p),
    { score, reasons } = F.lineWill(s, deal, p),
    mate = deal.duo?.includes(p.id) ? deal.duo.find((x) => x !== p.id) : undefined,
    gone = mate ? [p.id, mate] : [p.id],
    off = gone.reduce((sum, id) => sum + (deal.parts[id] ?? 0), 0) / Math.max(1, deal.playerIds.reduce((sum, id) => sum + (deal.parts[id] ?? 0), 0)) * (deal.terms.cashK + deal.terms.laterK),
    leader = deal.seats.find((x) => x.playerId === deal.captainId),
    step = range[1] < 20 ? 0.5 : 1;
  return (
    <div className="line-seat">
      <p className="deal-who" key={p.id}>{t("solo.anos", { role: td(ROLE[p.role]), age: ageText(p) })}</p>
      <p className="line-ask" aria-live="polite">{t(!seat.counter ? "line.open" : seat.round >= F.TABLE_ROUNDS - 1 ? "line.askFinal" : "line.ask", { nick: p.nick, value: moneyK(seat.counter?.salaryK ?? 0) })}</p>
      {leader?.status === "FALTA" && leader.playerId !== p.id && <p className="fm-note">{t("line.first", { nick: leader.nick })}</p>}
      <div className="deal-levers">
        <Lever label={t("mesa.lever.salaryK")} main hint={`${t("mesa.range.jogador", { low: moneyK(range[0]), high: moneyK(range[1]) })}. ${t("mesa.hint.salaryThere", { now: moneyK(p.salaryK), club: deal.clubName })}`}>
          <Stepper label={t("mesa.lever.salaryK")} value={moneyK(terms.salaryK)} less={terms.salaryK > 1} more onMove={(dir) => edit({ ...terms, salaryK: Math.max(1, snap(terms.salaryK + dir * step, step)) })} />
        </Lever>
        <Lever label={t("mesa.lever.months")} hint={t(p.age >= 28 ? "mesa.hint.monthsLong" : p.age <= 22 ? "mesa.hint.monthsShort" : "mesa.hint.monthsAny")}>
          <span className="deal-seg" data-months>
            {F.CONTRACT_TERMS.map((m) => <button key={m} type="button" aria-pressed={terms.months === m} aria-label={t("mesa.piece.months", { value: m })} onClick={() => edit({ ...terms, months: m })}>{m}</button>)}
          </span>
        </Lever>
        {promises.length > 0 && (
          <Lever label={t("mesa.lever.promise")} hint={t("mesa.hint.noPromise")}>
            <span className="deal-seg">
              {promises.map((x) => <button key={x} type="button" aria-pressed={terms.promise === x} onClick={() => edit({ ...terms, promise: terms.promise === x ? null : x })}>{promiseLabel(x)}</button>)}
            </span>
          </Lever>
        )}
      </div>
      <div className="line-act">
        <button type="button" className="fm-choice" data-main disabled={!!problem} {...press(() => set(same ? F.acceptSeatCounter(s, deal.id, p.id) : F.sendSeatTerms(s, deal.id, p.id, terms)))}>
          {same ? t("mesa.accept", { value: moneyK(terms.salaryK) }) : t("mesa.send")}
        </button>
        <span>{t("mesa.round", { n: Math.min(F.TABLE_ROUNDS, seat.round + 1), total: F.TABLE_ROUNDS })}</span>
        {F.canDrop(deal, p.id) && (
          <span className="line-drop">
            <button type="button" className="fm-textlink" onClick={() => set(F.dropSeat(s, deal.id, p.id))}>{t("line.drop")}</button>
            <small>{t(mate ? "line.drop.both" : "line.drop.note", { club: deal.clubName, nick: p.nick, mate: mateNick(deal, p.id), value: moneyK(Math.round(off)) })}</small>
          </span>
        )}
      </div>
      <details className="line-will">
        <summary>{t("mesa.willCome")}: <b>{score}</b></summary>
        <ul>{reasons.slice(0, 6).map((r) => <li key={r.code} data-tone={toneOf(r.delta)}><b>{signedText(r.delta)}</b> {lineWillText(r)}</li>)}</ul>
      </details>
    </div>
  );
}

/** O destino de quem já era nosso. */
function Mine({ s, set, deal, look }: Props & { deal: F.LineDeal; look: F.LineForecast }) {
  const { t } = useI18n(),
    { players } = F.getUserClub(s),
    fates = F.fatesOf(s, deal, look.outcome.came.length);
  if (!players.length) return null;
  return (
    <div className="line-mine">
      <h2>{t("line.mine")}</h2>
      <p className="fm-note">{t("line.mine.note", { max: F.MAX_ROSTER })}</p>
      <ul>
        {players.map((p) => {
          const exit = look.outcome.exits.find((x) => x.id === p.id),
            fixed = deal.terms.swapIds.includes(p.id) || !!p.loan;
          return (
            <li key={p.id}>
              <Portrait nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
              <span>
                <b>{p.nick} <small>{p.overall}</small></b>
                <small data-tone={exit && exit.amountK < 0 ? "down" : undefined}>
                  {!exit ? t(look.outcome.benched.includes(p.nick) ? "line.exit.banco" : "line.exit.fica")
                    : t(exit.how === "RESCINDIDO" && fates[p.id] === "VENDE" ? "line.exit.semCompra" : `line.exit.${exit.how}`, { club: exit.to ?? "", value: moneyK(Math.abs(exit.amountK)) })}
                </small>
              </span>
              {!fixed && (
                <span className="deal-seg">
                  {(["FICA", "VENDE", "RESCINDE"] as const).map((f) => <button key={f} type="button" aria-pressed={fates[p.id] === f} onClick={() => set(F.setFate(s, deal.id, p.id, f))}>{t(`line.fate.${f}`)}</button>)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** O efeito no caixa, no time, na torcida e no clube que vendeu. */
function After({ s, deal, look: { outcome: o, board } }: { s: F.FmCareerState; deal: F.LineDeal; look: F.LineForecast }) {
  const { t } = useI18n(),
    user = F.getUserClub(s),
    seller = s.clubs.find((c) => c.id === deal.clubId),
    veto = board.word === "VETO_CAIXA" || board.word === "VETO_FOLHA",
    pp = Math.round(o.fieldPp);
  return (
    <div className="deal-side">
      <h2>{t("line.after")}</h2>
      {deal.seats.some((x) => x.status === "FALTA") || deal.stage === "CLUBE" ? <p className="fm-note">{t("line.after.note")}</p> : null}
      <ul className="deal-effects">
        <Effect label={t("career.caixa")} value={moneyMoved(o.balanceK)} tone={toneOf(o.balanceK[1] - o.balanceK[0])} />
        {o.ownersK > 0 && <Effect label={t("line.owners")} value={`+${moneyK(o.ownersK)}`} tone="up" note={t("line.owners.note", { rank: F.askedRank(s.rebuild!, true), before: F.askedRank(s.rebuild!, false) })} />}
        {o.laterK > 0 && <Effect label={t("line.months")} value={t("line.months.value", { value: moneyK(o.monthK) })} tone="down" note={t("line.months.note")} />}
        <Effect label={t("mesa.close.payroll")} value={moneyMoved(o.payrollK)} tone={toneOf(o.payrollK[0] - o.payrollK[1])} />
        <Effect
          label={t("line.board")} value={t(`line.board.${board.word}`)} tone={veto ? "down" : board.word === "SIM" ? "up" : undefined}
          note={board.word === "VETO_FOLHA" ? t("line.board.wage", { value: moneyK(board.payrollK), sponsor: moneyK(board.sponsorK) }) : board.word === "VETO_CAIXA" ? t("line.board.cash", { value: moneyK(board.needK) })
            : `${t("line.board.months", { months: Math.floor(board.months) })}${board.word === "APERTADO" ? ` ${t("line.board.tight")}` : ""}`}
        />
        {user.players.length >= 5 && <Effect label={t("mesa.close.field")} value={withUnit(signedText(pp))} tone={toneOf(pp)} />}
        <Effect label={t("career.quimica")} value={movedText(o.chemistry)} tone={toneOf(o.chemistry[1] - o.chemistry[0])} note={bondText(o.bond)} />
        <Effect label={t("mesa.close.fans")} value={signedText(o.fans)} tone={toneOf(o.fans)} note={t("line.fans.note")} />
        <Effect label={t("line.rank")} value={`#${user.vrsRank}`} note={t("line.rank.note", { rank: user.vrsRank })} />
        {seller && <Effect label={t("line.them", { club: deal.clubName })} value={t("line.them.value")} note={t("line.them.note", { bench: o.rebuilt.bench, free: o.rebuilt.free, youth: o.rebuilt.youth, rank: seller.vrsRank })} />}
      </ul>
    </div>
  );
}

function SignFoot({ s, set, deal, look, asking, ask }: Props & Asking & { deal: F.LineDeal; look: F.LineForecast }) {
  const { t } = useI18n(),
    press = usePress(`${look.agreed}-${look.problem}`),
    pending = deal.seats.some((x) => x.status === "FALTA"),
    { cashK, laterK } = look.outcome;
  return (
    <div className="deal-foot" data-fm-answers data-asking={asking ? "SAIDA" : undefined}>
      {asking ? <Leaving s={s} set={set} deal={deal} ask={ask} /> : (
        <>
          <p className="deal-forecast" data-bad={!!look.problem || undefined} role="status">
            <b>{look.problem ? lineProblemText(deal, look, look.problem, s) : t("line.sign.ready")}</b>
            <span>{t("line.agreed", { value: moneyK(cashK + laterK) })}{!look.problem && pending && ` · ${t("line.sign.rest", { club: deal.clubName })}`}</span>
          </p>
          <button type="button" className="fm-choice" onClick={() => ask(true)}>{t("line.leave")}</button>
          <button type="button" className="fm-choice deal-send" data-main={!(look.problem) || undefined} disabled={!!look.problem} {...press(() => set(F.signLine(s, deal.id)))}>{t("line.sign", { n: Math.max(look.agreed, look.needed) })}</button>
        </>
      )}
    </div>
  );
}

// ─── A nossa line na mira ────────────────────────────────────────────────────

function OurLine({ s, set, deal }: Props & { deal: F.LineDeal }) {
  const { t } = useI18n(),
    live = deal.status === "ABERTA",
    [scope, pick] = useState<"LINE" | "CORE">("LINE"),
    sale = live ? F.previewLineSale(s, deal.id, scope) : null,
    lock = live ? F.lineLock(s, deal) : null,
    press = usePress(`${deal.turns.length}-${scope}`),
    going = new Set(scope === "LINE" ? deal.playerIds : F.coreOf(s)),
    tempted = F.temptedBy(s, deal),
    trust = F.refusalTrust(s, deal),
    close = (next: F.FmCareerState) => set(next);
  return (
    <div className="deal whole" data-status={deal.status}>
      <Head title={t("line.titleOurs", { club: deal.clubName })} due={<Due s={s} deal={deal} />} />
      {lock && <p className="deal-paused" role="status">{lineBlockText(s, deal.clubId, deal.playerIds, F.deskLock(s) ? "MESA_FECHADA" : F.deskLock(s, deal.clubId) ? "CLUBE_EM_CAMPO" : "TRAVA")}</p>}
      <div className="line-word">
        <span className="fm-crest"><Logo id={deal.clubId} clubs={s.clubs} /></span>
        <p className="deal-line" key={deal.turns.length} tabIndex={-1} data-fm-focus aria-live="polite">{live ? lineSay(deal) : t(deal.status === "ASSINADA" ? "line.end.VENDIDA" : (`line.end.${deal.status}` as TranslationKey), { club: deal.clubName })}</p>
      </div>
      {live && sale && (
        <fieldset className="deal-hold" disabled={!!lock}>
          <ol className="line-five">
            {F.lineOf(F.getUserClub(s)).map((p) => <Face key={p.id} s={s} p={p} clubId={p.clubId} state={going.has(p.id) ? "FALTA" : "NAO"} note={<b>{t(going.has(p.id) ? "line.in" : "line.exit.fica")}</b>} />)}
          </ol>
          <div className="deal-cols">
            <div className="deal-main">
              <span className="deal-seg" data-wide role="group">
                {(["LINE", "CORE"] as const).map((x) => <button key={x} type="button" aria-pressed={scope === x} onClick={() => pick(x)}>{t(x === "LINE" ? "line.sale.all" : "line.sale.core")}</button>)}
              </span>
              <div className="line-mine">
                <h2>{t("line.sale.back")}</h2>
                <ul>
                  {sale.back.map((p) => (
                    <li key={p.id}>
                      <Portrait nick={p.nick} playerId={p.id} displayClubId={deal.clubId} clubs={s.clubs} size="sm" />
                      <span><b>{p.nick} <small>{F.formatScoutedRange(F.getScoutedLevels(s, p).overall)}</small></b><small>{td(ROLE[p.role])} · {moneyK(p.salaryK)}</small></span>
                    </li>
                  ))}
                </ul>
              </div>
              <ul className="deal-facts">
                <li><span>{t("line.sale.stays", { value: signedText(F.REFUSE_MORALE.stays) })}</span></li>
                {tempted.length > 0 && <li data-tone="down"><span>{t("line.sale.tempted", { names: tempted.map((p) => p.nick).join(", "), value: signedText(F.REFUSE_MORALE.tempted) })}</span></li>}
                {trust !== 0 && <li data-tone="down"><span>{t("line.sale.trust", { value: signedText(trust) })}</span></li>}
              </ul>
            </div>
            <div className="deal-side">
              <h2>{t("line.after")}</h2>
              <ul className="deal-effects">
                <Effect label={t("career.caixa")} value={moneyMoved([F.getUserClub(s).balanceK, F.getUserClub(s).balanceK + sale.cashK])} tone="up" />
                <Effect label={t("mesa.close.payroll")} value={moneyMoved(sale.payrollK)} tone={toneOf(sale.payrollK[0] - sale.payrollK[1])} />
                <Effect label={t("mesa.close.field")} value={withUnit(signedText(Math.round(sale.fieldPp)))} tone={toneOf(sale.fieldPp)} />
                <Effect label={t("career.quimica")} value={movedText(sale.chemistry)} tone={toneOf(sale.chemistry[1] - sale.chemistry[0])} />
                <Effect label={t("mesa.close.fans")} value={signedText(sale.fans)} tone="down" />
                <Effect label={t("line.board")} value={signedText(sale.board)} tone={toneOf(sale.board)} />
              </ul>
            </div>
          </div>
          <div className="deal-foot" data-fm-answers>
            <p className="deal-forecast"><b>{t("mesa.cost.in", { value: moneyK(sale.cashK) })}</b><span>{scope === "CORE" ? t("line.sale.coreNote", { names: sale.out.map((p) => p.nick).join(", ") }) : !deal.round && t("line.sale.moreNote")}</span></p>
            <button type="button" className="fm-choice" onClick={() => close(F.refuseLineOffer(s, deal.id))}>{t("line.sale.no")}</button>
            {!deal.round && <button type="button" className="fm-choice" onClick={() => set(F.askMoreForOurs(s, deal.id))}>{t("line.sale.more")}</button>}
            <button type="button" className="fm-choice deal-send" data-main {...press(() => close(F.sellOurLine(s, deal.id, scope)))}>{t(scope === "LINE" ? "line.sale.all" : "line.sale.core")}</button>
          </div>
        </fieldset>
      )}
      {!live && <p><a className="fm-choice" data-main href={fmHref(deal.status === "ASSINADA" ? "elenco" : "mercado")}>{t(deal.status === "ASSINADA" ? "career.elenco" : "career.mercado")}</a></p>}
    </div>
  );
}
