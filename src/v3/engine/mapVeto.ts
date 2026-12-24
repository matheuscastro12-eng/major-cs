// Veto contra a casa, igual em todo modo: quem está na mesa, a resposta do rival e a sugestão do assistente.
import type { MapId, VetoState } from '../types.ts';
import { applyVeto, currentVetoAction } from './career.ts';

/** Um lado da mesa. `mapWinrates` em pontos percentuais. */
export interface VetoSide {
  id: string;
  tag: string;
  mapWinrates: Record<MapId, number>;
}
export type VetoSides = Record<'us' | 'them', VetoSide>;

type Rates = Pick<VetoSide, 'mapWinrates'>;
const edge = (us: Rates, them: Rates, id: MapId): number => us.mapWinrates[id] - them.mapWinrates[id];

/** Pontos de força que o domínio do mapa dá ao nosso lado, na partida e na simulação. */
export const mapSkillEdge = (us: Rates, them: Rates, id: MapId): number => edge(us, them, id) / 10;

/** O nosso passo e, se for a vez dele, o do rival: tira o melhor mapa nosso e escolhe o melhor dele. */
export function answerVeto(veto: VetoState, mapId: MapId, us: Rates, them: Rates): VetoState {
  if (veto.completed || !veto.available.includes(mapId)) return veto;
  const next = applyVeto(veto, mapId);
  if (next.completed || next.nextTurn !== 'AI') return next;
  const sorted = [...next.available].sort((a, b) => edge(us, them, b) - edge(us, them, a));
  return applyVeto(next, currentVetoAction(next) === 'BAN' ? sorted[0] : sorted[sorted.length - 1]);
}

/** A marca que o técnico deixou em cada mapa. */
export type VetoMarks = Partial<Record<MapId, 'PICK' | 'CONFORTO' | 'NEUTRO' | 'PERMABAN'>>;

/**
 * O mapa que o assistente banaria ou escolheria agora. Primeiro as marcas do técnico: Permaban sai, Pick entra, Conforto
 * só sai quando não resta outro. Sem marca, fora o que mais favorece o rival e dentro o que mais nos favorece.
 */
export function adviseVeto(veto: VetoState, us: Rates, them: Rates, marks: VetoMarks = {}): MapId | null {
  const action = currentVetoAction(veto);
  if (!action) return null;
  const sorted = [...veto.available].sort((a, b) => edge(us, them, a) - edge(us, them, b));
  const kept = (id: MapId) => marks[id] === 'PICK' || marks[id] === 'CONFORTO';
  if (action === 'BAN') return sorted.find((id) => marks[id] === 'PERMABAN') ?? sorted.find((id) => !kept(id)) ?? sorted[0];
  const best = sorted.reverse();
  return best.find((id) => marks[id] === 'PICK') ?? best.find((id) => marks[id] === 'CONFORTO') ?? best.find((id) => marks[id] !== 'PERMABAN') ?? best[0];
}
