// Mercado dos outros: quem precisa de quem, o rumor que nasce disso, o que cresce ou esfria no caminho e o negócio que fecha na semana marcada.
import { FREE_AGENT_CLUB_ID, marketSalaryK, regionOfNation } from '../../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { homeRegion, SEASON_WEEKS } from '../../../data/tournaments.ts';
import { WORLD_RUMORS } from '../../../data/worldNews.ts';
import type { Rng } from '../../../../engine/rng.ts';
import { formatMoneyK, hashSeed } from '../../career.ts';
import { publishArticle } from '../../hltv/hltvEngine.ts';
import { noteDown, smallClubs } from '../../hltv/shorts.ts';
import type { ShortCode } from '../../hltv/shorts.ts';
import { aboutPlayer, isStar, ratingOf, says, whoLine } from '../../hltv/tale.ts';
import type { HltvTrust, TaleCode, TaleWords } from '../../hltv/tale.ts';
import { absDay, DAYS_PER_WEEK, firstDayOf } from '../diary.ts';
import { transferAskK } from '../market.ts';
import { tellDeal } from '../news.ts';
import { absWeek, benchOf, book, getUserClub, lineupStrength, pushInbox, rungOf, startersOf, toFreeAgent, updateClub, weekOfYear, isHuman, worldRng } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { joinRival, moveToRival } from './deals.ts';
import { SHELF_PRICE, shelfOf } from './shelf.ts';
import { findPlayer, getDepth, hash01, inTalks, withDepth } from './state.ts';
import type { ColdCause, MarketMove, MoveReason, ShelfNote } from './types.ts';
import { isInCrisis, onLosingRun, payrollOf } from './valuation.ts';
import { closedDesks, deskLock, getMarketWindow } from './window.ts';
import type { MarketPhase } from './window.ts';

/** Negócios novos por semana: os certos e a chance de mais um. O corte do ranking apressa todo mundo. Um em cada quatro esfria antes de fechar. */
const RATE: Record<MarketPhase, [sure: number, extra: number]> = { ABERTA: [2, 0.7], RETA_FINAL: [3, 0.6], TRAVADA: [0, 0.6] };
/** Sem fechamento por três semanas, alguém se mexe de qualquer jeito. */
const QUIET_WEEKS = 3;
const MOVES_LIMIT = 40;
/** Quem acabou de chegar, comprado ou na troca, tem um tempo de casa: não vira alvo nem moeda de troca na semana seguinte. E quem ouviu um não espera o mesmo tempo para tentar o mesmo nome. */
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

