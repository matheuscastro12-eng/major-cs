// A química do time: o que a semana somou e tirou, as dez duplas e o que fazer fora do servidor.
import { useEffect, useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import type { RealPlayer } from "../../../data/realTeams";
import { t as say, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import NumberShift from "../../motion/NumberShift";
import Portrait from "../../PlayerJerseyPortrait";
import { money } from "../base/baseText";
import { once } from "../deal/press";
import { dayFull, dayShort, signed, signedDecimal } from "../fmText";
import { decimal, weekOf } from "../fmWeek";
import { hasGame, loadGameTexts } from "../offgame/registry";
import OutingDialog from "../offgame/OutingDialog";
import { outName, whyText } from "./chemText";
import "./chem.css";

type Props = { s: F.FmCareerState; set: (n: F.FmCareerState) => void };
const toneOf = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : undefined);
const Mini = ({ s, p }: { s: F.FmCareerState; p: RealPlayer }) => <Portrait nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />;

export default function ChemScreen({ s, set }: Props) {
  const { t } = useI18n(), pairs = F.readPairs(s), chem = F.chemOf(s);
  const [key, pick] = useState(pairs.at(-1)?.key ?? ""), [what, choose] = useState<F.OutingId | null>(null), [ids, invite] = useState<string[] | null>(null), [game, play] = useState<F.OutingPlan | null>(null);
  const pair = pairs.find((p) => p.key === key) ?? pairs.at(-1), start = chem.week?.absWeek === F.absWeek(s) ? chem.week.chemistry : s.chemistry, moved = Math.round(s.chemistry - start);
  /** Do conselho de uma dupla direto para a atividade, com os dois na lista. */
  const send = (id: F.OutingId, guests: string[]) => {
    choose(id);
    invite(F.OUTINGS[id].max === 2 ? guests : null);
    document.getElementById("chem-plan")?.scrollIntoView({ block: "start", behavior: "auto" });
  };
  return (
    <>
    <div className="ch">
      <h1 data-fm-focus tabIndex={-1}>{t("chem.title")}</h1>
      <p className="fm-lede">{t("chem.lede")}</p>
      <section className="ch-top">
        <div className="ch-number">
          <strong><NumberShift value={Math.round(s.chemistry)} /></strong>
          <p>
            {moved !== 0 && <b data-tone={toneOf(moved)}>{t("chem.since", { value: signed(moved) })}</b>}
            <span>{t("chem.worth", { value: signedDecimal((s.chemistry - 60) * 0.04, 1) })}</span>
          </p>
        </div>
        <Statement s={s} />
      </section>
      {pair && (
        <section className="ch-map">
          <div>
            <h2>{t("chem.map")}</h2>
            <Star s={s} pairs={pairs} chosen={pair.key} pick={pick} />
          </div>
          <PairCard s={s} pair={pair} send={send} />
        </section>
      )}
      <Outings key={`${what}-${ids?.join()}`} s={s} set={set} first={what} guests={ids} play={play} />
      <Nights s={s} />
    </div>
    {game && <OutingDialog s={s} set={set} plan={game} close={() => { play(null); requestAnimationFrame(() => (document.getElementById("chem-nights") ?? document.querySelector<HTMLElement>(".ch h1"))?.focus()); }} />}
    </>
  );
}

/** O extrato desta semana, ou o da passada enquanto esta não mexeu em nada. */
function Statement({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(), now = F.absWeek(s), fresh = F.chemLedger(s, now), list = fresh.length ? fresh : F.chemLedger(s, now - 1), days = F.togetherDays(s);
  return (
    <div className="ch-state">
      <h2>{t(fresh.length || !list.length ? "chem.thisWeek" : "chem.lastWeek")}</h2>
      {list.length ? (
        <ul>{list.map((n, i) => <li key={i}><b data-tone={toneOf(n.by)}>{signed(n.by)}</b>{whyText(n)}</li>)}</ul>
      ) : <p>{t("chem.noMove")}</p>}
      {!F.isBuilding(s) && s.chemistry < F.USUAL_CHEMISTRY && <p>{days >= F.TOGETHER_DAYS ? t("chem.trained") : t("chem.train", { done: days, need: F.TOGETHER_DAYS })}</p>}
    </div>
  );
}

/** Cinco titulares em volta, uma linha por dupla: mais grossa, mais fechada. */
const SPOTS = Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * Math.PI * 2 - Math.PI / 2; return [50 + Math.cos(a) * 39, 52 + Math.sin(a) * 39] as const; });
function Star({ s, pairs, chosen, pick }: { s: F.FmCareerState; pairs: F.PairRead[]; chosen: string; pick: (key: string) => void }) {
  const { t } = useI18n(), five = F.getUserClub(s).players.filter((p) => p.isStarter), at = (id: string) => SPOTS[five.findIndex((p) => p.id === id)], nick = (id: string) => five.find((p) => p.id === id)!.nick;
  return (
    <div className="ch-star">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {pairs.map((p) => { const [a, b] = [at(p.aId), at(p.bId)]; return <line key={p.key} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} data-level={p.level} data-on={p.key === chosen || undefined} strokeWidth={0.4 + (p.affinity / 100) ** 2 * 2.6} />; })}
      </svg>
      {five.map((p, i) => (
        <span key={p.id} className="ch-face" style={{ left: `${SPOTS[i][0]}%`, top: `${SPOTS[i][1]}%` }}><Mini s={s} p={p} /><b>{p.nick}</b></span>
      ))}
      {pairs.map((p) => {
        const [a, b] = [at(p.aId), at(p.bId)];
        return (
          <button key={p.key} type="button" data-level={p.level} aria-pressed={p.key === chosen} style={{ left: `${(a[0] + b[0]) / 2}%`, top: `${(a[1] + b[1]) / 2}%` }}
            aria-label={t("chem.pairIs", { a: nick(p.aId), b: nick(p.bId), value: p.affinity, level: t(`chem.level.${p.level}`) })} onClick={() => pick(p.key)}>{p.affinity}</button>
        );
      })}
    </div>
  );
}

