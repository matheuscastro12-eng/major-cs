// Mercado dos outros: quem precisa de quem, o rumor que nasce disso e o negócio que fecha na semana marcada.
import { FREE_AGENT_CLUB_ID, marketSalaryK, regionOfNation } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import type { Rng } from '../../../../engine/rng.ts';
import { formatMoneyK } from '../../career.ts';
import { publishArticle } from '../../hltv/hltvEngine.ts';
import { playerFacts } from '../../hltv/newsroom.ts';
import { transferAskK } from '../market.ts';
import { tellDeal } from '../news.ts';
import { absWeek, benchOf, book, getUserClub, lineupStrength, pushInbox, rngFor, rungOf, startersOf, toFreeAgent, updateClub } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { joinRival, moveToRival } from './deals.ts';
import { SHELF_PRICE, shelfOf } from './shelf.ts';
import { findPlayer, getDepth, inTalks, withDepth } from './state.ts';
import type { MarketMove, MoveReason, ShelfNote } from './types.ts';
import { isInCrisis, onLosingRun, payrollOf } from './valuation.ts';
import { closedDesks, deskLock, getMarketWindow } from './window.ts';
import type { MarketPhase } from './window.ts';

/** Negócios novos por semana: um certo e a chance de mais um. O corte do ranking apressa todo mundo. */
const RATE: Record<MarketPhase, [sure: number, extra: number]> = { ABERTA: [1, 0.6], RETA_FINAL: [2, 0.8], TRAVADA: [0, 0.5] };
/** Sem fechamento por três semanas, alguém se mexe de qualquer jeito. */
const QUIET_WEEKS = 3;
const MOVES_LIMIT = 40;
/** Quem acabou de chegar tem um tempo de casa: não vira moeda de troca nem alvo na semana seguinte. */
const SETTLE_WEEKS = 8;
const RIVAL_ROSTER = 6;
const FREE_LIMIT = 40;
/** Parte do caixa que um clube põe num nome só. */
const CASH_SHARE = 0.55;
const PAYROLL_SHARE = 0.95;
const MIN_GAIN = 2;
const MAX_GAIN = 9;
/** Quanto a vaga aberta pode cair de nível antes de o vendedor dizer não. */
const MAX_LOSS = 9;
/** Nome que o dono já ofereceu passa na frente de quem ainda precisa ser convencido. */
const SHELF_PULL = 4;

interface Lead extends Pick<MarketMove, 'reason' | 'priceK' | 'back'> { buyer: RealClub; seller: RealClub | null; slot: RealPlayer; target: RealPlayer; score: number }

/** O titular que o clube trocaria primeiro. Veterano conta como mais fraco do que é. */
export const weakLink = (club: RealClub): RealPlayer =>
  [...startersOf(club)].sort((a, b) => a.overall - Math.max(0, a.age - 29) - (b.overall - Math.max(0, b.age - 29)) || (a.id < b.id ? -1 : 1))[0];

/** Por que esse jogador sairia agora. null = o clube não vende. */
function sellReason(seller: RealClub, buyer: RealClub, target: RealPlayer, phase: MarketPhase, shelf: ShelfNote | null): MoveReason | null {
  if (!target.isStarter) return shelf ? 'FORA_DOS_PLANOS' : 'SEM_ESPACO';
  if (phase === 'TRAVADA') return null;
  if (shelf) return 'FORA_DOS_PLANOS';
  if (target.contractMonths <= 6) return 'FIM_CONTRATO';
  if (isInCrisis(seller)) return 'CRISE';
  return rungOf(seller.vrsRank) - rungOf(buyer.vrsRank) >= 8 ? 'DEGRAU' : null;
}

