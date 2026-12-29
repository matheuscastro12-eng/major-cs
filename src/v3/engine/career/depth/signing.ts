// Depois do aperto de mão: a assinatura, o que ela mexe no time, a estreia, o veredito e a conta que fica.
import { FREE_AGENT_CLUB_ID, marketBuyoutK, worthK } from '../../../data/realTeams.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { clamp, decimalText, formatMoneyK } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { LOAN_WEEKS, recordNegotiation } from '../market.ts';
import {
  absWeek, book, ensureFiveStarters, getUserClub, isBuilding, MAX_ROSTER, pushInbox, pushNews, shiftBoard, shiftChemistry, syncFinances, updateClub, updateUserPlayers,
} from '../shared.ts';
import { syncRebuild } from '../rebuild/rebuild.ts';
import { dropGoneStories } from '../story/story.ts';
import type { FmCareerState, FmMatchRecord, TransferNegotiation } from '../types.ts';
import { forgetPlayer, NO_CLAUSES, paySellOn, setClauses, TRIED_LANGUAGE } from './deals.ts';
import { getLanguageAdaptation, makePlayerPromise, PROMISE_CATALOG } from './lockerRoom.ts';
import { getScoutedLevels } from './scouting.ts';
import { breakStay, stayToll } from './squadCalls.ts';
import type { StayToll } from './squadCalls.ts';
import { findPlayer, getDepth, majorKey, withDepth } from './state.ts';
import { creditLineK, findTable, installments, leverWorth, slotFor } from './table.ts';
import { setMove } from './transfers.ts';
import type { Arrival, ArrivalSpan, NegotiationTable } from './types.ts';
import { fieldDeltaPp, getPlayerWill, remember, saleValueK } from './valuation.ts';
import { COVER_WEEKS, deskLock, ourMajorLock, tableLock } from './window.ts';

// ─── O que a chegada mexe ────────────────────────────────────────────────────

export interface ArrivalImpact {
  /** Titular que perde a vaga se ele entrar no time. */
  out: { id: string; nick: string; morale: number } | null;
  /** Chance por round que o time ganha ou perde, em pontos percentuais, já com idioma, moral e entrosamento. */
  fieldPp: number;
  chemistry: number;
  /** 0..100: quanto ele entende a call hoje. */
  language: number;
  /** Entra numa função que o time já tinha coberta. */
  sameRole: boolean;
  payrollK: [before: number, after: number];
  /** Posição dele entre os salários do elenco, 1 = o maior. */
  wageRank: number;
  /** Titulares do mesmo nível ou melhores que passam a ganhar bem menos. */
  jealous: { id: string; nick: string; morale: number }[];
  fans: number;
  board: number;
  /** Quem ouviu "fica" na análise do elenco e perde a vaga ou vai na troca: o que quebrar isso custa. */
  words: StayToll[];
}

const OUT_MORALE = -7;
const JEALOUS_MORALE = -5;
const JEALOUS_SHARE = 0.65;
const HARD_LANGUAGE = 45;
/** Sem ninguém para comparar, o nível que já anima a torcida. */
const FIRST_NAME = 74;
/** Gastar mais do que esta parte do caixa num nome só deixa a diretoria tensa. */
const BOARD_SHARE = 0.6;

