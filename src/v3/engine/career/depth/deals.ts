// Mercado estilo manager: testes, empréstimo da base, contratos com cláusulas e disputa de propostas.
import { FREE_AGENT_CLUB_ID, marketBuyoutK, worthK } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { clamp, formatMoneyK } from '../../career.ts';
import { coverAcademy, openAcademies, setKid } from '../academy/desk.ts';
import { coverLeaves, coverStuck, endAcademyLoan } from '../academy/trade.ts';
import { negotiateContractRenewal, signFreeAgent, STAFF_CATALOG, submitTransferBid, transferAskK, transferBlocker } from '../market.ts';
import {
  absWeek, ageGrowthFactor, book, changeOverall, ensureFiveStarters, getUserClub, MAX_ROSTER, pushInbox, pushNews, rngFor, shiftChemistry, startersOf,
  syncFinances, updateClub,
} from '../shared.ts';
import { absDay, closeDecision, CLOSING_DAY, findDecision, firstDayOf, getDiary, isPending, onCooldown, openDecision, setCooldown, addNote } from '../diary.ts';
import type { FmCareerState, FmDecision, FmMatchRecord } from '../types.ts';
import { tellDeal, tellSale } from '../news.ts';
import { marketPull } from '../story/effects.ts';
import { featOf, rememberPlayers } from '../story/people.ts';
import { plainSetup } from '../scrim/room.ts';
import { advanceAcademyFocus } from './academy.ts';
import { refuseOffer } from './lockerRoom.ts';
import { getPersonalityTraits, raiseKnowledge, traitLabel, trueCeiling } from './scouting.ts';
import { findPlayer, getDepth, majorKey, withDepth } from './state.ts';
import type { AcademyLoan, BiddingResponse, BiddingRival, ComingOffer, ContractClauses, ContractOffer, NegotiationTable, PlayerTrial, TrainingBlock, TransferBiddingWar } from './types.ts';
import { saleCapK, saleValueK } from './valuation.ts';
import { closedDesks, deskLock, heldByMajor, ourMajorLock, talkLock } from './window.ts';

const patchById = <T extends { id: string }>(list: T[], id: string, change: Partial<T>) => list.map((x) => (x.id === id ? { ...x, ...change } : x));

// ─── Cláusulas ───────────────────────────────────────────────────────────────

export const NO_CLAUSES: ContractClauses = { majorBonusK: 0, prizeSharePct: 0, releaseClauseK: 0, benchSalaryCutPct: 0 };
export const CLAUSE_LIMITS = { majorBonusK: 500, prizeSharePct: 30, benchSalaryCutPct: 50 } as const;

/** Completa e confere. null quando algum número está fora do limite. */
function readClauses(input: Partial<ContractClauses> | undefined, base = NO_CLAUSES): ContractClauses | null {
  const c = { ...base, ...input };
  const ok = Object.values(c).every((v) => Number.isFinite(v) && v >= 0)
    && c.majorBonusK <= CLAUSE_LIMITS.majorBonusK && c.prizeSharePct <= CLAUSE_LIMITS.prizeSharePct && c.benchSalaryCutPct <= CLAUSE_LIMITS.benchSalaryCutPct;
  return ok ? c : null;
}
export const getPlayerClauses = (state: FmCareerState, playerId: string): ContractClauses => getDepth(state).clauses[playerId] ?? NO_CLAUSES;

/**
 * Quanto as cláusulas valem por mês para o jogador, em mil. Bônus e premiação somam; desconto no banco subtrai, mais
 * para quem é reserva. Multa rescisória baixa agrada: é a porta de saída. Nunca passa de 35% do salário.
 */
export function clauseValueK(player: RealPlayer, salaryK: number, clauses: ContractClauses): number {
  const { releaseClauseK: release } = clauses;
  const door = release > 0 ? clamp(1.5 - release / Math.max(1, worthK(player) || salaryK * 24), 0, 1) * salaryK * 0.12 : 0;
  const value = clauses.majorBonusK * 0.05 + salaryK * (clauses.prizeSharePct / 100) * 0.8 + door
    - salaryK * (clauses.benchSalaryCutPct / 100) * (player.isStarter ? 0.2 : 0.7);
  return Math.round(clamp(value, -salaryK * 0.35, salaryK * 0.35));
}

export const setClauses = (state: FmCareerState, playerId: string, clauses: ContractClauses): FmCareerState => {
  const rest = { ...getDepth(state).clauses };
  delete rest[playerId];
  return withDepth(state, { clauses: Object.values(clauses).some((v) => v > 0) ? { ...rest, [playerId]: clauses } : rest });
};

/**
 * Proposta com cláusulas: renovação para quem é do elenco, contratação para quem está livre. A resposta fica em
 * negotiations[0], como nas outras. Sem clauses numa renovação, as atuais continuam.
 */
export function submitContractOffer(state: FmCareerState, playerId: string, offer: ContractOffer): FmCareerState {
  const mine = getUserClub(state).players.find((p) => p.id === playerId);
  const player = mine ?? state.freeAgents.find((p) => p.id === playerId);
  const clauses = readClauses(offer.clauses, mine ? getPlayerClauses(state, playerId) : NO_CLAUSES);
  if (!player || !clauses) return state;
  const valueK = clauseValueK(player, offer.salaryK, clauses);
  const next = mine ? negotiateContractRenewal(state, playerId, offer.salaryK, offer.months, valueK) : signFreeAgent(state, playerId, offer.salaryK, offer.months, valueK);
  return next !== state && next.negotiations[0].status === 'ACEITA' ? setClauses(next, playerId, clauses) : next;
}

/** Parte da premiação da partida que vai para quem tem a cláusula. */
export function payPrizeShares(state: FmCareerState, record: FmMatchRecord): FmCareerState {
  const share = getUserClub(state).players.reduce((s, p) => s + getPlayerClauses(state, p.id).prizeSharePct, 0);
  // Mesmo com o elenco inteiro no teto, o clube fica com um terço.
  const amountK = Math.round((record.prizeK * Math.min(66, share)) / 100);
  return amountK ? book(state, 'Premiação dividida com jogadores', -amountK, 'FOLHA') : state;
}

/** Bônus de Major, uma vez por edição disputada. */
export function payMajorBonuses(state: FmCareerState): FmCareerState {
  const key = majorKey(state);
  if (!key || key === getDepth(state).paidMajorKey) return state;
  const amountK = getUserClub(state).players.reduce((s, p) => s + getPlayerClauses(state, p.id).majorBonusK, 0);
  const next = withDepth(state, { paidMajorKey: key });
  return amountK ? book(next, 'Bônus de contrato: Major', -amountK, 'FOLHA') : next;
}

