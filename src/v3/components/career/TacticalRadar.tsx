import { useI18n, td } from "../../i18n";
import { useLayoutEffect, useRef, useState } from "react";
import { RADAR_POINTS } from "../../data/radarPoints";
import { MAP_TACTICAL_PLANS, MAP_UNIT_POSITIONS } from "../../data/maps";
import type { MapId, Side } from "../../types";
import { BOUNDS, LOWER_BOUNDS, onFloor } from "./radarFloors";
import type { Floor } from "./radarFloors";

type Point = { x: number; y: number };
export type BoardPin = {
  id: string;
  n: number;
  nick: string;
  role: string;
  spot: string;
};

const pt = (map: MapId, id: string): Point | null => {
  const p = RADAR_POINTS[map][id];
  return p ? { x: p[0] * 1000, y: p[1] * 1000 } : null;
};
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Afasta discos que se cobririam: anel ao redor da posição real, primeiro ângulo livre. */
function spread(
  pins: { id: string; at: Point }[],
  blocked: Point[],
  gap: number,
) {
  const placed: Point[] = [],
    out = new Map<string, Point>();
  for (const { id, at } of pins) {
    const free = (p: Point) =>
      placed.every((q) => far(p, q) >= gap) &&
      blocked.every((q) => far(p, q) >= gap);
    let best = at;
    if (!free(at))
      search: for (const ring of [1.05, 1.6, 2.2])
        for (let i = 0; i < 12; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 6,
            p = {
              x: at.x + Math.cos(a) * gap * ring,
              y: at.y + Math.sin(a) * gap * ring,
            };
          if (free(p)) {
            best = p;
            break search;
          }
        }
    placed.push(best);
    out.set(id, best);
  }
  return out;
}

