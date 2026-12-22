// Passe de Temporada: gratuito, vinte níveis, uma temporada por trimestre. Não existe trilha paga.
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import type { UtMatchReport } from './performance.ts';
import { weekOf } from './totw.ts';
import type { UtCard, UtMatchRecord, UtResult, UtState } from './types.ts';

export const SEASON_PASS_LEVELS = 20;
export const XP_PER_LEVEL = 400;

export interface SeasonPassTier {
  /** 1..20. */
  level: number;
  xp: number;
  reward: UtReward;
}

const REWARDS: UtReward[] = [
  { coins: 1_500 }, { packs: { BRONZE: 1 } }, { cosmeticIds: ['banner-arena'] }, { coins: 3_000 }, { capsules: { MAJOR: 1 } },
  { packs: { OURO_RMR: 1 } }, { cosmeticIds: ['sticker-rush-holo'] }, { coins: 5_000 }, { capsules: { MAJOR: 2 } }, { draw: 'TOTW' },
  { coins: 6_000 }, { cosmeticIds: ['luva-lagoa'] }, { packs: { OURO_RMR: 2 } }, { coins: 8_000 }, { cosmeticIds: ['faca-rubi'] },
  { packs: { MAJOR_FOIL: 1 } }, { coins: 10_000 }, { draw: 'MAJOR_MVP' }, { packs: { MAJOR_FOIL: 1 }, coins: 5_000 }, { templateId: 'icon-niko-prime' },
];
export const SEASON_PASS_TIERS: SeasonPassTier[] = REWARDS.map((reward, i) => ({ level: i + 1, xp: (i + 1) * XP_PER_LEVEL, reward }));

export type MissionMetric = 'matches' | 'wins' | 'kills' | 'entryKills' | 'clutches' | 'flashAssists' | 'sbcs';

export interface UtMission {
  id: string;
  period: 'DIARIA' | 'SEMANAL';
  label: string;
  metric: MissionMetric;
  target: number;
  xp: number;
}

export const UT_MISSIONS: UtMission[] = [
  { id: 'd-jogar', period: 'DIARIA', label: 'Jogue 2 partidas', metric: 'matches', target: 2, xp: 80 },
  { id: 'd-vencer', period: 'DIARIA', label: 'Vença 1 partida', metric: 'wins', target: 1, xp: 80 },
  { id: 'd-abates', period: 'DIARIA', label: 'Some 100 abates com o quinteto', metric: 'kills', target: 100, xp: 100 },
  { id: 's-vencer', period: 'SEMANAL', label: 'Vença 7 partidas', metric: 'wins', target: 7, xp: 350 },
  { id: 's-entry', period: 'SEMANAL', label: 'Abra 40 rounds com o primeiro abate', metric: 'entryKills', target: 40, xp: 250 },
  { id: 's-clutch', period: 'SEMANAL', label: 'Vença 3 clutches', metric: 'clutches', target: 3, xp: 250 },
  { id: 's-flash', period: 'SEMANAL', label: 'Some 20 flash assists', metric: 'flashAssists', target: 20, xp: 200 },
  { id: 's-dme', period: 'SEMANAL', label: 'Complete 1 DME', metric: 'sbcs', target: 1, xp: 200 },
];

export interface SeasonPassState {
  /** "2026-T4". */
  seasonId: string;
  xp: number;
  /** Níveis já resgatados. */
  claimed: number[];
  day: string;
  week: string;
  /** Progresso por id de missão. */
  missions: Record<string, number>;
}

export function seasonOf(now: number): string {
  const date = new Date(now);
  return `${date.getUTCFullYear()}-T${Math.floor(date.getUTCMonth() / 3) + 1}`;
}
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

export const seasonPassLevel = (pass: Pick<SeasonPassState, 'xp'>): number => Math.min(SEASON_PASS_LEVELS, Math.floor(pass.xp / XP_PER_LEVEL));

/** Zera as missões vencidas e troca de temporada. Só leitura: o que ficou por resgatar é pago por rollSeasonPass. */
export function getSeasonPass(state: UtState, now = Date.now()): SeasonPassState {
  const [seasonId, day, week] = [seasonOf(now), dayOf(now), weekOf(now)];
  const old = state.seasonPass;
  if (!old) return { seasonId, xp: 0, claimed: [], day, week, missions: {} };
  const kept = Object.fromEntries(Object.entries(old.missions).filter(([id]) => (UT_MISSIONS.find((m) => m.id === id)?.period === 'DIARIA' ? old.day === day : old.week === week)));
  return old.seasonId === seasonId ? { ...old, day, week, missions: kept } : { seasonId, xp: 0, claimed: [], day, week, missions: kept };
}

