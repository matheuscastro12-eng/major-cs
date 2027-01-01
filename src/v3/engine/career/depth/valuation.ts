// O que cada lado da mesa quer e o que o clube consegue saber: limite em faixa, vontade do jogador, jeito de negociar e memória.
import { marketSalaryK, REAL_CLUBS, regionOfNation, worthK } from '../../../data/realTeams.ts';
import { homeRegion } from '../../../data/tournaments.ts';
import { isAway } from '../base/rules.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import type { PlayerRole } from '../../../types.ts';
import { clamp } from '../../career.ts';
import { zebraSpoils } from '../../planRead.ts';
import { loanFeeK, renewalAskK, transferAskK } from '../market.ts';
import { absWeek, benchOf, brokenPromises, clubById, computeFmTeamRating, drawPrefix, getUserClub, isBuilding, mean, rungOf, startersOf } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { duoAverage, PP_STRENGTH } from '../prepCards.ts';
import { rebuildReasons } from '../rebuild/will.ts';
import type { RebuildWill } from '../rebuild/will.ts';
import { askShift } from '../story/effects.ts';
import { bondLevel, bondOf, formerOf } from '../story/people.ts';
import { getLanguageAdaptation, isAtMajor, languagePenalty, tenureWeeks } from './lockerRoom.ts';
import { getPlayerKnowledge } from './scouting.ts';
import { SHELF_DROP, SHELF_PRICE, SHELF_WILL, shelfOf } from './shelf.ts';
import { roleDip } from './rolePlan.ts';
import { conditionSkillDelta } from './staff.ts';
import { getDepth, hash01, withDepth } from './state.ts';
import type { DealMemory, MemoryCode, PlayerTie, DealTemper } from './types.ts';
import { getMarketWindow } from './window.ts';

// ─── Situação do clube ───────────────────────────────────────────────────────

export const payrollOf = (club: RealClub) => club.players.reduce((s, p) => s + p.salaryK, 0);
export const onLosingRun = (club: RealClub) => club.form.slice(-5).filter((r) => r === 'D').length >= 4;
const crises = new WeakMap<RealClub, boolean>();
/** Clube que precisa vender: menos de três folhas em caixa ou quatro derrotas em cinco. */
export function isInCrisis(club: RealClub): boolean {
  let crisis = crises.get(club);
  if (crisis === undefined) crises.set(club, (crisis = club.balanceK < payrollOf(club) * 3 || onLosingRun(club)));
  return crisis;
}

// ─── Memória ─────────────────────────────────────────────────────────────────

const FORGET = 0.96;
/** O que cada desfecho deixa no outro lado. */
const MARK: Record<MemoryCode, number> = { FECHOU: 10, PAGOU_PEDIDO: 16, OFENDEU: -16, BLEFOU: -22, SAIU: -6, ULTIMATO: -10, DESISTIU: -14, PROMESSA: -30 };

/** Como o clube ou o jogador lembra de nós hoje. null quando já esqueceu. */
export function dealMemoryOf(state: FmCareerState, key: string): DealMemory | null {
  const memory = getDepth(state).dealMemory[key];
  const score = memory ? Math.round(memory.score * FORGET ** (absWeek(state) - memory.absWeek)) : 0;
  return memory && Math.abs(score) >= 4 ? { ...memory, score } : null;
}

export function remember(state: FmCareerState, key: string, code: MemoryCode, playerNick: string): FmCareerState {
  const score = clamp((dealMemoryOf(state, key)?.score ?? 0) + MARK[code], -100, 100);
  return withDepth(state, { dealMemory: { ...getDepth(state).dealMemory, [key]: { score, code, absWeek: absWeek(state), playerNick } } });
}

// ─── Jeito ───────────────────────────────────────────────────────────────────

