// Noite de jogos: memória com a cara do elenco.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as G from "../../../../engine/career/offgame/games/jogos";
import type { GameProps, GameResult } from "../../../../engine/career/offgame/games/types";
import { Face, Frame } from "../kit";
import { clock, later, useSay } from "../kitText";
import type { Phase } from "../kit";
import "./jogos.css";

/** Um traço por objeto, na ordem de PROPS. */
const DRAW = [
  "M7 18a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17 8.6 4.7 4.7 0 0 1 17 18ZM4 21.5h11M18 21.5h2",
  "M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.4 3.4M15.6 15.6 19 19M19 5l-3.4 3.4M8.4 15.6 5 19M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z",
  "M3 7h18v12H3ZM6 10h7v3H6ZM16 10h2M16 13h2M6 16h12M8 7V4h5v3",
  "M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 14v4M8 21h8M9.5 18h5",
  "M4 14v-2a8 8 0 0 1 16 0v2M3 14h4v6H3ZM17 14h4v6h-4ZM19 20c0 2-2 2.5-5 2.5",
  "M7 8h10v14H7ZM9 8V2M10 11h4v3h-4ZM10 17h1M13 17h1M10 19.5h1M13 19.5h1",
  "M3 15a9 9 0 0 1 18 0v2H3ZM9 6.8V17M3 17v2h7M14 11h4",
  "M8 3 4 6v7l2 1v7h12v-7l2-1V6l-4-3c0 3-1.5 4.5-4 4.5S8 6 8 3ZM12 7.5V21M8 15h1.5M14.5 15H16",
];

export default function Jogos({ setup, ended, done }: GameProps) {
  const say = useSay("jogos"), game = useMemo(() => G.create(setup), [setup]);
  const [phase, setPhase] = useState<Phase>("ask"), [run, setRun] = useState(G.deal), [peek, setPeek] = useState(false), [result, setResult] = useState<GameResult | null>(null), [told, tell] = useState("");
  const grid = useRef<HTMLDivElement>(null), bar = useRef<HTMLElement>(null), begun = useRef(0), live = useRef(run);
  const nick = (key: string) => setup.guests.find((g) => g.id === key)?.nick;
  useEffect(() => {
    live.current = run;
  });

  // A mesa abre por uns segundos e vira. Só aí o relógio corre.
  useEffect(() => {
    if (phase !== "play") return;
    let raf = 0;
    const hide = later(() => {
      setPeek(false);
      audio.playSmokePop(0.5);
      begun.current = clock();
      const tick = () => {
        // Mesa fechada: o resultado já está dado, falta só a pausa de ver o último par.
        if (G.isDone(game, live.current)) return;
        const gone = (clock() - begun.current) / 1000;
        if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0, 1 - gone / game.limit)})`;
        if (gone >= game.limit) return finish(live.current, game.limit);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, game.peek * 1000);
    const finish = (r: G.MemoryRun, seconds: number) => { setResult(G.score(game, r, seconds)); setPhase("end"); };
    return () => { hide(); cancelAnimationFrame(raf); };
  }, [phase, game]);
  // O par errado fica à mostra o tempo de guardar na cabeça.
  useEffect(() => {
    if (run.open.length < 2) return;
    return later(() => setRun(G.cover), 850);
  }, [run]);

  function begin() {
    setPeek(true);
    setPhase("play");
    audio.playUiTick();
  }
  function turn(i: number) {
    if (phase !== "play" || peek) return;
    // Quem já decorou não espera: a próxima carta recolhe as duas erradas.
    const from = G.cover(run), next = G.flip(game, from, i);
    if (next === from) return;
    setRun(next);
    const matched = next.found.length > from.found.length;
    if (matched) audio.playCallTurn("good");
    else audio.playUiTick();
    navigator.vibrate?.(matched ? 30 : 10);
    tell(matched ? say("match", { name: nick(game.cards[i].key) ?? say(`obj.${game.cards[i].key.slice(4)}`) }) : label(i, true));
    if (G.isDone(game, next)) {
      setResult(G.score(game, next, (clock() - begun.current) / 1000));
      later(() => setPhase("end"), 700);
    }
  }
  const label = (i: number, up: boolean) => {
    const c = game.cards[i], what = c.face === "OBJETO" ? say(`obj.${c.key.slice(4)}`) : nick(c.key);
    return up ? say("card", { n: i + 1, what: what ?? "" }) : say("covered", { n: i + 1 });
  };
  function keys(e: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: "up", ArrowDown: "down" }[e.key];
    if (!step || phase !== "play" || !grid.current) return;
    e.preventDefault();
    const all = [...grid.current.querySelectorAll("button")], cols = getComputedStyle(grid.current).gridTemplateColumns.split(" ").length;
    const at = all.indexOf(document.activeElement as HTMLButtonElement), by = step === "up" ? -cols : step === "down" ? cols : (step as number);
    all[at < 0 ? 0 : (at + by + all.length) % all.length].focus();
  }
  return (
    <Frame id="jogos" phase={phase} level={game.level} begin={begin} result={result} ended={ended} done={done} onKeyDown={keys}
      foot={<><p className="og-kit-score"><b>{run.found.length}/{game.pairs}</b>{say("pairs")}</p><p>{say(peek ? "look" : "keys")}</p></>}>
      <div className="og-jogos-grid" ref={grid} style={{ "--count": game.cards.length } as CSSProperties} data-count={game.cards.length}>
        {game.cards.map((c, i) => {
          const found = run.found.includes(c.key), up = peek || found || run.open.includes(i) || phase === "end", guest = setup.guests.find((g) => g.id === c.key);
          return (
            <button key={i} type="button" data-up={up || undefined} data-found={found || undefined} data-wrong={(run.open.length === 2 && run.open.includes(i)) || undefined}
              aria-disabled={phase !== "play" || found} aria-label={label(i, up)} onClick={() => turn(i)}>
              <span className="og-jogos-back" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3v5M12 16v5M3 12h5M16 12h5M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z" /></svg></span>
              <span className="og-jogos-front" data-face={c.face} aria-hidden="true">
                {c.face === "OBJETO" ? <svg viewBox="0 0 24 24"><path d={DRAW[Number(c.key.slice(4))]} /></svg> : c.face === "ROSTO" && guest ? <Face guest={guest} /> : null}
                {c.face === "NOME" && <strong>{guest?.nick}</strong>}
                {c.face === "ROSTO" && game.level === 0 && <b>{guest?.nick}</b>}
              </span>
            </button>
          );
        })}
      </div>
      <div className="og-kit-clock" aria-hidden="true"><i ref={bar} /></div>
      <p className="og-jogos-told" role="status">{told}</p>
    </Frame>
  );
}
