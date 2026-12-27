import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { assetUrl } from "../../../assets";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import { fillScrim } from "../../../i18n/scrims";
import type { ScrimText } from "../../../i18n/scrims";
import { MAP_UNIT_POSITIONS } from "../../../data/maps";
import type { MapId } from "../../../types";
import { Logo } from "../../PlayerJerseyPortrait";
import ScoreTable from "../../ScoreTable";
import { go } from "../../motion/screen";
import { fmHref } from "../fmRoutes";
import { mapName } from "../fmWeek";
import { boardOf, pointOf, shiftOf } from "../plays/ways";
import { dotsOf } from "./scrimBoard";
import { clubName, hourText, staffLine } from "./scrimText";

/** Largada, choque e fim: três passos por round. Um treino inteiro leva perto de meio minuto. */
const STEPS = 3;
const STEP_MS = 390;
const TOTAL = F.REGULATION_ROUNDS;

/** O radar com os dez. Cada um é um ponto da cor do lado; os nossos têm o miolo cheio. */
function Radar({ map, dots, step }: { map: MapId; dots: ReturnType<typeof dotsOf>; step: number }) {
  const board = boardOf(map),
    image = (floor = "") => assetUrl(`maps3d/${map}_radar${floor}.png`),
    { siteA, siteB } = MAP_UNIT_POSITIONS[map];
  return (
    <div className="sc-radar" style={{ "--ratio": board.w / board.h } as CSSProperties}>
      <svg viewBox={`${board.x} ${board.y} ${board.w} ${board.h}`} aria-hidden="true">
        <defs>
          <clipPath id="sc-up"><rect x={4} y={4} width={992} height={992} /></clipPath>
          {board.lower && <clipPath id="sc-low"><rect x={board.lower[0] - 8} y={board.lower[1] - 8} width={board.lower[2] - board.lower[0] + 16} height={board.lower[3] - board.lower[1] + 16} /></clipPath>}
        </defs>
        <image clipPath="url(#sc-up)" href={image()} width={1000} height={1000} />
        {board.lower && <g transform={`translate(${shiftOf(map)} 0)`}><image clipPath="url(#sc-low)" href={image("_lower")} width={1000} height={1000} /></g>}
        {[["A", siteA], ["B", siteB]].map(([letter, spot]) => {
          const p = pointOf(map, spot);
          return <text key={letter} x={p.x} y={p.y} className="sc-site">{letter}</text>;
        })}
        {dots.map((d) => {
          const p = d.at[step];
          return <circle key={d.id} r={15} className="sc-dot" data-side={d.side} data-mine={d.mine || undefined} data-out={(d.out !== undefined && step >= d.out) || undefined} style={{ transform: `translate(${p.x.toFixed(0)}px, ${p.y.toFixed(0)}px)` }} />;
        })}
      </svg>
    </div>
  );
}

/** Os 24 rounds numa faixa: quem levou cada um. */
export function RoundStrip({ rounds, x, rival }: { rounds: readonly { won: boolean; rep?: boolean }[]; x: ScrimText; rival: string }) {
  return (
    <ol className="sc-strip">
      {Array.from({ length: TOTAL }, (_, i) => {
        const r = rounds[i];
        return <li key={i} data-won={r ? r.won : undefined} data-rep={r?.rep || undefined} aria-label={r && `${fillScrim(x.ui.round, { n: i + 1 })}: ${r.won ? x.ui.you : rival}`}>{i + 1}</li>;
      })}
    </ol>
  );
}

