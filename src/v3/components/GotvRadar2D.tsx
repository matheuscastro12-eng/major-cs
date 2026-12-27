import { assetUrl } from "../assets";
import { useI18n } from "../i18n";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { MAP_UNIT_POSITIONS } from "../data/maps";
import { RADAR_POINTS } from "../data/radarPoints";
import type { RadarBlip, ViewportHandle } from "../engine/render3d/matchScene";
import type { RadarCloud } from "../engine/render3d/radarCloud";
import { openCall } from "../engine/calls";
import { habitSite, habitWindow, knowsHabit } from "../engine/habits";
import { readRound } from "../engine/roundRead";
import type { BoardPlay, LiveMatchState, LiveUnit, MapId } from "../types";
import type { Play } from "../data/plays";
import { PlayAhead } from "./NextPlay";
import { litSites } from "./nextPlayView";
import {
  BOUNDS,
  LOWER_BOUNDS,
  floorOf,
  hasFloors,
  onFloor,
} from "./career/radarFloors";
import type { Floor } from "./career/radarFloors";

const COLOR = { TR: "#E5A93B", CT: "#5B9CF5" } as const;
const FRAME_MS = 1000 / 30;
/** 60 graus de visão. */
const CONE = Math.PI / 6;
/**
 * Clareamento de cada radar até o mesmo cinza. Os PNGs da Valve vêm em tons muito diferentes (luminância mediana do
 * piso: anubis 137 e nuke 140 contra 58 a 98 nos outros). Ganho = 80 / mediana: piso escuro o bastante para o amarelo e o
 * azul saltarem dele, e claro o bastante para o mapa se separar do vazio.
 */
const RADAR_GAIN: Record<MapId, number> = {
  de_ancient: 1.04, de_anubis: 0.58, de_dust2: 1.01, de_inferno: 1.18, de_mirage: 1.09, de_nuke: 0.57, de_train: 0.84,
};

/** Sem a cena 3D (radar de reserva, carregando) a posição sai da rota da simulação. */
function fromRoute(map: MapId, u: LiveUnit): RadarBlip {
  const seen = u.unseen ? 0 : 1;
  if (u.pos) return { x: 0.5 + u.pos.x / 100, y: 0.5 + u.pos.z / 100, dx: 0, dy: u.side === "TR" ? -1 : 1, alive: u.alive, seen };
  const a = RADAR_POINTS[map][u.originLandmark] ?? [0.5, 0.5],
    b = RADAR_POINTS[map][u.targetLandmark] ?? a,
    d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return {
    x: a[0] + (b[0] - a[0]) * u.progress,
    y: a[1] + (b[1] - a[1]) * u.progress,
    dx: (b[0] - a[0]) / d,
    dy: (b[1] - a[1]) / d,
    alive: u.alive,
    seen,
  };
}

/** Raio da smoke e da molotov em parte do radar inteiro. O radar da Nuke cobre mais chão no mesmo quadro. */
const SMOKE_SHARE = 0.028;
const NUKE_SMOKE_SHARE = 0.02;

/** Sem a gravação só se sabe perto de que lugar cada uma caiu. */
function cloudsNear(m: LiveMatchState, floor: Floor): RadarCloud[] {
  const share = m.mapId === "de_nuke" ? NUKE_SMOKE_SHARE : SMOKE_SHARE,
    near = (name: string, fire: boolean) => {
      const p = RADAR_POINTS[m.mapId][name];
      return p && onFloor(m.mapId, name, floor) ? [{ x: p[0], y: p[1], r: fire ? share * 0.85 : share, fire }] : [];
    };
  return [...(m.activeMolotov ? near(m.activeMolotov, true) : []), ...m.activeSmokes.flatMap((n) => near(n, false))];
}

