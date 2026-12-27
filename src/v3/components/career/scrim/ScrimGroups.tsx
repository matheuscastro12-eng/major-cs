import { useEffect, useRef, useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import { td, useI18n } from "../../../i18n";
import { fillScrim } from "../../../i18n/scrims";
import type { ScrimText } from "../../../i18n/scrims";
import { MAP_IDS } from "../../../data/maps";
import type { MapId } from "../../../types";
import { Logo } from "../../PlayerJerseyPortrait";
import { Icon } from "../../CsIcons";
import { fmHref, goTo } from "../fmRoutes";
import { dayFull, dayShort } from "../fmText";
import { mapName } from "../fmWeek";
import ScrimPlan from "./ScrimPlan";
import { useScrimPlan } from "./planDraft";
import { chatLine, clockText, clubName, hourText } from "./scrimText";

type Props = { s: F.FmCareerState; set: (n: F.FmCareerState) => void; x: ScrimText };
const week = (abs: number) => F.weekOfYear(abs);

/** Fechar uma oferta: o mapa, o que treinar e o que sai da agenda. */
function TakeForm({ s, set, x, offer, close }: Props & { offer: F.ScrimMsg; close: () => void }) {
  const [map, pickMap] = useState<MapId>(offer.maps![0]),
    { plan, change } = useScrimPlan(s, map),
    block = F.getWeeklySchedule(s).blocks[offer.on!];
  return (
    <form className="sc-form" onSubmit={(e) => { e.preventDefault(); set(F.takeOffer(s, offer.id, map, plan).state); close(); }}>
      <h2>{fillScrim(x.ui.takeTitle, { club: clubName(s, offer.from) })}</h2>
      <p>{fillScrim("{day}, {hour}", { day: dayFull(offer.on!), hour: hourText(offer.hour!) })}. {fillScrim(x.ui.replaces, { block: td(F.TRAINING_BLOCKS[block.kind].label) })}</p>
      <fieldset>
        <legend>{x.ui.map}</legend>
        <div className="sc-chips">{offer.maps!.map((id) => <button key={id} type="button" aria-pressed={map === id} onClick={() => pickMap(id)}>{mapName(id)}</button>)}</div>
      </fieldset>
      <ScrimPlan s={s} x={x} map={map} plan={plan} change={change} />
      <div className="sc-foot"><button type="button" className="fm-textlink" onClick={close}>{x.ui.back}</button><button className="fm-cta">{x.ui.close}</button></div>
    </form>
  );
}

/** Publicar um pedido no grupo. */
function AskForm({ s, set, x, tier, close }: Props & { tier: F.ScrimTier; close: () => void }) {
  const days = F.openScrimDays(s),
    [day, pickDay] = useState(days[0]),
    [hour, pickHour] = useState<number>(20),
    [map, pickMap] = useState<MapId>(s.selectedMapId),
    [aim, pickAim] = useState<F.ScrimAim>("BOOK"),
    chips = <T extends string | number>(legend: string, list: readonly T[], now: T, name: (v: T) => string, on: (v: T) => void) => (
      <fieldset>
        <legend>{legend}</legend>
        <div className="sc-chips">{list.map((v) => <button key={v} type="button" aria-pressed={v === now} onClick={() => on(v)}>{name(v)}</button>)}</div>
      </fieldset>
    );
  return (
    <form className="sc-form" onSubmit={(e) => { e.preventDefault(); set(F.askScrim(s, tier, { day, hour, mapId: map, aim })); close(); }}>
      <h2>{x.ui.askTitle}</h2>
      {chips(x.ui.day, days, day, dayShort, pickDay)}
      {chips(x.ui.hour, F.HOURS, hour as (typeof F.HOURS)[number], hourText, pickHour)}
      {chips(x.ui.map, MAP_IDS, map, mapName, pickMap)}
      {chips(x.ui.train, F.scrimAims(s), aim, (a) => x.aim[a], pickAim)}
      <div className="sc-foot"><button type="button" className="fm-textlink" onClick={close}>{x.ui.back}</button><button className="fm-cta">{x.ui.publish}</button></div>
    </form>
  );
}

/** Mudar o foco de um treino já marcado. */
function ChangeForm({ s, set, x, day, close }: Props & { day: number; close: () => void }) {
  const block = F.getWeeklySchedule(s).blocks[day],
    { plan, change } = useScrimPlan(s, block.mapId!, block.scrim);
  return (
    <form className="sc-form" onSubmit={(e) => { e.preventDefault(); set(F.planScrim(s, day, { ...plan, hour: block.scrim!.hour })); close(); }}>
      <h2>{fillScrim(x.ui.takeTitle, { club: clubName(s, block.opponentId!) })}</h2>
      <p>{fillScrim("{day}, {hour}, {map}", { day: dayFull(day), hour: hourText(block.scrim!.hour), map: mapName(block.mapId!) })}</p>
      <ScrimPlan s={s} x={x} map={block.mapId!} plan={plan} change={change} />
      <div className="sc-foot"><button type="button" className="fm-textlink" onClick={close}>{x.ui.back}</button><button className="fm-cta">{x.ui.save}</button></div>
    </form>
  );
}

function Chat({ s, x, tier, onTake }: { s: F.FmCareerState; x: ScrimText; tier: F.ScrimTier; onTake: (m: F.ScrimMsg) => void }) {
  const feed = F.groupFeed(s, tier),
    open = new Set(F.openOffers(s, tier).map((m) => m.id)),
    today = F.getDiary(s).day,
    box = useRef<HTMLOListElement>(null);
  // A conversa abre na oferta que ainda dá para fechar. Se já falamos hoje, abre na resposta mais nova.
  const shown = useRef(""),
    spoke = feed.some((m) => m.day === today && m.from === s.userClubId);
  useEffect(() => {
    const list = box.current,
      offer = spoke || shown.current === tier ? null : list?.querySelector<HTMLElement>("[data-open]");
    shown.current = tier;
    list?.scrollTo(0, offer ? offer.offsetTop - list.offsetTop - 16 : list.scrollHeight);
  }, [feed.length, tier, spoke]);
  if (!feed.length) return <p className="sc-empty">{x.ui.empty}</p>;
  return (
    <ol className="sc-chat" ref={box} tabIndex={0} aria-label={fillScrim(x.ui.group, { tier })}>
      {feed.map((m, i) => {
        const mine = m.from === s.userClubId,
          said = feed[i - 1];
        return (
          <li key={m.id} data-mine={mine || undefined} data-open={open.has(m.id) || undefined}>
            {said?.day !== m.day && <h3>{m.day === today ? x.ui.today : fillScrim("{day}", { day: dayFull(m.day) })}</h3>}
            <div>
              {!mine && <Logo id={m.from} clubs={s.clubs} />}
              <article>
                <div className="sc-by"><b>{mine ? x.ui.you : clubName(s, m.from)}</b><time>{clockText(m.minute)}</time></div>
                <p>{chatLine(x, s, m)}</p>
                {open.has(m.id) && <button type="button" onClick={() => onTake(m)}>{x.ui.take}</button>}
              </article>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

type Open = { offer: F.ScrimMsg } | { change: number } | "ASK" | null;
/** O grupo do nível, a conversa e o que já está marcado. */
export default function ScrimGroups({ s, set, x }: Props) {
  const { t } = useI18n(),
    groups = F.scrimGroups(s),
    own = groups.find((g) => g.access === "OWN")!.tier,
    [picked, pick] = useState<F.ScrimTier>(own),
    tier = groups.some((g) => g.tier === picked) ? picked : own,
    group = groups.find((g) => g.tier === tier)!,
    [open, show] = useState<Open>(null),
    room = F.getRoom(s),
    dates = F.scrimDates(s).filter((d) => F.freeDays(s).includes(d.day)).sort((a, b) => a.day - b.day),
    today = F.getDiary(s).day,
    past = F.getDepth(s).scrims.filter((r) => r.report).slice(0, 5),
    close = () => show(null);
  return (
    <div className="sc-page">
      <h1>{t("career.treinos")}</h1>
      <div className="sc-cols">
        <div className="sc-groups" role="group" aria-label={t("career.treinos")}>
          {groups.map((g) => (
            <button key={g.tier} type="button" aria-pressed={g.tier === tier} data-access={g.access} onClick={() => { pick(g.tier); close(); }}>
              <strong aria-hidden="true">{g.tier}</strong>
              <span>
                <b>{fillScrim(x.ui.group, { tier: g.tier })}</b>
                <small>
                  {g.access === "LOCKED" ? fillScrim(x.ui.locked, { n: g.missing! })
                    : g.access === "INVITED" ? fillScrim(x.ui.invited, { week: week(g.invite!.until), club: clubName(s, g.invite!.clubId) })
                      : g.access === "OWN" ? x.ui.own : x.ui.below}
                </small>
              </span>
            </button>
          ))}
        </div>
        <div className="sc-room" data-form={!!open || undefined}>
          {open && open !== "ASK" && "offer" in open ? <TakeForm key={open.offer.id} s={s} set={set} x={x} offer={open.offer} close={close} />
            : open && open !== "ASK" ? <ChangeForm key={open.change} s={s} set={set} x={x} day={open.change} close={close} />
              : open === "ASK" ? <AskForm s={s} set={set} x={x} tier={tier} close={close} />
                : (
                  <>
                    <div className="sc-top">
                      <div><h2>{fillScrim(x.ui.group, { tier })}</h2><small>{fillScrim(x.ui.clubs, { n: group.clubs })}</small></div>
                    </div>
                    {group.access === "LOCKED" ? (
                      <div className="sc-locked"><Icon name="Ocultar" size={28} /><b>{fillScrim(x.ui.locked, { n: group.missing! })}</b><p>{x.ui.lockedNote}</p></div>
                    ) : (
                      <>
                        <Chat s={s} x={x} tier={tier} onTake={(offer) => show({ offer })} />
                        <div className="sc-bottom">
                          <p>{F.isBuilding(s) ? t("chem.block.BUILDING") : !F.openScrimDays(s).length ? x.ui.noDay : F.canAsk(s) ? "" : x.ui.asked}</p>
                          <button type="button" className="fm-outline" disabled={!F.canAsk(s)} onClick={() => show("ASK")}>{x.ui.ask}</button>
                        </div>
                      </>
                    )}
                  </>
                )}
        </div>
        <aside className="sc-side">
          <section>
            <h2>{x.ui.booked}</h2>
            {!dates.length && <p>{x.ui.noneBooked}</p>}
            {dates.map((d) => {
              const block = F.getWeeklySchedule(s).blocks[d.day],
                cost = F.cancelCost(s, d);
              return (
                <div className="sc-date" key={d.day}>
                  <Logo id={d.clubId} clubs={s.clubs} />
                  <div>
                    <b>{clubName(s, d.clubId)}</b>
                    <small>{d.day === today ? x.ui.today : dayShort(d.day)}, {hourText(block.scrim!.hour)} · {mapName(block.mapId!)} · {x.aim[block.scrim!.aim]}</small>
                  </div>
                  {d.day === today && <button type="button" className="fm-cta" onClick={() => goTo(fmHref("treinos", "hoje"))}>{x.ui.watch}</button>}
                  <div className="sc-date-tools">
                    <button type="button" className="fm-textlink" onClick={() => show({ change: d.day })}>{x.ui.change}</button>
                    <button type="button" className="fm-textlink" title={cost ? fillScrim(x.ui.cancelCost, { n: -cost }) : undefined} onClick={() => { set(F.cancelScrim(s, d.day)); close(); }}>
                      {x.ui.cancel}{cost ? ` (−${-cost})` : ""}
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
          <section>
            <h2>{x.ui.trust}</h2>
            <p className="sc-trust"><strong>{Math.round(room.trust)}</strong><span aria-hidden="true"><i style={{ transform: `scaleX(${room.trust / 100})` }} /></span></p>
            <p>{x.ui.trustNote}</p>
          </section>
          <section>
            <h2>{x.ui.history}</h2>
            {!past.length && <p>{x.ui.noHistory}</p>}
            {past.map((r) => (
              <a key={r.id} className="sc-past" href={fmHref("treinos", r.id)}>
                <Logo id={r.opponentId} clubs={s.clubs} />
                <span><b>{r.opponentName}</b><small>{mapName(r.mapId)} · {x.aim[r.report!.setup.aim]}</small></span>
                <strong data-won={Math.sign(r.roundsUser - r.roundsOpponent)}>{r.roundsUser}–{r.roundsOpponent}</strong>
              </a>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}
