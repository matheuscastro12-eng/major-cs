// A carreira de uma pessoa só não pode mudar por causa da sala. Os hashes saíram da base 75750ab0, antes de o motor conhecer dois técnicos.
// Mudou o motor de propósito, em regra que vale para todos? Troque os valores pelos que o teste mostrar. Mudou por causa da sala? É defeito.
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { advanceCareerWeek, createFmCareer, stepCareerDay } from '../fmCareer.ts';

const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

test.each([
  ['furia', 'oraculo-a', 30, '5df28846d15e9496'],
  ['vitality', 'oraculo-b', 30, '202b88782ecbb323'],
  ['legacy', undefined, 28, 'e673c81dee95cd47'],
] as const)('%s com semente %s joga %i semanas igual à base', (club, seed, weeks, hash) => {
  let state = createFmCareer(club, seed ? { seed } : {});
  for (let i = 0; i < weeks; i++) state = advanceCareerWeek(state);
  // O relógio diário passa pela mesma virada até a primeira parada que pede resposta.
  for (let i = 0; i < 20; i++) state = stepCareerDay(state).state;
  expect(hashOf(state)).toBe(hash);
  expect(state).not.toHaveProperty('humanClubIds');
});
