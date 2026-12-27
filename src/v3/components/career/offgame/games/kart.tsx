import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as G from "../../../../engine/career/offgame/games/kart";
import type { GameProps, GameResult } from "../../../../engine/career/offgame/games/types";
import { useI18n } from "../../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../../i18n";
import { calm } from "../../../motion/tokens";
import { PlayerJerseyPortrait } from "../../../PlayerJerseyPortrait";
import { isHeld, useEnded } from "../kitText";
import "./kart.css";

const MINE = "#83bbff";
const PAINT = ["#ff7f6e", "#f4be50", "#69dda9", "#c79bff", "#ff9fd0", "#e8eef7", "#ffa64d"];
const paintOf = (race: G.Race, id: string) => (id === G.ME ? MINE : PAINT[race.setup.guests.findIndex((g) => g.id === id) % PAINT.length]);

/** Meia largura da pista, distância e altura da câmera, em metros. */
const HALF = 4.3, BACK = 5.4, EYE = 2.7, DEPTH = 36, BEND = 0.13;

interface Puff { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string }
interface Look {
  /** Posição de cada kart no passo anterior, para desenhar entre dois passos. */
  prev: { s: number; x: number }[];
  mix: number;
  puffs: Puff[];
  shake: number;
  rush: number;
  /** Fala em cima do kart: até quando e o quê. */
  says: Map<string, { text: string; until: number }>;
  clock: number;
  still: boolean;
}
interface Eye { s: number; x: number; k: number; horizon: number }

/** De onde a câmera olha. O ponteiro usa a mesma conta para saber em que ponto da pista está. */
function eyeOf(race: G.Race, look: Look, w: number, h: number): Eye {
  const me = race.karts[0], was = look.prev[0], s = was.s + (me.s - was.s) * look.mix, x = was.x + (me.x - was.x) * look.mix;
  return { s: s - BACK, x: x * HALF * 0.74, k: Math.min(h * 0.6, w * 0.66) * (1.12 - 0.17 * look.rush), horizon: h * 0.37 };
}
function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}
/** Kart visto de trás, com piloto genérico de capacete. `u` é um metro em pixels. */
function drawKart(g: CanvasRenderingContext2D, x: number, y: number, u: number, color: string, k: { lean: number; spin: number; boost: number; clock: number }) {
  g.save();
  g.translate(x, y);
  g.fillStyle = "#0006";
  g.beginPath();
  g.ellipse(0, 0, u * 1.02, u * 0.2, 0, 0, 7);
  g.fill();
  const face = k.spin > 0 ? Math.cos(k.spin * 10.5) : 1, front = face < 0;
  g.scale(Math.max(0.6, Math.abs(face)), 1);
  if (k.boost > 0) for (const side of [-0.3, 0.3]) {
    const long = 0.5 + 0.25 * Math.sin(k.clock * 60 + side * 9);
    g.fillStyle = "#ffb03a";
    g.beginPath(); g.moveTo(u * (side - 0.13), -u * 0.3); g.lineTo(u * (side + 0.13), -u * 0.3); g.lineTo(u * side, u * (long - 0.3)); g.fill();
    g.fillStyle = "#fff2c4";
    g.beginPath(); g.moveTo(u * (side - 0.06), -u * 0.3); g.lineTo(u * (side + 0.06), -u * 0.3); g.lineTo(u * side, u * (long * 0.5 - 0.3)); g.fill();
  }
  const tilt = k.lean * 0.075;
  for (const side of [-1, 1]) box(g, u * (side * 0.72 + k.lean * 0.07) - u * 0.1, -u * 0.52, u * 0.2, u * 0.3, u * 0.05, "#0c1016");
  g.rotate(tilt);
  box(g, -u * 0.66, -u * 0.52, u * 1.32, u * 0.3, u * 0.1, color);
  box(g, -u * 0.66, -u * 0.33, u * 1.32, u * 0.11, u * 0.04, "#0007");
  box(g, -u * 0.3, -u * 0.98, u * 0.6, u * 0.6, u * 0.14, "#161c26");
  // Macacão, braços e capacete.
  box(g, -u * 0.37, -u * 1.02, u * 0.74, u * 0.42, u * 0.17, "#e9eef6");
  box(g, -u * 0.37, -u * 0.86, u * 0.74, u * 0.1, 0, color);
  const hx = k.lean * u * 0.1, hy = -u * 1.24;
  g.fillStyle = color;
  g.beginPath(); g.arc(hx, hy, u * 0.27, 0, 7); g.fill();
  box(g, hx - u * 0.06, hy - u * 0.27, u * 0.12, u * (front ? 0.2 : 0.5), u * 0.03, "#ffffffd9");
  if (front) box(g, hx - u * 0.22, hy - u * 0.08, u * 0.44, u * 0.17, u * 0.07, "#0d1420");
  g.fillStyle = "#ffffff2e";
  g.beginPath(); g.arc(hx - u * 0.09, hy - u * 0.11, u * 0.08, 0, 7); g.fill();
  g.rotate(-tilt);
  for (const side of [-1, 1]) {
    box(g, u * side * 0.75 - u * 0.17, -u * 0.44, u * 0.34, u * 0.46, u * 0.08, "#0c1016");
    box(g, u * side * 0.75 - u * 0.1, -u * 0.3, u * 0.2, u * 0.18, u * 0.05, "#3a4656");
  }
  box(g, -u * 0.52, -u * 0.22, u * 1.04, u * 0.13, u * 0.05, "#c5d0de");
  if (!front) for (const side of [-0.4, 0.34]) box(g, u * side, -u * 0.44, u * 0.1, u * 0.09, u * 0.02, "#ff4b3e");
  g.restore();
}

