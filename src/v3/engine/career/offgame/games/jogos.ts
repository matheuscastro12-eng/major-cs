// Noite de jogos: a memória com a cara do elenco. Regra pura: mesma semente, mesma mesa.
import { makeRng } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import type { GameResult, GameSetup } from './types.ts';

/** O que completa a mesa quando faltam rostos. */
export const PROPS = ['Fumaça', 'Clarão', 'C4', 'Troféu', 'Headset', 'Rádio', 'Capacete', 'Colete'] as const;
export interface MemoryCard {
  /** Id do colega ou `obj-n`. As duas do mesmo par têm a mesma. */
  key: string;
  /** NOME: a carta traz só o nick, e o par dela é o rosto. */
  face: 'ROSTO' | 'NOME' | 'OBJETO';
}
export interface MemoryGame {
  level: 0 | 1 | 2;
  cards: MemoryCard[];
  pairs: number;
  /** Segundos de mesa aberta antes de valer, e de jogo. */
  peek: number;
  limit: number;
}
export const levelOf = (difficulty: number): 0 | 1 | 2 => (difficulty < 0.34 ? 0 : difficulty < 0.67 ? 1 : 2);

export function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export function create({ seed, guests, difficulty }: GameSetup): MemoryGame {
  const rng = makeRng(hashSeed(`${seed}-memoria`)), level = levelOf(difficulty), pairs = [6, 8, 10][level];
  const faces = shuffled(guests, rng).slice(0, pairs).map((g) => g.id);
  const props = shuffled(PROPS.map((_, i) => `obj-${i}`), rng).slice(0, pairs - faces.length);
  const cards = [
    ...faces.flatMap((key): MemoryCard[] => [{ key, face: 'ROSTO' }, { key, face: level ? 'NOME' : 'ROSTO' }]),
    ...props.flatMap((key): MemoryCard[] => [{ key, face: 'OBJETO' }, { key, face: 'OBJETO' }]),
  ];
  // Com poucos rostos e pouco objeto, a mesa encolhe em vez de repetir par.
  return { level, cards: shuffled(cards, rng), pairs: cards.length / 2, peek: [3.5, 3, 2.5][level], limit: [50, 55, 60][level] };
}

export interface MemoryRun {
  /** Cartas viradas agora, por posição. */
  open: number[];
  found: string[];
  /** Pares errados. O erro de carta que ninguém tinha visto é azar, e não conta. */
  slips: number;
  seen: number[];
  streak: number;
  best: number;
  /** Quem saiu num par achado de primeira, e quem mais confundiu. */
  first: string[];
  mixed: Record<string, number>;
}
export const deal = (): MemoryRun => ({ open: [], found: [], slips: 0, seen: [], streak: 0, best: 0, first: [], mixed: {} });
export const canFlip = (game: MemoryGame, run: MemoryRun, i: number): boolean => run.open.length < 2 && !run.open.includes(i) && !!game.cards[i] && !run.found.includes(game.cards[i].key);

/** Vira uma carta. Com duas abertas, diz se fechou par; as erradas ficam à mostra até `cover`. */
export function flip(game: MemoryGame, run: MemoryRun, i: number): MemoryRun {
  if (!canFlip(game, run, i)) return run;
  const open = [...run.open, i], seen = run.seen.includes(i) ? run.seen : [...run.seen, i];
  if (open.length < 2) return { ...run, open, seen };
  const [a, b] = open.map((x) => game.cards[x].key);
  if (a === b) {
    const clean = !run.mixed[a], streak = run.streak + 1;
    return { ...run, open: [], seen, found: [...run.found, a], streak, best: Math.max(run.best, streak), first: clean ? [...run.first, a] : run.first };
  }
  const mate = game.cards.findIndex((c, x) => c.key === a && x !== open[0]);
  const known = run.seen.includes(mate) || run.seen.includes(i);
  return { ...run, open, seen, streak: 0, slips: run.slips + Number(known), mixed: { ...run.mixed, [a]: (run.mixed[a] ?? 0) + 1, [b]: (run.mixed[b] ?? 0) + 1 } };
}
export const cover = (run: MemoryRun): MemoryRun => (run.open.length === 2 ? { ...run, open: [] } : run);
export const isDone = (game: MemoryGame, run: MemoryRun) => run.found.length === game.pairs;

/** `seconds`: tempo de jogo, sem a mesa aberta do começo. */
export function score(game: MemoryGame, run: MemoryRun, seconds: number): GameResult {
  const share = run.found.length / game.pairs;
  // Um segundo e pouco por carta é ritmo bom; dali até o limite perde até um quinto.
  const pace = game.pairs * 2.6, late = Math.max(0, Math.min(1, (seconds - pace) / (game.limit - pace)));
  const raw = share * Math.max(0.25, 1 - run.slips * 0.07 - late * 0.2);
  const isGuest = (key: string) => !key.startsWith('obj-');
  const cold = Object.entries(run.mixed).filter(([k, n]) => isGuest(k) && n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 1).map(([k]) => k);
  const stars = run.first.filter(isGuest).slice(0, 2);
  return {
    score: grade(raw, [2.9, 1.8, 1.4][game.level]), ...(stars.length && { stars }), ...(cold.length && { cold }),
    story: isDone(game, run) ? { key: 'offgame.jogos.story.done', params: { misses: run.slips, streak: run.best } } : { key: 'offgame.jogos.story.time', params: { found: run.found.length, pairs: game.pairs } },
  };
}
