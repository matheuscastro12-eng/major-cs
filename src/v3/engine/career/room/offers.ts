// Mercado da sala: lance fechado, agente livre, multa e proposta entre amigos. Lance não fecha na hora: tudo se abre na virada, e
// ganha a melhor proposta, não quem clicou primeiro.
import { marketBuyoutK, marketSalaryK } from '../../../data/realTeams.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { formatMoneyK } from '../../career.ts';
import { forgetPlayer, getPlayerClauses } from '../depth/deals.ts';
import { findPlayer, getDepth, withDepth } from '../depth/state.ts';
import { deskLock, talkLock } from '../depth/window.ts';
import { signFreeAgent, submitTransferBid, transferAskK, transferBlocker } from '../market.ts';
import { absWeek, book, ensureFiveStarters, getUserClub, MAX_ROSTER, pushInbox, pushNews, shiftChemistry, startersOf, updateClub, worldRng } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { keepView, viewOf } from './state.ts';
import type { Room } from './state.ts';

/** LANCE: jogador de um clube da IA. LIVRE: sem clube. MULTA: tira do amigo pagando a rescisão. TROCA: proposta ao amigo. */
export type OfferKind = 'LANCE' | 'LIVRE' | 'MULTA' | 'TROCA';
export type OfferStatus =
  | 'ABERTA' | 'RETIRADA'
  /** Virada: levou, perdeu para o amigo, ou não deu para fechar. */
  | 'VENCEU' | 'PERDEU' | 'CAIU'
  /** Resposta do amigo. */
  | 'ACEITA' | 'RECUSADA' | 'CONTRAPROPOSTA';

export interface OfferTerms {
  /** Quanto sai do nosso caixa. Na troca pode ser negativo: é o amigo quem paga. */
  cashK: number;
  salaryK: number;
  months: number;
  /** Só na troca: quem vai e quem vem. */
  giveIds?: string[];
  wantIds?: string[];
}
export interface OfferDraft { kind: OfferKind; playerId: string | null; terms: OfferTerms }
export interface RoomOffer extends OfferDraft {
  id: string;
  /** Semana absoluta em que a proposta foi feita. */
  week: number;
  seat: number;
  status: OfferStatus;
  /** Por que não fechou. */
  note?: OfferRefusal;
}

export type OfferRefusal =
  | 'JOGADOR' | 'TERMOS' | 'CAIXA' | 'ELENCO' | 'FECHADO' | 'ULTIMATO' | 'EMPRESTADO' | 'RANKING' | 'ABAIXO' | 'SALARIO' | 'LIMITE' | 'RECENTE' | 'ELENCO_AMIGO' | 'SEGUROU' | 'JA_SAIU';

export const MAX_OPEN = 4;
/** A multa que ninguém combinou em contrato custa a rescisão e mais um quarto. */
export const RAID_MARKUP = 1.25;
/** Semanas entre uma multa paga e a próxima, e o tempo de casa que protege quem acabou de chegar. */
export const RAID_GAP = 6;
const SETTLE_WEEKS = 8;

const isOpen = (o: RoomOffer) => o.status === 'ABERTA';
/** O que está comprometido em propostas abertas: o mesmo dinheiro não faz dois lances. */
export const reservedK = (offers: readonly RoomOffer[], seat: number, except?: string): number =>
  offers.filter((o) => isOpen(o) && o.seat === seat && o.id !== except).reduce((sum, o) => sum + Math.max(0, o.terms.cashK), 0);
export const freeCashK = (room: Room, offers: readonly RoomOffer[], seat: number, except?: string): number =>
  getUserClub(viewOf(room, seat)).balanceK - reservedK(offers, seat, except);

/** Quanto custa levar este jogador do amigo sem perguntar. A multa do contrato vale quando existe. */
export const raidPriceK = (owner: FmCareerState, player: RealPlayer): number =>
  getPlayerClauses(owner, player.id).releaseClauseK || Math.round(player.buyoutK * RAID_MARKUP);
/** O salário que o livre aceita para vir a este clube, com a mesma conta de signFreeAgent. */
export function freeAskK(state: FmCareerState, player: RealPlayer): number {
  const five = startersOf(getUserClub(state));
  const gap = Math.max(0, player.overall - five.reduce((s, p) => s + p.overall, 0) / Math.max(1, five.length) - 3);
  return Math.max(1, Math.round(marketSalaryK(player.overall) * (1 + gap * 0.03)));
}