const unclaimed = (pass: SeasonPassState) => SEASON_PASS_TIERS.filter((t) => t.level <= seasonPassLevel(pass) && !pass.claimed.includes(t.level));

/** Virou a temporada: paga o que ficou para trás, para ninguém perder prêmio por não ter aberto a tela. */
function rollSeasonPass(state: UtState, now: number): UtState {
  const old = state.seasonPass;
  let next = state;
  if (old && old.seasonId !== seasonOf(now)) for (const t of unclaimed(old)) next = grantReward(next, t.reward, `passe-${old.seasonId}-${t.level}`, now).state;
  return { ...next, seasonPass: getSeasonPass(state, now) };
}

export function addSeasonPassXp(state: UtState, xp: number, now = Date.now()): UtState {
  if (!Number.isFinite(xp) || xp <= 0) return state;
  const rolled = rollSeasonPass(state, now);
  return { ...rolled, seasonPass: { ...rolled.seasonPass!, xp: rolled.seasonPass!.xp + Math.round(xp) } };
}

/** Soma nas missões abertas e credita o XP das que fecharam agora. */
export function advanceMissions(state: UtState, gains: Partial<Record<MissionMetric, number>>, now = Date.now()): UtState {
  const rolled = rollSeasonPass(state, now);
  const missions = { ...rolled.seasonPass!.missions };
  let xp = 0;
  for (const m of UT_MISSIONS) {
    const before = missions[m.id] ?? 0;
    const gain = gains[m.metric] ?? 0;
    if (!gain || before >= m.target) continue;
    missions[m.id] = Math.min(m.target, before + gain);
    if (missions[m.id] >= m.target) xp += m.xp;
  }
  return addSeasonPassXp({ ...rolled, seasonPass: { ...rolled.seasonPass!, missions } }, xp, now);
}

/** Missões com o progresso de hoje e desta semana. */
export function getMissions(state: UtState, now = Date.now()): (UtMission & { current: number; done: boolean })[] {
  const { missions } = getSeasonPass(state, now);
  return UT_MISSIONS.map((m) => ({ ...m, current: missions[m.id] ?? 0, done: (missions[m.id] ?? 0) >= m.target }));
}

const MATCH_XP: Record<UtMatchRecord['mode'], [win: number, loss: number]> = {
  PVP: [160, 80], RIVALS: [120, 60], ARENA: [100, 50], SUICO: [160, 80], SQUAD_BATTLE: [100, 50], DRAFT: [130, 65], WEEKEND_MAJOR: [150, 75],
};

/** Qualquer partida que vale passa por aqui uma vez. */
export function recordPassMatch(state: UtState, mode: UtMatchRecord['mode'], report: UtMatchReport, now: number): UtState {
  const sum = (key: 'kills' | 'entryKills' | 'clutches' | 'flashAssists') => report.lines.reduce((total, l) => total + l[key], 0);
  const played = advanceMissions(state, {
    matches: 1, wins: Number(report.won), kills: sum('kills'), entryKills: sum('entryKills'), clutches: sum('clutches'), flashAssists: sum('flashAssists'),
  }, now);
  return addSeasonPassXp(played, MATCH_XP[mode][report.won ? 0 : 1], now);
}

export function claimSeasonPassTier(state: UtState, level: number, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  const refuse = (message: string) => ({ state, ok: false, message, cards: [] });
  const tier = SEASON_PASS_TIERS.find((t) => t.level === level);
  if (!tier) return refuse('Nível desconhecido.');
  const pass = getSeasonPass(state, now);
  if (pass.claimed.includes(level)) return refuse('Você já resgatou este nível.');
  if (seasonPassLevel(pass) < level) return refuse(`Faltam ${(tier.xp - pass.xp).toLocaleString('pt-BR')} XP para o nível ${level}.`);
  const rolled = rollSeasonPass(state, now);
  const granted = grantReward({ ...rolled, seasonPass: { ...pass, claimed: [...pass.claimed, level] } }, tier.reward, `passe-${pass.seasonId}-${level}`, now);
  return { ...granted, ok: true, message: `Nível ${level}: ${describeReward(tier.reward)}.` };
}
