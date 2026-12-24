// Quem é cada jogador: jeito, ambição, o que o tira do sério e como ele está com o técnico.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { ATTR, clamp } from '../../career.ts';
import { getDepth, hash01, pct, withDepth } from '../depth/state.ts';
import { getPersonalityTraits } from '../depth/scouting.ts';
import type { FmCareerState } from '../types.ts';
import type { Ambition, Nerve, Person, Temper } from './types.ts';

type Traits = Pick<RealPlayer, 'id' | 'age' | 'role' | 'overall' | 'potential' | 'attributes'>;
const best = <K extends string>(scores: Record<K, number>): K => (Object.keys(scores) as K[]).reduce((a, b) => (scores[b] > scores[a] ? b : a));

/** O mesmo jogador é a mesma pessoa em qualquer clube e em qualquer save. A idade muda o jeito com o tempo. */
export function personOf(p: Traits): Person {
  const { tiltResilience, workEthic } = getPersonalityTraits(p.id);
  const luck = (topic: string, size: number) => hash01(`${p.id}-${topic}`) * size;
  const temper = best<Temper>({
    LIDER: (p.role === 'IGL' ? 34 : 0) + (p.attributes[ATTR.LIDERANCA] - 74) * 1.1 + (p.age >= 25 ? 8 : -12) + luck('lider', 16),
    CASCUDO: clamp(p.age - 26, -3, 7) * 5 + 15 + luck('cascudo', 22),
    ESTRELA: clamp(p.overall - 81, -6, 12) * 3.4 + (p.age >= 20 && p.age <= 30 ? 10 : -6) + luck('estrela', 20),
    PRODIGIO: (p.age <= 19 ? 34 : p.age <= 21 ? 14 : -60) + clamp(p.potential - p.overall, 0, 14) + luck('prodigio', 12),
    CALADO: 14 + (78 - p.attributes[ATTR.COMUNICACAO]) * 0.9 + luck('calado', 28),
    ESQUENTADO: 12 + (50 - tiltResilience) * 0.8 + luck('esquentado', 24),
    METODICO: 10 + (workEthic - 50) * 0.8 + luck('metodico', 24),
    GOZADOR: 9 + luck('gozador', 34),
  });
  const ambition = best<Ambition>({
    TITULO: (p.overall >= 84 ? 26 : 12) + (p.age >= 27 ? 8 : 0) + luck('titulo', 30),
    CONTRATO: 12 + (p.age >= 24 && p.age <= 30 ? 8 : 0) + luck('contrato', 34),
    PROTAGONISTA: (temper === 'ESTRELA' ? 26 : 8) + (p.role === 'AWP' || p.role === 'ENTRY' ? 6 : 0) + luck('protagonista', 30),
    CHAMADA: p.role === 'IGL' ? 34 + luck('chamada', 20) : p.attributes[ATTR.LIDERANCA] >= 76 ? 14 + luck('chamada', 26) : 0,
    CASA: (p.age >= 30 ? 20 : 6) + luck('casa', 30),
    EVOLUIR: (p.age <= 20 ? 34 : p.age <= 22 ? 18 : -40) + luck('evoluir', 24),
  });
  const nerve = best<Nerve>({
    BANCO: (p.age <= 22 ? 16 : 8) + luck('banco', 34),
    COBRANCA: (temper === 'ESTRELA' || temper === 'CALADO' || temper === 'PRODIGIO' ? 18 : 6) + luck('cobranca', 32),
    PALAVRA: (temper === 'CASCUDO' || temper === 'METODICO' ? 20 : 8) + luck('palavra', 32),
    INTERFERENCIA: (p.role === 'IGL' ? 24 : temper === 'ESTRELA' ? 10 : 0) + luck('interferencia', 30),
    DERROTA: (temper === 'ESQUENTADO' ? 24 : 6) + luck('derrota', 30),
    CANSACO: (p.age >= 28 ? 14 : 2) + (temper === 'GOZADOR' ? 12 : 0) + luck('cansaco', 32),
  });
  return { temper, ambition, nerve };
}

/** Faísca entre dois jeitos, 0..1. Independe do entrosamento: tem dupla que joga bem e não se aguenta. */
const CLASH: readonly (readonly [Temper, Temper, number])[] = [
  ['ESTRELA', 'LIDER', 0.5], ['ESTRELA', 'ESTRELA', 0.55], ['ESQUENTADO', 'METODICO', 0.55], ['ESQUENTADO', 'ESQUENTADO', 0.6], ['ESQUENTADO', 'ESTRELA', 0.5],
  ['CASCUDO', 'PRODIGIO', 0.45], ['CASCUDO', 'GOZADOR', 0.4], ['METODICO', 'GOZADOR', 0.5], ['ESQUENTADO', 'PRODIGIO', 0.45], ['LIDER', 'ESQUENTADO', 0.4],
];
export function frictionOf(a: Traits, b: Traits): number {
  const [x, y] = [personOf(a).temper, personOf(b).temper];
  const base = CLASH.find(([m, n]) => (m === x && n === y) || (m === y && n === x))?.[2] ?? 0.2;
  return clamp(base + hash01([a.id, b.id].sort().join('~')) * 0.5, 0, 1);
}

// ─── Relação com o técnico ───────────────────────────────────────────────────

/** 0..100. Todo mundo começa perto do meio: a relação é o que o técnico fez dela. */
export const bondOf = (state: FmCareerState, playerId: string): number => getDepth(state).bonds[playerId] ?? 46 + Math.round(hash01(`${playerId}-tecnico`) * 12);

/** Muda a relação com vários de uma vez. Quem não está no elenco fica de fora. */
export function shiftBonds(state: FmCareerState, change: Record<string, number>): FmCareerState {
  const ids = Object.keys(change).filter((id) => change[id]);
  if (!ids.length) return state;
  return withDepth(state, { bonds: { ...getDepth(state).bonds, ...Object.fromEntries(ids.map((id) => [id, Math.round(pct(bondOf(state, id) + change[id]))])) } });
}

export type BondLevel = 'FECHADO' | 'BEM' | 'NEUTRO' | 'FRIO' | 'ROMPIDO';
export const bondLevel = (bond: number): BondLevel => (bond >= 78 ? 'FECHADO' : bond >= 60 ? 'BEM' : bond >= 42 ? 'NEUTRO' : bond >= 25 ? 'FRIO' : 'ROMPIDO');
/** Quem está fechado com o técnico pede até 10% menos para renovar; quem rompeu, até 10% mais. */
export const bondAsk = (state: FmCareerState, playerId: string): number => ((50 - bondOf(state, playerId)) / 50) * 0.1;