/** Os negócios que fazem sentido para um comprador, do melhor ao pior. */
function leadsFor(state: FmCareerState, buyer: RealClub, busy: Set<string>, rng: Rng): Lead[] {
  const { phase } = getMarketWindow(state.week);
  const slot = weakLink(buyer);
  const room = buyer.monthlySponsorK * PAYROLL_SHARE - payrollOf(buyer) + slot.salaryK;
  const fits = (p: RealPlayer) => {
    const gain = p.overall - slot.overall;
    const bet = p.age <= 20 && p.potential >= 86 && gain >= -1;
    return p.role === slot.role && gain <= MAX_GAIN && (gain >= MIN_GAIN || bet) && marketSalaryK(p.overall) <= room;
  };
  const worth = (p: RealPlayer, region: string) => p.overall - slot.overall + Math.max(0, p.potential - p.overall) * 0.25
    - (region === buyer.region ? 0 : 5) - (p.age >= 30 ? 2 : 0) + rng() * 4;
  const leads: Lead[] = [];
  for (const seller of state.clubs) {
    if (seller.id === buyer.id || seller.id === state.userClubId || busy.has(seller.id)) continue;
    for (const target of seller.players) {
      if (target.loan || !fits(target)) continue;
      const shelf = shelfOf(state, target);
      const reason = sellReason(seller, buyer, target, phase, shelf);
      // Titular não desce muito de clube, a não ser que o dono precise do dinheiro ou já não conte com ele.
      if (!reason || (target.isStarter && reason !== 'CRISE' && !shelf && rungOf(buyer.vrsRank) - rungOf(seller.vrsRank) > 6)) continue;
      const cover = benchOf(seller).some((p) => target.overall - p.overall <= MAX_LOSS);
      const back = target.isStarter && target.overall - slot.overall <= MAX_LOSS && !cover;
      if (target.isStarter && !cover && !back) continue;
      const askK = transferAskK(seller, target) * (shelf ? SHELF_PRICE[shelf.reason] : reason === 'CRISE' ? 0.88 : 1) * (0.95 + rng() * 0.15) - (back ? slot.buyoutK * 0.7 : 0);
      const priceK = Math.max(10, Math.round(askK));
      if (priceK > buyer.balanceK * CASH_SHARE) continue;
      const bet = target.overall - slot.overall < MIN_GAIN;
      leads.push({ buyer, seller, slot, target, priceK, back, reason: bet ? 'APOSTA' : reason, score: worth(target, seller.region) + (shelf ? SHELF_PULL : 0) });
    }
  }
  for (const target of state.freeAgents) {
    if (fits(target)) leads.push({ buyer, seller: null, slot, target, priceK: 0, back: false, reason: 'LIVRE', score: worth(target, regionOfNation(target.nationality)) + 1 });
  }
  return leads.sort((a, b) => b.score - a.score || (a.target.id < b.target.id ? -1 : 1));
}

/** Dois terços do circuito são clubes pequenos. Quem a imprensa acompanha, e quem está perto do clube no ranking, se mexe primeiro. */
const WATCHED = { top: 50, near: 12, pull: 6 };
/** Abre um rumor: o clube com mais fome no sorteio vai atrás do melhor negócio que cabe no bolso. Quem segue vivo num evento fica de fora. */
function openMove(state: FmCareerState, topic: string, closed: Set<string>): FmCareerState {
  const rng = rngFor(state, topic);
  const { moves } = getDepth(state);
  const live = moves.filter((m) => m.status === 'RUMOR');
  const busy = new Set([...closed, ...live.flatMap((m) => [m.fromClubId, m.toClubId])]);
  const now = absWeek(state);
  const fresh = new Set(moves.filter((m) => m.status === 'FECHADO' && now - m.dueAbsWeek < SETTLE_WEEKS).map((m) => m.playerId));
  const wanted = new Set([...live.map((m) => m.playerId), ...fresh]);
  const { vrsRank } = getUserClub(state);
  const isWatched = (c: RealClub) => c.vrsRank <= WATCHED.top || Math.abs(c.vrsRank - vrsRank) <= WATCHED.near;
  const hungry = state.clubs.filter((c) => c.id !== state.userClubId && !busy.has(c.id) && !fresh.has(weakLink(c).id))
    .map((c) => ({ c, hunger: lineupStrength(c) - weakLink(c).overall + (onLosingRun(c) ? 4 : 0) + (isWatched(c) ? WATCHED.pull : 0) + rng() * 8 })).sort((a, b) => b.hunger - a.hunger);
  for (const { c } of hungry.slice(0, 12)) {
    const lead = leadsFor(state, c, busy, rng).find((l) => !wanted.has(l.target.id) && l.score > MIN_GAIN);
    if (!lead) continue;
    const { buyer, seller, slot, target, priceK, back, reason } = lead;
    const move: MarketMove = {
      id: `mov-${state.nextSerial}`, playerId: target.id, playerNick: target.nick, fromClubId: seller?.id ?? FREE_AGENT_CLUB_ID, fromName: seller?.name ?? 'Agente livre',
      toClubId: buyer.id, toName: buyer.name, priceK, outId: slot.id, outNick: slot.nick, back, reason,
      openedAbsWeek: now, dueAbsWeek: now + (getMarketWindow(state.week).phase === 'RETA_FINAL' || rng() < 0.5 ? 1 : 2), status: 'RUMOR',
    };
    return withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { moves: [move, ...moves].slice(0, MOVES_LIMIT) });
  }
  return state;
}

