// A mesa de negociação: três propostas por lado, o preço e mais uma coisa de cada vez. O outro lado tem limite, jeito, paciência e memória.
import { FREE_AGENT_CLUB_ID, marketSalaryK, worthK } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { clamp, formatMoneyK } from '../../career.ts';
import { isStar } from '../../hltv/tale.ts';
import { transferBlocker } from '../market.ts';
import { tellNoDeal, tellTalks } from '../news.ts';
import { absWeek, clubById, drawKey, getUserClub, MAX_ROSTER, mean, pushInbox, rngFor, startersOf } from '../shared.ts';
import { absDay, addNote, findDecision, firstDayOf, getDiary, isPending, onCooldown, openDecision, setCooldown } from '../diary.ts';
import { askOfNews, mayAskOfNews } from '../story/story.ts';
import type { FmCareerState } from '../types.ts';
import { clauseValueK, closeSaleOffer, interestedClubs, isValuedPlayer, NO_CLAUSES } from './deals.ts';
import { isWaiting, unqueueTalk } from './desk.ts';
import { activePromises, hasMajorSpot, isAtMajor } from './lockerRoom.ts';
import { getPlayerKnowledge } from './scouting.ts';
import { findPlayer, getDepth, hash01, withDepth } from './state.ts';
import { openRivalMove, rumorFor } from './transfers.ts';
import type { ClubDebt, ClubTerms, LeakEffect, MarketMove, NegotiationTable, PlayerPromiseKind, PlayerTerms, TableCode, TableHeat, TableKind, TableLever, TableTurn, DealTemper } from './types.ts';
import {
  brokenLastYear, clubLimitK, clubTemper, dealMemoryOf, getPlayerWill, knowsTemper, limitRange, playerLimitK, playerTemper, remember, saleCapK, saleValueK, swapCandidate, WILL_REFUSES,
} from './valuation.ts';
import type { PlayerWill } from './valuation.ts';
import { getMarketWindow, heldByMajor, tableLock, talkLock } from './window.ts';

export const TABLE_ROUNDS = 3;
export const MAX_TABLES = 3;
export const MAX_LOANS = 2;
export const CONTRACT_TERMS = [12, 18, 24, 30, 36] as const;
export const SELL_ON_LIMIT = 30;
const BONUS_LIMIT = 500;
/** Dias que o outro lado espera por uma resposta. */
const TALK_DAYS = 3;
/** Conversa que acabou mal não recomeça antes disto. */
const COOL_DAYS = 21;
const LOAN_GAP_WEEKS = 26;
/** Quem acabou de assinar não senta de novo antes disto. */
const SIGNED_GAP_WEEKS = 12;
/** Parcelas somadas não passam desta parte do patrocínio mensal. */
const CREDIT_SHARE = 0.6;
const MIN_SALARY_SHARE = 0.6;

export const NO_CLUB_TERMS: ClubTerms = { cashK: 0, laterK: 0, swapId: null, goalBonusK: 0, sellOnPct: 0 };
const isClubTerms = (terms: ClubTerms | PlayerTerms): terms is ClubTerms => 'cashK' in terms;

export const findTable = (state: FmCareerState, id: string) => getDepth(state).tables.find((t) => t.id === id);
export const tableFor = (state: FmCareerState, playerId: string) => getDepth(state).tables.find((t) => t.playerId === playerId && (t.status === 'ABERTA' || t.status === 'ACORDO'));
export const openTables = (state: FmCareerState) => getDepth(state).tables.filter((t) => t.status === 'ABERTA' || t.status === 'ACORDO');
const save = (state: FmCareerState, table: NegotiationTable): FmCareerState => withDepth(state, { tables: getDepth(state).tables.map((t) => (t.id === table.id ? table : t)) });

// ─── O que cada coisa vale ───────────────────────────────────────────────────

type ClubLever = Exclude<keyof ClubTerms, 'cashK'>;
/** Dinheiro à vista vale um. O resto vale menos, conforme quem está do outro lado. */
const CLUB_WEIGHT: Record<DealTemper, Record<ClubLever, number>> = {
  DURO: { laterK: 0.88, swapId: 0.7, goalBonusK: 0.6, sellOnPct: 0.7 },
  APRESSADO: { laterK: 0.55, swapId: 0.5, goalBonusK: 0.3, sellOnPct: 0.25 },
  LEAL: { laterK: 0.9, swapId: 0.85, goalBonusK: 0.7, sellOnPct: 1 },
  AMBICIOSO: { laterK: 0.85, swapId: 1.05, goalBonusK: 0.7, sellOnPct: 0.85 },
  GANANCIOSO: { laterK: 0.8, swapId: 0.7, goalBonusK: 0.6, sellOnPct: 0.8 },
};
/** Na venda, para quem compra: parcela custa menos do que dinheiro hoje, e parte da revenda sai do preço. */
export const SALE_WEIGHT = { laterK: 0.9, sellOnPct: 0.8 } as const;
/** Quanto uma promessa vale em parte do salário de mercado. */
const PROMISE_WEIGHT: Record<DealTemper, number> = { DURO: 0.09, APRESSADO: 0.08, LEAL: 0.11, AMBICIOSO: 0.17, GANANCIOSO: 0.04 };
const SIGNING_WEIGHT: Record<DealTemper, number> = { DURO: 1, APRESSADO: 1.1, LEAL: 0.95, AMBICIOSO: 0.95, GANANCIOSO: 1.25 };

/** Chance de o bônus de Major vencer. A campanha em curso não conta: ele vale da próxima em diante. */
const majorChance = (state: FmCareerState) => {
  const rank = getUserClub(state).vrsRank;
  return hasMajorSpot(state) ? 1 : rank <= 16 ? 0.85 : rank <= 32 ? 0.55 : rank <= 50 ? 0.25 : 0.1;
};
const resaleShareOf = (age: number) => (age <= 21 ? 0.9 : age <= 24 ? 0.6 : age <= 27 ? 0.35 : 0.15);

/** O que cada parte da proposta soma na conta deles, em mil. Jogador nosso: a conta é de quem compra. */
function clubWorth(state: FmCareerState, player: RealPlayer, terms: ClubTerms, temper: DealTemper): Record<keyof ClubTerms, number> {
  const weight = player.clubId === state.userClubId ? { ...CLUB_WEIGHT[temper], ...SALE_WEIGHT } : CLUB_WEIGHT[temper];
  const swap = terms.swapId ? getUserClub(state).players.find((p) => p.id === terms.swapId) : undefined;
  const fits = swap && swap.role === player.role && player.overall - swap.overall <= 8 ? 1 : 0.75;
  return {
    cashK: terms.cashK, laterK: terms.laterK * weight.laterK, swapId: swap ? saleValueK(state, swap) * 0.85 * weight.swapId * fits : 0,
    goalBonusK: terms.goalBonusK * majorChance(state) * weight.goalBonusK,
    sellOnPct: (terms.sellOnPct / 100) * worthK(player) * resaleShareOf(player.age) * weight.sellOnPct,
  };
}

/** Promessa que ainda convence: cada uma quebrada no último ano corta pela metade. */
export const promiseTrust = (state: FmCareerState) => 0.5 ** Math.min(3, brokenLastYear(state));

