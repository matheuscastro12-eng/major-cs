// Quem é quem: as pistas caem uma a uma, e ganha mais quem aponta o colega certo mais cedo. Regra pura.
import { makeRng } from '../../../../../engine/rng.ts';
import { FREE_AGENTS, REAL_CLUBS } from '../../../../data/realTeams.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import { levelOf, shuffled } from './jogos.ts';
import type { GameGuest, GameResult, GameSetup } from './types.ts';

export type ClueKind = 'NATION' | 'ROLE' | 'OLDER' | 'YOUNGER' | 'LETTERS' | 'FIRST' | 'TASTE' | 'NO_TASTE' | 'NOT_ROLE' | 'NOT_NATION';
export interface Clue {
  kind: ClueKind;
  value: string | number;
  /** Quem ainda cabe depois desta pista e das anteriores. */
  fits: string[];
}
export interface GuessRound { who: string; clues: Clue[] }
export interface GuessGame {
  level: 0 | 1 | 2;
  guests: GameGuest[];
  rounds: GuessRound[];
  /** Segundos entre uma pista e a próxima. */
  gap: number;
}
interface Fact { kind: ClueKind; value: string | number; holds: (g: GameGuest) => boolean }

const ages = new Map([...REAL_CLUBS.flatMap((c) => c.players), ...FREE_AGENTS].map((p) => [p.id, p.age]));
const ageOf = (g: GameGuest) => ages.get(g.id);

/** Tudo o que é verdade sobre um colega e ajuda a separar da mesa. */
function factsOf(who: GameGuest, table: GameGuest[]): Fact[] {
  const letters = (g: GameGuest) => [...g.nick].length, first = (g: GameGuest) => [...g.nick][0]?.toUpperCase() ?? '';
  const age = ageOf(who), others = table.filter((g) => g.id !== who.id);
  const facts: Fact[] = [
    { kind: 'NATION', value: who.nation, holds: (g) => g.nation === who.nation },
    { kind: 'ROLE', value: who.role, holds: (g) => g.role === who.role },
    { kind: 'LETTERS', value: letters(who), holds: (g) => letters(g) === letters(who) },
    { kind: 'FIRST', value: first(who), holds: (g) => first(g) === first(who) },
  ];
  const otherRole = others.find((g) => g.role !== who.role)?.role, otherNation = others.find((g) => g.nation !== who.nation)?.nation;
  if (otherRole) facts.push({ kind: 'NOT_ROLE', value: otherRole, holds: (g) => g.role !== otherRole });
  if (otherNation) facts.push({ kind: 'NOT_NATION', value: otherNation, holds: (g) => g.nation !== otherNation });
  if (age !== undefined && table.every((g) => ageOf(g) !== undefined)) {
    const mid = [...table.map((g) => ageOf(g)!)].sort((a, b) => a - b)[Math.floor(table.length / 2)];
    facts.push(age >= mid ? { kind: 'OLDER', value: mid - 1, holds: (g) => ageOf(g)! > mid - 1 } : { kind: 'YOUNGER', value: mid, holds: (g) => ageOf(g)! < mid });
  }
  // Gosto só vira pista se a mesa inteira já é conhecida: ninguém é cobrado pelo que não viu.
  if (table.every((g) => g.taste !== null)) facts.push(who.taste! >= 0.62 ? { kind: 'TASTE', value: '', holds: (g) => g.taste! >= 0.62 } : { kind: 'NO_TASTE', value: '', holds: (g) => g.taste! < 0.62 });
  return facts;
}

/** Da pista que serve para mais gente à que resolve. Sempre termina com um só. */
function cluesFor(who: GameGuest, table: GameGuest[], level: 0 | 1 | 2, rng: () => number): Clue[] {
  let fits = table;
  const clues: Clue[] = [];
  const pool = shuffled(factsOf(who, table), rng);
  while (fits.length > 1 && pool.length) {
    const cut = pool.map((f) => ({ f, left: fits.filter(f.holds) })).filter((x) => x.left.length < fits.length);
    if (!cut.length) break;
    // No fácil a pista corta bem; no difícil ela conta o mínimo.
    cut.sort((a, b) => (level === 0 ? a.left.length - b.left.length : b.left.length - a.left.length));
    const next = level === 1 ? cut[Math.floor(cut.length / 2)] : cut[level === 0 && !clues.length ? Math.floor(cut.length / 2) : 0];
    pool.splice(pool.indexOf(next.f), 1);
    fits = next.left;
    clues.push({ kind: next.f.kind, value: next.f.value, fits: fits.map((g) => g.id) });
  }
  return clues;
}
export const ROUNDS = 6;
export function create({ seed, guests, difficulty }: GameSetup): GuessGame {
  const rng = makeRng(hashSeed(`${seed}-quem`)), level = levelOf(difficulty);
  const order = shuffled(guests, rng);
  const solvable = order.map((g) => ({ who: g.id, clues: cluesFor(g, guests, level, rng) })).filter((r) => r.clues.at(-1)?.fits.length === 1);
  // Mesa pequena: alguém volta, com as pistas em outra ordem.
  const rounds = [...solvable];
  for (let i = 0; rounds.length < ROUNDS && solvable.length; i++) {
    const who = guests.find((g) => g.id === solvable[i % solvable.length].who)!;
    rounds.push({ who: who.id, clues: cluesFor(who, guests, level, rng) });
  }
  return { level, guests, rounds: rounds.filter((r) => r.clues.at(-1)?.fits.length === 1).slice(0, ROUNDS), gap: [4, 3.2, 2.6][level] };
}

/** Pontos de uma resposta certa com `shown` pistas na mesa. Cheio até a primeira pista em que dá para ter certeza. */
export function pointsAt(round: GuessRound, shown: number, late = 0): number {
  const sure = round.clues.findIndex((c) => c.fits.length === 1) + 1;
  return shown <= sure ? Math.max(0.55, 1 - late * 0.45) : 0.55;
}
export interface GuessAnswer { who: string | null; shown: number; late: number }
/** `late`: 0..1 do tempo de folga depois da última pista que já passou. */
export function score(game: GuessGame, answers: readonly GuessAnswer[]): GameResult {
  const got = game.rounds.map((r, i) => (answers[i]?.who === r.who ? pointsAt(r, answers[i].shown, answers[i].late) : 0));
  const right = got.filter((x) => x > 0).length;
  const known = [...new Set(game.rounds.filter((_, i) => got[i] > 0.8).map((r) => r.who))].slice(0, 2);
  const missed = [...new Set(game.rounds.filter((_, i) => !got[i]).map((r) => r.who))].filter((id) => !known.includes(id)).slice(0, 1);
  return {
    score: grade(got.reduce((a, b) => a + b, 0) / Math.max(1, game.rounds.length), [2, 1.2, 1][game.level]), ...(known.length && { stars: known }), ...(missed.length && { cold: missed }),
    story: { key: 'offgame.quem.story', params: { right, rounds: game.rounds.length } },
  };
}
