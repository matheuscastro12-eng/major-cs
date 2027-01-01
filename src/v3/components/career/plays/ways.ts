// A jogada em números, para o radar: por onde cada um anda, de onde sai e onde cai cada granada, e a que segundo acontece cada coisa.
import { LANE_PATHS } from "../../../data/lanePaths";
import { MAP_UNIT_POSITIONS } from "../../../data/maps";
import { PLAY_ROLES, throwsOfPlay } from "../../../data/plays";
import type { Play, PlayNade } from "../../../data/plays";
import { RADAR_POINTS } from "../../../data/radarPoints";
import { findPath, quietPath } from "../../../engine/liveMatch";
import type { MapId, PlayerRole, PlayMastery } from "../../../types";
import { BOUNDS, LOWER_BOUNDS, onFloor } from "../radarFloors";

/** Em milésimos da imagem do radar. */
export type Point = { x: number; y: number };
export type Bomb = "A" | "B";
export type Spots = Record<PlayerRole, string>;
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// ─── Quadro ──────────────────────────────────────────────────────────────────

/** Folga entre os dois andares, e em volta de tudo. */
const BETWEEN = 34;
const EDGE = 42;
const upstairs = (map: MapId, spot: string) => onFloor(map, spot, "upper");
/** Quanto o andar de baixo anda para o lado. Só a Nuke tem lugar que não aparece no de cima. */
const SHIFT = new Map<MapId, number>();
export function shiftOf(map: MapId): number {
  let shift = SHIFT.get(map);
  if (shift === undefined) {
    const low = LOWER_BOUNDS[map];
    shift = low && Object.keys(RADAR_POINTS[map]).some((spot) => !upstairs(map, spot)) ? BOUNDS[map][2] + BETWEEN - low[0] : 0;
    SHIFT.set(map, shift);
  }
  return shift;
}

/** O que o radar mostra: o mapa inteiro e, na Nuke, o andar de baixo ao lado, na mesma escala. */
export function boardOf(map: MapId): { x: number; y: number; w: number; h: number; lower: [number, number, number, number] | null } {
  const [l, t, r, b] = BOUNDS[map],
    shift = shiftOf(map),
    lower = shift ? LOWER_BOUNDS[map]! : null,
    right = lower ? lower[2] + shift : r;
  return { x: l - EDGE, y: t - EDGE, w: right - l + EDGE * 2, h: Math.max(b, lower?.[3] ?? 0) - t + EDGE * 2, lower };
}

const raw = (map: MapId, spot: string): Point => ({ x: RADAR_POINTS[map][spot][0] * 1000, y: RADAR_POINTS[map][spot][1] * 1000 });
/** Onde o lugar aparece no quadro. */
export function pointOf(map: MapId, spot: string): Point {
  const p = raw(map, spot);
  return upstairs(map, spot) ? p : { x: p.x + shiftOf(map), y: p.y };
}

/** Onde a granada aparece no quadro: no ponto exato ou no callout. */
export const landOf = (map: MapId, { at, spot }: Pick<PlayNade, "at" | "spot">): Point =>
  (spot ? { x: spot[3] + (upstairs(map, at) ? 0 : shiftOf(map)), y: spot[4] } : pointOf(map, at));

// ─── Caminhos ────────────────────────────────────────────────────────────────

/** Um trecho andado sem trocar de andar. O próximo começa onde a escada chega. */
export type Way = Point[][];

/** De um callout ao vizinho, pelo corredor. */
function lane(map: MapId, from: string, to: string): Way {
  const go = LANE_PATHS[map][`${from}|${to}`],
    flat = go ?? LANE_PATHS[map][`${to}|${from}`] ?? [],
    turns = Array.from({ length: flat.length / 2 }, (_, i): Point => ({ x: flat[i * 2], y: flat[i * 2 + 1] }));
  if (!go) turns.reverse();
  const [a, b] = [upstairs(map, from), upstairs(map, to)],
    down = (p: Point) => ({ x: p.x + shiftOf(map), y: p.y });
  if (a === b) return [[pointOf(map, from), ...(a ? turns : turns.map(down)), pointOf(map, to)]];
  // O corredor da escada aparece no andar de cima, e o de baixo continua de onde ela chega.
  return a ? [[raw(map, from), ...turns, raw(map, to)], [pointOf(map, to)]] : [[pointOf(map, from)], [raw(map, from), ...turns, raw(map, to)]];
}