/** O que cada parte do contrato soma por mês na conta do jogador, em mil. */
function playerWorth(state: FmCareerState, player: RealPlayer, terms: PlayerTerms, temper: DealTemper): Record<keyof PlayerTerms, number> {
  const base = marketSalaryK(player.overall);
  // Veterano quer segurança; garoto quer poder renegociar cedo.
  const stay = player.age >= 28 ? 0.0035 : player.age <= 22 ? -0.0025 : 0.001;
  return {
    salaryK: terms.salaryK, signingK: (terms.signingK / terms.months) * SIGNING_WEIGHT[temper], months: base * stay * (terms.months - 24),
    releaseClauseK: terms.releaseClauseK ? Math.max(0, clauseValueK(player, terms.salaryK, { ...NO_CLAUSES, releaseClauseK: terms.releaseClauseK })) : 0,
    promise: terms.promise ? base * PROMISE_WEIGHT[temper] * promiseTrust(state) : 0,
  };
}

const total = (worth: Record<string, number>) => Object.values(worth).reduce((s, v) => s + v, 0);
export const leverWorth = (state: FmCareerState, player: RealPlayer, terms: ClubTerms | PlayerTerms, temper: DealTemper): Record<string, number> =>
  (isClubTerms(terms) ? clubWorth(state, player, terms, temper) : playerWorth(state, player, terms, temper));
export const packageK = (state: FmCareerState, player: RealPlayer, terms: ClubTerms | PlayerTerms, temper: DealTemper): number => total(leverWorth(state, player, terms, temper));

/** 1 = no limite deles. Na venda a conta é ao contrário: eles pagam. */
const ratioOf = (table: Pick<NegotiationTable, 'kind'>, limitK: number, packK: number) => (table.kind === 'VENDA' ? limitK / Math.max(1, packK) : packK / Math.max(0.1, limitK));
export const heatOf = (ratio: number): TableHeat => (ratio >= 1 ? 4 : ratio >= 0.92 ? 3 : ratio >= 0.8 ? 2 : ratio >= 0.62 ? 1 : 0);

// ─── Quem pode sentar ────────────────────────────────────────────────────────

export type TableBlocker =
  /** Um campeonato no meio: a nossa mesa fechada, ou o clube dele em campo. */
  | 'MESA_FECHADA' | 'CLUBE_EM_CAMPO'
  | 'CONGELADO' | 'PARTIDA' | 'EMPRESTADO' | 'ELENCO_CHEIO' | 'NAO_QUER' | 'TRAVA' | 'ESFRIOU' | 'RECEM_ASSINADO' | 'TITULAR' | 'JA_EMPRESTADO' | 'LIMITE_EMPRESTIMO' | 'MESAS_CHEIAS' | 'SEM_JOGADOR';

export const tableKindOf = (state: FmCareerState, player: RealPlayer): TableKind =>
  (player.clubId === state.userClubId ? 'RENOVACAO' : player.clubId === FREE_AGENT_CLUB_ID ? 'LIVRE' : 'COMPRA');

/** A mesa em que ainda dá para falar hoje. */
const speaking = (state: FmCareerState, tableId: string) => {
  const table = findTable(state, tableId);
  return table && !tableLock(state, table) ? table : undefined;
};

/** O que vale com ou sem campeonato: esperar o mercado abrir não muda a resposta. */
function standingBlocker(state: FmCareerState, kind: TableKind, player: RealPlayer, club: RealClub | null, will?: PlayerWill): TableBlocker | null {
  const user = getUserClub(state);
  // Quem já foi embora não renova.
  if (kind === 'RENOVACAO' && player.contractMonths <= 0) return 'NAO_QUER';
  if (kind === 'RENOVACAO') return getDepth(state).tables.some((t) => t.playerId === player.id && t.status === 'ASSINADA' && absDay(state) - t.openedDay < SIGNED_GAP_WEEKS * 7) ? 'RECEM_ASSINADO' : null;
  if (kind === 'VENDA') return null;
  if (kind === 'EMPRESTIMO') {
    const ended = getDepth(state).ties[player.id]?.loanEndAbsWeek;
    if (player.isStarter) return 'TITULAR';
    if (ended !== undefined && absWeek(state) - ended < LOAN_GAP_WEEKS) return 'JA_EMPRESTADO';
    if (user.players.filter((p) => p.loan).length >= MAX_LOANS) return 'LIMITE_EMPRESTIMO';
  }
  if (user.players.length >= MAX_ROSTER && (kind !== 'COMPRA' || !swapCandidate(state, player))) return 'ELENCO_CHEIO';
  return (will ?? getPlayerWill(state, player)).score < WILL_REFUSES || (club && transferBlocker(state, club, player, false)) ? 'NAO_QUER' : null;
}

/** O que impede a conversa agora. null = pode sentar. */
export function tableBlocker(state: FmCareerState, kind: TableKind, playerId: string): TableBlocker | null {
  const found = findPlayer(state, playerId);
  return found ? blockerFor(state, kind, found.player, found.club) : 'SEM_JOGADOR';
}
/** O mesmo, para quem já tem o jogador na mão. */
export function blockerFor(state: FmCareerState, kind: TableKind, player: RealPlayer, club: RealClub | null, will?: PlayerWill): TableBlocker | null {
  if (state.liveMatch) return 'PARTIDA';
  if (player.loan) return 'EMPRESTADO';
  if (state.boardroom.ultimatum && kind !== 'RENOVACAO') return 'CONGELADO';
  const standing = standingBlocker(state, kind, player, club, will);
  if (standing) return standing;
  if (talkLock(state, kind, state.userClubId)) return 'MESA_FECHADA';
  if (talkLock(state, kind, player.clubId)) return 'CLUBE_EM_CAMPO';
  if (kind !== 'RENOVACAO' && kind !== 'VENDA' && heldByMajor(state, player)) return 'TRAVA';
  if (onCooldown(state, `mesa:${player.id}`)) return 'ESFRIOU';
  return openTables(state).length >= MAX_TABLES ? 'MESAS_CHEIAS' : null;
}
/** Só um campeonato separa os dois da mesa: dá para marcar a conversa. */
export const opensLater = (blocker: TableBlocker | null): boolean => blocker === 'MESA_FECHADA' || blocker === 'CLUBE_EM_CAMPO' || blocker === 'TRAVA';

/** Promessa que dá para fazer a este jogador. A de AWP só para quem é AWP; a de Major só sem vaga na mão. */
export function promiseOptions(state: FmCareerState, player: RealPlayer): PlayerPromiseKind[] {
  const open = activePromises(state, player.id);
  if (open.length >= 2) return [];
  const all: PlayerPromiseKind[] = [player.role === 'AWP' ? 'TITULAR_AWP' : 'TITULAR_FIXO', ...(isAtMajor(state) ? [] : ['VAGA_MAJOR' as const])];
  return all.filter((k) => !open.some((p) => p.kind === k));
}

const roundUp = (k: number) => (k < 20 ? Math.ceil(k * 2) / 2 : k < 100 ? Math.ceil(k) : Math.ceil(k / 5) * 5);
const roundDown = (k: number) => (k < 20 ? Math.floor(k * 2) / 2 : k < 100 ? Math.floor(k) : Math.floor(k / 5) * 5);

