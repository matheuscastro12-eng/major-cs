// O lado de quem deixa sair: o que a saída custa fora do caixa, a vontade de quem recebeu proposta, a contraproposta ao comprador, a vitrine e a rescisão.
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { clamp, formatMoneyK } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { absDay, addNote, findDecision, getDiary, isPending, updateDecision } from '../diary.ts';
import {
  absWeek, book, ensureFiveStarters, getUserClub, pushNews, rngFor, rungOf, shiftChemistry, syncFinances, toFreeAgent, updateClub, updateUserPlayers,
} from '../shared.ts';
import type { FmCareerState, FmDecision } from '../types.ts';
import { dropGoneStories } from '../story/story.ts';
import { acceptSaleOffer, closeSaleOffer, forgetPlayer, interestedClubs, openSaleOffer, saleBlocker } from './deals.ts';
import type { SaleBlocker } from './deals.ts';
import { isWaiting } from './desk.ts';
import { getSocialGroups, getSquadHierarchy, tenureWeeks } from './lockerRoom.ts';
import { breakStay, stayToll } from './squadCalls.ts';
import type { StayToll } from './squadCalls.ts';
import { getDepth, hash01, withDepth } from './state.ts';
import { findTable, installments, NO_CLUB_TERMS, openTables, saleCeilingK, TABLE_ROUNDS } from './table.ts';
import type { NegotiationTable, DealTemper } from './types.ts';
import { fieldDeltaPp, remember, saleCapK, saleValueK } from './valuation.ts';
import { deskLock, getMarketWindow, heldByMajor } from './window.ts';

type SaleRef = Extract<FmDecision['ref'], { kind: 'SALE' }>;
/** A proposta recebida que ainda espera resposta. */
export function pendingSale(state: FmCareerState, id?: string): (FmDecision & { ref: SaleRef }) | null {
  const found = id ? findDecision(state, id) : getDiary(state).events.find((e) => e.ref.kind === 'SALE' && isPending(e));
  return found && found.ref.kind === 'SALE' && isPending(found) ? (found as FmDecision & { ref: SaleRef }) : null;
}

// ─── O que a saída custa ─────────────────────────────────────────────────────

const IDOL_WEEKS = 78;
/** O entrosamento que a venda de um titular já cobra. */
const STARTER_CHEMISTRY = -2;

export interface SaleImpact {
  /** Líder do vestiário ou titular há uma temporada e meia. */
  idol: boolean;
  chemistry: number;
  fans: number;
  /** Quem sente a saída. */
  friends: { id: string; nick: string; morale: number }[];
  /** Quem assume a vaga. null quando ele não era titular. */
  replacement: { id: string; nick: string; role: RealPlayer['role'] } | null;
  /** Chance por round que o time perde ou ganha sem ele, em pontos percentuais. */
  fieldPp: number;
  salaryK: number;
  /** Parte que vai para o clube de onde ele veio. */
  sellOnK: number;
  sellOnClub: string | null;
  /** Ele ouviu "fica" na análise do elenco: o que quebrar isso custa. */
  word: StayToll | null;
}