/** Direção do horizonte ao longo da volta, para a cidade ao fundo andar junto com a curva. */
function headings(track: G.KartTrack): number[] {
  let sum = 0;
  return track.bend.map((b) => (sum += b));
}
function paintSky(g: CanvasRenderingContext2D, w: number, eye: Eye, head: number) {
  const sky = g.createLinearGradient(0, 0, 0, eye.horizon + 30);
  sky.addColorStop(0, "#0b1524");
  sky.addColorStop(0.62, "#253a5e");
  sky.addColorStop(1, "#e08a5b");
  g.fillStyle = sky;
  g.fillRect(-20, -20, w + 40, eye.horizon + 90);
  const at = (i: number, far: number) => ((((i * 97.3 - head * far) % (w + 160)) + w + 160) % (w + 160)) - 80;
  g.fillStyle = "#ffffffb0";
  for (let i = 0; i < 26; i++) g.fillRect(at(i * 3.1, 3), 8 + ((i * 53) % 90) * (eye.horizon / 190), i % 5 ? 1.4 : 2.2, i % 5 ? 1.4 : 2.2);
  // Prédios em duas camadas, com janela acesa em alguns.
  for (const [far, color, tall] of [[7, "#2b3a58", 0.34], [11, "#16233a", 0.22]] as const) for (let i = 0; i < 26; i++) {
    const wide = 26 + ((i * 37) % 38), high = eye.horizon * tall * (0.35 + ((i * 61) % 65) / 100), x = at(i, far);
    g.fillStyle = color;
    g.fillRect(x, eye.horizon - high + 14, wide, high + 40);
    if (far === 11 && i % 2) {
      g.fillStyle = "#ffd98a99";
      for (let y = 0; y < 4; y++) g.fillRect(x + 5 + ((i * 7 + y * 11) % (wide - 12)), eye.horizon - high + 20 + y * 9, 3, 4);
    }
  }
}

