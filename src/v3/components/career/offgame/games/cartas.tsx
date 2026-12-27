// Cartas na mesa: ler o gesto de cada colega e decidir se acredita. Ninguém ganha nem perde nada.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as G from "../../../../engine/career/offgame/games/cartas";
import type { GameProps, GameResult } from "../../../../engine/career/offgame/games/types";
import { Face, Frame } from "../kit";
import { clock, later, useSay } from "../kitText";
import type { Phase } from "../kit";
import "./cartas.css";

const SHOW_MS = 1250;
const FIGURE: Record<number, string> = { 11: "J", 12: "Q", 13: "K" };
const DRAW: Record<G.Tell, string> = {
  olhaCarta: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12ZM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z",
  bateDedo: "M9 21v-7L5.5 12l1.5-2 4 1V4a1.6 1.6 0 0 1 3.2 0v6l4.8 1.4V16L17 21M16 2l1.500-1M18 5h2",
  ri: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM8 10h.5M15.500 10h.5M7.500 14c1 4 8 4 9 0Z",
  ajeitaFone: "M4 14v-2a8 8 0 0 1 16 0v2M3 14h4v6H3ZM17 14h4v6h-4Z",
  falaRapido: "M3 5h13v9H9l-4 4v-4H3ZM19 7h2M19 11h3M19 15h2",
  olhaLado: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12ZM17 10v4M20 21l3-3-3-3M15 21h8",
  respira: "M3 9h11a3 3 0 1 0-3-3M3 13h16a3 3 0 1 1-3 3M3 17h7a2 2 0 1 1-2 2",
  encosta: "M6 3v11h11M6 14l-2 7M17 14l2 7M10 4l1 7h5",
  giraFicha: "M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14ZM12 9v6M3 12a9 9 0 0 1 3-7M6 2v3H3M21 12a9 9 0 0 1-3 7M18 22v-3h3",
  cruzaBraco: "M3 9l10 7 5-2M21 9l-10 7-5-2M3 9v6l4 4M21 9v6l-4 4",
};
const TellMark = ({ tell }: { tell: G.Tell }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={DRAW[tell]} /></svg>;

export default function Cartas({ setup, ended, done }: GameProps) {
  const say = useSay("cartas"), game = useMemo(() => G.create(setup), [setup]);
  const [phase, setPhase] = useState<Phase>("ask"), [open, setOpen] = useState(true), [calls, setCalls] = useState<G.Call[]>([]), [at, setAt] = useState(0), [result, setResult] = useState<GameResult | null>(null);
  const bar = useRef<HTMLElement>(null), sent = useRef(-1), table = useRef<HTMLDivElement>(null);
  const seats = game.open.map((o) => setup.guests.find((g) => g.id === o.who)!), turn = game.turns[at], answered = calls.length > at, live = phase === "play" && !open;
  const right = calls.filter((c, i) => G.isRight(game.turns[i], c)).length;

  const reply = (call: G.Call) => {
    if (!live || sent.current === at) return;
    sent.current = at;
    const next = [...calls, call], good = G.isRight(turn, call);
    audio.playCallTurn(good ? "good" : "bad");
    navigator.vibrate?.(good ? 25 : [20, 40, 20]);
    setCalls(next);
    later(() => {
      if (at + 1 < game.turns.length) return setAt(at + 1);
      setResult(G.score(game, next, setup));
      setPhase("end");
    }, SHOW_MS);
  };
  const replyRef = useRef(reply);
  useEffect(() => {
    replyRef.current = reply;
  });
  useEffect(() => {
    if (!live || answered) return;
    const from = clock();
    let raf = requestAnimationFrame(function tick() {
      const left = 1 - (clock() - from) / 1000 / game.think;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0, left)})`;
      if (left <= 0) return replyRef.current(null);
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [live, answered, at, game]);
  useEffect(() => {
    if (phase === "play") table.current?.querySelector<HTMLButtonElement>(".og-cartas-go")?.focus({ preventScroll: true });
  }, [phase]);
  // O botão que abriu a mesa some: sem devolver o foco ao palco, as setas não chegam aqui.
  useEffect(() => {
    if (!open) table.current?.parentElement?.focus({ preventScroll: true });
  }, [open]);

  function keys(e: KeyboardEvent) {
    if (!live || e.repeat) return;
    const call = e.key === "ArrowLeft" ? true : e.key === "ArrowRight" ? false : null;
    if (call === null) return;
    e.preventDefault();
    reply(call);
  }
  return (
    <Frame id="cartas" phase={phase} level={game.level} begin={() => { audio.playUiTick(); setPhase("play"); }} result={result} ended={ended} done={done} onKeyDown={keys}
      foot={open ? <p>{say("study")}</p> : <><p className="og-kit-score"><b>{right}/{game.turns.length}</b>{say("read")}</p><p>{say("keys")}</p></>}>
      <div className="og-cartas-table" ref={table} style={{ "--n": seats.length } as CSSProperties}>
        <ul>
          {seats.map((g, i) => {
            const mine = live && turn.who === g.id, hand = phase === "play" && open ? game.open[i] : mine ? turn : null, up = open || answered;
            return (
              <li key={g.id} data-turn={mine || undefined} data-idle={(live && !mine) || undefined}>
                <Face guest={g} />
                <b>{g.nick}</b>
                {hand ? (
                  <>
                    <span className="og-cartas-card" data-up={up || undefined} data-bluff={hand.bluff || undefined}>{up ? FIGURE[hand.card] ?? hand.card : ""}</span>
                    <span className="og-cartas-tell" key={at}><TellMark tell={hand.tell} />{say(`tell.${hand.tell}`)}</span>
                  </>
                ) : (
                  <>
                    <span className="og-cartas-card" />
                    {live && game.notes && <span className="og-cartas-tell" data-note><TellMark tell={game.open[i].tell} />{say("note")}</span>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {phase === "play" && (open ? (
          <div className="og-cartas-ask">
            <p>{say("open", { line: game.line })}</p>
            <button type="button" className="og-cartas-go" onClick={(e) => { if (e.detail < 2) { audio.playUiTick(); setOpen(false); } }}>{say("hide")}</button>
          </div>
        ) : (
          <div className="og-cartas-ask">
            <p role="status">{answered ? say(turn.bluff ? "wasBluff" : "wasTrue", { nick: seats.find((g) => g.id === turn.who)!.nick }) : say("claim", { nick: seats.find((g) => g.id === turn.who)!.nick, line: game.line })}</p>
            <div>
              <button type="button" aria-disabled={answered} data-pick={(answered && calls[at] === true && (G.isRight(turn, true) ? "right" : "wrong")) || undefined} onClick={() => reply(true)}><kbd aria-hidden="true">←</kbd>{say("believe")}</button>
              <button type="button" aria-disabled={answered} data-pick={(answered && calls[at] === false && (G.isRight(turn, false) ? "right" : "wrong")) || undefined} onClick={() => reply(false)}>{say("doubt")}<kbd aria-hidden="true">→</kbd></button>
            </div>
          </div>
        ))}
      </div>
      {live && !answered && <div className="og-kit-clock" aria-hidden="true"><i ref={bar} /></div>}
    </Frame>
  );
}
