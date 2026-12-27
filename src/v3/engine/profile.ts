// Perfil do usuário, comum aos três modos. Guarda preferências, troféus, conquistas e números consolidados; nunca o
// estado de uma carreira. É lido na abertura do jogo, então não importa o banco de clubes, que é pesado.
import type { VenueThemeId } from '../data/tournaments.ts';
import { clamp } from './career.ts';
import { readSave, writeSave } from './storage.ts';
import type { SaveStorage } from './storage.ts';
import { UT_DIVISIONS } from './ut/divisions.ts';
import type { UtDivision } from './ut/types.ts';

export const PROFILE_SAVE_KEY = 'rtm-v3-profile';
export const DEFAULT_TITLE = 'Novato da Lan';
const MATCH_XP = { win: 120, loss: 60 };
const CAMPAIGN_LIMIT = 40;
const TROPHY_LIMIT = 200;
const RECENT_MATCHES = 200;

export type ProfileMode = 'MANAGER' | 'SOLO' | 'UT_PVP' | 'UT_SQUAD_BATTLE';

export interface ProfileTrophy {
  id: string;
  label: string;
  mode: ProfileMode;
  wonAt: string;
}

export interface ProfileCampaign {
  /** Uma campanha é um clube numa temporada, ou o que o modo definir. */
  id: string;
  mode: ProfileMode;
  label: string;
  season: number;
  matches: number;
  wins: number;
  trophies: string[];
}

export interface ProfileStats {
  matchesPlayed: number;
  wins: number;
  /** null enquanto nenhuma carreira informou o ranking. Menor é melhor. */
  bestVrsRank: number | null;
  highestRating: number;
  bestUtDivision: UtDivision | null;
  /** Mais recente primeiro. */
  campaignHistory: ProfileCampaign[];
}

export type AchievementId =
  | 'PRIMEIRA_VITORIA' | 'CEM_PARTIDAS' | 'TOP_10_VRS' | 'NUMERO_1_VRS' | 'CAMPEAO_DO_MAJOR' | 'PRIMEIRO_TROFEU' | 'SALA_DE_TROFEUS'
  | 'RATING_2' | 'CLUTCH_DE_CINEMA' | 'ACE' | 'PRIMEIRO_CONTRATO' | 'TOP_20_HLTV' | 'NUMERO_1_DO_MUNDO' | 'MVP_DO_MAJOR'
  | 'PRIMEIRA_VITORIA_ONLINE' | 'DIVISAO_5' | 'ELITE_RIVALS' | 'PRIMEIRO_DME' | 'QUIMICA_PERFEITA' | 'CARTA_LENDA' | 'TRES_MUNDOS';

export interface UserProfile {
  version: 1;
  nick: string;
  /** ISO de duas letras. */
  country: string;
  stateOrCity: string;
  /** Id de REAL_CLUBS. */
  favoriteClubId: string | null;
  equippedTitle: string;
  xp: number;
  /** Derivado de xp. */
  level: number;
  colorMode: 'dark' | 'light';
  audioMuted: boolean;
  venuePreview: VenueThemeId | null;
  /** Mais recente primeiro. */
  trophies: ProfileTrophy[];
  /** Data ISO de cada conquista desbloqueada. */
  achievements: Partial<Record<AchievementId, string>>;
  stats: ProfileStats;
  /** Vitórias por modo, para as conquistas que cruzam modos. */
  winsByMode: Record<ProfileMode, number>;
  /** Partidas já somadas: reabrir a tela de resultado não conta de novo. */
  recordedMatchIds: string[];
}

export interface ProfileMatch {
  id: string;
  mode: ProfileMode;
  won: boolean;
  /** Rating 2.1 do jogador (solo) ou do melhor do time. */
  rating?: number;
  vrsRank?: number;
  utDivision?: UtDivision;
  /** Nome do troféu, se a partida valeu título. */
  trophy?: string;
  /** Maior clutch vencido, no número de adversários. */
  clutchAgainst?: number;
  ace?: boolean;
  campaign?: { id: string; label: string; season: number };
  playedAt?: string;
}

