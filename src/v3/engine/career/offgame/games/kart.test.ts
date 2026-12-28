import { describe, expect, it } from 'vitest';
import TEXT from '../../../../i18n/offgame/kart.ts';
import { ME, bendAt, create, placeOf, score, standings, step } from './kart.ts';
import type { KartEvent, KartInput, Race } from './kart.ts';
import type { GameSetup } from './types.ts';

const setup = (seed: string, difficulty = 0.5, n = 5): GameSetup => ({
  seed, difficulty, guests: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, nick: `Nick${i}`, nation: 'BR', role: 'ENTRY', taste: null })),
});
type Driver = (race: Race) => KartInput;
/** Faz a curva por dentro, desvia de quem está na frente, não fecha quem está do lado e gasta o turbo com a pista livre. */
const good: Driver = (race) => {
  const me = race.karts[0], bend = bendAt(race.track, me.s + 9), others = race.karts.slice(1);
  const ahead = others.filter((k) => k.s - me.s > 2 && k.s - me.s < 22 && Math.abs(k.x - me.x) < 0.5).sort((a, b) => a.s - b.s)[0];
  let to = Math.max(-0.75, Math.min(0.75, bend * 1.1));
  if (ahead && ahead.s - me.s < (me.charge < 1 ? 7 : 16)) to = ahead.x > 0 ? ahead.x - 0.6 : ahead.x + 0.6;
  const beside = others.find((k) => Math.abs(k.s - me.s) < 5 && (k.x - me.x) * (to - me.x) > 0 && Math.abs(k.x - me.x) < 0.75);
  if (beside) to = beside.x - Math.sign(beside.x - me.x) * 0.5;
  return { steer: (to - me.x) * 3 + bendAt(race.track, me.s) * 0.55, turbo: (race.t > 0 && race.t < 0.1) || (me.charge >= 1 && !ahead && Math.abs(bend) < 0.6) };
};
/** Vai para cima de quem estiver na frente. */
const brute: Driver = (race) => {
  const me = race.karts[0], prey = race.karts.filter((k) => k !== me && k.s > me.s && k.s - me.s < 25).sort((a, b) => a.s - b.s)[0];
  return { steer: ((prey?.x ?? 0) - me.x) * 4 + bendAt(race.track, me.s) * 0.55, turbo: me.charge >= 1 };
};
const wobble: Driver = (race) => ({ steer: Math.sin(race.t * 1.3) * 0.9, turbo: false });
const still: Driver = () => ({ steer: 0, turbo: false });
function run(s: GameSetup, driver: Driver) {
  const race = create(s), events: KartEvent[] = [];
  for (let i = 0; i < 60 * 90 && !race.over; i++) events.push(...step(race, driver(race)));
  return { race, events, result: score(race) };
}
const SEEDS = Array.from({ length: 12 }, (_, i) => `s${i}`);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

describe('kart', () => {
  it('mesma semente e mesmos comandos, mesma corrida', () => {
    expect(run(setup('a'), good)).toEqual(run(setup('a'), good));
    expect(create(setup('a')).track).not.toEqual(create(setup('b')).track);
  });
  it('sempre termina, de 30 a 60 s para quem guia', () => {
    for (const seed of SEEDS) for (const d of [0, 0.5, 1]) {
      const { race } = run(setup(seed, d), good);
      expect(race.over).toBe(true);
      expect(race.t).toBeGreaterThan(30);
      expect(race.t).toBeLessThan(60);
      expect([...standings(race)].sort()).toEqual([ME, 'p0', 'p1', 'p2', 'p3', 'p4']);
    }
  });
  it('guiar bem vale mais que guiar torto, que vale mais que largar o volante', () => {
    const by = (d: Driver) => mean(SEEDS.map((s) => run(setup(s), d).result.score));
    const [g, w, z] = [by(good), by(wobble), by(still)];
    console.log('kart bom/torto/parado', g.toFixed(2), w.toFixed(2), z.toFixed(2));
    expect(g).toBeGreaterThan(0.82);
    expect(w).toBeLessThan(g - 0.2);
    expect(z).toBeCloseTo(0.35, 5);
  });
  it('a dificuldade se sente, e no máximo ainda dá para ganhar', () => {
    const places = [0, 0.5, 1].map((d) => mean(SEEDS.map((s) => placeOf(run(setup(s, d), good).race))));
    console.log('kart posição média do bom piloto por dificuldade', places);
    expect(places[0]).toBeLessThanOrEqual(places[2]);
    expect(SEEDS.some((s) => placeOf(run(setup(s, 1), good).race) === 1)).toBe(true);
  });
  it('empurrar tira gente da pista, tem troco e custa na nota', () => {
    const runs = SEEDS.map((s) => run(setup(s), brute));
    const hits = runs.map(({ race }) => Object.values(race.shoves).reduce((a, b) => a + b, 0));
    console.log('kart empurrões', hits, 'nota', mean(runs.map((r) => r.result.score)).toFixed(2));
    expect(mean(hits)).toBeGreaterThan(1);
    expect(runs.some((r) => r.events.some((e) => e.kind === 'payback'))).toBe(true);
    expect(mean(runs.map((r) => r.result.score))).toBeLessThan(mean(SEEDS.map((s) => run(setup(s), good).result.score)) - 0.1);
    for (const { race, result } of runs) for (const id of result.stars!) expect(race.shoves[id]).toBeUndefined();
  });
  it('encostar na traseira de quem vai um pouco mais devagar não é empurrão', () => {
    const touch = (dv: number) => {
      const race = create(setup('a'));
      while (race.t < 4) step(race, still(race));
      const [me, k] = race.karts;
      for (const o of race.karts.slice(2)) o.s = me.s - 60;
      Object.assign(me, { x: 0, vx: 0, boost: 0, spin: 0, v: 30 }); Object.assign(k, { x: 0, vx: 0, boost: 0, spin: 0, s: me.s + 2.6, v: 30 - dv });
      return step(race, { steer: 0, turbo: false }).map((e) => e.kind);
    };
    expect(touch(3)).not.toContain('shove');
    expect(touch(14)).toContain('shove');
  });
  it('a dupla em foco é quem se enrosca', () => {
    const { race } = run({ ...setup('par'), pair: ['p1', 'p3'] }, good);
    expect(race.tangle).toEqual(['p1', 'p3']);
  });
  it('nota entre 0,35 e 1 e história com texto, com qualquer número de gente', () => {
    for (const n of [0, 1, 2, 5, 7]) for (const d of [good, brute, wobble, still]) {
      const { result } = run(setup(`n${n}`, 1, n), d);
      expect(result.score).toBeGreaterThanOrEqual(0.35);
      expect(result.score).toBeLessThanOrEqual(1);
      if (result.story) expect(TEXT['pt-BR']).toHaveProperty([result.story.key]);
    }
  });
  it('os doze idiomas têm as mesmas chaves e marcadores', () => {
    const holes = (t: string) => [...new Set(t.match(/\{\w+\}/g))].sort().join(), base = TEXT['pt-BR'] as Record<string, string>;
    expect(Object.keys(TEXT)).toHaveLength(12);
    for (const list of Object.values(TEXT) as Record<string, string>[]) {
      expect(Object.keys(list)).toEqual(Object.keys(base));
      for (const [k, v] of Object.entries(list)) { expect(v.trim()).not.toBe(''); expect(holes(v), k).toBe(holes(base[k])); expect(v).not.toContain('—'); }
    }
  });
});