/** No fechamento do mês, devolve ao caixa o desconto de quem ficou no banco. */
export function settleBenchCuts(state: FmCareerState): FmCareerState {
  const cutK = Math.round(getUserClub(state).players.filter((p) => !p.isStarter)
    .reduce((s, p) => s + (p.salaryK * getPlayerClauses(state, p.id).benchSalaryCutPct) / 100, 0));
  return cutK ? book(state, 'Desconto de contrato: banco', cutK, 'FOLHA') : state;
}

// ─── Transferência entre clubes ──────────────────────────────────────────────

/**
 * Leva um jogador para um clube rival, que paga priceK ao dono. Quem chega disputa a vaga de outId ou, sem nome, a da
 * função. back é o jogador do comprador que faz o caminho inverso e assume o lugar de quem saiu. laterK é o que ainda
 * vem em parcelas.
 */
export function moveToRival(state: FmCareerState, player: RealPlayer, buyerId: string, priceK: number, back?: RealPlayer, laterK = 0, outId?: string): FmCareerState {
  const seller = state.clubs.find((c) => c.players.some((p) => p.id === player.id));
  if (!seller || seller.id === buyerId) return state;
  const serial = `t${absWeek(state)}-${player.id}`;
  let next = updateClub(state, seller.id, (c) => ensureFiveStarters({
    ...c, players: [...c.players.filter((p) => p.id !== player.id), ...(back ? [{ ...back, clubId: c.id, isStarter: player.isStarter }] : [])],
  }, serial));
  next = seller.id === state.userClubId ? paySellOn(book(next, `Venda: ${player.nick}`, priceK, 'TRANSFERENCIA'), player.id, player.nick, priceK + laterK)
    : updateClub(next, seller.id, (c) => ({ ...c, balanceK: c.balanceK + priceK }));
  return syncFinances(joinRival(updateClub(next, buyerId, (c) => ({
    ...c, balanceK: c.balanceK - priceK, players: c.players.filter((p) => p.id !== back?.id),
  })), player, buyerId, serial, outId));
}

/** Parte da venda combinada com o clube de onde ele veio. */
export function paySellOn(state: FmCareerState, playerId: string, nick: string, priceK: number): FmCareerState {
  const sellOn = getDepth(state).ties[playerId]?.sellOn;
  const amountK = sellOn ? Math.round((priceK * sellOn.pct) / 100) : 0;
  return sellOn && amountK
    ? book(updateClub(state, sellOn.clubId, (c) => ({ ...c, balanceK: c.balanceK + amountK })), `Revenda de ${nick}: parte de ${sellOn.clubName}`, -amountK, 'TRANSFERENCIA') : state;
}

/**
 * Contrato novo de dois anos num clube rival. Entra no time se for melhor que o titular que o clube quer trocar ou, sem
 * nome, que o mais fraco da função.
 */
export function joinRival(state: FmCareerState, player: RealPlayer, buyerId: string, serial: string, outId?: string): FmCareerState {
  return updateClub(state, buyerId, (c) => {
    const lineup = startersOf(c).sort((a, b) => a.overall - b.overall);
    const rivalForRole = lineup.find((p) => p.id === outId) ?? lineup.find((p) => p.role === player.role) ?? lineup[0];
    const starts = lineup.length < 5 || player.overall > rivalForRole.overall;
    return ensureFiveStarters({
      ...c, players: [...c.players.map((p) => (starts && lineup.length >= 5 && p.id === rivalForRole.id ? { ...p, isStarter: false } : p)), {
        ...player, clubId: c.id, isStarter: starts, contractMonths: 24, buyoutK: marketBuyoutK(player.overall, player.potential, 24, player.salaryK),
      }],
    }, serial);
  });
}

/** Orgs reais com caixa para o jogador, as mais fortes primeiro no sorteio. Quem está vivo num campeonato não compra. */
export function interestedClubs(state: FmCareerState, sellerId: string, player: RealPlayer, priceK: number, limit: number, day?: number): RealClub[] {
  const rng = rngFor(state, `interesse-${player.id}`);
  const closed = closedDesks(state, day);
  return state.clubs.filter((c) => c.id !== sellerId && c.id !== state.userClubId && !closed.has(c.id) && c.balanceK >= priceK && c.players.length < MAX_ROSTER)
    .filter((c) => Math.min(...startersOf(c).map((p) => p.overall)) <= player.overall + 1)
    .map((c) => ({ c, order: c.vrsRank / 40 + rng() })).sort((a, b) => a.order - b.order).slice(0, limit).map((x) => x.c);
}

// ─── Proposta recebida ───────────────────────────────────────────────────────

const SALE_LAST_WEEKDAY = 4;
const SALE_GAP_DAYS = 21;
const SALE_PLAYER_GAP_DAYS = 42;
const SALE_CHANCE = 0.1;
const SALE_HOT_FACTOR = 1.5;
const SALE_WANTED_FACTOR = 1.8;
const SALE_STARTER_CHEMISTRY = -2;

type SaleRef = Extract<FmDecision['ref'], { kind: 'SALE' }>;
export type SaleBlocker = 'PLAYER_GONE' | 'LOANED' | 'NO_CONTRACT' | 'FROZEN' | 'LIVE' | 'MAJOR' | 'CLOSED' | 'NO_REPLACEMENT' | 'CLAUSE' | 'BUYER_GONE' | 'BUYER_PLAYING' | 'BUYER_FUNDS' | 'BUYER_FULL';
/** O que só adia o negócio: a proposta espera, com o prazo parado. */
export const isPaused = (blocker: SaleBlocker | null): boolean => blocker === 'LIVE' || blocker === 'MAJOR' || blocker === 'CLOSED' || blocker === 'BUYER_PLAYING';