/** O elenco com ele dentro e a conta de cada efeito. A tela mostra a conta; a assinatura usa o elenco. */
function seat(before: FmCareerState, player: RealPlayer, salaryK: number, starter: boolean, nowK: number, swapId: string | null): { joined: FmCareerState; impact: ArrivalImpact } {
  const slot = starter ? slotFor(before, player, swapId) : null;
  const words = [swapId, slot?.id].flatMap((id) => (id && stayToll(before, id)) || []);
  const sent = swapId ? breakStay(before, swapId, null) : before;
  const state = slot ? breakStay(sent, slot.id, player.nick) : sent;
  const user = getUserClub(state);
  const stay = user.players.filter((p) => p.id !== swapId);
  const language = Math.round(getLanguageAdaptation(state, player));
  const replaced = slot ?? user.players.find((p) => p.id === swapId && p.isStarter);
  const sameRole = !starter || !replaced || replaced.role === player.role;
  // Sem time ainda, não há entrosamento para perder: ele nasce no dia em que os cinco fecham.
  const chemistry = user.building ? 0 : !starter ? -1 : -2 - (language < HARD_LANGUAGE ? 2 : 0) - (sameRole ? 0 : 2);
  const jealous = stay.filter((p) => p.isStarter && p.id !== slot?.id && !p.loan && p.overall >= player.overall - 1 && p.salaryK < salaryK * JEALOUS_SHARE)
    .sort((a, b) => a.salaryK - b.salaryK).slice(0, 2).map((p) => ({ id: p.id, nick: p.nick, morale: JEALOUS_MORALE }));
  const best = stay.length ? Math.max(...stay.map((p) => p.overall)) : FIRST_NAME;
  const impact: ArrivalImpact = {
    out: slot ? { id: slot.id, nick: slot.nick, morale: OUT_MORALE } : null, fieldPp: 0, chemistry, language, sameRole,
    payrollK: [state.finances.monthlyPayrollK, stay.reduce((s, p) => s + p.salaryK, salaryK)], wageRank: 1 + stay.filter((p) => p.salaryK > salaryK).length, jealous,
    fans: player.overall >= 86 || player.overall > best ? 5 : player.overall >= best - 2 ? 2 : 0, board: nowK > Math.max(1, user.balanceK) * BOARD_SHARE ? -3 : 0, words,
  };
  const mood = new Map([...jealous, ...(impact.out ? [impact.out] : [])].map((p) => [p.id, p.morale]));
  const joined = updateClub(chemistry ? shiftChemistry(state, chemistry, 'CHEGADA', player.nick) : state, user.id, (c) => ensureFiveStarters({
    ...c, players: [...stay.map((p) => ({ ...p, isStarter: p.isStarter && p.id !== slot?.id, morale: clamp(p.morale + (mood.get(p.id) ?? 0), 0, 100) })), {
      ...player, clubId: c.id, isStarter: starter, salaryK, morale: clamp(66 + Math.round(getPlayerWill(state, player).score / 4), 0, 100),
    }],
  }, `s${absWeek(state)}-${player.id}`));
  return { joined, impact: { ...impact, fieldPp: starter || words.length ? fieldDeltaPp(before, joined) : 0 } };
}

/** A conta da chegada, antes de assinar. É a mesma que a assinatura aplica. */
export const arrivalImpact = (state: FmCareerState, player: RealPlayer, salaryK: number, starter: boolean, nowK = 0, swapId: string | null = null): ArrivalImpact =>
  seat(state, player, salaryK, starter, nowK, swapId).impact;

/**
 * O efeito em campo com o que o olheiro sabe: do pior ao melhor nível que ele pode ter. O número real aparece depois
 * da assinatura e cai sempre dentro desta faixa.
 */
export function arrivalRange(state: FmCareerState, player: RealPlayer, salaryK: number, nowK = 0, swapId: string | null = null): [low: number, high: number] {
  const [low, high] = getScoutedLevels(state, player).overall ?? [player.overall, player.overall];
  const at = (overall: number) => arrivalImpact(state, { ...player, overall }, salaryK, true, nowK, swapId).fieldPp;
  return low === high ? [at(low), at(low)] : [at(low), at(high)];
}

// ─── Assinatura ──────────────────────────────────────────────────────────────

export type SignProblem = 'SEM_ACORDO' | 'CAIXA' | 'CREDITO' | 'ELENCO_CHEIO' | 'JOGADOR_SAIU' | 'PARTIDA' | 'CAMPEONATO' | 'TROCA_TRAVADA';

/** Semanas de um empréstimo assinado hoje: o que tapa um buraco no meio do torneio é curto. */
export const loanWeeks = (state: FmCareerState): number => (deskLock(state) ? COVER_WEEKS : LOAN_WEEKS);

/** O que sai do caixa no dia da assinatura. */
export const costNowK = (table: NegotiationTable) =>
  (table.kind === 'COMPRA' || table.kind === 'EMPRESTIMO' ? table.club.cashK : 0) + (table.kind === 'EMPRESTIMO' ? 0 : table.player.signingK);

export function signProblem(state: FmCareerState, table: NegotiationTable): SignProblem | null {
  const user = getUserClub(state);
  const found = findPlayer(state, table.playerId);
  if (table.status !== 'ACORDO') return 'SEM_ACORDO';
  if (state.liveMatch) return 'PARTIDA';
  if (tableLock(state, table)) return 'CAMPEONATO';
  if (table.club.swapId && ourMajorLock(state, table.club.swapId)) return 'TROCA_TRAVADA';
  if (!found || found.player.loan || (found.club?.id ?? FREE_AGENT_CLUB_ID) !== table.clubId) return 'JOGADOR_SAIU';
  if (table.club.swapId && !user.players.some((p) => p.id === table.club.swapId)) return 'JOGADOR_SAIU';
  if (costNowK(table) > Math.max(0, user.balanceK)) return 'CAIXA';
  if (table.kind === 'COMPRA' && table.club.laterK > creditLineK(state)) return 'CREDITO';
  return table.kind !== 'RENOVACAO' && !table.club.swapId && user.players.length >= MAX_ROSTER ? 'ELENCO_CHEIO' : null;
}

