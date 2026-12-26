// O save que não abre não some: fica uma cópia ao lado antes que uma carreira nova grave por cima.
import { describe, expect, it } from 'vitest';
import * as F from './career/fmCareer.ts';

const disk = (text?: string) => {
  const all = new Map<string, string>(text === undefined ? [] : [[F.FM_SAVE_KEY, text]]);
  return { all, getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v) };
};
const ASIDE = `${F.FM_SAVE_KEY}-guardado`;

describe('save que não abre', () => {
  it.each(['{"clubs":[{"id":"furia"', '{"userClubId":"nenhum","clubs":[]}'])('ganha cópia, e a carreira nova não a apaga: %s', (text) => {
    const d = disk(text);
    expect([F.openFmCareer(d), F.hasUnreadCareer(d), d.all.get(ASIDE)]).toEqual([null, true, text]);
    expect(F.saveFmCareer(F.createFmCareer('mibr'), d)).toBe(true);
    expect([d.all.get(ASIDE), F.hasUnreadCareer(d), F.openFmCareer(d)?.userClubId]).toEqual([text, false, 'mibr']);
  });

  it('sem save, ou com um que abre, nada é guardado', () => {
    const none = disk(), fine = disk(JSON.stringify(F.createFmCareer('mibr')));
    expect([F.openFmCareer(none), F.hasUnreadCareer(none), none.all.size]).toEqual([null, false, 0]);
    expect([F.openFmCareer(fine)?.userClubId, F.hasUnreadCareer(fine), fine.all.size]).toEqual(['mibr', false, 1]);
  });

  it('sem espaço para a cópia, o jogo abre do mesmo jeito', () => {
    const d = { ...disk('{quebrado'), setItem: () => { throw new Error('cheio'); } };
    expect([F.openFmCareer(d), F.hasUnreadCareer(d)]).toEqual([null, false]);
  });
});
