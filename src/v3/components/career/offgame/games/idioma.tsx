import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as G from "../../../../engine/career/offgame/games/idioma";
import type { GameGuest, GameProps, GameResult } from "../../../../engine/career/offgame/games/types";
import { useI18n } from "../../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../../i18n";
import { PlayerJerseyPortrait } from "../../../PlayerJerseyPortrait";
import "./idioma.css";

/** Quanto cada palavra fica na tela, e a pausa depois de cada resposta, em ms. */
const SHOW = 1700, REST = 850;
const LINE = ["#83bbff", "#f4be50", "#69dda9", "#c79bff", "#ff9d8f", "#e8eef7"];
/** Um desenho por palavra, num quadro de 32. */
const DRAW: Record<G.WordId, string> = {
  behind: "M12 6a4 4 0 1 0 .01 0M5 27c0-6 3-9 7-9s7 3 7 9M27 7v9a5 5 0 0 1-5 5M25 17l-4 4 4 4", left: "M27 16H6M14 7l-9 9 9 9", right: "M5 16h21M18 7l9 9-9 9",
  wait: "M10 17V8a2 2 0 0 1 4 0v7V5a2 2 0 0 1 4 0v10V7a2 2 0 0 1 4 0v12c0 6-3 9-8 9-4 0-6-3-9-9 1-2 3-2 5 1", go: "M6 6l10 10L6 26M16 6l10 10-10 10", help: "M16 4a12 12 0 1 0 .01 0M16 11a5 5 0 1 0 .01 0M7.500 7.500l5 5M24.500 7.500l-5 5M7.500 24.500l5-5M24.500 24.500l-5-5",
  bomb: "M5 11h22v15H5zM9 15h7v4H9zM21 15v.1M21 19v.1M21 23v.1M9 23h7M13 11c0-5 6-2 6-7", smoke: "M9 25a5 5 0 0 1-1-10 7 7 0 0 1 13-3 6 6 0 0 1 3 13zM12 18a3 3 0 0 1 5 1", window: "M6 5h20v22H6zM16 5v22M6 16h20",
  door: "M8 28V4h16v24M4 28h24M20 16v1", careful: "M16 4l13 23H3zM16 12v7M16 23v.1", together: "M11 7a4 4 0 1 0 .01 0M21 7a4 4 0 1 0 .01 0M4 27c0-6 3-8 7-8 2 0 4 1 5 3 1-2 3-3 5-3 4 0 7 2 7 8",
};
const Draw = ({ id }: { id: G.WordId }) => <svg viewBox="0 0 32 32" className="og-idioma-draw" aria-hidden="true"><path d={DRAW[id]} /></svg>;
const Word = ({ tongue, text }: { tongue: G.Tongue; text: string }) => <span lang={tongue} dir="auto">{text}</span>;
/** O nome da língua escrito nela mesma. */
function nameOf(tongue: G.Tongue): string {
  try {
    return new Intl.DisplayNames([tongue], { type: "language" }).of(tongue) ?? tongue;
  } catch {
    return tongue;
  }
}
/** A palavra dita na língua dela, se o aparelho tiver a voz. */
function speak(text: string, tongue: G.Tongue) {
  try {
    const synth = globalThis.speechSynthesis, voice = synth?.getVoices().find((v) => v.lang.toLowerCase().startsWith(tongue));
    if (!voice || audio.isMuted()) return;
    synth.cancel();
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice; line.lang = voice.lang; line.volume = audio.getVolume();
    synth.speak(line);
  } catch {
    // Voz é enfeite.
  }
}
function Face({ id, guests }: { id: string; guests: readonly GameGuest[] }) {
  const g = guests.find((q) => q.id === id);
  return g ? <PlayerJerseyPortrait nick={g.nick} playerId={g.id} displayClubId="free-agent" size="sm" /> : null;
}
type Phase = "ask" | "learn" | "link" | "call" | "end";
interface Drag { side: "left" | "right"; id: G.WordId; x: number; y: number; moved: boolean }