export interface Achievement {
  id: AchievementId;
  name: string;
  description: string;
  mode: 'TODOS' | 'MANAGER' | 'SOLO' | 'UT';
  xp: number;
  /** Título liberado para o perfil. */
  title?: string;
  /** Sem check, só abre por unlockAchievement. */
  check?: (profile: UserProfile, match: ProfileMatch) => boolean;
}

const divisionRank = (d: UtDivision | null | undefined) => (d ? UT_DIVISIONS.indexOf(d) : -1);

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'PRIMEIRA_VITORIA', name: 'O primeiro de muitos', description: 'Vença uma partida em qualquer modo.', mode: 'TODOS', xp: 100, check: (p) => p.stats.wins >= 1 },
  { id: 'CEM_PARTIDAS', name: 'Cadeira gasta', description: 'Jogue cem partidas.', mode: 'TODOS', xp: 800, title: 'Veterano', check: (p) => p.stats.matchesPlayed >= 100 },
  { id: 'TRES_MUNDOS', name: 'Três mundos', description: 'Vença como técnico, como jogador e no Ultimate Team.', mode: 'TODOS', xp: 500, title: 'Completo', check: (p) => p.winsByMode.MANAGER > 0 && p.winsByMode.SOLO > 0 && p.winsByMode.UT_PVP + p.winsByMode.UT_SQUAD_BATTLE > 0 },
  { id: 'PRIMEIRO_TROFEU', name: 'Prateleira nova', description: 'Conquiste um título.', mode: 'TODOS', xp: 300, check: (p) => p.trophies.length >= 1 },
  { id: 'SALA_DE_TROFEUS', name: 'Sala de troféus', description: 'Conquiste dez títulos.', mode: 'TODOS', xp: 1000, title: 'Colecionador de Taças', check: (p) => p.trophies.length >= 10 },
  { id: 'CAMPEAO_DO_MAJOR', name: 'Campeão do Major', description: 'Levante o troféu mais pesado do CS.', mode: 'TODOS', xp: 1500, title: 'Campeão do Major', check: (_, m) => !!m.trophy?.startsWith('Major') },
  { id: 'RATING_2', name: 'Fora da curva', description: 'Termine uma partida com rating 2.00 ou mais.', mode: 'TODOS', xp: 400, title: 'Fora da Curva', check: (_, m) => (m.rating ?? 0) >= 2 },
  { id: 'CLUTCH_DE_CINEMA', name: 'Clutch de cinema', description: 'Vença um 1v3 ou maior.', mode: 'TODOS', xp: 400, title: 'Gelo nas Veias', check: (_, m) => (m.clutchAgainst ?? 0) >= 3 },
  { id: 'ACE', name: 'Os cinco', description: 'Um ace na sua partida.', mode: 'TODOS', xp: 250, check: (_, m) => !!m.ace },
  { id: 'TOP_10_VRS', name: 'Top 10 do mundo', description: 'Leve um clube ao top 10 do VRS.', mode: 'MANAGER', xp: 600, check: (_, m) => m.mode === 'MANAGER' && (m.vrsRank ?? 99) <= 10 },
  { id: 'NUMERO_1_VRS', name: 'Ninguém acima', description: 'Leve um clube ao primeiro lugar do VRS.', mode: 'MANAGER', xp: 1200, title: 'Mestre da Prancheta', check: (_, m) => m.mode === 'MANAGER' && m.vrsRank === 1 },
  { id: 'PRIMEIRO_CONTRATO', name: 'Assina aqui', description: 'Feche o primeiro contrato profissional na carreira solo.', mode: 'SOLO', xp: 200 },
  { id: 'TOP_20_HLTV', name: 'Top 20 da DRAFT5', description: 'Termine uma temporada entre os vinte melhores.', mode: 'SOLO', xp: 1000, title: 'Estrela Mundial' },
  { id: 'NUMERO_1_DO_MUNDO', name: 'O melhor do mundo', description: 'Termine uma temporada como número 1 da DRAFT5.', mode: 'SOLO', xp: 2000, title: 'Número 1 do Mundo' },
  { id: 'MVP_DO_MAJOR', name: 'MVP do Major', description: 'Seja o melhor jogador de um Major.', mode: 'SOLO', xp: 1500, title: 'MVP do Major' },
  { id: 'PRIMEIRA_VITORIA_ONLINE', name: 'Contra gente de verdade', description: 'Vença uma partida PvP.', mode: 'UT', xp: 300, check: (p) => p.winsByMode.UT_PVP >= 1 },
  { id: 'DIVISAO_5', name: 'Meio do caminho', description: 'Chegue à Divisão 5 do Rivals.', mode: 'UT', xp: 500, check: (p) => divisionRank(p.stats.bestUtDivision) >= UT_DIVISIONS.indexOf('DIV_5') },
  { id: 'ELITE_RIVALS', name: 'Elite', description: 'Chegue à Elite do Rivals.', mode: 'UT', xp: 2000, title: 'Elite Rivals', check: (p) => p.stats.bestUtDivision === 'ELITE' },
  { id: 'PRIMEIRO_DME', name: 'Quebra-cabeça', description: 'Complete um DME.', mode: 'UT', xp: 150 },
  { id: 'QUIMICA_PERFEITA', name: 'Trinta e três', description: 'Monte um quinteto com química 33.', mode: 'UT', xp: 400, title: 'Alquimista' },
  { id: 'CARTA_LENDA', name: 'Hall da Fama', description: 'Tenha uma carta LENDA no clube.', mode: 'UT', xp: 300 },
];

