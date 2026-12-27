import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, RefObject } from "react";
import { assetUrl } from "../../../assets";
import { MAP_UNIT_POSITIONS } from "../../../data/maps";
import { PLAY_ROLES } from "../../../data/plays";
import type { Play } from "../../../data/plays";
import type { RealClub } from "../../../data/realTeams";
import { td, tk, useI18n } from "../../../i18n";
import type { PlayerRole, PlayMastery } from "../../../types";
import { C4Icon, UtilityIcon } from "../../GearIcons";
import { calm } from "../../motion/tokens";
import Portrait from "../../PlayerJerseyPortrait";
import { mapName } from "../fmWeek";
import { ROLE } from "../roles";
import { placesOn, placeText } from "./places";
import { apart, boardOf, CLOCK, filmOf, fit, FLIGHT, forksOf, pointOf, shiftOf, STEPS, stopsOf, throwsOf, wayOf } from "./ways";
import type { Bomb, Box, Frame, Point, Spots } from "./ways";

/** Um dos cinco: em que posição da jogada ele está. */
export interface Man { id: string; nick: string; slot: PlayerRole; n: number }
/** O terceiro passo muda com o que o time faz nele. */
const LAST = { TR: tk("plays.step.enter"), PUSH: tk("plays.step.push"), RETAKE: tk("plays.step.retake"), CT: tk("plays.step.rotate") } as const;
const lastStep = ({ side, kind }: Play) => (side === "TR" ? LAST.TR : kind === "PUSH" || kind === "RETAKE" ? LAST[kind] : LAST.CT);
/** Lado do disco, em px, no quadro largo e no estreito, e a distância em que soltar um homem escolhe outro homem ou um lugar. */
const DISC = { wide: 42, tight: 32, from: 460 };
const GRAB = { man: 30, spot: 64 };
/** Quanto o dedo anda antes de um toque virar arrasto. */
const SLACK = 8;
/** Meia largura de um nome escrito no mapa, em px. Letra oriental ocupa o quadrado inteiro. */
const halfOf = (text: string) => [...text].reduce((sum, c) => sum + (c > "\u2e80" ? 6.2 : 3.5), 4);
const line = (part: Point[]) => part.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
const at = (ms: number) => Math.min(1, Math.max(0, ms / CLOCK.TOTAL));
/** Larga o filme que estiver montado: os homens voltam ao lugar deles. */
function drop(timers: RefObject<number[]>, film: RefObject<Animation[]>) {
  timers.current.forEach(clearTimeout);
  timers.current = [];
  film.current.forEach((a) => a.cancel());
  film.current = [];
}

interface Drag { slot: PlayerRole; from: Point; x: number; y: number; moved: boolean; over: { spot: string } | { slot: PlayerRole } | null }

