// Dois perfis da mesma pessoa viram um. O que ela conquistou em um aparelho não some por causa do outro.
import { ACHIEVEMENTS, createProfile, levelForXp } from "../../engine/profile";
import type { AchievementId, ProfileMode, UserProfile } from "../../engine/profile";
import { UT_DIVISIONS } from "../../engine/ut/divisions";

const PREFS = ["nick", "country", "stateOrCity", "favoriteClubId", "equippedTitle", "colorMode", "audioMuted", "venuePreview"] as const,
  MODES: ProfileMode[] = ["MANAGER", "SOLO", "UT_PVP", "UT_SQUAD_BATTLE"],
  // Os mesmos tetos do perfil.
  MATCHES = 200,
  TROPHIES = 200,
  CAMPAIGNS = 40;

/** Os números da última versão em que os dois perfis eram um só. */
export type ProfileNote = Pick<UserProfile, (typeof PREFS)[number] | "xp" | "winsByMode"> & { played: number; wins: number; got: AchievementId[] };

export const noteOf = (p: UserProfile): ProfileNote => ({
  ...(Object.fromEntries(PREFS.map((k) => [k, p[k]])) as Pick<UserProfile, (typeof PREFS)[number]>),
  xp: p.xp,
  winsByMode: p.winsByMode,
  played: p.stats.matchesPlayed,
  wins: p.stats.wins,
  got: Object.keys(p.achievements) as AchievementId[],
});

/** Ainda do jeito que o jogo cria. */
export const isBlank = (p: UserProfile) => JSON.stringify(p) === JSON.stringify(createProfile());

const paid = (ids: string[]) => ACHIEVEMENTS.reduce((sum, a) => sum + (ids.includes(a.id) ? a.xp : 0), 0);
const best = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));

/**
 * note: a última versão em comum. Com ela, soma-se o que cada lado andou; sem ela, vale o maior número de cada um, porque
 * não há como saber que parte os dois já tinham em comum.
 */
export function joinProfiles(here: UserProfile, there: UserProfile, note?: ProfileNote): UserProfile {
  const add = (a: number, b: number, from?: number) => (from === undefined ? Math.max(a, b) : Math.max(a, b, a + b - from)),
    [mine, theirs] = [here, there].map((p) => Object.keys(p.achievements) as AchievementId[]),
    fresh = createProfile(),
    // A mesma conquista aberta nos dois lados só paga uma vez.
    twice = paid(mine.filter((id) => theirs.includes(id) && !note?.got.includes(id))),
    [more, less] = here.xp >= there.xp ? [mine, theirs] : [theirs, mine],
    xp = note ? Math.max(here.xp, there.xp, here.xp + there.xp - note.xp - twice) : Math.max(here.xp, there.xp) + paid(less.filter((id) => !more.includes(id))),
    { stats: a } = here,
    { stats: b } = there,
    division = [a.bestUtDivision, b.bestUtDivision].sort((x, y) => UT_DIVISIONS.indexOf(y!) - UT_DIVISIONS.indexOf(x!))[0];
  return {
    ...there,
    // Preferência: a que mudou neste aparelho; se nenhuma mudou, a da conta.
    ...Object.fromEntries(PREFS.map((k) => [k, here[k] !== (note ?? fresh)[k] ? here[k] : there[k]])),
    xp,
    level: levelForXp(xp),
    achievements: Object.fromEntries([...new Set([...theirs, ...mine])].map((id) => [id, [here.achievements[id], there.achievements[id]].filter(Boolean).sort()[0]])),
    trophies: [...there.trophies, ...here.trophies.filter((x) => !there.trophies.some((y) => y.id === x.id))]
      .sort((x, y) => y.wonAt.localeCompare(x.wonAt))
      .slice(0, TROPHIES),
    stats: {
      matchesPlayed: add(a.matchesPlayed, b.matchesPlayed, note?.played),
      wins: add(a.wins, b.wins, note?.wins),
      bestVrsRank: best(a.bestVrsRank, b.bestVrsRank),
      highestRating: Math.max(a.highestRating, b.highestRating),
      bestUtDivision: division,
      campaignHistory: [...b.campaignHistory, ...a.campaignHistory]
        .sort((x, y) => y.matches - x.matches)
        .filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i)
        .slice(0, CAMPAIGNS),
    },
    winsByMode: Object.fromEntries(MODES.map((m) => [m, add(here.winsByMode[m], there.winsByMode[m], note?.winsByMode[m])])) as UserProfile["winsByMode"],
    recordedMatchIds: [...here.recordedMatchIds.filter((id) => !there.recordedMatchIds.includes(id)), ...there.recordedMatchIds].slice(0, MATCHES),
  };
}
