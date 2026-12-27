import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as B from "../../../../engine/career/offgame/games/boliche";
import type { GameProps } from "../../../../engine/career/offgame/games/types";
import { useI18n } from "../../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../../i18n";
import { calm } from "../../../motion/tokens";
import { PlayerJerseyPortrait } from "../../../PlayerJerseyPortrait";
import { isHeld, useEnded } from "../kitText";
import "./boliche.css";

const { LANE, SWEET } = B;
/** Na tela a pista é mais curta que na conta: os pinos ficam perto o bastante para se ver. */
const SHORT = 0.42;
/** No fundo a medida é a de verdade, para o triângulo dos pinos se ler. */
const DECK = 17.6;
const deep = (z: number) => (z < DECK ? z * SHORT : DECK * SHORT + z - DECK);
const COLORS = [["#f4be50", "#8a5a0c"], ["#76b4ff", "#1f4f8f"]] as const;
/** Quanto a cena espera depois que os pinos param. */
const REST = 1.25;

type Turn = "aim" | "roll" | "rest" | "dare" | "end";
interface Play {
  turn: Turn;
  frames: B.Frame[];
  pins: B.Pin[];
  roll: B.Roll | null;
  x: number;
  /** Segundos desde que a vez começou, e desde que a pessoa segurou. */
  t: number;
  held: number | null;
  move: number;
  rest: number;
  cam: number;
  shake: number;
  slow: number;
  hits: number;
  paper: { x: number; y: number; vx: number; vy: number; turn: number; age: number; color: string }[];
  call: { key: string; params?: TranslationParams } | null;
}
const fresh = (): Play => ({ turn: "aim", frames: [{ balls: [], dare: false }], pins: B.rack(), roll: null, x: 0, t: 0, held: null, move: 0, rest: 0, cam: 0, shake: 0, slow: 0, hits: 0, paper: [], call: null });
const maxX = LANE.half - LANE.ball * 0.6;

