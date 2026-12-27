import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import { hashSeed } from "../../../../engine/career";
import * as G from "../../../../engine/career/offgame/games/churrasco";
import type { GameProps } from "../../../../engine/career/offgame/games/types";
import { useI18n } from "../../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../../i18n";
import { calm } from "../../../motion/tokens";
import { PlayerJerseyPortrait } from "../../../PlayerJerseyPortrait";
import { isHeld, useEnded } from "../kitText";
import "./churrasco.css";

type Rgb = readonly [number, number, number];
/** Cor da carne conforme o calor do lado: crua, rosada, dourada, escura, carvão. */
const MEAT: readonly (readonly [number, Rgb])[] = [[0, [178, 50, 58]], [0.3, [168, 84, 72]], [0.58, [138, 82, 50]], [0.84, [92, 50, 28]], [1, [52, 30, 22]], [1.12, [22, 18, 18]]];
const FAT: readonly (readonly [number, Rgb])[] = [[0, [240, 222, 208]], [0.6, [226, 172, 96]], [1, [120, 74, 38]], [1.12, [40, 30, 26]]];
function tint(ramp: typeof MEAT, v: number, dark = 1): string {
  const i = Math.max(1, ramp.findIndex(([at]) => at >= v)), [a, from] = ramp[i - 1], [b, to] = ramp[i], k = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return `rgb(${from.map((c, n) => Math.round((c + (to[n] - c) * k) * dark)).join(" ")})`;
}

interface Bit { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; kind: "smoke" | "spark" | "steam" }
interface Anim { flip: number; serve: number; drop: number }
interface Box { w: number; h: number; top: number; col: number; sw: number; sh: number; cy: number }
const FLIP = 0.34, SERVE = 0.42, DROP = 0.22;

function boxOf(w: number, h: number, top: number, n: number): Box {
  const col = w / n, gh = h - top, sw = Math.min(col * 0.58, 116, gh * 0.42);
  return { w, h, top, col, sw, sh: Math.min(gh - 84, Math.max(sw * 1.55, 118)), cy: top + (gh - 34) / 2 };
}
/** O contorno de um bife: um oval torto, sempre o mesmo para a mesma carne. */
function cut(seed: number, sw: number, sh: number): Path2D {
  const p = new Path2D(), pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = 0.87 + (((seed >>> (i * 3)) & 7) / 7) * 0.15 + (i === 6 ? -0.1 : 0);
    pts.push([(Math.cos(a) * sw * r) / 2, (Math.sin(a) * sh * r) / 2]);
  }
  pts.forEach(([x, y], i) => {
    const [nx, ny] = pts[(i + 1) % 10], mx = (x + nx) / 2, my = (y + ny) / 2;
    if (!i) p.moveTo((pts[9][0] + x) / 2, (pts[9][1] + y) / 2);
    p.quadraticCurveTo(x, y, mx, my);
  });
  p.closePath();
  return p;
}
/** A gordura espirra quando alguém mexe na carne. */
const sparks = (b: Box, i: number): Bit[] => Array.from({ length: 12 }, () => ({ x: (i + 0.5) * b.col + (Math.random() - 0.5) * b.sw, y: b.cy + b.sh * 0.3, vx: (Math.random() - 0.5) * 240, vy: -90 - Math.random() * 170, age: 0, life: 0.3 + Math.random() * 0.3, size: 1.7, kind: "spark" }));
/** O chiado da água na brasa inteira. */
const steam = (b: Box): Bit[] => Array.from({ length: 40 }, () => ({ x: Math.random() * b.w, y: b.cy + (Math.random() - 0.5) * b.sh, vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 50, age: 0, life: 0.9 + Math.random() * 0.7, size: 14 + Math.random() * 16, kind: "steam" }));
/** Um tufo de fumaça, pronto para carimbar. */
function cloud(rgb: string): HTMLCanvasElement {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = c.height = 64;
  const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  soft.addColorStop(0, `rgb(${rgb} / .9)`);
  soft.addColorStop(0.45, `rgb(${rgb} / .38)`);
  soft.addColorStop(1, `rgb(${rgb} / 0)`);
  g.fillStyle = soft;
  g.fillRect(0, 0, 64, 64);
  return c;
}
/** Quintal, churrasqueira e carvão: não mudam, então são pintados uma vez. */
function backdrop(b: Box, dpr: number): HTMLCanvasElement {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = b.w * dpr;
  c.height = b.h * dpr;
  g.scale(dpr, dpr);
  const night = g.createLinearGradient(0, 0, 0, b.top);
  night.addColorStop(0, "#101a29");
  night.addColorStop(1, "#22252b");
  g.fillStyle = night;
  g.fillRect(0, 0, b.w, b.h);
  g.fillStyle = "#3b3330";
  g.fillRect(0, b.top - 6, b.w, b.h);
  // Tijolos da borda.
  for (let x = -20, i = 0; x < b.w; x += 58, i++) {
    g.fillStyle = i % 3 ? "#6d4234" : "#7a4b3a";
    g.fillRect(x + 1, b.top - 6, 56, 13);
    g.fillRect(x + 24, b.h - 13, 56, 13);
  }
  g.fillStyle = "#120d0c";
  g.fillRect(8, b.top + 9, b.w - 16, b.h - b.top - 24);
  g.save();
  g.beginPath();
  g.rect(8, b.top + 9, b.w - 16, b.h - b.top - 24);
  g.clip();
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < (b.w * (b.h - b.top)) / 420; i++) {
    const x = rnd() * b.w, y = b.top + rnd() * (b.h - b.top), r = 9 + rnd() * 15, hot = rnd();
    g.beginPath();
    for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos(k * 1.05 + hot) * r * (0.7 + rnd() * 0.4), y + Math.sin(k * 1.05 + hot) * r * (0.6 + rnd() * 0.4));
    g.closePath();
    const lump = g.createRadialGradient(x, y + r * 0.4, 0, x, y, r);
    lump.addColorStop(0, hot > 0.45 ? `rgb(${210 + hot * 40} ${70 + hot * 70} 24)` : "#5c2417");
    lump.addColorStop(1, "#1d1210");
    g.fillStyle = lump;
    g.fill();
  }
  g.restore();
  return c;
}