/** O que impede a venda agora. null = dá para fechar. Preço combinado na mesa pode passar da multa: aí o clube já disse sim. */
export function saleBlocker(state: FmCareerState, ref: Pick<SaleRef, 'playerId' | 'buyerId' | 'priceK'>, agreed = false): SaleBlocker | null {
  const club = getUserClub(state);
  const player = club.players.find((p) => p.id === ref.playerId);
  const buyer = state.clubs.find((c) => c.id === ref.buyerId);
  if (!player) return 'PLAYER_GONE';
  if (player.loan) return 'LOANED';
  if (player.contractMonths <= 0) return 'NO_CONTRACT';
  if (state.boardroom.ultimatum) return 'FROZEN';
  if (state.liveMatch) return 'LIVE';
  // A trava do Major dura mais que a mesa fechada: é ela que diz quando ele volta a poder sair.
  if (heldByMajor(state, player)) return 'MAJOR';
  if (deskLock(state)) return 'CLOSED';
  if (club.players.length - 1 < 5) return 'NO_REPLACEMENT';
  const { releaseClauseK } = getPlayerClauses(state, player.id);
  if (!agreed && releaseClauseK > 0 && ref.priceK >= releaseClauseK) return 'CLAUSE';
  if (!buyer || buyer.id === club.id) return 'BUYER_GONE';
  if (deskLock(state, buyer.id)) return 'BUYER_PLAYING';
  if (buyer.balanceK < ref.priceK) return 'BUYER_FUNDS';
  if (buyer.players.length >= MAX_ROSTER) return 'BUYER_FULL';
  return null;
}

const saleOnDesk = (state: FmCareerState) => getDiary(state).events.some((e) => isPending(e) && e.ref.kind === 'SALE');
/** Último dia para responder: dois dias depois da chegada, nunca depois de sexta. */
export const saleDueDay = (state: FmCareerState) => Math.min(absDay(state) + 2, firstDayOf(absWeek(state)) + SALE_LAST_WEEKDAY);

/** Registra a proposta e a carta que leva a ela, na mesma transação. Proposta inviável não muda nada. */
export function openSaleOffer(state: FmCareerState, terms: Pick<SaleRef, 'playerId' | 'buyerId' | 'priceK'>): FmCareerState {
  const priceK = Math.round(terms.priceK);
  if (!(priceK > 0) || saleBlocker(state, { ...terms, priceK }) || getDiary(state).day > SALE_LAST_WEEKDAY) return state;
  if (saleOnDesk(state)) return state;
  const player = getUserClub(state).players.find((p) => p.id === terms.playerId)!;
  const buyer = state.clubs.find((c) => c.id === terms.buyerId)!;
  const posted = pushInbox(state, {
    from: 'OLHEIRO', senderName: buyer.name, subject: `${buyer.name} quer contratar ${player.nick}`, playerId: player.id, opponentId: buyer.id, link: 'MERCADO', choices: [],
    body: `${buyer.name} oferece ${formatMoneyK(priceK)} por ${player.nick}.`,
  });
  const messageId = posted.inbox[0].id;
  let next = openDecision(posted, { kind: 'SALE', messageId, playerId: player.id, buyerId: buyer.id, priceK }, { dueDay: saleDueDay(state) });
  const decision = getDiary(next).events.at(-1)!;
  next = { ...next, inbox: next.inbox.map((m) => (m.id === messageId ? { ...m, decisionId: decision.id } : m)) };
  next = setCooldown(setCooldown(next, 'sale', SALE_GAP_DAYS), `sale:${player.id}`, SALE_PLAYER_GAP_DAYS);
  return addNote(next, { code: 'SALE_OPENED', refId: player.id, delta: priceK });
}

/** De quem é a conversa em que este clube ligou: a carta só diz o clube. */
const calledAbout = (state: FmCareerState, buyerId: string) => getDepth(state).arcs.find((a) => a.status === 'ATIVA' && a.facts.clubId === buyerId)?.playerId ?? '';
/** Quando chega uma proposta combinada hoje numa conversa: já, depois do torneio, na segunda ou depois da venda que está na mesa. */
export const offerDelay = (state: FmCareerState, buyerId: string, playerId = calledAbout(state, buyerId)): 'ABERTURA' | 'SEGUNDA' | 'DEPOIS' | null =>
  ourMajorLock(state, playerId) || deskLock(state) || deskLock(state, buyerId) ? 'ABERTURA' : getDiary(state).day > SALE_LAST_WEEKDAY ? 'SEGUNDA' : saleOnDesk(state) ? 'DEPOIS' : null;

/** A proposta combinada numa conversa: chega hoje ou espera o mercado abrir. */
export const bringSaleOffer = (state: FmCareerState, offer: ComingOffer): FmCareerState =>
  (offerDelay(state, offer.buyerId, offer.playerId) ? withDepth(state, { comingOffers: [...getDepth(state).comingOffers, offer] }) : openSaleOffer(state, offer));

/** O mesmo texto de fm.reason.* em pt-BR: a tela traduz pela frase. */
const FELL_THROUGH: Partial<Record<SaleBlocker, string>> = {
  NO_CONTRACT: 'O contrato acabou.', NO_REPLACEMENT: 'O elenco ficaria com menos de cinco jogadores.', CLAUSE: 'O valor alcança a multa do contrato.',
  BUYER_GONE: 'O comprador saiu do negócio.', BUYER_FUNDS: 'O comprador ficou sem caixa.', BUYER_FULL: 'O elenco do comprador encheu.',
};
/** Dia com mercado aberto: a proposta combinada chega. Quem ligou não pode mais? Outro clube assume o preço; sem nenhum, a carta conta por quê. */
export function openComingOffer(state: FmCareerState): FmCareerState {
  const waiting = getDepth(state).comingOffers;
  // Quem o Major segura espera sem prender a vez dos outros.
  const offer = waiting.find((o) => !offerDelay(state, o.buyerId, o.playerId));
  if (!offer) return state;
  const comingOffers = waiting.filter((o) => o !== offer);
  const found = findPlayer(state, offer.playerId);
  // Sem clube na segunda: o contrato venceu no fim de semana, antes de a proposta chegar.
  const blocker = found && !found.club ? 'NO_CONTRACT' : saleBlocker(state, offer);
  if (blocker === 'FROZEN' || isPaused(blocker)) return state;
  const rest = withDepth(state, { comingOffers });
  if (!found || found.player.loan || (found.club && found.club.id !== state.userClubId)) return rest;
  const { player } = found;
  const buyerId = blocker?.startsWith('BUYER') ? interestedClubs(state, state.userClubId, player, offer.priceK, 1)[0]?.id : offer.buyerId;
  const next = buyerId ? openSaleOffer(rest, { ...offer, buyerId }) : rest;
  return next !== rest || !blocker ? next : pushInbox(rest, {
    from: 'OLHEIRO', senderName: state.clubs.find((c) => c.id === offer.buyerId)?.name ?? 'Olheiro', subject: `A proposta por ${player.nick} caiu`,
    playerId: player.id, link: 'MERCADO', choices: [], body: FELL_THROUGH[blocker]!,
  });
}

