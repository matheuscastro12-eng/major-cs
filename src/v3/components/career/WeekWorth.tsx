import { useMemo } from "react";
import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import type { FmTrainingFocus } from "../../engine/career/types";
import { formatNumber, td, tk, useI18n } from "../../i18n";
import type { MapId } from "../../types";
import NumberShift from "../motion/NumberShift";
import { fmHref, RIVAL } from "./fmRoutes";
import { dayShort, growthCause, nickOf } from "./fmText";
import { mapName, weekOf } from "./fmWeek";
import { oftenText, pp, weekPoints, whenText } from "./prepText";
import "./prep.css";
import "./week.css";

type SetState = (n: F.FmCareerState) => void;
const percent = (n: number) => `${formatNumber(Math.round(n * 100))}%`;
const plain = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });
const toneOf = (n: number) => (n >= 0.05 ? "good" : n <= -0.05 ? "bad" : undefined);

/** Marca o lugar do número dentro da frase: cada idioma põe o dele onde precisa. */
const SLOT = "\u0000";
function Around({ text, children }: { text: string; children: ReactNode }) {
  const [before, after] = text.split(SLOT);
  return (
    <>
      {before.trim() && <span>{before.trim()}</span>}
      {children}
      {after?.trim() && <span>{after.trim()}</span>}
    </>
  );
}

/** Quanto a agenda vale contra o próximo adversário, o que ela custa, e o que eles treinaram. */
export function WeekWorth({ s, set, w }: { s: F.FmCareerState; set: SetState; w: F.WeekWorth }) {
  const { t } = useI18n(),
    rival = F.getNextFmOpponent(s),
    asked = useMemo(() => F.prepMoves(s, s.selectedMapId).find((m) => m.kind === "TRAIN"), [s]);
  if (!rival) return null;
  const { theirs, fatigue, morale } = w,
    block = theirs.ask && td(F.TRAINING_BLOCKS[F.TOPIC_BLOCK[theirs.ask]].label),
    days = asked?.kind === "TRAIN" ? asked.days.map(dayShort).join(" + ") : "",
    cost = Math.round(fatigue.points * 10) / 10;
  return (
    <div className="week-worth">
      <div>
        <h3>
          <Around text={t("training.worth.title", { value: SLOT, name: rival.name })}>
            <strong data-tone={toneOf(w.points)}>
              <NumberShift value={w.points} digits={1} format={weekPoints} formatDiff={plain} />
            </strong>
          </Around>
        </h3>
        <p>{t("training.worth.chance", { map: mapName(w.mapId), from: percent(w.from), to: percent(w.to) })}</p>
        <p>
          <span>
            {t("training.worth.fatigue", { now: Math.round(fatigue.now), then: Math.round(fatigue.then) })}
            {cost < 0 && <b className="bad"> {weekPoints(cost)}</b>}
          </span>
          <span>{t("training.worth.morale", { now: Math.round(morale.now), then: Math.round(morale.then) })}</span>
        </p>
      </div>
      <div>
        <h3>
          <Around text={t("training.theirs.title", { value: SLOT })}>
            <strong data-tone="bad">{weekPoints(theirs.points)}</strong>
          </Around>
        </h3>
        {!block && (
          <>
            <p>{t("training.theirs.unknown")}</p>
            <a href={fmHref("sala", RIVAL)}>{t("fm.overview.study", { tag: rival.tag })}</a>
          </>
        )}
        {block && (
          <>
            <p>{td(theirs.card.label)} · {whenText(theirs.card)}</p>
            <p>{t("training.theirs.answer", { block })}</p>
            {asked?.kind === "TRAIN" && !asked.booked
              ? <button onClick={() => set(F.trainAsked(s))}>{t("training.theirs.book", { block, days })} <b>{weekPoints(asked.gain)}</b></button>
              : <p className="good">{asked ? t("training.theirs.booked", { days }) : t("training.theirs.done")}</p>}
          </>
        )}
      </div>
    </div>
  );
}