/** Smokes e fogo no chão, por baixo dos jogadores. `whole` é o lado do radar inteiro em pixels. */
function drawUtility(ctx: CanvasRenderingContext2D, clouds: readonly RadarCloud[], px: (v: number) => number, py: (v: number) => number, whole: number) {
  for (const { x, y, r, fire } of clouds) {
    ctx.fillStyle = fire ? "rgba(240,120,40,.42)" : "rgba(206,214,224,.5)";
    ctx.strokeStyle = fire ? "rgba(255,170,90,.9)" : "rgba(240,244,250,.75)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px(x), py(y), r * whole, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

/** O que o estudo achou no mapa: a janela em que a AWP deles sempre está e o bomb que eles sempre atacam. */
function drawStudy(ctx: CanvasRenderingContext2D, m: LiveMatchState, at: Spot, k: number) {
  if (m.roundPhase === "ended") return;
  const sites = MAP_UNIT_POSITIONS[m.mapId],
    attacked = m.userSide === "CT" && m.c4State === "carried" && knowsHabit(m, "EXECUCAO_REPETIDA") ? at(habitSite(m) === "A" ? sites.siteA : sites.siteB) : null,
    watched = m.userSide === "TR" && knowsHabit(m, "AWP_REPETE") && m.units.some((u) => u.side === "CT" && u.alive && u.weapon === "AWP") ? at(habitWindow(m)) : null;
  if (attacked) {
    ctx.strokeStyle = COLOR.TR;
    ctx.lineWidth = 2 * k;
    ctx.setLineDash([5 * k, 4 * k]);
    ctx.beginPath();
    ctx.arc(attacked[0], attacked[1], 17 * k, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (watched) {
    const [x, y] = watched,
      r = 7 * k;
    for (const [color, width] of [["#0B0E14", 4], [COLOR.CT, 1.8]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * k;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(x + dx * r * 0.45, y + dy * r * 0.45);
        ctx.lineTo(x + dx * r * 1.6, y + dy * r * 1.6);
      }
      ctx.stroke();
    }
  }
}

/** Caminho no radar, com contorno escuro para aparecer em qualquer piso. */
function drawPath(ctx: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], color: string, alpha: number, width: number, dash: readonly number[] = [], offset = 0) {
  if (points.length < 2) return;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash([]);
  ctx.globalAlpha = alpha * 0.7;
  ctx.strokeStyle = "#0B0E14";
  ctx.lineWidth = width * 2;
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash([...dash]);
  ctx.lineDashOffset = offset;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

type Way = ViewportHandle["way"];
type Spot = (landmark: string) => [number, number] | null;

/** O que falta do caminho de cada um, do ponto em que ele está ao destino, por dentro dos corredores. */
function wayOf(u: LiveUnit, blip: RadarBlip, at: Spot, px: (v: number) => number, py: (v: number) => number, way?: Way) {
  const stops = [...(u.progress < 0.9 ? [u.targetLandmark] : []), ...u.route].filter((n) => at(n));
  if (!stops.length) return [];
  const [bx, by] = [px(blip.x), py(blip.y)],
    // Entre onde ele está e a primeira parada, o corredor já andado fica para trás.
    lane = u.originLandmark === stops[0] ? [] : (way?.(u.originLandmark, stops[0]) ?? []).map(([x, y]) => [px(x), py(y)] as [number, number]),
    near = lane.reduce((best, p, i) => (Math.hypot(p[0] - bx, p[1] - by) < Math.hypot(lane[best][0] - bx, lane[best][1] - by) ? i : best), 0),
    points: [number, number][] = [[bx, by], ...lane.slice(near + 1)];
  if (points.length === 1) points.push(at(stops[0])!);
  stops.slice(1).forEach((next, i) => {
    const line = way?.(stops[i], next) ?? [];
    points.push(...(line.length ? line.map(([x, y]) => [px(x), py(y)] as [number, number]) : [at(next)!]));
  });
  return points;
}

/** Corta o fim do risco a `short` do destino: em cima da letra do bomb ele esconde a letra. */
function trimEnd(points: [number, number][], short: number) {
  const end = points[points.length - 1];
  while (points.length > 1 && Math.hypot(points[points.length - 2][0] - end[0], points[points.length - 2][1] - end[1]) < short) points.splice(points.length - 2, 1);
  if (points.length < 2) return points;
  const from = points[points.length - 2],
    d = Math.hypot(end[0] - from[0], end[1] - from[1]) || 1;
  points[points.length - 1] = [end[0] + ((from[0] - end[0]) * short) / d, end[1] + ((from[1] - end[1]) * short) / d];
  return points;
}

/** O plano do nosso time enquanto ninguém muda a ordem: por onde cada um vai. */
function drawPlan(ctx: CanvasRenderingContext2D, m: LiveMatchState, blips: readonly RadarBlip[], at: Spot, px: (v: number) => number, py: (v: number) => number, k: number, way?: Way) {
  if (openCall(m, m.userSide) || (m.roundPhase !== "setup" && m.roundPhase !== "execute")) return;
  const { siteA, siteB } = MAP_UNIT_POSITIONS[m.mapId];
  m.units.forEach((u, i) => {
    if (u.side !== m.userSide || !blips[i].alive) return;
    const goal = u.route[u.route.length - 1] ?? u.targetLandmark,
      path = wayOf(u, blips[i], at, px, py, way),
      far = path.length > 1 && Math.hypot(path[path.length - 1][0] - path[0][0], path[path.length - 1][1] - path[0][1]);
    // Quem já chegou não tem caminho: um risco de meio passo só suja o ponto.
    if (!far || far < 16 * k) return;
    const site = goal === siteA || goal === siteB;
    if (site) trimEnd(path, 13 * k);
    drawPath(ctx, path, COLOR[u.side], 0.62, 1.4 * k);
    if (site || path.length < 2) return;
    const [x, y] = path[path.length - 1];
    ctx.fillStyle = COLOR[u.side];
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.arc(x, y, 2.4 * k, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
}

/** Segundos em que a queda de alguém ainda pulsa no lugar dela. */
const FALL_SECONDS = 1.4;

function drawFalls(ctx: CanvasRenderingContext2D, m: LiveMatchState, blips: readonly RadarBlip[], px: (v: number) => number, py: (v: number) => number, k: number) {
  for (const kill of m.roundKills) {
    const age = (m.roundElapsedSec - kill.t) / FALL_SECONDS;
    if (age < 0 || age >= 1) continue;
    const i = m.units.findIndex((u) => u.id === kill.victimId);
    if (i < 0 || blips[i].alive || blips[i].seen < 1) continue;
    ctx.globalAlpha = 1 - age;
    ctx.strokeStyle = COLOR[m.units[i].side];
    ctx.lineWidth = 2.4 * k;
    ctx.beginPath();
    ctx.arc(px(blips[i].x), py(blips[i].y), (4 + age * 15) * k, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

/** Segundos de round em que a rota da chamada fica forte, e quanto ela some depois. */
const ROUTE_SECONDS = 7;

/** Para onde a última chamada mandou cada um: a rota corre do jogador ao destino, e quem caiu na isca corre para ela. */
function drawCall(
  ctx: CanvasRenderingContext2D,
  m: LiveMatchState,
  now: number,
  blips: readonly RadarBlip[],
  at: Spot,
  px: (v: number) => number,
  py: (v: number) => number,
  k: number,
  walk?: Way,
) {
  const call = openCall(m, m.userSide);
  if (!call || m.roundPhase === "ended") return;
  const age = m.roundElapsedSec - call.at,
    fresh = Math.max(0, Math.min(1, (ROUTE_SECONDS - age) / 2)),
    still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || m.paused,
    sites = MAP_UNIT_POSITIONS[m.mapId],
    path = (i: number, color: string, alpha: number, dash: number[], end?: string) => {
      if (!blips[i].alive) return;
      const goal = end && at(end),
        way = goal ? [[px(blips[i].x), py(blips[i].y)] as [number, number], goal] : end ? [] : wayOf(m.units[i], blips[i], at, px, py, walk);
      drawPath(ctx, way, color, alpha, 2.2 * k, dash.map((v) => v * k), still ? 0 : -now / 28);
    },
    ring = (site: "A" | "B" | null, color: string) => {
      const p = site && at(site === "A" ? sites.siteA : sites.siteB);
      if (!p || !fresh) return;
      const beat = still ? 0.4 : (now / 900) % 1;
      ctx.globalAlpha = fresh * (1 - beat);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5 * k;
      ctx.beginPath();
      ctx.arc(p[0], p[1], (12 + beat * 16) * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
  ring(call.site, "#F8FAFF");
  for (const o of call.orders) {
    const i = m.units.findIndex((u) => u.id === o.unitId);
    if (i < 0 || o.duty === "HOLD") continue;
    if (o.mood === "STUBBORN" || (call.doneAt !== undefined && !o.way)) continue;
    // Quem ainda não ouviu, ou tem posto próprio: o risco vai até o lugar pedido, e quem não saiu fica mais apagado.
    if (o.mood && (o.way || o.duty === "POST" || !call.site)) {
      if (!at(o.to)) continue;
      const goal = at(o.to)!, [x, y] = [px(blips[i].x), py(blips[i].y)];
      if (!blips[i].alive || Math.hypot(goal[0] - x, goal[1] - y) < 9 * k) continue;
      const own = o.way ? [] : wayOf(m.units[i], blips[i], at, px, py, walk);
      drawPath(ctx, own.length > 1 ? own : [[x, y], goal], COLOR[call.side], o.way ? 0.35 : 0.9, 2.2 * k, [(o.way ? 2 : 7) * k, 5 * k], still || o.way ? 0 : -now / 28);
      ctx.strokeStyle = COLOR[call.side];
      ctx.globalAlpha = o.way ? 0.5 : 1;
      ctx.lineWidth = 1.8 * k;
      ctx.beginPath();
      ctx.arc(goal[0], goal[1], 4.5 * k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      continue;
    }
    if (o.duty === "GO" && call.arrivedAt !== null) continue;
    path(i, COLOR[call.side], 0.35 + 0.65 * fresh, o.duty === "BAIT" ? [2, 5] : [7, 5]);
  }
  const bitten = call.testedAt === null ? 99 : m.roundElapsedSec - call.testedAt;
  if (call.decoy && bitten < ROUTE_SECONDS)
    for (const id of call.fooled) {
      const i = m.units.findIndex((u) => u.id === id);
      const lure = call.side === "TR" ? call.decoy : call.site;
      if (i >= 0) path(i, COLOR[m.units[i].side], 1, [4, 4], lure === "A" ? sites.siteA : sites.siteB);
    }
}

/** Onde o rival foi visto pela última vez. `left` vai de 1 a 0. */
function drawLastSeen(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k: number, color: string, left: number) {
  ctx.globalAlpha = 0.25 + 0.65 * left;
  ctx.setLineDash([3 * k, 2.2 * k]);
  for (const [stroke, width] of [["#0B0E14", 3.6], [color, 1.7]] as const) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(x, y, r + 0.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = `700 ${8.5 * k}px Inter, Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = "#0B0E14";
  ctx.strokeText("?", x, y + 0.5);
  ctx.fillStyle = color;
  ctx.fillText("?", x, y + 0.5);
  ctx.globalAlpha = 1;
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
  ahead,
  big = false,
}: {
  match: LiveMatchState;
  pov: string;
  viewport: RefObject<ViewportHandle | null>;
  replaying: boolean;
  /** A jogada escolhida para o próximo round, desenhada por cima no intervalo. */
  ahead?: { play: Play; spots?: BoardPlay["spots"] } | null;
  /** O radar é a tela da partida: nomes, vida, granadas e tiros entram no desenho. */
  big?: boolean;
}) {
  const { t } = useI18n();
  const map = match.mapId,
    info = MAP_UNIT_POSITIONS[map],
    focus = match.units.find((u) => u.id === pov),
    [pick, setPick] = useState<Floor | null>(null),
    goal = ahead?.play.site ?? null,
    lit = ahead ? litSites(ahead.play, ahead.spots) : [],
    // O piso segue o bomb da jogada escolhida ou quem está na câmera, a não ser que a pessoa escolha.
    floor =
      pick ?? floorOf(map, goal ? info[goal === "A" ? "siteA" : "siteB"] : (focus?.targetLandmark ?? info.siteA), "upper"),
    box = crop(map, floor),
    canvas = useRef<HTMLCanvasElement>(null),
    latest = useRef({ match, pov, floor, box, replaying, big });
  useEffect(() => {
    latest.current = { match, pov, floor, box, replaying, big };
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
      const { match: m, pov: seen, floor: f, box: b, replaying: rep, big: full } =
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
        k = Math.max(0.78, Math.min(full ? 1.9 : 1.3, size / (full ? 380 : 212))),
        px = (v: number) => ((v - b.left) / b.side) * size,
        py = (v: number) => ((v - b.top) / b.side) * size,
        blips = m.units.map(
          (u, i): RadarBlip => live?.[i] ?? fromRoute(m.mapId, u),
        ),
        order = m.units
          .map((_, i) => i)
          // Mortos no fundo, quem está na câmera por cima de todos.
          .sort((i, j) => {
            const z = (n: number) =>
              m.units[n].id === seen ? 2 : blips[n].alive ? 1 : 0;
            return z(i) - z(j);
          });
      const spot = (n: string): [number, number] | null => {
        const p = RADAR_POINTS[m.mapId][n];
        return p && onFloor(m.mapId, n, f) ? [px(p[0]), py(p[1])] : null;
      };
      drawUtility(ctx, viewport.current?.clouds() ?? cloudsNear(m, f), px, py, size / b.side);
      // Quem está trocando tiro com quem.
      for (const [from, to] of m.activeTracers) {
        const [a, c] = [blips[from], blips[to]];
        if (!a || !c || a.seen < 1 || c.seen < 1) continue;
        ctx.strokeStyle = "rgba(255,244,214,.85)";
        ctx.lineWidth = full ? 1.5 : 1.2;
        ctx.beginPath();
        ctx.moveTo(px(a.x), py(a.y));
        ctx.lineTo(px(c.x), py(c.y));
        ctx.stroke();
      }
      if (!rep) {
        drawStudy(ctx, m, spot, k);
        drawPlan(ctx, m, blips, spot, px, py, k, viewport.current?.way);
        drawCall(ctx, m, now, blips, spot, px, py, k, viewport.current?.way);
        drawFalls(ctx, m, blips, px, py, k);
      }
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
        if (p.seen < 1) {
          // Contra gente: saiu de vista. Fica vazado onde foi visto pela última vez, e some em poucos segundos.
          if (p.seen > 0) drawLastSeen(ctx, x, y, r, k, COLOR[u.side], p.seen);
          continue;
        }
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
        if (full) {
          // Nome e vida embaixo do ponto. O contorno escuro segura o contraste em qualquer piso.
          const name = Math.round(11 * Math.min(1.15, k));
          ctx.font = `600 ${name}px Inter, Arial, sans-serif`;
          ctx.lineWidth = 3;
          ctx.strokeStyle = "#0B0E14";
          ctx.fillStyle = "#F8FAFF";
          const top = y + r + name * 0.95;
          ctx.strokeText(u.nick, x, top);
          ctx.fillText(u.nick, x, top);
          const w = 26 * k,
            bar = top + name * 0.7;
          ctx.fillStyle = "#0B0E14";
          ctx.fillRect(x - w / 2 - 1, bar - 1, w + 2, 5);
          ctx.fillStyle = u.hp <= 25 ? "#FF5648" : COLOR[u.side];
          ctx.fillRect(x - w / 2, bar, w * Math.max(0, Math.min(1, u.hp / 100)), 3);
        }
        ctx.globalAlpha = 1;
      }
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [viewport]);
  const carrier = match.units.find((u) => u.alive && u.hasC4),
    stake = replaying || match.roundPhase === "ended" ? null : readRound(match).site,
    pct = (v: number) => `${v * 100}%`;
  return (
    <div className="gotv-radar" data-big={big || undefined}>
      <div
        className={"gotv-radar-map" + (ahead ? ` ${ahead.play.side}` : "")}
        role="img"
        aria-label={t("live.radarC4", { value: match.c4State === "planted" ? t("live.plantadaNoSite", { c4Site: match.c4Site }) : carrier ? t("live.comNick", { nick: carrier.nick }) : t("live.foraDeJogo") })}
      >
        <img
          alt=""
          src={assetUrl(`maps3d/${map}_radar${floor === "lower" ? "_lower" : ""}.png`)}
          style={{
            filter: `grayscale(0.85) brightness(${RADAR_GAIN[map] ?? 1}) contrast(1.05)`,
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
              data-stake={stake === letter || undefined}
              data-goal={lit.includes(letter) || undefined}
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
        {ahead && <PlayAhead key={ahead.play.id} {...ahead} box={box} floor={floor} />}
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