/** O que a proposta vale para quem decide: o dinheiro do clube e um ano do salário. */
export const offerValueK = ({ terms }: Pick<RoomOffer, 'terms'>): number => Math.max(0, terms.cashK) + terms.salaryK * 12;

const whole = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;
const ids = (list: unknown): list is string[] => Array.isArray(list) && list.length <= 3 && list.every((x) => typeof x === 'string') && new Set(list).size === list.length;

/** Por que a proposta não pode ser feita agora. null = pode. `except` é a que ela substitui. */
export function offerBlocker(room: Room, offers: readonly RoomOffer[], seat: number, draft: OfferDraft, except?: string): OfferRefusal | null {
  const { kind, terms, playerId } = draft;
  const view = viewOf(room, seat);
  const club = getUserClub(view);
  const mine = offers.filter((o) => isOpen(o) && o.seat === seat && o.id !== except);
  if (!terms || !whole(terms.cashK, kind === 'TROCA' ? -1e6 : 0, 1e6) || !whole(terms.salaryK, 0, 5000) || !whole(terms.months, 0, 36)) return 'TERMOS';
  if (view.boardroom.ultimatum) return 'ULTIMATO';
  if (mine.length >= MAX_OPEN) return 'LIMITE';
  if (terms.cashK > club.balanceK - reservedK(offers, seat, except)) return 'CAIXA';
  if (kind === 'TROCA') return tradeBlocker(room, offers, seat, terms);
  if (terms.months < 6) return 'TERMOS';
  const found = playerId ? findPlayer({ ...view, academy: [] }, playerId) : null;
  if (!found) return 'JOGADOR';
  const { player, club: owner } = found;
  if (player.loan) return 'EMPRESTADO';
  if (mine.some((o) => o.playerId === playerId)) return 'LIMITE';
  // Cada proposta aberta pode dar certo: todas precisam caber no elenco.
  if (club.players.length + mine.filter((o) => o.kind !== 'TROCA').length >= MAX_ROSTER) return 'ELENCO';
  if (kind === 'LIVRE') {
    if (owner) return 'JA_SAIU';
    if (terms.cashK) return 'TERMOS';
    if (deskLock(view)) return 'FECHADO';
    return terms.salaryK < freeAskK(view, player) ? 'SALARIO' : null;
  }
  if (!owner || owner.id === club.id) return 'JOGADOR';
  const friend = view.humanClubIds!.indexOf(owner.id);
  if ((kind === 'MULTA') !== (friend >= 0)) return 'JOGADOR';
  if (talkLock(view, 'COMPRA', owner.id)) return 'FECHADO';
  if (terms.salaryK < player.salaryK) return 'SALARIO';
  if (kind === 'LANCE') return transferBlocker(view, owner, player, false) ? 'RANKING' : terms.cashK < transferAskK(owner, player) ? 'ABAIXO' : null;
  const theirs = viewOf(room, friend);
  const now = absWeek(view);
  if (offers.some((o) => o.id !== except && o.kind === 'MULTA' && o.seat === seat && (isOpen(o) || (o.status === 'VENCEU' && now - o.week < RAID_GAP)))) return 'RECENTE';
  const since = getDepth(theirs).ties[player.id]?.absWeek;
  if (since !== undefined && now - since < SETTLE_WEEKS) return 'RECENTE';
  if (owner.players.length <= 5) return 'ELENCO_AMIGO';
  return terms.cashK < raidPriceK(theirs, player) ? 'ABAIXO' : null;
}

/** O que impede a troca, na proposta e de novo no aceite. */
export function tradeBlocker(room: Room, offers: readonly RoomOffer[], seat: number, { cashK, giveIds, wantIds }: OfferTerms, offerId?: string): OfferRefusal | null {
  const friend = 1 - seat;
  if (room.seats.length !== 2 || !ids(giveIds) || !ids(wantIds) || !(giveIds.length + wantIds.length)) return 'TERMOS';
  const [us, them] = [viewOf(room, seat), viewOf(room, friend)];
  const sides = [[us, giveIds, wantIds], [them, wantIds, giveIds]] as const;
  for (const [view, out, into] of sides) {
    const { players } = getUserClub(view);
    const leaving = players.filter((p) => out.includes(p.id));
    if (leaving.length !== out.length) return 'JOGADOR';
    if (leaving.some((p) => p.loan)) return 'EMPRESTADO';
    if (deskLock(view)) return 'FECHADO';
    if (view.boardroom.ultimatum) return 'ULTIMATO';
    const after = players.length - out.length + into.length;
    if (after < 5) return view === us ? 'ELENCO' : 'ELENCO_AMIGO';
    if (after > MAX_ROSTER) return view === us ? 'ELENCO' : 'ELENCO_AMIGO';
  }
  if (cashK > freeCashK(room, offers, seat, offerId)) return 'CAIXA';
  return -cashK > freeCashK(room, offers, friend) ? 'CAIXA' : null;
}

