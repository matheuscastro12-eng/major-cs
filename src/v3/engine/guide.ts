// Orientação a um jogador no meio do round: avança, segura ou apoia. Quem se comunica bem e tem cabeça obedece antes; quem
// se posiciona bem aguenta mais tempo parado. Não dá força: o que muda é onde ele está e quando.
import type { GuideDuty, LiveMatchState, LiveUnit, MatchTopic, PlayerAttributes, UnitGuide } from '../types.ts';
import { attributeEdge } from './roleplay.ts';
import type { Situation } from './roleplay.ts';

export const GUIDE_DUTIES: readonly GuideDuty[] = ['AVANCA', 'SEGURA', 'APOIA'];
/** O duelo que cada orientação procura. */
const SEEKS: Record<GuideDuty, Situation> = { AVANCA: 'OPEN', SEGURA: 'HOLD', APOIA: 'TRADE' };
/** O treino da semana que ensaiou aquilo. */
const DRILLS: Record<GuideDuty, readonly MatchTopic[]> = {
  AVANCA: ['OPENING', 'EXECUTE', 'ANTI_ECO'], SEGURA: ['SITE_A', 'SITE_B', 'POSTPLANT'], APOIA: ['TRADES', 'RETAKE'],
};
const [POSITION, COMMS, MENTAL] = [2, 5, 8];
const USUAL = 78;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pair = (a: PlayerAttributes | undefined, i: number, j: number) => (a ? (a[i] + a[j]) / 2 : USUAL);

export const isDrilled = (m: Pick<LiveMatchState, 'board'>, duty: GuideDuty): boolean => !!m.board?.focus && DRILLS[duty].includes(m.board.focus.topic);

export interface GuideRead {
  /** Segundos até ele cumprir, e por quantos cumpre. */
  react: number;
  lasts: number;
  /** Quanto os atributos dele ajudam ou atrapalham no duelo que a orientação procura, em pontos de chance. */
  fit: number;
  drilled: boolean;
}
/** O que esperar dele com esta orientação. O botão mostra isto, e a partida cumpre isto. */
export function readGuide(m: Pick<LiveMatchState, 'board'>, u: Pick<LiveUnit, 'attributes'>, duty: GuideDuty): GuideRead {
  const drilled = isDrilled(m, duty);
  const react = clamp(1.8 + (USUAL - pair(u.attributes, COMMS, MENTAL)) / 10, 0.4, 4) * (drilled ? 0.5 : 1);
  const lasts = duty === 'SEGURA' ? clamp(14 + (pair(u.attributes, POSITION, MENTAL) - USUAL) * 0.4, 7, 22) : 12;
  return { react: Math.round(react * 10) / 10, lasts: Math.round(lasts), fit: Math.round(attributeEdge(u.attributes, SEEKS[duty]) * 25), drilled };
}

export const guideOf = (m: LiveMatchState, unitId: string): UnitGuide | undefined => m.guides?.find((g) => g.unitId === unitId && g.round === m.round);
/** A orientação que ele cumpre neste instante. Correr da C4 vem antes de tudo. */
export function guideNow(m: LiveMatchState, u: LiveUnit): GuideDuty | null {
  const g = guideOf(m, u.id);
  return g && !g.over && u.alive && !u.fleeing && m.roundElapsedSec >= g.starts ? g.duty : null;
}

export type GuideBlocker = 'CLOSED' | 'BOMB' | 'ALONE';
export function guideBlocker(m: LiveMatchState, u: LiveUnit, duty: GuideDuty): GuideBlocker | null {
  if (m.finished || m.roundPhase === 'ended' || m.solo || !u.alive || u.side !== m.userSide || u.fleeing || m.defuserId === u.id) return 'CLOSED';
  // Quem leva a C4 parado perde o round no relógio.
  if (duty === 'SEGURA' && u.hasC4) return 'BOMB';
  return duty === 'APOIA' && !m.units.some((o) => o !== u && o.alive && o.side === u.side) ? 'ALONE' : null;
}
