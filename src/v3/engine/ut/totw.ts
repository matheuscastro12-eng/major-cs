// Cartas Em Chamas: a formação da semana, no estilo da HLTV. A semana define a seleção, então jogo e servidor chegam
// aos mesmos cinco nomes sem trocar mensagem.
import { makeRng } from '../../../engine/rng.ts';
import { ACTIVE_DUTY_MAPS, MAP_IDS } from '../../data/maps.ts';
import type { MapId, PlayerRole } from '../../types.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { decimalText, hashSeed } from '../career.ts';
import { averageOverall, computeUtChemistry, createUtCard, getUtTemplate, UT_CARD_CATALOG, utMarketValue } from './cards.ts';
import { addCards } from './store.ts';
import type { UtCard, UtResult, UtSquadBattle, UtState } from './types.ts';

/** Pontos de overall enquanto a semana durar. */
export const FIRE_BOOST = 3;
const DAY_MS = 86_400_000;

export interface OnFirePlayer {
  playerId: string;
  nick: string;
  role: PlayerRole;
  nationality: string;
  clubName: string;
  week: string;
  /** Rating da semana dentro do jogo. */
  weeklyRating: number;
  reason: string;
}

/** Semana ISO em UTC: "2026-W52". Vira na segunda-feira. */
export function weekOf(now: number): string {
  const date = new Date(now);
  // A quinta-feira decide a que ano a semana pertence.
  const thursday = Math.floor(now / DAY_MS) + 3 - ((date.getUTCDay() + 6) % 7);
  const year = new Date(thursday * DAY_MS).getUTCFullYear();
  const week = 1 + Math.floor((thursday - Date.UTC(year, 0, 1) / DAY_MS) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Próxima segunda-feira, 00:00 UTC: a hora em que Rivals, Squad Battles, missões e Seleção da Semana viram. */
export function nextWeekReset(now: number): number {
  const day = Math.floor(now / DAY_MS);
  return (day + 7 - ((new Date(now).getUTCDay() + 6) % 7)) * DAY_MS;
}
export const nextDayReset = (now: number): number => (Math.floor(now / DAY_MS) + 1) * DAY_MS;

const REASONS: Record<PlayerRole, string> = {
  IGL: 'leu o adversário e ainda abriu espaço no placar', AWP: 'segurou os bombs sozinho com a AWP', ENTRY: 'abriu quase todo round que importava',
  LURKER: 'apareceu nas costas na hora certa', ANCHOR: 'não deixou o bomb cair',
};

const PLAYERS = UT_CARD_CATALOG.filter((t) => t.rarity === 'BASE');
let cached: { week: string; team: OnFirePlayer[] } | null = null;

/** A forma de todo jogador na semana. A ordem do sorteio é fixa: titulares e banco saem da mesma lista. */
function formOf(week: string) {
  const rng = makeRng(hashSeed(`em-chamas-${week}`));
  return PLAYERS.map((t) => ({ t, rating: t.stats.rating + rng() * 0.45, maps: 3 + Math.floor(rng() * 5) }));
}

/** Um jogador por função: o rating de carreira pesa, a semana decide. */
export function teamOfTheWeek(week: string): OnFirePlayer[] {
  if (cached?.week === week) return cached.team;
  const form = formOf(week);
  const team = PLAYER_ROLES.map((role): OnFirePlayer => {
    const { t, rating, maps } = form.filter((f) => f.t.role === role).reduce((a, b) => (b.rating > a.rating ? b : a));
    const weeklyRating = Math.round(rating * 100) / 100;
    return {
      playerId: t.playerId, nick: t.nick, role, nationality: t.nationality, clubName: t.realClubName, week, weeklyRating,
      reason: `Formação da Semana: ${decimalText(weeklyRating)} de rating em ${maps} mapas, ${REASONS[role]}.`,
    };
  });
  cached = { week, team };
  return team;
}

export interface TotwFeature {
  playerId: string;
  nick: string;
  role: PlayerRole;
  clubName: string;
  /** Carta da Seleção para os titulares, BASE para o banco. */
  overall: number;
  rating: number;
  adr: number;
  kd: number;
  impact: number;
  maps: number;
  bestMap: MapId;
  /** Selo curto: "MVP da semana". */
  badge: string;
  /** Uma linha: "1,34 de rating na Mirage". */
  headline: string;
}

const BADGES: Record<PlayerRole, string> = { IGL: 'Prancheta da semana', AWP: 'AWP da semana', ENTRY: 'Abridor da semana', LURKER: 'Sombra da semana', ANCHOR: 'Muralha da semana' };

/** Os cinco titulares e um reserva por função, com os números da semana dentro do jogo. */
export function totwShowcase(week: string): { starters: TotwFeature[]; bench: TotwFeature[] } {
  const form = formOf(week);
  const starters = teamOfTheWeek(week);
  const mvp = starters.reduce((a, b) => (b.weeklyRating > a.weeklyRating ? b : a)).playerId;
  const feature = ({ t, rating, maps }: (typeof form)[number], starter: boolean): TotwFeature => {
    const rng = makeRng(hashSeed(`numeros-${week}-${t.playerId}`));
    const gain = rating - t.stats.rating;
    const peak = decimalText(rating + 0.08 + rng() * 0.2);
    const bestMap = MAP_IDS[Math.floor(rng() * MAP_IDS.length)];
    return {
      playerId: t.playerId, nick: t.nick, role: t.role, clubName: t.realClubName, overall: getUtTemplate(`${starter ? 'totw' : 'base'}-${t.playerId}`)!.overall,
      rating: Math.round(rating * 100) / 100, adr: Math.round((t.stats.adr + gain * 42) * 10) / 10, kd: Math.round((rating * 1.04 - 0.03 + rng() * 0.06) * 100) / 100,
      impact: Math.round((t.stats.impact + gain * 1.1) * 100) / 100, maps, bestMap,
      badge: starter ? (t.playerId === mvp ? 'MVP da semana' : BADGES[t.role]) : 'Banco da semana',
      headline: `${peak} de rating na ${ACTIVE_DUTY_MAPS.find((m) => m.id === bestMap)!.displayName}`,
    };
  };
  const of = (role: PlayerRole) => form.filter((f) => f.t.role === role).sort((a, b) => b.rating - a.rating);
  return {
    starters: starters.map((p) => feature(form.find((f) => f.t.playerId === p.playerId)!, true)),
    bench: PLAYER_ROLES.map((role) => feature(of(role).find((f) => !starters.some((p) => p.playerId === f.t.playerId))!, false)),
  };
}

/** Vale para qualquer edição do jogador, inclusive a evoluída. Sem semana não há bônus. */
export const fireBoostOf = (card: Pick<UtCard, 'playerId'>, week?: string | null): number =>
  (week && teamOfTheWeek(week).some((p) => p.playerId === card.playerId) ? FIRE_BOOST : 0);
/** O overall com que a carta joga nesta semana, antes da química: o número do rosto dela. */
export const weekOverall = (card: Pick<UtCard, 'playerId' | 'overall'>, week: string): number => card.overall + fireBoostOf(card, week);

/** Marca as cartas em chamas para a tela e limpa marcas de semanas passadas. */
export function withFire(cards: UtCard[], week: string): UtCard[] {
  const team = teamOfTheWeek(week);
  return cards.map((card) => {
    const star = team.find((p) => p.playerId === card.playerId);
    if (star) return { ...card, isOnFire: true, fireBoost: FIRE_BOOST, totwWeek: week, fireReason: star.reason };
    if (!card.isOnFire) return card;
    const clean = { ...card };
    delete clean.isOnFire;
    delete clean.fireBoost;
    delete clean.totwWeek;
    delete clean.fireReason;
    return clean;
  });
}

// ─── Contratação e desafio ───────────────────────────────────────────────────

/** Ágio sobre o valor de leilão: a semana está cara para quem está em chamas. */
const TOTW_MARKUP = 1.6;

/** Preço da carta BASE do jogador da semana, direto com o clube. */
export const totwPrice = (player: Pick<OnFirePlayer, 'playerId'>): number =>
  Math.round((utMarketValue(getUtTemplate(`base-${player.playerId}`)!) * TOTW_MARKUP) / 50) * 50;

/** Contrata na hora. A carta é intransferível: comprar para revender não dá lucro. */
export function signTotwPlayer(state: UtState, playerId: string, week: string): UtResult<{ card: UtCard | null }> {
  const refuse = (message: string) => ({ state, ok: false, message, card: null });
  const player = teamOfTheWeek(week).find((p) => p.playerId === playerId);
  const template = player && getUtTemplate(`base-${playerId}`);
  if (!player || !template) return refuse('Este jogador não está na Seleção da Semana.');
  if (state.clubCards.some((c) => c.playerId === playerId)) return refuse(`${player.nick} já é do seu clube.`);
  const price = totwPrice(player);
  if (state.utCoins < price) return refuse(`Faltam ${(price - state.utCoins).toLocaleString('pt-BR')} moedas.`);
  const added = addCards({ ...state, utCoins: state.utCoins - price }, [template], makeRng(hashSeed(`${state.seed}-totw-${week}-${playerId}`)), true);
  return { state: added.state, card: added.cards[0], ok: true, message: `${player.nick} assinou, com +${FIRE_BOOST} enquanto durar a semana.` };
}

/** Os cinco em chamas como adversário. Um desafio pago por semana. */
export function totwBattle(week: string): UtSquadBattle {
  const squad = teamOfTheWeek(week).map((p, i) => createUtCard(getUtTemplate(`base-${p.playerId}`)!, 1 + i, `totw${i}`));
  return {
    id: `totw-${week}`, difficulty: 'ULTIMATE', clubName: 'Seleção da Semana', clubTag: 'TOTW', primaryColor: '#E8A317', squad,
    avgOverall: averageOverall(squad), chemistry: computeUtChemistry(squad).total, rewardCoins: 9_000, rewardPoints: 24, result: null,
  };
}
