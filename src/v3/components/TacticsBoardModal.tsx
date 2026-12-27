import { assetUrl } from "../assets";
import { formatNumber, useI18n, td } from "../i18n";
import { useEffect, useState, useRef } from "react";
import type { LiveMatchState, MapMeta, UtilityId } from "../types";
import { MAP_TACTICAL_PLANS, loadMapAssets } from "../data/maps";
import {
  applyTacticalTimeout,
  estimateRoundWinProbability,
  mapDisplayName,
} from "../engine/simulation";
import { knowsHabit } from "../engine/habits";
import { pausesLeft, timeoutsOf } from "../engine/liveMatch";
import { placeText } from "./career/plays/places";
import { signed } from "./coachText";
import { UtilityIcon } from "./GearIcons";
export default function Board({
  m,
  apply,
  close,
  online = false,
  children,
}: {
  m: LiveMatchState;
  apply: (m: LiveMatchState) => void;
  close: () => void;
  /** Contra gente quem conta as pausas é o servidor. */
  online?: boolean;
  children?: React.ReactNode;
}) {
  const { t } = useI18n();
  // O que a semana deixou pronto para esta pausa: a jogada ensaiada e o costume que o estudo achou.
  const rehearsed = m.prep?.filter((c) => c.when === "PAUSE") ?? [];
  const plans = MAP_TACTICAL_PLANS[m.mapId];
  const [p, P] = useState(
      plans.find((x) => x.id === m.activePlanId) ?? plans[0],
    ),
    [layers, L] = useState([true, true, true, true]),
    [meta, M] = useState<MapMeta>(),
    [ink, D] = useState<string[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    loadMapAssets(m.mapId)
      .then((a) => M(a.meta))
      .catch(() => M(undefined));
  }, [m.mapId]);
  const next = applyTacticalTimeout(m, p.id);
  // Entre rounds o plano só entra no próximo: a conta é com os dez de pé, e o que vale é quanto ele soma.
  const between = m.roundPhase === "ended",
    [was, will] = [m, next].map((x) =>
      estimateRoundWinProbability(between ? { ...x, c4State: "carried", units: x.units.map((u) => ({ ...u, alive: true, hp: 100 })) } : x),
    );
  function xy(n: string) {
    const l = meta!.landmarks[n];
    return [l.rx * 1000, l.ry * 1000];
  }
  function marker(n: string, type: UtilityId, color: string) {
    const [x, y] = xy(n);
    return (
      <g
        key={n + type}
        transform={"translate(" + x + " " + y + ")"}
        color="white"
      >
        {type === "flash" ? (
          <path
            fill={color}
            d="M0 -44L12 -20L34 -32L22 -7L44 4L20 14L27 37L0 23L-28 37L-21 12L-44 0L-20 -10L-30 -34L-10 -21Z"
          />
        ) : (
          <circle r="31" fill={color} stroke="white" strokeWidth="3" />
        )}
        <g transform="translate(-20 -20)">
          <UtilityIcon type={type} size={40} />
        </g>
      </g>
    );
  }
  return (
    <dialog ref={dialog} className="huddle" data-side={m.userSide} aria-labelledby="huddle-title" onCancel={close}>
        <div className="radar">
          <img
            src={assetUrl(`maps3d/${m.mapId}_radar.png`)}
            draggable={false}
            alt={t("tactics.radar")}
          />
          <svg
            viewBox="0 0 1000 1000"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              D((old) => [...old, ""]);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const r = e.currentTarget.getBoundingClientRect(),
                pt = [
                  ((e.clientX - r.left) * 1000) / r.width,
                  ((e.clientY - r.top) * 1000) / r.height,
                ].join(",");
              D((old) => [...old.slice(0, -1), old[old.length - 1] + " " + pt]);
            }}
          >
            {meta && (
              <>
                {[p.routes, layers[3] ? (p.ctRotations ?? []) : []].map(
                  (routes, i) => (
                    <g key={i} color={i ? "#5b9cf5" : "#e5a93b"}>
                      <defs>
                        <marker
                          id={"a" + i}
                          orient="auto"
                          markerWidth="5"
                          markerHeight="5"
                          refX="4"
                          refY="2.5"
                        >
                          <path fill="currentColor" d="M0 0L5 2.5L0 5Z" />
                        </marker>
                      </defs>
                      {routes.map((r, j) => (
                        <polyline
                          key={j}
                          points={r.map(xy).join(" ")}
                          stroke="currentColor"
                          strokeWidth={9}
                          strokeDasharray={i ? "16 8" : undefined}
                          fill="none"
                          markerEnd={"url(#a" + i + ")"}
                        />
                      ))}
                    </g>
                  ),
                )}
                {layers[0] &&
                  p.smokes.map((n) => marker(n, "smoke", "#5d6f86"))}
                {layers[1] && marker(p.flash, "flash", "#c98a12")}
                {layers[2] && marker(p.molly, "molotov", "#b4471f")}
                {[
                  ...new Set(
                    p.routes.map((r) => r[r.length - 1]).concat(p.smokes),
                  ),
                ].map((n) => {
                  const [x, y] = xy(n);
                  return (
                    <text
                      key={n}
                      x={x}
                      y={y - 37}
                      fill="white"
                      stroke="#111"
                      strokeWidth="6"
                      paintOrder="stroke"
                      textAnchor="middle"
                      style={{ textTransform: "uppercase" }}
                      fontSize="23"
                    >
                      {placeText(m.mapId, n)}
                    </text>
                  );
                })}
              </>
            )}
            {ink.map((points, i) => (
              <polyline
                key={i}
                points={points}
                fill="none"
                stroke="#ffe461"
                strokeLinecap="round"
                strokeWidth="6"
              />
            ))}
          </svg>
        </div>
        <div className="huddle-side">
          <p className="call-where"><b>{mapDisplayName(m.mapId)}</b><span>{t("live.round", { round: m.round })}</span></p>
          <h2 id="huddle-title">Timeout</h2>
          {!online && (
            <p className="huddle-pauses">
              <span>{t("live.pausesLeft", { left: pausesLeft(m), total: timeoutsOf(m) })}</span>
              {knowsHabit(m, "PAUSA_PREVISIVEL") && <b data-bad>{t("live.hintPause")}</b>}
              {rehearsed.map((c) => <b key={c.id}>{td(c.label)} +{formatNumber(c.pp, { maximumFractionDigits: 1 })}</b>)}
            </p>
          )}
          {children}
          <div role="group" aria-label={t("tactics.execucao")}>
            <h3>{t("tactics.execucao")}</h3>
            <div className="huddle-plans">
              {plans.map((x) => <button key={x.id} aria-pressed={p === x} onClick={() => P(x)}>{td(x.name)}</button>)}
            </div>
            <p>{td(p.note)}</p>
          </div>
          <div className="huddle-layers">
            {[t("tactics.smokes"), t("tactics.flashes"), t("tactics.molotovs"), t("tactics.rotasCt")].map((x, i) => (
              <label key={x}>
                <input type="checkbox" checked={layers[i]} onChange={() => L(layers.map((v, j) => (i === j ? !v : v)))} />
                {x}
              </label>
            ))}
            {ink.length > 0 && <button onClick={() => D([])}>{t("tactics.limparCaneta")}</button>}
          </div>
          <footer>
            <p><b>{between ? <>{signed(will - was)}<small>{"\u00a0"}{t("solo.pts.unit")}</small></> : `${will}%`}</b><span>{between ? t("coach.nextRound") : t("tactics.chanceDoRound", { was })}, {t("coach.fx.morale", { value: `+${next.userMorale - m.userMorale}` })}</span></p>
            <button className="call-go" onClick={() => apply(next)}>{t("tactics.aplicarTaticaERetomar")}</button>
            <button className="call-skip" onClick={close}>{t("tactics.voltarSemMudar")}</button>
          </footer>
        </div>
    </dialog>
  );
}
