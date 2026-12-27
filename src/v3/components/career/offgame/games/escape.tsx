import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode, RefObject } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as G from "../../../../engine/career/offgame/games/escape";
import type { GameGuest, GameProps, GameResult } from "../../../../engine/career/offgame/games/types";
import { useI18n } from "../../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../../i18n";
import { PlayerJerseyPortrait } from "../../../PlayerJerseyPortrait";
import { clock as gameNow, isHeld, later, useEnded } from "../kitText";
import "./escape.css";

type Say = (key: string, params?: TranslationParams) => string;
/** O que toda tranca recebe. `helpRef` guarda o próximo passo certo, para quem pede ajuda. */
interface LockProps<K extends G.LockKind> {
  lock: Extract<G.Lock, { kind: K }>;
  say: Say;
  guests: GameGuest[];
  fail: () => void;
  solve: () => void;
  helpRef: RefObject<() => void>;
}
const TINT: Record<G.Color, string> = { red: "#ff5a4c", blue: "#4d9bff", yellow: "#f7cb45", green: "#46c98b", white: "#f4f7fc", purple: "#b583ff" };
/** Porta abrindo, em ms: dá para ver o que aconteceu sem segurar o relógio. */
const OPENING = 620;

const Face = ({ id, guests }: { id: string; guests: GameGuest[] }) => {
  const g = guests.find((q) => q.id === id);
  return g ? <PlayerJerseyPortrait nick={g.nick} playerId={g.id} displayClubId="free-agent" size="sm" /> : null;
};
interface Line { key: string; by: string; text: ReactNode; state?: "used" | "ok" | "wrong" | "fix" }
/** Quem está vendo, e o que grita. */
function Voices({ lines, guests }: { lines: Line[]; guests: GameGuest[] }) {
  return (
    <ul className="og-escape-voices">
      {lines.map((l) => (
        <li key={l.key} data-state={l.state}>
          <Face id={l.by} guests={guests} />
          <p><small>{guests.find((g) => g.id === l.by)?.nick}</small><span>{l.text}</span></p>
        </li>
      ))}
    </ul>
  );
}
function useHelp(helpRef: RefObject<() => void>, act: () => void) {
  useEffect(() => {
    helpRef.current = act;
  });
}
/** Balança a peça errada; a chave nova refaz a animação. */
function useShake() {
  const [bad, set] = useState<{ at: number; n: number } | null>(null);
  return { bad, shake: (at: number) => set((b) => ({ at, n: (b?.n ?? 0) + 1 })) };
}

