// Refaz no servidor a partida que alguém assistiu no navegador. A decisão que a regra recusaria na tela é recusada aqui também:
// cada função da engine tem a mesma trava dos dois lados. Do navegador só entram decisões, nunca kills, rounds ou placar.
import type { CoachChoice, GuideDuty, LiveMatchState, LiveQuickCall, MapMeta } from '../types.ts';
import { CALL_BOOK, QUICK_FOUR } from './callBook.ts';
import { COACH_ECONOMIES, TEAM_STYLES } from './coach.ts';
import type { CoachOrder } from './coach.ts';
import { answerCoachDecision, applyCoachOrder, applyGuide, applyLiveQuickCall, applyTacticalTimeout, walkSteps } from './liveMatch.ts';
import { applyMinigameResult, closeClutchOffer, clutchOffer, createClutchChallenge, MAX_CLUTCH_OFFERS, scorePlay } from './minigames/matchMinigames.ts';
import { isBuy, reopened } from './proof.ts';
import type { MatchMove, MatchProof } from './proof.ts';

/** Uma partida longa com ordem a toda hora fica em poucas centenas. */
export const MAX_MOVES = 2_000;
/** Mais de cinco horas de jogo: nenhuma partida chega perto. */
const MAX_STEPS = 200_000;
const CALLS: readonly string[] = [...QUICK_FOUR, ...Object.keys(CALL_BOOK)];
const DUTIES: readonly string[] = ['SEGURA', 'AVANCA', 'APOIA'];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.length <= 80;

/** Um spray de 30 balas, com o começo. */
const MAX_MARKS = 62;
const isMark = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) <= 1e6;

/** Só a chave que vale, com um valor que existe. */
function orderOf(order: unknown): CoachOrder | null {
  if (!isObject(order) || Object.keys(order).length !== 1) return null;
  if ('style' in order) { const style = TEAM_STYLES.find((s) => s === order.style); return style ? { style } : null; }
  if ('economy' in order) { const economy = COACH_ECONOMIES.find((e) => e === order.economy); return economy ? { economy } : null; }
  if ('buy' in order) return isBuy(order.buy) ? { buy: order.buy } : null;
  if ('play' in order) return order.play === null || isText(order.play) ? { play: order.play } : null;
  return null;
}

/** Lê a decisão que chegou de fora. null se ela não tem a forma certa. */
function moveOf([kind, a, b, c]: unknown[]): MatchMove | null {
  if (kind === 'call') return CALLS.includes(a as string) && (b === 'A' || b === 'B' || b === null) ? ['call', a as LiveQuickCall, b] : null;
  if (kind === 'plan') return isText(a) ? ['plan', a] : null;
  if (kind === 'order') { const order = orderOf(a); return order && ['order', order]; }
  if (kind === 'bench') return isText(a) && (b === 'TECNICO' || b === 'ASSISTENTE') ? ['bench', a as CoachChoice, b] : null;
  if (kind === 'guide') return isText(a) && DUTIES.includes(b as string) ? ['guide', a, b as GuideDuty] : null;
  if (kind === 'game') return (a === 'touch' || a === 'mouse') && isMark(b) && b > 0 && Array.isArray(c) && c.length <= MAX_MARKS && c.every(isMark) ? ['game', a, b, c] : null;
  if (kind === 'stage') return a === 0 || a === 1 ? ['stage', a] : null;
  return kind === 'skip' || kind === 'load' ? [kind] : null;
}

/** O registro como chegou do navegador, conferido campo a campo. null se não dá para ler. */
export function readProof(raw: unknown): Pick<MatchProof, 'steps' | 'moves'> | null {
  if (!isObject(raw) || !Number.isInteger(raw.steps) || Number(raw.steps) < 0 || Number(raw.steps) > MAX_STEPS) return null;
  if (!Array.isArray(raw.moves) || raw.moves.length > MAX_MOVES) return null;
  const moves: MatchProof['moves'] = [];
  let at = 0, games = 0;
  for (const entry of raw.moves as unknown[]) {
    if (!Array.isArray(entry) || !Number.isInteger(entry[0]) || entry[0] < at || entry[0] > Number(raw.steps)) return null;
    const move = moveOf(entry.slice(1));
    if (!move || (move[0] === 'game' && ++games > MAX_CLUTCH_OFFERS)) return null;
    at = entry[0] as number;
    moves.push([at, ...move]);
  }
  return { steps: Number(raw.steps), moves };
}

/** Aplica uma decisão pela mesma função que a tela usa. */
function play(m: LiveMatchState, move: MatchMove): LiveMatchState {
  switch (move[0]) {
    case 'call': return applyLiveQuickCall(m, m.userSide, move[1], move[2] ?? undefined);
    case 'plan': return applyTacticalTimeout(m, move[1]);
    case 'order': return applyCoachOrder(m, move[1]);
    case 'bench': return answerCoachDecision(m, move[1], move[2]);
    case 'guide': return applyGuide(m, move[1], move[2]);
    case 'skip': return closeClutchOffer(m);
    case 'load': return reopened(m);
    case 'game': {
      const offer = clutchOffer(m), challenge = offer && createClutchChallenge(m, offer, move[1]);
      const result = challenge && scorePlay(challenge, { pointer: move[1], aspect: move[2], marks: move[3] });
      return offer && result ? applyMinigameResult(m, offer.unitId, result) : m;
    }
    case 'stage': return m;
  }
}

/** Onde a conferência está. `next`: a próxima decisão. `refused`: quantas a engine não aceitou no passo em que vieram. */
export interface Replay { match: LiveMatchState; next: number; refused: number }

/**
 * Refaz a partida do ponto em que `at` parou. Entre um round e outro pergunta `more`: false para ali, e a próxima chamada
 * continua. Acabadas as decisões a partida segue até o fim, como na tela de quem só assiste.
 */
export function replayMatch(at: Replay, moves: MatchProof['moves'], metas: { flat: MapMeta; staged: MapMeta }, more: () => boolean): Replay {
  let { match: m, next, refused } = at;
  while (!m.finished && m.proof!.steps < MAX_STEPS) {
    const { round } = m;
    while (!m.finished && m.round === round) {
      for (; next < moves.length && moves[next][0] <= m.proof!.steps; next++) {
        const [, ...move] = moves[next];
        if (move[0] === 'stage') {
          m = { ...m, proof: { ...m.proof!, stage: move[1] } };
          continue;
        }
        const after = play(m, move);
        if (after === m) refused++;
        // As decisões já estão guardadas à parte: aqui o registro só precisa contar os passos.
        m = after.proof!.moves.length ? { ...after, proof: { ...after.proof!, moves: [] } } : after;
      }
      m = walkSteps(m, (moves[next]?.[0] ?? Infinity) - m.proof!.steps, m.proof!.stage === 0 ? metas.flat : metas.staged);
    }
    if (!more()) break;
  }
  return { match: m, next, refused };
}