// ─── Entre os dois clubes ────────────────────────────────────────────────────

/** O contrato de quem chega: salário e prazo novos, multa refeita. */
const signed = (p: RealPlayer, salaryK: number, months: number): RealPlayer =>
  ({ ...p, salaryK, contractMonths: months, buyoutK: marketBuyoutK(p.overall, p.potential, months, salaryK) });

/** Passa jogadores de um técnico para o outro, nas duas direções, com o dinheiro na mesma conta. `cashK` sai do assento `seat`. */
function exchange(room: Room, seat: number, give: string[], want: string[], cashK: number, label: string, contract?: { salaryK: number; months: number }): Room {
  const friend = 1 - seat;
  const start = viewOf(room, seat);
  const [ourId, theirId] = [start.userClubId, start.humanClubIds![friend]];
  const people = start.clubs.filter((c) => c.id === ourId || c.id === theirId).flatMap((c) => c.players);
  const arrive = (list: string[], clubId: string) => people.filter((p) => list.includes(p.id)).map((p) => ({ ...(contract ? signed(p, contract.salaryK, contract.months) : p), clubId, isStarter: false }));
  const move = (view: FmCareerState, clubId: string, out: string[], into: RealPlayer[]) =>
    updateClub(view, clubId, (c) => ensureFiveStarters({ ...c, players: [...c.players.filter((p) => !out.includes(p.id)), ...into] }, `sala${absWeek(view)}`));
  const settle = (view: FmCareerState, out: string[], into: string[], paidK: number): FmCareerState => {
    const { ties } = getDepth(view);
    const tied = Object.fromEntries(into.map((id) => [id, { paidK: Math.max(0, paidK), absWeek: absWeek(view) }]));
    const next = shiftChemistry(withDepth(out.reduce(forgetPlayer, view), { ties: { ...ties, ...tied } }), -3);
    return book(next, label, -paidK, 'TRANSFERENCIA');
  };
  const swapped = move(move(start, ourId, give, arrive(want, ourId)), theirId, want, arrive(give, theirId));
  const ours = keepView(room, seat, settle(swapped, give, want, cashK));
  return keepView(ours, friend, settle(viewOf(ours, friend), want, give, -cashK));
}

const nickOf = (view: FmCareerState, id: string) => findPlayer(view, id)?.player.nick ?? '';
/** A carta que conta o fim da história a um dos técnicos. */
const tell = (room: Room, seat: number, subject: string, body: string, playerId?: string): Room =>
  keepView(room, seat, pushInbox(viewOf(room, seat), { from: 'DIRETORIA', senderName: 'Mercado da sala', subject, body, link: 'MERCADO', choices: [], ...(playerId && { playerId }) }));

/** O amigo aceitou: a troca acontece na hora, porque os dois já disseram sim. */
export function acceptTrade(room: Room, offers: readonly RoomOffer[], offer: RoomOffer): { room: Room } | { refusal: OfferRefusal } {
  const refusal = tradeBlocker(room, offers, offer.seat, offer.terms, offer.id);
  if (refusal) return { refusal };
  const { giveIds = [], wantIds = [], cashK } = offer.terms;
  const view = viewOf(room, offer.seat);
  const names = (list: string[]) => list.map((id) => nickOf(view, id)).join(' e ') || 'ninguém';
  let next = exchange(room, offer.seat, giveIds, wantIds, cashK, `Troca com o amigo: ${names([...wantIds, ...giveIds])}`);
  const money = cashK ? ` ${formatMoneyK(Math.abs(cashK))} foram junto.` : '';
  next = tell(next, offer.seat, 'Troca fechada', `Chega ${names(wantIds)}, sai ${names(giveIds)}.${money}`);
  return { room: tell(next, 1 - offer.seat, 'Troca fechada', `Chega ${names(giveIds)}, sai ${names(wantIds)}.${money}`) };
}

// ─── Virada ──────────────────────────────────────────────────────────────────