/** Um clube entra na briga por um jogador que já está sendo negociado: o mesmo rumor dos outros, com data para fechar. */
export function openRivalMove(state: FmCareerState, player: RealPlayer, buyer: RealClub, priceK: number): FmCareerState {
  const seller = state.clubs.find((c) => c.id === player.clubId);
  const slot = startersOf(buyer).find((p) => p.role === player.role) ?? weakLink(buyer);
  if (!seller || rumorFor(state, player.id)) return state;
  const now = absWeek(state);
  const move: MarketMove = {
    id: `mov-${state.nextSerial}`, playerId: player.id, playerNick: player.nick, fromClubId: seller.id, fromName: seller.name, toClubId: buyer.id, toName: buyer.name, priceK,
    outId: slot.id, outNick: slot.nick, back: player.isStarter && !benchOf(seller).some((p) => player.overall - p.overall <= MAX_LOSS), reason: 'REFORCO', openedAbsWeek: now, dueAbsWeek: now + 1, status: 'RUMOR',
  };
  return withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { moves: [move, ...getDepth(state).moves].slice(0, MOVES_LIMIT) });
}

export const setMove = (state: FmCareerState, id: string, change: Partial<MarketMove>): FmCareerState =>
  withDepth(state, { moves: getDepth(state).moves.map((m) => (m.id === id ? { ...m, ...change } : m)) });

/** Clube com gente demais libera o reserva mais fraco. */
function trimRoster(state: FmCareerState, clubId: string, keepId: string): FmCareerState {
  const club = state.clubs.find((c) => c.id === clubId)!;
  if (club.players.length <= RIVAL_ROSTER) return state;
  const busy = inTalks(state);
  const out = benchOf(club).filter((p) => p.id !== keepId && !p.loan && !busy.has(p.id)).sort((a, b) => a.overall + a.potential - b.overall - b.potential)[0];
  if (!out) return state;
  const freeAgents = [...state.freeAgents, toFreeAgent(out)];
  // O circuito não segura todo mundo: passou do limite, o mais fraco e mais velho para de aparecer.
  const gone = freeAgents.length > FREE_LIMIT
    ? freeAgents.filter((p) => !busy.has(p.id)).sort((a, b) => a.overall + a.potential - a.age - (b.overall + b.potential - b.age))[0]?.id : null;
  return {
    ...updateClub(state, clubId, (c) => ({ ...c, players: c.players.filter((p) => p.id !== out.id) })), freeAgents: freeAgents.filter((p) => p.id !== gone),
  };
}

/** O jogador, o comprador e o dinheiro ainda estão no lugar? */
export function moveStands(state: FmCareerState, move: MarketMove): boolean {
  const found = findPlayer(state, move.playerId);
  const buyer = state.clubs.find((c) => c.id === move.toClubId);
  return !!found && !found.player.loan && (found.club?.id ?? FREE_AGENT_CLUB_ID) === move.fromClubId && !!buyer && buyer.balanceK >= move.priceK
    && buyer.players.some((p) => p.id === move.outId);
}

