import type { HighlightKind, LiveMatchState } from '../types.ts';
import { HIGHLIGHT_WEIGHT, INTERMISSION_SECONDS } from './liveMatch.ts';

/** O lance que decide um round: quem, quando e contra quem. A câmera chega antes dele e o tempo desacelera. */
export interface Climax {
  round: number;
  /** Segundo do round em que acontece. */
  t: number;
  /** Quem faz o lance. */
  unitId: string;
  /** Quem cai. null = bomba desarmada, sem tiro. */
  victimId: string | null;
  /** É do time de quem está jogando. */
  mine: boolean;
  /** MAP: o abate que fecha o mapa. DEFUSE: a bomba desarmada no fio. */
  kind: HighlightKind | 'MAP' | 'DEFUSE';
  kills: number;
  headshot: boolean;
  /** Quantos ele tinha pela frente, no clutch. */
  against?: number;
}

/** Segundos desde o começo do round, contando o intervalo depois dele. É o relógio da engine e do replay. */
export const roundSeconds = (m: LiveMatchState): number =>
  m.roundElapsedSec + (m.roundPhase === 'ended' && !m.finished ? INTERMISSION_SECONDS - m.intermissionSec : 0);

/** Bomba desarmada com isto ou menos no relógio é no fio. */
export const NINJA_SECONDS = 5;

/**
 * O lance de um round que acabou de fechar, ou null. No round comum ninguém vira herói: câmera lenta toda hora é só
 * partida lenta. `ended` é o primeiro estado com o round encerrado.
 */
export function climaxOf(ended: LiveMatchState): Climax | null {
  const { roundKills, userSide, units } = ended;
  const sideOf = (id: string) => units.find((u) => u.id === id)?.side;
  const last = roundKills[roundKills.length - 1];
  const reason = ended.roundLog[ended.roundLog.length - 1]?.reason;
  const found: Climax[] = [];
  for (const h of ended.highlights) {
    if (h.round !== ended.round) continue;
    const kill = h.kills[h.kills.length - 1];
    const mine = h.side === userSide;
    // Três abates espalhados pelo round não são um lance: vale quando o terceiro acaba com ele.
    if (h.kind === '3K' && !(mine && reason === 'ELIMINACAO' && kill?.victimId === last?.victimId)) continue;
    // O quarto abate do rival já dói na velocidade normal.
    if (h.kind === '4K' && !mine) continue;
    if (kill) found.push({ round: ended.round, t: kill.t, unitId: h.playerId, victimId: kill.victimId, mine, kind: h.kind, kills: h.kills.length, headshot: kill.headshot, ...(h.kind === 'CLUTCH' && ended.clutch && { against: ended.clutch.against }) });
  }
  found.sort((a, b) => HIGHLIGHT_WEIGHT[b.kind as HighlightKind] - HIGHLIGHT_WEIGHT[a.kind as HighlightKind]);
  if (found.length) return found[0];
  const killsOf = (id: string) => roundKills.filter((k) => k.killerId === id).length;
  const { defuserId } = ended;
  if (reason === 'DEFUSE' && defuserId && (ended.finished || ended.c4TimerSec <= NINJA_SECONDS)) {
    return { round: ended.round, t: ended.roundElapsedSec, unitId: defuserId, victimId: null, mine: userSide === 'CT', kind: 'DEFUSE', kills: killsOf(defuserId), headshot: false };
  }
  if (ended.finished && reason === 'ELIMINACAO' && last) {
    return { round: ended.round, t: last.t, unitId: last.killerId, victimId: last.victimId, mine: sideOf(last.killerId) === userSide, kind: 'MAP', kills: killsOf(last.killerId), headshot: last.headshot };
  }
  return null;
}

/** Segundos de jogo antes e depois do lance que passam devagar. */
const SLOW_BEFORE = 0.55;
const SLOW_AFTER = 0.45;
/** Jogo por segundo de tela no meio do lance, em qualquer velocidade escolhida. */
export const SLOW_RATE = 0.32;
/** Antes disto a câmera ainda passeia; daqui em diante é de quem vai decidir. */
export const SPOT_BEFORE = 2.2;
export const SPOT_AFTER = 0.7;

/** Segundos de jogo por segundo de tela no instante `t` do round. Sem lance por perto, a velocidade escolhida. */
export function rateAt(climax: Climax | null, t: number, speed: number): number {
  if (!climax?.victimId) return speed;
  const d = t - climax.t;
  return d >= -SLOW_BEFORE && d <= SLOW_AFTER ? SLOW_RATE : speed;
}

/** A tela é de quem decide o round neste instante. */
export const inSpotlight = (climax: Climax | null, t: number): climax is Climax =>
  climax !== null && t >= climax.t - SPOT_BEFORE && t <= climax.t + SPOT_AFTER;
