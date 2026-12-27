// A semente da carreira: recomeçar com o mesmo clube é outro ano, e o mesmo save é sempre o mesmo ano.
import { describe, expect, it } from 'vitest';
import * as K from './depth/testKit.ts';
import * as F from './fmCareer.ts';

const CLUB = K.ranked(18);
/** Passa o ano inteiro com o assistente jogando. */
function year(s: F.FmCareerState): F.FmCareerState {
  let next = s;
  while (next.season === s.season) next = K.pass(next);
  return next;
}
const games = (s: F.FmCareerState) => s.matchHistory.map((m) => `${m.season}.${m.week} ${m.opponentId} ${m.scoreUser}-${m.scoreOpponent}`);
const champions = (s: F.FmCareerState) => (s.honours ?? []).map((h) => `${h.id}:${h.championId}`);
const shared = (a: string[], b: string[]) => a.filter((x) => b.includes(x)).length / Math.max(1, a.length);
const reload = (s: F.FmCareerState) => {
  const text = JSON.stringify(s);
  return F.loadFmCareer({ getItem: () => text, setItem() {} })!;
};

describe('semente da carreira', () => {
  it('duas carreiras novas com o mesmo clube vivem anos diferentes', () => {
    const [a, b] = ['um', 'dois'].map((seed) => year(F.createFmCareer(CLUB, { seed })));
    // Antes da semente eram 100% iguais. Coincidências de placar contra o mesmo rival na mesma semana ainda acontecem.
    expect(shared(games(a), games(b))).toBeLessThan(0.3);
    expect(shared(champions(a), champions(b))).toBeLessThan(0.7);
    expect(F.getUserClub(a).vrsPoints).not.toBe(F.getUserClub(b).vrsPoints);
  }, 60_000);

  it('a mesma semente dá o mesmo ano, também depois de fechar e abrir o save no meio', () => {
    const start = F.createFmCareer(CLUB, { seed: 'fixa' });
    expect(F.createFmCareer(CLUB, { seed: 'fixa' })).toEqual(start);
    let straight = start, back = reload(start);
    while (straight.season === 1) {
      straight = K.pass(straight);
      back = K.pass(back);
      if (straight.week % 5 === 0) back = reload(back);
    }
    expect(JSON.stringify(reload(back))).toBe(JSON.stringify(reload(straight)));
  }, 60_000);

  it('save sem semente continua sem ela: abrir não muda o futuro de quem já está jogando', () => {
    const old = F.createFmCareer(CLUB, { matchSalt: '111' });
    expect(reload(old)).not.toHaveProperty('seed');
    // O sorteio dele segue sendo só do clube, como antes da semente existir.
    expect(F.getHiddenVices(old.clubs[0], 1, old)).toEqual(F.getHiddenVices(old.clubs[0], 1));
  });

  it('cada carreira nova nasce com uma semente própria', () => {
    const seeds = Array.from({ length: 200 }, () => F.newCareerSeed(1));
    expect(new Set(seeds).size).toBe(200);
    expect(F.createFmCareer(CLUB, { seed: seeds[0] })).toMatchObject({ seed: seeds[0], matchSalt: seeds[0] });
  });
});
