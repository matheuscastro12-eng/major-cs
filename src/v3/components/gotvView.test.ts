import { describe, expect, it } from 'vitest';
import { bareLine } from './gotvView.ts';

describe('frase do cartão de quem está na câmera', () => {
  it('não repete o nome que já está em cima', () => {
    expect(bareLine('dumau abre o ângulo contra molodoy', 'dumau')).toBe('Abre o ângulo contra molodoy');
    expect(bareLine('YEKINDAR: дуэль в упор', 'YEKINDAR')).toBe('Дуэль в упор');
    expect(bareLine('dumauが至近距離で撃ち合い', 'dumau')).toBe('至近距離で撃ち合い');
  });

  it('deixa como está quando a frase não começa pelo nome', () => {
    for (const line of ['Clutch de latto', 'Primeiro contato', '']) expect(bareLine(line, 'latto')).toBe(line);
    expect(bareLine('latto', 'latto')).toBe('latto');
  });

  it('mantém a grafia do nome do adversário', () => {
    expect(bareLine('dumau molodoy жаққа пик жасады', 'dumau', ['dumau', 'molodoy'])).toBe('molodoy жаққа пик жасады');
  });
});