/** Contrato novo, com as luvas, a multa e a promessa que segurou o salário. */
function writeContract(state: FmCareerState, table: NegotiationTable, before: RealPlayer): FmCareerState {
  const { salaryK, months, releaseClauseK, promise, signingK } = table.player;
  let next = updateUserPlayers(state, (p) => (p.id === table.playerId ? { ...p, salaryK, contractMonths: months, buyoutK: marketBuyoutK(p.overall, p.potential, months, salaryK) } : p));
  next = setClauses(next, table.playerId, { ...(getDepth(next).clauses[table.playerId] ?? NO_CLAUSES), releaseClauseK });
  if (signingK) next = book(next, `Luvas: ${table.playerNick}`, -signingK, 'TRANSFERENCIA');
  const promised = promise ? makePlayerPromise(next, table.playerId, promise, undefined, 2) : next;
  if (promised === next) return syncFinances(next);
  // Quebrou a promessa, o salário vai para o que ele pediria sem ela.
  const raiseK = Math.max(0.5, Math.round(leverWorth(state, before, table.player, table.temper).promise * 2) / 2);
  const rider = { promiseId: getDepth(promised).promises[0].id, salaryK: salaryK + raiseK };
  return syncFinances(withDepth(promised, { riders: { ...getDepth(promised).riders, [table.playerId]: rider } }));
}

const SPAN = 8;
const spanOf = (state: FmCareerState): ArrivalSpan => {
  const last = state.matchHistory.slice(0, SPAN);
  return { won: last.filter((m) => m.result === 'V').length, total: last.length };
};

const RECORD_KIND = { COMPRA: 'COMPRA', EMPRESTIMO: 'EMPRESTIMO', LIVRE: 'AGENTE_LIVRE', RENOVACAO: 'RENOVACAO' } as const satisfies Record<Exclude<NegotiationTable['kind'], 'VENDA'>, TransferNegotiation['kind']>;

/** Fecha a mesa, guarda como cada lado foi tratado e registra o negócio. */
function settleTable(state: FmCareerState, table: NegotiationTable, player: RealPlayer, message: string): FmCareerState {
  const money = table.kind === 'COMPRA' || table.kind === 'EMPRESTIMO';
  const haggled = (stage: NegotiationTable['stage']) => table.turns.filter((t) => t.stage === stage && t.by === 'NOS' && t.code === 'OFERTA').length > 1;
  let next = money ? remember(state, table.clubId, haggled('CLUBE') ? 'FECHOU' : 'PAGOU_PEDIDO', table.playerNick) : state;
  if (table.kind !== 'EMPRESTIMO') next = remember(next, table.playerId, haggled('JOGADOR') ? 'FECHOU' : 'PAGOU_PEDIDO', table.playerNick);
  const depth = getDepth(next);
  // Duas semanas de treino no teste já valem como adaptação.
  const tried = depth.trials.some((t) => t.playerId === player.id && t.status === 'CONCLUIDO');
  next = withDepth(next, {
    tables: depth.tables.map((t) => (t.id === table.id ? { ...t, status: 'ASSINADA' as const } : t)), trials: depth.trials.filter((t) => t.playerId !== player.id),
    ...(tried && { languageAdaptation: { ...depth.languageAdaptation, [player.id]: Math.max(TRIED_LANGUAGE, getLanguageAdaptation(next, player)) } }),
  });
  return recordNegotiation(next, player, { id: table.clubId, name: table.clubName }, {
    kind: table.club.swapId ? 'TROCA' : RECORD_KIND[table.kind as keyof typeof RECORD_KIND], status: 'ACEITA', offeredK: money ? table.club.cashK : table.player.salaryK, counterK: null, message,
  });
}

function renew(state: FmCareerState, table: NegotiationTable, player: RealPlayer): FmCareerState {
  const { months, salaryK } = table.player;
  const happy = updateUserPlayers(state, (p) => (p.id === player.id ? { ...p, morale: clamp(p.morale + 6, 0, 100) } : p));
  return pushNews(settleTable(writeContract(happy, table, player), table, player, `${player.nick} assinou por ${months} meses.`), {
    category: 'Equipe', title: `${player.nick} renova`, body: `Vínculo de ${months} meses, ${formatMoneyK(salaryK)} por mês.`,
  });
}

