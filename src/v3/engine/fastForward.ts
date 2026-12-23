import type { LiveMatchState } from '../types.ts';
import { nextRecording, REEL_STEP } from './highlightReel.ts';
import type { ReelTick } from './highlightReel.ts';

/** Até onde pular: o começo do próximo round, ou o fim da partida. */
export type SkipTarget = 'ROUND' | 'END';
export interface SkipStep {
  match: LiveMatchState;
  /** DONE = chegou. ASK = a partida espera a pessoa. MORE = acabou o tempo deste quadro, chame de novo. */
  status: 'DONE' | 'ASK' | 'MORE';
}

/**
 * Pula a partida aos pedaços, até `budgetMs` por chamada. É a mesma simulação da tela, nos mesmos passos dos melhores
 * momentos: pular não muda o resultado de quem só assistiria. `settle` resolve o que a partida pergunta no caminho, ou
 * devolve null quando a resposta é da pessoa.
 */
export function skipAhead(
  match: LiveMatchState, target: SkipTarget, fromRound: number, tick: ReelTick, budgetMs: number,
  settle: (m: LiveMatchState) => LiveMatchState | null,
): SkipStep {
  // O que o rolo já gravou não precisa ser simulado de novo.
  let m = nextRecording(match);
  if (m.paused) m = { ...m, paused: false };
  const deadline = performance.now() + budgetMs;
  for (;;) {
    if (m.finished || (target === 'ROUND' && m.round > fromRound)) return { match: m, status: 'DONE' };
    const settled = settle(m);
    if (!settled) return { match: m, status: 'ASK' };
    const next = settled === m ? tick(m, REEL_STEP) : settled;
    // A simulação parou por conta própria: alguém precisa responder.
    if (next === m) return { match: m, status: 'ASK' };
    m = next;
    if (performance.now() > deadline) return { match: m, status: 'MORE' };
  }
}