/** Quanto entra em dinheiro e se o titular do comprador vai junto. null: o vendedor ficaria sem ninguém para a vaga. */
function termsOf(seller: RealClub, slot: RealPlayer, target: RealPlayer, factor: () => number): Pick<Lead, 'priceK' | 'back'> | null {
  const cover = benchOf(seller).some((p) => target.overall - p.overall <= MAX_LOSS);
  const back = target.isStarter && target.overall - slot.overall <= MAX_LOSS && !cover;
  if (target.isStarter && !cover && !back) return null;
  return { back, priceK: Math.max(10, Math.round(transferAskK(seller, target) * factor() - (back ? slot.buyoutK * 0.7 : 0))) };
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
    if (seller.id === buyer.id || isHuman(state, seller.id) || busy.has(seller.id)) continue;
    for (const target of seller.players) {
      if (target.loan || !fits(target)) continue;
      const shelf = shelfOf(state, target);
      const reason = sellReason(seller, buyer, target, phase, shelf);
      // Titular não desce muito de clube, a não ser que o dono precise do dinheiro ou já não conte com ele.
      if (!reason || (target.isStarter && reason !== 'CRISE' && !shelf && rungOf(buyer.vrsRank) - rungOf(seller.vrsRank) > 6)) continue;
      const terms = termsOf(seller, slot, target, () => (shelf ? SHELF_PRICE[shelf.reason] : reason === 'CRISE' ? 0.88 : 1) * (0.95 + rng() * 0.15));
      if (!terms || terms.priceK > buyer.balanceK * CASH_SHARE) continue;
      const bet = target.overall - slot.overall < MIN_GAIN;
      leads.push({ buyer, seller, slot, target, ...terms, reason: bet ? 'APOSTA' : reason, score: worth(target, seller.region) + (shelf ? SHELF_PULL : 0) });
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
  const rng = worldRng(state, topic);
  const { moves } = getDepth(state);
  const live = moves.filter((m) => m.status === 'RUMOR');
  const busy = new Set([...closed, ...live.flatMap((m) => [m.fromClubId, m.toClubId])]);
  const now = absWeek(state);
  const fresh = new Set(moves.filter((m) => m.status === 'FECHADO' && now - m.dueAbsWeek < SETTLE_WEEKS).flatMap((m) => (m.back ? [m.playerId, m.outId] : [m.playerId])));
  const wanted = new Set([...live.map((m) => m.playerId), ...fresh]);
  const refused = new Set(moves.filter((m) => m.cold && now - m.dueAbsWeek < SETTLE_WEEKS).map((m) => `${m.playerId}>${m.toClubId}`));
  const ranks = state.clubs.filter((c) => isHuman(state, c.id)).map((c) => c.vrsRank);
  const isWatched = (c: RealClub) => c.vrsRank <= WATCHED.top || ranks.some((rank) => Math.abs(c.vrsRank - rank) <= WATCHED.near);
  const hungry = state.clubs.filter((c) => !isHuman(state, c.id) && !busy.has(c.id) && !fresh.has(weakLink(c).id))
    .map((c) => ({ c, hunger: lineupStrength(c) - weakLink(c).overall + (onLosingRun(c) ? 4 : 0) + (isWatched(c) ? WATCHED.pull : 0) + rng() * 8 })).sort((a, b) => b.hunger - a.hunger);
  for (const { c } of hungry.slice(0, 12)) {
    const lead = leadsFor(state, c, busy, rng).find((l) => !wanted.has(l.target.id) && !refused.has(`${l.target.id}>${c.id}`) && l.score > MIN_GAIN);
    if (!lead) continue;
    const { buyer, seller, slot, target, priceK, back, reason } = lead;
    const move: MarketMove = {
      // Na sala cada mesa tem a sua numeração, e o mesmo negócio precisa do mesmo nome nas duas.
      id: state.humanClubIds ? `mov-s${now}-${topic}` : `mov-${state.nextSerial}`, playerId: target.id, playerNick: target.nick, fromClubId: seller?.id ?? FREE_AGENT_CLUB_ID, fromName: seller?.name ?? 'Agente livre',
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
    id: state.humanClubIds ? `mov-${state.userClubId}-${state.nextSerial}` : `mov-${state.nextSerial}`, playerId: player.id, playerNick: player.nick, fromClubId: seller.id, fromName: seller.name, toClubId: buyer.id, toName: buyer.name, priceK,
    outId: slot.id, outNick: slot.nick, back: player.isStarter && !benchOf(seller).some((p) => player.overall - p.overall <= MAX_LOSS), reason: 'REFORCO', openedAbsWeek: now, dueAbsWeek: now + 1, status: 'RUMOR',
    // Já pôs a proposta na mesa, e o portal contou: daqui para a frente é acertar ou perder para nós.
    firm: true, told: 2,
  };
  return withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { moves: [move, ...getDepth(state).moves].slice(0, MOVES_LIMIT) });
}

/**
 * Os boatos que já corriam antes da carreira e saem na primeira edição do portal. Daqui em diante andam, esfriam ou fecham como os outros, e
 * cada carreira tem o seu desfecho. Fica só na notícia o que envolve o nosso clube, porque ali quem decide é o técnico, e o que não melhoraria o comprador.
 */
export function openWorldRumors(state: FmCareerState): FmCareerState {
  const now = absWeek(state);
  const moves = WORLD_RUMORS.flatMap(({ playerId, from, to }, i): MarketMove[] => {
    const [seller, buyer] = [from, to].map((id) => state.clubs.find((c) => c.id === id));
    const target = seller?.players.find((p) => p.id === playerId);
    const slot = buyer && target && startersOf(buyer).find((p) => p.role === target.role);
    if (!seller || !buyer || !target || !slot || slot.overall > target.overall || isHuman(state, from) || isHuman(state, to)) return [];
    const terms = termsOf(seller, slot, target, () => 1);
    return terms ? [{
      id: `mov-${playerId}-${hashSeed(`${state.matchSalt ?? ''}-${state.humanClubIds ? 'mundo' : state.userClubId}-${playerId}`)}`, playerId, playerNick: target.nick, fromClubId: from, fromName: seller.name, toClubId: to, toName: buyer.name,
      ...terms, outId: slot.id, outNick: slot.nick, reason: 'DEGRAU', openedAbsWeek: now, dueAbsWeek: now + 1 + (i % 2), status: 'RUMOR', told: 1,
    }] : [];
  });
  return withDepth(state, { moves: [...moves, ...getDepth(state).moves] });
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
  return (player && isStar(player) ? 3 : 0) + (clubs.some((c) => c.vrsRank <= 10) ? 2 : 0) + (clubs.some((c) => c.id === state.nextOpponentId) ? 3 : 0)
    + (clubs.some((c) => Math.abs(c.vrsRank - user.vrsRank) <= 4) ? 1 : 0) + (clubs.some((c) => c.region === homeRegion(state)) ? 1 : 0);
}

const dateOf = (day: number) => {
  const week = Math.floor(day / DAYS_PER_WEEK);
  return { season: Math.floor(week / SEASON_WEEKS) + 1, week: (week % SEASON_WEEKS) + 1, day: day % DAYS_PER_WEEK };
};

/** Um capítulo do negócio, na data em que ele aconteceu. */
function tellMove(state: FmCareerState, move: MarketMove, at: number, trust: HltvTrust, code: TaleCode, say: string[], words: TaleWords): FmCareerState {
  const player = findPlayer(state, move.playerId)?.player;
  if (!player) return state;
  const free = move.fromClubId === FREE_AGENT_CLUB_ID;
  return { ...state, hltv: publishArticle(state.hltv, dateOf(at), {
    kind: 'MERCADO', weight: trust !== 'BOATO' && newsworthy(state, move) >= BIG_NEWS ? 2 : 1, trust, clubIds: free ? [move.toClubId] : [move.toClubId, move.fromClubId], star: { nick: move.playerNick, clubId: free ? null : move.fromClubId },
    fact: { kind: 'NEGOCIO', playerId: move.playerId, from: free ? null : move.fromClubId, to: move.toClubId, priceK: move.priceK, rumor: true },
    tale: { code, say, w: { ...aboutPlayer(player), to: move.toName, ...(!free && { from: move.fromName }), ...(move.priceK > 0 && { priceK: move.priceK }), ...words } },
  }) };
}

function tellRumor(state: FmCareerState, move: MarketMove, at: number): FmCareerState {
  const rankOf = (id: string) => state.clubs.find((c) => c.id === id)?.vrsRank ?? 0;
  const free = move.fromClubId === FREE_AGENT_CLUB_ID;
  const player = findPlayer(state, move.playerId)?.player;
  if (!player) return state;
  const months = player.contractMonths;
  const since = shelfOf(state, player)?.since;
  const reason = move.reason === 'FORA_DOS_PLANOS' && !since ? 'REFORCO' : move.reason;
  const lead = reason === 'FIM_CONTRATO' && months === 1 ? 'contratoUmMes' : `motivo${reason}`;
  const words: Record<MoveReason, TaleWords> = {
    REFORCO: { toRank: rankOf(move.toClubId) }, APOSTA: { toRank: rankOf(move.toClubId) }, CRISE: {}, FIM_CONTRATO: { months }, SEM_ESPACO: {}, FORA_DOS_PLANOS: since ? { since } : {}, LIVRE: {},
    DEGRAU: { toRank: rankOf(move.toClubId), fromRank: rankOf(move.fromClubId) },
  };
  return tellMove(state, move, at, 'BOATO', free ? 'BOATO_LIVRE' : 'BOATO', says([lead], [whoLine(player), !free && (move.back ? 'precoTroca' : 'preco')], ['semAcordo', !move.back && 'vagaEmRisco']), { out: move.outNick, ...words[reason] });
}

/** A semana em que assina. null: só na temporada que vem. */
const signingWeek = (move: MarketMove, at: number) => (move.dueAbsWeek > dateOf(at).season * SEASON_WEEKS ? null : { week: weekOfYear(move.dueAbsWeek) });
const tellFirm = (state: FmCareerState, move: MarketMove, at: number): FmCareerState => {
  const free = move.fromClubId === FREE_AGENT_CLUB_ID;
  const due = signingWeek(move, at);
  const lead = free ? (due ? 'assinaNaSemana' : 'assinaVirada') : due ? 'fechadoPor' : 'fechadoVirada';
  return tellMove(state, move, at, 'APURACAO', free ? 'ACERTO_LIVRE' : 'ACERTO', says([lead], [move.back ? 'inverso' : 'perdeVaga']), { out: move.outNick, ...due });
};

/** O reserva que assumiria a vaga dele. */
const coverOf = (seller: RealClub) => [...benchOf(seller)].sort((a, b) => b.overall - a.overall)[0] as RealPlayer | undefined;

function tellCold(state: FmCareerState, move: MarketMove, at: number, cause: ColdCause): FmCareerState {
  const [buyer, seller] = [move.toClubId, move.fromClubId].map((id) => state.clubs.find((c) => c.id === id)!);
  const player = findPlayer(state, move.playerId)!.player;
  const cover = coverOf(seller);
  const told = {
    CAIXA: { code: 'SEM_CAIXA', lead: 'pesaNoCaixa', words: { pct: Math.round((move.priceK / Math.max(1, buyer.balanceK)) * 100) } },
    // O rating dele só entra quando explica o não.
    SUBSTITUTO: { code: 'SEM_SUBSTITUTO', lead: !cover ? 'semReserva' : ratingOf(cover) < ratingOf(player) ? 'reservaAbaixo' : 'reservaAssume', words: cover ? { cover: cover.nick, coverRating: ratingOf(cover) } : {} },
    FICA: { code: 'FICA', lead: 'clubeAcima', words: { toRank: buyer.vrsRank, fromRank: seller.vrsRank } },
    INVERSO: { code: 'SEM_TROCA', lead: 'outRecusa', words: { out: move.outNick, toRank: buyer.vrsRank, fromRank: seller.vrsRank } },
  }[cause] as { code: TaleCode; lead: string; words: TaleWords };
  return tellMove(state, move, at, 'APURACAO', told.code, says([told.lead], [cause === 'CAIXA' ? 'segueEm' : 'estavaEm']), told.words);
}

/** O negócio certo que espera um campeonato acabar. */
function tellWait(state: FmCareerState, move: MarketMove): FmCareerState {
  const [playing, lock] = [move.toClubId, move.fromClubId, state.userClubId].flatMap((id) => {
    const found = deskLock(state, id, 0);
    return found ? [[state.clubs.find((c) => c.id === id)!, found] as const] : [];
  })[0] ?? [];
  const at = firstDayOf(absWeek(state));
  const due = signingWeek(move, at);
  return playing && lock ? tellMove(state, move, at, 'APURACAO', 'ESPERA', says(['aindaJoga', due ? 'novaData' : 'assinaVirada']), { club: playing.name, event: lock.name, ...due }) : state;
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

/** Negócio que corre nas curtas da semana: nenhum dos lados é dos que a capa acompanha, e o nome não puxa matéria sozinho. */
function isQuiet(state: FmCareerState, move: MarketMove, small: ReadonlySet<string>): boolean {
  const player = findPlayer(state, move.playerId)?.player;
  return small.has(move.toClubId) && (move.fromClubId === FREE_AGENT_CLUB_ID || small.has(move.fromClubId)) && !(player && isStar(player));
}

const SHORT_CODE = {
  CONVERSA: (move: MarketMove): ShortCode => (move.fromClubId === FREE_AGENT_CLUB_ID ? 'CONVERSA_LIVRE' : 'CONVERSA'),
  ESFRIOU: (): ShortCode => 'ESFRIOU',
  FECHOU: (move: MarketMove): ShortCode => (move.fromClubId === FREE_AGENT_CLUB_ID ? 'LIVRE' : move.priceK > 0 ? 'TROCA' : 'TROCA_SECA'),
};
/** O mesmo capítulo em uma linha das curtas. */
function noteMove(state: FmCareerState, move: MarketMove, at: number, news: keyof typeof SHORT_CODE): FmCareerState {
  const player = findPlayer(state, move.playerId)?.player;
  if (!player) return state;
  const free = move.fromClubId === FREE_AGENT_CLUB_ID;
  const closed = news === 'FECHOU';
  // Nem todo reforço chega titular.
  const spot = closed && player.isStarter;
  return { ...state, hltv: noteDown(state.hltv, [{
    code: SHORT_CODE[news](move), at, clubIds: free ? [move.toClubId] : closed ? [move.toClubId, move.fromClubId] : [move.fromClubId, move.toClubId], playerId: player.id, ...(spot && { plus: move.back ? 'inverso' : 'perdeVaga' }),
    w: { nick: player.nick, to: move.toName, ...(!free && { from: move.fromName }), ...(closed && move.priceK > 0 && { priceK: move.priceK }), ...(spot && { out: move.outNick }) },
  }]) };
}

/** O negócio sai. Quem um clube pequeno solta para abrir lugar no elenco vai para as curtas. */
function closeAndNote(state: FmCareerState, move: MarketMove, small: ReadonlySet<string>): FmCareerState {
  const next = closeMove(state, move);
  const cut = small.has(move.toClubId) && next.freeAgents.find((p) => !state.freeAgents.some((f) => f.id === p.id));
  return !cut ? next : { ...next, hltv: noteDown(next.hltv, [{
    code: 'DISPENSA', at: firstDayOf(absWeek(state)), clubIds: [move.toClubId], playerId: cut.id, w: { nick: cut.nick, club: move.toName, rating: ratingOf(cut) },
  }]) };
}

const TOP_STORIES = 2;
const topStories = (state: FmCareerState, moves: MarketMove[], floor: number, limit = TOP_STORIES) => moves.map((m) => ({ m, w: newsworthy(state, m) })).filter((x) => x.w >= floor)
  .sort((a, b) => b.w - a.w).slice(0, limit).map((x) => x.m);

// ─── O que anda e o que esfria ───────────────────────────────────────────────

/** A partir desta parte do caixa, o preço faz o comprador pensar duas vezes. */
const HEAVY_SHARE = 0.35;
/** Reserva tantos pontos abaixo do titular não segura a vaga. */
const THIN_COVER = 5;
/** Quem vai no caminho inverso pensa duas vezes quando desce tantas posições. */
const STEP_DOWN = 6;
/** Chance de parar quando existe um motivo de verdade para isso. Sem motivo, o negócio anda. Quem perdeu a vaga costuma aceitar a troca. */
const COLD_CHANCE: Record<ColdCause, number> = { CAIXA: 0.5, SUBSTITUTO: 0.5, FICA: 0.5, INVERSO: 0.3 };

/** O que pararia este negócio hoje. Quem está sem clube não depende de ninguém. */
function doubtOf(state: FmCareerState, move: MarketMove): ColdCause | null {
  const player = findPlayer(state, move.playerId)?.player;
  const [buyer, seller] = [move.toClubId, move.fromClubId].map((id) => state.clubs.find((c) => c.id === id));
  if (!player || !buyer || !seller) return null;
  // Quem o clube já deixou de lado não tem por que ficar, e ninguém espera substituto para soltar.
  const unwanted = move.reason === 'FORA_DOS_PLANOS';
  if (player.isStarter && !unwanted && move.reason !== 'CRISE' && rungOf(seller.vrsRank) < rungOf(buyer.vrsRank)) return 'FICA';
  if (move.priceK > buyer.balanceK * HEAVY_SHARE) return 'CAIXA';
  if (move.back && rungOf(seller.vrsRank) - rungOf(buyer.vrsRank) >= STEP_DOWN) return 'INVERSO';
  return player.isStarter && !unwanted && !move.back && player.overall - (coverOf(seller)?.overall ?? 0) >= THIN_COVER ? 'SUBSTITUTO' : null;
}

/** O dia em que o boato chega ao portal, de segunda a quarta, e o dia em que se sabe se o negócio anda. Saem do id: o mesmo save conta sempre igual. */
function chapterDays(move: MarketMove): { rumor: number; check: number } {
  const last = firstDayOf(move.dueAbsWeek) - 1;
  const rumor = Math.min(last, firstDayOf(move.openedAbsWeek) + Math.floor(hash01(`${move.id}-boato`) * 3));
  const from = Math.min(last, rumor + 2);
  return { rumor, check: Math.min(last, from + Math.floor(hash01(`${move.id}-apuracao`) * (last - from + 1))) };
}

/** Save antigo: o boato saiu quando o negócio abriu, sem deixar marca nele. */
const isFollowed = (state: FmCareerState, move: MarketMove) => move.told !== undefined
  || state.hltv.articles.some((a) => a.fact?.kind === 'NEGOCIO' && a.fact.rumor && a.fact.playerId === move.playerId && a.fact.to === move.toClubId && (a.season - 1) * SEASON_WEEKS + a.week >= move.openedAbsWeek);

/** Os boatos que saem e os negócios que andam ou esfriam até hoje, na ordem em que aconteceram. Quem pula dias acerta a conta na segunda. */
export function advanceRumors(state: FmCareerState, today = absDay(state)): FmCareerState {
  const steps = getDepth(state).moves.filter((m) => m.status === 'RUMOR').flatMap((m) => {
    const { rumor, check } = chapterDays(m);
    return [...(m.told === 0 && rumor <= today ? [{ id: m.id, at: rumor, check: false }] : []), ...(!m.firm && check <= today ? [{ id: m.id, at: check, check: true }] : [])];
  }).sort((a, b) => a.at - b.at);
  return steps.reduce((s, { id, at, check }) => {
    const move = getDepth(s).moves.find((m) => m.id === id)!;
    if (!moveStands(s, move)) return s;
    const press = isFollowed(s, move);
    if (!check) return (move.quiet ? noteMove(setMove(s, id, { told: 1 }), move, at, 'CONVERSA') : tellRumor(setMove(s, id, { told: 1 }), move, at));
    const reason = doubtOf(s, move);
    const doubt = reason && hash01(`${move.id}-${move.playerId}-esfria`) < COLD_CHANCE[reason] ? reason : null;
    const next = setMove(s, id, { ...(doubt ? { status: 'MELOU', cold: doubt, dueAbsWeek: Math.floor(at / DAYS_PER_WEEK) + 1 } : { firm: true }), ...(press && { told: 2 }) });
    // Nas curtas, o acerto espera a assinatura.
    if (move.quiet) return doubt ? noteMove(next, move, at, 'ESFRIOU') : next;
    return !press ? next : doubt ? tellCold(next, move, at, doubt) : tellFirm(next, move, at);
  }, state);
}

/** Abertura da semana: fecha o que venceu, deixa os clubes se procurarem e manda para a imprensa o que interessa. */
export function advanceMarket(before: FmCareerState): FmCareerState {
  const now = absWeek(before);
  const state = advanceRumors(before, firstDayOf(now) - 1);
  // A semana já virou, e o dia ainda é o de ontem: a pergunta é sobre a segunda.
  const closed = closedDesks(state, 0);
  const talking = deskLock(state, undefined, 0) ? inTalks(state) : null;
  // O negócio espera quem está em campo. E ninguém leva o jogador com quem conversamos enquanto a nossa mesa está fechada.
  const waits = (m: MarketMove) => closed.has(m.fromClubId) || closed.has(m.toClubId) || !!talking?.has(m.playerId);
  const ripe = getDepth(state).moves.filter((m) => m.status === 'RUMOR' && m.dueAbsWeek <= now);
  const due = ripe.filter((m) => !waits(m));
  const small = smallClubs(state.clubs, state.userClubId);
  let next = due.reduce((s, m) => closeAndNote(s, m, small), ripe.filter(waits).reduce((s, m) => {
    const later = { ...m, dueAbsWeek: now + 1, ...(m.told === 2 && { told: 3 }) };
    return m.told === 2 && !m.quiet ? tellWait(setMove(s, m.id, later), later) : setMove(s, m.id, later);
  }, state));
  const done = getDepth(next).moves.filter((m) => m.status === 'FECHADO' && due.some((d) => d.id === m.id));
  const [sure, extra] = RATE[getMarketWindow(next.week).phase];
  const quiet = !getDepth(next).moves.some((m) => (m.status === 'FECHADO' && m.dueAbsWeek > now - QUIET_WEEKS) || m.status === 'RUMOR');
  const count = Math.max(quiet ? 1 : 0, sure + Number(worldRng(next, 'mercado')() < extra));
  const known = new Set(getDepth(next).moves.map((m) => m.id));
  for (let i = 0; i < count; i++) next = openMove(next, `mercado-${i}`, closed);
  const fresh = getDepth(next).moves.filter((m) => !known.has(m.id));
  const minor = fresh.filter((m) => isQuiet(next, m, small));
  for (const m of minor) next = setMove(next, m.id, { told: 0, quiet: true });
  for (const m of topStories(next, fresh.filter((m) => !minor.includes(m)), 2)) next = setMove(next, m.id, { told: 0 });
  // História que começou no portal termina nele. O resto entra se couber, e o que não coube e tem clube pequeno sai nas curtas.
  const promised = done.filter((m) => !m.quiet && isFollowed(next, m));
  const loud = [...promised, ...topStories(next, done.filter((m) => !m.quiet && !promised.includes(m)), 1, Math.max(0, TOP_STORIES - promised.length))];
  for (const m of loud) next = publishClosing(next, m);
  for (const m of done.filter((d) => !loud.includes(d) && (d.quiet || small.has(d.toClubId) || small.has(d.fromClubId)))) next = noteMove(next, m, firstDayOf(now), 'FECHOU');
  return next;
}

export const activeRumors = (state: FmCareerState): MarketMove[] => getDepth(state).moves.filter((m) => m.status === 'RUMOR' && moveStands(state, m));
export const rumorFor = (state: FmCareerState, playerId: string): MarketMove | undefined => activeRumors(state).find((m) => m.playerId === playerId);