/** O mapa grande com a jogada desenhada: arrastar muda o lugar de um homem, e o botão toca a jogada aqui mesmo. */
export default function PlayRadar({ play, mastery, men, spots, allowed, theirs, clubId, clubs, cue, lit, onMove }: {
  play: Play;
  mastery: PlayMastery;
  men: Man[];
  /** Onde cada posição espera hoje. */
  spots: Spots;
  /** Lugares em que dá para pôr alguém deste lado. */
  allowed: string[];
  /** O bomb que eles mais atacam: é para lá que a defesa roda no desenho. */
  theirs: Bomb;
  clubId: string;
  clubs: RealClub[];
  /** Mudou, a jogada toca: a pessoa acabou de escolher esta. */
  cue: number;
  /** Quem está sob o ponteiro na lista ao lado: o caminho dele acende. */
  lit?: PlayerRole | null;
  onMove: (slot: PlayerRole, to: { who?: string; spot?: string }) => void;
}) {
  const { t } = useI18n();
  const map = play.mapId,
    box = useRef<HTMLDivElement>(null),
    crew = useRef<HTMLDivElement>(null),
    film = useRef<Animation[]>([]),
    timers = useRef<number[]>([]),
    dragged = useRef(false),
    [width, measure] = useState(560),
    [step, show] = useState<number | null>(null),
    [rolling, roll] = useState(false),
    [drag, hold] = useState<Drag | null>(null),
    [picked, pick] = useState<PlayerRole | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const on = () => measure(Math.max(220, el.clientWidth));
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const board = boardOf(map),
    k = width / board.w,
    unit = 1 / k,
    disc = width < DISC.from ? DISC.tight : DISC.wide,
    px = (p: Point): Point => ({ x: (p.x - board.x) * k, y: (p.y - board.y) * k });
  const script = useMemo(() => {
    const stops = stopsOf(play, spots, theirs),
      throws = throwsOf(play, spots, mastery),
      quiet = play.side === "TR",
      films = Object.fromEntries(PLAY_ROLES.map((slot) => [slot, filmOf(map, stops[slot], slot, mastery, throws, quiet)])) as Record<PlayerRole, Frame[]>;
    return {
      films, throws, ways: PLAY_ROLES.map((slot) => ({ slot, way: wayOf(map, stops[slot], quiet) })), forks: forksOf(play, spots),
      // De onde sai e onde chega cada um: são os lugares que a lista dos cinco cita.
      said: PLAY_ROLES.flatMap((slot) => [stops[slot][0], stops[slot].at(-1)!]),
    };
  }, [play, spots, theirs, map, mastery]);
  // Quem divide o lugar abre espaço, na largada e na chegada.
  const starts = men.map((m) => script.films[m.slot][0]),
    ends = men.map((m) => script.films[m.slot].at(-1)!),
    [open, close] = [apart(starts, disc * unit, board), apart(ends, disc * unit, board)],
    home = men.map((_, i) => px({ x: starts[i].x + open[i].x, y: starts[i].y + open[i].y }));
  // Com um homem em cima da letra do bomb, ela vai para o lado dele. E a granada que cai nela, ou em cima de outra, também.
  const info = MAP_UNIT_POSITIONS[map],
    tall = board.h * k,
    sites = [{ letter: "A", id: info.siteA }, { letter: "B", id: info.siteB }].map(({ letter, id }) => {
      const site = { letter, ...px(pointOf(map, id)), half: 13, tall: 13, said: true };
      return fit([site], home.map((p) => ({ ...p, half: disc / 2, tall: disc / 2 })), width, tall)[0] ?? site;
    }),
    drops = script.throws.reduce<Box[]>((done, { to }) => {
      const land = { ...px(to), half: 14, tall: 14, said: true };
      return [...done, fit([land], [...sites, ...done], width, tall)[0] ?? land];
    }, []);

  // ─── Tocar ─────────────────────────────────────────────────────────────────
  const stop = useCallback(() => {
    drop(timers, film);
    show(null);
    roll(false);
  }, []);
  /** Monta o filme parado no começo. */
  function load() {
    drop(timers, film);
    const root = box.current;
    if (!root) return;
    const opts = { duration: CLOCK.TOTAL, fill: "both" as const },
      add = (el: Element | null, frames: Keyframe[]) => {
        if (!el) return;
        const a = el.animate(frames, opts);
        a.pause();
        film.current.push(a);
      };
    men.forEach((m, i) => {
      const frames = script.films[m.slot],
        total = frames.at(-1)!.at,
        spot = (f: Frame, ms: number) => {
          const g = ms / total,
            p = px({ x: f.x + open[i].x + (close[i].x - open[i].x) * g, y: f.y + open[i].y + (close[i].y - open[i].y) * g });
          return `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        };
      add(root.querySelector(`[data-man="${m.slot}"]`), frames.flatMap((f, n): Keyframe[] => [
        // Trocou de andar: some de um lado e aparece do outro no mesmo instante.
        ...(f.cut ? [{ offset: at(f.at), transform: spot(frames[n - 1], f.at) }] : []),
        { offset: at(f.at), transform: spot(f, f.at) },
      ]));
    });
    script.throws.forEach((shot, i) => {
      const [from, to] = [px(shot.from), drops[i]],
        land = shot.at + FLIGHT,
        go = (p: Point) => `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      add(root.querySelector(`[data-fly="${i}"]`), [
        { offset: 0, opacity: 0, transform: go(from) }, { offset: at(shot.at), opacity: 0, transform: go(from) }, { offset: at(shot.at) + 0.001, opacity: 1, transform: go(from) },
        { offset: at(land), opacity: 1, transform: go(to) }, { offset: at(land) + 0.001, opacity: 0, transform: go(to) }, { offset: 1, opacity: 0, transform: go(to) },
      ]);
      add(root.querySelector(`[data-nade="${i}"]`), [
        { offset: 0, opacity: 0, scale: "0.4" }, { offset: at(land), opacity: 0, scale: "0.4" }, { offset: at(land + 220), opacity: 1, scale: "1" },
        // A flash estoura e acaba. A fumaça e o fogo ficam.
        ...(shot.nade.kind === "flash" ? [{ offset: at(land + 700), opacity: 1, scale: "1" }, { offset: at(land + 1000), opacity: 0.25, scale: "1" }, { offset: 1, opacity: 0.25, scale: "1" }] : [{ offset: 1, opacity: 1, scale: "1" }]),
      ]);
    });
    add(root.querySelector("[data-bar]"), [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }]);
  }
  const seek = (ms: number) => film.current.forEach((a) => { a.currentTime = ms; });
  function run() {
    pick(null);
    load();
    roll(true);
    show(0);
    const after = (ms: number, act: () => void) => timers.current.push(window.setTimeout(act, ms));
    if (calm()) {
      // Com menos movimento, a mesma história em três quadros parados.
      STEPS.forEach((s, i) => after(i * 1600, () => (seek(s.still), show(i))));
      after(STEPS.length * 1600, stop);
      return;
    }
    film.current.forEach((a) => a.play());
    STEPS.forEach((s, i) => i && after(s.from, () => show(i)));
    after(CLOCK.TOTAL, () => {
      const root = crew.current;
      root?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140 });
      after(140, () => (stop(), root?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 })));
    });
  }
  function freeze(i: number) {
    pick(null);
    load();
    seek(STEPS[i].still);
    show(i);
    roll(false);
  }
  const runNow = useRef(run);
  useEffect(() => {
    runNow.current = run;
  });
  useEffect(() => {
    if (cue) runNow.current();
  }, [cue]);
  // Outra jogada, outro tamanho, outra posição: o filme velho não serve mais.
  const drawn = [play.id, mastery, width, ...PLAY_ROLES.map((slot) => spots[slot])].join();
  useEffect(() => stop, [stop, drawn]);

  // ─── Arrastar ──────────────────────────────────────────────────────────────
  const hand = drag?.moved ? drag.slot : picked,
    targets = hand ? allowed : [],
    near = (slot: PlayerRole, x: number, y: number): Drag["over"] => {
      const gap = (p: Point) => Math.hypot(p.x - x, p.y - y),
        mate = men.map((m, i) => ({ slot: m.slot, d: gap(home[i]) })).filter((m) => m.slot !== slot).sort((a, b) => a.d - b.d)[0];
      if (mate && mate.d < GRAB.man) return { slot: mate.slot };
      const spot = allowed.map((id) => ({ id, d: gap(px(pointOf(map, id))) })).sort((a, b) => a.d - b.d)[0];
      return spot && spot.d < GRAB.spot ? { spot: spot.id } : null;
    },
    give = (slot: PlayerRole, over: Drag["over"]) => {
      if (!over) return;
      if ("slot" in over) onMove(slot, { who: men.find((m) => m.slot === over.slot)!.id });
      else if (over.spot !== spots[slot]) onMove(slot, { spot: over.spot });
    };
  function down(e: PointerEvent<HTMLButtonElement>, slot: PlayerRole, i: number) {
    if (e.button) return;
    stop();
    dragged.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    hold({ slot, from: { x: e.clientX, y: e.clientY }, x: home[i].x, y: home[i].y, moved: false, over: null });
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    if (!drag) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.from.x, e.clientY - drag.from.y) > SLACK;
    if (!moved) return;
    const r = box.current!.getBoundingClientRect(),
      [x, y] = [Math.min(r.width, Math.max(0, e.clientX - r.x)), Math.min(r.height, Math.max(0, e.clientY - r.y))];
    dragged.current = true;
    hold({ ...drag, x, y, moved, over: near(drag.slot, x, y) });
  }
  function up() {
    if (!drag) return;
    hold(null);
    if (drag.moved) give(drag.slot, drag.over);
  }
  const press = (slot: PlayerRole) => {
    // Soltar depois de arrastar também conta como clique no navegador: não é.
    if (dragged.current) return void (dragged.current = false);
    if (picked && picked !== slot) give(picked, { slot });
    pick(picked ? null : slot);
  };
  const quit = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !picked) return;
    e.stopPropagation();
    pick(null);
  };

  const shift = shiftOf(map),
    names = fit(placesOn(map, script.said).map((p) => ({ ...p, ...px(pointOf(map, p.id)), half: halfOf(p.text), tall: 8 })), [
      ...home.map((p) => ({ ...p, half: disc / 2 + 2, tall: disc / 2 })), ...drops, ...sites,
      ...allowed.map((id) => ({ ...px(pointOf(map, id)), half: 8, tall: 8, soft: true })),
    ], width, tall),
    image = (floor: string) => assetUrl(`maps3d/${map}_radar${floor}.png`),
    shine = hand ?? lit,
    called = (id: string) => placeText(map, id),
    /** Dois pontos do mesmo lugar: quem ouve a tela distingue um do outro pelo número. */
    target = (id: string) => {
      const same = targets.filter((x) => called(x) === called(id));
      return same.length > 1 ? `${called(id)} ${same.indexOf(id) + 1}` : called(id);
    };
  return (
    <div className="pl-map" data-side={play.side} data-busy={step !== null || undefined}>
      <div ref={box} className="pl-board" style={{ "--ratio": board.w / board.h, "--disc": `${disc}px`, height: board.h * k } as CSSProperties} onKeyDown={quit}>
        <svg viewBox={`${board.x} ${board.y} ${board.w} ${board.h}`} role="img" aria-label={t("common.radarDaLado", { name: mapName(map), side: play.side })}>
          <defs>
            <marker id="pl-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="context-stroke" /></marker>
            {/* corta o fio de borda que vem no próprio arquivo de alguns radares */}
            <clipPath id="pl-up"><rect x={4} y={4} width={992} height={992} /></clipPath>
            {board.lower && <clipPath id="pl-low"><rect x={board.lower[0] - 8} y={board.lower[1] - 8} width={board.lower[2] - board.lower[0] + 16} height={board.lower[3] - board.lower[1] + 16} /></clipPath>}
          </defs>
          <image className="fm-radar-image" clipPath="url(#pl-up)" href={image("")} width={1000} height={1000} />
          {board.lower && <g transform={`translate(${shift} 0)`}><image className="fm-radar-image" clipPath="url(#pl-low)" href={image("_lower")} width={1000} height={1000} /></g>}
          {[...script.ways.map(({ slot, way }) => ({ key: slot as string, way, fork: false })), ...script.forks.map((way, i) => ({ key: `fork-${i}`, way, fork: true }))].map(({ key, way, fork }) => way.map((part, i) => part.length > 1 && (
            <polyline key={`${key}-${i}`} className="pl-way" data-fork={fork || undefined} data-lit={shine === key || undefined} data-dim={(!!shine && shine !== key) || undefined} points={line(part)} strokeWidth={2.5 * unit}
              strokeDasharray={fork ? `${3 * unit} ${7 * unit}` : `${9 * unit} ${5 * unit}`} markerEnd={i === way.length - 1 ? "url(#pl-arrow)" : undefined} />
          )))}
          {/* De onde sai e onde cai: no passo das granadas, ou com o dono dela em destaque. */}
          {script.throws.map(({ nade, from }, i) => (
            <line key={i} className="pl-arc" data-kind={nade.kind} data-on={step === 1 || shine === nade.by || undefined} x1={from.x} y1={from.y} x2={drops[i].x * unit + board.x} y2={drops[i].y * unit + board.y} strokeWidth={1.5 * unit} />
          ))}
          {names.map((c) => (
            <text key={c.id} className="fm-callout" x={c.x * unit + board.x} y={(c.y + 4) * unit + board.y} fontSize={12 * unit} strokeWidth={3 * unit} textAnchor="middle">{c.text}</text>
          ))}
          {sites.map(({ letter, x, y }) => (
            <g key={letter} className="fm-site">
              <rect x={(x - 11) * unit + board.x} y={(y - 11) * unit + board.y} width={22 * unit} height={22 * unit} rx={4 * unit} strokeWidth={1.5 * unit} />
              <text x={x * unit + board.x} y={(y + 6) * unit + board.y} fontSize={17 * unit} textAnchor="middle">{letter}</text>
            </g>
          ))}
        </svg>
        <div ref={crew} className="pl-crew">
          {script.throws.map(({ nade }, i) => (
            <span key={i} className="pl-nade" data-kind={nade.kind} style={{ left: drops[i].x, top: drops[i].y }} title={`${t(`plays.nade.${nade.kind}`)} · ${called(nade.at)}`}>
              <span data-nade={i}><UtilityIcon type={nade.kind} size={15} /></span>
            </span>
          ))}
          {script.throws.map(({ nade }, i) => <span key={i} className="pl-fly" data-kind={nade.kind} data-fly={i} />)}
          {targets.map((id) => {
            const p = px(pointOf(map, id)),
              on = drag?.over && "spot" in drag.over && drag.over.spot === id;
            return (
              <button key={id} type="button" className="pl-spot" data-on={on || undefined} tabIndex={picked ? 0 : -1} style={{ left: p.x, top: p.y }} aria-label={t("common.moverPara", { labelOf: target(id) })}
                onClick={() => picked && (give(picked, { spot: id }), pick(null))}>
                {on && <span>{called(id)}</span>}
              </button>
            );
          })}
          {men.map((m, i) => {
            const held = drag?.moved && drag.slot === m.slot,
              p = held ? drag : home[i];
            return (
              <button
                key={m.slot}
                type="button"
                className="pl-man"
                data-man={m.slot}
                data-held={held || undefined}
                data-lit={shine === m.slot || undefined}
                data-swap={(drag?.over && "slot" in drag.over && drag.over.slot === m.slot) || undefined}
                aria-pressed={picked === m.slot}
                aria-label={picked && picked !== m.slot ? t("plays.swapWith", { nick: m.nick }) : t("common.emSelecionarParaMover", { value: m.n, nick: m.nick, role: td(ROLE[m.slot]), labelOf: called(spots[m.slot]) })}
                style={{ transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)` }}
                onPointerDown={(e) => down(e, m.slot, i)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={() => hold(null)}
                onClick={() => press(m.slot)}
              >
                <Portrait nick={m.nick} playerId={m.id} displayClubId={clubId} clubs={clubs} size="sm" />
                <b>{m.n}</b>
                {play.side === "TR" && m.slot === "ANCHOR" && <C4Icon size={13} />}
              </button>
            );
          })}
        </div>
      </div>
      <div className="pl-ruler">
        <button type="button" className="pl-run" onClick={rolling ? stop : run} aria-label={rolling ? t("plays.stop") : t("plays.run")}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={rolling ? "M5 5H19V19H5Z" : "M6 3L21 12L6 21Z"} /></svg>
        </button>
        {[tk("plays.step.spot"), tk("plays.step.nades"), lastStep(play)].map((label, i) => (
          <button key={label} type="button" aria-pressed={step === i} onClick={() => (step === i && !rolling ? stop() : freeze(i))}>{td(label)}</button>
        ))}
        <span className="pl-bar" aria-hidden="true"><span data-bar /></span>
      </div>
      {picked && <p className="fm-sr" role="status">{t("tactics.escolhaONovoPontoDeNo", { nick: men.find((m) => m.slot === picked)?.nick ?? "" })}</p>}
    </div>
  );
}