/** Rascunho com que a tela abre: o piso da faixa conhecida, sem enfeite. */
const draftPlayer = (lowK: number): PlayerTerms => ({ salaryK: Math.max(1, roundUp(lowK)), signingK: 0, months: 24, releaseClauseK: 0, promise: null });

const topicOf = (state: FmCareerState, playerId: string, stage: string) => `${drawKey(state)}-${playerId}-${state.season}-${stage}`;

/** O menor pacote que o clube dono aceita hoje. Com outro clube na mesa, ele não fecha por menos do que já ofereceram. */
function clubSideK(state: FmCareerState, club: RealClub, player: RealPlayer, loan: boolean): number {
  const limitK = clubLimitK(state, club, player, clubTemper(state, club, player), loan);
  const rumor = loan ? undefined : rumorFor(state, player.id);
  return rumor ? Math.max(limitK, Math.round(rumor.priceK * 1.03)) : limitK;
}

/** Entre quanto e quanto o clube dele deve fechar, antes de sentar. É a faixa com que a mesa abre. null: chega livre ou já é nosso. */
export function priceRange(state: FmCareerState, player: RealPlayer, loan = false, knowledge = getPlayerKnowledge(state, player)): [low: number, high: number] | null {
  const club = clubById(state, player.clubId);
  return club && club.id !== state.userClubId ? limitRange(clubSideK(state, club, player, loan), knowledge, topicOf(state, player.id, 'clube')) : null;
}

/** O salário que ele deve pedir, em faixa. */
export const salaryRange = (state: FmCareerState, player: RealPlayer, will?: PlayerWill, knowledge = getPlayerKnowledge(state, player)): [low: number, high: number] =>
  limitRange(playerLimitK(state, player, playerTemper(player), will), knowledge, topicOf(state, player.id, 'jogador'));

const stageTopic = (table: Pick<NegotiationTable, 'kind' | 'stage'>) => (table.kind === 'VENDA' ? 'venda' : table.stage === 'CLUBE' ? 'clube' : 'jogador');

/** O titular que sai para o recém-chegado entrar: o da mesma função ou o mais fraco. null com vaga aberta. */
export const slotFor = (state: FmCareerState, player: Pick<RealPlayer, 'role'>, goneId?: string | null): RealPlayer | null => {
  const lineup = startersOf(getUserClub(state)).filter((p) => p.id !== goneId).sort((a, b) => a.overall - b.overall);
  return lineup.length < 5 ? null : lineup.find((p) => p.role === player.role) ?? lineup[0];
};

/** Senta para negociar. Mesa que já existe continua a mesma. Impedida, devolve o mesmo estado. */
export function openTable(state: FmCareerState, playerId: string, kind?: TableKind): FmCareerState {
  const found = findPlayer(state, playerId);
  if (!found || tableFor(state, playerId)) return state;
  const { player, club } = found;
  const wanted = kind ?? tableKindOf(state, player);
  if (wanted === 'VENDA' || tableBlocker(state, wanted, playerId)) return state;
  const withClub = wanted === 'COMPRA' || wanted === 'EMPRESTIMO';
  const temper = withClub ? clubTemper(state, club!, player) : playerTemper(player);
  const rumor = rumorFor(state, playerId);
  const key = withClub ? club!.id : playerId;
  const day = absDay(state);
  const limitK = withClub ? clubSideK(state, club!, player, wanted === 'EMPRESTIMO') : playerLimitK(state, player, temper);
  const [lowK] = (withClub ? priceRange(state, player, wanted === 'EMPRESTIMO') : null) ?? salaryRange(state, player);
  const table: NegotiationTable = {
    id: `mesa-${state.nextSerial}`, kind: wanted, stage: withClub ? 'CLUBE' : 'JOGADOR', playerId, playerNick: player.nick, clubId: club?.id ?? FREE_AGENT_CLUB_ID, clubName: club?.name ?? 'Agente livre',
    temper, patience: TABLE_ROUNDS - Number((dealMemoryOf(state, key)?.score ?? 0) <= -24), round: 0, limitK, askK: null, refusedK: 0,
    club: { ...NO_CLUB_TERMS, cashK: withClub ? Math.min(roundUp(lowK), Math.max(0, getUserClub(state).balanceK)) : 0 }, player: draftPlayer(withClub ? player.salaryK : lowK),
    counter: null, used: [], turns: [], openedDay: day, dueDay: day + TALK_DAYS, status: 'ABERTA', ...(rumor ? { rivalMoveId: rumor.id } : {}),
  };
  return withDepth({ ...unqueueTalk(state, playerId), nextSerial: state.nextSerial + 1 }, { tables: [table, ...getDepth(state).tables].slice(0, 30) });
}

// ─── O que a tela sabe ───────────────────────────────────────────────────────

export interface TableForecast {
  /** Do pior ao melhor resultado possível com o que se sabe. */
  heat: [worst: TableHeat, best: TableHeat];
  /** Quanto cada parte soma na conta deles, em mil. */
  worth: Record<string, number>;
  packK: number;
  /** Sai do caixa na assinatura. */
  nowK: number;
  /** Por mês em três meses. */
  installmentK: number;
  /** Contrato inteiro: salários e luvas. */
  contractK: number;
}

export interface TableView {
  table: NegotiationTable;
  player: RealPlayer;
  /** Onde o limite deles pode estar. Encolhe com olheiro e com cada resposta. */
  range: [low: number, high: number];
  temperKnown: boolean;
  will: PlayerWill;
  rival: MarketMove | null;
  /** Chance real de cada jogada, 0..1. null quando ela não está disponível. */
  odds: Record<'BLEFE' | 'PRESSAO' | 'SAIDA', number | null>;
  /** Do que partimos: a contraproposta deles ou, na primeira rodada, o rascunho. */
  base: ClubTerms | PlayerTerms;
}

/** A proposta de onde sai a rodada: a contraproposta deles ou o que já dissemos. */
export const baseTerms = (table: NegotiationTable): ClubTerms | PlayerTerms => table.counter ?? (table.stage === 'CLUBE' ? table.club : table.player);

export const changedLevers = (a: ClubTerms | PlayerTerms, b: ClubTerms | PlayerTerms): TableLever[] =>
  (Object.keys(a) as TableLever[]).filter((k) => (a as unknown as Record<string, unknown>)[k] !== (b as unknown as Record<string, unknown>)[k]);

/** O dinheiro principal de cada fase: a taxa ou o salário. */
export const isPrice = (lever: TableLever): boolean => lever === 'cashK' || lever === 'salaryK';

/** O que se sabe de quem está do outro lado: do jogador, pelo olheiro; de um comprador, pelo elenco dele. */
const knowledgeOf = (state: FmCareerState, table: NegotiationTable, player: RealPlayer) =>
  (table.kind === 'VENDA' ? mean((state.clubs.find((c) => c.id === table.clubId)?.players ?? []).map((p) => getPlayerKnowledge(state, p))) : getPlayerKnowledge(state, player));

