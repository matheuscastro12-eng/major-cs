// Costumes do rival dentro do round. Existem em campo com ou sem estudo: estudar é o que deixa o jogador ver e usar.
// Aqui só a leitura; quem mexe no round é liveMatch.ts.
import type { LiveMatchState, PrepWhen, RivalHabit, Side } from '../types.ts';
import { hashSeed } from './career.ts';
import { ctHolds } from './tactics/demoPlaybooks.ts';

/** O rival está deste lado e tem este costume no mapa. */
export const hasHabit = (m: LiveMatchState, kind: RivalHabit, side: Side): boolean =>
  side !== m.userSide && m.rivalHabits?.some((h) => h.kind === kind) === true;

/** O estudo mostrou este costume: a tela pode avisar. */
export const knowsHabit = (m: LiveMatchState, kind: RivalHabit): boolean => m.rivalHabits?.some((h) => h.kind === kind && h.known) === true;

/** O time ensaiou alguma coisa para este momento. */
export const rehearsed = (m: LiveMatchState, when: PrepWhen): boolean => m.prep?.some((c) => c.when === when && c.pp > 0) === true;

/** Sorteio estável do round: não gasta o rng da partida, que assim corre igual para quem não tem costume nenhum. */
export const habitRoll = (m: LiveMatchState, key: string): number => (hashSeed(`${m.id}-${m.round}-${key}`) % 1000) / 1000;

/** O bomb que eles repetem neste mapa. */
export const habitSite = (m: LiveMatchState): 'A' | 'B' => (hashSeed(`${m.opponent.id}-${m.mapId}-execucao`) % 2 ? 'A' : 'B');

/** De onde a AWP deles sempre olha: um dos três pontos mais usados do meio, ou do A onde o meio não é de CT. */
export function habitWindow(m: LiveMatchState): string {
  const spots = (['M', 'A', 'B'] as const).map((zone) => ctHolds(m.mapId, zone)).find((list) => list.length)!.slice(0, 3);
  return spots[hashSeed(`${m.opponent.id}-${m.mapId}-janela`) % spots.length].k;
}

/** Rounds em que o rival cai no próprio costume. No resto ele joga como todo mundo. */
export const HABIT_ROUNDS = 0.7;

/** O bomb que o time ensaiou reforçar de CT, se ensaiou. */
export const stackSite = (m: LiveMatchState): 'A' | 'B' | null =>
  (rehearsed(m, 'SITE_A') ? 'A' : rehearsed(m, 'SITE_B') ? 'B' : rehearsed(m, 'DEFEND') && knowsHabit(m, 'EXECUCAO_REPETIDA') ? habitSite(m) : null);

/** O bomb que o time ensaiou atacar, se ensaiou. */
export const hitSite = (m: LiveMatchState): 'A' | 'B' | null => (rehearsed(m, 'HIT_A') ? 'A' : rehearsed(m, 'HIT_B') ? 'B' : null);