/** Clube que revende alguém que foi nosso: a parte combinada na venda entra no caixa. */
function collectShare(state: FmCareerState, move: MarketMove): FmCareerState {
  const { [move.playerId]: share, ...soldShares } = getDepth(state).soldShares;
  if (!share) return state;
  const amountK = Math.round((move.priceK * share.pct) / 100);
  const paid = book(updateClub(withDepth(state, { soldShares }), move.fromClubId, (c) => ({ ...c, balanceK: c.balanceK - amountK })), `Parte da revenda: ${share.playerNick}`, amountK, 'TRANSFERENCIA');
  return pushInbox(paid, {
    from: 'DIRETORIA', senderName: 'Conselho do clube', subject: `${share.playerNick} rendeu de novo`, link: 'FINANCAS', choices: [],
    body: `${move.toName} pagou ${formatMoneyK(move.priceK)} por ${share.playerNick}. Os ${share.pct}% que guardamos na venda trouxeram ${formatMoneyK(amountK)}.`,
  });
}

/** O negócio sai: paga, assina e, na troca, manda o titular que perdeu a vaga para o outro lado. */
export function closeMove(state: FmCareerState, move: MarketMove): FmCareerState {
  const found = findPlayer(state, move.playerId);
  if (!moveStands(state, move) || !found) {
    return setMove(state, move.id, { status: found?.club?.id === state.userClubId ? 'NOSSO' : 'MELOU' });
  }
  const { player } = found;
  const signed: RealPlayer = { ...player, salaryK: Math.max(player.salaryK, marketSalaryK(player.overall)), morale: Math.max(70, player.morale) };
  const back = move.back ? state.clubs.find((c) => c.id === move.toClubId)!.players.find((p) => p.id === move.outId) : undefined;
  const moved = found.club ? collectShare(moveToRival(state, signed, move.toClubId, move.priceK, back, 0, move.outId), move)
    : joinRival({ ...state, freeAgents: state.freeAgents.filter((p) => p.id !== player.id) }, signed, move.toClubId, `m${move.id}`, move.outId);
  return setMove(trimRoster(moved, move.toClubId, player.id), move.id, { status: 'FECHADO', dueAbsWeek: absWeek(state) });
}

// ─── Cobertura ───────────────────────────────────────────────────────────────

/** O quanto a notícia interessa a quem comanda este clube. */
function newsworthy(state: FmCareerState, move: MarketMove): number {
  const user = getUserClub(state);
  const player = findPlayer(state, move.playerId)?.player;
  const clubs = state.clubs.filter((c) => c.id === move.fromClubId || c.id === move.toClubId);
  return (player && player.overall >= 84 ? 3 : 0) + (clubs.some((c) => c.vrsRank <= 10) ? 2 : 0) + (clubs.some((c) => c.id === state.nextOpponentId) ? 3 : 0)
    + (clubs.some((c) => Math.abs(c.vrsRank - user.vrsRank) <= 4) ? 1 : 0) + (clubs.some((c) => c.region === user.region) ? 1 : 0);
}

const RUMOR_LEAD: Record<MoveReason, (m: MarketMove) => string> = {
  REFORCO: (m) => `${m.toName} quer trocar ${m.outNick}.`,
  APOSTA: (m) => `${m.toName} aposta no teto dele.`,
  CRISE: (m) => `${m.fromName} precisa de caixa e ouve propostas.`,
  FIM_CONTRATO: (m) => `O contrato com ${m.fromName} está no fim.`,
  SEM_ESPACO: (m) => `É reserva em ${m.fromName} e quer jogar.`,
  DEGRAU: (m) => `${m.toName} está bem acima de ${m.fromName} no ranking.`,
  LIVRE: () => 'Está sem clube e pode assinar a qualquer momento.',
  FORA_DOS_PLANOS: (m) => `${m.fromName} já avisou que ouve propostas.`,
};