function knownRange(state: FmCareerState, table: NegotiationTable, player: RealPlayer): [number, number] {
  let [low, high] = limitRange(table.limitK, knowledgeOf(state, table, player), topicOf(state, table.playerId, stageTopic(table)));
  // O que já foi recusado e o que eles já pediram apertam a faixa dos dois lados.
  if (table.kind === 'VENDA') {
    if (table.askK !== null) low = Math.max(low, Math.floor(table.askK));
    if (table.refusedK) high = Math.min(high, Math.ceil(table.refusedK));
  } else {
    if (table.refusedK) low = Math.max(low, Math.floor(table.refusedK));
    if (table.askK !== null) high = Math.min(high, Math.ceil(table.askK));
  }
  return [Math.min(low, high), Math.max(low, high)];
}

export function getTableView(state: FmCareerState, tableId: string): TableView | null {
  const table = findTable(state, tableId);
  const player = table && findPlayer(state, table.playerId)?.player;
  if (!table || !player) return null;
  return {
    table, player, range: knownRange(state, table, player), temperKnown: table.round > 0 || (table.kind !== 'VENDA' && knowsTemper(state, player)), will: getPlayerWill(state, player),
    rival: getDepth(state).moves.find((m) => m.id === table.rivalMoveId && m.status === 'RUMOR') ?? null, odds: playOdds(state, table), base: baseTerms(table),
  };
}

/** O que esta proposta deve causar, só com o que o clube sabe. */
export function forecastTerms(state: FmCareerState, tableId: string, terms: ClubTerms | PlayerTerms): TableForecast | null {
  const view = getTableView(state, tableId);
  if (!view) return null;
  const { table, player, range: [low, high] } = view;
  const temper = view.temperKnown ? table.temper : 'DURO';
  const worth = leverWorth(state, player, terms, temper);
  const packK = total(worth);
  const at = (limit: number) => heatOf(ratioOf(table, limit, packK));
  const heat: [TableHeat, TableHeat] = table.kind === 'VENDA' ? [at(low), at(high)] : [at(high), at(low)];
  return isClubTerms(terms)
    ? { heat, worth, packK, nowK: terms.cashK, installmentK: installmentK(terms.laterK), contractK: 0 }
    : { heat, worth, packK, nowK: terms.signingK, installmentK: 0, contractK: Math.round(terms.salaryK * terms.months + terms.signingK) };
}

// ─── Proposta e resposta ─────────────────────────────────────────────────────

/** O que a diretoria ainda parcela, em mil: três meses da parte do patrocínio que ela libera, menos as parcelas que já correm. */
export const creditLineK = (state: FmCareerState): number =>
  Math.max(0, Math.floor((getUserClub(state).monthlySponsorK * CREDIT_SHARE - getDepth(state).debts.reduce((s, d) => s + Math.max(0, d.perMonthK), 0)) * 3));
/** Fechado com o clube e ainda sem assinatura: a parte deste negócio no crédito já está tomada. */
const holdsCredit = (t: NegotiationTable) => t.kind === 'COMPRA' && (t.status === 'ACORDO' || (t.status === 'ABERTA' && t.stage === 'JOGADOR'));
/** O que sobra para parcelar numa proposta nova, somando todas as mesas. */
export const creditLeftK = (state: FmCareerState): number =>
  Math.max(0, creditLineK(state) - getDepth(state).tables.filter(holdsCredit).reduce((s, t) => s + t.club.laterK, 0));

/** Cada uma das três parcelas, de meio em meio mil quando é pequena. */
export const installmentK = (laterK: number): number => {
  const step = laterK < 60 ? 0.5 : 1;
  return Math.round(laterK / 3 / step) * step;
};
/** As parcelas da mesa. A última leva o que sobra da conta: a soma é sempre o combinado. Negativas quando quem paga é o outro clube. */
export function installments({ id, clubId, playerNick, club: { laterK } }: NegotiationTable, sign: 1 | -1): ClubDebt[] {
  const monthK = installmentK(laterK);
  return laterK ? [{ id: `parcela-${id}`, playerNick, clubId, perMonthK: sign * monthK + 0, lastK: sign * (laterK - 2 * monthK) + 0, monthsLeft: 3 }] : [];
}

export type TermsProblem = 'NUMERO' | 'CAIXA' | 'CREDITO' | 'TROCA' | 'PROMESSA' | 'UMA_COISA' | 'SEM_MUDANCA' | 'FORA_DO_TIPO';

/** O que impede de fechar pelo que eles pediram. null = pode. */
export const counterProblem = (state: FmCareerState, table: NegotiationTable): TermsProblem | null => (table.counter ? termsProblem(state, { ...table, round: 0 }, table.counter) : 'SEM_MUDANCA');

/** Por que esta proposta não pode sair. null = pode. */
export function termsProblem(state: FmCareerState, table: NegotiationTable, terms: ClubTerms | PlayerTerms): TermsProblem | null {
  const user = getUserClub(state);
  if (isClubTerms(terms) !== (table.stage === 'CLUBE')) return 'FORA_DO_TIPO';
  const numbers = Object.values(terms).filter((v): v is number => typeof v === 'number');
  if (numbers.some((v) => !Number.isFinite(v) || v < 0)) return 'NUMERO';
  if (isClubTerms(terms)) {
    if (terms.goalBonusK > BONUS_LIMIT || terms.sellOnPct > SELL_ON_LIMIT) return 'NUMERO';
    if (table.kind === 'VENDA') return terms.swapId || terms.goalBonusK || terms.cashK <= 0 ? 'FORA_DO_TIPO' : rules(table, terms);
    if (table.kind === 'EMPRESTIMO' && (terms.swapId || terms.laterK || terms.sellOnPct)) return 'FORA_DO_TIPO';
    if (terms.cashK > Math.max(0, user.balanceK)) return 'CAIXA';
    if (terms.laterK > creditLeftK(state)) return 'CREDITO';
    const swap = terms.swapId ? user.players.find((p) => p.id === terms.swapId) : null;
    if (terms.swapId && (!swap || swap.loan || swap.contractMonths <= 0 || heldByMajor(state, swap))) return 'TROCA';
    if (!swap && user.players.length >= MAX_ROSTER) return 'TROCA';
    return rules(table, terms);
  }
  const player = findPlayer(state, table.playerId)?.player;
  if (terms.salaryK <= 0 || !(CONTRACT_TERMS as readonly number[]).includes(terms.months)) return 'NUMERO';
  if (terms.signingK + (table.kind === 'COMPRA' ? table.club.cashK : 0) > Math.max(0, user.balanceK)) return 'CAIXA';
  if (terms.promise && (!player || !promiseOptions(state, player).includes(terms.promise))) return 'PROMESSA';
  return rules(table, terms);
}

/** Depois da primeira resposta, cada rodada mexe no preço e em mais uma coisa só: é assim que se troca dinheiro por outra alavanca. */
function rules(table: NegotiationTable, terms: ClubTerms | PlayerTerms): TermsProblem | null {
  if (!table.round) return null;
  const changed = changedLevers(baseTerms(table), terms);
  return changed.filter((k) => !isPrice(k)).length > 1 ? 'UMA_COISA' : !changed.length && !table.counter ? 'SEM_MUDANCA' : null;
}