/** Lance que todo mundo viu puxa a ligação para o dono dele. Quantas ligações chegam não muda. */
const FEAT_WEIGHT = 1.5;
/** Sorteio do dia: quase sempre nada. Reserva em boa fase ou titular embalado chama mais atenção. */
export function rollIncomingSale(state: FmCareerState): FmCareerState {
  const { day } = getDiary(state);
  if (day < 1 || day > 3 || onCooldown(state, 'sale') || state.boardroom.ultimatum || state.liveMatch || saleOnDesk(state) || deskLock(state)) return state;
  const club = getUserClub(state);
  const wins = (p: RealPlayer) => p.form.slice(-5).filter((r) => r === 'V').length;
  const candidates = club.players.filter((p) => !p.loan && p.contractMonths > 0 && p.buyoutK > 0 && !onCooldown(state, `sale:${p.id}`)).sort((a, b) => (a.id < b.id ? -1 : 1));
  const hot = candidates.some((p) => (!p.isStarter && p.stats.rating >= 1.1) || (p.isStarter && p.form.length >= 3 && p.form.slice(-3).every((r) => r === 'V')));
  // Porta aberta numa conversa chega ao mercado: mais ligações, e quase todas por quem ouviu isso.
  const wanted = candidates.some((p) => marketPull(state, p.id) > 1);
  if (rngFor(state, `diary:v1:d${day}:sale:gate`)() >= SALE_CHANCE * (hot ? SALE_HOT_FACTOR : 1) * (wanted ? SALE_WANTED_FACTOR : 1)) return state;
  const order = candidates.map((p) => {
    const weight = (1 + (p.isStarter ? 0 : 2) + (wins(p) >= 3 ? 1 : 0) + (featOf(state, p.id) ? FEAT_WEIGHT : 0)) * marketPull(state, p.id);
    return { p, key: -Math.log(Math.max(rngFor(state, `diary:v1:d${day}:sale:player:${p.id}`)(), 1e-9)) / weight };
  }).sort((a, b) => a.key - b.key || (a.p.id < b.p.id ? -1 : 1));
  for (const { p } of order) {
    const priceK = Math.min(Math.round(saleValueK(state, p) * (0.9 + 0.25 * rngFor(state, `diary:v1:d${day}:sale:price:${p.id}`)())), saleCapK(state, p));
    const buyer = interestedClubs(state, club.id, p, priceK, state.clubs.length).find((c) => c.id !== state.nextOpponentId);
    if (!buyer) continue;
    // Era por ele que ligariam, e o Major não deixa sair: ninguém liga hoje, e a vez não passa para outro.
    if (heldByMajor(state, p)) return state;
    const next = openSaleOffer(state, { playerId: p.id, buyerId: buyer.id, priceK });
    if (next !== state) return next;
  }
  return state;
}

/** Quem saiu não deixa rastro na preparação: promessa, cláusula, treino individual e dono de bomb. O histórico fica. */
export function forgetPlayer(state: FmCareerState, playerId: string): FmCareerState {
  const depth = getDepth(state);
  const clauses = { ...depth.clauses };
  delete clauses[playerId];
  const bonds = { ...depth.bonds };
  delete bonds[playerId];
  const listed = { ...depth.listed };
  delete listed[playerId];
  const who = findPlayer(state, playerId)?.player;
  const open = (b: TrainingBlock): TrainingBlock => {
    const { pair = [], bench } = b.scrim ?? {};
    // O treino marcado em volta dele segue de pé, pelo livro do mapa.
    const kept: TrainingBlock = [...pair, bench?.inId, bench?.outId].includes(playerId) ? { ...b, scrim: plainSetup(b.scrim!) } : b;
    if (kept.playerId !== playerId) return kept;
    const rest = { ...kept };
    delete rest.playerId;
    return rest;
  };
  const plan = state.workPlan;
  // O plano da revisão guarda a semana que tomou emprestada: sem limpar a cópia, o treino voltaria com ela.
  const base = plan?.schedule ? { ...state, workPlan: { ...plan, schedule: { ...plan.schedule, blocks: plan.schedule.blocks.map(open) as typeof plan.schedule.blocks } } } : state;
  return withDepth(base, {
    clauses, listed, ...(who && { bonds, former: rememberPlayers(state, [who], getUserClub(state).name) }),
    ...(depth.chem && { chem: { ...depth.chem, plans: depth.chem.plans.map((p) => (p.ids.includes(playerId) ? { ...p, ids: p.ids.filter((id) => id !== playerId) } : p)) } }),
    ...(depth.growPlans && { growPlans: depth.growPlans.filter((p) => p.playerId !== playerId) }),
    ...(depth.rolePlans && { rolePlans: depth.rolePlans.filter((p) => p.playerId !== playerId) }),
    promises: depth.promises.map((p) => ({
      ...p, ...(p.swapped && { swapped: p.swapped.map(({ day, block }) => ({ day, block: open(block) })) }),
      ...(p.status === 'ATIVA' && p.playerId === playerId && { status: 'CANCELADA' as const, closedAbsWeek: absWeek(state) }),
    })),
    schedule: {
      ...depth.schedule, blocks: depth.schedule.blocks.map(open) as typeof depth.schedule.blocks,
      ...(depth.schedule.back && { back: depth.schedule.back.map((b) => ({ ...b, block: open(b.block) })) }),
    },
    ...(depth.scrimRoom && { scrimRoom: { ...depth.scrimRoom, dates: depth.scrimRoom.dates.map((d) => ({ ...d, before: open(d.before) })) } }),
    playbooks: Object.fromEntries(Object.entries(depth.playbooks).map(([id, book]) => [id, {
      ...book, ctAnchors: { A: book.ctAnchors.A === playerId ? null : book.ctAnchors.A, B: book.ctAnchors.B === playerId ? null : book.ctAnchors.B },
    }])),
  });
}

/** Contrato, empréstimo e multa também levam gente embora: na virada da semana, a preparação larga quem não está mais no elenco. */
export function forgetGone(state: FmCareerState): FmCareerState {
  const mine = new Set(getUserClub(state).players.map((p) => p.id));
  const { schedule, scrimRoom, growPlans = [], rolePlans = [], promises, clauses, bonds, playbooks } = getDepth(state);
  const named = [
    ...[...schedule.blocks, ...(schedule.back ?? []).map((b) => b.block), ...(scrimRoom?.dates ?? []).map((d) => d.before), ...(state.workPlan?.schedule?.blocks ?? [])].map((b) => b.playerId),
    ...growPlans.map((p) => p.playerId), ...rolePlans.map((p) => p.playerId), ...promises.filter((p) => p.status === 'ATIVA').map((p) => p.playerId),
    ...Object.keys(clauses), ...Object.keys(bonds).filter((id) => !mine.has(id) && findPlayer(state, id)), ...Object.values(playbooks).flatMap((b) => [b.ctAnchors.A, b.ctAnchors.B]),
  ];
  return [...new Set(named)].reduce<FmCareerState>((s, id) => (id && !mine.has(id) ? forgetPlayer(s, id) : s), state);
}