/**
 * Assina o que foi combinado. starter decide se o reforço já joga a próxima partida, no lugar do titular da função.
 * O que muda no time é o que arrivalImpact mostrou.
 */
export function signTable(state: FmCareerState, tableId: string, plays = false): FmCareerState {
  // Com vaga aberta no time, ninguém chega para o banco.
  const starter = plays || isBuilding(state);
  const table = findTable(state, tableId);
  if (!table || table.kind === 'VENDA' || signProblem(state, table)) return state;
  const { player, club: seller } = findPlayer(state, table.playerId)!;
  if (table.kind === 'RENOVACAO') return renew(state, table, player);
  const user = getUserClub(state);
  const loan = table.kind === 'EMPRESTIMO';
  const { cashK, laterK, goalBonusK, sellOnPct } = table.club;
  const swap = table.club.swapId ? user.players.find((p) => p.id === table.club.swapId) : undefined;
  const swapK = swap ? saleValueK(state, swap) : 0;
  const salaryK = loan ? player.salaryK : table.player.salaryK;
  const serial = `s${absWeek(state)}-${player.id}`;
  const running = majorKey(state);
  const { joined, impact } = seat(state, player, salaryK, starter, costNowK(table), swap?.id ?? null);

  let next = seller ? updateClub(joined, seller.id, (c) => ensureFiveStarters({
    ...c, balanceK: c.balanceK + cashK, players: [...c.players.filter((p) => p.id !== player.id), ...(swap ? [{ ...swap, clubId: c.id, isStarter: player.isStarter }] : [])],
  }, serial)) : { ...joined, freeAgents: joined.freeAgents.filter((p) => p.id !== player.id) };
  if (swap) next = forgetPlayer(paySellOn(next, swap.id, swap.nick, swapK), swap.id);
  if (loan) next = updateUserPlayers(next, (p) => (p.id === player.id ? { ...p, loan: { ownerClubId: seller!.id, weeksLeft: loanWeeks(state) } } : p));
  if (cashK) next = book(next, `${loan ? 'Empréstimo' : swap ? 'Troca' : 'Compra'}: ${player.nick} (${table.clubName})`, -cashK, 'TRANSFERENCIA');
  if (laterK) next = withDepth(next, { debts: [...getDepth(next).debts, ...installments(table, 1)] });
  const paidK = cashK + laterK + swapK + (loan ? 0 : table.player.signingK);
  next = withDepth(next, { ties: { ...getDepth(next).ties, [player.id]: {
    paidK, absWeek: absWeek(state), ...(sellOnPct ? { sellOn: { clubId: table.clubId, clubName: table.clubName, pct: sellOnPct } } : {}),
    ...(goalBonusK ? { goalBonus: { clubId: table.clubId, amountK: goalBonusK, ...(running && { after: running }) } } : {}),
  } } });
  if (!loan) next = writeContract(next, table, player);
  next = shiftBoard({ ...next, hltv: shiftFans(next.hltv, impact.fans) }, impact.board);

  const arrival: Arrival = {
    id: `chegada-${table.id}`, kind: table.kind, playerId: player.id, playerNick: player.nick, fromName: table.clubName, absWeek: absWeek(state), costK: paidK, salaryK,
    outNick: impact.out?.nick ?? (swap?.isStarter ? swap.nick : null), before: spanOf(state), since: { won: 0, total: 0, ratingSum: 0 },
  };
  const depth = getDepth(next);
  next = withDepth(next, { arrivals: [arrival, ...depth.arrivals].slice(0, 20), joinedAbsWeek: { ...depth.joinedAbsWeek, [player.id]: absWeek(state) } });
  if (table.rivalMoveId) next = setMove(next, table.rivalMoveId, { status: 'NOSSO' });
  if (swap) next = dropGoneStories(next);
  next = settleTable(next, table, player, seller ? `${seller.name} aceitou. ${player.nick} assinou.` : `${player.nick} é nosso, sem taxa.`);
  const price = !seller ? 'Chega livre.' : cashK ? `${formatMoneyK(cashK)} à vista.` : 'Nada à vista.';
  return syncRebuild(syncFinances(pushNews(next, {
    category: 'Mercado', title: `OFICIAL: ${player.nick} é de ${user.name}`, body: `${price}${swap ? ` ${swap.nick} foi na troca.` : ''} ${starter ? 'Estreia no próximo jogo.' : 'Começa no banco.'}`,
  })));
}