/** A conta da saída, antes de aceitar. É a mesma que a venda e a rescisão aplicam. priceK é tudo que o comprador paga, com as parcelas; zero quando ninguém paga. */
export function saleImpact(state: FmCareerState, playerId: string, priceK: number): SaleImpact | null {
  // Quem ouviu "fica" cobra antes de sair: a conta já parte do vestiário que ouviu a promessa cair.
  const told = breakStay(state, playerId, null);
  const user = getUserClub(told);
  const player = user.players.find((p) => p.id === playerId);
  if (!player) return null;
  const word = stayToll(state, playerId);
  const idol = player.isStarter && (getSquadHierarchy(state)[playerId]?.rank === 'LIDER' || tenureWeeks(state, playerId) >= IDOL_WEEKS);
  const group = idol ? getSocialGroups(state).find((g) => g.memberIds.includes(playerId)) : undefined;
  const friends = user.players.filter((p) => p.id !== playerId && group?.memberIds.includes(p.id)).map((p) => ({ id: p.id, nick: p.nick, morale: -5 }));
  const chemistry = player.isStarter ? STARTER_CHEMISTRY + (idol ? -4 : 0) : 0;
  const left = ensureFiveStarters({ ...user, players: user.players.filter((p) => p.id !== playerId).map((p) => (friends.some((f) => f.id === p.id) ? { ...p, morale: clamp(p.morale - 5, 0, 100) } : p)) }, 'conta');
  const next = player.isStarter ? left.players.find((p) => p.isStarter && !user.players.some((q) => q.id === p.id && q.isStarter)) : undefined;
  const sellOn = getDepth(state).ties[playerId]?.sellOn;
  return {
    idol, chemistry, fans: idol ? -8 : 0, friends, replacement: next ? { id: next.id, nick: next.nick, role: next.role } : null,
    fieldPp: player.isStarter || word ? fieldDeltaPp(state, { ...told, chemistry: clamp(told.chemistry + chemistry, 0, 100), clubs: told.clubs.map((c) => (c.id === user.id ? left : c)) }) : 0,
    salaryK: player.salaryK, sellOnK: sellOn ? Math.round((priceK * sellOn.pct) / 100) : 0, sellOnClub: sellOn?.clubName ?? null, word,
  };
}

/** Fecha a proposta recebida e cobra a conta que a tela mostrou. */
export function sellPlayer(state: FmCareerState, decisionId: string, deal?: { laterK: number }): FmCareerState {
  const offer = pendingSale(state, decisionId);
  if (!offer || saleBlocker(state, offer.ref, !!deal)) return acceptSaleOffer(state, decisionId, deal);
  const { playerId, buyerId, priceK } = offer.ref;
  const player = getUserClub(state).players.find((p) => p.id === playerId)!;
  const impact = saleImpact(state, playerId, priceK)!;
  const sold = acceptSaleOffer(breakStay(state, playerId, null), decisionId, deal);
  return missIdol(sold, impact, player.nick, `${player.nick} foi para ${state.clubs.find((c) => c.id === buyerId)!.name}. A torcida cobra explicação.`);
}

/** Ídolo que sai leva um pouco da moral dos amigos, do entrosamento e da torcida. Os outros, só o que toda saída de titular já cobrou. */
function missIdol(left: FmCareerState, impact: SaleImpact, nick: string, body: string): FmCareerState {
  if (!impact.idol) return left;
  const sad = new Map(impact.friends.map((f) => [f.id, f.morale]));
  const next = updateUserPlayers({ ...shiftChemistry(left, impact.chemistry - STARTER_CHEMISTRY, 'SAIDA', nick), hltv: shiftFans(left.hltv, impact.fans) },
    (p) => (sad.has(p.id) ? { ...p, morale: clamp(p.morale + sad.get(p.id)!, 0, 100) } : p));
  return pushNews(next, { category: 'Equipe', title: `O vestiário sente a saída de ${nick}`, body });
}

// ─── A vontade de quem recebeu proposta ──────────────────────────────────────

export type SaleWish = 'QUER_IR' | 'TANTO_FAZ' | 'QUER_FICAR';
export interface SaleMood {
  wish: SaleWish;
  /** O que mais pesa: o ranking do comprador, o banco, a moral ou a casa. */
  reason: 'RANKING' | 'BANCO' | 'MORAL' | 'VITRINE' | 'CASA' | 'NADA';
  /** Moral dele se a resposta for não. */
  refusedMorale: number;
}
const REFUSED: Record<SaleWish, number> = { QUER_IR: -9, TANTO_FAZ: 0, QUER_FICAR: 4 };

/** Ele quer ir? Recusar a chance de quem quer sair pesa; segurar quem quer ficar anima. */
export function saleMood(state: FmCareerState, player: RealPlayer, buyer: RealClub): SaleMood {
  const parts: [SaleMood['reason'], number][] = [
    ['RANKING', (rungOf(getUserClub(state).vrsRank) - rungOf(buyer.vrsRank)) * 1.2], ['BANCO', player.isStarter ? -6 : 10], ['MORAL', (66 - player.morale) * 0.7],
    ['CASA', tenureWeeks(state, player.id) >= 52 ? -8 : 0], ['VITRINE', getDepth(state).listed[player.id] ? 14 : 0],
  ];
  const pull = parts.reduce((s, [, v]) => s + v, 0);
  const wish: SaleWish = pull >= 18 ? 'QUER_IR' : pull <= -16 ? 'QUER_FICAR' : 'TANTO_FAZ';
  const sign = wish === 'QUER_IR' ? 1 : -1;
  const [reason] = wish === 'TANTO_FAZ' ? (['NADA'] as const) : parts.sort((a, b) => (b[1] - a[1]) * sign)[0];
  return { wish, reason, refusedMorale: REFUSED[wish] };
}

