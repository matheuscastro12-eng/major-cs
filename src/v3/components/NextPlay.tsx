import { useEffect, useState } from "react";
import { PLAY_ROLES } from "../data/plays";
import type { Play } from "../data/plays";
import type { NextPlays } from "../engine/nextPlay";
import { MASTERY_NAME } from "../engine/playRead";
import { formatNumber, td, useI18n } from "../i18n";
import type { BoardPlay, PlayMastery } from "../types";
import { PledgeLine } from "./CallsPanel";
import type { Pledge } from "./CallsPanel";
import { playTitle } from "./career/plays/playTitle";
import { forksOf, shiftOf, stopsOf, throwsOf, wayOf } from "./career/plays/ways";
import type { Point, Way } from "./career/plays/ways";
import { BOUNDS } from "./career/radarFloors";
import type { Floor } from "./career/radarFloors";
import { glue } from "./gotvView";
import { KEYS, ownSpots } from "./nextPlayView";
import "./nextPlay.css";

/** A jogada do próximo round, no lugar das chamadas: o que cada uma vale agora e o que pesa nela. Sem escolha, o IGL decide. */
export function NextPlay({ view, own, pledge, onPick }: { view: NextPlays; own?: readonly Play[]; pledge?: Pledge; onPick: (id: string | null) => void }) {
  const { t } = useI18n(),
    { side, shut, picked, record: [won, lost], last } = view,
    // O bomb em que eles esperavam já está no motivo do round que acabou.
    news = view.news?.key === "live.nextPlay.news.waited" && last && !last.won ? null : view.news,
    options = [
      { id: null, name: view.board ? td(view.board) : t("coach.buyAuto"), why: t(view.board ? "live.nextPlay.board" : "live.nextPlay.average"), tone: undefined, pp: view.igl, mastery: null },
      ...view.rows.map((r) => ({ id: r.id, name: playTitle(r.id, own), why: t(r.fact.key, r.fact.params), tone: r.fact.tone, pp: r.pp, mastery: r.mastery })),
    ];
  return (
    <>
      <section className={`gotv-orders gotv-nextplay ${side}`} aria-label={t("live.nextPlay")}>
        <div className="gotv-nextplay-head">
          <h3>{t("live.nextPlay")}</h3>
          {!shut && <small>{t("finale.plan.points")}</small>}
          {won + lost > 0 && <small>{t("live.nextPlay.record", { won, lost })}</small>}
          {news && <p role="status">{glue(t(news.key, news.params))}</p>}
        </div>
        {shut ? (
          <p className="gotv-nextplay-shut">
            <span>{t("coach.buyAuto")}</span>
            <small>{t("playbook.pistol", { side })}</small>
          </p>
        ) : (
          <div className="gotv-orders-grid">
            {options.map((o, i) => (
              <button key={o.id ?? "IGL"} aria-keyshortcuts={KEYS[i]} aria-pressed={o.id === picked} data-tone={o.tone} onClick={() => onPick(o.id)}>
                <kbd aria-hidden="true">{KEYS[i]}</kbd>
                <span>
                  {glue(o.name)}
                  <small>{o.mastery && <i data-mastery={o.mastery}>{t(MASTERY_NAME[o.mastery])}</i>}{o.why}</small>
                </span>
                <b data-bad={o.pp < 0 || undefined}>{(o.pp < 0 ? "−" : "+") + formatNumber(Math.abs(o.pp), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b>
              </button>
            ))}
          </div>
        )}
        {pledge && <PledgeLine pledge={pledge} />}
      </section>
      {/* Depois da escolha no documento: no celular ele se apoia em cima dela. */}
      {last && (
        <p className="gotv-nextplay-last" data-tone={last.tone} role="status">
          <small>{t(last.picked ? "live.run.mine" : "live.run.igl")}{last.mastery && ` · ${t(MASTERY_NAME[last.mastery])}`}</small>
          <strong>{glue(playTitle(last.id, own))}</strong>
          <b>{t(last.head.key, last.head.params)}</b>
          {last.lines.length > 0 && <span>{last.lines.map((l) => glue(t(l.key, l.params))).join(", ")}</span>}
        </p>
      )}
    </>
  );
}

const line = (points: readonly Point[]) => points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
/** O fim do risco, `short` antes do bomb: em cima da letra ele a esconde. */
function trimmed(points: readonly Point[], short: number): Point[] {
  const out = [...points], end = out[out.length - 1];
  while (out.length > 2 && Math.hypot(out[out.length - 2].x - end.x, out[out.length - 2].y - end.y) < short) out.splice(-2, 1);
  const from = out[out.length - 2], d = from ? Math.hypot(end.x - from.x, end.y - from.y) : 0;
  if (d > short) out[out.length - 1] = { x: end.x + ((from.x - end.x) * short) / d, y: end.y + ((from.y - end.y) * short) / d };
  return out;
}

/** A jogada marcada, por cima do minimapa: de onde cada um sai, por onde entra e o que a fumaça e o fogo fecham. */
export function PlayAhead({ play, spots, box, floor }: {
  play: Play;
  spots?: BoardPlay["spots"];
  /** O recorte do minimapa, em partes da imagem do radar. */
  box: { left: number; top: number; side: number };
  floor: Floor;
}) {
  const { mapId, side, kind, site, men } = play,
    own = ownSpots(play, spots),
    stops = stopsOf(play, own, site ?? "A"),
    // Na Nuke o desenho põe os andares lado a lado; aqui só cabe o que está à mostra, no lugar dele.
    shift = shiftOf(mapId),
    low = (p: Point) => shift > 0 && p.x > BOUNDS[mapId][2],
    shown = (way: Way) => way.filter((part) => low(part[0]) === (floor === "lower")).map((part) => (floor === "lower" ? part.map((p) => ({ x: p.x - shift, y: p.y })) : part)),
    // O CT que segura já está no lugar dele. Só anda quem avança e quem volta para retomar.
    walks = side === "TR" || kind === "PUSH" || kind === "RETAKE",
    unit = box.side * 1000;
  return (
    <svg className={`gotv-ahead ${side}`} viewBox={`${box.left * 1000} ${box.top * 1000} ${unit} ${unit}`} aria-hidden="true">
      {throwsOf(play, own, "SHARP").map(({ nade, to }, i) => {
        const [at] = nade.kind === "flash" ? [] : shown([[to]]);
        return at && <circle key={i} data-kind={nade.kind} cx={at[0].x} cy={at[0].y} r={nade.kind === "smoke" ? 28 : 24} />;
      })}
      {forksOf(play, own).flatMap((way, i) => shown(way).map((part, k) => <polyline key={`f${i}${k}`} data-fork="" points={line(trimmed(part, unit * 0.06))} />))}
      {PLAY_ROLES.map((slot) => {
        const way = shown(wayOf(mapId, walks ? stops[slot] : [own[slot]], side === "TR")),
          last = way.length - 1;
        return (
          <g key={slot} data-star={slot === play.star || undefined}>
            {way.map((part, k) => part.length > 1 && <polyline key={k} points={line(k === last && site && (walks && men[slot].length > 1 || kind === "RETAKE") ? trimmed(part, unit * 0.06) : part)} />)}
            {way[0] && <path d={`M${way[0][0].x} ${way[0][0].y}h0`} />}
          </g>
        );
      })}
    </svg>
  );
}

/** Quanto o nome da jogada fica na tela, em ms: o mesmo de uma chamada. */
const SHOUT_MS = 2800;
/** Quem escolheu a jogada a vê sair: o nome dela, grande, no começo do round. Na eco, a frase diz que ela espera. */
export function OwnPlay({ id, own, side, mastery, held }: { id: string; own?: readonly Play[]; side: "TR" | "CT"; mastery?: PlayMastery; held: boolean }) {
  const { t } = useI18n(),
    [gone, leave] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => leave(true), SHOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (gone) return null;
  return (
    <p className={`gotv-shout ${side}`} role="status">
      <small>{t("live.nextPlay.yours")}{mastery && ` · ${t(MASTERY_NAME[mastery])}`}</small>
      <strong>{held ? t("live.nextPlay.held") : playTitle(id, own)}</strong>
    </p>
  );
}