/** O diretor do outro lado, pela situação do clube: sem caixa tem pressa, no topo é duro, com cria da casa segura. Ninguém segura quem já deixou de lado. */
export function clubTemper(state: FmCareerState, club: RealClub, player: RealPlayer): DealTemper {
  if (isInCrisis(club)) return 'APRESSADO';
  const dice = hash01(`${club.id}-${player.id}-diretor`);
  if (player.isStarter && player.contractMonths >= 18 && dice < 0.4 && !shelfOf(state, player)) return 'LEAL';
  if (club.vrsRank <= 10) return 'DURO';
  return dice < 0.7 ? 'AMBICIOSO' : 'DURO';
}

/** O jogador e quem fala por ele. É da pessoa: não muda com o clube. */
export function playerTemper(player: RealPlayer): DealTemper {
  const dice = hash01(`${player.id}-agente`);
  if (dice < 0.24) return 'GANANCIOSO';
  if (player.age <= 23) return dice < 0.8 ? 'AMBICIOSO' : 'APRESSADO';
  if (player.age >= 27) return dice < 0.7 ? 'LEAL' : 'DURO';
  return dice < 0.5 ? 'AMBICIOSO' : dice < 0.75 ? 'LEAL' : 'DURO';
}

const TEMPER_KNOWN = 40;
/** O olheiro já sabe com quem estamos falando? */
export const knowsTemper = (state: FmCareerState, player: RealPlayer) => getPlayerKnowledge(state, player) >= TEMPER_KNOWN;

// ─── Vontade ─────────────────────────────────────────────────────────────────

export type WillCode =
  | 'RANKING_ACIMA' | 'RANKING_ABAIXO' | 'VAGA_ABERTA' | 'DISPUTA_VAGA' | 'MESMO_IDIOMA' | 'OUTRO_IDIOMA' | 'PALAVRA' | 'FASE_BOA' | 'FASE_RUIM' | 'MAJOR'
  | 'RESERVA' | 'CRISE' | 'FIM_CONTRATO' | 'SEM_CLUBE' | 'APEGO' | 'BEM_TRATADO' | 'MAL_TRATADO' | 'TESTE'
  | 'MORAL_ALTA' | 'MORAL_BAIXA' | 'TITULAR' | 'BANCO' | 'CASA' | 'RELACAO_BOA' | 'RELACAO_RUIM' | 'FORA_DOS_PLANOS' | 'ZEBRA' | 'SEDE_PERTO' | 'SEDE_LONGE'
  | 'JOGOU_BEM' | 'JOGOU_MAL' | RebuildWill;
export interface WillReason { code: WillCode; delta: number; data?: Record<string, string | number> }
export interface PlayerWill {
  /** 0..100. Abaixo de WILL_REFUSES nem senta. */
  score: number;
  /** Da que mais pesa à que menos pesa. */
  reasons: WillReason[];
}
export const WILL_REFUSES = 18;
/** Vontade que cada promessa quebrada no último ano tira de quem é de fora. */
export const BROKEN_WILL = -9;

/** A altura da tabela em que jogam times deste nível, para quem está sem clube. */
const LEVELS = REAL_CLUBS.map((c) => mean(startersOf(c).map((p) => p.overall)));
const rankFor = (overall: number) => LEVELS.filter((level) => level > overall).length + 1;
/** Palavra do clube na praça: promessas quebradas no último ano, com qualquer jogador. */
export const brokenLastYear = (state: FmCareerState) =>
  getDepth(state).promises.filter((p) => p.status === 'QUEBRADA' && (p.closedAbsWeek ?? 0) > absWeek(state) - 52).length;

/** Por quantas semanas o circuito lembra de uma zebra. */
const ZEBRA_WEEKS = 6;
/** A que mais pesa hoje: ela vale menos a cada semana. O histórico vem do mais novo para o mais velho. */
function freshZebra(state: FmCareerState): { pull: number; club: string } {
  let best = { pull: 0, club: '' };
  for (const m of state.matchHistory) {
    const age = absWeek(state) - absWeek(m);
    if (age >= ZEBRA_WEEKS) break;
    const pull = zebraSpoils(m.upset, m.result === 'V').will * (1 - age / ZEBRA_WEEKS);
    if (pull > best.pull) best = { pull, club: m.opponentName };
  }
  return best;
}