// ─── Estreia e veredito ──────────────────────────────────────────────────────

export const VERDICT_SERIES = 8;
/** O que o conselho, a torcida e o jogador fazem com a conclusão. */
export const VERDICT_EFFECT = { VALEU: { board: 4, fans: 3, morale: 5 }, NORMAL: { board: 0, fans: 0, morale: 0 }, PESOU: { board: -4, fans: -3, morale: -4 } } as const;

/** Rating primeiro; as vitórias a mais ou a menos desde a chegada decidem o caso apertado. */
export function readVerdict({ before, since }: Pick<Arrival, 'before' | 'since'>): NonNullable<Arrival['verdict']> {
  const rating = since.ratingSum / since.total;
  const lift = since.won / since.total - (before.total ? before.won / before.total : 0.5);
  return rating >= 1.1 || (rating >= 1 && lift >= 0.12) ? 'VALEU' : rating < 0.95 && lift <= 0 ? 'PESOU' : 'NORMAL';
}

const VERDICT_SUBJECT: Record<NonNullable<Arrival['verdict']>, (nick: string) => string> = {
  VALEU: (nick) => `${nick} valeu o investimento`, NORMAL: (nick) => `Oito séries com ${nick}`, PESOU: (nick) => `${nick} ainda não se pagou`,
};

/** Conta a série recém-gravada para quem chegou: a estreia no dia, o veredito depois de oito séries em campo. */
export function trackArrivals(state: FmCareerState): FmCareerState {
  const [record] = state.matchHistory as (FmMatchRecord | undefined)[];
  const lines = record && state.quickMatch?.matchId === record.id ? state.quickMatch.lines.filter((l) => l.mine) : [];
  if (!record || !lines.length) return state;
  const depth = getDepth(state);
  const played = new Set(lines.map((l) => l.playerId));
  const ties = Object.fromEntries(Object.entries(depth.ties).map(([id, t]) => [id, played.has(id) ? { ...t, series: (t.series ?? 0) + 1 } : t]));
  let next = withDepth(state, { ties });
  const won = record.result === 'V';
  for (const arrival of depth.arrivals) {
    const line = lines.find((l) => l.playerId === arrival.playerId);
    const player = getUserClub(next).players.find((p) => p.id === arrival.playerId);
    if (!line || !player || arrival.verdict) continue;
    const since = { won: arrival.since.won + Number(won), total: arrival.since.total + 1, ratingSum: Math.round((arrival.since.ratingSum + line.rating) * 100) / 100 };
    const verdict = since.total >= VERDICT_SERIES ? readVerdict({ before: arrival.before, since }) : undefined;
    const updated: Arrival = { ...arrival, since, debut: arrival.debut ?? { opponentName: record.opponentName, won, rating: line.rating }, ...(verdict ? { verdict } : {}) };
    next = withDepth(next, { arrivals: getDepth(next).arrivals.map((x) => (x.id === arrival.id ? updated : x)) });
    if (!arrival.debut) {
      const benched = getUserClub(next).players.find((p) => p.nick === arrival.outNick && !p.isStarter);
      next = pushInbox(next, {
        from: 'TECNICO', senderName: next.staff.find((m) => m.role === 'ASSISTENTE_TATICO')?.name ?? 'Assistente técnico', playerId: player.id, subject: `A estreia de ${player.nick}`, link: 'ELENCO', choices: [],
        body: `Rating ${decimalText(line.rating)} na ${won ? 'vitória' : 'derrota'} contra ${record.opponentName}.${benched ? ` ${benched.nick} viu do banco.` : ''}`,
      });
    }
    if (!verdict) continue;
    const { board, fans, morale } = VERDICT_EFFECT[verdict];
    next = updateUserPlayers(shiftBoard({ ...next, hltv: shiftFans(next.hltv, fans) }, board), (p) => (p.id === player.id ? { ...p, morale: clamp(p.morale + morale, 0, 100) } : p));
    next = pushInbox(next, {
      from: 'DIRETORIA', senderName: 'Conselho do clube', playerId: player.id, subject: VERDICT_SUBJECT[verdict](player.nick), link: 'ELENCO', choices: [],
      body: `Desde que chegou: ${since.won} vitórias em ${since.total}, rating ${decimalText(since.ratingSum / since.total)}.${arrival.before.total ? ` Antes, ${arrival.before.won} em ${arrival.before.total}.` : ''} Custou ${formatMoneyK(arrival.costK)}, hoje vale ${formatMoneyK(worthK(player))}.`,
    });
  }
  return next;
}