function publishRumor(state: FmCareerState, move: MarketMove): FmCareerState {
  const player = findPlayer(state, move.playerId)?.player;
  const free = move.fromClubId === FREE_AGENT_CLUB_ID;
  // O diário ainda está no domingo: isto é notícia de segunda.
  return { ...state, hltv: publishArticle(state.hltv, { season: state.season, week: state.week, day: 0 }, {
    kind: 'MERCADO', weight: 1, clubIds: free ? [move.toClubId] : [move.toClubId, move.fromClubId], star: { nick: move.playerNick, clubId: free ? null : move.fromClubId },
    fact: { kind: 'NEGOCIO', playerId: move.playerId, from: free ? null : move.fromClubId, to: move.toClubId, priceK: move.priceK, rumor: true },
    headline: `${move.toName} quer ${move.playerNick}, ${free ? 'que está sem clube' : `de ${move.fromName}`}`, others: [`Rumor: ${move.playerNick} na mira de ${move.toName}`],
    lead: RUMOR_LEAD[move.reason](move),
    paragraphs: player ? [`${playerFacts(player)}${free ? '' : ` A conversa gira em torno de ${formatMoneyK(move.priceK)}.`}`] : [],
  }) };
}

/** A partir daqui o negócio dos outros disputa a manchete: estrela ou clube do topo, com alguém que nos interessa. */
const BIG_NEWS = 5;

function publishClosing(state: FmCareerState, move: MarketMove): FmCareerState {
  const player = findPlayer(state, move.playerId)?.player;
  if (!player) return state;
  return tellDeal(state, {
    player, from: move.fromClubId === FREE_AGENT_CLUB_ID ? null : { id: move.fromClubId, name: move.fromName }, to: { id: move.toClubId, name: move.toName }, priceK: move.priceK,
    weight: newsworthy(state, move) >= BIG_NEWS ? 3 : 2, day: 0,
    // Nem todo reforço chega titular.
    ...(player.isStarter && { out: { nick: move.outNick, back: move.back } }),
  });
}

const TOP_STORIES = 2;
const topStories = (state: FmCareerState, moves: MarketMove[], floor: number) => moves.map((m) => ({ m, w: newsworthy(state, m) })).filter((x) => x.w >= floor)
  .sort((a, b) => b.w - a.w).slice(0, TOP_STORIES).map((x) => x.m);

/** Abertura da semana: fecha o que venceu, deixa os clubes se procurarem e manda para a imprensa o que interessa. */
export function advanceMarket(state: FmCareerState): FmCareerState {
  const now = absWeek(state);
  // A semana já virou, e o dia ainda é o de ontem: a pergunta é sobre a segunda.
  const closed = closedDesks(state, 0);
  const talking = deskLock(state, undefined, 0) ? inTalks(state) : null;
  // O negócio espera quem está em campo. E ninguém leva o jogador com quem conversamos enquanto a nossa mesa está fechada.
  const waits = (m: MarketMove) => closed.has(m.fromClubId) || closed.has(m.toClubId) || !!talking?.has(m.playerId);
  const ripe = getDepth(state).moves.filter((m) => m.status === 'RUMOR' && m.dueAbsWeek <= now);
  const due = ripe.filter((m) => !waits(m));
  let next = due.reduce(closeMove, ripe.filter(waits).reduce((s, m) => setMove(s, m.id, { dueAbsWeek: now + 1 }), state));
  const done = getDepth(next).moves.filter((m) => m.status === 'FECHADO' && due.some((d) => d.id === m.id));
  const [sure, extra] = RATE[getMarketWindow(next.week).phase];
  const quiet = !getDepth(next).moves.some((m) => (m.status === 'FECHADO' && m.dueAbsWeek > now - QUIET_WEEKS) || m.status === 'RUMOR');
  const count = Math.max(quiet ? 1 : 0, sure + Number(rngFor(next, 'mercado')() < extra));
  const known = new Set(getDepth(next).moves.map((m) => m.id));
  for (let i = 0; i < count; i++) next = openMove(next, `mercado-${i}`, closed);
  const fresh = getDepth(next).moves.filter((m) => !known.has(m.id));
  for (const m of topStories(next, fresh, 2)) next = publishRumor(next, m);
  for (const m of topStories(next, done, 1)) next = publishClosing(next, m);
  return next;
}

export const activeRumors = (state: FmCareerState): MarketMove[] => getDepth(state).moves.filter((m) => m.status === 'RUMOR' && moveStands(state, m));
export const rumorFor = (state: FmCareerState, playerId: string): MarketMove | undefined => activeRumors(state).find((m) => m.playerId === playerId);
