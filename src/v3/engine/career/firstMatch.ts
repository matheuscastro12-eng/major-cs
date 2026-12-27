// Do primeiro dia direto ao primeiro jogo: os dias passam com o treino marcado, e as conversas ficam na Caixa de Entrada.
import { getAdvanceStops, getDayContext, getDecisionChoices, resolveDecision } from './decisions.ts';
import type { FmStop } from './decisions.ts';
import { stepCareerDay } from './fmCareer.ts';
import type { FmCareerState } from './types.ts';

/** A carreira nasceu agora, e o jogo de estreia é nesta semana. */
export const canRushDebut = (s: FmCareerState): boolean =>
  !s.fired && s.season === 1 && s.week === 1 && !s.matchHistory.length && !s.liveMatch && getDayContext(s).phase === 'PREP';

/** Uma semana tem sete dias; o resto é folga para as conversas de cada um. */
const LIMIT = 40;

/** Anda até o dia do jogo, ou até o que só a pessoa pode decidir. Nada é respondido no lugar dela. */
export function rushDebut(state: FmCareerState): { state: FmCareerState; stop: FmStop | null } {
  let s = state;
  if (!canRushDebut(s)) return { state, stop: getAdvanceStops(s)[0] ?? null };
  for (let i = 0; i < LIMIT; i++) {
    const [stop] = getAdvanceStops(s);
    if (stop) {
      const choices = getDecisionChoices(s, stop.id),
        // Proposta por um jogador espera até o prazo dela; conversa sem obrigação espera na caixa.
        later = choices.includes('DEFER') ? 'DEFER' : !stop.mandatory && choices.includes('SKIP') ? 'SKIP' : null,
        next = later ? resolveDecision(s, stop.id, later).state : s;
      if (next === s) return { state: s, stop };
      s = next;
      continue;
    }
    const step = stepCareerDay(s);
    if (step.failed || (!step.moved && !step.stop)) return { state: s, stop: null };
    s = step.state;
  }
  return { state: s, stop: getAdvanceStops(s)[0] ?? null };
}