const MARGIN: Record<DealTemper, number> = { DURO: 0.3, APRESSADO: 0.14, LEAL: 0.22, AMBICIOSO: 0.22, GANANCIOSO: 0.28 };
/** Quanto da distância até o limite cada um cede por rodada. */
const YIELD: Record<DealTemper, number> = { DURO: 0.25, APRESSADO: 0.6, LEAL: 0.35, AMBICIOSO: 0.45, GANANCIOSO: 0.35 };

const say = (state: FmCareerState, table: NegotiationTable, turn: Omit<TableTurn, 'at' | 'stage'>): NegotiationTable =>
  ({ ...table, turns: [...table.turns, { at: absDay(state), stage: table.stage, ...turn }] });
const withTerms = (terms: ClubTerms | PlayerTerms): Pick<TableTurn, 'club' | 'player'> => (isClubTerms(terms) ? { club: terms } : { player: terms });
const store = (table: NegotiationTable, terms: ClubTerms | PlayerTerms): NegotiationTable => (isClubTerms(terms) ? { ...table, club: terms } : { ...table, player: terms });
const memoryKey = (table: NegotiationTable) => (table.stage === 'CLUBE' ? table.clubId : table.playerId);

/** A contraproposta: um pacote que vale o pedido deles, com a coisa que esse tipo de gente mais quer. */
function counterFor(state: FmCareerState, table: NegotiationTable, player: RealPlayer, terms: ClubTerms | PlayerTerms, askK: number): { terms: ClubTerms | PlayerTerms; code: TableCode; data: TableTurn['data'] } {
  const { temper } = table;
  const first = table.round === 1;
  const near = heatOf(ratioOf(table, table.limitK, packageK(state, player, terms, temper))) === 3;
  if (isClubTerms(terms)) {
    const priced = (draft: ClubTerms): ClubTerms => {
      const rest = packageK(state, player, { ...draft, cashK: 0 }, temper);
      return { ...draft, cashK: Math.max(0, (table.kind === 'VENDA' ? roundDown : roundUp)(askK - rest)) };
    };
    const done = (draft: ClubTerms, code: TableCode, data: TableTurn['data'] = {}) => ({ terms: priced(draft), code, data });
    if (table.kind === 'VENDA') return done(terms, near ? 'QUASE' : 'PRECO');
    if (temper === 'APRESSADO' && terms.laterK > 0) return done({ ...terms, laterK: 0 }, 'QUER_A_VISTA');
    const swap = temper === 'AMBICIOSO' && first && !terms.swapId && table.kind === 'COMPRA' ? swapCandidate(state, player) : undefined;
    if (swap && packageK(state, player, { ...NO_CLUB_TERMS, swapId: swap.id }, temper) < askK * 0.7) return done({ ...terms, swapId: swap.id }, 'QUER_JOGADOR', { nick: swap.nick });
    if (first && !terms.sellOnPct && table.kind === 'COMPRA' && (temper === 'LEAL' || (player.age <= 21 && temper !== 'APRESSADO'))) return done({ ...terms, sellOnPct: 15 }, 'QUER_REVENDA');
    return done(terms, near ? 'QUASE' : getMarketWindow(state.week).phase === 'RETA_FINAL' && player.isStarter && temper !== 'APRESSADO' ? 'SEM_REPOSICAO' : 'PRECO');
  }
  const priced = (draft: PlayerTerms): PlayerTerms => {
    const rest = packageK(state, player, { ...draft, salaryK: 0 }, temper);
    return { ...draft, salaryK: Math.max(roundUp(table.limitK * MIN_SALARY_SHARE), roundUp(askK - rest)) };
  };
  const done = (draft: PlayerTerms, code: TableCode) => ({ terms: priced(draft), code, data: {} });
  const [promise] = promiseOptions(state, player);
  if (first && temper === 'AMBICIOSO' && !terms.promise && promise && promiseTrust(state) >= 0.5) return done({ ...terms, promise }, 'QUER_VAGA');
  if (first && temper === 'GANANCIOSO' && !terms.signingK) {
    const signingK = Math.min(roundUp(askK * 3), roundDown(Math.max(0, getUserClub(state).balanceK - (table.kind === 'COMPRA' ? table.club.cashK : 0)) * 0.3));
    if (signingK >= 1) return done({ ...terms, signingK }, 'QUER_LUVAS');
  }
  if (first && temper === 'LEAL' && player.age >= 27 && terms.months < 36) return done({ ...terms, months: 36 }, 'QUER_PRAZO');
  return done(terms, near ? 'QUASE' : 'QUER_SALARIO');
}

/** Envia a proposta. A resposta vem na hora: aceite, contraproposta com motivo ou fim de conversa. Inválida, devolve o mesmo estado. */
export function sendTerms(state: FmCareerState, tableId: string, terms: ClubTerms | PlayerTerms): FmCareerState {
  const table = speaking(state, tableId);
  const player = table && findPlayer(state, table.playerId)?.player;
  if (!table || !player || table.status !== 'ABERTA' || termsProblem(state, table, terms)) return state;
  if (table.counter && !changedLevers(table.counter, terms).length) return acceptCounter(state, tableId);
  const packK = packageK(state, player, terms, table.temper);
  const ratio = ratioOf(table, table.limitK, packK);
  const low = !isClubTerms(terms) && terms.salaryK < table.limitK * MIN_SALARY_SHARE;
  const heat: TableHeat = low ? Math.min(2, heatOf(ratio)) as TableHeat : heatOf(ratio);
  const spoken = { ...say(state, store(table, terms), { by: 'NOS', code: 'OFERTA', heat, ...withTerms(terms) }), round: table.round + 1 };
  if (heat === 4) return agree(state, spoken, 'ACEITOU');
  const patience = table.patience - (heat === 0 ? 2 : 1);
  const felt = heat === 0 ? remember(state, memoryKey(table), 'OFENDEU', table.playerNick) : state;
  const refusedK = table.kind === 'VENDA' ? Math.min(table.refusedK || Infinity, packK) : Math.max(table.refusedK, packK);
  if (patience <= 0) return breakTable(felt, { ...spoken, refusedK, patience: 0 }, heat === 0 ? 'OFENSA' : 'SEM_PACIENCIA');
  const from = table.askK ?? table.limitK * (1 + MARGIN[table.temper]);
  // Quem se ofende não cede nada.
  const askK = heat === 0 ? from : table.limitK + (from - table.limitK) * (1 - YIELD[table.temper]);
  const answered = { ...spoken, patience, askK, refusedK };
  const counter = counterFor(felt, answered, player, terms, askK);
  const code: TableCode = heat === 0 ? 'OFENSA' : low ? 'SALARIO_BAIXO' : counter.code;
  const next = save(felt, say(felt, { ...answered, counter: counter.terms }, { by: 'ELES', code, heat, ...withTerms(counter.terms), data: counter.data }));
  // Ofensa já é notícia ruim bastante para uma resposta só.
  return heat === 0 ? next : leakTalk(next, tableId);
}

/** Fecha pelo que eles pediram. */
export function acceptCounter(state: FmCareerState, tableId: string): FmCareerState {
  const table = speaking(state, tableId);
  if (!table?.counter || table.status !== 'ABERTA' || counterProblem(state, table)) return state;
  return agree(state, say(state, store(table, table.counter), { by: 'NOS', code: 'ACEITE', heat: 4, ...withTerms(table.counter) }), 'ACEITOU');
}