export default function Boliche({ setup, ended: settle, done }: GameProps) {
  const { t, locale } = useI18n(),
    say = (key: string, params?: TranslationParams) => t(`offgame.boliche.${key}` as TranslationKey, params);
  const game = useMemo(() => B.create(setup), [setup]), alone = game.guests.length < 2;
  const [pair, choose] = useState<string[]>(() => (alone ? game.guests.map((g) => g.id) : (setup.pair ?? []).filter((id) => game.guests.some((g) => g.id === id))));
  const [on, start] = useState(false), [p, show] = useState<Play>(fresh);
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), next = useRef<HTMLButtonElement>(null);
  const play = useRef<Play>(fresh()), view = useRef({ w: 0, h: 0, f: 1 });
  /** A tela lê esta cópia; a conta de cada quadro mexe só no ref. */
  const redraw = () => show({ ...play.current, frames: play.current.frames.map((r) => ({ ...r, balls: [...r.balls] })) });
  const nick = (id: string | null | undefined) => game.guests.find((g) => g.id === id)?.nick ?? say("you");

  useEffect(() => {
    const el = canvas.current!, g = el.getContext("2d")!, still = calm();
    let raf = 0, last = performance.now(), clock = 0, dpr = 1;
    const size = () => {
      const r = stage.current!.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = r.width * dpr;
      el.height = r.height * dpr;
      view.current = { w: r.width, h: r.height, f: Math.min((r.width * 0.86) / (LANE.half * 2), r.height * 0.62) * 2.35 };
    };
    const watch = new ResizeObserver(size);
    watch.observe(stage.current!);

    const at = (x: number, y: number, z: number) => {
      const { w, h, f } = view.current, s = f / Math.max(0.35, deep(z) + 2.35 - play.current.cam);
      return { x: w / 2 + x * s, y: h * 0.16 + (1.6 - y) * s * 0.74, s };
    };
    const quad = (x0: number, x1: number, z0: number, z1: number, fill: string | CanvasGradient, y = 0) => {
      const a = at(x0, y, z0), b = at(x1, y, z0), c = at(x1, y, z1), d = at(x0, y, z1);
      g.fillStyle = fill;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.lineTo(c.x, c.y);
      g.lineTo(d.x, d.y);
      g.fill();
    };
    const hall = () => {
      const { w, h } = view.current, near = play.current.cam / SHORT - 4.6, far = LANE.end;
      const wall = g.createLinearGradient(0, 0, 0, h * 0.5);
      wall.addColorStop(0, "#131b26");
      wall.addColorStop(1, "#1f2b3a");
      g.fillStyle = wall;
      g.fillRect(0, 0, w, h);
      quad(-9, 9, near, far, "#18202b");
      // Pistas vizinhas, apagadas.
      for (const side of [-1, 1]) for (let k = 1; k < 4; k++) quad(side * (k * 1.75) - 0.52, side * (k * 1.75) + 0.52, near, far, "#4a3b2c");
      quad(-LANE.half - 0.24, LANE.half + 0.24, near, far, "#0a0e14");
      const front = at(0, 0, near).y, back = at(0, 0, far).y, wood = g.createLinearGradient(0, back, 0, Math.min(h, front));
      wood.addColorStop(0, "#f0cf9b");
      wood.addColorStop(0.35, "#cf9d62");
      wood.addColorStop(1, "#a87442");
      quad(-LANE.half, LANE.half, near, far, wood);
      g.strokeStyle = "#5a381c55";
      g.lineWidth = 1;
      for (let i = 1; i < 13; i++) {
        const x = -LANE.half + (i / 13) * LANE.half * 2, a = at(x, 0, near), b = at(x, 0, far);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
      quad(-LANE.half, LANE.half, -0.1, 0.02, "#2b1c10");
      for (let i = -3; i <= 3; i++) {
        const z = 6.6 - Math.abs(i) * 0.5, a = at(i * 0.14 - 0.022, 0, z), b = at(i * 0.14 + 0.022, 0, z), c = at(i * 0.14, 0, z + 0.7);
        g.fillStyle = "#6b2f1c";
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.lineTo(c.x, c.y);
        g.fill();
      }
      // Fundo escuro e o painel que cobre a máquina.
      const l = at(-0.83, 0, far), r = at(0.83, 0, far), top = at(0, 0.62, far).y, head = at(0, 1.25, far).y;
      g.fillStyle = "#07090d";
      g.fillRect(l.x, top, r.x - l.x, l.y - top);
      g.fillStyle = "#24364d";
      g.fillRect(0, head, w, top - head);
      g.fillStyle = "#f4be50";
      g.fillRect(0, top - Math.max(2, l.s * 0.02), w, Math.max(2, l.s * 0.02));
      g.fillStyle = "#30465f";
      for (let i = -14; i < 15; i++) {
        const u = l.s * 0.3, x = w / 2 + i * u * 1.4, y = (head + top) / 2;
        g.beginPath();
        g.moveTo(x - u * 0.3, y + u * 0.42);
        g.lineTo(x + u * 0.18, y - u * 0.42);
        g.lineTo(x + u * 0.42, y - u * 0.42);
        g.lineTo(x - u * 0.06, y + u * 0.42);
        g.fill();
      }
    };
    const pinAt = (p: B.Pin, now: number, mirror: boolean) => {
      const foot = at(p.x, 0, p.z), fall = p.down === null ? 0 : Math.min(1, (now - p.down) / 0.3), wob = p.wobble === null || fall ? 0 : Math.sin((now - p.wobble) * 26) * 0.2 * Math.exp(-(now - p.wobble) * 2.4);
      const v = Math.hypot(p.vx, p.vz) || 1, dir = p.down === null ? 1 : Math.sign(p.vx || p.x || 1) * Math.max(0.35, Math.abs(p.vx / v)), lean = p.down === null ? wob : (1 - (1 - fall) ** 2) * (Math.PI / 2) * dir;
      const L = foot.s * 0.4 * (1 - (p.down === null ? 0 : fall * 0.22)), W = foot.s * 0.075;
      g.save();
      g.translate(foot.x, foot.y);
      if (mirror) {
        g.scale(1, -1);
        g.globalAlpha = 0.16;
      }
      g.rotate(lean);
      const body = g.createLinearGradient(-W, 0, W, 0);
      body.addColorStop(0, "#fff");
      body.addColorStop(0.55, "#f1eee9");
      body.addColorStop(1, "#a7a5a8");
      g.fillStyle = body;
      g.beginPath();
      g.moveTo(-W * 0.45, 0);
      g.bezierCurveTo(-W * 1.15, -L * 0.22, -W * 0.95, -L * 0.42, -W * 0.42, -L * 0.62);
      g.bezierCurveTo(-W * 0.32, -L * 0.72, -W * 0.62, -L * 0.8, -W * 0.52, -L * 0.9);
      g.bezierCurveTo(-W * 0.4, -L * 1.02, W * 0.4, -L * 1.02, W * 0.52, -L * 0.9);
      g.bezierCurveTo(W * 0.62, -L * 0.8, W * 0.32, -L * 0.72, W * 0.42, -L * 0.62);
      g.bezierCurveTo(W * 0.95, -L * 0.42, W * 1.15, -L * 0.22, W * 0.45, 0);
      g.closePath();
      g.fill();
      g.fillStyle = "#c93545";
      g.fillRect(-W * 0.44, -L * 0.7, W * 0.88, L * 0.028);
      g.fillRect(-W * 0.42, -L * 0.645, W * 0.84, L * 0.028);
      g.restore();
    };
    const ball = (x: number, z: number, turned: number, color: readonly [string, string], drop = 0) => {
      const c = at(x, LANE.ball - drop, z), r = c.s * LANE.ball, floor = at(x, 0, z);
      if (!drop) {
        g.fillStyle = "#1a0f0759";
        g.beginPath();
        g.ellipse(floor.x + r * 0.15, floor.y, r * 1.1, r * 0.3, 0, 0, 7);
        g.fill();
      }
      const skin = g.createRadialGradient(c.x - r * 0.35, c.y - r * 0.45, r * 0.05, c.x, c.y, r * 1.05);
      skin.addColorStop(0, "#fff");
      skin.addColorStop(0.16, color[0]);
      skin.addColorStop(1, color[1]);
      g.fillStyle = skin;
      g.beginPath();
      g.arc(c.x, c.y, r, 0, 7);
      g.fill();
      // Os furos dão a volta: é o que mostra o peso rolando.
      for (const [hx, ha] of [[-0.18, 0], [0.18, 0], [0, 0.42]] as const) {
        const a = turned + ha + 0.6, y = Math.cos(a), front = Math.sin(a);
        if (front < 0.1) continue;
        g.fillStyle = "#1b120a";
        g.beginPath();
        g.ellipse(c.x + hx * r, c.y - y * r * 0.86, r * 0.1, r * 0.1 * front, 0, 0, 7);
        g.fill();
      }
    };
    const guide = (p: Play, id: string, dare: boolean, color: readonly [string, string]) => {
      const angle = B.aimAt(game, id, dare, p.t), power = p.held === null ? null : B.powerAt(p.held);
      for (let i = 1; i <= 9; i++) {
        const z = i * 1.45, d = at(p.x + Math.tan(angle) * z, 0.01, z);
        g.fillStyle = i === 9 ? "#fff" : "#ffffffcc";
        g.beginPath();
        if (i < 9) g.ellipse(d.x, d.y, 2 + d.s * 0.014, 1.4 + d.s * 0.008, 0, 0, 7);
        else {
          g.moveTo(d.x - 11, d.y + 7);
          g.lineTo(d.x, d.y - 9);
          g.lineTo(d.x + 11, d.y + 7);
        }
        g.fill();
      }
      ball(p.x, 0, 0, color);
      // A força dá a volta na bola; o verde é onde soltar.
      const c = at(p.x, LANE.ball, 0), r = c.s * LANE.ball * 1.42, from = Math.PI * 0.9, span = Math.PI * 1.2;
      g.lineCap = "butt";
      const arc = (a: number, b: number, style: string, width: number) => {
        g.strokeStyle = style;
        g.lineWidth = width;
        g.beginPath();
        g.arc(c.x, c.y, r, from + span * a, from + span * b);
        g.stroke();
      };
      arc(0, 1, "#0b1017d9", 15);
      arc(SWEET[0], SWEET[1], "#69dda9", 9);
      arc(SWEET[1], 1, "#ec5148", 9);
      if (power !== null) {
        arc(0, power, "#ffffffb0", 9);
        arc(Math.max(0, power - 0.012), power + 0.012, "#fff", 21);
      }
    };
    const land = (p: Play) => {
      const f = p.frames[p.frames.length - 1], hits = p.roll?.hits ?? 0, mark = B.markOf(f);
      p.call = mark ? { key: mark } : p.roll?.ball.gutter && !hits ? { key: "gutter" } : { key: "pins", params: { n: hits } };
      if (mark) {
        audio.playCrowdRoar(mark === "strike" ? 0.7 : 0.45);
        audio.playCallTurn("good");
        navigator.vibrate?.([30, 40, 60]);
        party(p);
      } else if (!hits) audio.playCallTurn("bad");
      if (f.dare && B.closed(f)) p.call = { key: B.pinsOf(f) >= B.DARE_PINS ? "dareWon" : "dareLost" };
    };
    const party = (p: Play) => {
      const { w, h } = view.current;
      if (!still) for (let i = 0; i < 70; i++) p.paper.push({ x: w / 2 + (Math.random() - 0.5) * w * 0.3, y: h * 0.4, vx: (Math.random() - 0.5) * w * 0.9, vy: -120 - Math.random() * 330, turn: Math.random() * 7, age: 0, color: [COLORS[0][0], COLORS[1][0], "#fff", "#69dda9"][i % 4] });
    };
    const after = (p: Play) => {
      const f = p.frames[p.frames.length - 1];
      p.pins = p.roll ? B.standing(p.roll.pins) : p.pins;
      p.roll = null;
      p.call = null;
      p.t = 0;
      p.held = null;
      p.turn = "aim";
      if (!B.closed(f)) return;
      if (p.frames.length === B.FRAMES) {
        p.turn = "end";
        return;
      }
      p.frames.push({ balls: [], dare: false });
      p.pins = B.rack();
      p.x = 0;
      // A última rodada abre com um desafio.
      if (p.frames.length === B.FRAMES) p.turn = "dare";
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = isHeld() ? 0 : Math.min(0.05, (now - last) / 1000), p = play.current, { w, h } = view.current;
      last = now;
      if (!w || !h) return;
      clock += dt;
      const f = p.frames[p.frames.length - 1], id = pair.length ? B.thrower(pair, p.frames.length - 1, f.balls.length - (p.turn === "rest" || p.turn === "end" ? 1 : 0)) : "", color = COLORS[Math.max(0, pair.indexOf(id)) % 2];
      if (on && p.turn === "aim") {
        p.t += dt;
        p.x = Math.min(maxX, Math.max(-maxX, p.x + p.move * dt * 0.55));
        if (p.held !== null) p.held += dt;
        else if (p.t > B.TURN_SECS) {
          f.balls.push(0);
          p.call = { key: "passed" };
          p.turn = "rest";
          p.rest = REST;
          redraw();
        }
      } else if (p.turn === "roll" && p.roll) {
        p.slow = Math.max(0, p.slow - dt);
        B.advance(p.roll, dt * (p.slow > 0 ? 0.35 : 1));
        if (p.roll.hits > p.hits) {
          audio.playImpact(0.1);
          audio.playWhiteboardClick();
          if (!p.hits) {
            audio.playKillDink(false);
            navigator.vibrate?.(40);
            if (!still) {
              p.shake = 1;
              p.slow = 0.4;
            }
          }
          p.hits = p.roll.hits;
        }
        if (p.roll.over) {
          f.balls.push(p.roll.hits);
          p.turn = "rest";
          p.rest = REST;
          land(p);
          redraw();
        }
      } else if (p.turn === "rest" && (p.rest -= dt) <= 0) {
        after(p);
        redraw();
      }
      // A câmera acompanha a bola e para antes dos pinos.
      const goal = p.roll ? Math.min(deep(LANE.pinsAt) - 1.75, deep(p.roll.ball.z) * 0.92) : 0;
      p.cam += (goal - p.cam) * (still ? 1 : Math.min(1, dt * (p.roll ? 7 : 5)));
      p.shake = Math.max(0, p.shake - dt * 3.2);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (p.shake) g.translate(Math.sin(clock * 90) * p.shake * 5, Math.cos(clock * 77) * p.shake * 4);
      hall();
      const pins = p.roll?.pins ?? p.pins, time = p.roll?.t ?? 0, order = [...pins].sort((a, b) => b.z - a.z);
      for (const q of order) if (q.down === null) pinAt(q, time, true);
      const bz = p.roll?.ball.z ?? 0;
      let drawn = !p.roll;
      for (const q of order) {
        if (!drawn && p.roll && q.z < bz) {
          drawn = true;
          if (bz < LANE.end) ball(p.roll.ball.x, bz, bz / LANE.ball / 3, color, p.roll.ball.gutter ? 0.09 : 0);
        }
        pinAt(q, time, false);
      }
      if (!drawn && p.roll && bz < LANE.end) ball(p.roll.ball.x, bz, bz / LANE.ball / 3, color, p.roll.ball.gutter ? 0.09 : 0);
      if (on && p.turn === "aim") guide(p, id, f.dare, color);
      p.paper = p.paper.filter((c) => (c.age += dt) < 2.2);
      for (const c of p.paper) {
        c.vy += 520 * dt;
        c.vx *= 1 - dt * 1.4;
        c.vy = Math.min(c.vy, 190);
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        g.save();
        g.globalAlpha = Math.min(1, (2.2 - c.age) * 2);
        g.translate(c.x, c.y);
        g.rotate(c.turn + c.age * 3);
        g.scale(1, Math.cos(c.age * 9 + c.turn));
        g.fillStyle = c.color;
        g.fillRect(-5, -3, 10, 6);
        g.restore();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
    };
  }, [game, on, pair]);

  const frameNo = p.frames.length, f = p.frames[frameNo - 1], thrown = p.turn === "rest" || p.turn === "end" ? 1 : 0, up = pair.length ? B.thrower(pair, frameNo - 1, Math.max(0, f.balls.length - thrown)) : "";
  const total = B.totalOf(p.frames), others = pair.length === 2 || alone ? B.otherPairs(game, setup, pair) : [], ended = on && p.turn === "end", result = ended ? B.score(game, setup, pair, p.frames) : null;
  useEnded(result, settle);

  function toggle(id: string) {
    audio.playUiTick();
    choose((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id].slice(-2)));
  }
  function begin() {
    play.current = fresh();
    redraw();
    audio.playRoundStart();
    start(true);
    stage.current?.focus({ preventScroll: true });
  }
  function hold() {
    const p = play.current;
    if (on && p.turn === "aim" && p.held === null) {
      p.held = 0;
      audio.playUiTick();
    }
  }
  function release() {
    const p = play.current;
    if (!on || p.turn !== "aim" || p.held === null) return;
    const power = B.powerAt(p.held);
    // Toque sem querer: a bola fica na mão.
    if (power < 0.12) {
      p.held = null;
      return;
    }
    p.roll = B.throwBall({ x: p.x, angle: B.aimAt(game, up, f.dare, p.t), power }, p.pins, game.drift[frameNo - 1]);
    p.turn = "roll";
    p.held = null;
    p.hits = 0;
    p.move = 0;
    audio.playFootstep(0, "concrete");
    navigator.vibrate?.(20);
    redraw();
  }
  function slide(e: PointerEvent<HTMLElement>) {
    const p = play.current;
    if (!on || p.turn !== "aim") return;
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / (view.current.f / 2.35);
    p.x = Math.min(maxX, Math.max(-maxX, x));
  }
  function key(e: KeyboardEvent, down: boolean) {
    const p = play.current;
    if (!on || p.turn !== "aim" || (e.target as HTMLElement).tagName === "BUTTON") return;
    const side = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!side && e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (side) p.move = down ? side : p.move === side ? 0 : p.move;
    else if (!down) release();
    else if (!e.repeat) hold();
  }
  function dare(yes: boolean) {
    const p = play.current;
    p.frames[p.frames.length - 1].dare = yes;
    p.turn = "aim";
    p.t = 0;
    audio.playCallTurn(yes ? "good" : "flat");
    stage.current?.focus({ preventScroll: true });
    redraw();
  }
  useEffect(() => {
    if (ended) next.current?.focus({ preventScroll: true });
  }, [ended]);

  const face = (id: string) => <PlayerJerseyPortrait nick={nick(id)} playerId={id} displayClubId="free-agent" size="sm" />;
  const list = new Intl.ListFormat(locale, { type: "conjunction" }), named = (two: readonly (string | null)[]) => list.format(two.map(nick));
  const taste = (v: number | null) => say(v === null ? "unknown" : v >= 0.62 ? "likes" : v <= 0.38 ? "dislikes" : "soso");
  const drift = on && !ended ? game.drift[frameNo - 1] : 0, extra = Math.round((B.gain(game, pair) - 1) * 100), close = Math.min(1, total / B.FULL);
  const board = [{ pair: pair as (string | null)[], points: total, ours: true }, ...others.map((o) => ({ ...o, ours: false }))].sort((a, b) => b.points - a.points);

  return (
    <div className="og-boliche" data-on={on || undefined} data-phase={on ? "play" : "ask"} onKeyDown={(e) => key(e, true)} onKeyUp={(e) => key(e, false)}>
      <div className="og-boliche-stage" ref={stage} tabIndex={on && !ended ? 0 : -1} role={on && !ended ? "application" : undefined} aria-label={on ? say("how") : undefined}
        onPointerMove={slide}
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          slide(e);
          hold();
        }}
        onPointerUp={release} onPointerCancel={() => { play.current.held = null; }} // Saiu daqui com a tecla apertada: a bola volta para a mão, senão a força ficaria subindo e descendo sozinha.
        onBlur={() => { play.current.move = 0; play.current.held = null; }}>
        <canvas ref={canvas} aria-hidden="true" />
        {on && (
          <>
            {/* A dupla chega mais perto a cada ponto. */}
            <div className="og-boliche-duo" style={{ "--far": 1 - close } as CSSProperties} data-mark={(p.turn === "rest" && B.markOf(f)) || undefined}>
              {pair.map((id, i) => <span key={id} data-up={(up === id && !ended) || undefined} style={{ "--c": COLORS[i][0], "--s": i ? 1 : -1 } as CSSProperties}>{face(id)}<b>{nick(id)}</b></span>)}
            </div>
            <ol className="og-boliche-card">
              {Array.from({ length: B.FRAMES }, (_, i) => {
                const r = p.frames[i], mark = r && B.markOf(r);
                return (
                  <li key={i} data-now={(i === frameNo - 1 && !ended) || undefined} data-dare={r?.dare || undefined}>
                    <small>{r?.balls.map((b, k) => (k === 0 && b === 10 ? "X" : k === 1 && mark === "spare" ? "/" : b || "-")).join("  ") || "\u00a0"}</small>
                    <b>{r && B.closed(r) ? B.pointsOf(r) : "\u00a0"}</b>
                  </li>
                );
              })}
              <li data-total><b>{total}</b></li>
            </ol>
            {!!drift && p.turn === "aim" && <p className="og-boliche-drift"><i aria-hidden="true" data-side={drift < 0 ? "left" : "right"} />{say(drift < 0 ? "left" : "right")}</p>}
            {p.call && <p className="og-boliche-call" role="status" key={`${frameNo}-${f.balls.length}`} data-big={p.call.key === "strike" || p.call.key === "spare" || p.call.key === "dareWon" || undefined}>{say(p.call.key, p.call.params)}</p>}
            {p.turn === "dare" && (
              <div className="og-boliche-dare" role="group" aria-label={say("dare", { nick: nick(up) })}>
                <h2>{say("dare", { nick: nick(up) })}</h2>
                <p>{say("dareNote", { n: B.DARE_PINS })}</p>
                <div><button type="button" className="og-boliche-go" onClick={() => dare(true)}>{say("dareYes")}</button><button type="button" autoFocus onClick={() => dare(false)}>{say("dareNo")}</button></div>
              </div>
            )}
          </>
        )}
        {!on && (
          <ul className="og-boliche-pick">
            {game.guests.map((g) => (
              <li key={g.id}>
                <button type="button" aria-pressed={pair.includes(g.id)} disabled={alone} style={{ "--c": COLORS[Math.max(0, pair.indexOf(g.id))][0] } as CSSProperties} onClick={() => toggle(g.id)}>
                  {face(g.id)}<b>{g.nick}</b><span data-taste={g.taste === null ? undefined : g.taste >= 0.62 ? "up" : g.taste <= 0.38 ? "down" : undefined}>{taste(g.taste)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!on ? (
        <div className="og-boliche-foot">
          <div>
            <h2>{say("pick")}</h2>
            <p>{say("how")}</p>
            <p role="status"><b>{pair.length === 2 ? say(extra >= 15 ? "shaky" : extra >= 9 ? "mixed" : "steady", { n: extra }) : say("pickNote")}</b>{pair.length === 2 && others.length > 0 && <> {say("others", { list: others.map((o) => named(o.pair)).join(" · ") })}</>}</p>
          </div>
          <button type="button" className="og-boliche-go" disabled={!alone && pair.length < 2} onClick={begin}>{say("start")}</button>
        </div>
      ) : result ? (
        <div className="og-boliche-foot" data-end>
          <div role="status">
            <h2>{say(result.score >= 0.85 ? "endGreat" : result.score >= 0.55 ? "endGood" : "endBad")}</h2>
            {result.story && <p>{t(result.story.key as TranslationKey, result.story.params)}</p>}
          </div>
          <ol>{board.map((o) => <li key={o.pair.join()} data-ours={o.ours || undefined}><span>{named(o.pair)}</span><b>{o.points}</b></li>)}</ol>
          <button type="button" ref={next} className="og-boliche-go" onClick={() => done()}>{say("done")}</button>
        </div>
      ) : (
        <div className="og-boliche-foot">
          <p><b>{say(f.balls.length - thrown > 0 ? "closes" : "opens", { nick: nick(up) })}</b> {say("how")}</p>
          <p className="og-boliche-keys">{say("keys")}</p>
        </div>
      )}
    </div>
  );
}