function PairCard({ s, pair: p, send }: { s: F.FmCareerState; pair: F.PairRead; send: (what: F.OutingId, ids: string[]) => void }) {
  const { t } = useI18n(), who = [p.aId, p.bId].map((id) => F.getUserClub(s).players.find((x) => x.id === id)!), advice = p.tip.do === "SAIR" ? p.tip.what : p.tip.do === "IDIOMA" ? "idioma" : null;
  return (
    <div className="ch-pair" aria-live="polite">
      <h2>{who[0].nick} × {who[1].nick}</h2>
      <p className="ch-level" data-level={p.level}><strong>{p.affinity}</strong><span>{t(`chem.level.${p.level}`)}{!!p.moved && <b data-tone={toneOf(p.moved)}>{t("chem.since", { value: signed(p.moved) })}</b>}</span></p>
      <ul>
        {p.good.map((w) => <li key={w} data-tone="up">{t(`chem.pair.${w}`, { weeks: p.weeks })}</li>)}
        {p.bad.map((w) => <li key={w} data-tone="down">{t(`chem.pair.${w}`, { weeks: p.weeks })}</li>)}
      </ul>
      <p>{t("chem.effect", { trade: signedDecimal(p.tradeKillBonus, 1), flash: signedDecimal(F.getTeamworkBonus(s).flashAssistBonus, 1) })}{p.trades > 0 && ` ${t("chem.trades", { count: p.trades })}`}</p>
      <p className="ch-tip">{t(`chem.tip.${p.tip.do}`)}</p>
      {advice && <button type="button" className="fm-outline" onClick={() => send(advice, [p.aId, p.bId])}>{t("chem.tipGo", { what: outName(advice) })}</button>}
    </div>
  );
}

