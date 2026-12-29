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

/** O passo do rival: tira o melhor mapa nosso ou escolhe o melhor dele. */
function rivalStep(veto: VetoState, us: Rates, them: Rates): VetoState {
  const sorted = [...veto.available].sort((a, b) => edge(us, them, b) - edge(us, them, a));
  return applyVeto(veto, currentVetoAction(veto) === 'BAN' ? sorted[0] : sorted[sorted.length - 1]);
}
/** A moeda deu o rival: ele abre a mesa. */
export const rivalOpens = (veto: VetoState, us: Rates, them: Rates): VetoState => rivalStep({ ...veto, nextTurn: 'AI' }, us, them);
/** Quem começou este veto foi o outro lado. */
export const rivalOpened = (veto: VetoState): boolean => veto.steps[0]?.by === 'CT';

/** O nosso passo e, se for a vez dele, o do rival. */
export function answerVeto(veto: VetoState, mapId: MapId, us: Rates, them: Rates): VetoState {
  if (veto.completed || !veto.available.includes(mapId)) return veto;
  const next = applyVeto(veto, mapId);
  return next.completed || next.nextTurn !== 'AI' ? next : rivalStep(next, us, them);
}

/** O mapa que o assistente banaria ou escolheria agora: fora o que mais favorece o rival, dentro o que mais nos favorece. */
export function adviseVeto(veto: VetoState, us: Rates, them: Rates): MapId | null {
  const action = currentVetoAction(veto);
  if (!action) return null;
  const sorted = [...veto.available].sort((a, b) => edge(us, them, a) - edge(us, them, b));
  return action === 'BAN' ? sorted[0] : sorted[sorted.length - 1];
}

/** O assistente faz o resto do veto: os nossos passos e as respostas do rival. */
export function finishVeto(veto: VetoState, us: Rates, them: Rates): VetoState {
  for (let tip = adviseVeto(veto, us, them); tip; tip = adviseVeto(veto, us, them)) veto = answerVeto(veto, tip, us, them);
  return veto;
}
