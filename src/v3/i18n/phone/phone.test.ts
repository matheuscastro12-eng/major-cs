import { describe, expect, it } from 'vitest';
import { POOLS } from '../../engine/career/phone/phone';
import { ENDINGS, lineAt, SCRIPTS } from '../../engine/career/phone/scripts';
import { FEMININE_EVENTS } from '../../data/tournaments';
import { fillPhone, PHONE_FILES, phoneLine } from './index';
import type { PhoneText } from './index';
import type { Locale } from '../types';

const LOCALES = Object.keys(PHONE_FILES) as Locale[];
const flat = (value: unknown, path = ''): [string, string][] => (typeof value === 'string' ? [[path, value]] : Object.entries(value as object).flatMap(([k, v]) => flat(v, `${path}.${k}`)));
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join();

describe('texto do celular da Carreira', () => {
  it('os dez idiomas têm as mesmas frases, com os mesmos fatos', async () => {
    const base = flat((await PHONE_FILES['pt-BR']()).default);
    for (const locale of LOCALES) {
      const own = new Map(flat((await PHONE_FILES[locale]()).default));
      expect([...own.keys()].sort(), locale).toEqual(base.map(([k]) => k).sort());
      expect(base.filter(([k, text]) => holes(text) !== holes(own.get(k)!)).map(([k]) => k), locale).toEqual([]);
    }
  });

  it('cada idioma é tradução: nada ficou em português, nada se repete, nada de travessão', async () => {
    const base = new Map(flat((await PHONE_FILES['pt-BR']()).default));
    for (const locale of LOCALES) {
      const own = flat((await PHONE_FILES[locale]()).default);
      const said = own.filter(([k]) => !k.startsWith('.ui'));
      if (locale !== 'pt-BR') expect(said.filter(([k, text]) => text.length > (locale === 'pt-PT' ? 1e3 : 14) && text === base.get(k)), locale).toEqual([]);
      const seen = new Map<string, string>();
      const twice = said.filter(([k, text]) => { const was = seen.get(text); seen.set(text, k); return was && text.length > 12; });
      expect(twice, locale).toEqual([]);
      expect(own.filter(([, text]) => /—|\p{Extended_Pictographic}/u.test(text)), locale).toEqual([]);
    }
  });

  it('o motor conta com as frases que existem', async () => {
    const text = (await PHONE_FILES['pt-BR']()).default as PhoneText;
    for (const [group, size] of Object.entries(POOLS)) {
      expect(phoneLine(text, group, size - 1), group).not.toBe('');
      expect(phoneLine(text, group, size), group).toBe('');
    }
    for (const [id, [, ...fx]] of Object.entries(SCRIPTS)) {
      const lines = text.s[id as keyof typeof SCRIPTS];
      expect(lines.length, id).toBe(fx.length > 3 ? 16 : 8);
      const used = fx.flatMap((_, choice) => Object.values(lineAt(choice)));
      expect(new Set([0, 1, ...used]).size, id).toBe(lines.length);
    }
    expect(Object.keys(text.e).sort()).toEqual(Object.keys(ENDINGS).sort());
  });

  it('em português a preposição acompanha o campeonato', () => {
    expect(fillPhone('pt-BR', 'Fora do {event}', { event: FEMININE_EVENTS[0] })).toBe(`Fora da ${FEMININE_EVENTS[0]}`);
    expect(fillPhone('en', 'Out of {event}', { event: 'Major' })).toBe('Out of Major');
  });
});