/** Um lado disse sim. Na compra, falta o jogador; no resto, falta assinar. */
function agree(state: FmCareerState, table: NegotiationTable, code: TableCode): FmCareerState {
  const closed = say(state, { ...table, counter: null }, { by: 'ELES', code, heat: 4 });
  if (table.kind !== 'COMPRA' || table.stage === 'JOGADOR') return save(state, { ...closed, status: 'ACORDO' });
  const player = findPlayer(state, table.playerId)!.player;
  const temper = playerTemper(player);
  const limitK = playerLimitK(state, player, temper);
  const [lowK] = salaryRange(state, player);
  return save(state, {
    ...closed, stage: 'JOGADOR', temper, limitK, patience: TABLE_ROUNDS - Number((dealMemoryOf(state, player.id)?.score ?? 0) <= -24), round: 0, askK: null, refusedK: 0, used: [],
    player: draftPlayer(lowK), dueDay: absDay(state) + TALK_DAYS,
  });
}

/** Semana, contada desde o começo da carreira, em que dá para voltar a falar de contrato com quem acabou de assinar. */
export function renewalWeek(state: FmCareerState, playerId: string): number {
  const signed = Math.max(0, ...getDepth(state).tables.filter((t) => t.playerId === playerId && t.status === 'ASSINADA').map((t) => t.openedDay));
  return absWeek(state) + Math.floor((getDiary(state).day + Math.max(0, signed + SIGNED_GAP_WEEKS * 7 - absDay(state))) / 7);
}
/** Dias até dar para sentar com ele de novo. 0 = já dá. */
export const tableCoolDays = (state: FmCareerState, playerId: string): number => Math.max(0, (getDiary(state).cooldownUntil[`mesa:${playerId}`] ?? 0) - absDay(state));
const cool = (state: FmCareerState, table: NegotiationTable, days = COOL_DAYS) => setCooldown(state, `mesa:${table.playerId}`, days);

/** Eles levantam da mesa. Na venda, a proposta vai embora junto. */
function breakTable(state: FmCareerState, table: NegotiationTable, code: TableCode): FmCareerState {
  const broken = cool(save(state, say(state, { ...table, status: 'ROMPIDA', counter: null }, { by: 'ELES', code, heat: 0 })), table);
  return table.decisionId ? closeSaleOffer(broken, table.decisionId, 'BUYER_LEFT', 'VOID') : endTalks(broken, table);
}

// ─── Jogadas de risco ────────────────────────────────────────────────────────

const BLUFF: Record<DealTemper, number> = { DURO: 0.25, APRESSADO: 0.65, LEAL: 0.35, AMBICIOSO: 0.5, GANANCIOSO: 0.45 };
const PRESS: Record<DealTemper, number> = { DURO: 0.5, APRESSADO: 0.85, LEAL: 0.5, AMBICIOSO: 0.65, GANANCIOSO: 0.6 };
const RETURN: Record<DealTemper, number> = { DURO: 0.35, APRESSADO: 0.8, LEAL: 0.4, AMBICIOSO: 0.55, GANANCIOSO: 0.6 };
/** O que a temperatura da última resposta tira ou deixa em cada jogada: frio, morno, quase. */
const PRESS_COLD: Record<TableHeat, number> = { 0: 1, 1: 0.7, 2: 0.4, 3: 0.1, 4: 0 };
const RETURN_COLD: Record<TableHeat, number> = { 0: 0, 1: 0.3, 2: 0.7, 3: 1, 4: 1 };
const BLUFF_CUT = 0.94;

/** Outra conversa aberta para a mesma função: aí a ameaça é verdade. */
export function hasRealAlternative(state: FmCareerState, table: NegotiationTable): boolean {
  const role = findPlayer(state, table.playerId)?.player.role;
  return openTables(state).some((t) => t.id !== table.id && t.kind !== 'VENDA' && t.kind !== 'RENOVACAO' && findPlayer(state, t.playerId)?.player.role === role);
}

/** Temperatura da nossa última proposta nesta fase. */
const lastHeat = (table: NegotiationTable): TableHeat | null => table.turns.filter((t) => t.stage === table.stage && t.by === 'NOS' && t.code === 'OFERTA').at(-1)?.heat ?? null;

/** O máximo que quem compra um jogador nosso consegue pagar: o caixa dele e o que o circuito acredita que o jogador vale. */
export const saleCeilingK = (state: FmCareerState, buyerId: string, player: RealPlayer) =>
  Math.min(state.clubs.find((c) => c.id === buyerId)?.balanceK ?? 0, saleCapK(state, player));

/** A chance que a tela mostra é a mesma que o sorteio usa. */
export function playOdds(state: FmCareerState, table: NegotiationTable): TableView['odds'] {
  const heat = lastHeat(table);
  if (table.status !== 'ABERTA' || heat === null || !table.counter) return { BLEFE: null, PRESSAO: null, SAIDA: table.status === 'ABERTA' ? 0 : null };
  const caught = (dealMemoryOf(state, memoryKey(table))?.code === 'BLEFOU') ? 0.3 : 0;
  const rival = table.rivalMoveId && getDepth(state).moves.some((m) => m.id === table.rivalMoveId && m.status === 'RUMOR');
  const odd = (v: number) => clamp(Math.round(v * 20) / 20, 0.05, 0.9);
  const player = findPlayer(state, table.playerId)?.player;
  // Pressão não tira de ninguém dinheiro que ele não tem.
  const beyond = table.kind === 'VENDA' && (!player || packageK(state, player, table.club, table.temper) > saleCeilingK(state, table.clubId, player));
  return {
    BLEFE: table.used.includes('BLEFE') ? null : odd(BLUFF[table.temper] + (hasRealAlternative(state, table) ? 0.25 : 0) - caught - (rival ? 0.15 : 0)),
    PRESSAO: table.used.includes('PRESSAO') || beyond ? null : odd(PRESS[table.temper] - PRESS_COLD[heat]),
    SAIDA: heat === 0 ? 0 : odd(RETURN[table.temper] * RETURN_COLD[heat] * (rival ? 0.5 : 1)),
  };
}

const roll = (state: FmCareerState, table: NegotiationTable, topic: string) => rngFor(state, `mesa-${table.playerId}-${table.stage}-${table.turns.length}-${topic}`)();