/** Recusa, ou deixa o prazo passar: quem queria ir sente. */
export function refuseSale(state: FmCareerState, decisionId: string, outcome: 'DECLINED' | 'LAPSED'): FmCareerState {
  const offer = pendingSale(state, decisionId);
  const player = offer && getUserClub(state).players.find((p) => p.id === offer.ref.playerId);
  const buyer = offer && state.clubs.find((c) => c.id === offer.ref.buyerId);
  const closed = closeSaleOffer(state, decisionId, outcome);
  const delta = player && buyer ? saleMood(state, player, buyer).refusedMorale : 0;
  return delta ? updateUserPlayers(closed, (p) => (p.id === player!.id ? { ...p, morale: clamp(p.morale + delta, 0, 100) } : p)) : closed;
}

// ─── Contraproposta ──────────────────────────────────────────────────────────

/** Quanto acima da primeira oferta cada tipo de comprador ainda vai. */
const ROOM: Record<DealTemper, number> = { DURO: 0.06, APRESSADO: 0.24, LEAL: 0.12, AMBICIOSO: 0.18, GANANCIOSO: 0.09 };

/** Quem compra: véspera do corte dá pressa, clube do topo quer o nome, o resto conta dinheiro. */
function buyerTemper(state: FmCareerState, buyer: RealClub, player: RealPlayer): DealTemper {
  const dice = hash01(`${buyer.id}-${player.id}-comprador`);
  if (getMarketWindow(state.week).phase === 'RETA_FINAL' && dice < 0.6) return 'APRESSADO';
  if (buyer.vrsRank <= 12) return dice < 0.65 ? 'AMBICIOSO' : 'DURO';
  return dice < 0.4 ? 'GANANCIOSO' : dice < 0.75 ? 'DURO' : 'AMBICIOSO';
}

/** Senta com quem mandou a proposta. A oferta deles fica na mesa enquanto a conversa durar. */
export function openSaleTable(state: FmCareerState, decisionId: string): FmCareerState {
  const offer = pendingSale(state, decisionId);
  if (!offer || saleBlocker(state, offer.ref) || openTables(state).some((t) => t.playerId === offer.ref.playerId)) return state;
  if (getDepth(state).tables.some((t) => t.decisionId === decisionId)) return state;
  const { playerId, buyerId, priceK } = offer.ref;
  const player = getUserClub(state).players.find((p) => p.id === playerId)!;
  const buyer = state.clubs.find((c) => c.id === buyerId)!;
  const temper = buyerTemper(state, buyer, player);
  const room = ROOM[temper] * (0.7 + hash01(`${decisionId}-folga`) * 0.6);
  const terms = { ...NO_CLUB_TERMS, cashK: priceK };
  const table: NegotiationTable = {
    id: `mesa-${state.nextSerial}`, kind: 'VENDA', stage: 'CLUBE', playerId, playerNick: player.nick, clubId: buyerId, clubName: buyer.name, temper, patience: TABLE_ROUNDS, round: 0,
    limitK: Math.max(priceK, Math.min(Math.round(priceK * (1 + room)), saleCeilingK(state, buyerId, player))), askK: priceK, refusedK: 0,
    club: terms, player: { salaryK: player.salaryK, signingK: 0, months: 24, releaseClauseK: 0, promise: null }, counter: terms, used: [], turns: [],
    openedDay: absDay(state), dueDay: offer.dueDay ?? absDay(state), status: 'ABERTA', decisionId,
  };
  return withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { tables: [table, ...getDepth(state).tables].slice(0, 30) });
}

