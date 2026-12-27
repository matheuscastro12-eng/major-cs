// Quem é quem: as pistas caem e a mesa aponta.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import * as audio from "../../../../audio/soundEngine";
import * as G from "../../../../engine/career/offgame/games/quem";
import type { GameProps, GameResult } from "../../../../engine/career/offgame/games/types";
import { td, useI18n } from "../../../../i18n";
import type { TranslationKey } from "../../../../i18n";
import { countryName } from "../../../../i18n/country";
import { ROLE } from "../../roles";
import { Face, Frame } from "../kit";
import { clock, later, useSay } from "../kitText";
import type { Phase } from "../kit";
import "./quem.css";

/** Tempo de ler a pista que resolve antes de o ponto começar a cair. */
const GRACE = 1.4;
const REVEAL_MS = 1500;

export default function Quem({ setup, ended, done }: GameProps) {
  const say = useSay("quem"), { t } = useI18n(), game = useMemo(() => G.create(setup), [setup]);
  const [phase, setPhase] = useState<Phase>("ask"), [at, setAt] = useState(0), [shown, setShown] = useState(1), [answers, setAnswers] = useState<G.GuessAnswer[]>([]), [result, setResult] = useState<GameResult | null>(null);
  const round = game.rounds[at], answer = answers[at], bar = useRef<HTMLElement>(null), since = useRef(0), sent = useRef(-1);

  const reply = (who: string | null) => {
    if (phase !== "play" || !round || sent.current === at) return;
    sent.current = at;
    const sure = round.clues.findIndex((c) => c.fits.length === 1) + 1;
    const waited = (clock() - since.current) / 1000 - GRACE + Math.max(0, shown - sure) * game.gap;
    const next = [...answers, { who, shown, late: shown < sure ? 0 : Math.min(1, Math.max(0, waited / game.gap)) }];
    const right = who === round.who;
    audio.playCallTurn(right ? "good" : "bad");
    navigator.vibrate?.(right ? 30 : [20, 40, 20]);
    setAnswers(next);
    later(() => {
      if (at + 1 < game.rounds.length) {
        setAt(at + 1);
        setShown(1);
      } else {
        setResult(G.score(game, next));
        setPhase("end");
      }
    }, REVEAL_MS);
  };
  const replyRef = useRef(reply);
  useEffect(() => {
    replyRef.current = reply;
  });
  // Uma pista a cada volta do relógio. Depois da última, sobra uma volta para responder.
  useEffect(() => {
    if (phase !== "play" || answer) return;
    since.current = clock();
    const last = shown >= round.clues.length, wait = last ? game.gap + GRACE : game.gap;
    let raf = requestAnimationFrame(function tick() {
      const left = 1 - (clock() - since.current) / 1000 / wait;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0, left)})`;
      if (left > 0) raf = requestAnimationFrame(tick);
      else if (last) replyRef.current(null);
      else { audio.playUiTick(); setShown((n) => n + 1); }
    });
    return () => cancelAnimationFrame(raf);
  }, [phase, answer, shown, round, game]);

  const clueText = ({ kind, value }: G.Clue) => {
    const role = () => { const r = ROLE[value as keyof typeof ROLE]; return r ? (r.includes(".") ? t(r as TranslationKey) : r) : td(String(value)); };
    return say(`clue.${kind}`, { value: kind === "NATION" || kind === "NOT_NATION" ? countryName(String(value)) : kind === "ROLE" || kind === "NOT_ROLE" ? role() : value });
  };
  function keys(e: KeyboardEvent) {
    const guest = setup.guests[Number(e.key) - 1];
    if (!guest || e.repeat || phase !== "play") return;
    e.preventDefault();
    reply(guest.id);
  }
  const clues = phase === "play" ? round.clues.slice(0, answer ? round.clues.length : shown) : [],
    // No fácil, quem as pistas de antes já tiraram apaga. A de agora ainda é para ler.
    fits = clues.at(-2)?.fits;
  const right = answers.filter((a, i) => a.who === game.rounds[i].who).length, who = setup.guests.find((g) => g.id === round?.who);
  return (
    <Frame id="quem" phase={phase} level={game.level} begin={() => { audio.playUiTick(); setPhase("play"); }} result={result} ended={ended} done={done} onKeyDown={keys}
      foot={<><p className="og-kit-score"><b>{right}/{game.rounds.length}</b>{say("right")}</p><p>{say("keys", { n: setup.guests.length })}</p></>}>
      <div className="og-quem-board">
        {phase !== "play" ? <p className="og-quem-cue">{phase === "ask" ? say("ask") : say("over")}</p> : (
          <>
            <p className="og-quem-round">{say("round", { n: at + 1, total: game.rounds.length })}</p>
            <ol key={at} aria-live="polite">{clues.map((c) => <li key={c.kind + c.value}>{clueText(c)}</li>)}</ol>
            {answer && <p className="og-quem-verdict" data-right={answer.who === round.who || undefined} role="status">{say(answer.who === round.who ? "yes" : answer.who ? "no" : "late", { nick: who?.nick ?? "" })}</p>}
          </>
        )}
      </div>
      <ul className="og-quem-table" style={{ "--n": setup.guests.length } as CSSProperties} data-many={setup.guests.length > 5 || undefined}>
        {setup.guests.map((g, i) => (
          <li key={g.id}>
            <button type="button" aria-disabled={phase !== "play" || !!answer} data-out={(phase === "play" && game.level === 0 && fits && !fits.includes(g.id)) || undefined}
              data-who={(answer && g.id === round.who) || undefined} data-wrong={(answer?.who === g.id && g.id !== round.who) || undefined} onClick={() => reply(g.id)}>
              <Face guest={g} />
              <b><kbd aria-hidden="true">{i + 1}</kbd>{g.nick}</b>
            </button>
          </li>
        ))}
      </ul>
      {phase === "play" && !answer && <div className="og-kit-clock" aria-hidden="true"><i ref={bar} /></div>}
    </Frame>
  );
}