/** Segundos desde um instante do relógio da página. */
const since = (at: number) => (performance.now() - at) / 1000;
export default function Idioma({ setup, done }: GameProps) {
  const { t, locale } = useI18n(),
    say = (key: string, params?: TranslationParams) => t(`offgame.idioma.${key}` as TranslationKey, params);
  const ui = locale.split("-")[0];
  const deck = useMemo(() => G.create(setup, ui), [setup, ui]);
  const [phase, setPhase] = useState<Phase>("ask"), [mode, setMode] = useState<G.Mode>("one"), [card, setCard] = useState(0), [end, setEnd] = useState<{ result: GameResult; run: G.LessonRun } | null>(null);
  const [linked, setLinked] = useState<Partial<Record<G.WordId, "ok" | "taught">>>({}), [held, hold] = useState<Drag | null>(null), [miss, setMiss] = useState(0);
  const [turn, setTurn] = useState(0), [answer, setAnswer] = useState<{ pick: number; ok: boolean } | null>(null), [ready, setReady] = useState(false);
  const run = useRef<G.LessonRun>({ mode: "one", linked: 0, answers: [] }), root = useRef<HTMLDivElement>(null), wires = useRef<SVGSVGElement>(null), close = useRef<HTMLButtonElement>(null), opened = useRef(0), timer = useRef(0);
  const { guests } = setup, nick = guests.find((g) => g.id === deck.focus)?.nick ?? "", calls = deck.calls[mode], call = calls[turn], over = deck.words.every((w) => linked[w]);
  const bare = (id: G.WordId) => G.wordIn(deck.bare, id);
  /** O lado que explica: a palavra na outra língua e, se quem joga não a lê, a tradução embaixo. */
  const meaning = (id: G.WordId) => deck.mean === ui ? <b>{say(`w.${id}`)}</b> : <><b><Word tongue={deck.mean} text={G.wordIn(deck.mean, id)} /></b><small>{say(`w.${id}`)}</small></>;

  const start = (m: G.Mode) => { audio.playRoundStart(); run.current = { mode: m, linked: 0, answers: [] }; setMode(m); setPhase("learn"); };
  const nextCard = useCallback(() => { if (card + 1 < deck.words.length) setCard(card + 1); else setPhase("link"); }, [card, deck]);
  // Uma palavra por vez. Quem já guardou, passa.
  useEffect(() => {
    if (phase !== "learn") return;
    speak(G.wordIn(deck.bare, deck.words[card]), deck.bare);
    audio.playUiTick();
    const id = setTimeout(nextCard, SHOW);
    return () => clearTimeout(id);
  }, [phase, card, deck, nextCard]);
  // Acabou o tempo de ligar: o que falta é ensinado e a aula segue.
  useEffect(() => {
    if (phase !== "link" || over) return;
    const id = setTimeout(() => setLinked((l) => Object.fromEntries(deck.words.map((w) => [w, l[w] ?? "taught"]))), G.LINK_LIMIT * 1000);
    return () => clearTimeout(id);
  }, [phase, deck, over]);
  useEffect(() => {
    if (phase !== "link" || !over) return;
    const id = setTimeout(() => setPhase("call"), 1000);
    return () => clearTimeout(id);
  }, [phase, over]);
  const reply = useCallback((pick: number) => {
    const c = deck.calls[mode][turn];
    if (!c || run.current.answers.length > turn) return;
    const ok = pick === c.answer, spare = ok ? Math.max(0, 1 - since(opened.current) / c.window) : 0;
    run.current.answers.push({ ok, spare });
    setAnswer({ pick, ok });
    if (ok) audio.playKillDink(spare > 0.6); else audio.playCallTurn("bad");
    navigator.vibrate?.(ok ? 25 : [30, 30, 30]);
    timer.current = window.setTimeout(() => {
      setAnswer(null);
      if (turn + 1 < deck.calls[mode].length) { setTurn(turn + 1); return; }
      const result = G.score(deck, run.current);
      if (result.score > 0.7) audio.playCrowdRoar(0.6);
      setEnd({ result, run: run.current });
      setPhase("end");
    }, REST);
  }, [deck, mode, turn]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // "Valendo" fica um instante na tela antes da primeira call.
  useEffect(() => {
    if (phase !== "call" || ready) return;
    audio.playMapDecided();
    const id = setTimeout(() => setReady(true), 1100);
    return () => clearTimeout(id);
  }, [phase, ready]);
  useEffect(() => {
    if (phase !== "call" || !ready) return;
    const c = deck.calls[mode][turn];
    audio.playRadio();
    if (!c.heard) speak(c.words.map((w) => G.wordIn(deck.bare, w)).join(", "), deck.bare);
    opened.current = performance.now();
    const id = setTimeout(() => reply(-1), c.window * 1000);
    return () => clearTimeout(id);
  }, [phase, ready, turn, deck, mode, reply]);
  useEffect(() => {
    if (phase === "end") close.current?.focus({ preventScroll: true });
    else if (phase !== "ask" && !root.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true });
  }, [phase, turn, card]);

  const tie = (a: G.WordId, b: G.WordId) => {
    if (linked[a] || linked[b]) return;
    if (a === b) { run.current.linked++; audio.playWhiteboardClick(); speak(bare(a), deck.bare); setLinked((l) => ({ ...l, [a]: "ok" })); }
    // Errou: a palavra solta mostra o par certo na hora, e não conta como ligada.
    else { audio.playCallTurn("bad"); navigator.vibrate?.([30, 30]); setMiss((n) => n + 1); setLinked((l) => ({ ...l, [a]: "taught" })); }
  };
  const choose = (side: Drag["side"], id: G.WordId, at?: { x: number; y: number }) => {
    if (linked[id] || phase !== "link") return;
    if (held && held.side !== side) { hold(null); tie(side === "left" ? id : held.id, side === "left" ? held.id : id); return; }
    audio.playUiTick();
    const n = deck[side].indexOf(id);
    hold({ side, id, x: at?.x ?? (side === "left" ? 0 : 100), y: at?.y ?? ((n + 0.5) / deck.words.length) * 100, moved: false });
  };
  const spot = (e: PointerEvent) => {
    const r = wires.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };
  const release = (e: PointerEvent) => {
    if (!held?.moved) return;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-side]");
    if (over && over.dataset.side !== held.side) choose(over.dataset.side as Drag["side"], over.dataset.id as G.WordId);
    else hold(null);
  };
  const keys = (e: KeyboardEvent) => {
    const n = Number(/^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1] ?? 0) - 1;
    if (phase === "learn" && (e.key === " " || e.key === "Enter" || e.key === "ArrowRight")) { e.preventDefault(); nextCard(); }
    else if (phase === "ask" && (n === 0 || n === 1)) start(n ? "all" : "one");
    else if (phase === "call" && ready && call && n >= 0 && n < call.options.length) reply(n);
    // Primeiro o número da esquerda, depois o da direita.
    else if (phase === "link" && n >= 0 && n < deck.words.length) { const side = held?.side === "left" ? "right" : "left"; choose(side, deck[side][n]); }
    else if (e.key === "Escape" && held) { e.stopPropagation(); hold(null); }
  };
  const column = (side: Drag["side"]) => (
    <ul className={`og-idioma-${side}`}>
      {deck[side].map((id, i) => {
        const tied = linked[id], color = LINE[deck.words.indexOf(id)];
        return (
          <li key={id}>
            <button
              type="button" data-side={side} data-id={id} data-held={(held?.id === id && held.side === side) || undefined} data-tied={tied} aria-pressed={held?.id === id && held.side === side} aria-disabled={!!tied} style={{ "--line": color } as CSSProperties}
              onPointerDown={(e) => { e.currentTarget.releasePointerCapture?.(e.pointerId); choose(side, id, held ? undefined : spot(e)); }}
              onClick={(e) => { if (e.detail === 0) choose(side, id); }}
            >
              {side === "right" && <Draw id={id} />}
              <span>{side === "left" ? <b><Word tongue={deck.bare} text={bare(id)} /></b> : meaning(id)}</span>
              <kbd aria-hidden="true">{i + 1}</kbd>
            </button>
          </li>
        );
      })}
    </ul>
  );
  const y = (side: Drag["side"], id: G.WordId) => ((deck[side].indexOf(id) + 0.5) / deck.words.length) * 100;
  const good = end ? end.run.answers.filter((a) => a.ok).length : 0, total = calls.length;
  return (
    <div className="og-idioma" role="group" aria-label={say("title")} data-phase={phase} ref={root} tabIndex={-1} onKeyDown={keys}>
      <div className="og-idioma-stage" onPointerMove={(e) => { if (held && e.buttons) hold({ ...held, ...spot(e), moved: true }); }} onPointerUp={release} onPointerCancel={() => hold(null)}>
        {phase === "ask" ? (
          <div className="og-idioma-ask">
            <div className="og-idioma-pair"><Face id={deck.focus} guests={guests} /><p><b>{nick}</b><span lang={deck.other} dir="auto">{nameOf(deck.other)}</span></p><svg viewBox="0 0 60 24" aria-hidden="true"><path d="M4 12h52M12 4l-8 8 8 8M48 4l8 8-8 8" /></svg><p><b lang={deck.team} dir="auto">{nameOf(deck.team)}</b></p></div>
            <div className="og-idioma-modes">
              {(["one", "all"] as const).map((m, i) => (
                <button type="button" key={m} autoFocus={!i} onClick={() => start(m)}>
                  <span className="og-idioma-faces">{(m === "one" ? [deck.focus] : guests.map((g) => g.id)).map((id) => <Face key={id} id={id} guests={guests} />)}</span>
                  <strong>{say(m, m === "one" ? { nick } : undefined)}</strong>
                  <span>{say(`${m}Note`, m === "one" ? { nick } : undefined)}</span>
                </button>
              ))}
            </div>
          </div>
        ) : phase === "learn" ? (
          <button type="button" className="og-idioma-card" key={card} onClick={nextCard} aria-label={`${bare(deck.words[card])}: ${say(`w.${deck.words[card]}`)}. ${say("next")}`}>
            <Draw id={deck.words[card]} />
            <strong><Word tongue={deck.bare} text={bare(deck.words[card])} /></strong>
            <span>{meaning(deck.words[card])}</span>
            <u style={{ animationDuration: `${SHOW}ms` }} />
          </button>
        ) : phase === "link" ? (
          <>
            <u className="og-idioma-time" style={{ animationDuration: `${G.LINK_LIMIT}s` }} data-stop={over || undefined} />
            <div className="og-idioma-board" style={{ "--n": deck.words.length } as CSSProperties}>
              {column("left")}
              <svg ref={wires} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                {deck.words.map((id, i) => linked[id] && <path key={id} data-tied={linked[id]} stroke={LINE[i]} d={`M-1 ${y("left", id)}C40 ${y("left", id)} 60 ${y("right", id)} 101 ${y("right", id)}`} />)}
                {held && <path data-live stroke={LINE[deck.words.indexOf(held.id)]} d={`M${held.side === "left" ? -1 : 101} ${y(held.side, held.id)}L${held.moved ? held.x : held.side === "left" ? 12 : 88} ${held.moved ? held.y : y(held.side, held.id)}`} />}
              </svg>
              {column("right")}
            </div>
          </>
        ) : phase === "call" && !ready ? (
          <p className="og-idioma-live"><b>{say("live")}</b></p>
        ) : phase === "call" && call ? (
          <div className="og-idioma-call" key={turn}>
            <u className="og-idioma-time" style={{ animationDuration: `${call.window}s` }} data-stop={answer ? true : undefined} />
            <div className="og-idioma-radio" data-noise={call.heard ? true : undefined}>
              <Face id={call.by} guests={guests} />
              <p>
                <small>{guests.find((g) => g.id === call.by)?.nick}{call.heard && <em>{say("noise")}</em>}</small>
                <strong>{call.heard && !answer ? <Word tongue={deck.bare} text={call.heard} /> : call.words.map((w, i) => <span key={w}>{i > 0 && " + "}<Word tongue={deck.bare} text={bare(w)} /></span>)}</strong>
              </p>
            </div>
            <ul className="og-idioma-options">
              {call.options.map((o, i) => (
                <li key={o.join()}>
                  <button type="button" data-state={answer ? (i === call.answer ? "right" : i === answer.pick ? "wrong" : "off") : undefined} onPointerDown={(e) => { e.preventDefault(); reply(i); }} onClick={(e) => { if (e.detail === 0) reply(i); }}>
                    <span className="og-idioma-draws">{o.map((w) => <Draw key={w} id={w} />)}</span>
                    <span>{o.map((w) => <span key={w}>{meaning(w)}</span>)}</span>
                    <kbd aria-hidden="true">{i + 1}</kbd>
                  </button>
                </li>
              ))}
            </ul>
            <p className="og-idioma-verdict" role="status">{answer && <b data-ok={answer.ok || undefined}>{say(answer.ok ? "right" : answer.pick < 0 ? "late" : "wrong")}</b>}</p>
          </div>
        ) : end && (
          <div className="og-idioma-end">
            <Face id={deck.focus} guests={guests} />
            <ul>{deck.words.map((w, i) => { const failed = calls.some((c, n) => !end.run.answers[n]?.ok && c.words.includes(w)); return <li key={w} data-known={!failed || undefined} style={{ "--i": i } as CSSProperties}><Draw id={w} /><b><Word tongue={deck.bare} text={bare(w)} /></b><span>{say(`w.${w}`)}</span></li>; })}</ul>
          </div>
        )}
        {(phase === "learn" || phase === "call") && <ol className="og-idioma-steps" aria-hidden="true">{(phase === "learn" ? deck.words : calls).map((_, i) => <li key={i} data-state={phase === "learn" ? (i <= card ? "on" : undefined) : answer && i === turn ? (answer.ok ? "right" : "wrong") : i < turn ? "past" : i === turn && ready ? "on" : undefined} />)}</ol>}
      </div>
      <div className="og-idioma-foot">
        {phase === "ask" ? (
          <div><h2>{say("title")}</h2><p><b>{say("how")}</b></p><p>{say(deck.foreign ? "apart" : "near", { nick })}</p></div>
        ) : phase === "learn" ? (
          <><div><h2>{say("learn")}</h2></div><button type="button" className="og-idioma-next" onClick={nextCard}>{say("next")}</button></>
        ) : phase === "link" ? (
          <div><h2>{say("link")}</h2><p role="status" key={miss}>{miss && Object.values(linked).includes("taught") ? say("missed") : say("linkHow")}</p></div>
        ) : phase === "call" ? (
          <div><h2>{say("live")}</h2><p>{say("liveHow")}</p></div>
        ) : end && (
          <>
            <div>
              <h2>{say(end.result.score >= 0.82 ? "endGood" : end.result.score >= 0.6 ? "endMid" : "endBad")}</h2>
              {end.result.story && <p>{t(end.result.story.key as TranslationKey, end.result.story.params)}</p>}
              <dl><div><dt>{say("links")}</dt><dd>{say("score", { n: end.run.linked, total: deck.words.length })}</dd></div><div><dt>{say("calls")}</dt><dd>{say("score", { n: good, total })}</dd></div></dl>
            </div>
            <button type="button" className="og-idioma-go" ref={close} onClick={() => done(end.result)}>{say("close")}</button>
          </>
        )}
      </div>
    </div>
  );
}