/** O que pesa igual para qualquer nome: a nossa fase, o Major, a palavra do clube, a última zebra e quem defende cada função. */
interface WillGround { wins: number; major: boolean; broken: number; zebra: { pull: number; club: string }; rung: number; holders: Map<PlayerRole, RealPlayer> }
const grounds = new WeakMap<FmCareerState, WillGround>();
function groundOf(state: FmCareerState): WillGround {
  const known = grounds.get(state);
  if (known) return known;
  const user = getUserClub(state);
  // Dois na mesma função: a vaga que se disputa é a do mais fraco.
  const holders = new Map<PlayerRole, RealPlayer>();
  for (const p of startersOf(user).sort((a, b) => a.overall - b.overall)) if (!holders.has(p.role)) holders.set(p.role, p);
  const ground = { wins: user.form.slice(-5).filter((r) => r === 'V').length, major: isAtMajor(state), broken: brokenLastYear(state), zebra: freshZebra(state), rung: rungOf(user.vrsRank), holders };
  grounds.set(state, ground);
  return ground;
}

/** Quanto o jogador quer vir, ou ficar, e por quê. */
export function getPlayerWill(state: FmCareerState, player: RealPlayer): PlayerWill {
  const user = getUserClub(state);
  const ground = groundOf(state);
  const club = clubById(state, player.clubId) ?? null;
  const reasons: WillReason[] = [];
  const add = (code: WillCode, delta: number, data?: WillReason['data']) => {
    if (Math.round(delta)) reasons.push({ code, delta: Math.round(delta), ...(data ? { data } : {}) });
  };
  const { wins } = ground;
  if (user.form.length >= 5 && (wins >= 4 || wins <= 1)) add(wins >= 4 ? 'FASE_BOA' : 'FASE_RUIM', wins >= 4 ? 6 : -6, { wins });
  if (ground.major) add('MAJOR', 9);
  if (club?.id === user.id) {
    add(player.morale >= 70 ? 'MORAL_ALTA' : 'MORAL_BAIXA', clamp((player.morale - 70) * 0.8, -34, 18), { value: player.morale });
    add(player.isStarter ? 'TITULAR' : 'BANCO', player.isStarter ? 8 : -12);
    const bond = bondOf(state, player.id);
    if (bondLevel(bond) !== 'NEUTRO') add(bond > 50 ? 'RELACAO_BOA' : 'RELACAO_RUIM', (bond - 50) * 0.4, { value: bond });
    const weeks = tenureWeeks(state, player.id);
    if (weeks >= 52) add('CASA', 8, { weeks });
    add('PALAVRA', -12 * Math.min(3, brokenPromises(state, player.id)), { count: brokenPromises(state, player.id) });
  } else {
    const rank = club?.vrsRank ?? rankFor(player.overall);
    const gap = rungOf(rank) - ground.rung;
    const shelf = shelfOf(state, player);
    const drop = Math.max(-46, gap * (player.overall >= 80 ? 1.6 : 1.1) * (shelf ? SHELF_DROP : 1));
    add(gap > 0 ? 'RANKING_ACIMA' : 'RANKING_ABAIXO', gap > 0 ? Math.min(26, gap * 1.1) : drop, { gap: Math.abs(rank - user.vrsRank) });
    const holder = ground.holders.get(player.role);
    if (!holder || holder.overall < player.overall) add('VAGA_ABERTA', 10, { nick: holder?.nick ?? '' });
    else add('DISPUTA_VAGA', -10, { nick: holder.nick });
    const language = getLanguageAdaptation(state, player);
    add(language >= 100 ? 'MESMO_IDIOMA' : 'OUTRO_IDIOMA', language >= 100 ? 8 : language < 45 ? -13 : -4);
    add('PALAVRA', BROKEN_WILL * Math.min(3, ground.broken), { count: ground.broken });
    if (isAway(state)) {
      const born = regionOfNation(player.nationality);
      add(born === homeRegion(state) ? 'SEDE_PERTO' : 'SEDE_LONGE', born === homeRegion(state) ? 7 : born === user.region ? -6 : 0);
    }
    if (!club) add('SEM_CLUBE', 14);
    else {
      if (shelf) add('FORA_DOS_PLANOS', SHELF_WILL, { reason: shelf.reason, since: shelf.since });
      else if (!player.isStarter) add('RESERVA', 15, { club: club.name });
      else if (playerTemper(player) === 'LEAL') add('APEGO', -11, { club: club.name });
      if (isInCrisis(club)) add('CRISE', 9, { club: club.name });
      if (player.contractMonths <= 6 && shelf?.reason !== 'SAINDO') add('FIM_CONTRATO', 6, { months: player.contractMonths });
    }
    if (getDepth(state).trials.some((t) => t.playerId === player.id && t.status === 'CONCLUIDO')) add('TESTE', 10);
    add('ZEBRA', ground.zebra.pull, { club: ground.zebra.club });
    for (const r of rebuildReasons(state, player)) add(r.code, r.delta, r.data);
  }
  const met = formerOf(state, player.id);
  if (met && bondLevel(met.bond) !== 'NEUTRO') add(met.bond > 50 ? 'JOGOU_BEM' : 'JOGOU_MAL', (met.bond - 50) * 0.4, { club: met.clubName });
  const memory = dealMemoryOf(state, player.id);
  if (memory) add(memory.score > 0 ? 'BEM_TRATADO' : 'MAL_TRATADO', clamp(memory.score * 0.5, -20, 14));
  return {
    score: clamp(50 + reasons.reduce((s, r) => s + r.delta, 0), 0, 100),
    reasons: reasons.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || (a.code < b.code ? -1 : 1)),
  };
}

