import { describe, expect, it } from 'vitest';
import { bookChoices, CALL_BOOK } from '../engine/callBook';
import { actionOf, defaultKeys, isFreeKey, KEY_GROUPS, parseKeys, rebind, TAKEN } from './callKeys';

describe('teclas das chamadas', () => {
  it('o padrão não repete letra no mesmo painel nem usa as da partida, e cobre o livro inteiro', () => {
    const keys = defaultKeys();
    for (const group of KEY_GROUPS) {
      const letters = Object.values(keys[group]);
      expect(new Set(letters).size).toBe(letters.length);
      expect(letters.every(isFreeKey)).toBe(true);
    }
    for (const [call, { side, sites }] of Object.entries(CALL_BOOK)) for (const id of sites && !CALL_BOOK[call as 'EXECUTAR'].planted ? [`${call}_A`, `${call}_B`] : [call]) expect(keys[side][id], id).toBeTruthy();
    expect(bookChoices).toBeTypeOf('function');
  });
  it('trocar para uma letra ocupada troca as duas, e letra reservada não entra', () => {
    const keys = rebind(defaultKeys(), 'MAIN', 'BOOK', 'Z');
    expect(actionOf(keys, 'MAIN', 'Z')).toBe('BOOK');
    expect(actionOf(keys, 'MAIN', 'F')).toBe('Z');
    for (const key of [...TAKEN, '1', 'ESCAPE']) expect(rebind(keys, 'MAIN', 'BOOK', key)).toBe(keys);
  });
  it('guardado estragado, repetido ou velho volta ao padrão', () => {
    expect(parseKeys('{')).toEqual(defaultKeys());
    expect(parseKeys(null)).toEqual(defaultKeys());
    expect(parseKeys('null')).toEqual(defaultKeys());
    expect(parseKeys(JSON.stringify({ MAIN: { BOOK: 'Z' } })).MAIN).toEqual(defaultKeys().MAIN);
    expect(parseKeys(JSON.stringify({ TR: { MEIO: 'Y', LIXO: 'U' } })).TR).toEqual({ ...defaultKeys().TR, MEIO: 'Y' });
  });
});
