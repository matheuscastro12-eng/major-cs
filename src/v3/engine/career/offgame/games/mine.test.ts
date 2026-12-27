// As quatro regras da frente da química: mesma semente, nota entre 0,35 e 1, jogar bem vale mais que jogar mal.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../../../data/realTeams.ts';
import * as C from './cartas.ts';
import * as J from './jogos.ts';
import * as K from './karaoke.ts';
import * as Q from './quem.ts';
import type { GameSetup } from './types.ts';

const setups: GameSetup[] = REAL_CLUBS.slice(0, 24).flatMap((c, i) => [0.2, 0.5, 0.9].map((difficulty): GameSetup => {
  const guests = c.players.slice(0, 5).map((p) => ({ id: p.id, nick: p.nick, nation: p.nationality, role: p.role, taste: null }));
  return { seed: `s${i}`, difficulty, guests, pair: [guests[0].id, guests[1].id] };
}));
const fair = (x: number) => { expect(x).toBeGreaterThanOrEqual(0.35); expect(x).toBeLessThanOrEqual(1); return x; };

describe('noite de jogos', () => {
  /** Joga com memória perfeita (1) ou nenhuma (0). */
  const play = (s: GameSetup, sharp: boolean) => {
    const game = J.create(s);
    let run = J.deal(), n = 0;
    while (!J.isDone(game, run) && n < 400) {
      const left = game.cards.map((_, i) => i).filter((i) => !run.found.includes(game.cards[i].key));
      const pair = sharp ? left.flatMap((i) => left.filter((j) => j > i && game.cards[i].key === game.cards[j].key).map((j) => [i, j]))[0] : [left[n % left.length], left[(n * 7 + 1 + n % left.length) % left.length]];
      for (const i of pair) run = J.flip(game, run, i);
      run = J.cover(run);
      n++;
    }
    return fair(J.score(game, run, Math.min(game.limit, n * 2)).score);
  };
  it.each(setups.slice(0, 12).map((s) => [s.seed, s.difficulty, s] as const))('%s %s', (_, __, s) => {
    expect(J.create(s)).toEqual(J.create(s));
    const game = J.create(s);
    expect(game.cards).toHaveLength(game.pairs * 2);
    for (const c of game.cards) expect(game.cards.filter((x) => x.key === c.key)).toHaveLength(2);
    expect(play(s, true)).toBeGreaterThan(0.95);
    expect(play(s, false)).toBeLessThan(0.75);
    expect(J.score(game, J.deal(), game.limit).score).toBe(0.35);
  });
  it('os três níveis crescem', () => expect([0.2, 0.5, 0.9].map((difficulty) => J.create({ ...setups[0], difficulty }).pairs)).toEqual([6, 8, 10]));
});

describe('quem é quem', () => {
  it.each(setups.map((s) => [s.seed, s.difficulty, s] as const))('%s %s', (_, __, s) => {
    const game = Q.create(s);
    expect(game).toEqual(Q.create(s));
    expect(game.rounds).toHaveLength(Q.ROUNDS);
    for (const r of game.rounds) {
      expect(r.clues.at(-1)!.fits).toEqual([r.who]);
      for (const c of r.clues) expect(c.fits).toContain(r.who);
    }
    const best = game.rounds.map((r) => ({ who: r.who, shown: r.clues.length, late: 0 }));
    const slow = best.map((a) => ({ ...a, late: 1 })), wrong = game.rounds.map((r) => ({ who: s.guests.find((g) => g.id !== r.who)!.id, shown: 1, late: 0 }));
    expect(fair(Q.score(game, best).score)).toBe(1);
    expect(fair(Q.score(game, slow).score)).toBeLessThan(0.75);
    expect(fair(Q.score(game, wrong).score)).toBe(0.35);
    expect(Q.score(game, []).score).toBe(0.35);
  });
});

describe('karaokê', () => {
  const sing = (s: GameSetup, off: number) => {
    const game = K.create(s);
    let run = K.start(game);
    for (const n of game.notes) run = K.press(game, K.sweep(game, run, n.at + off), n.lane, n.at + off).run;
    return K.score(game, K.sweep(game, run, game.length + 1), s).score;
  };
  it.each(setups.slice(0, 30).map((s) => [s.seed, s.difficulty, s] as const))('%s %s', (_, __, s) => {
    const game = K.create(s);
    expect(game).toEqual(K.create(s));
    expect(game.length).toBeGreaterThan(26);
    expect(game.length).toBeLessThan(40);
    expect(fair(sing(s, 0))).toBe(1);
    expect(sing(s, game.windows[0] + 0.02)).toBeLessThan(0.9);
    expect(K.score(game, K.sweep(game, K.start(game), 99), s).score).toBe(0.35);
    // Martelar as duas pistas sem ouvir.
    let mash = K.start(game);
    for (let t = 0; t < game.length; t += 0.1) for (const lane of [0, 1] as const) mash = K.press(game, K.sweep(game, mash, t), lane, t).run;
    expect(K.score(game, mash, s).score).toBeLessThan(0.7);
    // Dá para cantar com dois dedos: a mesma pista nunca pede duas notas coladas.
    for (const lane of [0, 1]) game.notes.filter((n) => n.lane === lane).reduce((a, b) => (expect(b.at - a.at).toBeGreaterThan(0.2), b));
  });
  it('mais difícil, mais notas', () => {
    const mean = (d: number) => setups.filter((s) => s.difficulty === d).reduce((n, s) => n + K.create(s).notes.length, 0);
    expect(mean(0.5)).toBeGreaterThan(mean(0.2));
    expect(mean(0.9)).toBeGreaterThan(mean(0.5));
  });
});

describe('cartas na mesa', () => {
  it.each(setups.map((s) => [s.seed, s.difficulty, s] as const))('%s %s', (_, __, s) => {
    const game = C.create(s);
    expect(game).toEqual(C.create(s));
    expect(game.turns).toHaveLength(C.TURNS);
    // Quem viu a mão aberta sabe o gesto do blefe de cada um: dá para acertar tudo.
    const bluff = new Map(game.open.map((o) => [o.who, o.tell]));
    const best = game.turns.map((t) => t.tell !== bluff.get(t.who));
    for (const t of [...game.open, ...game.turns]) expect(t.bluff).toBe(t.card < game.line);
    expect(fair(C.score(game, best, s).score)).toBe(1);
    expect(fair(C.score(game, best.map((x) => !x), s).score)).toBe(0.35);
    expect(fair(C.score(game, game.turns.map(() => true), s).score)).toBeLessThan(0.75);
    expect(C.score(game, [], s).score).toBe(0.35);
  });
});
