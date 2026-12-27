// Cartas na mesa: cada colega tem um jeito de se entregar. Primeiro ele mostra, depois você decide se acredita. Ficha não vale nada. Regra pura.
import { makeRng } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import { levelOf, shuffled } from './jogos.ts';
import type { GameResult, GameSetup } from './types.ts';

/** Gestos de mesa, todos inofensivos. */
export const TELLS = ['olhaCarta', 'bateDedo', 'ri', 'ajeitaFone', 'falaRapido', 'olhaLado', 'respira', 'encosta', 'giraFicha', 'cruzaBraco'] as const;
export type Tell = (typeof TELLS)[number];
export interface CardTurn { who: string; card: number; bluff: boolean; tell: Tell }
export interface TableGame {
  level: 0 | 1 | 2;
  /** Todos dizem ter esta carta ou mais. */
  line: number;
  /** Mão aberta: a carta e o gesto aparecem juntos. */
  open: CardTurn[];
  turns: CardTurn[];
  /** Segundos para responder. */
  think: number;
  /** O caderno fica à vista. */
  notes: boolean;
}
export const TURNS = 10;
export function create({ seed, guests, difficulty }: GameSetup): TableGame {
  const rng = makeRng(hashSeed(`${seed}-cartas`)), level = levelOf(difficulty), line = 8;
  const seats = shuffled(guests, rng).slice(0, [3, 4, 5][level]);
  // Cada um tem o gesto de quem fala a verdade e o de quem blefa. Ninguém divide o do blefe; no difícil, o de um é o contrário do outro.
  const pool = shuffled(TELLS, rng), tells = new Map(seats.map((g, i) => [g.id, { truth: level === 2 ? pool[(i + 1) % seats.length] : pool[seats.length + i], bluff: pool[i] }]));
  const hand = (who: string, bluff: boolean): CardTurn => ({ who, bluff, card: bluff ? 2 + Math.floor(rng() * (line - 2)) : line + Math.floor(rng() * (14 - line)), tell: tells.get(who)![bluff ? 'bluff' : 'truth'] });
  const open = seats.map((g) => hand(g.id, true));
  const turns: CardTurn[] = [];
  let order: string[] = [];
  while (turns.length < TURNS && seats.length) {
    if (!order.length) order = shuffled(seats.map((g) => g.id), rng);
    const who = order.shift()!;
    // Nunca três iguais seguidos: ninguém acerta tudo apertando um botão só.
    const [x, y] = turns.slice(-2), forced = x && y && x.bluff === y.bluff;
    turns.push(hand(who, forced ? !y.bluff : rng() < 0.5));
  }
  return { level, line, open: shuffled(open, rng), turns, think: [7, 5.5, 4][level], notes: level === 0 };
}
/** true: "acredito". null: não respondeu a tempo. */
export type Call = boolean | null;
export const isRight = (turn: CardTurn, call: Call): boolean => call !== null && call !== turn.bluff;
export function score(game: TableGame, calls: readonly Call[], setup: Pick<GameSetup, 'guests'>): GameResult {
  const right = game.turns.map((t, i) => isRight(t, calls[i] ?? null)), hits = right.filter(Boolean).length;
  // Metade se acerta no chute: a nota conta dali para cima.
  const raw = Math.max(0, (hits / game.turns.length - 0.4) / 0.6);
  const tally = [...new Set(game.turns.map((t) => t.who))].map((who) => { const own = right.filter((_, i) => game.turns[i].who === who); return { who, share: own.filter(Boolean).length / own.length }; });
  const stars = tally.filter((x) => x.share === 1).slice(0, 2).map((x) => x.who), [worst] = [...tally].sort((a, b) => a.share - b.share);
  const fooled = worst && worst.share < 0.5 ? worst.who : null, nick = (id: string) => setup.guests.find((g) => g.id === id)?.nick ?? '';
  return {
    score: grade(raw, [2.7, 1.7, 1.3][game.level]), ...(stars.length && { stars }), ...(fooled && { cold: [fooled] }),
    story: fooled ? { key: 'offgame.cartas.story.fooled', params: { nick: nick(fooled), hits, turns: game.turns.length } } : { key: 'offgame.cartas.story.read', params: { hits, turns: game.turns.length } },
  };
}