// ─── Limites ─────────────────────────────────────────────────────────────────

const CLUB_LIMIT: Record<DealTemper, number> = { DURO: 1.1, APRESSADO: 0.86, LEAL: 1.16, AMBICIOSO: 1, GANANCIOSO: 1.05 };
const PLAYER_LIMIT: Record<DealTemper, number> = { DURO: 1.05, APRESSADO: 0.94, LEAL: 1, AMBICIOSO: 1, GANANCIOSO: 1.12 };
/** O mesmo jogador na mesma temporada tem sempre o mesmo dia: fechar e abrir a mesa não sorteia de novo. */
const mood = (state: FmCareerState, playerId: string) => 0.96 + hash01(`${drawPrefix(state)}${playerId}-${state.season}-pedido`) * 0.08;
const goodwill = (state: FmCareerState, key: string) => 1 - ((dealMemoryOf(state, key)?.score ?? 0) / 100) * 0.12;

/** O menor pacote que o clube dono aceita, em mil. Por quem já está fora dos planos, aceita menos. */
export function clubLimitK(state: FmCareerState, seller: RealClub, player: RealPlayer, temper: DealTemper, loan: boolean): number {
  const last = getMarketWindow(state.week).phase === 'RETA_FINAL' && player.isStarter;
  // Véspera da trava: quem precisa de dinheiro cede, quem não precisa cobra pela vaga que não dá tempo de repor.
  const hurry = !last ? 1 : temper === 'APRESSADO' ? 0.94 : 1.12;
  const base = loan ? loanFeeK(player) : transferAskK(seller, player);
  const shelf = shelfOf(state, player);
  return Math.max(3, Math.round(base * CLUB_LIMIT[temper] * hurry * (shelf ? SHELF_PRICE[shelf.reason] : 1) * mood(state, player.id) * goodwill(state, seller.id)));
}

/** O menor pacote mensal que o jogador aceita, em mil. Vontade alta barateia; falta de vontade se paga em salário. Na renovação entra a relação com o técnico. */
export function playerLimitK(state: FmCareerState, player: RealPlayer, temper: DealTemper, { score } = getPlayerWill(state, player)): number {
  if (player.clubId === state.userClubId) {
    return Math.max(1, renewalAskK(player, 24, brokenPromises(state, player.id)) * (1 + askShift(state, player.id)) * PLAYER_LIMIT[temper] * (1.06 - (score / 100) * 0.12) * mood(state, player.id));
  }
  const base = marketSalaryK(player.overall) * (1.3 - (score / 100) * 0.42) * PLAYER_LIMIT[temper] * mood(state, player.id);
  return Math.max(1, base, player.isStarter && player.contractMonths > 0 ? player.salaryK : 0);
}