/** Diz que há outro nome na mesa. Se colar, o limite deles cai; se não, a conversa esfria e eles lembram. */
export function playBluff(state: FmCareerState, tableId: string): FmCareerState {
  const table = speaking(state, tableId);
  const player = table && findPlayer(state, table.playerId)?.player;
  const odd = table && playOdds(state, table).BLEFE;
  if (!table || !player || odd === null || odd === undefined) return state;
  const spoken = say(state, { ...table, used: [...table.used, 'BLEFE'] }, { by: 'NOS', code: 'BLEFE' });
  const up = table.kind === 'VENDA';
  if (roll(state, table, 'blefe') < odd) {
    const limitK = up ? Math.max(table.limitK, Math.min(table.limitK / BLUFF_CUT, saleCeilingK(state, table.clubId, player))) : table.limitK * BLUFF_CUT;
    const softer = { ...spoken, limitK, askK: limitK + (table.askK! - table.limitK) * 0.6 };
    const counter = counterFor(state, { ...softer, round: 2 }, player, table.counter!, softer.askK);
    return save(state, say(state, { ...softer, counter: counter.terms }, { by: 'ELES', code: 'BLEFE_COLOU', heat: lastHeat(table)!, ...withTerms(counter.terms), data: counter.data }));
  }
  const felt = remember(state, memoryKey(table), 'BLEFOU', table.playerNick);
  const patience = table.patience - 1;
  if (patience <= 0) return breakTable(felt, { ...spoken, patience: 0 }, 'BLEFE_PEGO');
  return save(felt, say(felt, { ...spoken, patience }, { by: 'ELES', code: 'BLEFE_PEGO', heat: 1, ...withTerms(table.counter!) }));
}

/** "É a nossa última proposta, resposta agora." Ou aceitam o que já dissemos, ou vão embora. */
export function playPressure(state: FmCareerState, tableId: string): FmCareerState {
  const table = speaking(state, tableId);
  const odd = table && playOdds(state, table).PRESSAO;
  if (!table || odd === null || odd === undefined) return state;
  const spoken = say(state, { ...table, used: [...table.used, 'PRESSAO'] }, { by: 'NOS', code: 'PRESSAO', ...withTerms(table.stage === 'CLUBE' ? table.club : table.player) });
  if (roll(state, table, 'pressao') < odd) return agree(state, spoken, 'ACEITOU');
  return breakTable(remember(state, memoryKey(table), 'ULTIMATO', table.playerNick), spoken, 'PRESSAO_FALHOU');
}

/** Sai da mesa. Quem estava perto de fechar pode ligar em um a três dias, por menos. */
export function leaveTable(state: FmCareerState, tableId: string): FmCareerState {
  const table = speaking(state, tableId);
  if (!table || (table.status !== 'ABERTA' && table.status !== 'ACORDO') || table.kind === 'VENDA') return state;
  const agreed = table.status === 'ACORDO' || (table.kind === 'COMPRA' && table.stage === 'JOGADOR');
  const out = say(state, { ...table, status: 'SAIMOS' }, { by: 'NOS', code: 'SAIDA' });
  // Desistir depois do aperto de mão com o clube pega mal.
  if (agreed) return endTalks(cool(remember(save(state, { ...out, counter: null }), table.stage === 'JOGADOR' && table.kind === 'COMPRA' ? table.clubId : memoryKey(table), 'DESISTIU', table.playerNick), table), table);
  if (!table.round) return endTalks(save(state, out), table);
  const odd = playOdds(state, table).SAIDA ?? 0;
  const returns = odd > 0 && roll(state, table, 'saida') < odd;
  const next = remember(save(state, returns ? { ...out, status: 'LIGAM', callbackDay: absDay(state) + 1 + Math.floor(roll(state, table, 'dia') * 3) } : { ...out, counter: null }), memoryKey(table), 'SAIU', table.playerNick);
  return returns ? cool(next, table) : endTalks(cool(next, table), table);
}

// ─── A conversa vaza ─────────────────────────────────────────────────────────

/** Chance de sair na imprensa a cada resposta deles e a cada noite com a conversa aberta. Nome conhecido corre mais. */
const LEAK_CHANCE = { VALUED: 0.22, STAR: 0.35 };
/** Quanto o limite deles sobe quando a notícia sai e ninguém entrou na disputa. */
export const LEAK_RISE = 0.05;

export interface LeakRisk {
  /** A mesma que o sorteio usa, 0..1. */
  chance: number;
  /** O que acontece se vazar hoje. */
  effect: LeakEffect;
  /** Quem entraria na disputa. A mesa avisa que há alguém, sem dizer quem. */
  buyer?: RealClub;
  /** O titular que viria perguntar da vaga. */
  out?: RealPlayer;
}

/** Lance de quem entra na disputa: perto do limite do dono, às vezes acima. */
const rivalBidK = (table: NegotiationTable) => Math.round(table.limitK * (0.92 + hash01(`${table.id}-lance`) * 0.12));

/** O que está em jogo se a conversa vazar. null: já vazou, ou o nome não é notícia. */
export function leakRisk(state: FmCareerState, table: NegotiationTable): LeakRisk | null {
  const player = findPlayer(state, table.playerId)?.player;
  if (!player || table.leak || table.status !== 'ABERTA' || (table.kind !== 'COMPRA' && table.kind !== 'LIVRE') || !isValuedPlayer(player)) return null;
  const chance = isStar(player) ? LEAK_CHANCE.STAR : LEAK_CHANCE.VALUED;
  if (table.stage === 'CLUBE') {
    const [buyer] = table.rivalMoveId || rumorFor(state, player.id) ? [] : interestedClubs(state, table.clubId, player, rivalBidK(table), 1);
    return buyer ? { chance, effect: 'RIVAL', buyer } : { chance, effect: 'PRECO' };
  }
  const out = slotFor(state, player);
  return out && mayAskOfNews(state, out.id) ? { chance, effect: 'VESTIARIO', out } : { chance, effect: 'PRECO' };
}

/** O que a imprensa sabe da conversa: de onde ele sai e a nossa última proposta ao clube. */
const talksOf = (state: FmCareerState, table: NegotiationTable) => {
  const { player, club } = findPlayer(state, table.playerId)!;
  const agreed = table.kind === 'COMPRA' && (table.stage === 'JOGADOR' || table.status === 'ACORDO');
  return { player, from: club && { id: club.id, name: club.name }, agreed, priceK: agreed || table.turns.some((t) => t.by === 'NOS' && t.club) ? table.club.cashK : 0 };
};

/** A conversa pode sair na imprensa. Se sair, acontece o que a mesa avisou, e o portal conta. */
function leakTalk(state: FmCareerState, tableId: string): FmCareerState {
  const table = findTable(state, tableId)!;
  const risk = leakRisk(state, table);
  if (!risk || roll(state, table, `vazou-${absDay(state)}`) >= risk.chance) return state;
  const { effect, buyer, out } = risk;
  const talks = talksOf(state, table);
  const bidK = rivalBidK(table);
  const moved = buyer ? openRivalMove(state, talks.player, buyer, bidK) : out ? askOfNews(state, out.id, table.playerNick) : state;
  const known: NegotiationTable = { ...table, leak: { day: absDay(state), effect }, ...(buyer && { rivalMoveId: getDepth(moved).moves[0].id }) };
  const next = effect === 'VESTIARIO' ? save(moved, known) : raise(moved, known, talks.player, buyer && { club: buyer.name, priceK: bidK });
  return addNote(tellTalks(next, { ...talks, effect, ...(buyer && { rival: { name: buyer.name, priceK: bidK } }), ...(out && { asked: out.nick }) }), { code: 'TALK_LEAKED', refId: table.playerId });
}