/** O que impede de assinar a venda combinada. null = pode. */
export function saleProblem(state: FmCareerState, table: NegotiationTable): SaleBlocker | null {
  const offer = table.decisionId ? pendingSale(state, table.decisionId) : null;
  return offer ? saleBlocker(state, { ...offer.ref, priceK: table.club.cashK }, true) : 'BUYER_GONE';
}

/** Assina a venda pelo que ficou combinado: dinheiro hoje, parcelas nos próximos meses e a nossa parte numa revenda. */
export function closeSaleTable(state: FmCareerState, tableId: string): FmCareerState {
  const table = findTable(state, tableId);
  const offer = table?.decisionId ? pendingSale(state, table.decisionId) : null;
  if (!table || table.kind !== 'VENDA' || table.status !== 'ACORDO' || !offer || saleProblem(state, table)) return state;
  const { cashK, laterK, sellOnPct } = table.club;
  const sold = dropGoneStories(sellPlayer(updateDecision(state, offer.id, { ref: { ...offer.ref, priceK: cashK } }), offer.id, { laterK }));
  const depth = getDepth(sold);
  return remember(withDepth(syncFinances(sold), {
    tables: depth.tables.map((t) => (t.id === table.id ? { ...t, status: 'ASSINADA' as const } : t)),
    debts: [...depth.debts, ...installments(table, -1)],
    soldShares: sellOnPct ? { ...depth.soldShares, [table.playerId]: { playerNick: table.playerNick, pct: sellOnPct, absWeek: absWeek(state) } } : depth.soldShares,
  }), table.clubId, 'FECHOU', table.playerNick);
}

// ─── Vitrine ─────────────────────────────────────────────────────────────────

const LISTED_CHANCE = 0.3;
/** Quem está à venda vale menos: todo mundo sabe que você quer vender. */
export const LISTED_PRICE = [0.8, 1] as const;
export const isListed = (state: FmCareerState, playerId: string) => getDepth(state).listed[playerId] !== undefined;
/** Colocar titular na vitrine machuca; reserva entende. */
export const listingMorale = (player: RealPlayer) => (player.isStarter ? -10 : -4);

/** Clubes com caixa e vaga para ele, pelo preço de vitrine. */
export const listingClubs = (state: FmCareerState, player: RealPlayer): RealClub[] =>
  interestedClubs(state, state.userClubId, player, Math.round(saleValueK(state, player) * LISTED_PRICE[0]), state.clubs.length).filter((c) => c.id !== state.nextOpponentId);

/** Por que ninguém compraria hoje. Quem chegou sem custo ainda não vale nada para o circuito: na vitrine só perderia moral. */
export const listBlocker = (state: FmCareerState, player: RealPlayer): 'FROZEN' | 'MAJOR' | 'CLOSED' | 'NO_VALUE' | null =>
  state.boardroom.ultimatum ? 'FROZEN' : heldByMajor(state, player) ? 'MAJOR' : deskLock(state) ? 'CLOSED' : saleValueK(state, player) > 0 ? null : 'NO_VALUE';
export const canList = (state: FmCareerState, player: RealPlayer) => player.clubId === state.userClubId && !player.loan && player.contractMonths > 0
  && !isListed(state, player.id) && !listBlocker(state, player);

export function listPlayer(state: FmCareerState, playerId: string): FmCareerState {
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  if (!player || !canList(state, player)) return state;
  const next = withDepth(state, { listed: { ...getDepth(state).listed, [playerId]: absWeek(state) } });
  return updateUserPlayers(next, (p) => (p.id === playerId ? { ...p, morale: clamp(p.morale + listingMorale(player), 0, 100) } : p));
}

/** Tirar da vitrine não devolve a moral. */
export function unlistPlayer(state: FmCareerState, playerId: string): FmCareerState {
  if (!isListed(state, playerId)) return state;
  const listed = { ...getDepth(state).listed };
  delete listed[playerId];
  return withDepth(state, { listed });
}