/** Faixa em que o clube acha que está o limite. Encolhe com o que o olheiro sabe, e o valor real cai num ponto fixo dela. */
export function limitRange(limitK: number, knowledge: number, topic: string): [low: number, high: number] {
  const width = limitK * (0.62 - 0.5 * (clamp(knowledge, 0, 100) / 100));
  const low = limitK - width * hash01(`${topic}-faixa`);
  // Salário anda de meio em meio mil: a faixa dele também.
  const step = limitK < 20 ? 0.5 : 1;
  return [Math.max(step, Math.floor(low / step) * step), Math.ceil((low + width) / step) * step];
}

// ─── Revenda ─────────────────────────────────────────────────────────────────

/** Semanas em que ninguém paga mais do que o jogador custou, e as seguintes, em que o valor cheio volta aos poucos. */
export const RESALE_LOCK = 6;
const RESALE_RAMP = 20;
/** Séries com ele em campo até o circuito acreditar no preço cheio. Banco não valoriza ninguém. */
export const PROVEN_SERIES = 12;
const resaleShare = (state: FmCareerState, tie: PlayerTie) =>
  clamp((absWeek(state) - tie.absWeek - RESALE_LOCK) / RESALE_RAMP, 0, 1) * clamp((tie.series ?? 0) / PROVEN_SERIES, 0, 1);

/** Quanto o circuito paga hoje por alguém do elenco. Quem acabou de chegar vale menos do que custou. */
export function saleValueK(state: FmCareerState, player: RealPlayer): number {
  const tie = getDepth(state).ties[player.id];
  const full = worthK(player);
  if (!tie) return full;
  const base = Math.min(full, tie.paidK * 0.85);
  return Math.round(base + (full - base) * resaleShare(state, tie));
}

/**
 * Teto do que oferecem por ele à vista. Nas primeiras semanas fica 13% abaixo do que custou: nem em parcelas, que somam
 * até um nono a mais, a revenda empata.
 */
export function saleCapK(state: FmCareerState, player: RealPlayer): number {
  const tie = getDepth(state).ties[player.id];
  const full = worthK(player) * 1.5;
  if (!tie) return Math.round(full);
  const base = Math.min(full, tie.paidK * 0.87);
  return Math.floor(base + (full - base) * resaleShare(state, tie));
}

/** Reserva do elenco que o outro clube aceitaria no lugar de quem vende: mesma função, nível parecido. */
export const swapCandidate = (state: FmCareerState, target: RealPlayer): RealPlayer | undefined => benchOf(getUserClub(state))
  .filter((p) => !p.loan && p.contractMonths > 0 && target.overall - p.overall <= 12)
  .sort((a, b) => Number(b.role === target.role) - Number(a.role === target.role) || b.overall - a.overall)[0];

// ─── Em campo ────────────────────────────────────────────────────────────────

/** Força do quinteto com tudo que uma contratação mexe: nível, entrosamento, moral, forma física, idioma e duplas. */
function fieldStrength(state: FmCareerState): number {
  return computeFmTeamRating(state) + duoAverage(state) * PP_STRENGTH
    + mean(startersOf(getUserClub(state)).map((p) => conditionSkillDelta(state, p) - languagePenalty(getLanguageAdaptation(state, p)) - roleDip(state, p.id)));
}

/** O que uma troca no quinteto muda, em pontos percentuais por round: a unidade das fichas da semana. */
export const fieldDeltaPp = (before: FmCareerState, after: FmCareerState): number => isBuilding(before) ? 0 : Math.round((fieldStrength(after) - fieldStrength(before)) / PP_STRENGTH * 10) / 10 + 0;
