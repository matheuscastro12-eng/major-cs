import { describe, expect, it } from 'vitest';
import TEXT from '../../../../i18n/offgame/escape.ts';
import { COLORS, DOORS, clueHolds, create, flow, lightsLeft, powered, pressLight, score } from './escape.ts';
import type { EscapeRun, Lock } from './escape.ts';
import type { GameSetup } from './types.ts';

const setup = (seed: string, difficulty = 0.5, n = 5): GameSetup => ({
  seed, difficulty, guests: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, nick: `Nick${i}`, nation: 'BR', role: 'ENTRY', taste: null })),
});
const perms = <T>(l: T[]): T[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
/** Quantas respostas a tranca aceita, resolvida só com o que está à vista. */
function answers(lock: Lock): number {
  if (lock.kind === 'wires') return perms(lock.cables).filter((o) => lock.clues.every((c) => clueHolds(c, o))).length;
  if (lock.kind === 'safe') {
    let n = 0;
    for (let a = 1; a <= lock.max; a++) for (let b = 1; b <= lock.max; b++) for (let c = 1; c <= lock.max; c++) if (lock.sums.every((s) => s.holds([a, b, c]))) n++;
    return n;
  }
  if (lock.kind === 'lights') return lightsLeft(lock.start).reduce((on, p) => pressLight(on, 3, p), lock.start).every(Boolean) ? 1 : 0;
  if (lock.kind === 'pipes') return powered(lock.size, lock.tiles.map((t) => (t.fit.length ? { ...t, turn: t.fit[0] } : t)), lock.from, lock.to) ? 1 : 0;
  return lock.rounds.every((r) => {
    const final = new Map(r.calls.map((c) => [c.feature, c.value]));
    const hits = r.tiles.filter((t) => t.shape === final.get('shape') && t.fill === final.get('fill') && t.mark === final.get('mark'));
    return hits.length === 1 && r.tiles.indexOf(hits[0]) === r.answer;
  }) ? 1 : 0;
}
const run = (over: Partial<EscapeRun>): EscapeRun => ({ solved: [], left: 0, errors: 0, hints: 0, stuck: null, ...over });
const solved = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'safe' as const, by: `p${i}` }));

describe('escape', () => {
  it('mesma semente, mesma sala', () => {
    const flat = (s: string) => JSON.stringify(create(setup(s)));
    expect(flat('a')).toBe(flat('a'));
    expect(flat('a')).not.toBe(flat('b'));
  });
  it('todo enigma tem exatamente uma resposta, em qualquer dificuldade', () => {
    let count = 0;
    for (const d of [0, 0.3, 0.5, 0.8, 1]) for (let i = 0; i < 120; i++) for (const lock of create(setup(`s${i}`, d)).doors.flat()) {
      expect(answers(lock), `${lock.kind} s${i} ${d}`).toBe(1);
      count++;
    }
    console.log('escape: enigmas conferidos', count);
  });
  it('nenhum enigma já nasce resolvido', () => {
    for (let i = 0; i < 200; i++) for (const lock of create(setup(`s${i}`, (i % 11) / 10)).doors.flat()) {
      if (lock.kind === 'lights') expect(lock.start.every(Boolean)).toBe(false);
      if (lock.kind === 'pipes') { expect(powered(lock.size, lock.tiles, lock.from, lock.to)).toBe(false); expect(flow(lock.size, lock.tiles, lock.from).size).toBeLessThan(lock.tiles.length); }
      if (lock.kind === 'wires') expect(lock.clues.length).toBeLessThanOrEqual(5);
      if (lock.kind === 'calls') for (const r of lock.rounds) expect(r.tiles.length).toBe(i % 11 < 4 ? 6 : 9);
    }
  });
  it('cada visita traz os cinco tipos e a chamada sempre tem alguém que se corrige', () => {
    for (let i = 0; i < 40; i++) {
      const { doors } = create(setup(`s${i}`)), all = doors.flat();
      expect(doors.map((d) => d.length)).toEqual([1, 2, 2]);
      expect(new Set(all.map((l) => l.kind)).size).toBe(5);
      const c = all.find((l) => l.kind === 'calls')!;
      if (c.kind === 'calls') expect(c.rounds.filter((r) => r.calls.some((x) => x.fix))).toHaveLength(1);
    }
  });
  it('a nota sobe com porta aberta e com tempo de sobra', () => {
    const room = create(setup('n')), of = (o: Partial<EscapeRun>) => score(room, run(o)).score;
    const line = [of({}), of({ solved: solved(1) }), of({ solved: solved(2) }), of({ solved: solved(3), left: 1 }), of({ solved: solved(3), left: 12 }), of({ solved: solved(DOORS), left: 30 })];
    console.log('escape notas', line.map((v) => v.toFixed(2)).join(' '));
    expect(line).toEqual([...line].sort((a, b) => a - b));
    expect(line[0]).toBeCloseTo(0.35, 5);
    expect(line.at(-1)).toBeCloseTo(1, 5);
  });
  it('quem ficou preso não brilha, e toda história tem texto', () => {
    const room = create(setup('n'));
    const r = score(room, run({ solved: solved(2), stuck: 'p1' }));
    expect(r.cold).toEqual(['p1']);
    expect(r.stars).toEqual(['p0']);
    for (const o of [{}, { solved: solved(1), stuck: 'p2' }, { solved: solved(3), left: 3 }, { solved: solved(3), left: 20 }, { solved: solved(3), left: 20, errors: 1 }]) expect(TEXT['pt-BR']).toHaveProperty([score(room, run(o)).story!.key]);
  });
  it('funciona com uma pessoa ou nenhuma', () => {
    for (const n of [0, 1, 2]) expect(create(setup('x', 1, n)).doors.flat()).toHaveLength(5);
  });
  it('os doze idiomas têm as mesmas chaves e marcadores', () => {
    const holes = (t: string) => [...new Set(t.match(/\{\w+\}/g))].sort().join(), base = TEXT['pt-BR'] as Record<string, string>;
    expect(Object.keys(TEXT)).toHaveLength(12);
    for (const c of COLORS) expect(base).toHaveProperty([`offgame.escape.color.${c}`]);
    for (const list of Object.values(TEXT) as Record<string, string>[]) {
      expect(Object.keys(list)).toEqual(Object.keys(base));
      for (const [k, v] of Object.entries(list)) { expect(v.trim(), k).not.toBe(''); expect(holes(v), k).toBe(holes(base[k])); expect(v).not.toContain('—'); }
    }
  });
});
