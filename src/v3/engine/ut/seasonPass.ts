// Passe de Temporada: vinte níveis, uma temporada por trimestre. A trilha grátis é de todos; a Premium abre com moedas
// ganhas jogando. Nada neste módulo cobra dinheiro.
import { UT_DIVISIONS } from './divisions.ts';
import { describeReward, grantReward, rewardStoreValue } from './rewards.ts';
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
  /** Só com a trilha Premium aberta. */
  premiumReward: UtReward;
}

const REWARDS: UtReward[] = [
  { coins: 1_500 }, { packs: { BRONZE: 1 } }, { cosmeticIds: ['banner-arena'] }, { coins: 3_000 }, { capsules: { MAJOR: 1 } },
  { packs: { OURO_RMR: 1 } }, { cosmeticIds: ['sticker-rush-holo'] }, { coins: 5_000 }, { capsules: { MAJOR: 2 } }, { draw: 'TOTW' },
  { coins: 6_000 }, { cosmeticIds: ['luva-lagoa'] }, { packs: { OURO_RMR: 2 } }, { coins: 8_000 }, { cosmeticIds: ['faca-rubi'] },
  { packs: { MAJOR_FOIL: 1 } }, { coins: 10_000 }, { draw: 'MAJOR_MVP' }, { packs: { MAJOR_FOIL: 1 }, coins: 5_000 }, { templateId: 'icon-niko-prime' },
];
const PREMIUM_REWARDS: UtReward[] = [
  { packs: { OURO_RMR: 1 } }, { evoTickets: 1 }, { cosmeticIds: ['banner-ouro-negro'] }, { capsules: { AUTOGRAFOS: 1 } }, { packs: { MAJOR_FOIL: 1 } },
  { coins: 5_000 }, { cosmeticIds: ['sticker-gg-ouro'] }, { evoTickets: 2 }, { packs: { OURO_RMR: 1 } }, { capsules: { ICONES: 1 } },
  { coins: 6_000 }, { cosmeticIds: ['luva-aurora'] }, { packs: { MAJOR_FOIL: 1 } }, { draw: 'TOTW' }, { cosmeticIds: ['faca-aurora'] },
  { capsules: { AUTOGRAFOS: 2 } }, { coins: 9_000 }, { packs: { LENDAS_BR: 1 } }, { packs: { MAJOR_FOIL: 1 }, evoTickets: 2 }, { draw: 'ICONE' },
];
export const SEASON_PASS_TIERS: SeasonPassTier[] = REWARDS.map((reward, i) => ({ level: i + 1, xp: (i + 1) * XP_PER_LEVEL, reward, premiumReward: PREMIUM_REWARDS[i] }));

/** Em moedas do jogo. */
export const PREMIUM_PASS_PRICE = 60_000;
/** Multiplica o XP de partida. O de missão não muda. */
export const PREMIUM_XP_BONUS = 1.2;
/** Moedas, packs e cápsulas da trilha a preço de loja. Cartas, cosméticos e tickets vêm por cima. */
export const premiumPassStoreValue = (): number => SEASON_PASS_TIERS.reduce((sum, t) => sum + rewardStoreValue(t.premiumReward), 0);

export type MissionMetric = 'matches' | 'wins' | 'kills' | 'entryKills' | 'clutches' | 'flashAssists' | 'sbcs' | 'packs';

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

export interface SeasonMilestone {
  id: string;
  label: string;
  /** "division" olha a divisão do clube, em vez de somar partidas. */
  metric: MissionMetric | 'division';
  target: number;
  xp: number;
}