const settleLetter = (state: FmCareerState, messageId: string, answerSummary: string): FmCareerState =>
  ({ ...state, inbox: state.inbox.map((m) => (m.id === messageId ? { ...m, read: true, answered: true, answerSummary } : m)) });

/** A conversa da venda acaba junto com a proposta. */
export function endSaleTalk(state: FmCareerState, decisionId: string, status: 'SAIMOS' | 'ESFRIOU'): FmCareerState {
  const { tables } = getDepth(state);
  const live = (t: NegotiationTable) => t.decisionId === decisionId && (t.status === 'ABERTA' || t.status === 'ACORDO');
  return tables.some(live) ? withDepth(state, { tables: tables.map((t) => (live(t) ? { ...t, status, counter: null } : t)) }) : state;
}

/** Encerra sem negócio: recusa, prazo ou retirada. Posse e caixa ficam como estão. */
export function closeSaleOffer(state: FmCareerState, id: string, outcome: string, status: FmDecision['status'] = 'RESOLVED'): FmCareerState {
  const decision = findDecision(state, id);
  if (!decision || decision.ref.kind !== 'SALE' || !isPending(decision)) return state;
  // Quem ouviu "se vier proposta boa, eu libero" cobra a recusa. Oferta retirada não é culpa do técnico.
  const { playerId, priceK } = decision.ref;
  const summary = status === 'VOID' ? 'A oferta foi retirada.' : status === 'EXPIRED' || outcome === 'LAPSED' ? 'O prazo passou sem resposta.' : 'Proposta recusada.';
  const closed = endSaleTalk(closeDecision(settleLetter(state, decision.ref.messageId, summary), id, outcome, status), id, status === 'RESOLVED' ? 'SAIMOS' : 'ESFRIOU');
  return status === 'VOID' ? closed : refuseOffer(closed, playerId, priceK);
}

/** Fecha a venda uma única vez: um jogador, um débito e um crédito. `deal` é o que saiu da mesa além do preço. */
export function acceptSaleOffer(state: FmCareerState, id: string, deal?: { laterK: number }): FmCareerState {
  const decision = findDecision(state, id);
  if (!decision || decision.ref.kind !== 'SALE' || !isPending(decision)) return state;
  const { playerId, buyerId, priceK, messageId } = decision.ref;
  const blocker = saleBlocker(state, decision.ref, !!deal);
  if (isPaused(blocker)) return state;
  if (blocker) return closeSaleOffer(state, id, blocker, 'VOID');
  const player = getUserClub(state).players.find((p) => p.id === playerId)!;
  const buyer = state.clubs.find((c) => c.id === buyerId)!;
  let next = forgetPlayer(moveToRival(state, player, buyerId, priceK, undefined, deal?.laterK), playerId);
  if (player.isStarter) next = shiftChemistry(next, SALE_STARTER_CHEMISTRY, 'SAIDA', player.nick);
  next = pushNews(tellSale(state, next, player, buyer, priceK, 'VENDA'), { category: 'Mercado', title: `${player.nick} vai para ${buyer.name}`, body: `${formatMoneyK(priceK)} entram no caixa.` });
  next = closeDecision(settleLetter(next, messageId, `${player.nick} foi vendido por ${formatMoneyK(priceK)}.`), id, 'SOLD');
  return addNote(next, { code: 'SOLD', refId: playerId, delta: priceK });
}

const RELEASE_CHANCE = 0.06;

/** Multa fixa barata chama comprador: o rival paga e leva, sem negociação. Um por semana, no domingo, com a mesa aberta. Nem a multa tira um titular do Major. */
export function checkReleaseClauses(state: FmCareerState): FmCareerState {
  if (deskLock(state, undefined, CLOSING_DAY)) return state;
  const rng = rngFor(state, 'multas');
  for (const player of getUserClub(state).players) {
    const { releaseClauseK } = getPlayerClauses(state, player.id);
    if (!releaseClauseK || player.loan || releaseClauseK > Math.min(worthK(player) * 1.3, saleCapK(state, player)) || rng() >= RELEASE_CHANCE || heldByMajor(state, player)) continue;
    const [buyer] = interestedClubs(state, state.userClubId, player, releaseClauseK, 1, CLOSING_DAY);
    if (!buyer) continue;
    return pushInbox(tellSale(state, shiftChemistry(moveToRival(state, player, buyer.id, releaseClauseK), -4, 'SAIDA', player.nick), player, buyer, releaseClauseK, 'MULTA'), {
      from: 'DIRETORIA', senderName: 'Conselho do clube', subject: `${buyer.name} pagou a multa de ${player.nick}`, link: 'MERCADO', choices: [],
      body: `Entraram ${formatMoneyK(releaseClauseK)}. A cláusula estava no contrato e não havia o que fazer.`,
    });
  }
  return state;
}

// ─── Teste de duas semanas ───────────────────────────────────────────────────

export const TRIAL_WEEKS = 2;
export const TRIAL_COST_K = 6;
const MAX_TRIALS = 2;

/** Pode treinar com o time sem sair do clube: livre, reserva ou com até seis meses de contrato. */
export function canTrial(state: FmCareerState, playerId: string): boolean {
  const found = findPlayer(state, playerId);
  const { trials } = getDepth(state);
  if (!found || found.club?.id === state.userClubId || state.academy.some((p) => p.id === playerId) || found.player.loan) return false;
  return !talkLock(state, 'COMPRA', found.player.clubId) && trials.length < MAX_TRIALS && !trials.some((t) => t.playerId === playerId) && !state.boardroom.ultimatum
    && (!found.club || !found.player.isStarter || found.player.contractMonths <= 6) && getUserClub(state).balanceK >= TRIAL_COST_K;
}

/** Traz um jogador por duas semanas. Ele continua registrado onde está; no fim, o clube sabe tudo sobre ele. */
export function startPlayerTrial(state: FmCareerState, playerId: string): FmCareerState {
  if (!canTrial(state, playerId)) return state;
  const { player, club } = findPlayer(state, playerId)!;
  const trial: PlayerTrial = {
    id: `teste-${state.nextSerial}`, playerId, playerNick: player.nick, fromClubId: club?.id ?? FREE_AGENT_CLUB_ID, startedAbsWeek: absWeek(state), weeksLeft: TRIAL_WEEKS, status: 'EM_TESTE',
  };
  const next = withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { trials: [...getDepth(state).trials, trial] });
  return pushNews(book(next, `Teste: ${player.nick}`, -TRIAL_COST_K, 'OLHEIRO'), {
    category: 'Mercado', title: `${player.nick} em teste`, body: `Duas semanas de treino com o elenco${club ? `, liberado por ${club.name}` : ''}.`,
  });
}

