import { describe, expect, it } from 'vitest';
import type { LiveMatchState } from '../../types.ts';
import { holdHits, releaseHit, shotsBetween, stepHeld } from './heldHits.ts';

const unit = (id: string, hp = 100, extra = {}) => ({ id, nick: id.toUpperCase(), hp, alive: hp > 0, kills: 0, deaths: hp > 0 ? 0 : 1, ...extra });
const match = (extra: object) => ({
  round: 3, roundPhase: 'execute', roundElapsedSec: 20, speed: 1, paused: false, finished: false, scoreTR: 1, scoreCT: 1, clutch: null,
  units: [unit('a'), unit('b')], activeTracers: [], roundKills: [], killFeed: [], ...extra,
}) as unknown as LiveMatchState;
const feed = { id: 'f1', round: 3, victim: 'B' };

const calm = match({});
const hurt = match({ units: [unit('a'), unit('b', 40)], activeTracers: [[0, 1]] });
const dead = match({
  units: [unit('a', 100, { kills: 1 }), unit('b', -8)], activeTracers: [[0, 1], [0, 1]], roundElapsedSec: 20.5,
  roundKills: [{ killerId: 'a', victimId: 'b' }], killFeed: [feed],
});

describe('dano à espera da bala', () => {
  it('o tiro que erra não segura nada, e fogo não espera bala', () => {
    expect(shotsBetween(calm, match({ activeTracers: [[0, 1]] }))).toEqual([{ shooter: 0, target: 1, hit: null }]);
    expect(stepHeld([], calm, match({ units: [unit('a'), unit('b', 70)] }))).toEqual([]);
  });

  it('a vítima fica de pé, com a vida de antes e fora do painel, até a bala chegar', () => {
    const held = stepHeld(stepHeld([], calm, hurt), hurt, dead);
    expect(held).toHaveLength(2);
    const waiting = holdHits(dead, held);
    expect(waiting.units[1]).toMatchObject({ alive: true, hp: 100, deaths: 0 });
    expect(waiting.units[0].kills).toBe(0);
    expect([waiting.killFeed, waiting.roundKills]).toEqual([[], []]);
    const first = releaseHit(held, 'b', 40);
    expect(holdHits(dead, first).units[1]).toMatchObject({ alive: true, hp: 40 });
    // A bala mais nova leva junto as anteriores da mesma vítima, e no fim é a própria partida.
    expect(holdHits(dead, releaseHit(held, 'b', 0))).toBe(dead);
  });

  it('o abate que fecha o round segura o placar, e pausar continua valendo', () => {
    const over = { ...dead, roundPhase: 'ended', scoreTR: 2, finished: true, paused: true } as LiveMatchState;
    const held = stepHeld([], hurt, over);
    expect(holdHits(over, held)).toMatchObject({ scoreTR: 1, finished: false, roundPhase: 'execute', paused: true });
    expect(holdHits(over, held).units[1].alive).toBe(true);
    expect(holdHits(over, []).scoreTR).toBe(2);
  });

  it('bala que a cena nunca confirmou não prende o painel', () => {
    const held = stepHeld([], hurt, dead);
    expect(stepHeld(held, dead, dead)).toBe(held);
    expect(stepHeld(held, dead, { ...dead, roundElapsedSec: 24 })).toEqual([]);
    expect(stepHeld(held, dead, { ...dead, round: 4 })).toEqual([]);
  });
});