/** Radar da prancheta: enquadra o piso útil e aplica o mesmo recorte à imagem e aos pontos. */
export function TacticalRadar({
  map,
  name,
  side,
  floor,
  pins,
  active,
  routes,
  labelOf,
  onPick,
  onMove,
  onFail,
}: {
  map: MapId;
  name: string;
  side: Side;
  floor: Floor;
  pins: BoardPin[];
  active: string | null;
  routes: boolean;
  labelOf: (spot: string) => string;
  onPick: (id: string | null) => void;
  onMove: (id: string, spot: string) => void;
  onFail: () => void;
}) {
  const { t } = useI18n();
  const box = useRef<SVGSVGElement>(null),
    [width, measure] = useState(520);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const on = () => measure(Math.max(200, el.clientWidth));
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [l, topEdge, r, b] =
      (floor === "lower" && LOWER_BOUNDS[map]) || BOUNDS[map],
    // Lado do quadro: a maior dimensão do piso mais 6% de margem de cada lado.
    size = Math.max(r - l, b - topEdge) * 1.12,
    // Mapa largo e baixo (Nuke) não precisa de quadro quadrado.
    height = Math.min(size, Math.max((b - topEdge) * 1.12, size * 0.66)),
    left = (l + r) / 2 - size / 2,
    top = (topEdge + b) / 2 - height / 2,
    // Unidades do desenho por pixel de tela: disco e texto têm tamanho fixo em px.
    u = size / width,
    info = MAP_UNIT_POSITIONS[map],
    plan = MAP_TACTICAL_PLANS[map][0],
    sites = (
      [
        ["A", info.siteA],
        ["B", info.siteB],
      ] as const
    ).flatMap(([letter, id]) => {
      const at = onFloor(map, id, floor) && pt(map, id);
      return at ? [{ letter, id, at }] : [];
    }),
    here = pins.flatMap((p) => {
      const at = onFloor(map, p.spot, floor) && pt(map, p.spot);
      return at ? [{ ...p, at }] : [];
    }),
    shown = spread(
      here,
      sites.map((s) => s.at),
      25 * u,
    ),
    // A etiqueta do selecionado já diz onde ele está.
    chosenSpot = pins.find((p) => p.id === active)?.spot,
    // Nomes de área só onde não disputam espaço com discos e sites.
    taken = [...shown.values(), ...sites.map((s) => s.at)].map((p) => ({
      ...p,
      half: 12 * u,
    })),
    names = info.calloutLabels.flatMap(([id, label]) => {
      if (
        id === info.siteA ||
        id === info.siteB ||
        id === chosenSpot ||
        !onFloor(map, id, floor)
      )
        return [];
      const p = pt(map, id);
      if (!p) return [];
      const text = td(label),
        half = (text.length * 3.6 + 4) * u,
        at = [26, -22, 40, -36]
          .map((dy) => ({ x: p.x, y: p.y + dy * u }))
          .find((q) =>
            taken.every(
              (o) =>
                Math.abs(o.x - q.x) > half + o.half ||
                Math.abs(o.y - q.y) > 19 * u,
            ),
          );
      if (!at) return [];
      taken.push({ ...at, half });
      return [{ id, text, at }];
    }),
    spots = active
      ? Object.keys(RADAR_POINTS[map]).filter((id) => onFloor(map, id, floor))
      : [],
    chosen = here.find((p) => p.id === active),
    tag = chosen && placeTag();
  /** Etiqueta do selecionado: testa os quatro quadrantes e foge de sites, discos e bordas. */
  function placeTag() {
    const c = shown.get(chosen!.id)!,
      w =
        (Math.max(
          chosen!.nick.length * 7.6,
          (chosen!.role + labelOf(chosen!.spot)).length * 6.2 + 14,
        ) +
          20) *
        u,
      h = 40 * u;
    return (
      [
        [1, -1],
        [-1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    )
      .map(([sx, sy]) => {
        const x = sx > 0 ? c.x + 16 * u : c.x - 16 * u - w,
          y = sy > 0 ? c.y + 10 * u : c.y - 10 * u - h,
          out =
            x < left || y < top || x + w > left + size || y + h > top + height,
          hits = [...sites.map((s) => s.at), ...shown.values()].filter(
            (o) =>
              o !== c &&
              o.x > x - 12 * u &&
              o.x < x + w + 12 * u &&
              o.y > y - 12 * u &&
              o.y < y + h + 12 * u,
          ).length;
        return {
          x: Math.min(left + size - w, Math.max(left, x)),
          y,
          w,
          h,
          cost: hits + (out ? 10 : 0),
        };
      })
      .sort((a, z) => a.cost - z.cost)[0];
  }
  const line = (ids: string[]) =>
    ids
      .map((id) => pt(map, id))
      .filter((p) => !!p)
      .map((p) => `${p.x},${p.y}`)
      .join(" ");
  // Rotação entre pontos do outro piso não tem o que mostrar neste.
  const paths = (
    side === "TR" ? plan.routes : (plan.ctRotations ?? [])
  ).filter((ids) => ids.some((id) => onFloor(map, id, floor)));
  return (
    <svg
      ref={box}
      viewBox={`${left} ${top} ${size} ${height}`}
      role="group"
      aria-label={t("common.radarDaLado", { name, side })}
    >
      <defs>
        <marker
          id="fm-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="4.5"
          markerHeight="4.5"
          orient="auto-start-reverse"
        >
          <path d="M0 0L10 5L0 10Z" fill="context-stroke" />
        </marker>
        {/* corta o fio de borda que vem no próprio arquivo de alguns radares */}
        <clipPath id="fm-radar-clip">
          <rect x={4} y={4} width={992} height={992} />
        </clipPath>
      </defs>
      <image
        className="fm-radar-image"
        clipPath="url(#fm-radar-clip)"
        href={`${import.meta.env.BASE_URL}maps3d/${map}_radar${floor === "lower" ? "_lower" : ""}.png`}
        width={1000}
        height={1000}
        onError={onFail}
      />
      {names.map((c) => (
        <text
          key={c.id}
          className="fm-callout"
          x={c.at.x}
          y={c.at.y + 4 * u}
          fontSize={11 * u}
          strokeWidth={3 * u}
          textAnchor="middle"
        >
          {c.text}
        </text>
      ))}
      {routes &&
        paths.map((ids, i) => (
          <polyline
            key={i}
            className={side === "TR" ? "fm-route" : "fm-route ct"}
            points={line([...ids])}
            strokeWidth={3 * u}
            strokeDasharray={`${8 * u} ${5 * u}`}
            markerEnd="url(#fm-arrow)"
          />
        ))}
      {active &&
        spots.map((id) => {
          const p = pt(map, id)!;
          return (
            <circle
              key={id}
              className="fm-spot"
              cx={p.x}
              cy={p.y}
              r={12 * u}
              strokeWidth={2 * u}
              strokeDasharray={`${4 * u} ${3 * u}`}
              role="button"
              tabIndex={0}
              aria-label={t("common.moverPara", { labelOf: labelOf(id) })}
              onClick={() => onMove(active, id)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                onMove(active, id);
              }}
            >
              <title>{labelOf(id)}</title>
            </circle>
          );
        })}
      {here.map((p) => {
        const c = shown.get(p.id)!;
        return c === p.at ? null : (
          <g key={p.id} className="fm-link" strokeWidth={1.5 * u}>
            <line x1={c.x} y1={c.y} x2={p.at.x} y2={p.at.y} />
            <circle cx={p.at.x} cy={p.at.y} r={2.5 * u} />
          </g>
        );
      })}
      {sites.map((s) => (
        <g key={s.letter} className="fm-site">
          <rect
            x={s.at.x - 11 * u}
            y={s.at.y - 11 * u}
            width={22 * u}
            height={22 * u}
            rx={4 * u}
            strokeWidth={1.5 * u}
          />
          <text
            x={s.at.x}
            y={s.at.y + 6 * u}
            fontSize={17 * u}
            textAnchor="middle"
          >
            {s.letter}
          </text>
        </g>
      ))}
      {here.map((p) => {
        const c = shown.get(p.id)!,
          on = active === p.id;
        return (
          <g
            key={p.id}
            className="fm-pin"
            aria-pressed={on}
            role="button"
            tabIndex={0}
            aria-label={t("common.emSelecionarParaMover", { value: p.n, nick: p.nick, role: p.role, labelOf: labelOf(p.spot) })}
            onClick={() => onPick(on ? null : p.id)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              onPick(on ? null : p.id);
            }}
          >
            <title>{`${p.nick} · ${labelOf(p.spot)}`}</title>
            {/* área de toque maior que o disco */}
            <circle cx={c.x} cy={c.y} r={16 * u} fill="transparent" />
            <circle
              className="fm-disc"
              cx={c.x}
              cy={c.y}
              r={10 * u}
              fill={side === "CT" ? "var(--ct)" : "var(--tr)"}
              strokeWidth={2 * u}
            />
            <text
              className="fm-pin-num"
              x={c.x}
              y={c.y + 5 * u}
              fontSize={15 * u}
              textAnchor="middle"
            >
              {p.n}
            </text>
          </g>
        );
      })}
      {tag && chosen && (
        <g className="fm-tag" aria-hidden="true">
          <rect
            x={tag.x}
            y={tag.y}
            width={tag.w}
            height={tag.h}
            rx={4 * u}
            strokeWidth={u}
          />
          <text x={tag.x + 10 * u} y={tag.y + 17 * u} fontSize={13 * u}>
            {chosen.nick}
          </text>
          <text
            className="fm-tag-sub"
            x={tag.x + 10 * u}
            y={tag.y + 32 * u}
            fontSize={11 * u}
          >
            {chosen.role} · {labelOf(chosen.spot)}
          </text>
        </g>
      )}
    </svg>
  );
}