function advanceTrials(state: FmCareerState): FmCareerState {
  let next = state;
  for (const trial of getDepth(state).trials) {
    if (trial.status === 'CONCLUIDO') continue;
    const found = findPlayer(next, trial.playerId);
    if (!found || (found.club?.id ?? FREE_AGENT_CLUB_ID) !== trial.fromClubId) {
      next = withDepth(next, { trials: getDepth(next).trials.filter((t) => t.id !== trial.id) });
      continue;
    }
    const weeksLeft = trial.weeksLeft - 1;
    next = raiseKnowledge(next, { [trial.playerId]: weeksLeft > 0 ? 40 : 100 });
    next = withDepth(next, { trials: patchById(getDepth(next).trials, trial.id, { weeksLeft, status: weeksLeft > 0 ? 'EM_TESTE' : 'CONCLUIDO' }) });
    if (weeksLeft > 0) continue;
    const t = getPersonalityTraits(trial.playerId);
    next = pushInbox(next, {
      from: 'TECNICO', senderName: next.staff.find((m) => m.role === 'ASSISTENTE_TATICO')?.name ?? STAFF_CATALOG.ASSISTENTE_TATICO.name,
      subject: `Fim do teste: ${trial.playerNick}`, link: 'MERCADO', choices: [],
      body: `Overall ${found.player.overall}, teto em ${trueCeiling(found.player)}. ${traitLabel('workEthic', t.workEthic)}. ${traitLabel('tiltResilience', t.tiltResilience)}. ${traitLabel('lanClutch', t.lanClutch)}. Assinamos ou dispensamos?`,
    });
  }
  return next;
}

/** Idioma mínimo de quem passou pelo teste. */
export const TRIED_LANGUAGE = 55;
export type TrialDecision = { action: 'DISPENSAR' } | ({ action: 'ASSINAR' } & ContractOffer & { /** Só para quem tem clube. Sem ele, vale o preço pedido. */ transferK?: number });

/**
 * Encerra um teste. Dispensar vale a qualquer momento; assinar, só depois das duas semanas. Livre assina por
 * submitContractOffer; quem tem clube passa pela compra e depois pelo contrato. Proposta recusada mantém o teste aberto.
 */
export function resolvePlayerTrial(state: FmCareerState, trialId: string, decision: TrialDecision): FmCareerState {
  const trial = getDepth(state).trials.find((t) => t.id === trialId);
  if (!trial) return state;
  const close = (s: FmCareerState) => withDepth(s, { trials: getDepth(s).trials.filter((t) => t.id !== trialId) });
  if (decision.action === 'DISPENSAR') return close(state);
  const found = findPlayer(state, trial.playerId);
  if (!found || trial.status !== 'CONCLUIDO' || talkLock(state, 'COMPRA', found.player.clubId)) return state;
  let next: FmCareerState;
  if (found.club) {
    if (!readClauses(decision.clauses)) return state;
    next = submitTransferBid(state, found.club.id, trial.playerId, { type: 'COMPRA', cashK: decision.transferK ?? transferAskK(found.club, found.player) });
    if (next === state || next.negotiations[0].status !== 'ACEITA') return next;
    // Sem acordo no contrato novo, ele vem com o que já tinha.
    next = submitContractOffer(next, trial.playerId, decision);
  } else {
    next = submitContractOffer(state, trial.playerId, decision);
    if (next === state || next.negotiations[0].status !== 'ACEITA') return next;
  }
  // Duas semanas de treino já valem como adaptação.
  return close(withDepth(next, { languageAdaptation: { ...getDepth(next).languageAdaptation, [trial.playerId]: Math.max(TRIED_LANGUAGE, getDepth(next).languageAdaptation[trial.playerId] ?? 0) } }));
}

// ─── Empréstimo da base ──────────────────────────────────────────────────────

const LOAN_RANGE = [4, 26] as const;

export const getAcademyLoan = (state: FmCareerState, prospectId: string): AcademyLoan | undefined => getDepth(state).academyLoans.find((l) => l.prospectId === prospectId);

/** Clubes reais de Tier 2 e 3 onde o prospecto teria minutos. */
export function loanDestinations(state: FmCareerState, prospectId: string): RealClub[] {
  const prospect = state.academy.find((p) => p.id === prospectId);
  if (!prospect || coverStuck(state, prospectId)) return [];
  const { academyLoans } = getDepth(state);
  const closed = closedDesks(state);
  return state.clubs.filter((c) => c.id !== state.userClubId && c.tier >= 2 && !closed.has(c.id) && academyLoans.filter((l) => l.clubId === c.id).length < 2
    && Math.min(...startersOf(c).map((p) => p.overall)) - prospect.overall <= 14);
}

/** Empresta um prospecto por 4 a 26 semanas. Ele evolui mais rápido e volta sozinho no fim, com a mesa aberta. */
export function loanAcademyProspect(state: FmCareerState, prospectId: string, clubId: string, weeks: number, feeK = 0): FmCareerState {
  const prospect = state.academy.find((p) => p.id === prospectId);
  const club = loanDestinations(state, prospectId).find((c) => c.id === clubId);
  if (!prospect || !club || deskLock(state) || getAcademyLoan(state, prospectId) || getDepth(state).academyFocus?.prospectId === prospectId || !Number.isInteger(weeks) || weeks < LOAN_RANGE[0] || weeks > LOAN_RANGE[1]) return state;
  const loan: AcademyLoan = {
    id: `cedido-${state.nextSerial}`, prospectId, prospectNick: prospect.nick, clubId, clubName: club.name, weeksTotal: weeks, weeksLeft: weeks, startOverall: prospect.overall, ...(feeK && { feeK }),
  };
  // Quem cobria outro e agora sai para jogar deixa de ser substituto.
  const ours = setKid(openAcademies(state), prospect, { cover: undefined });
  const lent = withDepth({ ...ours, nextSerial: ours.nextSerial + 1 }, { academyLoans: [...getDepth(ours).academyLoans, loan] });
  return pushNews(coverAcademy(lent), {
    category: 'Equipe', title: `${prospect.nick} vai jogar no ${club.name}`, body: `Empréstimo de ${weeks} semanas para ganhar partida oficial.`,
  });
}

