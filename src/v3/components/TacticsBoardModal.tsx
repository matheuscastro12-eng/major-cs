import { useI18n, td } from "../i18n";
import { useEffect, useState, useRef } from "react";
import type { LiveMatchState, MapMeta, UtilityId } from "../types";
import { MAP_TACTICAL_PLANS, loadMapAssets } from "../data/maps";
import {
  applyTacticalTimeout,
  estimateRoundWinProbability,
  mapDisplayName,
} from "../engine/simulation";
import { UtilityIcon } from "./CsIcons";
export default function Board({
  m,
  apply,
  close,
  children,
}: {
  m: LiveMatchState;
  apply: (m: LiveMatchState) => void;
  close: () => void;
  children?: React.ReactNode;
}) {
  const { t } = useI18n();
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
    <dialog ref={dialog} onCancel={close}>
      <h2>{t("tactics.timeoutTatico", { mapId: mapDisplayName(m.mapId) })}{" "}<button onClick={close}>{t("tactics.fechar")}</button>
      </h2>
      {children}
      <div className="paper">
        <div className="radar">
          <img
            src={"/maps3d/" + m.mapId + "_radar.png"}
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
                    <g key={i} color={i ? "#2557A7" : "#C8372D"}>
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
                  p.smokes.map((n) => marker(n, "smoke", "#D95D1E"))}
                {layers[1] && marker(p.flash, "flash", "#b68915")}
                {layers[2] && marker(p.molly, "molotov", "#C8372D")}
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
                      fontSize="23"
                    >
                      {n}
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
        <div>
          <small>{t("tactics.execucaoSelecionada", { name: td(p.name) })}</small>
          <h3>{t("tactics.01Execucao")}</h3>
          {plans.map((x) => (
            <button
              key={x.id}
              className={p === x ? "on" : ""}
              onClick={() => P(x)}
            >
              {td(x.name)}
            </button>
          ))}
          <h3>{t("tactics.02Camadas")}</h3>
          {[t("tactics.smokes"), t("tactics.flashes"), t("tactics.molotovs"), t("tactics.rotasCt")].map((x, i) => (
            <label key={x}>
              <input
                type="checkbox"
                checked={layers[i]}
                onChange={() => L(layers.map((v, j) => (i === j ? !v : v)))}
              />
              {x}
            </label>
          ))}
          <p>{t("tactics.vermelhoTrAzulCt")}</p>
          <button onClick={() => D([])}>{t("tactics.limparCaneta")}</button>
          <h3>{t("tactics.03NotasDoIgl")}</h3>
          {td(p.note)}
          <p>{t("tactics.vitoriaMoral", { roundWinProbability: estimateRoundWinProbability(next), userMorale: next.userMorale - m.userMorale })}</p>
          <button
            className="wide on"
            onClick={() => {
              apply(next);

            }}
          >{t("tactics.aplicarTaticaERetomar")}</button>
        </div>
      </div>
    </dialog>
  );
}