const PERKS = ["morale", "relief", "bond", "reveals", "language", "caller"] as const;
function Outings({ s, set, first, guests, play }: Props & { first: F.OutingId | null; guests: string[] | null; play: (p: F.OutingPlan) => void }) {
  const { t } = useI18n(), { plans, nights } = F.weekOutings(s), used = [...plans, ...nights].map((x) => x.what), days = F.outingDays(s), today = F.getDiary(s).day;
  const [what, choose] = useState<F.OutingId>(first ?? F.OUTING_IDS.find((id) => !used.includes(id)) ?? "jogos"), [asked, invite] = useState<string[] | null>(guests), [wanted, setDay] = useState<F.OutingDay | null>(null);
  const spec = F.OUTINGS[what], players = F.getUserClub(s).players, ids = (asked ?? F.suggestGuests(s, what)).filter((id) => players.some((p) => p.id === id)), day = wanted !== null && days.includes(wanted) ? wanted : days[0];
  const plan: F.OutingPlan = { absWeek: F.absWeek(s), day, what, ids }, block = F.outingBlock(s, what, ids, day), now = day === today, playable = hasGame(what), risk = Math.round(Object.values(spec.risk).reduce((a, b) => a + b, 0) * 100);
  const toll = day === undefined ? null : F.outingToll(s, what, ids.length, day), gain = toll && ids.length > 1 ? F.outingForecast(s, plan) : null, fade = F.outingFade(s, what, ids);
  const swap = (id: F.OutingId) => { choose(id); invite(null); }, toggle = (id: string) => invite(ids.includes(id) ? ids.filter((x) => x !== id) : [...(spec.max === 2 && ids.length >= 2 ? ids.slice(1) : ids), id]);
  return (
    <section className="ch-out" id="chem-plan">
      <div className="ch-out-head">
        <div><h2>{t("chem.plan.title")}</h2><p>{t("chem.plan.lede", { max: F.MAX_OUTINGS })}</p></div>
        <label><input type="checkbox" checked={!!F.chemOf(s).auto} onChange={(e) => set(F.setOutingAuto(s, e.target.checked))} />{t("chem.plan.auto")}</label>
      </div>
      {plans.length > 0 && (
        <ul className="ch-booked">
          {plans.map((p) => { const halt = F.planBlock(s, p); return (
            <li key={p.what}>
              <b>{outName(p.what)}</b><span>{dayFull(p.day)}</span>
              {halt ? <small role="status">{t(`chem.block.${halt}`)}</small> : p.day === today && hasGame(p.what) ? <button type="button" className="fm-cta" {...once(() => play(p))}>{t("chem.plan.play")}</button> : <small>{t(hasGame(p.what) ? "chem.plan.later" : "chem.plan.staffDoes")}</small>}
              <button type="button" className="fm-outline" onClick={() => set(F.dropOuting(s, p.what))}>{t("chem.plan.drop")}</button>
            </li>
          ); })}
        </ul>
      )}
      <div className="ch-plan">
        <div className="ch-list" role="radiogroup" aria-label={t("chem.plan.title")}>
          {F.OUTING_IDS.map((id) => (
            <label key={id} data-used={used.includes(id) || undefined}>
              <input type="radio" name="chem-out" checked={id === what} onChange={() => swap(id)} />
              <b>{outName(id)}</b>
              <small>{used.includes(id) ? t("chem.block.SAME") : F.OUTINGS[id].max === 2 ? t("chem.plan.two") : t("chem.plan.heads", { min: F.OUTINGS[id].min, max: F.OUTINGS[id].max })}</small>
            </label>
          ))}
        </div>
        <div className="ch-form">
          <h3>{outName(what)}</h3>
          <p>{t(`chem.what.${what}`)}{PERKS.filter((k) => spec[k]).map((k) => ` ${t(`chem.perk.${k}`)}`)}</p>
          <fieldset>
            <legend>{spec.max === 2 ? t("chem.plan.two") : t("chem.plan.who", { min: spec.min, max: spec.max })}</legend>
            <div className="ch-guests">
              {players.map((p) => {
                const taste = F.knownTaste(s, p, what);
                return (
                  <button key={p.id} type="button" aria-pressed={ids.includes(p.id)} onClick={() => toggle(p.id)}>
                    <Mini s={s} p={p} /><b>{p.nick}</b><small data-taste={taste ?? undefined}>{t(taste ? `chem.taste.${taste}` : "chem.taste.none")}</small>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend>{t("chem.plan.day")}</legend>
            <div className="ch-days">{days.map((d) => <button key={d} type="button" aria-pressed={d === day} onClick={() => setDay(d)}>{dayShort(d)}{d === today && <small>{t("chem.plan.today")}</small>}</button>)}</div>
          </fieldset>
          {toll && (
            <dl className="ch-toll">
              <div><dt>{t("chem.plan.cost")}</dt><dd>{money(toll.costK)}</dd></div>
              <div><dt>{t("chem.plan.tired")}</dt><dd>+{toll.fatigue}</dd></div>
              {gain && <div><dt>{t("chem.plan.byStaff")}</dt><dd>+{decimal(gain.staff, 1)}</dd></div>}
              {gain && playable && <div><dt>{t("chem.plan.byYou")}</dt><dd data-tone="up">+{decimal(gain.best, 1)}</dd></div>}
            </dl>
          )}
          <p className="ch-fine">{[toll && t(`chem.place.${toll.place}`), fade < 1 && t("chem.plan.fade", { pct: Math.round(fade * 100) }), risk > 0 && t("chem.plan.risk", { pct: risk })].filter(Boolean).join(" ")}</p>
          {block ? <p className="ch-block" role="status">{t(`chem.block.${block}`)}</p> : (
            <div className="fm-actions">
              {now && playable && <button type="button" className="fm-cta" {...once(() => play(plan))}>{t("chem.plan.play")}</button>}
              <button type="button" className={now && playable ? "fm-outline" : "fm-cta"} {...once(() => set(now ? F.runOuting(s, plan, null) : F.planOuting(s, what, ids, day)))}>{now ? t("chem.plan.staff") : t("chem.plan.book", { day: dayFull(day) })}</button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Nights({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(), nights = F.chemOf(s).nights.slice(0, 4), [, arrived] = useState(0), nick = (id: string) => F.findPlayer(s, id)?.player.nick ?? "", needs = [...new Set(nights.filter((n) => n.story).map((n) => n.what))].join();
  // A frase da noite mora no arquivo do jogo dela.
  useEffect(() => {
    let here = true;
    if (needs) void Promise.all(needs.split(",").map(loadGameTexts)).then(() => { if (here) arrived((n) => n + 1); }, () => {});
    return () => { here = false; };
  }, [needs]);
  if (!nights.length) return null;
  return (
    <section className="ch-nights">
      <h2 id="chem-nights" tabIndex={-1}>{t("chem.nights")}</h2>
      <ol>{nights.map((n) => <Night key={`${n.absWeek}-${n.what}`} n={n} nick={nick} />)}</ol>
    </section>
  );
}
export function Night({ n, nick }: { n: F.OutingNight; nick: (id: string) => string }) {
  const { t } = useI18n(), told = n.story && t(n.story.key as TranslationKey, n.story.params);
  return (
    <li>
      <header><b>{outName(n.what)}</b><small>{t("chem.nightAt", { week: weekOf(n.absWeek), day: dayFull(n.day) })} · {n.score === null ? t("chem.byStaff") : t("chem.byYou", { score: Math.round(n.score * 100) })}</small></header>
      {told && told !== n.story!.key && <p>{told}</p>}
      <ul className="ch-gains">
        {[...n.pairs].sort((a, b) => b[2] - b[1] - (a[2] - a[1])).slice(0, 4).map(([key, from, to]) => <li key={key}>{key.split("|").map(nick).join(" × ")} <b data-tone={toneOf(to - from)}>{from} → {to}</b></li>)}
        {n.chemistry > 0 && <li>{t("chem.title")} <b data-tone="up">{signed(n.chemistry)}</b></li>}
      </ul>
      {n.twist && <p className="ch-twist">{t(`chem.twist.${n.twist.code}`, { pair: n.twist.pair?.map(nick).join(" × ") ?? "" })}</p>}
      {n.learned.length > 0 && <Learned n={n} nick={nick} />}
    </li>
  );
}
function Learned({ n, nick }: { n: F.OutingNight; nick: (id: string) => string }) {
  return <p className="ch-fine">{say("chem.learned")} {n.learned.map((x) => `${nick(x.id)} (${outName(x.what)})`).join(", ")}</p>;
}
