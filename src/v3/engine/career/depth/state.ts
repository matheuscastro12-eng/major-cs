// Leitura, criação e hidratação de FmCareerState.depth.
import { MAP_IDS } from '../../../data/maps.ts';
import type { RealClub, RealPlayer, RegionId } from '../../../data/realTeams.ts';
import { homeRegion } from '../../../data/tournaments.ts';
import type { MapId } from '../../../types.ts';
import { clamp, hashSeed } from '../../career.ts';
import { absWeek, drawKey, getUserClub } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { rollStaffCandidates } from './staffPool.ts';
import type { FmDepthState, WeekBlocks } from './types.ts';

/** Sorteio estável de 0 a 1 para um assunto de um jogador. */
export const hash01 = (text: string) => (hashSeed(text) % 10007) / 10006;

/** Horas de UTC de cada região. */
export const REGION_UTC: Record<RegionId, number> = { 'BR/SA': -3, EU: 1, CIS: 3, NA: -6, ASIA: 8 };

export const defaultBlocks = (): WeekBlocks => [
  { kind: 'UTILITARIO' }, { kind: 'SCRIM' }, { kind: 'DEMO_REVIEW' }, { kind: 'AIM_DM' }, { kind: 'DESCANSO' },
];

/** Estado inicial. Quem já está no elenco conta como adaptado, com meses de casa. */
export function createDepth(state: FmCareerState): FmDepthState {
  const club = getUserClub(state);
  const now = absWeek(state);
  return {
    knowledge: {}, scouts: [],
    joinedAbsWeek: Object.fromEntries(club.players.map((p) => [p.id, now - (p.academy ? 4 : 10) - Math.round(hash01(`${p.id}-casa`) * (p.academy ? 16 : 90))])),
    languageAdaptation: Object.fromEntries(club.players.map((p) => [p.id, 78 + Math.round(hash01(`${p.id}-idioma`) * 20)])),
    pairAffinity: {}, promises: [],
    playbooks: {}, antiStratPlans: [],
    staffMarket: { refreshedAbsWeek: now, candidates: rollStaffCandidates(drawKey(state), now) },
    schedule: { blocks: defaultBlocks(), active: true, lastRunAbsWeek: null },
    scrims: [], condition: {}, timezone: REGION_UTC[homeRegion(state)],
    trials: [], academyLoans: [], clauses: {}, biddingWars: [], moves: [],
    tables: [], dealMemory: {}, ties: {}, riders: {}, debts: [], soldShares: {}, arrivals: [], comingOffers: [], listed: {}, deskQueue: [], heldContracts: {}, shelf: {},
    // Bônus de Major só vale para vaga conquistada depois do contrato.
    paidMajorKey: majorKey(state),
    press: [], clubRivalries: {},
    bonds: {}, effects: [], arcs: [], said: [], ratings: {},
  };
}

/** Campanha de Major em curso, única entre temporadas. */
export const majorKey = (state: FmCareerState) => (state.majorRun ? `${state.season}-${state.majorRun.cycle}` : null);

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Mesmo formato do padrão? Basta o tipo de cada campo: o conteúdo é escrito só por este módulo. */
function sameShape(value: unknown, base: unknown): boolean {
  if (Array.isArray(base)) return Array.isArray(value);
  if (isRecord(base)) return isRecord(value);
  // paidMajorKey: nulo ou texto.
  if (base === null || typeof base === 'string') return value === null || typeof value === 'string';
  return typeof value === typeof base;
}

/** Save antigo ou parcial ganha o que falta; save completo volta na mesma referência. */
export function hydrateDepth(state: FmCareerState): FmCareerState {
  const base = createDepth(state);
  const saved: Record<string, unknown> = isRecord(state.depth) ? state.depth : {};
  const missing = (Object.keys(base) as (keyof FmDepthState)[]).filter((k) => !(k in saved) || !sameShape(saved[k], base[k]));
  const schedule = saved.schedule as FmDepthState['schedule'] | undefined;
  if (!missing.includes('schedule') && (!Array.isArray(schedule?.blocks) || schedule.blocks.length !== 5)) missing.push('schedule');
  const market = saved.staffMarket as FmDepthState['staffMarket'] | undefined;
  if (!missing.includes('staffMarket') && !Array.isArray(market?.candidates)) missing.push('staffMarket');
  if (!missing.length) {
    // Save de quando o treino era uma sessão avulsa: a agenda passa a valer.
    return schedule!.active ? state : { ...state, depth: { ...state.depth!, schedule: { ...schedule!, active: true } } };
  }
  return { ...state, depth: { ...base, ...saved, ...Object.fromEntries(missing.map((k) => [k, base[k]])) } as FmDepthState };
}

export const getDepth = (state: FmCareerState): FmDepthState => state.depth ?? createDepth(state);
export const withDepth = (state: FmCareerState, change: Partial<FmDepthState>): FmCareerState =>
  ({ ...state, depth: { ...getDepth(state), ...change } });

/** Jogador em qualquer lugar do save: clubes, livres ou base. */
export function findPlayer(state: FmCareerState, playerId: string): { player: RealPlayer; club: RealClub | null } | null {
  for (const club of state.clubs) {
    const player = club.players.find((p) => p.id === playerId);
    if (player) return { player, club };
  }
  const player = state.freeAgents.find((p) => p.id === playerId) ?? state.academy.find((p) => p.id === playerId);
  return player ? { player, club: null } : null;
}

/** Com quem o clube do usuário está conversando, ou testando: ninguém some, se aposenta nem é solto no meio disso. */
export function inTalks(state: FmCareerState): Set<string> {
  const { tables, trials, lineDeals = [] } = getDepth(state);
  return new Set([
    ...[...tables.filter((t) => t.status === 'ABERTA' || t.status === 'ACORDO' || t.status === 'LIGAM'), ...trials].map((x) => x.playerId),
    ...lineDeals.filter((d) => d.status === 'ABERTA').flatMap((d) => d.playerIds),
  ]);
}

export const isMapId = (id: unknown): id is MapId => MAP_IDS.includes(id as MapId);
export const pct = (v: number) => clamp(v, 0, 100);
/** O + 0 troca -0 por 0: o JSON do save não guarda o sinal. */
export const round1 = (v: number) => Math.round(v * 10) / 10 + 0;