interface Ring { x: number; y: number; k: number; clip: number }
function paint(g: CanvasRenderingContext2D, w: number, h: number, race: G.Race, look: Look, head: readonly number[], you: string) {
  const { track } = race, segs = track.bend.length, eye = eyeOf(race, look, w, h);
  g.save();
  if (look.shake > 0 && !look.still) g.translate(Math.sin(look.clock * 91) * look.shake * 9, Math.cos(look.clock * 77) * look.shake * 6);
  const turns = Math.floor(eye.s / track.length), place = ((eye.s % track.length) + track.length) % track.length, first = Math.floor(place / G.SEG), part = place / G.SEG - first;
  paintSky(g, w, eye, turns * head[segs - 1] + head[first] + track.bend[(first + 1) % segs] * part);
  const eyeY = G.riseAt(track, eye.s + BACK) + EYE;
  const rings: Ring[] = [];
  let off = 0, drift = -part * track.bend[first] * BEND;
  for (let n = 0; n <= DEPTH; n++) {
    const z = Math.max(0.7, (n - part) * G.SEG), k = eye.k / z;
    rings.push({ x: w / 2 + (off - eye.x) * k, y: eye.horizon + (eyeY - track.rise[(first + n) % segs]) * k, k, clip: h + 40 });
    off += drift;
    drift += track.bend[(first + n) % segs] * BEND;
  }
  // Do perto para o longe: o que fica atrás do morro não é pintado.
  let low = h + 40;
  const strip = (a: Ring, b: Ring, from: number, to: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(a.x + from * HALF * a.k, a.y); g.lineTo(a.x + to * HALF * a.k, a.y); g.lineTo(b.x + to * HALF * b.k, b.y - 0.8); g.lineTo(b.x + from * HALF * b.k, b.y - 0.8);
    g.fill();
  };
  for (let n = 1; n <= DEPTH; n++) {
    const a = rings[n - 1], b = rings[n], i = (first + n - 1) % segs;
    b.clip = low;
    if (b.y >= low) continue;
    g.fillStyle = Math.floor(i / 3) % 2 ? "#1c4a3a" : "#184234";
    g.fillRect(-20, b.y - 0.5, w + 40, Math.max(a.y, low) - b.y + 1);
    strip(a, b, -1.14, 1.14, i % 2 ? "#eef2f7" : "#e2574c");
    strip(a, b, -1, 1, Math.floor(i / 3) % 2 ? "#39455a" : "#354155");
    if (i % 4 < 2) strip(a, b, -0.012, 0.012, "#ffffff8c");
    if (i === 0) for (let c = 0; c < 10; c++) strip(a, b, -1 + c * 0.2, -0.8 + c * 0.2, c % 2 ? "#0f1622" : "#f4f7fc");
    low = b.y;
  }
  const spots = race.karts.map((k, i) => ({ kart: k, s: look.prev[i].s + (k.s - look.prev[i].s) * look.mix, x: look.prev[i].x + (k.x - look.prev[i].x) * look.mix })).sort((a, b) => b.s - a.s);
  let next = 0;
  for (let n = DEPTH; n >= 1; n--) {
    const r = rings[n], i = (first + n) % segs;
    // Quem está neste pedaço da pista, do mais longe ao mais perto.
    const karts = () => {
      for (; next < spots.length; next++) {
        const p = spots[next], z = p.s - eye.s, seat = z / G.SEG + part;
        if (seat < n - 1) return;
        if (z < 1.4 || seat > DEPTH) continue;
        const a = rings[Math.min(DEPTH, Math.floor(seat))], b = rings[Math.min(DEPTH, Math.floor(seat) + 1)], k = eye.k / z, mix = seat - Math.floor(seat);
        const mid = (a.x - w / 2) / a.k + ((b.x - w / 2) / b.k - (a.x - w / 2) / a.k) * mix, x = w / 2 + (mid + p.x * HALF) * k, y = eye.horizon + (eyeY - G.riseAt(track, p.s)) * k;
        if (y > b.clip + k * 0.8) continue;
        const mine = p.kart.id === G.ME, color = paintOf(race, p.kart.id), u = k * 0.98;
        const lean = mine ? p.kart.vx : G.bendAt(track, p.s) * 0.9;
        drawKart(g, x, y, u, color, { lean, spin: p.kart.spin, boost: p.kart.boost, clock: look.clock + n });
        if (!look.still && (p.kart.spin > 0 || (Math.abs(p.x) > 1.05 && p.kart.v > 8)) && look.puffs.length < 90)
          look.puffs.push({ x: x + (Math.random() - 0.5) * u, y, vx: (Math.random() - 0.5) * u * 1.4, vy: -u * (0.4 + Math.random()), age: 0, life: 0.6, size: u * 0.3, color: p.kart.spin > 0 ? "#dfe6ef" : "#6d8a63" });
        const said = look.says.get(p.kart.id), size = Math.round(Math.max(13, Math.min(19, u * 0.3)));
        g.textAlign = "center";
        g.textBaseline = "middle";
        if (said && said.until > look.clock && z < 60) {
          g.font = `800 ${size + 3}px "Barlow Condensed", "Roboto Condensed", sans-serif`;
          const wide = g.measureText(said.text).width + 20, bx = Math.max(wide / 2 + 6, Math.min(w - wide / 2 - 6, x)), by = Math.max(64, y - u * 1.72 - size);
          box(g, bx - wide / 2, by - size * 0.85, wide, size * 1.75, 5, "#f4f7fc");
          g.beginPath(); g.moveTo(x - 6, by + size * 0.8); g.lineTo(x + 6, by + size * 0.8); g.lineTo(x, by + size * 1.3); g.fill();
          g.fillStyle = "#101c30";
          g.fillText(said.text, bx, by + 1);
        } else if (!mine && z < 27) {
          const nick = race.setup.guests.find((q) => q.id === p.kart.id)?.nick ?? "";
          g.font = `700 ${size}px "Barlow Condensed", "Roboto Condensed", sans-serif`;
          const wide = g.measureText(nick).width + 12;
          box(g, x - wide / 2, y - u * 1.72 - size * 1.1, wide, size * 1.3, 3, "#0b1017c7");
          g.fillStyle = color;
          g.fillText(nick, x, y - u * 1.72 - size * 0.42);
        } else if (mine && race.t < 0.4) {
          g.font = `700 ${size}px "Barlow Condensed", "Roboto Condensed", sans-serif`;
          g.fillStyle = "#f4f7fc";
          g.fillText(you, x, y - u * 1.72);
        }
      }
    };
    karts();
    if (r.y > r.clip + r.k * 3) continue;
    const post = (side: number) => r.x + side * HALF * r.k;
    if (Math.abs(track.bend[i]) > 0.3 && i % 2) {
      // Pneus do lado de fora da curva.
      const side = -Math.sign(track.bend[i]) * 1.52;
      for (let t = 0; t < 3; t++) box(g, post(side) - r.k * 0.62, r.y - r.k * (0.36 + t * 0.32), r.k * 1.24, r.k * 0.3, r.k * 0.12, t % 2 ? "#eef2f7" : (i >> 1) % 2 ? "#e2574c" : "#222c3b");
    }
    if (i % 9 === 4) for (const side of [-1.75, 1.75]) {
      box(g, post(side) - r.k * 0.06, r.y - r.k * 5.2, r.k * 0.12, r.k * 5.2, 0, "#7f8ea3");
      const lamp = g.createRadialGradient(post(side), r.y - r.k * 5.2, 0, post(side), r.y - r.k * 5.2, r.k * 1.7);
      lamp.addColorStop(0, "#fff3cf"); lamp.addColorStop(0.16, "#ffe3a196"); lamp.addColorStop(1, "#ffe3a100");
      g.fillStyle = lamp;
      g.fillRect(post(side) - r.k * 1.7, r.y - r.k * 6.9, r.k * 3.4, r.k * 3.4);
    }
    if (i % 5 === 2) {
      const side = (i % 2 ? 1 : -1) * (2.3 + (i % 3) * 0.45), size = 1 + (i % 4) * 0.22;
      box(g, post(side) - r.k * 0.12, r.y - r.k * 1.1, r.k * 0.24, r.k * 1.1, 0, "#3d2f2a");
      g.fillStyle = i % 3 ? "#0f3329" : "#154335";
      g.beginPath(); g.arc(post(side), r.y - r.k * 2 * size, r.k * 1.1 * size, 0, 7); g.arc(post(side) - r.k * 0.7, r.y - r.k * 1.5 * size, r.k * 0.8, 0, 7); g.arc(post(side) + r.k * 0.7, r.y - r.k * 1.5 * size, r.k * 0.8, 0, 7); g.fill();
    }
    if (i === 1) {
      // Pórtico da largada, com as três luzes.
      for (const side of [-1.25, 1.25]) box(g, post(side) - r.k * 0.13, r.y - r.k * 4.4, r.k * 0.26, r.k * 4.4, 0, "#c5d0de");
      const left = post(-1.25), wide = post(1.25) - left, cells = 22;
      for (let c = 0; c < cells; c++) for (let v = 0; v < 2; v++) box(g, left + (c * wide) / cells, r.y - r.k * (4.5 - v * 0.45), wide / cells + 0.5, r.k * 0.46, 0, (c + v) % 2 ? "#0f1622" : "#f4f7fc");
    }
  }
  for (const p of look.puffs) {
    g.globalAlpha = 0.55 * (1 - p.age / p.life);
    g.fillStyle = p.color;
    g.beginPath(); g.arc(p.x, p.y, p.size * (0.6 + p.age / p.life), 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  if (look.rush > 0.05 && !look.still) {
    g.strokeStyle = `rgb(255 255 255 / ${0.32 * look.rush})`;
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = i * 2.4 + Math.floor(look.clock * 24) * 1.7, from = 0.62 + ((i * 7) % 5) * 0.06;
      g.moveTo(w / 2 + Math.cos(a) * w * from, h * 0.45 + Math.sin(a) * h * from); g.lineTo(w / 2 + Math.cos(a) * w * (from + 0.18), h * 0.45 + Math.sin(a) * h * (from + 0.18));
    }
    g.stroke();
  }
  g.restore();
}

/** Ronco do motor: sobe com a velocidade. Sem som no navegador, não faz nada. */
function motor() {
  try {
    if (audio.isMuted() || typeof AudioContext === "undefined") return null;
    const ctx = new AudioContext(), osc = ctx.createOscillator(), low = ctx.createOscillator(), cut = ctx.createBiquadFilter(), gain = ctx.createGain();
    osc.type = "sawtooth"; low.type = "square"; cut.type = "lowpass"; cut.frequency.value = 420; gain.gain.value = 0;
    osc.connect(cut); low.connect(cut); cut.connect(gain).connect(ctx.destination);
    osc.start(); low.start();
    return {
      set(v: number, boost: boolean, quiet = false) {
        const f = 46 + v * 4.6 + (boost ? 34 : 0), at = ctx.currentTime;
        osc.frequency.setTargetAtTime(f, at, 0.06); low.frequency.setTargetAtTime(f / 2, at, 0.06);
        cut.frequency.setTargetAtTime(boost ? 1100 : 420, at, 0.08);
        gain.gain.setTargetAtTime(quiet || audio.isMuted() ? 0 : 0.045 * audio.getVolume(), at, 0.1);
      },
      stop: () => void ctx.close().catch(() => undefined),
    };
  } catch {
    return null;
  }
}

type Tone = "good" | "bad" | "plain";
interface Hud { place: number; lap: number; lights: number }

export default function Kart({ setup, ended, done }: GameProps) {
  const { t } = useI18n(),
    say = (key: string, params?: TranslationParams) => t(`offgame.kart.${key}` as TranslationKey, params);
  const fresh = useMemo(() => G.create(setup), [setup]), field = fresh.karts.length;
  const [phase, setPhase] = useState<"ask" | "play" | "end">("ask"), [hud, setHud] = useState<Hud>({ place: field, lap: 1, lights: 0 }),
    [note, setNote] = useState<{ id: number; text: string; tone: Tone } | null>(null), [ready, setReady] = useState(false),
    [end, setEnd] = useState<{ result: GameResult; order: string[]; race: G.Race } | null>(null),
    [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), fill = useRef<HTMLElement>(null), close = useRef<HTMLButtonElement>(null);
  const keys = useRef({ left: false, right: false, turbo: false }), aim = useRef<number | null>(null), press = useRef(false), tap = useRef(false);
  const live = useRef({ phase, say, field });
  useEffect(() => {
    live.current = { phase, say, field };
  });

  useEffect(() => {
    // A corrida muda no lugar: cada montagem começa a sua.
    const race = G.create(setup), el = canvas.current!, g = el.getContext("2d")!, head = headings(race.track), still = calm();
    const look: Look = { prev: race.karts.map((k) => ({ s: k.s, x: k.x })), mix: 1, puffs: [], shake: 0, rush: 0, says: new Map(), clock: 0, still };
    let w = 1, h = 1, raf = 0, last = performance.now(), debt = 0, sound: ReturnType<typeof motor> = null, began = false, shown = "", over = 0, count = 0, wasReady = false;
    const nick = (id: string) => setup.guests.find((q) => q.id === id)?.nick ?? "";
    const tell = (text: string, tone: Tone = "plain") => setNote({ id: ++count, text, tone });
    const talk = (id: string, key: string) => look.says.set(id, { text: live.current.say(key), until: look.clock + 1.7 });
    const fit = () => {
      const r = el.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, r.width); h = Math.max(1, r.height);
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const react = (e: G.KartEvent) => {
      const { say: s } = live.current;
      if (e.kind === "go") { audio.playRoundStart(); tell(s("go"), "good"); }
      else if (e.kind === "early") { audio.playCallTurn("bad"); tell(s("early"), "bad"); }
      else if (e.kind === "perfect") { audio.playKillDink(true); tell(s("perfect"), "good"); }
      else if (e.kind === "turbo") { audio.playSmokePop(0.3); navigator.vibrate?.(30); }
      else if (e.kind === "ready") audio.playCallTurn("good");
      else if (e.kind === "lap") { audio.playMapDecided(); tell(s("lastLap")); }
      else if (e.kind === "wall") { audio.playImpact(0.4); look.shake = Math.max(look.shake, 0.35); }
      else if (e.kind === "tap") { audio.playImpact(0.6); look.shake = Math.max(look.shake, 0.25); }
      else if (e.kind === "shove") { audio.playImpact(0); navigator.vibrate?.(60); look.shake = 1; tell(s("shove", { nick: nick(e.id) }), "bad"); talk(e.id, (race.shoves[e.id] ?? 0) % 2 ? "sayShove1" : "sayShove2"); }
      else if (e.kind === "payback") { audio.playImpact(0); navigator.vibrate?.([50, 40, 50]); look.shake = 1; tell(s("payback", { nick: nick(e.id) }), "bad"); talk(e.id, "sayPayback"); }
      else if (e.kind === "tangle") { audio.playImpact(0.5, true); tell(s("tangle", { a: nick(e.id), b: nick(e.other) })); talk(e.other, "sayTangle"); }
      else if (e.kind === "pass") { audio.playUiTick(); tell(s("pass", { nick: nick(e.id) }), "good"); if (!race.shoves[e.id]) talk(e.id, "sayPass"); }
      else if (e.kind === "passed") tell(s("passed", { nick: nick(e.id) }));
      else if (e.kind === "finish") audio.playCrowdRoar(0.8);
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = isHeld() ? 0 : Math.min(0.08, (now - last) / 1000);
      last = now;
      look.clock += dt;
      if (live.current.phase === "play" && !over) {
        if (!began) { began = true; sound = motor(); }
        debt += dt;
        while (debt >= G.STEP) {
          debt -= G.STEP;
          look.prev = race.karts.map((k) => ({ s: k.s, x: k.x }));
          const k = keys.current, me = race.karts[0];
          let steer = Number(k.right) - Number(k.left);
          if (!steer && aim.current !== null) {
            const eye = eyeOf(race, look, w, h);
            steer = (((aim.current - 0.5) * w * BACK) / eye.k + eye.x) / HALF - me.x;
            steer = Math.abs(steer) < 0.02 ? 0 : steer * 3.4;
          }
          for (const e of G.step(race, { steer, turbo: k.turbo || press.current || tap.current })) react(e);
          // Um toque mais curto que um quadro também vale.
          tap.current = false;
          const lights = race.t < 0 ? Math.min(3, Math.floor(race.t + G.LIGHTS) + 1) : race.t < 0.9 ? 4 : 0, next = `${G.placeOf(race)}|${G.lapOf(race)}|${lights}`;
          if (next !== shown) {
            if (lights > 0 && lights < 4 && shown.split("|")[2] !== String(lights)) audio.playC4Beep(20);
            shown = next;
            setHud({ place: G.placeOf(race), lap: G.lapOf(race), lights });
          }
          if (race.over) { over = look.clock; break; }
        }
        look.mix = debt / G.STEP;
        sound?.set(race.karts[0].v + (race.t < 0 ? 5 : 0), race.karts[0].boost > 0, isHeld());
        const { charge } = race.karts[0];
        if (fill.current) fill.current.style.transform = `scaleX(${charge.toFixed(3)})`;
        if (charge >= 1 !== wasReady) setReady((wasReady = charge >= 1));
      } else if (over && live.current.phase === "play") {
        // Cruzou a linha: todos seguem andando um instante antes do resultado.
        look.prev = race.karts.map((k) => ({ s: k.s, x: k.x }));
        look.mix = 1;
        for (const k of race.karts) { k.s += k.v * dt; k.boost = 0; k.x += (Math.max(-0.8, Math.min(0.8, k.x)) - k.x) * dt * 3; }
        sound?.set(race.karts[0].v * 0.8, false, isHeld());
        if (look.clock - over > 1.1) { sound?.stop(); sound = null; setEnd({ result: G.score(race), order: G.standings(race), race }); setPhase("end"); }
      }
      look.shake = Math.max(0, look.shake - dt * 2.6);
      look.rush += ((race.karts[0].boost > 0 && !still ? 1 : 0) - look.rush) * Math.min(1, dt * 7);
      for (const p of look.puffs) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
      look.puffs = look.puffs.filter((p) => p.age < p.life);
      if (live.current.phase !== "end") paint(g, w, h, race, look, head, live.current.say("you"));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); sound?.stop(); };
  }, [setup]);
  useEffect(() => {
    if (phase === "play") stage.current?.focus({ preventScroll: true });
    if (phase === "end") close.current?.focus({ preventScroll: true });
  }, [phase]);

  useEnded(end?.result, ended);

  const key = (e: KeyboardEvent, down: boolean) => {
    if (phase !== "play") return;
    const k = keys.current;
    if (e.code === "ArrowLeft" || e.code === "KeyA") k.left = down;
    else if (e.code === "ArrowRight" || e.code === "KeyD") k.right = down;
    else if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") k.turbo = down;
    else return;
    aim.current = null;
    e.preventDefault();
  };
  const point = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    aim.current = (e.clientX - r.left) / r.width;
  };
  const face = (id: string) => {
    const g = setup.guests.find((q) => q.id === id);
    return g ? <PlayerJerseyPortrait nick={g.nick} playerId={g.id} displayClubId="free-agent" size="sm" /> : <svg className="og-kart-you" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4a15 15 0 0 0-15 15v9a7 7 0 0 0 7 7h16a7 7 0 0 0 7-7v-9A15 15 0 0 0 20 4z" fill="#08182a" /><path d="M10 17h20v7a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3z" fill="#83bbff" /><path d="M18 4h4v11h-4z" fill="#f4f7fc" /></svg>;
  };
  const nameOf = (id: string) => setup.guests.find((q) => q.id === id)?.nick ?? say("you");
  const place = end ? end.order.indexOf(G.ME) + 1 : 0, shoves = end ? Object.values(end.race.shoves).reduce((a, b) => a + b, 0) : 0;
  return (
    <div className="og-kart" role="group" aria-label={say("title")} data-phase={phase} onKeyDown={(e) => key(e, true)} onKeyUp={(e) => key(e, false)} onBlur={() => { keys.current = { left: false, right: false, turbo: false }; }}>
      <div
        className="og-kart-stage"
        ref={stage}
        tabIndex={phase === "play" ? 0 : -1}
        role={phase === "play" ? "application" : undefined}
        aria-label={phase === "play" ? say("track") : undefined}
        onPointerDown={(e) => {
          if (phase !== "play") return;
          e.currentTarget.setPointerCapture(e.pointerId);
          point(e);
          if (e.pointerType === "mouse") press.current = tap.current = true;
        }}
        onPointerMove={(e) => { if (phase === "play" && (e.pointerType === "mouse" || e.buttons)) point(e); }}
        onPointerUp={(e) => { press.current = false; if (e.pointerType !== "mouse") aim.current = null; }}
        onPointerCancel={() => { press.current = false; aim.current = null; }}
      >
        <canvas ref={canvas} aria-hidden="true" />
        {phase === "play" && (
          <>
            <p className="og-kart-place"><span>{say("place")}</span><b key={hud.place}>{hud.place}</b><small>/{field}</small></p>
            <p className="og-kart-lap"><span>{say("lap")}</span><b>{hud.lap}</b><small>/{G.LAPS}</small></p>
            {hud.lights > 0 && (
              <div className="og-kart-lights" data-go={hud.lights === 4 || undefined}>
                <span aria-hidden="true">{[1, 2, 3].map((n) => <u key={n} data-on={hud.lights >= n || undefined} />)}</span>
                {hud.lights < 4 && <b>{say("wait")}</b>}
              </div>
            )}
          </>
        )}
        <p className="og-kart-note" role="status">{phase === "play" && note && <span key={note.id} data-tone={note.tone}>{note.text}</span>}</p>
        {end && (
          <ol className="og-kart-board">
            {end.order.map((id, i) => (
              <li key={id} data-me={id === G.ME || undefined} style={{ "--paint": paintOf(end.race, id), "--i": i } as object}>
                <b>{i + 1}</b>{face(id)}<span>{nameOf(id)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="og-kart-foot">
        {phase === "ask" ? (
          <>
            <div><h2>{say("title")}</h2><p><b>{say("how")}</b> {say(touch ? "steerTouch" : "steerMouse")} {!touch && say("steerKeys")}</p><p>{say("tipTow")} {say("tipShove")}</p></div>
            <button type="button" className="og-kart-go" autoFocus onClick={() => setPhase("play")}>{say("start")}</button>
          </>
        ) : phase === "play" ? (
          <>
            <p className="og-kart-help">{touch ? say("steerTouch") : `${say("steerMouse")} ${say("steerKeys")}`}</p>
            <button
              type="button"
              className="og-kart-turbo"
              data-ready={ready || undefined}
              aria-disabled={!ready}
              tabIndex={-1}
              onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); press.current = tap.current = true; }}
              onPointerUp={() => { press.current = false; }}
              onPointerCancel={() => { press.current = false; }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <u ref={fill} aria-hidden="true" /><span>{say("turbo")}</span>{!ready && <small>{say("filling")}</small>}
            </button>
          </>
        ) : end && (
          <>
            <div>
              <h2>{place === 1 ? say("endWin") : say("endPlace", { place, n: field })}</h2>
              {end.result.story && <p>{t(end.result.story.key as TranslationKey, end.result.story.params)}</p>}
              <dl><div><dt>{say("passes")}</dt><dd>{end.race.passes}</dd></div><div><dt>{say("turbos")}</dt><dd>{end.race.turbos}</dd></div><div><dt>{say("shoves")}</dt><dd>{shoves}</dd></div></dl>
            </div>
            <button type="button" className="og-kart-go" ref={close} onClick={() => done()}>{say("close")}</button>
          </>
        )}
      </div>
    </div>
  );
}