const FOCUSES: readonly (readonly [FmTrainingFocus, string])[] = [
  ["MAPA", tk("tactics.mapa")], ["UTILITARIO", tk("roster.utilitaria")], ["RETAKE", tk("tactics.retake")],
  ["MIRA", tk("roster.mira")], ["ANTI_ECO", tk("tactics.antiEco")], ["DESCANSO", tk("tactics.descanso")],
];
/** As semanas prontas, cada uma com o que vale neste jogo e o que cansa. Sem dia livre antes dele, só os nomes. */
export function FocusWeeks({ s, set, map }: { s: F.FmCareerState; set: SetState; map: MapId }) {
  const { t } = useI18n(),
    can = F.canRunSchedule(s),
    focus = F.trainingFocus(s),
    weeks = useMemo(
      () => FOCUSES.map(([k]) => (can && F.getDiary(s).day < F.MATCH_DAY ? F.weekWorth(F.setTrainingFocus(s, k, map)) : null)),
      [s, map, can],
    ),
    values = weeks.map((w) => (w ? Math.round(w.points * 10) : -Infinity)),
    top = Math.max(...values);
  return (
    <div className="week-focus" role="group" aria-label={t("tactics.focoDoTreino")}>
      {FOCUSES.map(([k, label], i) => {
        const w = weeks[i],
          tired = w && Math.round(w.fatigue.then) - Math.round(w.fatigue.now);
        return (
          <button key={k} aria-pressed={focus === k} disabled={!can} onClick={() => set(F.setTrainingFocus(s, k, map))}>
            <span>{td(label)}</span>
            {w && <b data-top={values[i] === top || undefined}>{weekPoints(w.points)}</b>}
            {w && <small>{t("training.focus.cost", { value: tired ? pp(tired!) : "0" })}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** O que a semana leva para o jogo: um assunto por linha, com o quanto vale e em que hora. */
export function WeekDrills({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    rival = F.getNextFmOpponent(s);
  if (!rival || s.lastMatchAbsWeek === F.absWeek(s)) return null;
  const drills = F.weekDrills(s),
    // Ainda há dia de treino para marcar antes do jogo?
    open = F.canRunSchedule(s) && F.getDiary(s).day < F.MATCH_DAY;
  return (
    <div className="week-drills">
      <h3>{t("training.week.title", { name: rival.name })}</h3>
      {!drills.length && <p>{t("training.week.none")}</p>}
      {drills.length > 0 && (
        <ul className="prep-list">
          {drills.map((d) => (
            <li key={d.label}>
              <b>{pp(d.pp)}</b>
              <span>
                <strong>{td(d.label)}</strong>
                <small>{[!d.label.startsWith("Foco: ") && whenText(d), oftenText(d)].filter(Boolean).join(" · ")}</small>
                {d.asked && <em>{t("training.week.asked")}</em>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && drills.some((d) => d.days < F.SHARP_FROM) && <p>{t("training.week.need")}</p>}
    </div>
  );
}

/** Quantos nomes a lista de quem pode subir mostra. */
const SHOWN = 5;
/** Semanas em que uma subida ainda é notícia na agenda. */
const FRESH_WEEKS = 4;
/** Quem pode subir de nível com esta agenda e quem subiu há pouco, com o treino que puxou. */
export function WhoGrows({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    blocks = F.weekBlocks(s).map((d) => d.block),
    odds = F.getUserClub(s).players.map((p) => ({ p, o: F.growthOdds(s, p, blocks) }))
      .filter(({ o }) => !o.capped).sort((a, b) => b.o.chance - a.o.chance).slice(0, SHOWN),
    grown = (s.grown ?? []).filter((g) => g.weekAbs > F.absWeek(s) - FRESH_WEEKS).slice(0, 3);
  if (!odds.length && !grown.length) return null;
  return (
    <div className="week-drills">
      <h3>{t("training.grow.title")}</h3>
      <ul className="prep-list">
        {odds.map(({ p, o }) => (
          <li key={p.id}>
            <b>{percent(o.chance)}</b>
            <span>
              <strong>{p.nick} {p.overall}</strong>
              <small>{o.by && percent(o.chance) !== percent(o.idle) ? t("training.grow.by", { cause: growthCause(o), idle: percent(o.idle) }) : t("training.grow.idle")}</small>
            </span>
          </li>
        ))}
      </ul>
      {grown.map((g) => (
        <p key={`${g.playerId}-${g.weekAbs}`} className="good">
          {[t("training.grow.rose", { nick: nickOf(s, g.playerId), overall: g.overall, week: weekOf(g.weekAbs) }), growthCause(g)].filter(Boolean).join(" · ")}
        </p>
      ))}
    </div>
  );
}