/** Um corredor depois do outro. */
function join(parts: Way[]): Way {
  const out: Way = [];
  for (const [first, ...rest] of parts) {
    const last = out.at(-1);
    if (last) last.push(...first.slice(1));
    else out.push([...first]);
    out.push(...rest.map((p) => [...p]));
  }
  return out;
}

/** O caminho a pé por estes lugares, na ordem. De TR, do ponto de espera ao primeiro deles ele dá a volta por fora dos pontos do CT, como em campo. */
export function wayOf(map: MapId, spots: readonly string[], quiet = false): Way {
  const stops = [spots[0]],
    goals = quiet && spots.length > 1 ? [...quietPath(map, spots[0], spots[1]), ...spots.slice(2)] : spots.slice(1);
  for (const to of goals) stops.push(...findPath(map, stops.at(-1)!, to));
  return stops.length < 2 ? [[pointOf(map, stops[0])]] : join(stops.slice(1).map((to, i) => lane(map, stops[i], to)));
}

const siteSpot = (map: MapId, site: Bomb) => (site === "A" ? MAP_UNIT_POSITIONS[map].siteA : MAP_UNIT_POSITIONS[map].siteB);

/**
 * Por onde cada um passa até o fim da jogada, partindo de onde está hoje. De CT, sem avanço marcado, é a volta para o bomb
 * em que eles entram: `theirs` é o que o rival mais ataca. Quem segura o outro bomb fica.
 */
export function stopsOf(play: Play, spots: Spots, theirs: Bomb): Record<PlayerRole, string[]> {
  const { siteA, siteB } = MAP_UNIT_POSITIONS[play.mapId],
    goal = siteSpot(play.mapId, play.site ?? theirs),
    back = play.side === "CT" && play.kind !== "PUSH";
  return Object.fromEntries(PLAY_ROLES.map((slot) => {
    const spot = spots[slot];
    return [slot, back ? (spot === siteA || spot === siteB ? [spot] : [spot, goal]) : [spot, ...play.men[slot].slice(1)]];
  })) as Record<PlayerRole, string[]>;
}

/** O default não tem bomb marcado: do meio saem os dois caminhos, e o IGL escolhe na hora. */
export const forksOf = (play: Play, spots: Spots): Way[] =>
  (play.kind === "DEFAULT" ? (["A", "B"] as const).map((site) => wayOf(play.mapId, [spots.IGL, siteSpot(play.mapId, site)])) : []);

// ─── Relógio do desenho ──────────────────────────────────────────────────────

/** Em ms. DOOR: as granadas saem. GO: quem está no tempo entra. END: chegou. */
export const CLOCK = { START: 600, OPEN: 1100, DOOR: 2500, GO: 3300, END: 5600, TOTAL: 7000 } as const;
/** Voo de uma granada. */
export const FLIGHT = 550;
/** Os três passos da régua: onde cada um começa, e o instante que o mostra parado. */
export const STEPS = [{ from: 0, still: 0 }, { from: CLOCK.DOOR - FLIGHT, still: CLOCK.GO - 60 }, { from: CLOCK.GO, still: CLOCK.END + 900 }] as const;

/** Quem abre, e quanto cada um depois dele demora a mais, em ms: é a diferença entre a jogada crua e a afiada. */
const ORDER: readonly PlayerRole[] = ["ENTRY", "IGL", "LURKER", "ANCHOR", "AWP"];
const LATE: Record<PlayMastery, readonly number[]> = { RAW: [0, 780, 1250, 420, 1000], DRILLED: [0, 180, 360, 540, 700], SHARP: [0, 60, 120, 180, 240] };
const lateOf = (slot: PlayerRole, mastery: PlayMastery) => LATE[mastery][ORDER.indexOf(slot)];

/** Uma granada no desenho: quem joga, de onde, onde cai e quando sai da mão. */
export interface Throw { nade: PlayNade; from: Point; to: Point; at: number }
/** Entre duas granadas da mesma mão, em ms. */
const AGAIN = 360;
/**
 * Quando cada granada sai. Se a jogada tem granada de largada e de porta, a da largada sai antes. Crua, quem atrasa joga
 * atrasado. Uma mão solta uma de cada vez: na largada a segunda espera, e na porta a primeira se adianta.
 */
