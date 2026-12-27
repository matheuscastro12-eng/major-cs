// Karaokê em dupla: duas pistas, um palco. O dedo ou a tecla entra quando a nota chega na linha.
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as G from "../../../../engine/career/offgame/games/karaoke";
import type { GameProps, GameResult } from "../../../../engine/career/offgame/games/types";
import { calm } from "../../../motion/tokens";
import { Face, Frame } from "../kit";
import { clock, isHeld, useSay } from "../kitText";
import type { Phase } from "../kit";
import "./karaoke.css";

const COLOR = ["#f4be50", "#6ec3ff"] as const;
interface Spark { x: number; y: number; vx: number; vy: number; age: number; lane: 0 | 1 }
const burst = (x: number, y: number, width: number, lane: 0 | 1): Spark[] =>
  Array.from({ length: 9 }, () => ({ x: x + (Math.random() - 0.5) * width * 0.7, y, vx: (Math.random() - 0.5) * 220, vy: -90 - Math.random() * 160, age: 0, lane }));

export default function Karaoke({ setup, ended, done }: GameProps) {
  const say = useSay("karaoke"), game = useMemo(() => G.create(setup), [setup]);
  const duo = (setup.pair ?? setup.guests.slice(0, 2).map((g) => g.id)).flatMap((id) => setup.guests.find((g) => g.id === id) ?? []);
  const [phase, setPhase] = useState<Phase>("ask"), [combo, setCombo] = useState(0), [cheer, setCheer] = useState<{ n: number; hit: G.Hit | null }[]>([{ n: 0, hit: null }, { n: 0, hit: null }]), [result, setResult] = useState<GameResult | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null), run = useRef<G.SongRun>(G.start(game)), begun = useRef(0), stop = useRef<(() => void) | null>(null);
  const sparks = useRef<Spark[]>([]), glow = useRef([0, 0]), over = useRef<(r: GameResult) => void>(() => {});
  useEffect(() => {
    over.current = (r) => { setResult(r); setPhase("end"); };
  });
  useEffect(() => () => stop.current?.(), []);

  useEffect(() => {
    const el = canvas.current!, g = el.getContext("2d")!, still = calm();
    let raf = 0, last = clock(), w = 0, h = 0;
    const size = () => {
      const r = stage.current!.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      if (!r.width || !r.height) return;
      [w, h] = [r.width, r.height];
      el.width = w * dpr;
      el.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const watch = new ResizeObserver(size);
    watch.observe(stage.current!);
    size();
    const frame = () => {
      const now = clock();
      const dt = Math.min(0.05, (now - last) / 1000), playing = phase === "play", time = playing ? (now - begun.current) / 1000 : -1;
      last = now;
      if (playing) {
        const swept = G.sweep(game, run.current, time);
        if (swept !== run.current) { run.current = swept; setCombo(0); }
        if (time >= game.length) {
          stop.current?.();
          audio.playCrowdRoar(0.5);
          return over.current(G.score(game, run.current, setup));
        }
      }
      paint(time, dt);
      raf = requestAnimationFrame(frame);
    };
    const paint = (time: number, dt: number) => {
      const beat = 60 / game.bpm, bar = beat * 4, chorus = time >= 0 && game.chorus.includes(Math.floor(time / bar)), pulse = still || time < 0 ? 0 : 1 - ((time / beat) % 1);
      const line = h - 118, laneW = Math.min(170, w * 0.3), mid = [w / 2 - laneW * 0.62, w / 2 + laneW * 0.62], horizon = 34;
      g.fillStyle = "#170f24";
      g.fillRect(0, 0, w, h);
      // Dois canhões de luz: dormem no verso, abrem no refrão.
      for (const [i, x] of [w * 0.12, w * 0.88].entries()) {
        const sway = still ? 0 : Math.sin(time * 0.9 + i * 2) * w * 0.05, spread = chorus ? 0.2 : 0.1;
        const beam = g.createLinearGradient(0, 0, 0, h);
        beam.addColorStop(0, `${COLOR[i]}${chorus ? "55" : "26"}`);
        beam.addColorStop(1, `${COLOR[i]}00`);
        g.fillStyle = beam;
        g.beginPath();
        g.moveTo(x - 10, 0);
        g.lineTo(x + 10, 0);
        g.lineTo(w / 2 + (i ? -1 : 1) * w * 0.05 + sway + w * spread, h);
        g.lineTo(w / 2 + (i ? -1 : 1) * w * 0.05 + sway - w * spread, h);
        g.fill();
      }
      for (const lane of [0, 1] as const) {
        const x = mid[lane];
        glow.current[lane] = Math.max(0, glow.current[lane] - dt * 4);
        const track = g.createLinearGradient(0, horizon, 0, line);
        track.addColorStop(0, "#ffffff05");
        track.addColorStop(1, `${COLOR[lane]}${glow.current[lane] > 0 ? "4d" : "2b"}`);
        g.fillStyle = track;
        g.fillRect(x - laneW / 2, horizon, laneW, line - horizon + 22);
        g.lineWidth = 4 + glow.current[lane] * 6 + pulse * 1.5;
        g.strokeStyle = COLOR[lane];
        g.beginPath();
        g.moveTo(x - laneW / 2, line);
        g.lineTo(x + laneW / 2, line);
        g.stroke();
      }
      if (time >= -game.lead) {
        game.notes.forEach((n, i) => {
          const mark = run.current.marks[i], away = (n.at - Math.max(0, time)) / game.lead;
          if (mark === "perfect" || mark === "good" || away > 1 || away < -0.12) return;
          const y = line - away * (line - horizon), size = 0.72 + 0.28 * (1 - Math.max(0, away)), nw = laneW * 0.78 * size, nh = 22 * size;
          g.globalAlpha = mark === "miss" ? 0.25 : Math.min(1, (1 - away) * 5);
          g.fillStyle = COLOR[n.lane];
          g.beginPath();
          g.roundRect(mid[n.lane] - nw / 2, y - nh / 2, nw, nh, nh / 2);
          g.fill();
          g.fillStyle = "#170f24";
          g.fillRect(mid[n.lane] - nw * 0.12, y - 2, nw * 0.24, 4);
          g.globalAlpha = 1;
        });
      }
      sparks.current = sparks.current.filter((s) => (s.age += dt) < 0.5);
      for (const s of sparks.current) {
        g.globalAlpha = 1 - s.age * 2;
        g.fillStyle = COLOR[s.lane];
        g.fillRect(s.x + s.vx * s.age, s.y + s.vy * s.age + 400 * s.age * s.age, 5, 5);
      }
      g.globalAlpha = 1;
      if (time >= 0) {
        g.fillStyle = "#ffffff1f";
        g.fillRect(0, 0, w, 5);
        g.fillStyle = "#f4be50";
        g.fillRect(0, 0, w * Math.min(1, time / game.length), 5);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); };
  }, [phase, game, setup]);

  function begin() {
    run.current = G.start(game);
    begun.current = clock();
    stop.current = audio.playSong(game, clock);
    setPhase("play");
  }
  function sing(lane: 0 | 1) {
    if (phase !== "play" || isHeld()) return;
    const next = G.press(game, run.current, lane, (clock() - begun.current) / 1000);
    run.current = next.run;
    setCombo(next.run.combo);
    if (!next.hit) return;
    glow.current[lane] = 1;
    navigator.vibrate?.(12);
    setCheer((c) => c.map((x, i) => (i === lane ? { n: x.n + 1, hit: next.hit } : x)));
    const box = stage.current?.getBoundingClientRect();
    if (box && next.hit === "perfect" && !calm()) {
      const laneW = Math.min(170, box.width * 0.3), x = box.width / 2 + (lane ? 1 : -1) * laneW * 0.62;
      sparks.current.push(...burst(x, box.height - 118, laneW, lane));
    }
  }
  function keys(e: KeyboardEvent) {
    const key = e.key.toLowerCase(), lane = key === "f" || key === "arrowleft" ? 0 : key === "j" || key === "arrowright" ? 1 : null;
    if (lane === null || phase !== "play") return;
    e.preventDefault();
    if (!e.repeat) sing(lane);
  }
  return (
    <Frame id="karaoke" phase={phase} level={game.level} begin={begin} result={result} ended={ended} done={done} onKeyDown={keys}
      foot={<><p className="og-kit-score"><b>{combo}</b>{say("streak")}</p><p>{say("keys")}</p></>}>
      <div className="og-karaoke-stage" ref={stage}>
        <canvas ref={canvas} aria-hidden="true" />
        {duo.map((g, i) => (
          <button key={g.id} type="button" data-lane={i} tabIndex={phase === "play" ? 0 : -1} aria-disabled={phase !== "play"} aria-label={say("sing", { nick: g.nick })}
            // Vale a hora em que o dedo encosta, e os dois polegares ao mesmo tempo.
            onPointerDown={(e) => { if (e.button === 0) sing(i as 0 | 1); }} onClick={(e) => { if (e.detail === 0) sing(i as 0 | 1); }}>
            {cheer[i].hit && <em key={cheer[i].n} data-hit={cheer[i].hit}>{say(cheer[i].hit!)}</em>}
            <span><Face guest={g} /><b>{g.nick}<kbd aria-hidden="true">{i ? "J" : "F"}</kbd></b></span>
          </button>
        ))}
      </div>
    </Frame>
  );
}