// ─── Nível ───────────────────────────────────────────────────────────────────

export const MAX_LEVEL = 100;
/** XP total para chegar a um nível: 0, 300, 900, 1800, 3000… */
export const xpForLevel = (level: number) => 150 * level * (level - 1);

export function levelForXp(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  return level;
}

const addXp = (profile: UserProfile, xp: number): UserProfile => ({ ...profile, xp: profile.xp + xp, level: levelForXp(profile.xp + xp) });

// ─── Leitura e gravação ──────────────────────────────────────────────────────

export function createProfile(): UserProfile {
  return {
    version: 1, nick: 'Jogador', country: 'BR', stateOrCity: '', favoriteClubId: null, equippedTitle: DEFAULT_TITLE, xp: 0, level: 1,
    colorMode: 'dark', audioMuted: false, venuePreview: null, trophies: [], achievements: {},
    stats: { matchesPlayed: 0, wins: 0, bestVrsRank: null, highestRating: 0, bestUtDivision: null, campaignHistory: [] },
    winsByMode: { MANAGER: 0, SOLO: 0, UT_PVP: 0, UT_SQUAD_BATTLE: 0 }, recordedMatchIds: [],
  };
}

/** Sempre devolve um perfil: novo quando não há save, completado com os padrões quando faltam campos. */
export function loadProfile(storage?: SaveStorage): UserProfile {
  const base = createProfile();
  const saved = readSave<UserProfile>(
    PROFILE_SAVE_KEY, (p) => p.version === 1 && typeof p.nick === 'string' && Number.isFinite(p.xp) && Array.isArray(p.trophies ?? []), storage,
  );
  if (!saved) return base;
  return {
    ...base, ...saved, level: levelForXp(saved.xp), stats: { ...base.stats, ...saved.stats }, winsByMode: { ...base.winsByMode, ...saved.winsByMode },
  };
}

export const saveProfile = (profile: UserProfile, storage?: SaveStorage): boolean => writeSave(PROFILE_SAVE_KEY, profile, storage);

/** Só o que o usuário edita. XP, troféus e números mudam pelas funções abaixo. */
export type ProfilePatch = Partial<Pick<UserProfile,
  'nick' | 'country' | 'stateOrCity' | 'favoriteClubId' | 'equippedTitle' | 'colorMode' | 'audioMuted' | 'venuePreview'>>;