/** O limite sobe: o lance do outro clube vira o piso ou, sem outro clube, eles pedem mais. O que já tinham pedido sobe junto. */
function raise(state: FmCareerState, table: NegotiationTable, player: RealPlayer, rival?: { club: string; priceK: number }): FmCareerState {
  const limitK = rival ? Math.max(table.limitK, Math.round(rival.priceK * 1.03)) : table.limitK * (1 + LEAK_RISE);
  if (table.askK === null || !table.counter) return save(state, { ...table, limitK });
  const askK = rival ? Math.max(table.askK, limitK * 1.02) : table.askK * (1 + LEAK_RISE);
  const raised = { ...table, limitK, askK };
  const counter = counterFor(state, { ...raised, round: 2 }, player, table.counter, askK);
  const swap = isClubTerms(counter.terms) && getUserClub(state).players.find((p) => p.id === (counter.terms as ClubTerms).swapId);
  const mine = table.stage === 'CLUBE' ? table.club : table.player;
  const heat = rival ? 2 : Math.min(3, heatOf(ratioOf(table, limitK, packageK(state, player, mine, table.temper)))) as TableHeat;
  return save(state, say(state, { ...raised, counter: counter.terms }, {
    by: 'ELES', code: rival ? 'RIVAL_NA_MESA' : 'VAZOU', heat, ...withTerms(counter.terms), data: { ...counter.data, ...(swap && { nick: swap.nick }), ...rival },
  }));
}

/** O que tinha saído na imprensa acabou sem assinatura: o portal fecha a história. */
const endTalks = (state: FmCareerState, table: NegotiationTable): FmCareerState =>
  (table.leak && findPlayer(state, table.playerId) ? tellNoDeal(state, talksOf(state, table)) : state);

// ─── O tempo passa ───────────────────────────────────────────────────────────

const letter = (state: FmCareerState, table: NegotiationTable, subject: string, body: string): FmCareerState =>
  pushInbox(state, { from: 'OLHEIRO', senderName: table.clubId === FREE_AGENT_CLUB_ID || table.kind === 'RENOVACAO' ? table.playerNick : table.clubName, subject, body, playerId: table.playerId, link: 'MERCADO', choices: [] });

function callBack(state: FmCareerState, table: NegotiationTable): FmCareerState {
  const found = findPlayer(state, table.playerId);
  if (!found || (found.club?.id ?? FREE_AGENT_CLUB_ID) !== table.clubId || !table.counter) return save(state, { ...table, status: 'ESFRIOU' });
  const limitK = table.limitK * 0.97;
  const back: NegotiationTable = { ...table, status: 'ABERTA', patience: 1, limitK, askK: limitK * 1.01, dueDay: absDay(state) + 1, round: Math.max(2, table.round) };
  delete back.callbackDay;
  const mine = table.stage === 'CLUBE' ? table.club : table.player;
  const counter = counterFor(state, back, found.player, mine, back.askK!);
  const opened = save(state, say(state, { ...back, counter: counter.terms }, { by: 'ELES', code: 'LIGOU_DE_VOLTA', heat: 3, ...withTerms(counter.terms), data: counter.data }));
  const askText = isClubTerms(counter.terms) ? formatMoneyK(counter.terms.cashK) : `${formatMoneyK(counter.terms.salaryK)} por mês`;
  return openDecision(letter(opened, table, `${table.playerNick}: voltaram a ligar`, `Vocês saíram da mesa e eles pensaram melhor: ${askText}. A resposta é até amanhã.`), { kind: 'TABLE', sourceId: table.id }, { dueDay: back.dueDay });
}

/** Outro clube levou quem estávamos negociando, ou acabamos de negociar. */
function loseTo(state: FmCareerState, table: NegotiationTable, move: MarketMove): FmCareerState {
  const ours = table.stage === 'CLUBE' && table.round ? ` Nossa última proposta foi ${formatMoneyK(table.club.cashK)}.` : '';
  const lost = save(state, say(state, { ...table, status: 'PERDIDA', counter: null }, { by: 'ELES', code: 'RIVAL_LEVOU', heat: 0, data: { club: move.toName, priceK: move.priceK } }));
  return letter(lost, table, `${move.toName} levou ${table.playerNick} antes de nós`, `${move.priceK ? `Pagou ${formatMoneyK(move.priceK)}.` : 'Assinou livre.'}${ours}`);
}

const RECENT_DAYS = 28;

/** Volta a correr o prazo de uma conversa que um campeonato parou: cada dia parado conta de novo. */
function resume(table: NegotiationTable, today: number): NegotiationTable {
  const { heldSince = today, ...rest } = table;
  const days = today - heldSince;
  return { ...rest, dueDay: rest.dueDay + days, ...(rest.callbackDay !== undefined && { callbackDay: rest.callbackDay + days }) };
}

/** Abertura do dia e virada da semana: prazos, telefonemas e quem perdeu o jogador para outro clube. */
export function advanceTables(state: FmCareerState): FmCareerState {
  const today = absDay(state);
  let next = state;
  for (const seen of getDepth(state).tables) {
    if (seen.status === 'ASSINADA' || seen.status === 'PERDIDA') continue;
    const waits = isWaiting(seen);
    // Quem já foi para outro clube não espera campeonato nenhum: a conversa acabou, e a carta sai hoje.
    const moved = seen.kind !== 'VENDA' && (findPlayer(next, seen.playerId)?.club?.id ?? FREE_AGENT_CLUB_ID) !== seen.clubId;
    if (waits && !moved && tableLock(next, seen)) {
      if (seen.heldSince === undefined) next = save(next, { ...seen, heldSince: today });
      continue;
    }
    const table = seen.heldSince === undefined ? seen : resume(seen, today);
    if (table !== seen) next = save(next, table);
    const live = table.status === 'ABERTA' || table.status === 'ACORDO';
    if (table.kind === 'VENDA') {
      const offer = findDecision(next, table.decisionId ?? '');
      if (live && !(offer && isPending(offer))) next = save(next, { ...table, status: 'ESFRIOU', counter: null });
      continue;
    }
    const found = findPlayer(next, table.playerId);
    const move = getDepth(next).moves.find((m) => m.playerId === table.playerId && m.status === 'FECHADO' && firstDayOf(m.dueAbsWeek) >= table.openedDay && m.fromClubId === table.clubId);
    if (move && table.kind !== 'RENOVACAO' && today - table.openedDay <= RECENT_DAYS) next = loseTo(next, table, move);
    // Quem ligaria na véspera de a mesa fechar espera ela abrir: a resposta é para amanhã.
    else if (table.status === 'LIGAM') next = table.callbackDay! <= today && !talkLock(next, table.kind, table.clubId, getDiary(next).day + 1) ? callBack(next, table) : next;
    else if (!live) continue;
    else if (!found || (found.club?.id ?? FREE_AGENT_CLUB_ID) !== table.clubId) next = save(next, { ...table, status: 'PERDIDA', counter: null });
    else if (table.dueDay < today) next = endTalks(cool(save(next, say(next, { ...table, status: 'ESFRIOU', counter: null }, { by: 'ELES', code: 'ESFRIOU', heat: 1 })), table, 7), table);
    // Na virada da semana o mercado anda por conta própria: a noite de domingo não conta.
    else if (getDiary(next).day > 0 && table.openedDay < today) next = leakTalk(next, table.id);
  }
  return next;
}