/** O treino de hoje, ao vivo. O placar sai do mesmo cálculo da agenda: assistir não muda o resultado, intervir muda. */
export default function ScrimLive({ s, set, x }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; x: ScrimText }) {
  const { t } = useI18n(),
    day = F.getDiary(s).day,
    live = useMemo(() => {
      const now = F.getDiary(s).day;
      return F.scrimDates(s).some((d) => d.day === now) && F.pendingBlock(s, now) ? F.scrimOf(s, now) : null;
    }, [s]),
    calls = live?.setup.calls ?? [],
    // Quem já interveio e saiu da tela volta ao round da última intervenção.
    [tick, move] = useState(() => (calls.at(-1)?.after ?? 0) * STEPS),
    [on, run] = useState(false),
    [fast, speed] = useState(false),
    over = tick >= TOTAL * STEPS,
    finish = () => {
      const next = F.trainToday(s);
      go(fmHref("treinos", F.getDepth(next).scrims[0]?.id ?? ""), () => set(next));
    };
  useEffect(() => {
    if (!on || over) return;
    const timer = window.setTimeout(() => move((n) => n + 1), fast ? STEP_MS / 2 : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [on, over, fast, tick]);
  const done = Math.floor(tick / STEPS),
    current = live?.sim.rounds[Math.min(done, TOTAL - 1)],
    dots = useMemo(() => (live && current ? dotsOf(live.mapId, current, live.input.us, live.input.them, F.ownPlays(s)) : []), [live, current, s]);
  if (!live || !current) return <div className="sc-page"><p className="fm-note" role="status">{x.ui.gone}</p><a className="fm-outline" href={fmHref("treinos")}>{x.ui.toGroup}</a></div>;
  const { opponent, setup, mapId, sim, input } = live,
    rounds = sim.rounds.slice(0, done),
    score = [rounds.filter((r) => r.won).length, rounds.filter((r) => !r.won).length],
    [ok, total] = F.repsOf(rounds),
    said = staffLine(x, rounds, calls),
    left = F.MAX_CALLS - calls.length,
    can = left > 0 && done >= 1 && done < TOTAL - 1 && done > (calls.at(-1)?.after ?? 0),
    call = (kind: F.ScrimCall["kind"]) => {
      set(F.callScrim(s, day, { after: done, kind }));
      move(done * STEPS);
    },
    lines = F.tabAt(input, sim, done);
  return (
    <div className="sc-page sc-live">
      <div className="sc-score">
        <div><Logo id={s.userClubId} clubs={s.clubs} /><b>{F.getUserClub(s).tag}</b><em data-side={current.side}>{current.side}</em></div>
        <p aria-live="off"><strong>{score[0]}</strong><span>:</span><strong>{score[1]}</strong></p>
        <div><em data-side={current.side === "CT" ? "TR" : "CT"}>{current.side === "CT" ? "TR" : "CT"}</em><b>{opponent.tag}</b><Logo id={opponent.id} clubs={s.clubs} /></div>
        <small>{mapName(mapId)} · {over ? x.ui.tab : done === 12 && tick % STEPS === 0 ? x.ui.half : fillScrim(x.ui.round, { n: done + 1 })}{!over && tick % STEPS === 2 && ` · ${x.end[current.end]}`}</small>
      </div>
      <RoundStrip rounds={rounds} x={x} rival={opponent.name} />
      <div className="sc-stage">
        <Radar map={mapId} dots={dots} step={over ? 2 : tick % STEPS} />
        <div className="sc-desk">
          <div>
            <h2>{fillScrim(x.ui.focus, { aim: x.aim[setup.aim] })}</h2>
            <p className="sc-reps">{total ? <><strong>{ok}/{total}</strong> {fillScrim(x.ui.reps, { ok, total })}</> : x.ui.noReps}</p>
          </div>
          <p className="sc-said" data-tone={said.tone} role="status">{on || done ? said.text : x.ui.ready}</p>
          {!on && !done ? (
            <button type="button" className="fm-cta" data-fm-focus onClick={() => run(true)}>{x.ui.start}</button>
          ) : over ? (
            <button type="button" className="fm-cta" onClick={finish}>{x.ui.result}</button>
          ) : (
            <>
              <div className="sc-calls">
                {([["STOP", x.ui.stop, x.ui.stopNote], ["REPEAT", x.ui.repeat, x.ui.repeatNote]] as const).map(([kind, name, note]) => (
                  <button key={kind} type="button" disabled={!can} onClick={() => call(kind)}><b>{name}</b><small>{note}</small></button>
                ))}
              </div>
              <p className="sc-left">{fillScrim(x.ui.callsLeft, { n: left })}. {x.ui.callCost}.</p>
              <div className="sc-tools">
                <button type="button" onClick={() => run(!on)}>{on ? x.ui.pause : x.ui.play2}</button>
                <button type="button" aria-pressed={fast} onClick={() => speed(!fast)}>{fillScrim(x.ui.fast, { n: 2 })}</button>
                <button type="button" onClick={finish}>{x.ui.skip}</button>
              </div>
            </>
          )}
          {!on && !done && <p className="sc-left">{clubName(s, opponent.id)} · {hourText(setup.hour)} · {setup.open ? x.ui.show : x.ui.hide}</p>}
        </div>
        {done > 0 && (
          <div className="fm-stat-pair sc-tab" aria-label={t("fm.sim.matchStats")}>
            {[true, false].map((mine) => <ScoreTable key={String(mine)} head={mine ? F.getUserClub(s).tag : opponent.tag} lines={lines.filter((l) => l.mine === mine)} name={(l) => l.nick} />)}
          </div>
        )}
      </div>
    </div>
  );
}