/** Uma proposta que venceu vira contrato. O motor confere tudo de novo: caixa, vaga, ranking e mesa aberta. */
function close(room: Room, offers: readonly RoomOffer[], offer: RoomOffer): { room: Room } | { refusal: OfferRefusal } {
  const { seat, kind, playerId, terms } = offer;
  const id = playerId!;
  const refusal = offerBlocker(room, offers, seat, offer, offer.id);
  // Quem renovou depois do aviso encareceu a multa: o amigo segurou o jogador.
  if (refusal) return { refusal: kind === 'MULTA' && refusal === 'ABAIXO' ? 'SEGUROU' : refusal };
  const view = viewOf(room, seat);
  if (kind === 'MULTA') return { room: exchange(room, seat, [], [id], terms.cashK, `Multa: ${nickOf(view, id)}`, terms) };
  const next = kind === 'LIVRE' ? signFreeAgent(view, id, terms.salaryK, terms.months)
    : submitTransferBid(view, findPlayer(view, id)!.club!.id, id, { type: 'COMPRA', cashK: terms.cashK });
  if (next === view || next.negotiations[0]?.status !== 'ACEITA') return { refusal: 'JOGADOR' };
  const contracted = kind === 'LIVRE' ? next : updateClub(next, next.userClubId, (c) => ({ ...c, players: c.players.map((p) => (p.id === id ? signed(p, terms.salaryK, terms.months) : p)) }));
  return { room: keepView(room, seat, contracted) };
}

/** Abre os lances da semana. Multas primeiro, depois jogador a jogador; empate sai pela semente da sala. */
export function resolveMarket(start: Room, offers: readonly RoomOffer[]): { room: Room; offers: RoomOffer[] } {
  let room = start;
  const done = new Map(offers.map((o) => [o.id, o]));
  const now = () => [...done.values()];
  const settle = (o: RoomOffer, status: OfferStatus, note?: OfferRefusal) => done.set(o.id, { ...o, status, ...(note && { note }) });
  const open = offers.filter((o) => isOpen(o) && o.kind !== 'TROCA' && o.playerId);
  const order = (o: RoomOffer) => `${o.kind === 'MULTA' ? 0 : 1}-${o.playerId}`;
  for (const key of [...new Set(open.map(order))].sort()) {
    const group = open.filter((o) => order(o) === key);
    const id = group[0].playerId!;
    const view = viewOf(room, 0);
    const found = findPlayer({ ...view, academy: [] }, id);
    const nick = found?.player.nick ?? 'O jogador';
    const coin = worldRng(view, `lance-${id}`)() < 0.5 ? 1 : -1;
    const ranked = [...group].sort((a, b) => offerValueK(b) - offerValueK(a) || (a.seat - b.seat) * coin);
    let winner: RoomOffer | null = null;
    for (const offer of ranked) {
      if (winner) {
        settle(offer, 'PERDEU');
        room = tell(room, offer.seat, `${nick} escolheu o seu amigo`, `A proposta dele valia ${formatMoneyK(offerValueK(winner))}; a nossa, ${formatMoneyK(offerValueK(offer))}. O dinheiro reservado voltou ao caixa.`, id);
        continue;
      }
      const result = close(room, now(), offer);
      if ('refusal' in result) {
        settle(offer, 'CAIU', result.refusal);
        room = tell(room, offer.seat, `O negócio por ${nick} caiu`, result.refusal === 'SEGUROU' ? 'O seu amigo renovou com ele, e a multa ficou mais cara que a nossa proposta.' : 'As condições mudaram antes da virada. O dinheiro reservado voltou ao caixa.', id);
        continue;
      }
      winner = offer;
      settle(offer, 'VENCEU');
      room = tell(result.room, offer.seat, `${nick} é nosso`, `${offer.kind === 'LIVRE' ? 'Chega livre' : `Custou ${formatMoneyK(offer.terms.cashK)}`}, com salário de ${formatMoneyK(offer.terms.salaryK)} por mês.${group.length > 1 ? ' O seu amigo também queria.' : ''}`, id);
      if (offer.kind === 'MULTA') {
        room = tell(room, 1 - offer.seat, `Pagaram a multa de ${nick}`, `O seu amigo depositou ${formatMoneyK(offer.terms.cashK)} e levou o jogador.`, id);
        room = keepView(room, 1 - offer.seat, pushNews(viewOf(room, 1 - offer.seat), { category: 'Mercado', title: `${nick} sai pela multa`, body: `${formatMoneyK(offer.terms.cashK)} entram no caixa.` }));
      }
    }
  }
  return { room, offers: now() };
}

