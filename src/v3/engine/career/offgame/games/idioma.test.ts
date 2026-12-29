import { describe, expect, it } from 'vitest';
import TEXT from '../../../../i18n/offgame/idioma.ts';
import { TONGUES, WORDS, create, garble, score, tongueOf, wordIn } from './idioma.ts';
import type { Lesson, LessonRun, Mode } from './idioma.ts';
import type { GameSetup } from './types.ts';

const setup = (seed: string, nations: string[], difficulty = 0.5): GameSetup => ({
  seed, difficulty, guests: nations.map((nation, i) => ({ id: `p${i}`, nick: `Nick${i}`, nation, role: 'ENTRY', taste: null })),
});
const BR4 = ['BR', 'BR', 'BR', 'BR', 'DK'];
const play = (l: Lesson, mode: Mode, linked: number, ok: number, spare = 0.6): LessonRun => ({ mode, linked, answers: l.calls[mode].map((_, i) => ({ ok: i < ok, spare: i < ok ? spare : 0 })) });

describe('idioma', () => {
  it('dicionário completo, sem duas palavras iguais na mesma língua', () => {
    for (const t of TONGUES) {
      const list = WORDS.map((w) => wordIn(t, w));
      expect(list.every((w) => w && w === w.trim()), t).toBe(true);
      expect(new Set(list.map((w) => w.toLowerCase())).size, t).toBe(WORDS.length);
    }
  });
  it('mesma semente, mesma aula', () => {
    expect(create(setup('a', BR4))).toEqual(create(setup('a', BR4)));
    expect(create(setup('a', BR4)).words).not.toEqual(create(setup('b', BR4)).words);
  });
  it('usa a língua do time e a de quem não o entende', () => {
    expect(create(setup('a', BR4))).toMatchObject({ focus: 'p4', foreign: true, team: 'pt', other: 'da', bare: 'da', mean: 'pt' });
    // Jogo em dinamarquês não existe, mas em russo sim: a língua de quem joga fica do lado que explica.
    expect(create(setup('a', ['RU', 'RU', 'RU', 'RU', 'FR']), 'fr')).toMatchObject({ team: 'ru', other: 'fr', bare: 'ru', mean: 'fr' });
    // Sem maioria, o time fala inglês.
    expect(create(setup('a', ['BR', 'BR', 'FR', 'DK', 'RU'])).team).toBe('en');
    expect(create(setup('a', ['LV', 'BR', 'BR', 'BR', 'BR'])).other).toBe('lv');
    expect(create({ ...setup('a', ['BR', 'BR', 'BR', 'DK', 'RU']), pair: ['p0', 'p4'] }).focus).toBe('p4');
  });
  it('time que já se entende aprende as calls de outra língua', () => {
    expect(create(setup('a', ['BR', 'BR', 'BR', 'BR', 'BR']))).toMatchObject({ foreign: false, team: 'pt', other: 'en' });
    const us = create(setup('a', ['US', 'US', 'GB', 'CA', 'US']), 'en');
    expect(us.team).toBe('en');
    expect(us.other).not.toBe('en');
    expect(us.mean).toBe('en');
  });
  it('toda call tem uma resposta certa entre quatro, com palavra que foi ensinada', () => {
    const nations = ['BR', 'DK', 'RU', 'FR', 'CN', 'MN', 'SA', 'IL', 'EE', 'JP', 'XX'];
    for (let i = 0; i < 300; i++) {
      const l = create(setup(`s${i}`, Array.from({ length: 1 + (i % 6) }, (_, n) => nations[(i * 3 + n * n) % nations.length]), (i % 11) / 10), ['pt', 'en', 'ru', 'ja'][i % 4]);
      expect(l.bare).not.toBe(l.mean);
      expect([...l.left].sort()).toEqual([...l.right].sort());
      for (const c of [...l.calls.one, ...l.calls.all]) {
        expect(c.options).toHaveLength(4);
        expect(new Set(c.options.map(String)).size).toBe(4);
        expect(c.options[c.answer]).toEqual(c.words);
        expect(c.options.flat().every((w) => l.words.includes(w))).toBe(true);
        expect(c.window).toBeGreaterThan(2.2);
      }
    }
  });
  it('com o time todo é mais rápido, e a dificuldade aperta a janela', () => {
    const mean = (m: Mode, d: number) => { const c = create(setup('a', BR4, d)).calls[m]; return c.reduce((s, x) => s + x.window, 0) / c.length; };
    expect(mean('all', 0.5)).toBeLessThan(mean('one', 0.5));
    expect(mean('all', 1)).toBeLessThan(mean('all', 0));
    expect([0, 0.5, 1].map((d) => create(setup('a', BR4, d)).words.length)).toEqual([4, 5, 6]);
  });
  it('nota de 0,35 a 1, mais alta para quem entende na hora', () => {
    const l = create(setup('a', BR4)), of = (r: LessonRun) => score(l, r).score, line = [play(l, 'all', 0, 0), play(l, 'all', 2, 3), play(l, 'all', 5, 5), play(l, 'all', 5, 7, 0.05), play(l, 'all', 5, 7)].map(of);
    console.log('idioma notas', line.map((v) => v.toFixed(2)).join(' '), '| a dois, perfeito', of(play(l, 'one', 5, 6)).toFixed(2));
    expect(line).toEqual([...line].sort((a, b) => a - b));
    expect(line[0]).toBeCloseTo(0.35, 5);
    expect(line.at(-1)).toBeCloseTo(1, 5);
    // A dois a aula é mais fácil e tem teto.
    expect(of(play(l, 'one', 5, 6))).toBeLessThan(0.95);
    expect(of(play(l, 'one', 5, 6))).toBeGreaterThan(of(play(l, 'all', 3, 4)));
  });
  it('quem brilha e quem se perde, com texto para cada história', () => {
    const l = create(setup('a', BR4));
    expect(score(l, play(l, 'one', 5, 5)).stars).toEqual(['p4']);
    expect(score(l, play(l, 'all', 5, 6)).stars!.length).toBeGreaterThan(1);
    expect(score(l, { mode: 'all', linked: 0, answers: [] })).toMatchObject({ stars: [], cold: ['p4'] });
    for (const r of [play(l, 'one', 0, 0), play(l, 'one', 5, 6), play(l, 'one', 4, 5), play(l, 'all', 4, 5)]) expect(TEXT['pt-BR']).toHaveProperty([score(l, r).story!.key]);
  });
  it('o rádio falha sem esconder a palavra toda', () => {
    for (const w of ['esquerda', 'pas på', 'осторожно']) {
      const g = garble(w, () => 0.3)!;
      expect(g).toHaveLength(w.length);
      expect(g).toContain('·');
      expect(g[0]).toBe(w[0]);
      expect(g.at(-1)).toBe(w.at(-1));
    }
    expect(garble('门', () => 0.3)).toBeNull();
    expect(tongueOf('XX')).toBeNull();
  });
  it('funciona sem ninguém', () => {
    const l = create(setup('a', []));
    expect(score(l, { mode: 'all', linked: 0, answers: [] }).score).toBeCloseTo(0.35, 5);
  });
  it('os doze idiomas têm as mesmas chaves e marcadores', () => {
    const holes = (t: string) => [...new Set(t.match(/\{\w+\}/g))].sort().join(), base = TEXT['pt-BR'] as Record<string, string>;
    expect(Object.keys(TEXT)).toHaveLength(12);
    for (const w of WORDS) expect(base).toHaveProperty([`offgame.idioma.w.${w}`]);
    for (const list of Object.values(TEXT) as Record<string, string>[]) {
      expect(Object.keys(list)).toEqual(Object.keys(base));
      for (const [k, v] of Object.entries(list)) { expect(v.trim(), k).not.toBe(''); expect(holes(v), k).toBe(holes(base[k])); expect(v).not.toContain('—'); }
    }
  });
});
