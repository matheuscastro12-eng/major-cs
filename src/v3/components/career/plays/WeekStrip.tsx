import { useMemo, useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import { playName } from "../../../engine/plays";
import { td, useI18n } from "../../../i18n";
import type { MapId } from "../../../types";
import { Icon } from "../../CsIcons";
import NumberShift from "../../motion/NumberShift";
import { fmHref, RIVAL } from "../fmRoutes";
import { clubOf, dayFull, dayShort, nickOf } from "../fmText";
import { mapName } from "../fmWeek";
import FmWorkPlan from "../FmWorkPlan";
import { tenths } from "../prepText";
import RestWord from "../RestWord";
import { FocusWeeks, WeekDrills, WhoGrows } from "../WeekWorth";
import Bootcamp from "./Bootcamp";
import DayOptions from "./DayOptions";
import PlanDays from "./PlanDays";
import Pop from "./Pop";
import WeekTotal from "./WeekTotal";
import { BLOCK_ICON } from "./weekIcons";
import "../week.css";
import "./plays.css";

/**
 * Os cinco dias de treino: o que cada um faz, com que jogada, e quanto soma no próximo jogo. Tocar num dia abre as opções
 * em cima dele. `focus` chega de um aviso da semana: as opções daquele dia já vêm abertas embaixo.
 */
export default function WeekStrip({ s, set, map, focus, total }: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  map: MapId;
  focus?: F.FmWorkday | null;
  /** Na gaveta, sem a cabeça da página, o valor da semana vai junto. */
  total?: boolean;
}) {
  const { t } = useI18n(),
    [day, look] = useState<F.FmWorkday | null>(focus ?? null),
    { blocks } = F.getWeeklySchedule(s),
    mask = F.trainedDays(s),
    open = F.openDays(s),
    closed = F.isWeekClosed(s),
    worth = useMemo(() => F.weekWorth(s), [s]),
    { utility, retake, antiEco } = s.weeklyPlan.proficiency,
    lessons = useMemo(() => F.playLessons(s), [s]),
    plan = useMemo(() => F.planWeek(s), [s]),
    rival = F.getNextFmOpponent(s),
    duty = F.restDuty(s),
    /** Os últimos treinos contra outro time. */
    scrims = F.getDepth(s).scrims.slice(0, 3),
    asked = useMemo(() => (F.getNextFmOpponent(s) ? F.prepMoves(s, s.selectedMapId).find((m) => m.kind === "TRAIN") : undefined), [s]),
    theirs = worth?.theirs,
    ask = theirs?.ask && td(F.TRAINING_BLOCKS[F.TOPIC_BLOCK[theirs.ask]].label);
  /** O dia que ainda vai ensaiar o plano contra o favorito. */
  const reserved = (i: number) => !!plan?.days.some((d) => d.day === i && d.state === "BOOKED");
  const face = (b: F.TrainingBlock, i: number) => {
    const done = !closed && !!(mask & (1 << i)),
      lesson = lessons.find((l) => l.day === i),
      points = worth?.days.find((d) => d.day === i)?.points,
      // O dia sem mapa marcado treina o do próximo jogo.
      { mapId, opponentId } = F.settleBlock(s, b),
      where = mapId ? mapName(mapId) : "";
    return (
      <>
        <small>
          {dayShort(i)}
          {done && <span className="pl-done"> {t("fm.staff.done")}</span>}
          {reserved(i) && <span className="pl-reserved"> {t("plays.plan.mark")}</span>}
        </small>
        <span className="pl-icon" aria-hidden="true"><Icon name={BLOCK_ICON[b.kind]} size={18} /></span>
        <b>{lesson ? t(playName(lesson.playId)) : td(F.TRAINING_BLOCKS[b.kind].label)}</b>
        <span className="pl-about">{lesson ? `${where} · ${lesson.from} → ${lesson.to}` : b.playerId ? nickOf(s, b.playerId) : opponentId ? clubOf(s, opponentId)?.name : where}</span>
        {!closed && points !== undefined && <strong data-bad={points < -0.05 || undefined}><NumberShift value={points} digits={1} format={tenths} bare /></strong>}
      </>
    );
  };
  return (
    <section className="pl-week" data-day={focus !== undefined || undefined} aria-label={t("tactics.treinoDaSemana")}>
      <div className="pl-week-lead">
        <h2 data-fm-focus={focus !== undefined || undefined}>{t("staff.semana", { week: s.week })}</h2>
        {total && <WeekTotal s={s} />}
        {closed ? <p>{t("training.done")}</p> : worth && (
          <p>
            {t("training.worth.fatigue", { now: Math.round(worth.fatigue.now), then: Math.round(worth.fatigue.then) })}
            {worth.fatigue.points <= -0.05 && <b className="bad"> {tenths(worth.fatigue.points)}</b>}
            <br />
            {t("training.worth.morale", { now: Math.round(worth.morale.now), then: Math.round(worth.morale.then) })}
          </p>
        )}
        {focus !== undefined && <RestWord s={s} />}
        <div className="pl-week-tools">
          <Pop className="fm-textlink" face={t("plays.week.ready")} label={t("tactics.focoDoTreino")}>
            <h3>{t("plays.week.ready")}</h3>
            <FocusWeeks s={s} set={set} map={s.selectedMapId} />
            <p>{t("training.repeats")}</p>
            <Bootcamp s={s} set={set} />
          </Pop>
          <Pop className="fm-textlink" face={t("plays.week.gains")} label={t("plays.week.gains")}>
            <div className="week-cols"><WeekDrills s={s} /><WhoGrows s={s} /></div>
            <p>{t("tactics.proficienciaUtilitariaRetakeAntiEcoDescanso", { utility: Math.round(utility), retake: Math.round(retake), antiEco: Math.round(antiEco) })}</p>
            {scrims.length > 0 && <p>{scrims.map((x) => `${x.opponentName} · ${mapName(x.mapId)} · ${x.roundsUser}–${x.roundsOpponent}`).join(" / ")}</p>}
          </Pop>
        </div>
      </div>
      <ol>
        {blocks.map((b, i) => {
          const free = (open as number[]).includes(i),
            state = !closed && mask & (1 << i) ? "done" : !closed && i === open[0] ? "now" : undefined,
            owed = !!duty && !duty.next && duty.swap.includes(i);
          return (
            <li key={i} data-kind={b.kind} data-state={state} data-owed={owed || undefined} data-reserved={reserved(i) || undefined}>
              {focus !== undefined ? (
                <button type="button" className="pl-day-card" disabled={!free} aria-pressed={day === i} onClick={() => look(i as F.FmWorkday)}>{face(b, i)}</button>
              ) : (
                <Pop className="pl-day-card" disabled={!free} label={dayFull(i)} face={face(b, i)}><DayOptions s={s} set={set} day={i as F.FmWorkday} map={map} /></Pop>
              )}
            </li>
          );
        })}
      </ol>
      {focus !== undefined && day !== null && <DayOptions s={s} set={set} day={day} map={map} />}
      {rival && theirs && (
        <div className="pl-week-rival">
          <p>
            <b data-bad>{tenths(theirs.points)}</b> {ask ? t("plays.week.theirs", { tag: rival.tag, card: td(theirs.card.label) }) : t("plays.week.unknown", { tag: rival.tag })}
          </p>
          {!ask && <a href={fmHref("sala", RIVAL)}>{t("fm.overview.study", { tag: rival.tag })}</a>}
          {ask && asked?.kind === "TRAIN" && !asked.booked && !closed && (
            <button type="button" onClick={() => set(F.trainAsked(s))}>{t("plays.week.answer", { block: ask })} <b>{tenths(asked.gain)}</b></button>
          )}
          {ask && !(asked?.kind === "TRAIN" && !asked.booked) && <p className="good">{t("training.theirs.done")}</p>}
        </div>
      )}
      {focus === undefined && <div className="pl-week-duties"><RestWord s={s} /></div>}
      {plan && <PlanDays s={s} plan={plan} />}
      <FmWorkPlan s={s} set={set} />
    </section>
  );
}
