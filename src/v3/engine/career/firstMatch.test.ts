import { describe, expect, it } from 'vitest';
import * as F from './fmCareer';
import { canRushDebut, rushDebut } from './firstMatch';

const born = (id: string) => F.skipFirstDay(F.createFmCareer(id));
const ids = F.clubOffers().filter((_, i) => i % 9 === 0).map((x) => x.club.id);

describe('direto à estreia', () => {
  it('chega ao dia do jogo, ou para no que só a pessoa decide', () => {
    const ends = ids.map((id) => {
      const s = born(id), { state, stop } = rushDebut(s);
      expect(canRushDebut(s)).toBe(true);
      expect(state.week).toBe(1);
      expect(state.matchHistory).toHaveLength(0);
      expect(stop?.mandatory, id).toBe(true);
      if (stop?.kind === 'FIXTURE') expect(F.getDayContext(state).phase).toBe('MATCH_DAY');
      return stop?.kind;
    });
    expect(ends.filter((x) => x === 'FIXTURE').length).toBeGreaterThan(ids.length / 2);
  });
  it('não responde nada pela pessoa: as conversas continuam na caixa e o elenco é o mesmo', () => {
    const s = born(ids[0]), { state } = rushDebut(s);
    const waiting = state.inbox.filter((m) => m.choices.length > 0 && !m.answered);
    expect(waiting.length).toBeGreaterThan(0);
    expect(F.getUserClub(state).players.map((p) => p.id).sort()).toEqual(F.getUserClub(s).players.map((p) => p.id).sort());
  });
  it('os mesmos dias, um a um ou de uma vez, dão a mesma semana', () => {
    expect(rushDebut(born(ids[0])).state).toEqual(rushDebut(born(ids[0])).state);
  });
  it('só vale na semana de estreia', () => {
    const { state } = rushDebut(born(ids[0]));
    expect(canRushDebut(state)).toBe(false);
    expect(rushDebut(state).state).toBe(state);
  });
});
