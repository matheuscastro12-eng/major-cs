import { useI18n } from "../i18n";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { MAP_UNIT_POSITIONS } from "../data/maps";
import { RADAR_POINTS } from "../data/radarPoints";
import type { ViewportHandle } from "../engine/render3d/matchScene";
import type { LiveMatchState, LiveUnit, MapId } from "../types";
import {
  BOUNDS,
  LOWER_BOUNDS,
  floorOf,
  hasFloors,
  onFloor,
} from "./career/radarFloors";
import type { Floor } from "./career/radarFloors";

/** Posição no radar inteiro, 0..1, e para onde o jogador olha (x para a direita, y para baixo). */
type Blip = { x: number; y: number; dx: number; dy: number; alive: boolean };

const COLOR = { TR: "#E5A93B", CT: "#5B9CF5" } as const;
const FRAME_MS = 1000 / 30;
/** 60 graus de visão. */
const CONE = Math.PI / 6;
/**
 * Clareamento de cada radar até o mesmo cinza. Os PNGs da Valve vêm em tons muito diferentes (luminância mediana do
 * piso: anubis 137 e nuke 140 contra 58 a 98 nos outros), e um ganho único deixava Anubis e Nuke brancos, com os
 * ícones amarelos sumindo em cima. Ganho = 136 / mediana, entre 0,95 e 2.
 */
const RADAR_GAIN: Record<MapId, number> = {
  de_ancient: 1.77, de_anubis: 0.99, de_dust2: 1.72, de_inferno: 2, de_mirage: 1.86, de_nuke: 0.97, de_train: 1.42,
};

/** Sem a cena 3D (radar de reserva, carregando) a posição sai da rota da simulação. */
function fromRoute(map: MapId, u: LiveUnit): Blip {
  const a = RADAR_POINTS[map][u.originLandmark] ?? [0.5, 0.5],
    b = RADAR_POINTS[map][u.targetLandmark] ?? a,
    d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return {
    x: a[0] + (b[0] - a[0]) * u.progress,
    y: a[1] + (b[1] - a[1]) * u.progress,
    dx: (b[0] - a[0]) / d,
    dy: (b[1] - a[1]) / d,
    alive: u.alive,
  };
}

/** Recorte quadrado do piso útil, em 0..1 da imagem. */
function crop(map: MapId, floor: Floor) {
  const [l, t, r, b] = (floor === "lower" && LOWER_BOUNDS[map]) || BOUNDS[map],
    side = (Math.max(r - l, b - t) * 1.1) / 1000;
  return {
    side,
    left: (l + r) / 2000 - side / 2,
    top: (t + b) / 2000 - side / 2,
  };
}

