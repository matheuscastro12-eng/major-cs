// Quem ouve a chamada, e quando sai. Treino, comunicação, o IGL vivo, a cabeça e o duelo em que ele está decidem; o sorteio é fixo
// pelo round e pelo jogador, sem mexer no da partida.
import type { CallMood, LiveMatchState, LiveQuickCall, LiveUnit } from '../types.ts';
import { drillKey, isBookCall } from './callBook.ts';
import { hashSeed } from './career.ts';
import * as exact from './exact.ts';

const [COMMS, MENTAL] = [5, 8];
/** Atributo de quem não tem ficha, e o domínio do time que não passa pelo treino da carreira. */
const USUAL = 78;
const NEUTRAL = 50;
/** Domínio de uma chamada que a carreira nunca ensaiou. */
export const UNDRILLED = 25;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** As do livro sempre passam por aqui. As quatro de sempre, só com o treino da carreira: sem ele, valem como valiam. */
export const mustObey = (m: Pick<LiveMatchState, 'board'>, call: LiveQuickCall): boolean => isBookCall(call) || !!m.board?.drills;
export const drillOf = (m: Pick<LiveMatchState, 'board' | 'userSide'>, side: LiveMatchState['userSide'], call: LiveQuickCall): number =>
  (m.board?.drills && side === m.userSide ? m.board.drills[drillKey(side, call)] ?? UNDRILLED : NEUTRAL);

export interface Listener { comms: number; mental: number; tilt: number; star: boolean; /** O que a química soma à clareza, de -6 a 6. */ bond?: number }
export interface Room { drill: number; igl: number; morale: number; pressure: number }
/** Segundos até sair, a chance de não ouvir na primeira, e a de achar que sabe mais. A aba de treino e a partida usam a mesma conta. */
export function obeyOdds({ comms, mental, tilt, star, bond = 0 }: Listener, { drill, igl, morale, pressure }: Room): { delay: number; deaf: number; stubborn: number } {
  const clarity = drill * 0.5 + comms * 0.22 + igl * 0.16 + mental * 0.12 + bond - Math.max(0, -tilt) * 0.15 - Math.max(0, 50 - morale) * 0.15 - pressure;
  return {
    delay: clamp((92 - clarity) / 12, 0.4, 5.5),
    deaf: clamp((58 - clarity) / 60, 0, 0.35),
    stubborn: star ? clamp((0.3 - drill / 250) * (mental < 80 ? 1 : 0.5) + Math.max(0, -tilt) / 300, 0, 0.35) : 0,
  };
}

/** Segundos a mais de quem não ouviu na primeira e recebe de novo. */
const AGAIN_SEC = 6;
/** Quem puxa a chamada já sabe dela: sai nesta parte do tempo, e não tem como não ouvir. */
export const CALLER_PACE = 0.4;
/** Atraso a partir do qual a tela diz que ele está atrasado. */
const LATE_SEC = 3;
const NOISE = { ALTA: 3, MAXIMA: 6 } as const;

function oddsOf(m: LiveMatchState, u: LiveUnit, call: LiveQuickCall): ReturnType<typeof obeyOdds> {
  const team = m.units.filter((o) => o.side === u.side);
  const igl = team.find((o) => o.role === 'IGL');
  const mine = u.side === m.userSide;
  const noise = m.venueContext?.pressure;
  return obeyOdds(
    { comms: u.attributes?.[COMMS] ?? USUAL, mental: u.attributes?.[MENTAL] ?? USUAL, tilt: u.tilt ?? 0, star: u.role !== 'IGL' && !u.hasC4 && call !== 'SAVE' && team.every((o) => o === u || o.skill < u.skill), bond: mine ? m.teamwork?.hear?.[u.id] : 0 },
    { drill: drillOf(m, u.side, call), igl: igl?.alive ? igl.attributes?.[COMMS] ?? USUAL : 35, morale: mine ? m.userMorale : 60, pressure: noise === 'MAXIMA' || noise === 'ALTA' ? NOISE[noise] : 0 },
  );
}

/** Chance de não cumprir a partir da qual a tela avisa o nome. */
const DOUBT = 0.2;
/** O que esperar antes de chamar: os segundos até o time sair, na média, e quem tende a não ouvir ou a fazer o dele. */
export function heedOf(m: LiveMatchState, side: LiveMatchState['userSide'], call: LiveQuickCall): { sec: number; doubt: string[] } {
  if (!mustObey(m, call)) return { sec: 0, doubt: [] };
  const team = m.units.filter((u) => u.alive && u.side === side).map((u) => ({ u, igl: u.role === 'IGL', odds: oddsOf(m, u, call) }));
  return {
    sec: Math.round(team.reduce((sum, { igl, odds }) => sum + odds.delay * (igl ? CALLER_PACE : 1), 0) / Math.max(1, team.length)),
    doubt: team.filter(({ igl, odds }) => odds.stubborn + (igl ? 0 : odds.deaf) >= DOUBT).map(({ u }) => u.nick),
  };
}

export function obey(m: LiveMatchState, u: LiveUnit, call: LiveQuickCall, key: string, fighting: boolean): { mood: CallMood; starts: number } {
  const roll = (what: string) => (hashSeed(`${m.id}-${key}-${u.id}-${what}`) % 1000) / 1000;
  const igl = m.units.find((o) => o.side === u.side && o.role === 'IGL'), odds = oddsOf(m, u, call);
  const now = m.roundElapsedSec;
  if (roll('teima') < odds.stubborn) return { mood: 'STUBBORN', starts: now };
  const delay = odds.delay * (0.6 + roll('tempo') * 0.8) * (u === igl ? CALLER_PACE : 1);
  if (fighting) return { mood: 'DUEL', starts: now + delay };
  if (u !== igl && roll('ouvido') < odds.deaf) return { mood: 'DEAF', starts: now + delay + AGAIN_SEC };
  return { mood: delay >= LATE_SEC ? 'LATE' : 'NOW', starts: now + delay };
}

/** Quanto o outro lado já conhece esta chamada: cada vez que ela saiu pesa, e os rounds sem ela apagam. */
export function heatOf(m: LiveMatchState, side: LiveMatchState['userSide'], call: LiveQuickCall, site: 'A' | 'B' | null): number {
  const seen = (m.calls ?? []).filter((c) => c.round < m.round && c.side === side && c.call === call && c.site === site && !c.rehearsed).reduce((sum, c) => sum + exact.pow(0.6, m.round - c.round - 1), 0);
  return clamp((seen - 0.5) / 1.5, 0, 1);
}
