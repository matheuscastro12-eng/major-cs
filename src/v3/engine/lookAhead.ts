import type { LiveMatchState } from '../types.ts';
import { climaxOf } from './climax.ts';
import type { Climax } from './climax.ts';
import type { ReelTick } from './highlightReel.ts';

/**
 * Partida completa com o futuro próximo já jogado. A tela mostra um passo de cada vez, e a simulação anda alguns segundos
 * na frente: é assim que a câmera sabe quem vai trocar tiro e chega antes. Nada muda no resultado, só a ordem da conta.
 */
export const AHEAD_STEP = 0.1;
/** Passos guardados à frente: quatro segundos. */
const AHEAD = 40;
/** Passos novos por chamada, além dos que a tela pediu: o futuro cresce sem pesar em quadro nenhum. */
const GROW = 6;

/** Os estados de um round, do primeiro que a tela viu até o futuro já jogado. */
interface Line { states: LiveMatchState[]; index: number }

/** De que fila saiu cada estado. Mudança feita pelo usuário cria outro objeto, e daí nasce outro futuro. */
const lines = new WeakMap<LiveMatchState, Line>();

/** O estado `ticks` passos depois de `from`. `stop` marca o instante que depende do usuário: a fila não passa dele. */
export function advanceAhead(from: LiveMatchState, ticks: number, tick: ReelTick, stop: (m: LiveMatchState) => boolean = () => false): LiveMatchState {
  if (from.paused || from.finished || stop(from)) return from;
  let line = lines.get(from);
  // A virada de round começa outra fila: a do round velho sai da memória.
  if (!line || line.states[0].round !== from.round) lines.set(from, (line = { states: [from], index: 0 }));
  const { states, index } = line;
  const grow = (limit: number, most: number) => {
    for (let made = 0; states.length <= limit && made < most; made++) {
      const last = states[states.length - 1];
      if (last.finished || last.paused || last.round !== from.round || stop(last)) return;
      const next = tick(last, AHEAD_STEP);
      if (next === last) return;
      lines.set(next, { states, index: states.length });
      states.push(next);
    }
  };
  grow(index + ticks, Infinity);
  const at = Math.min(index + ticks, states.length - 1);
  grow(at + AHEAD, GROW);
  return states[at];
}

const found = new WeakMap<LiveMatchState, Climax | null>();

/** O lance que decide este round, assim que o futuro já jogado chega ao fim dele. Antes disso, null. */
export function climaxSoon(m: LiveMatchState): Climax | null {
  const ended = m.roundPhase === 'ended' ? m : lines.get(m)?.states.findLast((s) => s.round === m.round && s.roundPhase === 'ended');
  if (!ended) return null;
  if (!found.has(ended)) found.set(ended, climaxOf(ended));
  return found.get(ended)!;
}