const LOAN_GROWTH = 0.16;
/** Chance de um prospecto emprestado subir 1 ponto de overall numa semana. Clube menor dá mais minutos. Dedicação vale nos dois. */
export const loanOdds = (prospect: RealPlayer, club: RealClub): number =>
  (prospect.overall >= prospect.potential ? 0 : LOAN_GROWTH * ageGrowthFactor(prospect.age) * (club.tier === 3 ? 1.2 : 1) * (0.7 + getPersonalityTraits(prospect.id).workEthic / 170));

function advanceAcademyLoans(state: FmCareerState): FmCareerState {
  const held = Number(!!deskLock(state, undefined, CLOSING_DAY));
  let next = state;
  for (const loan of getDepth(state).academyLoans) {
    const prospect = next.academy.find((p) => p.id === loan.prospectId);
    const club = next.clubs.find((c) => c.id === loan.clubId);
    if (!prospect || !club) {
      next = endAcademyLoan(next, loan.prospectId).state;
      continue;
    }
    const rng = rngFor(next, loan.id);
    if (prospect.overall < prospect.potential && rng() < loanOdds(prospect, club)) {
      next = { ...next, academy: next.academy.map((p) => (p.id === prospect.id ? { ...p, ...changeOverall(p, 1, rng) } : p)) };
    }
    // A volta espera o torneio acabar; o garoto segue jogando por lá.
    const weeksLeft = Math.max(held, loan.weeksLeft - 1);
    if (weeksLeft > 0) {
      next = withDepth(next, { academyLoans: patchById(getDepth(next).academyLoans, loan.id, { weeksLeft }) });
      continue;
    }
    const ended = endAcademyLoan(next, prospect.id);
    next = ended.state;
    const now = next.academy.find((p) => p.id === prospect.id)!;
    next = pushInbox(next, {
      from: 'OLHEIRO', senderName: STAFF_CATALOG.OLHEIRO_CHEFE.name, subject: `${now.nick} está de volta`, link: 'MERCADO', choices: [],
      body: `${loan.weeksTotal} semanas no ${loan.clubName}: overall ${loan.startOverall} → ${now.overall}.${coverLeaves(ended.left)}`,
    });
  }
  return next;
}

// ─── Disputa de propostas ────────────────────────────────────────────────────

const WAR_WEEKS = 2;
const VALUED_OVERALL = 76;
const MIN_RAISE = 1.05;

export const topRivalBidK = (war: TransferBiddingWar) => Math.max(0, ...war.rivals.filter((r) => r.active).map((r) => r.bidK));
/** Quanto as cláusulas pesam na escolha do jogador, em mil da proposta. */
const appealK = (state: FmCareerState, war: TransferBiddingWar) => {
  const player = findPlayer(state, war.playerId)?.player;
  return player ? Math.max(0, clauseValueK(player, player.salaryK, war.clauses)) * 12 : 0;
};
/** Menor lance que cobre os rivais, já com o que as cláusulas somam. */
export const minimumCoverK = (state: FmCareerState, war: TransferBiddingWar) =>
  Math.max(war.askK, Math.ceil(topRivalBidK(war) * MIN_RAISE - appealK(state, war)));

const saveWar = (state: FmCareerState, war: TransferBiddingWar) => withDepth(state, { biddingWars: patchById(getDepth(state).biddingWars, war.id, war) });

/** Alvo que atrai concorrência: nível de titular do circuito ou jovem de teto alto. */
export const isValuedPlayer = (player: RealPlayer) => player.overall >= VALUED_OVERALL || (player.age <= 21 && player.potential >= 86);

/**
 * Abre a disputa por um jogador valorizado de outro clube, com até duas orgs reais na conversa. Sem concorrente, sem
 * caixa ou com o negócio barrado, devolve o mesmo estado: nesse caso vale submitTransferBid.
 */
export function openBiddingWar(state: FmCareerState, playerId: string, bidK: number, clauses?: Partial<ContractClauses>): FmCareerState {
  const found = findPlayer(state, playerId);
  const terms = readClauses(clauses);
  if (!found?.club || found.club.id === state.userClubId || !terms || !isValuedPlayer(found.player) || talkLock(state, 'COMPRA', found.club.id)) return state;
  const { player, club } = found;
  const { biddingWars } = getDepth(state);
  if (!Number.isFinite(bidK) || bidK <= 0 || bidK > getUserClub(state).balanceK || transferBlocker(state, club, player)) return state;
  if (biddingWars.some((w) => w.status === 'ABERTA' && w.playerId === playerId)) return state;
  const askK = transferAskK(club, player);
  const orgs = interestedClubs(state, club.id, player, askK, 2);
  if (!orgs.length) return state;
  const rng = rngFor(state, `disputa-${playerId}`);
  const rivals = orgs.map((c): BiddingRival => {
    const maxK = Math.round(Math.min(c.balanceK, askK * (1.05 + rng() * 0.45)));
    return { clubId: c.id, clubName: c.name, bidK: Math.min(maxK, Math.round(askK * (0.9 + rng() * 0.12))), maxK, active: true };
  });
  const war: TransferBiddingWar = {
    id: `disputa-${state.nextSerial}`, playerId, playerNick: player.nick, sellerClubId: club.id, sellerName: club.name, askK, userBidK: Math.round(bidK), clauses: terms, rivals,
    round: 1, deadlineAbsWeek: absWeek(state) + WAR_WEEKS, status: 'ABERTA', log: [`${rivals.map((r) => `${r.clubName}: ${formatMoneyK(r.bidK)}`).join('. ')}.`],
  };
  const next = withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { biddingWars: [war, ...biddingWars].slice(0, 20) });
  return pushInbox(next, {
    from: 'OLHEIRO', senderName: STAFF_CATALOG.OLHEIRO_CHEFE.name, subject: `Disputa por ${player.nick}`, playerId, link: 'MERCADO', choices: [],
    body: `${rivals.map((r) => r.clubName).join(' e ')} também ${rivals.length > 1 ? 'querem' : 'quer'} o jogador do ${club.name}. Maior lance: ${formatMoneyK(topRivalBidK(war))}. Temos duas semanas para cobrir, melhorar as cláusulas ou sair.`,
  });
}

/** Fecha a compra pela porta de sempre, que confere caixa, vaga e ranking. */
function winWar(state: FmCareerState, war: TransferBiddingWar): FmCareerState {
  const next = submitTransferBid(state, war.sellerClubId, war.playerId, { type: 'COMPRA', cashK: war.userBidK });
  if (next === state || next.negotiations[0].status !== 'ACEITA') return next === state ? state : saveWar(next, { ...war, log: [next.negotiations[0].message, ...war.log] });
  return saveWar(setClauses(next, war.playerId, war.clauses), { ...war, status: 'VENCIDA', log: [`${war.playerNick} é nosso por ${formatMoneyK(war.userBidK)}.`, ...war.log] });
}