function whenOf({ nades }: Play, mastery: PlayMastery): number[] {
  const both = nades.some((n) => n.early) && nades.some((n) => !n.early),
    when = nades.map((nade) => (nade.early && both ? CLOCK.OPEN : CLOCK.DOOR - FLIGHT / 2)
      + (mastery === "RAW" ? lateOf(nade.by, mastery) : nade.kind === "flash" && mastery === "SHARP" ? 260 : 0));
  nades.forEach((nade, i) => nades.forEach((next, j) => {
    if (j <= i || next.by !== nade.by || Math.abs(when[j] - when[i]) >= AGAIN) return;
    if (nade.early && both) when[j] = when[i] + AGAIN;
    else when[i] = when[j] - AGAIN;
  }));
  return when;
}
export function throwsOf(play: Play, spots: Spots, mastery: PlayMastery): Throw[] {
  const { mapId, men } = play,
    lines = throwsOfPlay(play),
    when = whenOf(play, mastery);
  return play.nades.map((nade, i) => {
    const line = lines[i],
      stops = [spots[nade.by], ...men[nade.by].slice(1)],
      p = line && { x: line[13], y: line[14] };
    // O lugar do arremesso fica no andar do callout mais perto dele no caminho.
    const near = p && stops.reduce((a, b) => (far(raw(mapId, b), p) < far(raw(mapId, a), p) ? b : a));
    return {
      nade, to: landOf(mapId, nade), at: when[i],
      from: !p ? pointOf(mapId, stops[0]) : upstairs(mapId, near!) ? p : { x: p.x + shiftOf(mapId), y: p.y },
    };
  });
}

/** Um quadro do caminho: em que instante e em que ponto. `cut`: trocou de andar, aparece do outro lado sem atravessar o quadro. */
export interface Frame extends Point { at: number; cut?: true }

/** Anda os trechos em ordem, no mesmo passo, de `from` a `to`. */
function walk(way: Way, from: number, to: number): Frame[] {
  const size = way.reduce((sum, part) => sum + part.slice(1).reduce((n, p, i) => n + far(p, part[i]), 0), 0) || 1;
  const out: Frame[] = [];
  let gone = 0;
  way.forEach((part, k) => part.forEach((p, i) => {
    if (i) gone += far(p, part[i - 1]);
    out.push({ ...p, at: from + ((to - from) * gone) / size, ...(k > 0 && i === 0 && { cut: true as const }) });
  }));
  return out;
}

/** O caminho partido no ponto dele mais perto de `p`, com o desvio até lá e a volta. */
function detour(way: Way, p: Point): [there: Way, back: Way] {
  let best = { d: Infinity, k: 0, i: 0, at: way[0][0] };
  way.forEach((part, k) => part.forEach((a, i) => {
    const b = part[i + 1] ?? a,
      [dx, dy] = [b.x - a.x, b.y - a.y],
      u = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))),
      at = { x: a.x + dx * u, y: a.y + dy * u },
      d = far(at, p);
    if (d < best.d) best = { d, k, i, at };
  }));
  const { k, i, at } = best;
  return [
    [...way.slice(0, k), [...way[k].slice(0, i + 1), at, p]],
    [[p, at, ...way[k].slice(i + 1)], ...way.slice(k + 1)],
  ];
}

/** O filme de um homem: espera, sai do caminho para jogar as granadas dele, segura até a hora e entra. */
export function filmOf(map: MapId, stops: readonly string[], slot: PlayerRole, mastery: PlayMastery, throws: readonly Throw[], quiet = false): Frame[] {
  const start = pointOf(map, stops[0]),
    late = lateOf(slot, mastery),
    mine = throws.filter((x) => x.nade.by === slot).sort((a, b) => a.at - b.at),
    frames: Frame[] = [{ ...start, at: 0 }];
  let way = wayOf(map, stops, quiet),
    now: number = CLOCK.START;
  for (const { from, at } of mine) {
    const [there, back] = detour(way, from);
    // Quem tem pouco a andar espera no lugar, e não anda em câmera lenta.
    frames.push({ ...there[0][0], at: now }, ...walk(there, now, at));
    [way, now] = [back, at + 120];
  }
  if (stops.length < 2 && !mine.length) return [...frames, { ...start, at: CLOCK.TOTAL }];
  // Até a porta vão todos; o último trecho é a entrada.
  if (stops.length > 2 && now < CLOCK.DOOR) {
    const [there, back] = detour(way, pointOf(map, stops.at(-2)!));
    frames.push({ ...there[0][0], at: now }, ...walk(there, now, CLOCK.DOOR + late / 3));
    way = back;
  }
  const enter = walk(way, Math.max(now, CLOCK.GO + late), CLOCK.END + late),
    end = enter.at(-1)!;
  return [...frames, ...enter, { x: end.x, y: end.y, at: CLOCK.TOTAL }];
}

