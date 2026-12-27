// A chamada em vigor no round: quem recebeu ordem, quem faz barulho e quem do outro lado acreditou.
import type { CallRecord, LiveMatchState, LiveQuickCall, LiveUnit, Side } from '../types.ts';

/** O time precisa de tempo para cumprir uma chamada antes da próxima, em segundos de round. Salvar pode a qualquer hora. */
export const CALL_COOLDOWN_SECONDS = 10;

/** A última chamada deste round, de um lado ou de qualquer um. */
export function openCall(m: LiveMatchState, side?: Side): CallRecord | undefined {
  const { calls } = m;
  for (let i = (calls?.length ?? 0) - 1; i >= 0 && calls![i].round === m.round; i--) if (!side || calls![i].side === side) return calls![i];
  return undefined;
}

/** A chamada que este lado ainda cumpre. No PvP os dois chamam no mesmo round, e a de um não derruba a do outro. */
export function callInForce(m: LiveMatchState, side: Side): LiveQuickCall | null {
  const call = openCall(m, side);
  return call && !call.dropped && call.doneAt === undefined ? call.call : null;
}

/** Só o que o técnico chamou neste mapa, no round ou escolhendo a jogada no intervalo: a que o time puxa sozinho não conta. */
export const benchCalls = ({ calls, roundLog, play, roundPhase }: Partial<Pick<LiveMatchState, 'calls' | 'roundLog' | 'play' | 'roundPhase'>>): number =>
  (calls?.filter((c) => !c.rehearsed).length ?? 0) + (roundLog?.filter((r) => r.facts?.picked).length ?? 0) + Number(roundPhase !== 'ended' && play?.picked === true);

/** Segundos até o time aceitar outra chamada. */
export function callWait(m: LiveMatchState, side: Side): number {
  const last = openCall(m, side);
  return last ? Math.max(0, CALL_COOLDOWN_SECONDS - (m.roundElapsedSec - last.at)) : 0;
}

/** Está fazendo barulho no outro bomb, e o CT ainda acredita. */
export const isBait = (m: LiveMatchState, unit: LiveUnit): boolean =>
  m.hushed === true && openCall(m, unit.side)?.orders.some((o) => o.unitId === unit.id && o.duty === 'BAIT') === true;

/** Recebeu ordem de ir para outro lugar, na chamada que ainda vale. */
export const isSent = (m: LiveMatchState, unit: LiveUnit): boolean =>
  callInForce(m, unit.side) !== null && openCall(m, unit.side)!.orders.some((o) => o.unitId === unit.id && o.duty === 'GO');

/** Caiu na isca do outro lado e corre para o lugar errado. */
export const isFooled = (m: LiveMatchState, unit: LiveUnit): boolean =>
  openCall(m, unit.side === 'TR' ? 'CT' : 'TR')?.fooled.includes(unit.id) === true;

/** Troca o registro da chamada por outro com o que mudou. O antigo pode estar em estados já mostrados. */
export function noteCall(m: LiveMatchState, id: string, change: Partial<CallRecord>): void {
  m.calls = m.calls!.map((c) => (c.id === id ? { ...c, ...change } : c));
}
