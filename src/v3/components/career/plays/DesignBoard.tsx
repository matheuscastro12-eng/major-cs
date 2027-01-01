import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { MAP_UNIT_POSITIONS } from "../../../data/maps";
import { PLAY_ROLES, playSpots } from "../../../data/plays";
import type { Play } from "../../../data/plays";
import type { NadePoint } from "../../../data/nadePoints";
import type { RealClub } from "../../../data/realTeams";
import { useI18n } from "../../../i18n";
import type { PlayerRole } from "../../../types";
import { C4Icon, UtilityIcon } from "../../GearIcons";
import Portrait from "../../PlayerJerseyPortrait";
import { mapName } from "../fmWeek";
import type { Man } from "./PlayRadar";
import { placesOn, placeText } from "./places";
import RadarImage from "./RadarImage";
import { apart, boardOf, fit, landOf, pointOf, wayOf } from "./ways";
import type { Box, Point } from "./ways";

/** Até onde um toque ainda escolhe um ponto, e quanto o aceso pode estar mais longe do que um apagado e ganhar dele, em px. */
const REACH = { lit: 40, dark: 26, lean: 10 };
/** Entre dois pontos de granada, em px: no quadro pequeno entram menos, e o dedo acerta o que quis. */
const APART = 17;
const DISC = { wide: 38, tight: 28, from: 460 };
const line = (part: Point[]) => part.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
const halfOf = (text: string) => [...text].reduce((sum, c) => sum + (c > "\u2e80" ? 6.2 : 3.5), 4);