export default function Churrasco({ setup, ended, done }: GameProps) {
  const { t } = useI18n(),
    say = (key: string, params?: TranslationParams) => t(`offgame.churrasco.${key}` as TranslationKey, params);
  const game = useMemo(() => G.create(setup), [setup]), n = game.orders.length;
  const [phase, setPhase] = useState<"ask" | "play" | "end">("ask"), [special, pick] = useState<string | null>(null), [shown, show] = useState<G.Fire | null>(null), [note, setNote] = useState("");
  const stage = useRef<HTMLDivElement>(null), row = useRef<HTMLOListElement>(null), canvas = useRef<HTMLCanvasElement>(null), next = useRef<HTMLButtonElement>(null);
  const fire = useRef<G.Fire | null>(null), anims = useRef<Anim[]>([]), bits = useRef<Bit[]>([]), box = useRef<Box | null>(null);
  /** A tela lê esta cópia; a conta de cada quadro mexe só no ref. */
  const redraw = () => show(fire.current && { ...fire.current, steaks: fire.current.steaks.map((s) => ({ ...s, sides: [...s.sides] })) });
  const live = useRef<"ask" | "play" | "end">("ask");

  useEffect(() => {
    const el = canvas.current!, g = el.getContext("2d")!, still = calm(), dark = cloud("40 38 40"), pale = cloud("236 230 222");
    const cuts = game.orders.map((o) => hashSeed(o.id));
    let paths: Path2D[] = [], bed: HTMLCanvasElement | null = null, dpr = 1, raf = 0, last = performance.now(), clock = 0, close = 0, near = "";
    const size = () => {
      const r = stage.current!.getBoundingClientRect(), top = row.current!.offsetHeight + 14;
      if (!r.width || !r.height) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = r.width * dpr;
      el.height = r.height * dpr;
      const b = (box.current = boxOf(r.width, r.height, top, Math.max(1, n)));
      bed = backdrop(b, dpr);
      paths = cuts.map((s) => cut(s, b.sw, b.sh));
    };
    const watch = new ResizeObserver(size);
    watch.observe(stage.current!);
    watch.observe(row.current!);
    const puff = (x: number, y: number, kind: Bit["kind"], count: number, wide: number) => {
      if (still) return;
      for (let i = 0; i < count && bits.current.length < 160; i++) bits.current.push({
        x: x + (Math.random() - 0.5) * wide, y: y + (Math.random() - 0.5) * wide, age: 0, kind,
        vx: (Math.random() - 0.5) * (kind === "spark" ? 190 : 16), vy: kind === "spark" ? -70 - Math.random() * 150 : -26 - Math.random() * 30,
        life: kind === "spark" ? 0.35 + Math.random() * 0.3 : 1.1 + Math.random() * 0.8, size: kind === "spark" ? 1.6 : 9 + Math.random() * 12,
      });
    };
    const steak = (i: number, x: number, y: number, s: G.Steak, a: Anim) => {
      const b = box.current!, turning = a.flip > 0 ? 1 - a.flip / FLIP : 1, lift = a.flip > 0 ? Math.sin(turning * Math.PI) : a.drop > 0 ? a.drop / DROP : 0;
      // Até a metade da virada ainda se vê o lado de cima antigo.
      const up = (s.side === 0 || turning < 0.5 ? 1 : 0) as 0 | 1, v = up === 1 ? 0 : s.sides[0], under = s.sides[s.side];
      const thin = still ? 1 : Math.max(0.06, Math.abs(Math.cos(turning * Math.PI))), big = 1 + lift * 0.16;
      g.save();
      g.translate(x + 3 + lift * 12, y + 5 + lift * 20);
      g.scale(big, big * (a.flip > 0 ? thin : 1));
      g.fillStyle = `rgb(0 0 0 / ${0.5 - lift * 0.22})`;
      g.fill(paths[i]);
      g.restore();
      g.save();
      g.translate(x, y - lift * 16);
      g.scale(big, big * (a.flip > 0 ? thin : 1));
      if (special === game.orders[i].id) {
        g.fillStyle = tint(FAT, under * 0.3);
        g.beginPath();
        g.roundRect(-b.sw * 0.07, b.sh * 0.3, b.sw * 0.14, b.sh * 0.42, 5);
        g.arc(-b.sw * 0.05, b.sh * 0.72, b.sw * 0.08, 0, 7);
        g.arc(b.sw * 0.05, b.sh * 0.72, b.sw * 0.08, 0, 7);
        g.fill();
      }
      // A beirada mostra o lado de baixo assando.
      g.save();
      g.translate(0, 5);
      g.fillStyle = tint(MEAT, under, 0.72);
      g.fill(paths[i]);
      g.restore();
      g.fillStyle = tint(FAT, Math.max(v, under * 0.45));
      g.fill(paths[i]);
      g.save();
      g.clip(paths[i]);
      g.scale(0.88, 0.93);
      const body = g.createRadialGradient(-b.sw * 0.12, -b.sh * 0.16, 2, 0, 0, b.sh * 0.6);
      body.addColorStop(0, tint(MEAT, v, 1.14));
      body.addColorStop(1, tint(MEAT, v, 0.84));
      g.fillStyle = body;
      g.fill(paths[i]);
      g.strokeStyle = tint(FAT, v, 0.96);
      g.globalAlpha = 0.5;
      g.lineWidth = 1.6;
      for (let k = 0; k < 4; k++) {
        const sx = (((cuts[i] >>> (k * 4)) & 15) / 15 - 0.5) * b.sw * 0.6, sy = (k / 3 - 0.5) * b.sh * 0.56;
        g.beginPath();
        g.moveTo(sx - 9, sy);
        g.quadraticCurveTo(sx, sy - 7, sx + 10, sy + 3);
        g.stroke();
      }
      // Marca da grelha no lado que já assou.
      if (up === 0) {
        g.globalAlpha = Math.min(0.75, 0.2 + v * 0.6);
        g.strokeStyle = "#1c100c";
        g.lineWidth = Math.max(3, b.sw * 0.055);
        for (let k = -4; k <= 4; k++) {
          g.beginPath();
          g.moveTo(-b.sw, k * b.sh * 0.16 + b.sw * 0.3);
          g.lineTo(b.sw, k * b.sh * 0.16 - b.sw * 0.3);
          g.stroke();
        }
      }
      // O suco sobe conforme esquenta.
      g.globalAlpha = Math.min(0.6, under * 0.7);
      g.fillStyle = "#ffe3d0";
      for (let k = 0; k < 7; k++) {
        const px = (((cuts[i] >>> (k * 2)) & 15) / 15 - 0.5) * b.sw * 0.7, py = (((cuts[i] >>> (k * 3 + 5)) & 15) / 15 - 0.5) * b.sh * 0.7;
        g.beginPath();
        g.arc(px, py, 1 + (still ? 0.5 : Math.abs(Math.sin(clock * 5 + k * 1.7))) * under * 1.8, 0, 7);
        g.fill();
      }
      g.restore();
      g.restore();
    };
    /** A carne servida fica na tábua, fatiada: o miolo conta o ponto. */
    const board = (x: number, s: G.Steak, k: number) => {
      const b = box.current!, w = b.sw * 0.94, h = b.sh * 0.92, inner = (s.sides[0] + s.sides[1]) / 2, slices = 5;
      g.save();
      g.globalAlpha = k;
      g.translate(x + 9, b.cy);
      g.fillStyle = "#0009";
      g.beginPath();
      g.roundRect(-w / 2 + 3, -h / 2 + 6, w, h, 9);
      g.fill();
      g.fillStyle = "#a9713f";
      g.beginPath();
      g.roundRect(-w / 2, -h / 2, w, h, 9);
      g.fill();
      g.strokeStyle = "#7c4d27";
      g.lineWidth = 1.5;
      for (let n = 1; n < 4; n++) {
        g.beginPath();
        g.moveTo(-w / 2 + (w * n) / 4, -h / 2 + 5);
        g.lineTo(-w / 2 + (w * n) / 4, h / 2 - 5);
        g.stroke();
      }
      for (let n = 0; n < slices; n++) {
        const y = (n - (slices - 1) / 2) * h * 0.155, r = w * (0.36 - Math.abs(n - 2) * 0.035);
        g.fillStyle = tint(MEAT, Math.max(0.7, inner + 0.25), 0.9);
        g.beginPath();
        g.ellipse(0, y, r, h * 0.082, -0.12, 0, 7);
        g.fill();
        g.fillStyle = tint(MEAT, inner, 1.22);
        g.beginPath();
        g.ellipse(0, y - 1, r * 0.86, h * 0.055, -0.12, 0, 7);
        g.fill();
      }
      g.restore();
    };
    const gauge = (i: number, x: number, s: G.Steak) => {
      const b = box.current!, o = game.orders[i], h = b.sh, top = b.cy - h / 2, at = (v: number) => top + h * (1 - v / G.BURN), v = s.sides[s.side], w = 11;
      g.fillStyle = "#0b1017e6";
      g.beginPath();
      g.roundRect(x - 2, top - 2, w + 4, h + 4, 4);
      g.fill();
      g.fillStyle = "#7d2a24";
      g.fillRect(x, top, w, at(1) - top);
      const known = G.told(game, fire.current, special, i);
      if (known) {
        g.fillStyle = "#69dda9";
        g.fillRect(x, at(o.target + game.tol), w, at(o.target - game.tol) - at(o.target + game.tol));
      }
      g.fillStyle = "#f4be50";
      g.fillRect(x + 3, at(v), w - 6, top + h - at(v));
      g.fillStyle = "#fff";
      g.beginPath();
      g.moveTo(x - 5, at(v) - 5);
      g.lineTo(x + 4, at(v));
      g.lineTo(x - 5, at(v) + 5);
      g.fill();
      g.fillRect(x, at(v) - 1, w, 2);
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = isHeld() ? 0 : Math.min(0.05, (now - last) / 1000), b = box.current;
      last = now;
      if (!b || !bed) return;
      clock += dt;
      const f = fire.current;
      if (f && live.current === "play") {
        for (const e of G.step(game, f, dt)) {
          if (e.kind === "on") {
            anims.current[e.slot].drop = DROP;
            audio.playSmokePop(0.7);
          } else if (e.kind === "flare") {
            audio.playMolotov(0.45);
            setNote(`flare:${e.slot}`);
          } else {
            audio.playCallTurn("bad");
            puff((e.slot + 0.5) * b.col, b.cy, "smoke", 16, b.sw);
          }
          redraw();
        }
        if (game.hint) {
          const key = f.steaks.map((_, i) => (G.ready(game, f, i) ? 1 : 0)).join("");
          if (key !== near) {
            near = key;
            redraw();
          }
        }
        if (G.finished(f) && (close += dt) > 1.1) {
          live.current = "end";
          setPhase("end");
          const { score } = G.score(game, f);
          if (score > 0.7) audio.playCrowdRoar(score * 0.6);
          audio.playCallTurn(score > 0.6 ? "good" : "flat");
        }
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.drawImage(bed, 0, 0, b.w, b.h);
      const lit = f ? (f.cooling > 0 ? 0.25 : 1) : 0.16, pit = b.h - b.top - 24;
      g.fillStyle = `rgb(10 8 9 / ${(1 - lit) * 0.72})`;
      g.fillRect(8, b.top + 9, b.w - 16, pit);
      // A brasa respira.
      g.globalCompositeOperation = "lighter";
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) * b.col, beat = still ? 0.8 : 0.72 + Math.sin(clock * 1.7 + i * 2.1) * 0.2 + Math.sin(clock * 5.3 + i) * 0.07, glow = g.createRadialGradient(x, b.cy, 0, x, b.cy, b.col * 0.8);
        glow.addColorStop(0, `rgb(255 104 32 / ${0.34 * beat * lit})`);
        glow.addColorStop(1, "rgb(255 80 20 / 0)");
        g.fillStyle = glow;
        g.fillRect(Math.max(8, x - b.col), b.top + 9, b.col * 2, pit);
      }
      g.globalCompositeOperation = "source-over";
      // Labaredas passam por baixo da grelha e lambem a carne.
      if (f && !f.cooling) for (let i = 0; i < n; i++) if (f.steaks[i].state === "on" && G.flaring(game, f, i)) {
        for (let k = 0; k < 7; k++) {
          const wave = still ? 0.6 : 0.6 + Math.sin(clock * (9 + k) + k * 2) * 0.4, x = (i + 0.5) * b.col + (k - 3) * b.sw * 0.2, base = b.cy + b.sh * 0.5, h = b.sh * (0.8 + wave * 0.5), w = b.sw * 0.17;
          const flame = g.createLinearGradient(0, base, 0, base - h);
          flame.addColorStop(0, "rgb(255 214 110 / .95)");
          flame.addColorStop(0.5, "rgb(255 122 32 / .8)");
          flame.addColorStop(1, "rgb(220 40 20 / 0)");
          g.fillStyle = flame;
          g.beginPath();
          g.moveTo(x - w, base);
          g.quadraticCurveTo(x - w * 1.2, base - h * 0.5, x + (wave - 0.6) * 22, base - h);
          g.quadraticCurveTo(x + w * 1.2, base - h * 0.5, x + w, base);
          g.fill();
        }
        if (Math.random() < dt * 22) puff((i + 0.5) * b.col, b.cy, "spark", 2, b.sw);
      }
      for (let y = b.top + 22; y < b.h - 18; y += 17) {
        g.fillStyle = "#0d0c0e";
        g.fillRect(8, y + 2, b.w - 16, 5);
        g.fillStyle = "#77736f";
        g.fillRect(8, y, b.w - 16, 3.5);
      }
      if (f) f.steaks.forEach((s, i) => {
        const a = anims.current[i], x = (i + 0.5) * b.col - 9;
        a.flip = Math.max(0, a.flip - dt);
        a.drop = Math.max(0, a.drop - dt);
        if (s.state === "wait") return;
        if (s.state === "served") {
          board(x, s, 1 - a.serve / SERVE);
          if (a.serve <= 0) return;
          a.serve = Math.max(0, a.serve - dt);
          const k = 1 - a.serve / SERVE, ease = 1 - (1 - k) ** 3;
          g.save();
          g.globalAlpha = Math.min(1, a.serve / (SERVE * 0.4));
          const sy = b.cy + ((still ? 0 : b.top * 0.55 - b.cy) * ease), sc = still ? 1 : 1 - ease * 0.6;
          g.translate(x, sy);
          g.scale(sc, sc);
          steak(i, 0, 0, s, a);
          g.restore();
          return;
        }
        steak(i, x, b.cy, s, a);
        if (s.state === "burnt") {
          if (Math.random() < dt * 5) puff(x, b.cy, "smoke", 1, b.sw);
          return;
        }
        gauge(i, x + b.sw / 2 + 9, s);
        const heat = s.sides[s.side];
        if (Math.random() < dt * (2 + Math.max(0, heat - game.orders[i].target) * 26)) puff(x, b.cy - b.sh * 0.2, heat > 0.95 ? "smoke" : "steam", 1, b.sw * 0.7);
        if (Math.random() < dt * 2.2 * lit) puff(x, b.cy + b.sh * 0.4, "spark", 1, b.sw);
      });
      bits.current = bits.current.filter((p) => (p.age += dt) < p.life);
      for (const p of bits.current) {
        const k = p.age / p.life;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "spark") p.vy += 380 * dt;
        g.globalAlpha = p.kind === "spark" ? 1 - k : (p.kind === "smoke" ? 0.8 : 0.34) * Math.sin(k * Math.PI);
        if (p.kind !== "spark") {
          const r = p.size * (1.3 + k * 1.8);
          g.drawImage(p.kind === "smoke" ? dark : pale, p.x - r, p.y - r, r * 2, r * 2);
          continue;
        }
        g.fillStyle = "#ffc164";
        g.beginPath();
        g.arc(p.x, p.y, p.size, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
    };
  }, [game, n, special]);

  function begin() {
    if (!special) return;
    fire.current = G.light(game, special);
    anims.current = game.orders.map(() => ({ flip: 0, serve: 0, drop: 0 }));
    audio.playMolotov(0.2);
    setNote("");
    redraw();
    live.current = "play";
    setPhase("play");
    stage.current?.focus({ preventScroll: true });
  }
  function hit(i: number) {
    const f = fire.current, b = box.current;
    if (!f || !b || phase !== "play" || anims.current[i]?.flip > 0) return;
    const did = G.tap(f, i);
    if (!did) return;
    if (did === "flip") {
      anims.current[i].flip = FLIP;
      audio.playSmokePop(0.35);
      if (game.orders[i].shy && special !== game.orders[i].id) setNote(`told:${i}`);
    } else {
      anims.current[i].serve = SERVE;
      const grade = G.gradeOf(game, f, i);
      if (grade === "perfect") audio.playKillDink(true);
      else audio.playCallTurn(grade === "good" ? "flat" : "bad");
    }
    if (!calm()) bits.current.push(...sparks(b, i));
    navigator.vibrate?.(did === "flip" ? 18 : 30);
    redraw();
  }
  function water() {
    if (!fire.current || phase !== "play" || !G.cool(fire.current)) return;
    audio.playSmokePop(0);
    const b = box.current;
    if (b && !calm()) bits.current.push(...steam(b));
    redraw();
  }
  function keys(e: KeyboardEvent) {
    if (phase !== "play" || e.repeat) return;
    const slot = Number(e.key) - 1;
    if (e.key === " ") {
      e.preventDefault();
      water();
    } else if (slot >= 0 && slot < n) {
      e.preventDefault();
      hit(slot);
    }
  }
  useEffect(() => {
    if (phase === "end") next.current?.focus({ preventScroll: true });
  }, [phase]);

  const f = phase === "ask" ? null : shown, result = phase === "end" && f ? G.score(game, f) : null, shy = game.orders.find((o) => o.shy);
  useEnded(result, ended);
  const [kind, slot] = note.split(":"), who = game.orders[Number(slot)];
  const line = kind === "flare" ? say("flare", { nick: who.nick }) : kind === "told" ? say("told", { nick: who.nick, point: say(who.point) }) : "";
  const spoken = (i: number) => (G.told(game, f, special, i) ? say(game.orders[i].point) : say("silent"));
  return (
    <div className="og-churrasco" data-phase={phase} onKeyDown={keys} style={{ "--n": n } as CSSProperties}>
      <div className="og-churrasco-stage" ref={stage} tabIndex={-1}>
        <canvas ref={canvas} aria-hidden="true" />
        <ol className="og-churrasco-guests" ref={row}>
          {game.orders.map((o, i) => {
            const s = f?.steaks[i], over = s?.state === "served" || s?.state === "burnt", grade = over && f ? G.gradeOf(game, f, i) : undefined, known = G.told(game, f, special, i);
            const card = (
              <>
                <span className="og-churrasco-face"><PlayerJerseyPortrait nick={o.nick} playerId={o.id} displayClubId="free-agent" size="sm" /></span>
                <b>{o.nick}</b>
                <span className="og-churrasco-order">{known && <i data-point={o.point} aria-hidden="true" />}{spoken(i)}</span>
                {special === o.id && <span className="og-churrasco-star"><span>{say("special")}</span></span>}
                {grade && <strong className="og-churrasco-say" data-grade={grade}>{say(grade)}</strong>}
              </>
            );
            return (
              <li key={o.id} data-shy={(o.shy && !known) || undefined} data-grade={grade}>
                {phase === "ask" ? <button type="button" aria-pressed={special === o.id} onClick={() => { audio.playUiTick(); pick(o.id); }}>{card}</button> : <div>{card}</div>}
              </li>
            );
          })}
        </ol>
        {phase === "play" && f && (
          <div className="og-churrasco-meats">
            {f.steaks.map((s, i) => (
              <button key={game.orders[i].id} type="button" aria-disabled={s.state !== "on"} data-ready={(game.hint && G.ready(game, f, i)) || undefined}
                // No toque, vale a hora em que o dedo encosta.
                onPointerDown={(e) => { if (e.button === 0) hit(i); }} onClick={(e) => { if (e.detail === 0) hit(i); }}
                aria-label={`${say("meat", { nick: game.orders[i].nick, point: spoken(i) })} ${say(s.side ? "serve" : "flip")}`}>
                {s.state === "on" && <span><kbd>{i + 1}</kbd>{say(s.side ? "serve" : "flip")}</span>}
              </button>
            ))}
          </div>
        )}
        {phase === "play" && <p className="og-churrasco-note" role="status">{line && <span key={note}>{line}</span>}</p>}
      </div>
      {phase === "ask" && (
        <div className="og-churrasco-foot">
          <div>
            <h2>{say("title")}</h2>
            <p>{say("how")}</p>
            <p><b>{say("pick")}</b> {say("pickNote")}{shy && n > 1 ? ` ${say("shyNote", { nick: shy.nick })}` : ""}</p>
          </div>
          <button type="button" className="og-churrasco-go" disabled={!special} onClick={begin}>{say("start")}</button>
        </div>
      )}
      {phase === "play" && f && (
        <div className="og-churrasco-foot">
          <p className="og-churrasco-keys">{say("keys", { n })}</p>
          <button type="button" className="og-churrasco-cool" disabled={!f.cools} onClick={water}>{say("cool")}<b>{f.cools}</b></button>
        </div>
      )}
      {result && (
        <div className="og-churrasco-foot" data-end>
          <p className="og-churrasco-count"><b>{result.stars!.length}</b><span>{say("of", { total: n })}</span></p>
          <div role="status">
            <h2>{say(result.score >= 0.85 ? "endGreat" : result.score >= 0.6 ? "endGood" : "endBad")}</h2>
            {result.story && <p>{t(result.story.key as TranslationKey, result.story.params)}</p>}
          </div>
          <button type="button" ref={next} className="og-churrasco-go" onClick={() => done()}>{say("done")}</button>
        </div>
      )}
    </div>
  );
}
