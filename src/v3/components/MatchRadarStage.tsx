import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
import { useI18n } from "../i18n";
import { EnginePlayback } from "../engine/cs/playback";
import { loadStagedMeta } from "../engine/cs/stage";
import { loadFailed } from "../engine/matchLoad";
import { NavPaths } from "../engine/render3d/navPaths";
import type { MapNavData } from "../engine/render3d/navPaths";
import { radarCloud } from "../engine/render3d/radarCloud";
import type { RadarBlip, ViewportHandle } from "../engine/render3d/matchScene";
import { canWatch, povIndexFromKey } from "../engine/render3d/broadcast";
import type { LiveMatchState, MapId, MapMeta } from "../types";
import { useLoadAttempt, useStaged } from "./useMatchLoad";

/** Milissegundos entre dois passos da partida. O radar desenha a 30 Hz por cima e alisa o caminho. */
const STEP_MS = 66;
/** Quanto o ponto demora para alcançar a posição da simulação, em ms. */
const SMOOTH_MS = 110;
/** Salto maior que isto, em parte do radar, é corte: o ponto reaparece no lugar. */
const CUT = 0.12;
/** Cinco no mesmo canto não viram um ponto só. */
const SPREAD = 0.007;

type Ready = { mapId: MapId; meta: MapMeta; nav: NavPaths; metre: number };

async function loadNav(mapId: MapId): Promise<Ready> {
  const base = `${import.meta.env.BASE_URL}maps3d/${mapId}`;
  const [meta, nav] = await Promise.all([
    loadStagedMeta(mapId, false),
    // Sem os corredores os pontos andam em linha reta: pior, mas a partida segue.
    fetch(`${base}_nav.json`).then((r) => (r.ok ? (r.json() as Promise<MapNavData>) : null)).catch(() => null),
  ]);
  return { mapId, meta, nav: new NavPaths(meta, nav), metre: 100 / (meta.radarTransform.scale * 1024) / 0.0254 };
}

/**
 * A partida só no minimapa: nenhum WebGL, só o relógio da simulação e as posições de cada um no corredor. Quem desenha
 * é o GotvRadar2D, que lê `radar()` daqui do mesmo jeito que leria da cena 3D.
 */
export function MatchRadarStage({
  match,
  onAdvance,
  onPovChange,
  ref,
}: {
  match: LiveMatchState;
  onAdvance?: (dtSec: number, meta: MapMeta) => void;
  onPovChange: (unitId: string) => void;
  ref?: Ref<ViewportHandle>;
}) {
  const { t } = useI18n();
  const { mapId } = match,
    [ready, setReady] = useState<Ready | null>(null),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0),
    asked = useLoadAttempt(),
    latest = useRef({ match, onAdvance, onPovChange }),
    blips = useRef<RadarBlip[]>([]),
    drawn = useRef({ at: 0, round: 0 }),
    tape = useRef<EnginePlayback | null>(null),
    world = ready?.mapId === mapId ? ready : null,
    running = !!world && !match.paused && !match.finished;
  useEffect(() => {
    latest.current = { match, onAdvance, onPovChange };
  });
  useEffect(() => {
    let gone = false;
    loadNav(mapId).then(
      (r) => !gone && setReady(r),
      () => {
        if (gone) return;
        fail(true);
        loadFailed();
      },
    );
    return () => {
      gone = true;
    };
  }, [mapId, attempt, asked]);
  useStaged(!!world, match);
  useEffect(() => {
    if (!running || !world) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      latest.current.onAdvance?.(Math.min(0.25, (now - last) / 1000), world.meta);
      last = now;
    }, STEP_MS);
    return () => clearInterval(id);
  }, [running, world]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.target instanceof HTMLElement && e.target.closest("input,select,textarea,dialog,[contenteditable]")) return;
      const index = povIndexFromKey(e.key),
        m = latest.current.match;
      if (index !== null && canWatch(m, index)) latest.current.onPovChange(m.units[index].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useImperativeHandle(
    ref,
    () => ({
      radar() {
        if (!world) return null;
        const m = latest.current.match,
          now = performance.now(),
          since = now - drawn.current.at,
          fresh = drawn.current.round !== m.round,
          k = 1 - Math.exp(-since / (SMOOTH_MS / m.speed));
        drawn.current = { at: now, round: m.round };
        if (m.tape) {
          // Contra gente o round vem gravado da rede: o ponto anda no mesmo registro e no mesmo relógio da cena 3D.
          const play = (tape.current ??= new EnginePlayback(m.units.length, m.tape.metre));
          play.follow({ t: m.tape.at(now), log: m.tape.log }, 0, (Math.min(since, 250) / 1000) * m.speed);
          return play.actors.map((a, i) => ({ x: 0.5 + a.x / 100, y: 0.5 + a.z / 100, dx: Math.sin(a.yaw), dy: Math.cos(a.yaw), alive: a.hidden || a.hp > 0, seen: play.seen(i) }));
        }
        const spots = m.units.map((u, i) => {
          if (u.pos) return { x: 0.5 + u.pos.x / 100, y: 0.5 + u.pos.z / 100 };
          const p = world.nav.at(u.originLandmark, u.targetLandmark, u.progress),
            turn = (i % 5) * ((Math.PI * 2) / 5) + (i > 4 ? 0.6 : 0);
          return { x: 0.5 + p.x / 100 + Math.cos(turn) * SPREAD, y: 0.5 + p.z / 100 + Math.sin(turn) * SPREAD };
        });
        m.units.forEach((u, i) => {
          const to = spots[i],
            b = (blips.current[i] ??= { ...to, dx: 0, dy: u.side === "TR" ? -1 : 1, alive: true, seen: 1 });
          b.alive = u.alive;
          // Quem caiu fica marcado onde caiu.
          if (!u.alive && !fresh) return;
          const [vx, vy] = [to.x - b.x, to.y - b.y],
            far = Math.hypot(vx, vy);
          if (fresh || far > CUT) Object.assign(b, to);
          else {
            b.x += vx * k;
            b.y += vy * k;
          }
          // Na troca de tiro olha para o alvo; andando, para onde vai.
          const contact = m.contacts?.find((c) => c.tr === i || c.ct === i),
            foe = contact && spots[contact.tr === i ? contact.ct : contact.tr],
            [ax, ay] = foe ? [foe.x - b.x, foe.y - b.y] : far > 0.0015 && far <= CUT ? [vx, vy] : [b.dx, b.dy],
            size = Math.hypot(ax, ay) || 1,
            turn = Math.min(1, k * 1.4);
          b.dx += (ax / size - b.dx) * turn;
          b.dy += (ay / size - b.dy) * turn;
        });
        return blips.current;
      },
      clouds() {
        const { tape: played, sim } = latest.current.match;
        if (!world) return null;
        if (played && tape.current) return [...tape.current.clouds.values()].map((c) => radarCloud(c, played.metre, c.kind !== "smoke"));
        return sim ? [...sim.smokes.map((c) => radarCloud(c, world.metre, false)), ...sim.fires.map((c) => radarCloud(c, world.metre, true))] : null;
      },
      way: (from, to) => world?.nav.line(from, to) ?? [],
      clipSupport: () => "photo",
      startClip: async () => null,
      stopClip: async () => undefined,
    }),
    [world],
  );
  if (world) return null;
  return (
    <p className="gotv-radar-wait" role="status">
      {failed ? t("live.radarFalhou") : t("app.carregandoArena")}
      {failed && (
        <button
          onClick={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        >
          {t("live.tentarDeNovo")}
        </button>
      )}
    </p>
  );
}