// ─── Contas que ficam ────────────────────────────────────────────────────────

/** Fechamento do mês: parcelas dos negócios, dos dois lados. */
export function settleDebts(state: FmCareerState): FmCareerState {
  const { debts } = getDepth(state);
  if (!debts.length) return state;
  const paid = debts.reduce((s, d) => {
    const dueK = d.monthsLeft === 1 ? d.lastK ?? d.perMonthK : d.perMonthK;
    return dueK ? book(updateClub(s, d.clubId, (c) => ({ ...c, balanceK: c.balanceK + dueK })), `Parcela: ${d.playerNick}`, -dueK, 'TRANSFERENCIA') : s;
  }, state);
  return withDepth(paid, { debts: debts.map((d) => ({ ...d, monthsLeft: d.monthsLeft - 1 })).filter((d) => d.monthsLeft > 0) });
}

/** Campanha de Major aberta depois da assinatura: vence o bônus combinado com o clube que vendeu, uma vez por jogador. */
export function payGoalBonuses(state: FmCareerState): FmCareerState {
  const running = majorKey(state);
  if (!running) return state;
  let next = state;
  for (const player of getUserClub(state).players) {
    const { goalBonus, ...rest } = getDepth(state).ties[player.id] ?? {};
    if (!goalBonus || goalBonus.after === running) continue;
    next = book(updateClub(next, goalBonus.clubId, (c) => ({ ...c, balanceK: c.balanceK + goalBonus.amountK })), `Bônus de meta: ${player.nick}`, -goalBonus.amountK, 'TRANSFERENCIA');
    next = withDepth(next, { ties: { ...getDepth(next).ties, [player.id]: { ...rest, paidK: rest.paidK + goalBonus.amountK } } });
  }
  return next;
}

/** Promessa de contrato quebrada: o gatilho sobe o salário e o jogador guarda. */
export function chargeRiders(state: FmCareerState): FmCareerState {
  let next = state;
  for (const [id, rider] of Object.entries(getDepth(state).riders)) {
    const promise = getDepth(state).promises.find((p) => p.id === rider.promiseId);
    if (promise?.status === 'ATIVA') continue;
    const riders = { ...getDepth(next).riders };
    delete riders[id];
    next = withDepth(next, { riders });
    const player = getUserClub(next).players.find((p) => p.id === id);
    if (promise?.status !== 'QUEBRADA' || !player || player.salaryK >= rider.salaryK) continue;
    next = remember(syncFinances(updateUserPlayers(next, (p) => (p.id === id ? { ...p, salaryK: rider.salaryK } : p))), id, 'PROMESSA', player.nick);
    next = pushInbox(next, {
      from: 'JOGADOR', senderName: player.nick, playerId: id, subject: 'Estava no contrato', link: 'ELENCO', choices: [],
      body: `${PROMISE_CATALOG[promise.kind].label}: não aconteceu. Meu salário sobe de ${formatMoneyK(player.salaryK)} para ${formatMoneyK(rider.salaryK)} por mês, como assinamos.`,
    });
  }
  return next;
}

/** Esquece o que ficou combinado sobre quem já saiu. O fim de um empréstimo é lembrado por um ano. */
export function pruneTies(state: FmCareerState): FmCareerState {
  const now = absWeek(state);
  const mine = new Set(getUserClub(state).players.map((p) => p.id));
  // Garoto comprado que ainda está no academy também tem conta com o clube de onde veio.
  const kids = new Set(state.academy.map((p) => p.id));
  const { ties, listed, soldShares } = getDepth(state);
  const keep = <T>(all: Record<string, T>, test: (id: string, value: T) => boolean) => Object.fromEntries(Object.entries(all).filter(([id, v]) => test(id, v)));
  const next = {
    ties: keep(ties, (id, t) => mine.has(id) || kids.has(id) || (t.loanEndAbsWeek !== undefined && now - t.loanEndAbsWeek < 52)), listed: keep(listed, (id) => mine.has(id)), soldShares: keep(soldShares, (id) => !mine.has(id) && !!findPlayer(state, id)?.club),
  };
  const same = Object.keys(next.ties).length === Object.keys(ties).length && Object.keys(next.listed).length === Object.keys(listed).length && Object.keys(next.soldShares).length === Object.keys(soldShares).length;
  return same ? state : withDepth(state, next);
}