/** O radar em que a jogada é desenhada: os pontos acesos são os que valem agora, e tocar num apagado diz por que ele não vale. */
export default function DesignBoard({ play, men, on, targets, points, clubId, clubs, onPick, onLand, onRefuse }: {
  play: Play;
  men: Man[];
  /** De quem é a vez. */
  on: PlayerRole;
  targets: readonly string[];
  /** Com uma granada na mão, onde mais ela pode cair além dos callouts. */
  points: readonly NadePoint[];
  clubId: string;
  clubs: RealClub[];
  onPick: (spot: string) => void;
  onLand: (point: NadePoint) => void;
  onRefuse: (spot: string) => void;
}) {
  const { t } = useI18n(),
    { mapId: map, side } = play,
    box = useRef<HTMLDivElement>(null),
    [width, measure] = useState(560);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => measure(Math.max(220, el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const board = boardOf(map),
    k = width / board.w,
    unit = 1 / k,
    disc = width < DISC.from ? DISC.tight : DISC.wide,
    px = (p: Point): Point => ({ x: (p.x - board.x) * k, y: (p.y - board.y) * k }),
    spots = playSpots(map).map((id) => ({ id, ...px(pointOf(map, id)), lit: targets.includes(id) })),
    fine = points.reduce<(Point & { id: string; point: NadePoint })[]>((done, point) => {
      const p = px(landOf(map, point));
      return [...spots, ...done].some((q) => Math.hypot(q.x - p.x, q.y - p.y) < APART) ? done : [...done, { ...p, id: point.spot.join(), point }];
    }, []),
    placed = men.filter((m) => play.men[m.slot].length),
    starts = placed.map((m) => pointOf(map, play.men[m.slot][0])),
    shift = apart(starts, disc * unit, board),
    home = starts.map((p, i) => px({ x: p.x + shift[i].x, y: p.y + shift[i].y })),
    tall = board.h * k,
    { siteA, siteB } = MAP_UNIT_POSITIONS[map],
    sites = ([["A", siteA], ["B", siteB]] as const).map(([letter, id]) => ({ letter, ...px(pointOf(map, id)), half: 13, tall: 13 })),
    drops = play.nades.reduce<Box[]>((done, nade) => {
      const land = { ...px(landOf(map, nade)), half: 12, tall: 12, said: true };
      return [...done, fit([land], [...sites, ...done], width, tall)[0] ?? land];
    }, []),
    cited = [...PLAY_ROLES.flatMap((slot) => play.men[slot]), ...play.nades.map((n) => n.at), ...targets],
    names = fit(placesOn(map, cited).map((p) => ({ ...p, ...px(pointOf(map, p.id)), half: halfOf(p.text), tall: 8 })), [
      ...home.map((p) => ({ ...p, half: disc / 2 + 2, tall: disc / 2 })), ...drops, ...sites, ...spots.filter((s) => s.lit).map((s) => ({ ...s, half: 9, tall: 9, soft: true })),
    ], width, tall),
    called = (id: string) => {
      const same = targets.filter((x) => placeText(map, x) === placeText(map, id));
      return same.length > 1 ? `${placeText(map, id)} ${same.indexOf(id) + 1}` : placeText(map, id);
    };
  function tap(e: PointerEvent<HTMLDivElement>) {
    if (e.button) return;
    const r = e.currentTarget.getBoundingClientRect(),
      nearest = <T extends Point>(list: readonly T[]) => list.map((s) => ({ s, d: Math.hypot(s.x - (e.clientX - r.x), s.y - (e.clientY - r.y)) })).sort((a, b) => a.d - b.d)[0],
      near = (lit: boolean) => {
        const hit = nearest(spots.filter((s) => s.lit === lit));
        return hit && { id: hit.s.id, d: hit.d };
      },
      [yes, no, free] = [near(true), near(false), nearest(fine)];
    if (free && free.d < REACH.lit && (!yes || free.d < yes.d)) return onLand(free.s.point);
    if (yes && yes.d < REACH.lit && (!no || yes.d <= no.d + REACH.lean)) onPick(yes.id);
    else if (no && no.d < REACH.dark) onRefuse(no.id);
  }
  /** No teclado o ponto escolhido some: o foco segue para o primeiro dos próximos. */
  const press = (act: () => void) => {
    act();
    requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(".pl-spot")?.focus());
  };
  return (
    <div ref={box} className="pl-board pd-board" style={{ "--ratio": board.w / board.h, "--disc": `${disc}px`, height: tall } as CSSProperties} onPointerUp={tap}>
      <svg viewBox={`${board.x} ${board.y} ${board.w} ${board.h}`} role="img" aria-label={t("common.radarDaLado", { name: mapName(map), side })}>
        <defs>
          <marker id="pd-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="context-stroke" /></marker>
        </defs>
        <RadarImage map={map} />
        {placed.flatMap(({ slot }) => {
          const way = wayOf(map, play.men[slot]);
          return way.map((part, i) => part.length > 1 && (
            <polyline key={`${slot}-${i}`} className="pl-way" data-lit={slot === on || undefined} data-dim={slot !== on || undefined} points={line(part)} strokeWidth={(slot === on ? 3 : 2.5) * unit} strokeDasharray={`${9 * unit} ${5 * unit}`} markerEnd={i === way.length - 1 ? "url(#pd-arrow)" : undefined} />
          ));
        })}
        {names.map((c) => <text key={c.id} className="fm-callout" x={c.x * unit + board.x} y={(c.y + 4) * unit + board.y} fontSize={12 * unit} strokeWidth={3 * unit} textAnchor="middle">{c.text}</text>)}
        {sites.map(({ letter, x, y }) => (
          <g key={letter} className="fm-site">
            <rect x={(x - 11) * unit + board.x} y={(y - 11) * unit + board.y} width={22 * unit} height={22 * unit} rx={4 * unit} strokeWidth={1.5 * unit} />
            <text x={x * unit + board.x} y={(y + 6) * unit + board.y} fontSize={17 * unit} textAnchor="middle">{letter}</text>
          </g>
        ))}
      </svg>
      <div className="pl-crew">
        {placed.map((m, i) => (
          <span key={m.slot} className="pl-man pd-man" data-on={m.slot === on || undefined} style={{ transform: `translate(${home[i].x.toFixed(1)}px, ${home[i].y.toFixed(1)}px)` }}>
            <Portrait nick={m.nick} playerId={m.id} displayClubId={clubId} clubs={clubs} size="sm" />
            <b>{m.n}</b>
            {side === "TR" && m.slot === "ANCHOR" && <C4Icon size={13} />}
          </span>
        ))}
        {play.nades.map((nade, i) => (
          <span key={i} className="pl-nade" data-kind={nade.kind} data-dim={nade.by !== on || undefined} style={{ left: drops[i].x, top: drops[i].y }}><span><UtilityIcon type={nade.kind} size={15} /></span></span>
        ))}
        {spots.map((s) => (s.lit
          ? <button key={s.id} type="button" className="pl-spot" style={{ left: s.x, top: s.y }} aria-label={called(s.id)} onClick={(e) => e.detail === 0 && press(() => onPick(s.id))} />
          : <span key={s.id} className="pd-dark" style={{ left: s.x, top: s.y }} />))}
        {fine.map((s, i) => (
          <button key={s.id} type="button" className="pl-spot pd-fine" style={{ left: s.x, top: s.y }} aria-label={`${placeText(map, s.point.at)} · ${i + 1}`} onClick={(e) => e.detail === 0 && press(() => onLand(s.point))} />
        ))}
      </div>
    </div>
  );
}