/** Atravessam a temporada inteira. A meta de divisão é a posição em UT_DIVISIONS. */
export const SEASON_MILESTONES: SeasonMilestone[] = [
  { id: 't-vencer', label: 'Vença 25 partidas na temporada', metric: 'wins', target: 25, xp: 600 },
  { id: 't-dme', label: 'Conclua 5 DMEs', metric: 'sbcs', target: 5, xp: 400 },
  { id: 't-divisao', label: 'Chegue à Divisão 5 no Rivals', metric: 'division', target: UT_DIVISIONS.indexOf('DIV_5'), xp: 500 },
  { id: 't-packs', label: 'Abra 10 packs', metric: 'packs', target: 10, xp: 300 },
  { id: 't-clutch', label: 'Vença 15 clutches', metric: 'clutches', target: 15, xp: 400 },
  { id: 't-jogar', label: 'Jogue 60 partidas', metric: 'matches', target: 60, xp: 600 },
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
  /** Progresso dos marcos de temporada. */
  milestones?: Record<string, number>;
  premiumUnlocked?: boolean;
  /** Níveis Premium já resgatados. */
  premiumClaimed?: number[];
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
const unclaimedPremium = (pass: SeasonPassState) =>
  (pass.premiumUnlocked ? SEASON_PASS_TIERS.filter((t) => t.level <= seasonPassLevel(pass) && !pass.premiumClaimed?.includes(t.level)) : []);

/** Quantos prêmios esperam, nas duas trilhas. */
export const claimablePassRewards = (state: UtState, now = Date.now()): number => {
  const pass = getSeasonPass(state, now);
  return unclaimed(pass).length + unclaimedPremium(pass).length;
};

/** Virou a temporada: paga o que ficou para trás, para ninguém perder prêmio por não ter aberto a tela. */
function rollSeasonPass(state: UtState, now: number): UtState {
  const old = state.seasonPass;
  let next = state;
  if (old && old.seasonId !== seasonOf(now)) {
    for (const t of unclaimed(old)) next = grantReward(next, t.reward, `passe-${old.seasonId}-${t.level}`, now).state;
    for (const t of unclaimedPremium(old)) next = grantReward(next, t.premiumReward, `passe-premium-${old.seasonId}-${t.level}`, now).state;
  }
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
  const old = rolled.seasonPass!.milestones ?? {};
  const milestones = { ...old };
  for (const m of SEASON_MILESTONES) {
    const before = old[m.id] ?? 0;
    if (before >= m.target) continue;
    const after = Math.min(m.target, m.metric === 'division' ? UT_DIVISIONS.indexOf(state.division) : before + (gains[m.metric] ?? 0));
    if (after === before) continue;
    milestones[m.id] = after;
    if (after >= m.target) xp += m.xp;
  }
  const moved = SEASON_MILESTONES.some((m) => milestones[m.id] !== old[m.id]);
  return addSeasonPassXp({ ...rolled, seasonPass: { ...rolled.seasonPass!, missions, ...(moved ? { milestones } : {}) } }, xp, now);
}

/** Missões com o progresso de hoje e desta semana. */
export function getMissions(state: UtState, now = Date.now()): (UtMission & { current: number; done: boolean })[] {
  const { missions } = getSeasonPass(state, now);
  return UT_MISSIONS.map((m) => ({ ...m, current: missions[m.id] ?? 0, done: (missions[m.id] ?? 0) >= m.target }));
}

export function getSeasonMilestones(state: UtState, now = Date.now()): (SeasonMilestone & { current: number; done: boolean })[] {
  const { milestones = {} } = getSeasonPass(state, now);
  return SEASON_MILESTONES.map((m) => ({ ...m, current: milestones[m.id] ?? 0, done: (milestones[m.id] ?? 0) >= m.target }));
}

/** Primeiro instante da próxima temporada. */
export function seasonEndsAt(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), (Math.floor(date.getUTCMonth() / 3) + 1) * 3, 1);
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
  return addSeasonPassXp(played, MATCH_XP[mode][report.won ? 0 : 1] * (played.seasonPass?.premiumUnlocked ? PREMIUM_XP_BONUS : 1), now);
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

// ─── Trilha Premium ──────────────────────────────────────────────────────────

/** Abre a trilha Premium desta temporada. Vale também para os níveis já alcançados. */
export function unlockPremiumPass(state: UtState, now = Date.now()): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  if (getSeasonPass(state, now).premiumUnlocked) return refuse('A trilha Premium já está aberta nesta temporada.');
  if (state.utCoins < PREMIUM_PASS_PRICE) return refuse(`Faltam ${(PREMIUM_PASS_PRICE - state.utCoins).toLocaleString('pt-BR')} moedas.`);
  const rolled = rollSeasonPass(state, now);
  return {
    state: { ...rolled, utCoins: rolled.utCoins - PREMIUM_PASS_PRICE, seasonPass: { ...rolled.seasonPass!, premiumUnlocked: true } }, ok: true,
    message: 'Trilha Premium aberta até o fim da temporada.',
  };
}

export function claimSeasonPassPremiumTier(state: UtState, level: number, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  const refuse = (message: string) => ({ state, ok: false, message, cards: [] });
  const tier = SEASON_PASS_TIERS.find((t) => t.level === level);
  if (!tier) return refuse('Nível desconhecido.');
  const pass = getSeasonPass(state, now);
  if (!pass.premiumUnlocked) return refuse('Abra a trilha Premium primeiro.');
  if (pass.premiumClaimed?.includes(level)) return refuse('Você já resgatou este nível.');
  if (seasonPassLevel(pass) < level) return refuse(`Faltam ${(tier.xp - pass.xp).toLocaleString('pt-BR')} XP para o nível ${level}.`);
  const rolled = rollSeasonPass(state, now);
  const granted = grantReward(
    { ...rolled, seasonPass: { ...pass, premiumClaimed: [...(pass.premiumClaimed ?? []), level] } }, tier.premiumReward, `passe-premium-${pass.seasonId}-${level}`, now,
  );
  return { ...granted, ok: true, message: `Premium ${level}: ${describeReward(tier.premiumReward)}.` };
}

/** Todos os níveis alcançados, nas trilhas abertas. */
export function claimAllSeasonPass(state: UtState, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  const pass = getSeasonPass(state, now);
  const claims = [...unclaimed(pass).map((t) => [claimSeasonPassTier, t.level] as const), ...unclaimedPremium(pass).map((t) => [claimSeasonPassPremiumTier, t.level] as const)];
  if (!claims.length) return { state, ok: false, message: 'Nada para resgatar agora.', cards: [] };
  let next = state;
  const cards: UtCard[] = [];
  for (const [claim, level] of claims) {
    const paid = claim(next, level, now);
    next = paid.state;
    cards.push(...paid.cards);
  }
  return { state: next, ok: true, cards, message: `${claims.length} ${claims.length === 1 ? 'prêmio resgatado' : 'prêmios resgatados'}.` };
}
