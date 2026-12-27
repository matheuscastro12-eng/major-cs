import { describe, expect, it } from 'vitest';
import { career } from '../../engine/career/depth/testKit';
import * as F from '../../engine/career/fmCareer';
import { chatLine } from '../../components/career/scrim/scrimText';
import type { Locale } from '../types';
import { SCRIM_FILES } from './index';

const LOCALES = Object.keys(SCRIM_FILES) as Locale[];
const flat = (value: unknown, path = ''): [string, string][] => (typeof value === 'string' ? [[path, value]] : Object.entries(value as object).flatMap(([k, v]) => flat(v, `${path}.${k}`)));
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join();

describe('texto dos grupos de treino', () => {
  it('os dez idiomas têm as mesmas frases, com os mesmos fatos, sem travessão nem emoji', async () => {
    const base = flat((await SCRIM_FILES['pt-BR']()).default);
    for (const locale of LOCALES) {
      const own = new Map(flat((await SCRIM_FILES[locale]()).default));
      expect([...own.keys()].sort(), locale).toEqual(base.map(([k]) => k).sort());
      expect(base.filter(([k, text]) => holes(text) !== holes(own.get(k)!)).map(([k]) => k), locale).toEqual([]);
      expect([...own].filter(([, text]) => /—|\p{Extended_Pictographic}/u.test(text)), locale).toEqual([]);
      if (!locale.startsWith('pt')) expect(base.filter(([k, text]) => text.length > 14 && text === own.get(k)), locale).toEqual([]);
      const chat = [...own].filter(([k]) => k.startsWith('.chat')).map(([, text]) => text);
      expect(new Set(chat).size, locale).toBe(chat.length);
    }
  });

  it('o motor conta com as frases que existem', async () => {
    const { chat } = (await SCRIM_FILES['pt-BR']()).default;
    for (const [kind, size] of Object.entries(F.LINES)) expect([kind, chat[kind as F.ScrimMsgKind].length]).toEqual([kind, size]);
  });

  it('nenhuma mensagem do grupo se repete numa temporada, em nenhum idioma', async () => {
    const s = career();
    for (const locale of LOCALES) {
      const text = (await SCRIM_FILES[locale]()).default;
      for (const tier of F.SCRIM_TIERS) {
        const said = Array.from({ length: 26 }, (_, i) => ({ ...s, week: i + 1 })).flatMap((n) => F.groupFeed(n, tier, 6).map((m) => chatLine(text, n, m)));
        const twice = said.filter((line, i) => said.indexOf(line) !== i);
        expect(twice, `${locale} ${tier}`).toEqual([]);
        expect(said.filter((line) => /[{}]|undefined/.test(line)), locale).toEqual([]);
      }
    }
  });
});