/** Segunda a sexta, alguém pode ligar por quem está na vitrine. Uma proposta aberta por vez. */
export function rollListedSale(state: FmCareerState): FmCareerState {
  const { day } = getDiary(state);
  if (day > 4 || state.boardroom.ultimatum || state.liveMatch || pendingSale(state) || deskLock(state)) return state;
  const tried = (clubId: string, playerId: string) => getDiary(state).events.some((e) => e.ref.kind === 'SALE' && e.ref.playerId === playerId && e.ref.buyerId === clubId);
  for (const player of getUserClub(state).players.filter((p) => isListed(state, p.id)).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const rng = rngFor(state, `vitrine-d${day}-${player.id}`);
    if (rng() >= LISTED_CHANCE) continue;
    const [low, high] = LISTED_PRICE;
    const priceK = Math.min(Math.round(saleValueK(state, player) * (low + (high - low) * rng())), saleCapK(state, player));
    const buyer = listingClubs(state, player).find((c) => c.balanceK >= priceK && !tried(c.id, player.id));
    const next = buyer ? openSaleOffer(state, { playerId: player.id, buyerId: buyer.id, priceK }) : state;
    if (next !== state) return next;
  }
  return state;
}

// ─── Rescisão ────────────────────────────────────────────────────────────────

/** Rescindir paga metade dos salários que faltam, de dois a seis. */
export const SEVERANCE = { share: 0.5, min: 2, max: 6 } as const;
/** Quantos salários a rescisão paga. */
export const severanceMonths = (player: RealPlayer): number => clamp(player.contractMonths * SEVERANCE.share, SEVERANCE.min, SEVERANCE.max);
export const severanceK = (player: RealPlayer): number => Math.round(player.salaryK * severanceMonths(player));

/**
 * Por que ele não sai hoje. null = pode. Vale até com o mercado fechado pela diretoria: cortar folha é a saída de quem
 * está no ultimato. Emprestado e quem já foi embora não têm contrato nosso para rescindir.
 */
export function releaseBlocker(state: FmCareerState, player: RealPlayer): SaleBlocker | null {
  if (player.loan) return 'LOANED';
  if (player.contractMonths <= 0) return 'NO_CONTRACT';
  if (state.liveMatch) return 'LIVE';
  if (heldByMajor(state, player)) return 'MAJOR';
  if (deskLock(state)) return 'CLOSED';
  return getUserClub(state).players.length - 1 < 5 ? 'NO_REPLACEMENT' : null;
}

/** Paga a rescisão e ele sai livre, com a conta que a tela mostrou. O caixa pode ir ao vermelho: a tela avisa antes. */
export function releasePlayer(state: FmCareerState, playerId: string): FmCareerState {
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  if (!player || releaseBlocker(state, player)) return state;
  const impact = saleImpact(state, playerId, 0)!;
  const costK = severanceK(player);
  const offer = getDiary(state).events.find((e) => e.ref.kind === 'SALE' && e.ref.playerId === playerId && isPending(e));
  const told = breakStay(offer ? closeSaleOffer(state, offer.id, 'PLAYER_GONE', 'VOID') : state, playerId, null);
  let next = updateClub(told, told.userClubId, (c) => ensureFiveStarters({ ...c, players: c.players.filter((p) => p.id !== playerId) }, `r${absWeek(state)}-${playerId}`));
  // A renovação que estava em conversa acaba junto.
  next = withDepth(next, { tables: getDepth(next).tables.map((t) => (t.playerId === playerId && isWaiting(t) ? { ...t, status: 'PERDIDA', counter: null } : t)) });
  next = book(forgetPlayer({ ...next, freeAgents: [...next.freeAgents, toFreeAgent(player)] }, playerId), `Rescisão: ${player.nick}`, -costK, 'FOLHA');
  if (player.isStarter) next = shiftChemistry(next, STARTER_CHEMISTRY, 'SAIDA', player.nick);
  next = pushNews(next, { category: 'Mercado', title: `${player.nick} rescinde o contrato`, body: `O clube pagou ${formatMoneyK(costK)} e o jogador está livre no mercado.` });
  next = missIdol(next, impact, player.nick, `${player.nick} saiu com o contrato rescindido. A torcida cobra explicação.`);
  return dropGoneStories(addNote(next, { code: 'RELEASED', refId: playerId, delta: -costK }));
}
