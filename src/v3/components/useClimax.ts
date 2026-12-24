import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RefObject } from "react";
import type { HighlightClip, LiveMatchState } from "../types";
import * as audio from "../audio/soundEngine";
import { inSpotlight, rateAt, roundSeconds } from "../engine/climax";
import type { Climax } from "../engine/climax";
import { climaxAhead } from "../engine/highlightReel";
import { climaxSoon } from "../engine/lookAhead";
import { INTERMISSION_SECONDS } from "../engine/liveMatch";
import { buildClimaxClip } from "../engine/render3d/broadcast";

/** Segundos de jogo entre o fim do round e o replay do lance: dá para ler por que o round acabou assim. */
const ENCORE_AFTER = 1.6;
/** Tela parada no último lance do mapa, em ms, antes do replay ou do resumo. */
const OUTRO_MS = 2600;
/** Do começo da vinheta até ela cobrir a tela inteira. É aí que a cena troca. */
export const WIPE_COVER_MS = 260;

const keyOf = (c: Climax | null) => (c ? `${c.round}:${c.t}:${c.unitId}` : null);
const isStill = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * O lance que decide o round, do lado da tela: quando as laterais saem, quando o título entra, quando o replay começa e
 * quando o resumo do mapa pode aparecer.
 */
export function useClimax({ m, reel, off, flat, watching, still, auto, replay, rungRef, onReplay }: {
  m: LiveMatchState;
  reel: boolean;
  /** Contra gente, pulando rounds ou na entrada dos times não há lance para esperar. */
  off: boolean;
  /** Sem cena 3D: o título continua, a câmera lenta e o replay não. */
  flat: boolean;
  /** Quem está na tela. null = a câmera é da transmissão, que vai até ele sozinha. */
  watching: string | null;
  /** A partida está parada esperando alguém. */
  still: boolean;
  /** Replay ligado nas opções. */
  auto: boolean;
  replay: HighlightClip | null;
  /** O abate cujo estalo a cena já tocou, na hora exata em que ele caiu na tela. */
  rungRef: RefObject<{ round: number; t: number } | null>;
  onReplay: (clip: HighlightClip) => void;
}) {
  // Em 4x a pessoa está com pressa.
  const found = off || m.speed >= 4 ? null : reel ? climaxAhead(m) : climaxSoon(m),
    key = keyOf(found),
    at = roundSeconds(m),
    ended = m.roundPhase === "ended";
  const [struck, hit] = useState<string | null>(null),
    [titled, untitle] = useState<string | null>(null),
    [replayed, seen] = useState<string | null>(null),
    [wipe, sweep] = useState(0),
    // O resumo do mapa espera o último lance terminar na tela. "cut" = ele já está pronto atrás da vinheta.
    [over, close] = useState<false | "fade" | "cut">(m.finished && "fade");
  const happened = !!found && (struck === key || at >= found.t),
    lit = found && !flat && (watching === null || watching === found.unitId) ? found : null,
    slow = !!lit && !replay && rateAt(lit, at, m.speed) !== m.speed,
    due = !!found?.mine && auto && !flat && replayed !== key && ended,
    encore = !!replay?.outside,
    // Do lance até o replay a tela não volta ao normal no meio.
    cine = encore || (!!lit && !still && !replay && (inSpotlight(lit, at) || (happened && due)));

  // Com a vinheta já na tela a pessoa ainda pode pular o round.
  const cut = useEffectEvent((clip: HighlightClip) => {
    if (off || m.round !== clip.round) return;
    seen(key);
    untitle(key);
    onReplay(clip);
  });
  const start = useEffectEvent(() => {
    const clip = found && buildClimaxClip(m, found);
    if (!clip) return seen(key);
    if (isStill()) return cut(clip);
    sweep((n) => n + 1);
    audio.playWipe();
    window.setTimeout(() => cut(clip), WIPE_COVER_MS);
  });
  const now = due && !replay && !m.finished && INTERMISSION_SECONDS - m.intermissionSec >= ENCORE_AFTER;
  useEffect(() => {
    if (!now) return;
    const id = window.setTimeout(() => start());
    return () => window.clearTimeout(id);
  }, [now]);
  const last = m.finished && !over && !replay;
  useEffect(() => {
    if (!last) return;
    const id = window.setTimeout(() => (due ? start() : close("fade")), due || replayed !== key || !key ? OUTRO_MS : 300);
    return () => window.clearTimeout(id);
  }, [last, due, replayed, key]);

  const muffled = (slow && !happened) || encore;
  useEffect(() => {
    audio.setMuffled(muffled);
    if (muffled) audio.playSlowIn();
    return () => audio.setMuffled(false);
  }, [muffled]);

  // Silêncio antes do lance, para a torcida explodir nele.
  const tense = cine && !happened && !encore;
  useEffect(() => {
    audio.setArenaHush(tense);
    return () => audio.setArenaHush(false);
  }, [tense]);

  const going = useRef(false);
  return {
    lit, cine, wipe, over, encore,
    feat: found?.mine && happened && titled !== key && !replay ? found : null,
    /** O instante exato do lance, contado pela cena. */
    strike: () => {
      if (!lit) return;
      rungRef.current = lit;
      hit(key);
      audio.setMuffled(false);
      if (lit.victimId) audio.playClimax(lit.headshot);
    },
    clearTitle: () => untitle(key),
    /** Sai do replay pela mesma vinheta por onde entrou: de volta ao jogo ou, no fim do mapa, já no resumo. */
    leave: (back: () => void) => {
      // A cena avisa a cada quadro depois do fim do clipe.
      if (going.current) return;
      const done = () => {
        if (m.finished) close("cut");
        back();
      };
      if (isStill()) return done();
      going.current = true;
      sweep((n) => n + 1);
      audio.playWipe();
      window.setTimeout(() => {
        going.current = false;
        done();
      }, WIPE_COVER_MS);
    },
    /** O mapa acabou sem passar na tela: o resumo entra direto. */
    closeNow: () => close("fade"),
  };
}