/** Radar da transmissão: mapa parado embaixo, jogadores e C4 num canvas a 30 Hz por cima. */
export function GotvRadar2D({
  match,
  pov,
  viewport,
  replaying,
}: {
  match: LiveMatchState;
  pov: string;
  viewport: RefObject<ViewportHandle | null>;
  replaying: boolean;
}) {
  const { t } = useI18n();
  const map = match.mapId,
    info = MAP_UNIT_POSITIONS[map],
    focus = match.units.find((u) => u.id === pov),
    [pick, setPick] = useState<Floor | null>(null),
    // O piso segue quem está na câmera, a não ser que a pessoa escolha.
    floor =
      pick ?? floorOf(map, focus?.targetLandmark ?? info.siteA, "upper"),
    box = crop(map, floor),
    canvas = useRef<HTMLCanvasElement>(null),
    latest = useRef({ match, pov, floor, box, replaying });
  useEffect(() => {
    latest.current = { match, pov, floor, box, replaying };
  });
  useEffect(() => {
    const el = canvas.current,
      ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    let id = 0,
      last = 0;
    const draw = (now: number) => {
      id = requestAnimationFrame(draw);
      if (now - last < FRAME_MS - 2) return;
      last = now;
      const { match: m, pov: seen, floor: f, box: b, replaying: rep } =
          latest.current,
        dpr = Math.min(2, window.devicePixelRatio || 1),
        size = el.clientWidth;
      if (!size) return;
      if (el.width !== Math.round(size * dpr))
        el.width = el.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const live = viewport.current?.radar(),
        // Radar menor, marcador menor, até um limite legível.
        k = Math.max(0.78, Math.min(1.1, size / 196)),
        px = (v: number) => ((v - b.left) / b.side) * size,
        py = (v: number) => ((v - b.top) / b.side) * size,
        blips = m.units.map(
          (u, i): Blip => live?.[i] ?? fromRoute(m.mapId, u),
        ),
        order = m.units
          .map((_, i) => i)
          // Mortos no fundo, quem está na câmera por cima de todos.
          .sort((i, j) => {
            const z = (n: number) =>
              m.units[n].id === seen ? 2 : blips[n].alive ? 1 : 0;
            return z(i) - z(j);
          });
      const site =
        m.c4State === "planted" && !rep && m.c4Site
          ? RADAR_POINTS[m.mapId][
              MAP_UNIT_POSITIONS[m.mapId][m.c4Site === "A" ? "siteA" : "siteB"]
            ]
          : null;
      if (site) {
        const x = px(site[0]),
          y = py(site[1]),
          // Pulsa mais rápido perto da explosão, no ritmo do bipe.
          beat = (now / (m.c4TimerSec < 10 ? 450 : 1000)) % 1;
        ctx.strokeStyle = `rgba(255,86,72,${m.paused ? 0.8 : 1 - beat})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, (m.paused ? 9 : 5 + beat * 11) * k, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#FF5648";
        ctx.strokeStyle = "#0B0E14";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y - 6 * k);
        ctx.lineTo(x + 6 * k, y);
        ctx.lineTo(x, y + 6 * k);
        ctx.lineTo(x - 6 * k, y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      for (const i of order) {
        const u = m.units[i],
          p = blips[i],
          x = px(p.x),
          y = py(p.y),
          on = u.id === seen,
          r = 5 * k;
        if (!p.alive) {
          ctx.globalAlpha = 0.6;
          ctx.strokeStyle = COLOR[u.side];
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          const s = 3 * k;
          ctx.moveTo(x - s, y - s);
          ctx.lineTo(x + s, y + s);
          ctx.moveTo(x + s, y - s);
          ctx.lineTo(x - s, y + s);
          ctx.stroke();
          ctx.globalAlpha = 1;
          continue;
        }
        const here = onFloor(
          m.mapId,
          u.progress > 0.5 ? u.targetLandmark : u.originLandmark,
          f,
        );
        ctx.globalAlpha = here || rep ? 1 : 0.5;
        const angle = Math.atan2(p.dy, p.dx);
        if (on) {
          const reach = 34 * k,
            glow = ctx.createRadialGradient(x, y, 0, x, y, reach);
          glow.addColorStop(0, "rgba(255,255,255,.5)");
          glow.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.arc(x, y, reach, angle - CONE, angle + CONE);
          ctx.closePath();
          ctx.fill();
        }
        // Bico na direção do olhar.
        ctx.fillStyle = COLOR[u.side];
        ctx.beginPath();
        ctx.moveTo(
          x + Math.cos(angle) * r * 1.75,
          y + Math.sin(angle) * r * 1.75,
        );
        ctx.arc(x, y, r, angle + 0.75, angle - 0.75 + Math.PI * 2);
        ctx.closePath();
        ctx.strokeStyle = "#0B0E14";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fill();
        if (on) {
          ctx.strokeStyle = "#FFF";
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          ctx.arc(x, y, r + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = "#0B0E14";
        ctx.font = `700 ${8 * k}px Inter, Arial, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String((i + 1) % 10), x, y + 0.5);
        if (u.hasC4 && m.c4State === "carried" && !rep) {
          ctx.fillStyle = "#FF5648";
          ctx.strokeStyle = "#0B0E14";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.rect(x + r * 0.7, y + r * 0.5, 6 * k, 5 * k);
          ctx.stroke();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [viewport]);
  const carrier = match.units.find((u) => u.alive && u.hasC4),
    pct = (v: number) => `${v * 100}%`;
  return (
    <div className="gotv-radar">
      <div
        className="gotv-radar-map"
        role="img"
        aria-label={t("live.radarC4", { value: match.c4State === "planted" ? t("live.plantadaNoSite", { c4Site: match.c4Site }) : carrier ? t("live.comNick", { nick: carrier.nick }) : t("live.foraDeJogo") })}
      >
        <img
          alt=""
          src={`${import.meta.env.BASE_URL}maps3d/${map}_radar${floor === "lower" ? "_lower" : ""}.png`}
          style={{
            filter: `grayscale(0.85) brightness(${RADAR_GAIN[map] ?? 1.7}) contrast(1.05)`,
            width: pct(1 / box.side),
            height: pct(1 / box.side),
            left: pct(-box.left / box.side),
            top: pct(-box.top / box.side),
          }}
        />
        {(["A", "B"] as const).map((letter) => {
          const id = info[letter === "A" ? "siteA" : "siteB"],
            at = RADAR_POINTS[map][id];
          return at && onFloor(map, id, floor) ? (
            <b
              key={letter}
              data-live={match.c4Site === letter && match.c4State === "planted"}
              style={{
                left: pct((at[0] - box.left) / box.side),
                top: pct((at[1] - box.top) / box.side),
              }}
            >
              {letter}
            </b>
          ) : null;
        })}
        <canvas ref={canvas} />
      </div>
      {hasFloors(map) && (
        <button
          aria-label={t("live.pisoTrocarPiso", { value: floor === "upper" ? t("live.superior") : t("live.inferior") })}
          onClick={() => setPick(floor === "upper" ? "lower" : "upper")}
        >
          {floor === "upper" ? t("live.superior") : t("live.inferior")}
        </button>
      )}
    </div>
  );
}
