import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS, createProfile, DEFAULT_TITLE, getUnlockedTitles, levelForXp, loadProfile, PROFILE_SAVE_KEY, recordMatchToProfile,
  saveProfile, unlockAchievement, updateProfile, xpForLevel,
} from './profile.ts';
import type { ProfileMatch } from './profile.ts';
import type { SaveStorage } from './storage.ts';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[PROFILE_SAVE_KEY, initial]]);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) } satisfies SaveStorage;
}
const at = '2026-12-22T00:00:00.000Z';
const match = (extra: Partial<ProfileMatch> = {}): ProfileMatch => ({ id: 'm1', mode: 'MANAGER', won: true, playedAt: at, ...extra });

describe('perfil global', () => {
  it('vai e volta pelo save, e sobrevive a save corrompido ou antigo', () => {
    const storage = memory();
    const p = updateProfile(createProfile(), { nick: ' Matheus ', stateOrCity: 'Recife', favoriteClubId: 'furia', colorMode: 'light', audioMuted: true, venuePreview: 'rio' });
    expect(p).toMatchObject({ nick: 'Matheus', country: 'BR', favoriteClubId: 'furia', colorMode: 'light', audioMuted: true, venuePreview: 'rio' });
    expect(saveProfile(p, storage)).toBe(true);
    expect(loadProfile(storage)).toEqual(p);
    expect(PROFILE_SAVE_KEY).toBe('rtm-v3-profile');
    for (const broken of ['{', 'null', '[]', '{"version":2}']) expect(loadProfile(memory(broken))).toEqual(createProfile());
    const partial = loadProfile(memory(JSON.stringify({ version: 1, nick: 'velho', xp: 900, stats: { wins: 4 } })));
    expect(partial).toMatchObject({ nick: 'velho', level: 3, stats: { wins: 4, matchesPlayed: 0 }, colorMode: 'dark' });
    expect(loadProfile()).toEqual(createProfile());
  });

  it('ignora campo inválido e só equipa título desbloqueado', () => {
    const p = createProfile();
    expect(updateProfile(p, { nick: '   ', country: 'Brasil', equippedTitle: 'Campeão do Major' })).toEqual(p);
    const champion = unlockAchievement(p, 'CAMPEAO_DO_MAJOR', at);
    expect(getUnlockedTitles(champion)).toEqual([DEFAULT_TITLE, 'Campeão do Major']);
    expect(updateProfile(champion, { equippedTitle: 'Campeão do Major' }).equippedTitle).toBe('Campeão do Major');
  });

  it('consolida os três modos e conta cada partida uma vez', () => {
    let p = recordMatchToProfile(createProfile(), match({ rating: 1.31, vrsRank: 22, campaign: { id: 'fm-1', label: 'Brasa', season: 1 } }));
    expect(p.stats).toMatchObject({ matchesPlayed: 1, wins: 1, bestVrsRank: 22, highestRating: 1.31 });
    expect(p.achievements.PRIMEIRA_VITORIA).toBe(at);
    expect(recordMatchToProfile(p, match())).toBe(p);
    p = recordMatchToProfile(p, match({ id: 'm2', won: false, vrsRank: 30, rating: 0.8, campaign: { id: 'fm-1', label: 'Brasa', season: 1 } }));
    expect(p.stats).toMatchObject({ matchesPlayed: 2, wins: 1, bestVrsRank: 22, highestRating: 1.31 });
    expect(p.stats.campaignHistory).toEqual([{ id: 'fm-1', mode: 'MANAGER', label: 'Brasa', season: 1, matches: 2, wins: 1, trophies: [] }]);
    p = recordMatchToProfile(p, match({ id: 'm3', mode: 'SOLO', trophy: 'Major Austin', clutchAgainst: 3, rating: 2.1, ace: true }));
    p = recordMatchToProfile(p, match({ id: 'm4', mode: 'UT_PVP', utDivision: 'DIV_4' }));
    p = recordMatchToProfile(p, match({ id: 'm5', mode: 'UT_PVP', won: false, utDivision: 'DIV_7' }));
    expect(p.stats.bestUtDivision).toBe('DIV_4');
    expect(p.trophies[0]).toMatchObject({ label: 'Major Austin', mode: 'SOLO', wonAt: at });
    expect(Object.keys(p.achievements)).toEqual(expect.arrayContaining([
      'CAMPEAO_DO_MAJOR', 'CLUTCH_DE_CINEMA', 'RATING_2', 'ACE', 'TRES_MUNDOS', 'PRIMEIRA_VITORIA_ONLINE', 'DIVISAO_5',
    ]));
    expect(p.achievements.TOP_10_VRS).toBeUndefined();
    expect(p.level).toBe(levelForXp(p.xp));
    expect(p.level).toBeGreaterThan(3);
  });

  it('conquista paga XP uma vez, e o nível segue a curva', () => {
    const once = unlockAchievement(createProfile(), 'PRIMEIRO_DME', at);
    expect(once.xp).toBe(150);
    expect(unlockAchievement(once, 'PRIMEIRO_DME')).toBe(once);
    expect([0, 299, 300, 899, 900].map(levelForXp)).toEqual([1, 1, 2, 2, 3]);
    for (let level = 1; level < 100; level++) expect(levelForXp(xpForLevel(level))).toBe(level);
    expect(levelForXp(1e12)).toBe(100);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });
});
