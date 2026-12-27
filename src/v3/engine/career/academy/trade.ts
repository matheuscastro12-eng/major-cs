// Os negócios do academy: comprar o garoto de outro clube, vender ou emprestar o nosso, subir, devolver, e o que os rivais fazem entre eles.
import { ACADEMY_SIZE, academyInfo, isRealProspect } from '../../../data/academies.ts';
import { ACADEMY_POOL_CLUB_ID, marketBuyoutK } from '../../../data/realTeams.ts';
import type { AcademyProspect, RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { clamp, formatMoneyK } from '../../career.ts';
import { closedDesks, deskLock, heldByMajor, needsCover } from '../depth/window.ts';
import { forgetPlayer, getAcademyLoan, interestedClubs, joinRival, loanAcademyProspect, loanDestinations, paySellOn } from '../depth/deals.ts';
import { getDepth, hash01, withDepth } from '../depth/state.ts';
import { trimRoster } from '../depth/transfers.ts';
import { BACK_TOLL } from '../market.ts';
import { tellDeal } from '../news.ts';
import { absWeek, book, clubById, ensureFiveStarters, getUserClub, MAX_ROSTER, pushInbox, pushNews, rungOf, startersOf, syncFinances, toFreeAgent, updateClub } from '../shared.ts';
import type { AcademyOrder, FmCareerState, InboxChoice, ScoutOrder } from '../types.ts';
import { academyDesk, academySize, academyWorld, atAcademy, coverAcademy, coverOf, giveMinutes, kidLog, omit, openAcademies, patchKid, setKid, withDesk } from './desk.ts';
import type { AcademyBid, AcademyOffer, AcademyWish, AcademyWorld } from './types.ts';
import { nextKid, rivalKid, weekRng } from './world.ts';

/** Vagas do academy. Olheiro ainda pode passar daqui; compra e devolução, não. */
export const MAX_ACADEMY = 10;
const withWorld = (state: FmCareerState, world: AcademyWorld): FmCareerState => ({ ...state, academies: world });

/** Teto de joia: vale mais, para comprar e para vender. */
const PEARL = 87;
/** Quanto vale um garoto que ainda não jogou no principal. */
export const kidValueK = (p: RealPlayer): number => Math.max(8, Math.round(marketBuyoutK(p.overall, Math.min(p.potential, p.overall + 10), 24, p.salaryK) * 0.4 * (p.potential >= PEARL ? 1.5 : 1)));

/** Tira um garoto do nosso academy sem deixar rastro na mesa. Faltou gente, alguém é chamado. */
function dropKid(state: FmCareerState, id: string): FmCareerState {
  const desk = academyDesk(state), { academyFocus, academyLoans } = getDepth(state);
  let next = withDesk({ ...state, academy: state.academy.filter((p) => p.id !== id) }, {
    kids: omit(desk.kids, id), first: omit(desk.first, id), guests: desk.guests.filter((g) => g.id !== id), listed: desk.listed.filter((x) => x !== id), offers: desk.offers.filter((o) => o.playerId !== id),
    ...(desk.five && { five: desk.five.filter((x) => x !== id) }),
  });
  next = withDepth(next, { academyLoans: academyLoans.filter((l) => l.prospectId !== id), academyFocus: academyFocus?.prospectId === id ? undefined : academyFocus });
  return coverAcademy(next);
}

/** O empréstimo acabou: ele volta, e quem cobria a vaga sai. */
export function endAcademyLoan(state: FmCareerState, id: string): { state: FmCareerState; left?: AcademyProspect } {
  const left = coverOf(state, id);
  const back = withDepth(state, { academyLoans: getDepth(state).academyLoans.filter((l) => l.prospectId !== id) });
  if (!left) return { state: back };
  const settled = academyDesk(back).offers.filter((o) => o.playerId === left.id).reduce((s, o) => settleMail(closeOffer(s, o.id), o.id, 'O prazo passou sem resposta.'), back);
  return { state: dropKid(settled, left.id), left };
}
export const coverLeaves = (left: RealPlayer | undefined): string => (left ? ` ${left.nick} cobria a vaga e deixa o academy.` : '');
/** Emprestar o substituto faz dele um garoto nosso, e isso pede vaga. */
export const coverStuck = (state: FmCareerState, id: string): boolean => !!state.academies?.desk?.kids[id]?.cover && academySize(state) >= MAX_ACADEMY;

/** Chama de volta antes do prazo. O que ele evoluiu fica, e a taxa das semanas que faltavam volta para o clube. */
export function recallAcademyProspect(state: FmCareerState, id: string): FmCareerState {
  const loan = getAcademyLoan(state, id);
  if (!loan || (deskLock(state) && !needsCover(state))) return state;
  const refundK = Math.round((loan.feeK ?? 0) * loan.weeksLeft / loan.weeksTotal), { state: back, left } = endAcademyLoan(state, id);
  const paid = refundK ? book(updateClub(back, loan.clubId, (c) => ({ ...c, balanceK: c.balanceK + refundK })), `Taxa de empréstimo devolvida: ${loan.prospectNick}`, -refundK, 'TRANSFERENCIA') : back;
  return pushNews(paid, {
    category: 'Equipe', title: `${loan.prospectNick} volta ao academy`,
    body: `Semanas que faltavam no ${loan.clubName}: ${loan.weeksLeft}.${refundK ? ` ${formatMoneyK(refundK)} da taxa voltam para o clube.` : ''}${coverLeaves(left)}`,
  });
}

// ─── Subir e devolver ────────────────────────────────────────────────────────

/** Subiu: sai da mesa do academy, e a estreia dele passa a ser esperada. */
export function noteGrad(state: FmCareerState, p: RealPlayer): FmCareerState {
  const open = openAcademies(state), debut = academyDesk(open).kids[p.id]?.up?.debut, next = dropKid(open, p.id);
  return withDesk(next, { grads: { ...academyDesk(next).grads, [p.id]: { nick: p.nick, abs: absWeek(state), ...(debut && { debut }) } } });
}

const BACK_AGE = 21;
export type BackBlocker = 'AGE' | 'LOANED' | 'CLOSED' | 'MAJOR' | 'SQUAD' | 'FULL';
export function backBlocker(state: FmCareerState, id: string): BackBlocker | null {
  const club = getUserClub(state), p = club.players.find((x) => x.id === id);
  if (!p || !p.academy || p.age > BACK_AGE) return 'AGE';
  if (p.loan) return 'LOANED';
  if (heldByMajor(state, p)) return 'MAJOR';
  if (deskLock(state)) return 'CLOSED';
  if (club.players.length <= 5) return 'SQUAD';
  return academySize(state) >= MAX_ACADEMY ? 'FULL' : null;
}
/** Devolve ao academy quem subiu cedo demais. Sai da folha, e sente. */
export function sendToAcademy(input: FmCareerState, id: string): FmCareerState {
  if (backBlocker(input, id)) return input;
  const state = openAcademies(input), club = getUserClub(state), p = club.players.find((x) => x.id === id)!;
  const kid: AcademyProspect = { ...p, region: club.region, clubId: ACADEMY_POOL_CLUB_ID, isStarter: false, contractMonths: 0, buyoutK: 0, morale: clamp(p.morale - BACK_TOLL, 0, 100) };
  let next = updateClub(forgetPlayer(state, id), club.id, (c) => ensureFiveStarters({ ...c, players: c.players.filter((x) => x.id !== id) }, `a${absWeek(state)}`));
  // Quem não subiu por aqui já chegou profissional: não tem estreia por fazer.
  const { grads } = academyDesk(next), grad = grads[id], debut = grad ? grad.debut : absWeek(state);
  next = setKid(withDesk({ ...next, academy: [...next.academy, kid] }, { grads: omit(grads, id) }), kid, { up: { ...(debut && { debut }) } });
  return pushNews(syncFinances(next), { category: 'Equipe', title: `${p.nick} volta ao academy`, body: 'Treina e joga por lá até a próxima chance no principal.' });
}

// ─── Comprar de outro academy ────────────────────────────────────────────────

export interface AcademyTarget { club: RealClub; slot: number; kid: AcademyProspect; askK: number; /** Teto como os olheiros enxergam. */ ceiling: [number, number] }
/** A leitura dos olheiros abre ou fecha a faixa do teto. */
function ceilingOf(p: RealPlayer, level: number): [number, number] {
  const width = Math.max(1, 6 - level), shift = Math.round((hash01(`${p.id}-olho`) - 0.5) * width);
  return [Math.max(p.overall, p.potential + shift - width), Math.min(97, p.potential + shift + width)];
}
const TIER_ASK = { 1: 1.2, 2: 1.1, 3: 1 } as const;
export const askFor = (club: RealClub, p: RealPlayer): number => Math.round(kidValueK(p) * 1.35 * TIER_ASK[club.tier]);
/** O que este dono costuma pedir junto: metade não pede nada. Por uma joia, sempre uma parte da revenda. */
export function wishOf(p: RealPlayer): AcademyWish | undefined {
  const roll = hash01(`${p.id}-pedido`);
  return p.potential >= PEARL || roll < 0.25 ? 'PCT' : roll < 0.5 ? 'FIRST' : undefined;
}
export const WISH_PCT = 20;

const seen = new WeakMap<FmCareerState, AcademyTarget[]>();
/** Todos os garotos dos rivais, os de maior teto primeiro. */
export function academyTargets(state: FmCareerState): AcademyTarget[] {
  const known = seen.get(state);
  if (known) return known;
  const world = academyWorld(state), abs = absWeek(state), level = state.staff.find((m) => m.role === 'OLHEIRO_CHEFE')?.level ?? 0;
  const list = state.clubs.filter((c) => c.id !== state.userClubId).flatMap((club) => Array.from({ length: ACADEMY_SIZE }, (_, slot): AcademyTarget => {
    const kid = rivalKid(world, club, slot, abs);
    return { club, slot, kid, askK: askFor(club, kid), ceiling: ceilingOf(kid, level) };
  })).sort((a, b) => b.ceiling[0] + b.ceiling[1] - a.ceiling[0] - a.ceiling[1] || b.kid.overall - a.kid.overall || (a.kid.id < b.kid.id ? -1 : 1));
  seen.set(state, list);
  return list;
}

/** Daqui para cima, o dono responde com o preço dele. */
const COUNTER_AT = 0.5;
const BID_LOCK = 8, MAX_TRIES = 3;
/** Clube pequeno não tira joia de clube grande. */
const FAR = 25, GEM = 85;
export type BidBlocker = 'GONE' | 'FROZEN' | 'CLOSED' | 'THEIRS' | 'FULL' | 'CASH' | 'READY' | 'FAR' | 'TIRED';
export function bidBlocker(state: FmCareerState, id: string, cashK = 0): BidBlocker | null {
  const target = academyTargets(state).find((x) => x.kid.id === id), user = getUserClub(state);
  if (!target) return 'GONE';
  if (state.boardroom.ultimatum) return 'FROZEN';
  if (deskLock(state)) return 'CLOSED';
  if (deskLock(state, target.club.id)) return 'THEIRS';
  if (academySize(state) >= MAX_ACADEMY) return 'FULL';
  // Quem está para subir no clube dele não sai.
  if (target.kid.overall >= Math.min(...startersOf(target.club).map((p) => p.overall)) - 1) return 'READY';
  if (target.kid.potential >= GEM && rungOf(user.vrsRank) - rungOf(target.club.vrsRank) > FAR) return 'FAR';
  const bid = academyDesk(state).bids[id];
  if (bid && bid.tries >= MAX_TRIES && absWeek(state) - bid.abs < BID_LOCK) return 'TIRED';
  return user.balanceK < cashK ? 'CASH' : null;
}
export type BidReply = 'SIM' | 'CONTRA' | 'NAO';
/** O que o dono fecha, com ou sem o que ele pediu junto. */
export const priceWith = (target: AcademyTarget, wish: AcademyWish | undefined): number => (wishOf(target.kid) && wish !== wishOf(target.kid) ? Math.round(target.askK * 1.25) : target.askK);

/** Uma proposta. O dono aceita, devolve o preço dele ou recusa; na terceira recusa, para de atender por dois meses. */
export function bidForKid(input: FmCareerState, id: string, cashK: number, wish?: AcademyWish): { state: FmCareerState; reply: BidReply | null } {
  const state = openAcademies(input), blocked = !Number.isFinite(cashK) || cashK <= 0 || bidBlocker(state, id, cashK), target = academyTargets(state).find((x) => x.kid.id === id);
  if (blocked || !target) return { state: input, reply: null };
  const { club, slot, kid } = target, desk = academyDesk(state), abs = absWeek(state), askK = priceWith(target, wish);
  if (cashK < askK) {
    const old = desk.bids[id], tries = (old && abs - old.abs < BID_LOCK ? old.tries : 0) + 1, wants = wishOf(kid);
    const bid: AcademyBid = { abs, tries, askK, ...(wants && { wish: wants }) };
    return { state: withDesk(state, { bids: { ...desk.bids, [id]: bid } }), reply: cashK >= askK * COUNTER_AT && tries < MAX_TRIES ? 'CONTRA' : 'NAO' };
  }
  const paidK = Math.round(cashK);
  let next = withWorld(state, nextKid(academyWorld(state), club.id, slot, abs));
  next = updateClub(next, club.id, (c) => ({ ...c, balanceK: c.balanceK + paidK }));
  next = book({ ...next, academy: [...next.academy, structuredClone(kid)] }, `Academy: ${kid.nick} (${club.name})`, -paidK, 'TRANSFERENCIA');
  next = withDepth(next, { ties: { ...getDepth(next).ties, [id]: { paidK, absWeek: abs, ...(wish === 'PCT' && { sellOn: { clubId: club.id, clubName: club.name, pct: WISH_PCT } }) } } });
  next = setKid(withDesk(next, { bids: omit(desk.bids, id), ...(wish === 'FIRST' && { first: { ...desk.first, [id]: club.id } }) }), kid, {});
  return { state: pushNews(next, { category: 'Mercado', title: `${kid.nick} chega ao nosso academy`, body: `${formatMoneyK(paidK)} pagos ao ${club.name}.` }), reply: 'SIM' };
}

// ─── Vender e emprestar os nossos ────────────────────────────────────────────

const OFFER_CHANCE = 0.1, OFFER_WEEKS = 2, MAX_OFFERS = 2;
export const toggleListed = (state: FmCareerState, id: string): FmCareerState => {
  const { listed } = academyDesk(state);
  return state.academy.some((p) => p.id === id) ? withDesk(state, { listed: listed.includes(id) ? listed.filter((x) => x !== id) : [...listed, id] }) : state;
};

const orderChoice = (id: string, label: string, scout: ScoutOrder): InboxChoice => ({ id, label, moraleDelta: 0, chemistryDelta: 0, boardDelta: 0, responseSummary: '', scout });
const act = (order: AcademyOrder['act'], id: string): ScoutOrder => ({ do: 'ACADEMY', act: order, id });

/** Um clube liga por um garoto nosso. Quem está na lista de negociáveis chama mais atenção. */
export function rollKidOffer(state: FmCareerState, day: number): FmCareerState {
  const desk = academyDesk(state), abs = absWeek(state);
  if (desk.offers.length >= MAX_OFFERS || state.boardroom.ultimatum || deskLock(state, undefined, day)) return state;
  const rng = weekRng(state, 'proposta'), kids = atAcademy(state).filter((p) => !desk.offers.some((o) => o.playerId === p.id));
  if (rng() >= OFFER_CHANCE * (kids.some((p) => desk.listed.includes(p.id)) ? 3 : 1)) return state;
  const star = academyWorld(state).stars[0];
  const [pick] = kids.map((p) => ({ p, key: rng() * (1 + Math.max(0, p.overall - 66) / 4 + (p.potential >= 85 ? 1 : 0) + (star?.id === p.id && abs - star.abs < 6 ? 2 : 0)) * (desk.listed.includes(p.id) ? 4 : 1) })).sort((a, b) => b.key - a.key);
  if (!pick) return state;
  const { p } = pick, priceK = Math.round(kidValueK(p) * (0.85 + rng() * 0.35)), loan = rng() < 0.3;
  const home = desk.first[p.id], prefers = home ? clubById(state, home) : undefined;
  const closed = closedDesks(state, day);
  const buyer = loan ? loanDestinations(state, p.id).sort((a, b) => hash01(`${a.id}-${p.id}-${abs}`) - hash01(`${b.id}-${p.id}-${abs}`))[0]
    : prefers && prefers.balanceK >= priceK && prefers.players.length < MAX_ROSTER && !closed.has(prefers.id) ? prefers : interestedClubs(state, state.userClubId, p, priceK, 1, day)[0];
  if (!buyer) return state;
  const offer: AcademyOffer = { id: `ac-oferta-${state.nextSerial}`, playerId: p.id, nick: p.nick, buyerId: buyer.id, priceK: loan ? Math.max(2, Math.round(priceK * 0.08)) : priceK, ...(loan && { weeks: 13 }), dueAbsWeek: abs + OFFER_WEEKS };
  const next = withDesk({ ...state, nextSerial: state.nextSerial + 1 }, { offers: [...desk.offers, offer] });
  return pushInbox(next, {
    from: 'OLHEIRO', senderName: buyer.name, subject: loan ? `${buyer.name} pede ${p.nick} por empréstimo` : `${buyer.name} quer ${p.nick}, do academy`, link: 'ACADEMY', opponentId: buyer.id,
    body: loan ? `Seriam ${offer.weeks} semanas no time principal deles, com taxa de ${formatMoneyK(offer.priceK)}.` : `A proposta é de ${formatMoneyK(offer.priceK)}, para jogar no time principal deles.`,
    choices: [orderChoice('aceitar', loan ? 'Emprestar' : 'Vender', act('ACCEPT', offer.id)), orderChoice('recusar', 'Recusar', act('REFUSE', offer.id))],
  });
}

export type OfferBlocker = 'GONE' | 'FROZEN' | 'CLOSED' | 'THEIRS' | 'AWAY' | 'BUSY' | 'FULL';
export function offerBlocker(state: FmCareerState, offerId: string): OfferBlocker | null {
  const offer = academyDesk(state).offers.find((o) => o.id === offerId), buyer = offer && clubById(state, offer.buyerId);
  if (!offer || !buyer || !state.academy.some((p) => p.id === offer.playerId) || buyer.balanceK < offer.priceK || (!offer.weeks && buyer.players.length >= MAX_ROSTER)) return 'GONE';
  if (state.boardroom.ultimatum) return 'FROZEN';
  if (deskLock(state)) return 'CLOSED';
  if (deskLock(state, buyer.id)) return 'THEIRS';
  if (offer.weeks && getDepth(state).academyFocus?.prospectId === offer.playerId) return 'BUSY';
  if (offer.weeks && coverStuck(state, offer.playerId)) return 'FULL';
  return getAcademyLoan(state, offer.playerId) ? 'AWAY' : null;
}
const closeOffer = (state: FmCareerState, id: string): FmCareerState => withDesk(state, { offers: academyDesk(state).offers.filter((o) => o.id !== id) });
/** A carta da proposta não fica esperando depois de respondida na outra tela. */
const settleMail = (state: FmCareerState, offerId: string, answerSummary: string): FmCareerState => ({
  ...state, inbox: state.inbox.map((m) => (!m.answered && m.choices.some((c) => c.scout?.do === 'ACADEMY' && c.scout.id === offerId) ? { ...m, read: true, answered: true, answerSummary } : m)),
});

/** Ele vai para o elenco principal do comprador, de contrato novo. Daqui em diante é rival. */
export function acceptKidOffer(state: FmCareerState, offerId: string): FmCareerState {
  const offer = academyDesk(state).offers.find((o) => o.id === offerId);
  if (!offer || offerBlocker(state, offerId)) return state;
  const p = state.academy.find((x) => x.id === offer.playerId)!, buyer = clubById(state, offer.buyerId)!, us = getUserClub(state);
  const pay = (s: FmCareerState, label: string) => book(updateClub(s, buyer.id, (c) => ({ ...c, balanceK: c.balanceK - offer.priceK })), label, offer.priceK, 'TRANSFERENCIA');
  if (offer.weeks) {
    const gone = loanAcademyProspect(state, p.id, buyer.id, offer.weeks, offer.priceK);
    return gone === state ? state : settleMail(closeOffer(pay(gone, `Empréstimo do academy: ${p.nick}`), offerId), offerId, 'Empréstimo fechado.');
  }
  const player = omit(p, 'region');
  let next = paySellOn(pay(state, `Venda do academy: ${p.nick}`), p.id, p.nick, offer.priceK);
  next = trimRoster(joinRival(dropKid(next, p.id), { ...player, academy: true }, buyer.id, `ac${absWeek(state)}`), buyer.id, p.id);
  next = forgetPlayer(next, p.id);
  next = withDesk(next, { sold: { ...academyDesk(next).sold, [p.id]: { nick: p.nick, clubId: buyer.id, abs: absWeek(state) } } });
  const signed = clubById(next, buyer.id)!.players.find((x) => x.id === p.id)!;
  next = tellDeal(next, { player: signed, from: { id: us.id, name: us.name }, to: { id: buyer.id, name: buyer.name }, priceK: offer.priceK, weight: 2 });
  return settleMail(pushNews(syncFinances(next), { category: 'Mercado', title: `${p.nick} vai para ${buyer.name}`, body: `${formatMoneyK(offer.priceK)} entram no caixa.` }), offerId, 'Venda fechada.');
}
export const refuseKidOffer = (state: FmCareerState, offerId: string): FmCareerState => (academyDesk(state).offers.some((o) => o.id === offerId) ? settleMail(closeOffer(state, offerId), offerId, 'Proposta recusada.') : state);
/** Prazo vencido, ou o garoto e o comprador já não estão lá. */
export const expireOffers = (state: FmCareerState): FmCareerState =>
  academyDesk(state).offers.filter((o) => o.dueAbsWeek <= absWeek(state) || offerBlocker(state, o.id) === 'GONE').reduce((s, o) => settleMail(closeOffer(s, o.id), o.id, 'O prazo passou sem resposta.'), state);

/** Dispensa: ele fica livre no mercado. */
export function releaseKid(state: FmCareerState, id: string): FmCareerState {
  const p = state.academy.find((x) => x.id === id);
  if (!p || getAcademyLoan(state, id)) return state;
  const player = omit(p, 'region');
  const next = dropKid({ ...state, freeAgents: [...state.freeAgents, toFreeAgent(player)] }, id);
  return pushNews(next, { category: 'Equipe', title: `${p.nick} deixa o academy`, body: 'Está livre no mercado.' });
}

// ─── Pedidos dos garotos, respondidos na carta ───────────────────────────────

const ASK_GAP = 16, SETTLED = 6;
/** Quem está pronto e parado, ou velho demais para o academy, pede uma chance. */
export function askForChance(state: FmCareerState): FmCareerState {
  const abs = absWeek(state);
  const [p] = atAcademy(state).filter((x) => { const log = kidLog(state, x); return abs - log.since >= SETTLED && abs - (log.asked ?? -99) >= ASK_GAP && (x.age >= 20 || startersOf(getUserClub(state)).some((m) => m.overall - 2 <= x.overall)); }).sort((a, b) => b.overall - a.overall);
  if (!p) return state;
  const plays = academyDesk(state).five?.includes(p.id);
  return pushInbox(setKid(state, p, { asked: abs }), {
    from: 'JOGADOR', senderName: p.nick, subject: `${p.nick} pede uma chance`, link: 'ACADEMY',
    body: `Tenho ${p.age} anos e overall ${p.overall}. Estou no academy esperando a vez e quero saber qual é o plano para mim.`,
    choices: [orderChoice('subir', `Promover ${p.nick}`, { do: 'PROMOTE', prospectId: p.id }), ...(plays ? [] : [orderChoice('minutos', 'Garantir vaga entre os cinco do academy', act('PLAY', p.id))]), orderChoice('esperar', 'Ainda não é a hora', act('WAIT', p.id))],
  });
}
const WAIT_MORALE = -15;

export type AcademyOrderBlocker = OfferBlocker;
export const academyOrderBlocker = (state: FmCareerState, order: AcademyOrder): AcademyOrderBlocker | null =>
  (order.act === 'ACCEPT' ? offerBlocker(state, order.id) : order.act === 'REFUSE' || state.academy.some((p) => p.id === order.id) ? null : 'GONE');
export function giveAcademyOrder(state: FmCareerState, order: AcademyOrder): FmCareerState {
  switch (order.act) {
    case 'ACCEPT': return acceptKidOffer(state, order.id);
    case 'REFUSE': return refuseKidOffer(state, order.id);
    case 'PLAY': return patchKid(giveMinutes(state, order.id), order.id, (p) => ({ ...p, morale: clamp(p.morale + 8, 0, 100) }));
    case 'WAIT': return patchKid(state, order.id, (p) => ({ ...p, morale: clamp(p.morale + WAIT_MORALE, 0, 100) }));
  }
}
export const academyOrderAnswer = (state: FmCareerState, order: AcademyOrder): string => {
  const nick = academyDesk(state).offers.find((o) => o.id === order.id)?.nick ?? state.academy.find((p) => p.id === order.id)?.nick ?? '';
  return { ACCEPT: 'Negócio fechado.', REFUSE: 'Proposta recusada.', PLAY: `${nick} joga entre os cinco do academy.`, WAIT: `${nick} espera, e não gostou de ouvir isso.` }[order.act];
};

// ─── Os rivais entre eles ────────────────────────────────────────────────────

const MONTH_UP = 3;
/** Uma vez por mês: até três garotos sobem no próprio clube, e um troca de clube. Uma das histórias vira notícia. */
export function rivalsPromote(state: FmCareerState, day: number): FmCareerState {
  const abs = absWeek(state), closed = closedDesks(state, day), rng = weekRng(state, 'rivais');
  let next = state, up = 0, sold = false, told = false;
  const order = state.clubs.filter((c) => c.id !== state.userClubId && !closed.has(c.id)).map((c) => ({ id: c.id, key: rng() })).sort((a, b) => a.key - b.key);
  for (const { id } of order) {
    if (up >= MONTH_UP && sold) break;
    const club = clubById(next, id)!, world = academyWorld(next);
    if (club.players.length >= MAX_ROSTER) continue;
    const weakest = Math.min(...startersOf(club).map((p) => p.overall));
    const best = Array.from({ length: ACADEMY_SIZE }, (_, slot) => ({ slot, kid: rivalKid(world, club, slot, abs) })).sort((a, b) => b.kid.overall - a.kid.overall)[0];
    const player = omit(best.kid, 'region');
    if (up < MONTH_UP && player.overall >= weakest - 1) {
      up++;
      next = trimRoster(joinRival(withWorld(next, nextKid(world, id, best.slot, abs)), player, id, `ac${abs}`), id, player.id);
      if (!told) next = pushNews(next, { category: 'Mercado', title: `${club.name} promove ${player.nick}`, body: `Sai do ${academyInfo(club).name} para o time principal, com ${player.age} anos.` });
      told = true;
      continue;
    }
    if (sold) continue;
    const priceK = askFor(club, player);
    const buyer = interestedClubs(next, id, player, priceK, 1, day)[0];
    if (!buyer || (isRealProspect(player.nick) && rng() < 0.5)) continue;
    sold = true;
    next = updateClub(withWorld(next, nextKid(world, id, best.slot, abs)), id, (c) => ({ ...c, balanceK: c.balanceK + priceK }));
    next = trimRoster(joinRival(updateClub(next, buyer.id, (c) => ({ ...c, balanceK: c.balanceK - priceK })), player, buyer.id, `ac${abs}`), buyer.id, player.id);
    next = pushNews(next, { category: 'Mercado', title: `${player.nick} vai para ${buyer.name}`, body: `${formatMoneyK(priceK)} pagos ao ${club.name}.` });
  }
  return next;
}