/** A melhor org rival leva. Sem nenhuma na disputa ou com o jogador já fora, ele fica onde está. */
function loseWar(state: FmCareerState, war: TransferBiddingWar, status: 'PERDIDA' | 'DESISTIU', day?: number): FmCareerState {
  const found = findPlayer(state, war.playerId);
  const closed = closedDesks(state, day);
  const winner = [...war.rivals].filter((r) => r.active && r.bidK >= war.askK * 0.9 && !closed.has(r.clubId)).sort((a, b) => b.bidK - a.bidK)
    .find((r) => (state.clubs.find((c) => c.id === r.clubId)?.balanceK ?? 0) >= r.bidK);
  if (!found || found.club?.id !== war.sellerClubId || !winner) return saveWar(state, { ...war, status, log: ['O negócio não saiu.', ...war.log] });
  const next = saveWar(moveToRival(state, found.player, winner.clubId, winner.bidK), {
    ...war, status, log: [`${winner.clubName} fechou por ${formatMoneyK(winner.bidK)}.`, ...war.log],
  });
  const told = tellDeal(next, { player: found.player, from: { id: war.sellerClubId, name: war.sellerName }, to: { id: winner.clubId, name: winner.clubName }, priceK: winner.bidK, weight: 2 });
  return pushNews(told, { category: 'Mercado', title: `${war.playerNick} fecha com ${winner.clubName}`, body: `${formatMoneyK(winner.bidK)} pagos ao ${war.sellerName}.` });
}

/** Os rivais respondem ao novo cenário: cobrem até o próprio teto ou saem. */
function rivalsReply(state: FmCareerState, war: TransferBiddingWar): TransferBiddingWar {
  const target = war.userBidK + appealK(state, war);
  const log: string[] = [];
  const rivals = war.rivals.map((r) => {
    if (!r.active) return r;
    if (r.bidK * MIN_RAISE > target) return r;
    const raise = Math.ceil(target * 1.04);
    if (raise > r.maxK) {
      log.push(`${r.clubName} saiu da disputa.`);
      return { ...r, active: false };
    }
    log.push(`${r.clubName} subiu para ${formatMoneyK(raise)}.`);
    return { ...r, bidK: raise };
  });
  return { ...war, rivals, round: war.round + 1, log: [...log, ...war.log].slice(0, 12) };
}

/**
 * Responde à disputa: COBRIR sobe o lance, MELHORAR_CLAUSULAS convence o jogador sem subir o preço, DESISTIR entrega ao
 * rival. Quando o último rival sai e o pedido do clube está coberto, a compra fecha na hora.
 */
export function respondBiddingWar(state: FmCareerState, warId: string, response: BiddingResponse): FmCareerState {
  const war = getDepth(state).biddingWars.find((w) => w.id === warId);
  if (!war || war.status !== 'ABERTA' || talkLock(state, 'COMPRA', war.sellerClubId)) return state;
  if (response.action === 'DESISTIR') return loseWar(state, war, 'DESISTIU');
  let updated: TransferBiddingWar;
  if (response.action === 'COBRIR') {
    const { bidK } = response;
    if (!Number.isFinite(bidK) || bidK <= war.userBidK || bidK < minimumCoverK(state, war) || bidK > getUserClub(state).balanceK) return state;
    updated = { ...war, userBidK: Math.round(bidK), log: [`Cobrimos: ${formatMoneyK(bidK)}.`, ...war.log] };
  } else {
    const clauses = readClauses(response.clauses, war.clauses);
    if (!clauses || appealK(state, { ...war, clauses }) <= appealK(state, war)) return state;
    updated = { ...war, clauses, log: ['Melhoramos as cláusulas.', ...war.log] };
  }
  updated = rivalsReply(state, updated);
  const next = saveWar(state, updated);
  return updated.rivals.every((r) => !r.active) && updated.userBidK >= updated.askK ? winWar(next, updated) : next;
}

/** Prazo vencido: leva quem está na frente. Contraproposta da semana em jogador valorizado pode virar disputa. */
function advanceWars(state: FmCareerState): FmCareerState {
  const now = absWeek(state);
  const closed = closedDesks(state, CLOSING_DAY);
  const waits = (war: TransferBiddingWar) => closed.has(state.userClubId) || closed.has(war.sellerClubId) || war.rivals.some((r) => r.active && closed.has(r.clubId));
  let next = state;
  for (const war of getDepth(state).biddingWars) {
    if (war.status !== 'ABERTA') continue;
    const found = findPlayer(next, war.playerId);
    if (found?.club?.id !== war.sellerClubId) next = saveWar(next, { ...war, status: 'PERDIDA', log: ['O jogador já saiu do clube.', ...war.log] });
    // Com alguém em campo, a disputa espera mais uma semana.
    else if (war.deadlineAbsWeek <= now && waits(war)) next = saveWar(next, { ...war, deadlineAbsWeek: now + 1 });
    else if (war.deadlineAbsWeek <= now) {
      const ahead = war.userBidK >= war.askK && war.userBidK + appealK(next, war) > topRivalBidK(war);
      const tried = ahead ? winWar(next, war) : next;
      const after = getDepth(tried).biddingWars.find((w) => w.id === war.id)!;
      next = after.status === 'VENCIDA' ? tried : loseWar(tried, after, 'PERDIDA', CLOSING_DAY);
    }
  }
  const offer = next.negotiations.find((n) => n.season === next.season && n.week === next.week && n.kind === 'COMPRA' && n.status === 'CONTRAPROPOSTA');
  return offer && rngFor(next, `rival-${offer.playerId}`)() < 0.4 ? openBiddingWar(next, offer.playerId, offer.offeredK) : next;
}

// ─── Semana ──────────────────────────────────────────────────────────────────

/** Fim da semana, antes de virar o calendário. */
export function advanceDeals(state: FmCareerState): FmCareerState {
  const next = checkReleaseClauses(advanceWars(advanceAcademyFocus(advanceAcademyLoans(advanceTrials(state)))));
  const ids = new Set(getUserClub(next).players.map((p) => p.id));
  const { clauses } = getDepth(next);
  // Contrato de quem saiu não vale mais.
  return Object.keys(clauses).every((id) => ids.has(id)) ? next
    : withDepth(next, { clauses: Object.fromEntries(Object.entries(clauses).filter(([id]) => ids.has(id))) });
}