/** Títulos que o perfil pode usar agora. */
export const getUnlockedTitles = (profile: UserProfile): string[] =>
  [DEFAULT_TITLE, ...ACHIEVEMENTS.flatMap((a) => (a.title && profile.achievements[a.id] ? [a.title] : []))];

/** Campo inválido é ignorado e o anterior fica: nick vazio, país fora do padrão, título ainda bloqueado. */
export function updateProfile(profile: UserProfile, patch: ProfilePatch): UserProfile {
  const next = { ...profile, ...patch };
  const nick = (patch.nick ?? profile.nick).trim().slice(0, 16);
  const country = (patch.country ?? profile.country).trim().toUpperCase();
  return {
    ...next,
    nick: nick || profile.nick, country: /^[A-Z]{2}$/.test(country) ? country : profile.country, stateOrCity: next.stateOrCity.trim().slice(0, 40),
    equippedTitle: getUnlockedTitles(profile).includes(next.equippedTitle) ? next.equippedTitle : profile.equippedTitle,
  };
}

// ─── Progresso ───────────────────────────────────────────────────────────────

/** Desbloqueia e paga o XP uma vez. Já desbloqueada, devolve o mesmo perfil. */
export function unlockAchievement(profile: UserProfile, id: AchievementId, at = new Date().toISOString()): UserProfile {
  const achievement = ACHIEVEMENTS.find((a) => a.id === id);
  if (!achievement || profile.achievements[id]) return profile;
  return addXp({ ...profile, achievements: { ...profile.achievements, [id]: at } }, achievement.xp);
}

function recordCampaign(history: ProfileCampaign[], match: ProfileMatch): ProfileCampaign[] {
  if (!match.campaign) return history;
  const { id, label, season } = match.campaign;
  const current = history.find((c) => c.id === id) ?? { id, mode: match.mode, label, season, matches: 0, wins: 0, trophies: [] };
  const updated: ProfileCampaign = {
    ...current, label, season, matches: current.matches + 1, wins: current.wins + Number(match.won),
    trophies: match.trophy ? [...current.trophies, match.trophy] : current.trophies,
  };
  return [updated, ...history.filter((c) => c.id !== id)].slice(0, CAMPAIGN_LIMIT);
}

/** Soma uma partida de qualquer modo e abre as conquistas que ela completou. A mesma partida só conta uma vez. */
export function recordMatchToProfile(profile: UserProfile, match: ProfileMatch): UserProfile {
  if (profile.recordedMatchIds.includes(match.id)) return profile;
  const at = match.playedAt ?? new Date().toISOString();
  const { stats } = profile;
  const rating = Number.isFinite(match.rating) ? clamp(match.rating!, 0, 5) : 0;
  let next: UserProfile = {
    ...profile,
    recordedMatchIds: [match.id, ...profile.recordedMatchIds].slice(0, RECENT_MATCHES),
    winsByMode: { ...profile.winsByMode, [match.mode]: profile.winsByMode[match.mode] + Number(match.won) },
    trophies: match.trophy
      ? [{ id: `${match.id}-trofeu`, label: match.trophy, mode: match.mode, wonAt: at }, ...profile.trophies].slice(0, TROPHY_LIMIT) : profile.trophies,
    stats: {
      matchesPlayed: stats.matchesPlayed + 1, wins: stats.wins + Number(match.won),
      bestVrsRank: match.vrsRank ? Math.min(stats.bestVrsRank ?? match.vrsRank, match.vrsRank) : stats.bestVrsRank,
      highestRating: Math.max(stats.highestRating, rating),
      bestUtDivision: divisionRank(match.utDivision) > divisionRank(stats.bestUtDivision) ? match.utDivision! : stats.bestUtDivision,
      campaignHistory: recordCampaign(stats.campaignHistory, match),
    },
  };
  next = addXp(next, (match.won ? MATCH_XP.win : MATCH_XP.loss) + Math.round(rating * 40) + (match.trophy ? 400 : 0));
  for (const a of ACHIEVEMENTS) if (a.check?.(next, match)) next = unlockAchievement(next, a.id, at);
  return next;
}
