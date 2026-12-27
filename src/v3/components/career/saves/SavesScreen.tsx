// As carreiras deste aparelho: abrir outra, dar nome, apagar e recuperar a que não abriu. O limite do plano fica ao lado.
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { cardOfCareer, NAME_MAX } from "../../../engine/career/careerSlots";
import type { SlotCard, SlotNo } from "../../../engine/career/careerSlots";
import type { FmCareerState } from "../../../engine/career/fmCareer";
import { SEASON_CALENDAR } from "../../../data/tournaments";
import type { RealClub } from "../../../data/realTeams";
import { formatNumber, tk, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { useCloud } from "../../account/cloud";
import { careerSlot, slotNoOf } from "../../account/names";
import { usePlan } from "../../account/plan";
import SaveFace from "../../account/SaveFace";
import { saysOf } from "../../account/saveSays";
import { cardOf } from "../../account/slots";
import { ago, useNow } from "../../account/time";
import { Icon } from "../../CsIcons";
import { go } from "../../motion/screen";
import { Logo } from "../../PlayerJerseyPortrait";
import type { CareerDesk, Refused } from "../careerDesk";
import { useCareerDesk } from "../careerDesk";
import { usePress } from "../deal/press";
import { fmHref, pickHref } from "../fmRoutes";
import { dayFull } from "../fmText";
import { moneyK } from "../fmWeek";
import PlanPanel from "./PlanPanel";
import UnreadSaves from "./UnreadSaves";
import "../arrival/arrival.css";
import "./saves.css";

const WHY: Record<Refused, TranslationKey> = { full: tk("saves.copyFull"), unsaved: tk("saves.unsaved"), gone: tk("saves.gone"), space: tk("saves.space") };
type Task = { n: SlotNo; what: "rename" | "delete" } | null;

function Rename({ card, done }: { card: SlotCard; done: (name: string | null) => void }) {
  const { t } = useI18n(),
    [name, write] = useState(card.label ?? "");
  const submit = (e: FormEvent) => { e.preventDefault(); done(name); };
  return (
    <form className="saves-rename" onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape") done(null); }}>
      <label>
        <span>{t("saves.name")}</span>
        <input autoFocus value={name} maxLength={NAME_MAX} placeholder={card.club.name} spellCheck={false} autoComplete="off" onChange={(e) => write(e.target.value)} />
      </label>
      <button className="fm-choice" type="submit">{t("account.save")}</button>
      <button className="fm-textlink" type="button" onClick={() => done(null)}>{t("account.cancel")}</button>
    </form>
  );
}

function Save({ n, card, open, task, setTask, desk, cloudy, onRefused }: {
  n: SlotNo;
  card: SlotCard;
  open: boolean;
  task: Task;
  setTask: (task: Task) => void;
  desk: CareerDesk;
  /** Esta carreira também está na conta. */
  cloudy: boolean;
  onRefused: (why: Refused | null) => void;
}) {
  const { t } = useI18n(),
    now = useNow(60_000),
    mine = task?.n === n ? task.what : null,
    // A pergunta nasce em cima do botão que a abriu: o segundo clique de um duplo não apaga nada.
    press = usePress(mine ?? ""),
    name = card.label ?? card.club.name,
    weeks = SEASON_CALENDAR.length,
    enter = () => {
      const why = desk.whyNotOpen(n);
      if (why) return onRefused(why);
      go(card.live ? fmHref("partida") : fmHref("hub"), () => void desk.open(n));
    };
  return (
    <li className="saves-row" data-open={open || undefined} style={{ ["--club" as string]: card.club.primaryColor }}>
      <span className="saves-crest" aria-hidden="true"><Logo id={card.club.id} clubs={[card.club as RealClub]} /></span>
      <div className="saves-who">
        <h2>{name}</h2>
        <p>
          {[card.label && card.club.name, card.brazil && t("pick.brazil"), open && t("saves.now"), card.live && t("saves.live")].filter(Boolean).join(" · ") || " "}
        </p>
      </div>
      <div className="saves-when">
        <b>{t("saves.at", { season: card.season, week: card.week, day: dayFull(card.day) })}</b>
        <span className="saves-year" aria-hidden="true">{Array.from({ length: weeks }, (_, i) => <i key={i} data-done={i + 1 < card.week || undefined} data-now={i + 1 === card.week || undefined} />)}</span>
      </div>
      <dl>
        <div><dt>{t("saves.rank")}</dt><dd>#{card.rank}</dd></div>
        <div><dt>{t("career.caixa")}</dt><dd>{moneyK(Math.round(card.balanceK))}</dd></div>
        <div><dt>{t("saves.titles")}</dt><dd>{formatNumber(card.titles)}</dd></div>
        <div><dt>{t("saves.last")}</dt><dd>{card.at ? ago(card.at, now) : t("saves.never")}</dd></div>
      </dl>
      {mine === "rename" ? (
        <Rename card={card} done={(to) => { if (to !== null) onRefused(desk.rename(n, to) ? null : "space"); setTask(null); }} />
      ) : mine === "delete" ? (
        <div className="saves-acts">
          <p role="alert">{t("saves.deleteAsk", { name, season: card.season, week: card.week })}{cloudy && <> {t("saves.deleteCloud")}</>}</p>
          <button type="button" className="fm-choice" autoFocus onClick={() => setTask(null)}>{t("account.cancel")}</button>
          <button type="button" className="fm-choice" data-danger {...press(() => { setTask(null); onRefused(null); desk.erase(n); })}>{t("saves.deleteYes")}</button>
        </div>
      ) : (
        <div className="saves-acts">
          <button type="button" className={open ? "fm-cta" : "fm-choice"} onClick={enter}>{t(open ? "saves.continue" : "saves.open")}</button>
          <button type="button" className="fm-textlink" onClick={() => setTask({ n, what: "rename" })} aria-label={t("saves.renameOf", { name })}>{t("saves.rename")}</button>
          <button type="button" className="fm-textlink" onClick={() => setTask({ n, what: "delete" })} aria-label={t("saves.deleteOf", { name })}>{t("saves.delete")}</button>
        </div>
      )}
    </li>
  );
}

export default function SavesScreen({ desk, s }: { desk: CareerDesk; s: FmCareerState | null }) {
  const { t } = useI18n(),
    { slot, slots, copies } = useCareerDesk(desk),
    { saves: limit, paid } = usePlan(),
    { views, stuck } = useCloud(),
    [task, setTask] = useState<Task>(null),
    [refused, refuse] = useState<Refused | null>(null),
    title = useRef<HTMLHeadingElement>(null),
    saves = slots.flatMap(({ n, card }) => {
      // A aberta está na memória: pode ser mais nova do que o que foi gravado.
      const now = n === slot && s ? cardOfCareer(s, card?.at ?? null) : card;
      return now ? [{ n, card: now }] : [];
    }),
    used = saves.length,
    // Só na conta, ainda não neste aparelho.
    away = slots.flatMap(({ n }) => {
      const id = careerSlot(n), { phase, there } = views[id];
      return (phase === "rest" || phase === "space") && there ? [{ id, card: cardOf(id, there.text), says: saysOf(id, views[id], stuck.includes(id), 0, t) }] : [];
    }),
    rows = useRef(used);
  // A lista lida agora: outra aba ou a conta pode ter mexido nela.
  useEffect(() => desk.refresh(), [desk]);
  // Apagou: a linha levou o foco junto.
  useEffect(() => {
    if (used < rows.current) title.current?.focus({ preventScroll: true });
    rows.current = used;
  }, [used]);
  return (
    <div className="fm-shell arrival" data-shell-in>
      <div className="arr-bar saves-bar" role="banner">
        <h1 ref={title} tabIndex={-1}>{t("saves.title")}</h1>
        <p>{t("saves.count", { used, limit })}</p>
      </div>
      <main className="arr-body saves" data-screen-in>
        <div className="saves-body">
          <div className="saves-list">
            {refused && <p role="alert" className="saves-refused">{t(WHY[refused])}</p>}
            {used ? (
              <ul>
                {saves.map(({ n, card }) => (
                  <Save key={n} n={n} card={card} open={n === slot} task={task} setTask={(x) => { refuse(null); setTask(x); }} desk={desk} onRefused={refuse}
                    cloudy={paid && !["off", "none"].includes(views[careerSlot(n)].phase)} />
                ))}
              </ul>
            ) : (
              <p className="saves-none">{t("saves.none")}</p>
            )}
            {away.length > 0 && (
              <section className="saves-away" aria-labelledby="saves-away">
                <h2 id="saves-away">{t("account.there")}</h2>
                <ul>
                  {away.map(({ id, card, says }) => (
                    <li key={slotNoOf(id)}><SaveFace slot={id} card={card} />{says.act && <button type="button" className="fm-choice" onClick={says.act.run}>{t(says.act.name)}</button>}</li>
                  ))}
                </ul>
              </section>
            )}
            <UnreadSaves desk={desk} copies={copies} limit={limit} />
          </div>
          <PlanPanel used={used} />
        </div>
      </main>
      <div className="arr-foot">
        <a className="fm-choice" href={s ? fmHref("hub") : "#hub"}><Icon name="Voltar" size={18} /> <span>{t("data.icon.voltar")}</span></a>
        <p />
        {(used < limit || !paid) && <a className="fm-cta" href={pickHref(false)}>{t("saves.new")} <Icon name="Avançar" size={20} /></a>}
      </div>
    </div>
  );
}