/** Onde o filme está neste instante. */
export function whereAt(film: readonly Frame[], at: number): Point {
  const next = film.findIndex((f) => f.at >= at);
  if (next <= 0) return film[next < 0 ? film.length - 1 : 0];
  const [a, b] = [film[next - 1], film[next]],
    k = b.at === a.at || b.cut ? 1 : (at - a.at) / (b.at - a.at);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

// ─── Nomes e granadas ────────────────────────────────────────────────────────

/** Um pedaço do mapa, em px: o centro, meia largura e meia altura. O `soft` só é coberto por quem não achou outro lugar. */
export interface Box extends Point { half: number; tall: number; soft?: boolean }
/** Quanto um nome sobe ou desce atrás de lugar, em px. Os últimos passos, e os lados, só para quem não pode faltar. */
const CLIMB = [0, 26, -26, 40, -40, 14, -14, 56, -56, 72, -72];
/** Quanto ele anda para o lado, além da própria meia largura. */
const SIDEWAYS = [6, 24, 40];
/** Onde pôr cada um sem cobrir nada, o mais perto possível do ponto dele. Quem vem antes escolhe antes, e quem não cabe fica de fora. */
export function fit<T extends Box & { said: boolean }>(items: readonly T[], taken: readonly Box[], width: number, height: number): T[] {
  const full = [...taken];
  return items.flatMap((item) => {
    const { x, y, half, tall, said } = item,
      places = (said ? CLIMB.flatMap((dy) => [0, ...SIDEWAYS.flatMap((n) => [half + n, -half - n])].map((dx) => [dx, dy])) : CLIMB.slice(0, 5).map((dy) => [0, dy]))
        .sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
        .map(([dx, dy]) => ({ x: Math.min(width - half, Math.max(half, x + dx)), y: Math.min(height - tall, Math.max(tall, y + dy)) })),
      clear = (q: Point, o: Box) => Math.abs(o.x - q.x) > half + o.half || Math.abs(o.y - q.y) > tall + o.tall,
      room = places.find((q) => full.every((o) => clear(q, o))) ?? (said ? places.find((q) => full.every((o) => o.soft || clear(q, o))) : undefined);
    if (!room) return [];
    full.push({ ...room, half, tall });
    return [{ ...item, ...room }];
  });
}

// ─── Discos ──────────────────────────────────────────────────────────────────

/** Quem ficaria em cima de outro anda o mínimo para os dois caberem, sem sair do quadro: devolve o desvio de cada um. */
export function apart(points: readonly Point[], gap: number, { x, y, w, h }: { x: number; y: number; w: number; h: number }): Point[] {
  const at = points.map((p) => ({ ...p })),
    inside = (n: number, from: number, size: number) => Math.min(from + size - gap / 2, Math.max(from + gap / 2, n));
  for (let turn = 0, moved = true; moved && turn < 60; turn++) {
    moved = false;
    at.forEach((p, i) => at.slice(i + 1).forEach((q) => {
      const d = far(p, q);
      if (d > gap - 0.5) return;
      moved = true;
      // No mesmo ponto não há para onde empurrar: cada par abre numa direção.
      const [ux, uy] = d > 0.01 ? [(q.x - p.x) / d, (q.y - p.y) / d] : [Math.cos(i * 2.4 + 0.6), Math.sin(i * 2.4 + 0.6)],
        push = (gap - d) / 2;
      Object.assign(p, { x: p.x - ux * push, y: p.y - uy * push });
      Object.assign(q, { x: q.x + ux * push, y: q.y + uy * push });
    }));
    for (const p of at) Object.assign(p, { x: inside(p.x, x, w), y: inside(p.y, y, h) });
  }
  return at.map((p, i) => ({ x: p.x - points[i].x, y: p.y - points[i].y }));
}
