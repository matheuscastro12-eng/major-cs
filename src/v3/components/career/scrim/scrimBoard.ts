// O round no radar: onde os dez estão na largada, no choque e no fim. Sem 3D: são pontos que andam.
import { MAP_UNIT_POSITIONS } from "../../../data/maps";
import { findPlay, PLAY_ROLES } from "../../../data/plays";
import type { Play } from "../../../data/plays";
import { makeRng } from "../../../../engine/rng";
import { hashSeed } from "../../../engine/career";
import type { ScrimPlayer, ScrimRound } from "../../../engine/career/fmCareer";
import type { MapId } from "../../../types";
import { pointOf, wayOf } from "../plays/ways";
import type { Point } from "../plays/ways";

export interface Dot { id: string; mine: boolean; side: "CT" | "TR"; at: [Point, Point, Point]; /** Passo em que cai. */ out?: 1 | 2 }

/** Um ponto a tal parte do caminho. Troca de andar não quebra a conta: vale o trecho mais longo. */
function along(way: Point[][], share: number): Point {
  const part = way.reduce((a, b) => (b.length > a.length ? b : a)),
    lengths = part.slice(1).map((p, i) => Math.hypot(p.x - part[i].x, p.y - part[i].y));
  let left = lengths.reduce((a, b) => a + b, 0) * share;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] && lengths[i]) {
      const k = left / lengths[i];
      return { x: part[i].x + (part[i + 1].x - part[i].x) * k, y: part[i].y + (part[i + 1].y - part[i].y) * k };
    }
    left -= lengths[i];
  }
  return part.at(-1)!;
}

export function dotsOf(map: MapId, r: ScrimRound, us: readonly ScrimPlayer[], them: readonly ScrimPlayer[], own: readonly Play[] = []): Dot[] {
  const rng = makeRng(hashSeed(`${map}-${r.round}-${r.site}-${r.kills.length}`)),
    { siteA, siteB } = MAP_UNIT_POSITIONS[map],
    site = r.site === "A" ? siteA : siteB,
    other = r.site === "A" ? siteB : siteA,
    near = (p: Point, by: number): Point => ({ x: p.x + (rng() - 0.5) * by, y: p.y + (rng() - 0.5) * by }),
    attack = wayOf(map, ["TSpawn", site]),
    turn = wayOf(map, [other, site]),
    play = r.playId ? findPlay(r.playId, own) : undefined,
    fallen = new Map(r.kills.map((k, i) => [k.on, i * 2 < r.kills.length ? (1 as const) : (2 as const)]));
  return [us, them].flatMap((team, t) => team.map((p, i): Dot => {
    const mine = t === 0,
      side = mine ? r.side : r.side === "CT" ? "TR" : "CT",
      men = mine ? play?.men[PLAY_ROLES[i]] : undefined,
      goal = pointOf(map, site);
    // Com a jogada do livro em campo, os nossos saem dos lugares dela.
    const from = men ? pointOf(map, men[0]) : side === "TR" ? near(along(attack, 0.25 + i * 0.07), 46) : near(pointOf(map, i < 3 ? site : other), 90),
      meet = side === "TR" ? near(along(attack, 0.74 + i * 0.045), 40) : i < 3 || r.spot === "RETAKE" ? near(goal, 110) : near(along(turn, 0.6 + i * 0.05), 30),
      end = r.end === "TIME" && side === "TR" ? near(meet, 50) : near(goal, 120);
    return { id: p.id, mine, side, at: [from, meet, end], ...(fallen.has(p.id) && { out: fallen.get(p.id) }) };
  }));
}