function Wires({ lock, say, guests, fail, solve, helpRef }: LockProps<"wires">) {
  const [cut, setCut] = useState(0), done = lock.order.slice(0, cut), { bad, shake } = useShake();
  const snip = (c: G.Color) => {
    if (done.includes(c) || cut >= lock.order.length) return;
    if (lock.order[cut] !== c) { shake(lock.cables.indexOf(c)); fail(); return; }
    audio.playImpact(0.7);
    setCut(cut + 1);
    if (cut + 1 === lock.order.length) solve();
  };
  useHelp(helpRef, () => snip(lock.order[cut]));
  const chip = (c: G.Color) => <b className="og-escape-chip" style={{ "--tint": TINT[c] } as CSSProperties}>{say(`color.${c}`)}</b>;
  /** A frase vem do catálogo; as cores entram pintadas no lugar dos marcadores. */
  const phrase = (c: G.Clue) => say(`clue.${c.kind}`, c.b ? { a: "\u0001", b: "\u0002" } : { a: "\u0001" }).split(/([\u0001\u0002])/).map((part, i) => <span key={i}>{part === "\u0001" ? chip(c.a) : part === "\u0002" ? chip(c.b!) : part}</span>); // eslint-disable-line no-control-regex
  return (
    <>
      <Voices guests={guests} lines={lock.clues.map((c, i) => ({ key: `${i}`, by: c.by, text: phrase(c), state: [c.a, c.b].every((x) => !x || done.includes(x)) ? "used" : undefined }))} />
      <div className="og-escape-panel og-escape-wires" data-cols={lock.cables.length}>
        {lock.cables.map((c, i) => (
          <button type="button" key={c} data-n={i + 1} data-cut={done.includes(c) || undefined} aria-disabled={done.includes(c)} style={{ "--tint": TINT[c] } as CSSProperties} onClick={() => snip(c)}>
            <svg key={bad?.at === i ? bad.n : 0} data-bad={bad?.at === i || undefined} viewBox="0 0 60 200" preserveAspectRatio="none" aria-hidden="true">
              <path className="top" d={`M30 0C30 40 ${i % 2 ? 12 : 48} 50 ${i % 2 ? 16 : 44} 100`} />
              <path className="low" d={`M${i % 2 ? 16 : 44} 100C${i % 2 ? 20 : 40} 150 30 160 30 200`} />
            </svg>
            <span>{done.includes(c) ? done.indexOf(c) + 1 : say(`color.${c}`)}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Safe({ lock, say, guests, fail, solve, helpRef }: LockProps<"safe">) {
  const [dial, setDial] = useState([1, 1, 1]), [fixed, setFixed] = useState<number[]>([]), { bad, shake } = useShake(), over = useRef(false);
  const turn = (i: number, to: number) => {
    if (fixed.includes(i) || over.current) return;
    audio.playUiTick();
    setDial((d) => d.map((v, n) => (n === i ? ((to - 1 + lock.max) % lock.max) + 1 : v)));
  };
  const open = (d: number[]) => {
    if (over.current) return;
    if (d.some((v, i) => v !== lock.code[i])) { shake(0); fail(); return; }
    over.current = true;
    solve();
  };
  useHelp(helpRef, () => {
    const i = dial.findIndex((v, n) => v !== lock.code[n]);
    if (i < 0) { open(dial); return; }
    const next = dial.map((v, n) => (n === i ? lock.code[n] : v));
    setDial(next);
    setFixed((f) => [...f, i]);
    if (next.every((v, n) => v === lock.code[n])) open(next);
  });
  return (
    <>
      <Voices guests={guests} lines={lock.sums.map((s, i) => ({ key: `${i}`, by: s.by, text: <b className="og-escape-sum">{s.text}</b>, state: s.holds(dial) ? "ok" : undefined }))} />
      <div className="og-escape-panel og-escape-safe" key={bad?.n} data-bad={bad ? true : undefined}>
        <div>
          {dial.map((v, i) => {
            const name = "ABC"[i];
            return (
              <div key={name} data-fixed={fixed.includes(i) || undefined}>
                <b>{name}</b>
                <button type="button" tabIndex={-1} aria-label={say("up", { n: name })} onClick={() => turn(i, v + 1)}><svg viewBox="0 0 24 14" aria-hidden="true"><path d="M2 12L12 2l10 10" /></svg></button>
                <span
                  role="spinbutton" tabIndex={0} aria-label={name} aria-valuenow={v} aria-valuemin={1} aria-valuemax={lock.max} data-first={i === 0 || undefined}
                  onKeyDown={(e) => {
                    const n = Number(e.key);
                    if (e.key === "ArrowUp") turn(i, v + 1);
                    else if (e.key === "ArrowDown") turn(i, v - 1);
                    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") (e.currentTarget.parentElement![e.key === "ArrowLeft" ? "previousElementSibling" : "nextElementSibling"]?.querySelector("[role=spinbutton]") as HTMLElement | null)?.focus();
                    else if (n >= 1 && n <= lock.max) turn(i, n);
                    else if (e.key === "Enter") open(dial);
                    else return;
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                ><u key={v}>{v}</u></span>
                <button type="button" tabIndex={-1} aria-label={say("down", { n: name })} onClick={() => turn(i, v - 1)}><svg viewBox="0 0 24 14" aria-hidden="true"><path d="M2 2l10 10L22 2" /></svg></button>
              </div>
            );
          })}
        </div>
        <button type="button" className="og-escape-open" onClick={() => open(dial)}>{say("safeOpen")}</button>
      </div>
    </>
  );
}

function Lights({ lock, say, guests, solve, helpRef }: LockProps<"lights">) {
  const [on, setOn] = useState(lock.start);
  const press = (i: number) => {
    if (on.every(Boolean)) return;
    const next = G.pressLight(on, lock.size, i);
    audio.playUiTick();
    setOn(next);
    if (next.every(Boolean)) solve();
  };
  useHelp(helpRef, () => press(G.lightsLeft(on)[0]));
  return (
    <>
      <Voices guests={guests} lines={[{ key: "0", by: lock.by, text: say("lightsDo") }]} />
      <div className="og-escape-panel og-escape-grid og-escape-lights" data-cols={lock.size} style={{ "--cols": lock.size } as CSSProperties}>
        {on.map((v, i) => <button type="button" key={i} data-n={i + 1} data-on={v || undefined} aria-pressed={v} aria-label={say(v ? "lightOn" : "lightOff", { n: i + 1 })} onClick={() => press(i)}><span /></button>)}
      </div>
    </>
  );
}

const END = ["M32 32V-1", "M32 32H65", "M32 32V65", "M32 32H-1"];
function Pipes({ lock, say, guests, solve, helpRef }: LockProps<"pipes">) {
  const [tiles, setTiles] = useState(lock.tiles), [told, setTold] = useState<readonly number[]>([]), over = useRef(false), now = tiles.map((t) => ({ ...t, turn: t.turn % 4 }));
  const lit = G.flow(lock.size, now, lock.from), out = G.powered(lock.size, now, lock.from, lock.to);
  const spin = (by: ReadonlyMap<number, number>) => {
    if (over.current) return;
    audio.playUiTick();
    const next = tiles.map((t, n) => ({ ...t, turn: t.turn + (by.get(n) ?? 0) }));
    setTiles(next);
    if (G.powered(lock.size, next.map((t) => ({ ...t, turn: t.turn % 4 })), lock.from, lock.to)) { over.current = true; solve(); }
  };
  useHelp(helpRef, () => {
    // Três peças de uma vez, marcadas: uma só não vale os segundos que a ajuda custa.
    const off = tiles.flatMap((t, i) => (t.fit.length > 0 && !t.fit.includes(t.turn % 4) ? [i] : [])).slice(0, 3);
    setTold((was) => [...was, ...off]);
    spin(new Map(off.map((i) => [i, [1, 2, 3].find((n) => tiles[i].fit.includes((tiles[i].turn + n) % 4)) ?? 0])));
  });
  return (
    <>
      <Voices guests={guests} lines={[{ key: "0", by: lock.by, text: say("pipesDo") }]} />
      <div className="og-escape-panel og-escape-pipes" style={{ "--cols": lock.size } as CSSProperties}>
        <u className="in" style={{ gridRow: Math.floor(lock.from / lock.size) + 1 }} aria-hidden="true" />
        <div className="og-escape-grid" data-cols={lock.size}>
          {tiles.map((t, i) => (
            <button type="button" key={i} data-n={i < 9 ? i + 1 : undefined} data-lit={lit.has(i) || undefined} data-told={told.includes(i) || undefined} aria-label={say("pipe", { n: i + 1 })} onClick={() => spin(new Map([[i, 1]]))}>
              <svg viewBox="0 0 64 64" aria-hidden="true" style={{ transform: `rotate(${t.turn * 90}deg)` }}><path d={t.ends.map((e) => END[e]).join("")} /></svg>
            </button>
          ))}
        </div>
        <u className="out" data-lit={out || undefined} style={{ gridRow: Math.floor(lock.to / lock.size) + 1 }} aria-hidden="true" />
      </div>
    </>
  );
}

const SHAPE: Record<G.Sign["shape"], string> = { circle: "M32 7a25 25 0 1 0 .01 0z", square: "M9 9h46v46H9z", triangle: "M32 5L60 56H4z", diamond: "M32 3l27 29-27 29L5 32z" };
const MARK: Record<G.Sign["mark"], string> = { dot: "M32 31.9v.2", bar: "M25 32h14", cross: "M27 27l10 10M37 27L27 37" };
function Glyph({ sign }: { sign: G.Sign }) {
  // O centro do triângulo fica mais embaixo.
  const low = sign.shape === "triangle" ? 7 : 0;
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d={SHAPE[sign.shape]} fill={sign.fill === "full" ? "#f4f7fc" : sign.fill === "striped" ? "url(#og-escape-stripes)" : "none"} stroke="#f4f7fc" strokeWidth="4" strokeLinejoin="round" />
      <g transform={`translate(0 ${low})`}>
        <circle cx="32" cy="32" r="11.5" fill={sign.fill === "full" ? "#f4f7fc" : "#1b2736"} />
        <path d={MARK[sign.mark]} fill="none" stroke={sign.fill === "full" ? "#101c30" : "#f4be50"} strokeWidth={sign.mark === "dot" ? 11 : 5} strokeLinecap="round" />
      </g>
    </svg>
  );
}
function Calls({ lock, say, guests, fail, solve, helpRef }: LockProps<"calls">) {
  const [n, setN] = useState(0), round = lock.rounds[n], [heard, hear] = useState(0), [out, setOut] = useState<number[]>([]), [hit, setHit] = useState(false), { bad, shake } = useShake();
  useEffect(() => {
    const timers = round.calls.map((c, i) => later(() => { audio.playRadio(); hear(i + 1); }, c.at * 1000));
    return () => timers.forEach((drop) => drop());
  }, [round]);
  const next = useRef(() => {});
  useEffect(() => () => next.current(), []);
  const tap = (i: number) => {
    if (hit || out.includes(i)) return;
    if (i !== round.answer) { shake(i); setOut((o) => [...o, i]); fail(); return; }
    audio.playKillDink(false);
    setHit(true);
    if (n + 1 === lock.rounds.length) solve();
    else next.current = later(() => { setN(n + 1); hear(0); setOut([]); setHit(false); }, 380);
  };
  // Ajuda: metade das placas erradas apaga.
  useHelp(helpRef, () => setOut((o) => [...o, ...round.tiles.map((_, i) => i).filter((i) => i !== round.answer && !o.includes(i)).filter((_, i) => i % 2 === 0)]));
  const spoken = round.calls.slice(0, heard), text = (c: G.SignCall) => say(`${c.feature}.${c.value}`);
  return (
    <>
      <Voices guests={guests} lines={spoken.map((c, i): Line => ({
        key: `${n}-${i}`, by: c.by, text: c.fix ? <><em>{say("fix")}</em> {text(c)}</> : text(c),
        state: c.fix ? "fix" : spoken.some((o) => o.fix && o.feature === c.feature) ? "wrong" : undefined,
      }))} />
      <div className="og-escape-panel og-escape-grid og-escape-signs" data-cols={3} style={{ "--cols": 3 } as CSSProperties}>
        {round.tiles.map((s, i) => (
          <button type="button" key={`${n}-${i}-${bad?.at === i ? bad.n : 0}`} data-n={i + 1} data-out={out.includes(i) || undefined} data-hit={(hit && i === round.answer) || undefined} data-bad={(bad?.at === i && out.includes(i)) || undefined} aria-disabled={out.includes(i)}
            aria-label={[say(`shape.${s.shape}`), say(`fill.${s.fill}`), say(`mark.${s.mark}`)].join(". ")} onClick={() => tap(i)}><Glyph sign={s} /></button>
        ))}
        <p className="og-escape-rounds" aria-hidden="true">{lock.rounds.map((_, i) => <u key={i} data-on={i < n || (i === n && hit) || undefined} />)}</p>
      </div>
    </>
  );
}

const ICON: Record<G.LockKind, string> = {
  wires: "M8 4c0 12 8 8 8 20M16 4c0 12-8 8-8 20M24 4v24M8 24v4M16 24v4", safe: "M4 5h24v22H4zM16 11a5 5 0 1 0 .01 0zM16 11V8M8 27v2M24 27v2", lights: "M16 4a8 8 0 0 0-4 15v4h8v-4a8 8 0 0 0-4-15zM13 28h6",
  pipes: "M4 10h8v12h8V10h8", calls: "M5 5h9v9H5zM22.5 5a4.5 4.5 0 1 0 .01 0zM9.500 18l5 9h-10zM18 18h9v9h-9z",
};
const Mark = ({ kind }: { kind: G.LockKind }) => <svg viewBox="0 0 32 32" className="og-escape-icon" aria-hidden="true"><path d={ICON[kind]} /></svg>;

export default function Escape({ setup, ended, done }: GameProps) {
  const { t, formatNumber } = useI18n(),
    say: Say = (key, params) => t(`offgame.escape.${key}` as TranslationKey, params);
  const room = useMemo(() => G.create(setup), [setup]);
  const [phase, setPhase] = useState<"ask" | "play" | "end">("ask"), [door, setDoor] = useState(0), [lock, setLock] = useState<G.Lock | null>(null), [opening, setOpening] = useState(false),
    [left, setLeft] = useState(G.LIMIT), [cost, setCost] = useState<{ n: number; by: number } | null>(null), [end, setEnd] = useState<{ result: GameResult; run: G.EscapeRun } | null>(null);
  const clock = useRef(G.LIMIT), run = useRef<G.EscapeRun>({ solved: [], left: 0, errors: 0, hints: 0, stuck: null }), over = useRef(false), helpRef = useRef<() => void>(() => {}), body = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null), byKey = useRef(false), close = useRef<HTMLButtonElement>(null), wait = useRef(() => {}), since = useRef(0);
  const finish = (stuck: string | null) => {
    if (over.current) return;
    over.current = true;
    run.current.stuck = stuck;
    const result = G.score(room, run.current);
    if (stuck === null) audio.playCrowdRoar(0.7); else audio.playRoundEnd(false);
    setEnd({ result, run: { ...run.current } });
    setPhase("end");
  };
  const live = useRef({ finish, lock, opening });
  useEffect(() => {
    live.current = { finish, lock, opening };
  });
  useEffect(() => {
    if (phase !== "play") return;
    let last = performance.now(), beep = 0;
    const id = setInterval(() => {
      const now = performance.now(), dt = Math.min(0.3, (now - last) / 1000);
      last = now;
      // A porta já cedeu: esse instante não conta.
      if (live.current.opening || isHeld()) return;
      clock.current = Math.max(0, clock.current - dt);
      setLeft(clock.current);
      if (clock.current <= 10 && now - beep > audio.c4BeepIntervalSec(clock.current * 3) * 1000) { beep = now; audio.playC4Beep(clock.current * 3); }
      if (clock.current <= 0) live.current.finish(live.current.lock?.by ?? room.doors[run.current.solved.length]?.[0].by ?? "");
    }, 100);
    return () => clearInterval(id);
  }, [phase, room]);
  useEffect(() => () => wait.current(), []);
  useEffect(() => { since.current = gameNow(); }, [phase, door, lock]);
  useEnded(end?.result, ended);
  // O teclado continua de onde a tela está: a primeira peça da tranca nova já vem com o foco.
  useEffect(() => {
    if (phase === "play" && !opening) ((byKey.current && body.current?.querySelector<HTMLElement>("[data-first], [data-n]")) || root.current)?.focus({ preventScroll: true });
    if (phase === "end") close.current?.focus({ preventScroll: true });
  }, [phase, door, lock, opening]);

  const pay = (seconds: number) => {
    clock.current = Math.max(0, clock.current - seconds);
    setLeft(clock.current);
    setCost((c) => ({ n: (c?.n ?? 0) + 1, by: seconds }));
  };
  const fail = () => {
    if (over.current) return;
    run.current.errors++;
    audio.playCallTurn("bad");
    navigator.vibrate?.([30, 30, 30]);
    pay(G.ERROR_COST);
  };
  const solve = () => {
    if (over.current || !lock) return;
    run.current.solved.push({ kind: lock.kind, by: lock.by });
    audio.playMapDecided();
    navigator.vibrate?.(60);
    setOpening(true);
    const at = door + 1;
    if (at === G.DOORS) run.current.left = clock.current;
    wait.current = later(() => {
      setOpening(false);
      if (at === G.DOORS) { finish(null); return; }
      setDoor(at);
      setLock(null);
    }, OPENING);
  };
  const ask = () => {
    if (opening || over.current || !lock) return;
    run.current.hints++;
    audio.playRadio();
    pay(G.HINT_COST);
    helpRef.current();
  };
  const start = () => { audio.playRoundStart(); setLock(room.doors[0][0]); setPhase("play"); };
  const keys = (e: KeyboardEvent) => {
    byKey.current = true;
    if (phase !== "play" || opening) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1], here = document.activeElement as HTMLElement | null, grid = here?.closest<HTMLElement>("[data-cols]");
    if (digit) { const b = body.current?.querySelector<HTMLButtonElement>(`[data-n="${digit}"]`); b?.focus({ preventScroll: true }); b?.click(); return; }
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -Number(grid?.dataset.cols), ArrowDown: Number(grid?.dataset.cols) }[e.key];
    if (!by) return;
    if (!grid) { body.current?.querySelector<HTMLElement>("[data-first], [data-n]")?.focus({ preventScroll: true }); e.preventDefault(); return; }
    const all = [...grid.querySelectorAll<HTMLButtonElement>("button")];
    all[all.indexOf(here as HTMLButtonElement) + by]?.focus({ preventScroll: true });
    e.preventDefault();
  };
  const { guests } = setup, nick = (id: string) => guests.find((g) => g.id === id)?.nick ?? "";
  const shared = { say, guests, fail, solve, helpRef }, id = `${door}-${lock?.kind}`;
  const seconds = Math.ceil(left);
  return (
    <div className="og-escape" role="group" aria-label={say("title")} data-phase={phase} ref={root} tabIndex={-1} onKeyDown={keys} onPointerDown={() => { byKey.current = false; }}
      // O segundo toque de um duplo caía na tela nova, em cima de um cabo ou da ajuda, e custava segundos.
      onClickCapture={(e) => { if (e.detail > 1 && gameNow() - since.current < 400) e.stopPropagation(); }}>
      <div className="og-escape-stage" data-late={(phase === "play" && left <= 10) || undefined}>
        <svg width="0" height="0" aria-hidden="true"><pattern id="og-escape-stripes" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0h3.500v8H0z" fill="#f4f7fc" /></pattern></svg>
        {phase === "play" && (
          <div className="og-escape-top">
            <p className="og-escape-doors"><span>{say("door", { n: door + 1, total: G.DOORS })}</span>{room.doors.map((_, i) => <u key={i} data-on={i < door || (i === door && opening) || undefined} data-now={i === door || undefined} />)}</p>
            <p className="og-escape-clock"><span>{say("time")}</span><b role="timer">{seconds}</b>{cost && <s key={cost.n}>-{cost.by}</s>}</p>
          </div>
        )}
        <div className="og-escape-room" ref={body} data-opening={opening || undefined}>
          {phase === "ask" ? (
            <div className="og-escape-crew">
              <ul>{guests.map((g) => <li key={g.id}><Face id={g.id} guests={guests} /><b>{g.nick}</b></li>)}</ul>
              <p><b>{G.LIMIT}</b><span>{say("how")}</span></p>
            </div>
          ) : phase === "end" && end ? (
            <ol className="og-escape-exit">
              {room.doors.map((d, i) => {
                const s = end.run.solved[i], kind = s?.kind ?? (d.length === 1 ? d[0].kind : null);
                return <li key={i} data-open={s ? true : undefined} style={{ "--i": i } as CSSProperties}>{kind && <Mark kind={kind} />}{s ? <><Face id={s.by} guests={guests} /><b>{nick(s.by)}</b></> : <b>{i + 1}</b>}</li>;
              })}
            </ol>
          ) : lock ? (
            lock.kind === "wires" ? <Wires key={id} lock={lock} {...shared} /> : lock.kind === "safe" ? <Safe key={id} lock={lock} {...shared} /> : lock.kind === "lights" ? <Lights key={id} lock={lock} {...shared} />
              : lock.kind === "pipes" ? <Pipes key={id} lock={lock} {...shared} /> : <Calls key={id} lock={lock} {...shared} />
          ) : (
            <div className="og-escape-paths" data-cols={2}>
              {room.doors[door].map((l, i) => (
                <button type="button" key={l.kind} data-n={i + 1} onClick={() => { audio.playUiTick(); setLock(l); }}>
                  <Mark kind={l.kind} />
                  <strong>{say(l.kind)}</strong>
                  <Face id={l.by} guests={guests} />
                  <span>{nick(l.by) && say("pull", { nick: nick(l.by) })}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="og-escape-opened" role="status">{opening && <b>{say("open")}</b>}</p>
      </div>
      <div className="og-escape-foot">
        {phase === "ask" ? (
          <>
            <div><h2>{say("title")}</h2><p><b>{say("how")}</b> {say("rule")}</p><p>{say("costs", { error: G.ERROR_COST, hint: G.HINT_COST })}</p></div>
            <button type="button" className="og-escape-go" autoFocus onClick={start}>{say("start")}</button>
          </>
        ) : phase === "play" ? (
          <>
            <div><h2>{lock ? say(lock.kind) : say("choose")}</h2>{lock && <p>{say(`${lock.kind}Do`, lock.kind === "calls" ? { n: lock.rounds.length } : undefined)}</p>}</div>
            {lock && <button type="button" className="og-escape-hint" onClick={ask}>{say("hint")} <small>-{say("seconds", { n: G.HINT_COST })}</small></button>}
          </>
        ) : end && (
          <>
            <div>
              <h2>{end.run.solved.length === G.DOORS ? say("endOut") : say("endIn", { n: end.run.solved.length, total: G.DOORS })}</h2>
              {end.result.story && <p>{t(end.result.story.key as TranslationKey, end.result.story.params)}</p>}
              <dl><div><dt>{say("left")}</dt><dd>{say("seconds", { n: formatNumber(Math.round(end.run.left)) })}</dd></div><div><dt>{say("errors")}</dt><dd>{end.run.errors}</dd></div><div><dt>{say("hints")}</dt><dd>{end.run.hints}</dd></div></dl>
            </div>
            <button type="button" className="og-escape-go" ref={close} onClick={() => done()}>{say("close")}</button>
          </>
        )}
      </div>
    </div>
  );
}
