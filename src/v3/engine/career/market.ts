// Contratos, transferências, comissão e base.
import { academySize } from './academy/desk.ts';
import { MAX_ACADEMY, noteGrad } from './academy/trade.ts';
import { ACADEMY_PROSPECTS_POOL, marketBuyoutK, marketSalaryK, worthK } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import { clamp, formatMoneyK } from '../career.ts';
import {
  benchOf, book, brokenPromises, ensureFiveStarters, getUserClub, hiredStaffLevel, MAX_ROSTER, pushInbox, pushNews, rngFor, rungOf, shiftChemistry,
  staffLevel, startersOf, syncFinances, updateClub, updateUserPlayers, absWeek, mean, weekOfYear,
} from './shared.ts';
import { homeRegion } from '../../data/tournaments.ts';
import { isAway } from './base/rules.ts';
import { askShift, shiftStarterBonds } from './story/effects.ts';
import { getDepth, withDepth } from './depth/state.ts';
import { REACH, shelfOf } from './depth/shelf.ts';
import { deskLock, needsCover, talkLock } from './depth/window.ts';
import { CLOSING_DAY } from './diary.ts';
import { rereadDemo } from './demo.ts';
import { tellSigning } from './news.ts';
import { syncRebuild } from './rebuild/rebuild.ts';
import { rebuildReach } from './rebuild/will.ts';
import type {
  FmCareerState, InboxChoice, ScoutingMission, ScoutOrder, StaffAttributes, StaffMember, StaffRole, TransferNegotiation, TransferOffer,
} from './types.ts';

export const LOAN_WEEKS = 13;
const MIN_CONTRACT_MONTHS = 6;
const MAX_CONTRACT_MONTHS = 36;

const validContract = (salaryK: number, months: number) => Number.isFinite(salaryK) && salaryK > 0
  && Number.isInteger(months) && months >= MIN_CONTRACT_MONTHS && months <= MAX_CONTRACT_MONTHS;

const LOANED_MESSAGE = 'Jogador emprestado não pode ser negociado.';
const FROZEN_MESSAGE = 'O conselho congelou o mercado até o fim do ultimato.';

type Answer = Pick<TransferNegotiation, 'kind' | 'status' | 'offeredK' | 'counterK' | 'message'>;

/** Toda proposta válida vira um registro em negotiations[0], com a resposta e o motivo. Reforço fechado sai no portal. */
export function recordNegotiation(state: FmCareerState, player: RealPlayer, club: { id: string; name: string }, answer: Answer): FmCareerState {
  const negotiation: TransferNegotiation = {
    id: `neg-${state.nextSerial}`, season: state.season, week: state.week,
    playerId: player.id, playerNick: player.nick, clubId: club.id, clubName: club.name, ...answer,
  };
  const next = { ...state, nextSerial: state.nextSerial + 1, negotiations: [negotiation, ...state.negotiations].slice(0, 40) };
  return answer.status === 'ACEITA' && answer.kind !== 'RENOVACAO' ? tellSigning(next, player, club, answer.kind, answer.offeredK) : next;
}

// ─── Contratos ───────────────────────────────────────────────────────────────

/** Salário que o jogador pede para renovar. Moral baixa, potencial alto e contrato curto encarecem. */
export function renewalAskK(player: RealPlayer, months: number, broken = 0): number {
  const factor = (1 + (75 - player.morale) * 0.006) * (1 + (player.potential - player.overall) * 0.012) * (months < 12 ? 1.1 : 1);
  const askK = Math.max(1, Math.round(marketSalaryK(player.overall) * factor));
  return Math.ceil(askK * (1 + Math.min(broken, 3) * 0.08));
}

/** O mesmo pedido, com o que há entre ele e o técnico: relação, promessas quebradas e o que as histórias deixaram. */
export const renewalAskFor = (state: FmCareerState, player: RealPlayer, months: number): number =>
  Math.max(1, Math.ceil(renewalAskK(player, months, brokenPromises(state, player.id)) * (1 + askShift(state, player.id))));

/**
 * Aceita no pedido, contrapropõe a partir de 80% e recusa abaixo disso, com queda de moral. clauseValueK é quanto as
 * cláusulas valem por mês para o jogador: entra na conta dele, não no salário.
 */
export function negotiateContractRenewal(
  state: FmCareerState, playerId: string, offeredSalaryK: number, months: number, clauseValueK = 0,
): FmCareerState {
  const club = getUserClub(state);
  const player = club.players.find((p) => p.id === playerId);
  if (!player || player.loan || !validContract(offeredSalaryK, months) || deskLock(state)) return state;
  const askK = Math.max(1, renewalAskFor(state, player, months) - clauseValueK);
  const answer = (status: Answer['status'], counterK: number | null, message: string): Answer =>
    ({ kind: 'RENOVACAO', status, offeredK: offeredSalaryK, counterK, message });
  if (offeredSalaryK >= askK) {
    const next = updateUserPlayers(state, (p) => (p.id === player.id ? {
      ...p, salaryK: offeredSalaryK, contractMonths: months, morale: clamp(p.morale + 6, 0, 100),
      buyoutK: marketBuyoutK(p.overall, p.potential, months, offeredSalaryK),
    } : p));
    return pushNews(
      syncFinances(recordNegotiation(next, player, club, answer('ACEITA', null, `${player.nick} assinou por ${months} meses.`))),
      { category: 'Equipe', title: `${player.nick} renova`, body: `Vínculo de ${months} meses, ${formatMoneyK(offeredSalaryK)} por mês.` },
    );
  }
  if (offeredSalaryK >= askK * 0.8) {
    return recordNegotiation(state, player, club, answer('CONTRAPROPOSTA', askK, `${player.nick} quer ${formatMoneyK(askK)} por mês.`));
  }
  const upset = updateUserPlayers(state, (p) => (p.id === player.id ? { ...p, morale: clamp(p.morale - 4, 0, 100) } : p));
  return recordNegotiation(upset, player, club, answer('RECUSADA', askK, `${player.nick} achou a oferta baixa e encerrou a conversa.`));
}

function addToRoster(state: FmCareerState, player: RealPlayer): FmCareerState {
  return updateClub(state, state.userClubId, (c) => ({
    ...c, players: [...c.players, { ...player, clubId: c.id, isStarter: false }],
  }));
}

/** Contrata sem taxa de transferência. O reforço chega no banco. clauseValueK como em negotiateContractRenewal. */
export function signFreeAgent(state: FmCareerState, freeAgentId: string, salaryK: number, months: number, clauseValueK = 0): FmCareerState {
  const player = state.freeAgents.find((p) => p.id === freeAgentId);
  if (!player || !validContract(salaryK, months) || deskLock(state)) return state;
  const club = getUserClub(state);
  // Jogador bem acima do elenco cobra para descer de nível.
  const gap = Math.max(0, player.overall - mean(startersOf(club).map((p) => p.overall)) - 3);
  const askK = Math.max(1, Math.round(marketSalaryK(player.overall) * (1 + gap * 0.03) - clauseValueK));
  const reply = (status: Answer['status'], counterK: number | null, message: string) =>
    ({ kind: 'AGENTE_LIVRE', status, offeredK: salaryK, counterK, message }) as const;
  const free = { id: player.clubId, name: 'Agente livre' };
  if (state.boardroom.ultimatum) return recordNegotiation(state, player, free, reply('RECUSADA', null, FROZEN_MESSAGE));
  if (club.players.length >= MAX_ROSTER) {
    return recordNegotiation(state, player, free, reply('RECUSADA', null, `Elenco cheio: o limite é de ${MAX_ROSTER} jogadores.`));
  }
  if (salaryK < askK) {
    return salaryK >= askK * 0.75
      ? recordNegotiation(state, player, free, reply('CONTRAPROPOSTA', askK, `${player.nick} pede ${formatMoneyK(askK)} por mês.`))
      : recordNegotiation(state, player, free, reply('RECUSADA', askK, `${player.nick} não aceita conversar por esse valor.`));
  }
  const signed: RealPlayer = {
    ...player, salaryK, contractMonths: months, morale: clamp(player.morale + 5, 0, 100),
    buyoutK: marketBuyoutK(player.overall, player.potential, months, salaryK),
  };
  const next = addToRoster({ ...state, freeAgents: state.freeAgents.filter((p) => p.id !== player.id) }, signed);
  return pushNews(
    syncFinances(shiftChemistry(recordNegotiation(next, player, free, reply('ACEITA', null, `${player.nick} é nosso, sem taxa.`)), -2, 'CHEGADA', player.nick)),
    { category: 'Mercado', title: `${player.nick} assina com ${club.name}`, body: `Chega livre. Vínculo de ${months} meses, ${formatMoneyK(salaryK)} por mês.` },
  );
}

// ─── Transferências ──────────────────────────────────────────────────────────

/** Quanto o clube dono pede. Titular, clube forte e contrato longo encarecem. */
export function transferAskK(club: RealClub, player: RealPlayer): number {
  const factor = (player.isStarter ? 1.15 : 0.9) * (club.tier === 1 ? 1.1 : 1) * (player.contractMonths <= 6 ? 0.7 : 1);
  return Math.max(5, Math.round(worthK(player) * factor));
}

export const loanFeeK = (player: RealPlayer) => Math.max(3, Math.round(worthK(player) * 0.15));
/** Contrato no fim vale menos na troca, como na venda. */
export const swapValueK = (player: RealPlayer) => Math.round(worthK(player) * 0.85 * (player.contractMonths <= 6 ? 0.7 : 1));

/** Motivo que impede a compra antes de falar de preço. null = pode conversar. */
export function transferBlocker(state: FmCareerState, seller: RealClub, player: RealPlayer, rosterFull = getUserClub(state).players.length >= MAX_ROSTER): string | null {
  if (state.boardroom.ultimatum) return FROZEN_MESSAGE;
  if (player.loan) return LOANED_MESSAGE;
  if (rosterFull) return `Elenco cheio: o limite é de ${MAX_ROSTER} jogadores.`;
  if (player.overall >= 80 && rungOf(getUserClub(state).vrsRank) - rungOf(seller.vrsRank) > (shelfOf(state, player) ? REACH.shelf : REACH.normal) + rebuildReach(state)) return `${player.nick} só sai para um clube mais perto do topo do VRS.`;
  return null;
}

/**
 * Proposta a um clube rival. O clube aceita no preço, contrapropõe a partir de 70% e recusa abaixo.
 * Empréstimo só de reserva, por 13 semanas. Estrela de clube do topo não desce para um time distante no VRS.
 */
export function submitTransferBid(
  state: FmCareerState, targetClubId: string, playerId: string, offer: TransferOffer,
): FmCareerState {
  const user = getUserClub(state);
  const seller = state.clubs.find((c) => c.id === targetClubId && c.id !== user.id);
  const player = seller?.players.find((p) => p.id === playerId);
  if (!seller || !player || !Number.isFinite(offer.cashK) || offer.cashK < 0 || talkLock(state, offer.type === 'EMPRESTIMO' ? 'EMPRESTIMO' : 'COMPRA', seller.id)) return state;
  const swap = offer.type === 'TROCA' ? user.players.find((p) => p.id === offer.swapPlayerId) : undefined;
  if (offer.type === 'TROCA' && !swap) return state;

  const reply = (status: Answer['status'], counterK: number | null, message: string) =>
    recordNegotiation(state, player, seller, { kind: offer.type, status, offeredK: offer.cashK, counterK, message });
  if (swap?.loan) return reply('RECUSADA', null, LOANED_MESSAGE);
  if (offer.cashK > user.balanceK) return reply('RECUSADA', null, 'A diretoria barrou: não há caixa para essa proposta.');
  const blocker = transferBlocker(state, seller, player, !swap && user.players.length >= MAX_ROSTER);
  if (blocker) return reply('RECUSADA', null, blocker);
  if (offer.type === 'EMPRESTIMO' && player.isStarter) {
    return reply('RECUSADA', null, `${seller.name} não empresta titular.`);
  }

  const askK = offer.type === 'EMPRESTIMO'
    ? loanFeeK(player)
    : Math.max(0, transferAskK(seller, player) - (swap ? swapValueK(swap) : 0));
  if (offer.cashK < askK) {
    return offer.cashK + (swap ? swapValueK(swap) : 0) >= (askK + (swap ? swapValueK(swap) : 0)) * 0.7
      ? reply('CONTRAPROPOSTA', askK, `${seller.name} fecha por ${formatMoneyK(askK)}${swap ? ` mais ${swap.nick}` : ''}.`)
      : reply('RECUSADA', askK, `${seller.name} considerou a proposta muito baixa.`);
  }

  const incoming: RealPlayer = {
    ...player, morale: clamp(player.morale + 3, 0, 100),
    ...(offer.type === 'EMPRESTIMO' ? { loan: { ownerClubId: seller.id, weeksLeft: LOAN_WEEKS } } : {}),
  };
  let next = reply('ACEITA', null, `${seller.name} aceitou. ${player.nick} se apresenta hoje.`);
  const serial = `s${absWeek(state)}`;
  next = updateClub(next, seller.id, (c) => ensureFiveStarters({
    ...c, balanceK: c.balanceK + offer.cashK,
    players: [...c.players.filter((p) => p.id !== player.id), ...(swap ? [{ ...swap, clubId: c.id, isStarter: player.isStarter }] : [])],
  }, serial));
  next = updateClub(next, user.id, (c) => ({ ...c, players: c.players.filter((p) => p.id !== swap?.id) }));
  next = addToRoster(next, incoming);
  // Quem chega na troca por um titular assume a vaga dele.
  next = updateClub(next, user.id, (c) => ensureFiveStarters(
    { ...c, players: c.players.map((p) => (p.id === player.id && swap?.isStarter ? { ...p, isStarter: true } : p)) }, serial,
  ));
  const verb = { COMPRA: 'Compra', TROCA: 'Troca', EMPRESTIMO: 'Empréstimo' }[offer.type];
  next = book(next, `${verb}: ${player.nick} (${seller.name})`, -offer.cashK, 'TRANSFERENCIA');
  return pushNews(shiftChemistry(next, -4, 'CHEGADA', player.nick), {
    category: 'Mercado',
    title: `OFICIAL: ${player.nick} é de ${user.name}`,
    body: `${offer.cashK ? `${formatMoneyK(offer.cashK)} à vista.` : 'Nada à vista.'}${swap ? ` ${swap.nick} foi na troca.` : ''}`,
  });
}

/** Quem saiu sem ninguém vender: a carta diz por quê e quem entra no lugar. `before` é o clube de antes da saída. */
export function tellLeft(before: FmCareerState, after: FmCareerState, gone: readonly RealPlayer[], subject: (nick: string) => string, body: string): FmCareerState {
  const were = new Set(startersOf(getUserClub(before)).map((p) => p.id));
  const subs = startersOf(getUserClub(after)).filter((p) => !were.has(p.id));
  return gone.reduce((s, p) => {
    const sub = p.isStarter ? subs.shift() : undefined;
    return pushInbox(s, {
      from: 'DIRETORIA', senderName: 'Conselho do clube', subject: subject(p.nick), body: sub ? `${body} ${sub.nick} entra no time titular.` : body, link: 'MERCADO', choices: [],
    });
  }, after);
}

/** Última semana absoluta do emprestado no clube. Se cair no meio de um campeonato, ele fica até o fim. */
export const loanEnd = (state: FmCareerState, loan: NonNullable<RealPlayer['loan']>): number => absWeek(state) + Math.max(1, loan.weeksLeft) - 1;

const LOAN_OVER = 'O jogador voltou ao clube de origem.';
/** Devolve os emprestados cujo prazo acabou. Chamado na virada da semana. No meio de um campeonato, a última semana se repete. */
export function settleLoans(state: FmCareerState): FmCareerState {
  const held = Number(!!deskLock(state, undefined, CLOSING_DAY));
  let next = updateUserPlayers(state, (p) => (p.loan ? { ...p, loan: { ...p.loan, weeksLeft: Math.max(held, p.loan.weeksLeft - 1) } } : p));
  for (const player of getUserClub(next).players.filter((p) => p.loan && p.loan.weeksLeft <= 0)) {
    const { loan, ...rest } = player;
    const before = next;
    next = updateClub(next, loan!.ownerClubId, (c) => ({ ...c, players: [...c.players, { ...rest, clubId: c.id, isStarter: false }] }));
    next = updateClub(next, next.userClubId, (c) =>
      ensureFiveStarters({ ...c, players: c.players.filter((p) => p.id !== player.id) }, `l${absWeek(next)}`));
    const { ties } = getDepth(next);
    next = withDepth(next, { ties: { ...ties, [player.id]: { ...(ties[player.id] ?? { paidK: 0, absWeek: absWeek(next) }), loanEndAbsWeek: absWeek(next) } } });
    next = pushNews(next, { category: 'Mercado', title: `Fim do empréstimo de ${player.nick}`, body: LOAN_OVER });
    next = tellLeft(before, next, [player], (nick) => `Fim do empréstimo de ${nick}`, LOAN_OVER);
  }
  return next;
}

/** Deixa exatamente cinco titulares: o excedente mais fraco vai ao banco, a falta vem dele ou, sem banco, da base. */
export function completeLineup(state: FmCareerState): FmCareerState {
  const extra = new Set([...startersOf(getUserClub(state))].sort((a, b) => b.overall - a.overall).slice(5).map((p) => p.id));
  const trimmed = extra.size ? updateUserPlayers(state, (p) => (extra.has(p.id) ? { ...p, isStarter: false } : p)) : state;
  const club = getUserClub(trimmed);
  const full = ensureFiveStarters(club, `titular-${absWeek(state)}`);
  return full === club ? trimmed : { ...trimmed, clubs: trimmed.clubs.map((c) => (c.id === club.id ? full : c)) };
}

/** Promove um reserva no lugar do titular da mesma função, ou do mais fraco. Num titular, faz o caminho inverso. */
export function toggleStarterStatus(state: FmCareerState, playerId: string): FmCareerState {
  const club = getUserClub(state);
  const player = club.players.find((p) => p.id === playerId);
  if (!player) return state;
  const others = player.isStarter ? benchOf(club) : startersOf(club);
  const sameRole = others.filter((p) => p.role === player.role);
  const pool = sameRole.length ? sameRole : others;
  const [partner] = [...pool].sort((a, b) => (player.isStarter ? b.overall - a.overall : a.overall - b.overall));
  if (!partner) return state;
  const [up, down] = player.isStarter ? [partner, player] : [player, partner];
  const next = updateUserPlayers(state, (p) => (p.id === up.id ? { ...p, isStarter: true, morale: clamp(p.morale + 4, 0, 100) }
    : p.id === down.id ? { ...p, isStarter: false, morale: clamp(p.morale - 5, 0, 100) } : p));
  return pushNews(shiftStarterBonds(shiftChemistry(next, -2, 'TROCA', up.nick), up, down), {
    category: 'Equipe', title: `${up.nick} entra no time titular`, body: `${down.nick} vai para o banco.`,
  });
}

// ─── Comissão ────────────────────────────────────────────────────────────────

export const MAX_STAFF_LEVEL = 5;

export const STAFF_CATALOG: Record<StaffRole, { label: string; name: string; effect: string }> = {
  ASSISTENTE_TATICO: { label: 'Assistente tático', name: 'Renato Alcântara', effect: 'Treino rende mais e o entrosamento sobe toda semana.' },
  ANALISTA_DEMO: { label: 'Analista de demo', name: 'Iara Montenegro', effect: 'Mapa de calor mais preciso e anti-strat com bônus maior.' },
  PSICOLOGO: { label: 'Psicólogo', name: 'Caio Verdasca', effect: 'Moral sobe toda semana, o tilt pesa menos e a fala do coach rende mais.' },
  OLHEIRO_CHEFE: { label: 'Olheiro-chefe', name: 'Dora Quintanilha', effect: 'Missões mais curtas, que revelam mais prospectos.' },
};

export const staffCostK = (nextLevel: number) => 12 * nextLevel;

/** A comissão com um cargo um nível acima, ou com a vaga preenchida. Não cobra nada: a tela usa para mostrar o que muda. */
export function withNextLevel(state: FmCareerState, role: StaffRole): FmCareerState {
  const level = hiredStaffLevel(state, role) + 1;
  // Quem veio do mercado de comissão continua sendo a mesma pessoa, com os atributos dela um pouco melhores.
  const current = state.staff.find((m) => m.role === role);
  const name = current?.name ?? STAFF_CATALOG[role].name;
  const attributes = current?.attributes
    && (Object.fromEntries(Object.entries(current.attributes).map(([k, v]) => [k, Math.min(99, v + 4)])) as unknown as StaffAttributes);
  const member: StaffMember = { role, name, level, salaryK: (current?.salaryK ?? 0) + 2, ...(attributes ? { attributes } : {}) };
  return { ...state, staff: [...state.staff.filter((m) => m.role !== role), member] };
}

/** Contrata no nível 1 ou sobe um nível. Sem caixa ou no nível máximo, devolve o mesmo estado. */
export function hireOrUpgradeStaff(state: FmCareerState, role: StaffRole): FmCareerState {
  const level = hiredStaffLevel(state, role) + 1;
  const costK = staffCostK(level);
  if (level > MAX_STAFF_LEVEL || getUserClub(state).balanceK < costK) return state;
  const { label, effect } = STAFF_CATALOG[role];
  const next = withNextLevel(state, role);
  const name = next.staff.find((m) => m.role === role)!.name;
  return pushNews(book(rereadDemo(next), `${label}: ${level === 1 ? 'contratação' : `nível ${level}`}`, -costK, 'COMISSAO'), {
    category: 'Equipe', title: level === 1 ? `${name} entra na comissão` : `${label} no nível ${level}`, body: effect,
  });
}

// ─── Base ────────────────────────────────────────────────────────────────────

export const SCOUTING_COST_K = 8;
/** Moral que voltar ao academy custa. */
export const BACK_TOLL = 10;
export const MAX_MISSIONS = 2;

/** Prospectos da região que ninguém revelou nem contratou neste save. */
export function hiddenProspects(state: FmCareerState, region: RegionId) {
  const known = new Set([...state.academy, ...state.clubs.flatMap((c) => c.players), ...state.freeAgents].map((p) => p.id));
  return ACADEMY_PROSPECTS_POOL.filter((p) => p.region === region && !known.has(p.id));
}

/** O que uma missão de base traz com o olheiro-chefe de hoje: em quantas semanas e até quantos nomes. */
export const missionPlan = (state: FmCareerState, region?: RegionId): { weeks: number; names: number } => {
  const level = staffLevel(state, 'OLHEIRO_CHEFE');
  // Quem mora fora procura perto da casa nova em menos tempo, e na região de origem em mais.
  const reach = !region || !isAway(state) ? 0 : region === homeRegion(state) ? -1 : region === getUserClub(state).region ? 1 : 0;
  return { weeks: Math.max(1, 3 - Math.floor(level / 2) + reach), names: 2 + Math.floor(level / 3) };
};

/** Vagas no academy. O que o olheiro acha também mora lá. */
export const academyRoom = (state: FmCareerState): number => Math.max(0, MAX_ACADEMY - academySize(state));

/** Até duas missões ao mesmo tempo, uma por região. Sem caixa, sem vaga no academy ou com a região esgotada, não muda nada. */
export function launchScoutingMission(state: FmCareerState, region: RegionId): FmCareerState {
  const blocked = state.scoutingMissions.length >= MAX_MISSIONS || state.scoutingMissions.some((m) => m.region === region)
    || !academyRoom(state) || getUserClub(state).balanceK < SCOUTING_COST_K || !hiddenProspects(state, region).length;
  if (blocked) return state;
  const { weeks: weeksLeft } = missionPlan(state, region);
  const mission: ScoutingMission = { id: `scout-${state.nextSerial}`, region, weeksLeft, costK: SCOUTING_COST_K };
  return pushNews(
    book({ ...state, scoutingMissions: [...state.scoutingMissions, mission] }, `Observação de base: ${region}`, -SCOUTING_COST_K, 'OLHEIRO'),
    { category: 'Olheiro', title: `Olheiros a caminho: ${region}`, body: `Relatório em ${weeksLeft} ${weeksLeft === 1 ? 'semana' : 'semanas'}.` },
  );
}

/** Chamado na virada da semana. */
export function advanceScouting(state: FmCareerState): FmCareerState {
  const missions = state.scoutingMissions.map((m) => ({ ...m, weeksLeft: m.weeksLeft - 1 }));
  let next: FmCareerState = { ...state, scoutingMissions: missions.filter((m) => m.weeksLeft > 0) };
  for (const mission of missions.filter((m) => m.weeksLeft <= 0)) {
    const room = academyRoom(next);
    // Encheu com o olheiro na estrada: ele espera uma vaga em vez de perder a viagem.
    if (!room) {
      next = { ...next, scoutingMissions: [...next.scoutingMissions, { ...mission, weeksLeft: 1 }] };
      continue;
    }
    const rng = rngFor(next, mission.id);
    const count = Math.min(room, missionPlan(next).names + (mission.again ? 1 : 0));
    const found = hiddenProspects(next, mission.region)
      .map((p) => ({ p, order: rng() })).sort((a, b) => (mission.again ? b.p.potential - a.p.potential : 0) || a.order - b.order).slice(0, count)
      .map(({ p }) => structuredClone(p));
    if (!found.length) continue;
    const best = found.reduce((a, b) => (b.potential > a.potential ? b : a));
    next = { ...next, academy: [...next.academy, ...found] };
    const answer = (id: string, label: string, scout: ScoutOrder): InboxChoice => ({ id, label, moraleDelta: 0, chemistryDelta: 0, boardDelta: 0, responseSummary: '', scout });
    next = pushInbox(next, {
      from: 'OLHEIRO', senderName: STAFF_CATALOG.OLHEIRO_CHEFE.name, subject: `Relatório de base: ${mission.region}`,
      body: `${mission.again ? `Na semana ${weekOfYear(mission.again)} você pediu para seguir observando. ` : ''}Encontramos ${found.map((p) => `${p.nick} (${p.role}, ${p.age})`).join(', ')}. O nome é ${best.nick}: potencial ${best.potential}.`,
      choices: [
        answer('priorizar', `Priorizar ${best.nick}`, { do: 'FOCUS', prospectId: best.id }),
        ...(hiddenProspects(next, mission.region).length ? [answer('observar', 'Seguir observando', { do: 'WATCH', region: mission.region })] : []),
        answer('guardar', 'Só guardar os nomes', { do: 'KEEP' }),
      ],
    });
  }
  return next;
}

/** Leva um prospecto revelado para o banco do time principal. Emprestado precisa voltar antes. No meio de um campeonato, só se faltar gente. */
export function promoteAcademyProspect(state: FmCareerState, prospectId: string): FmCareerState {
  const prospect = state.academy.find((p) => p.id === prospectId);
  const club = getUserClub(state);
  if (!prospect || club.players.length >= MAX_ROSTER || state.depth?.academyLoans.some((l) => l.prospectId === prospectId)) return state;
  if (deskLock(state) && !needsCover(state)) return state;
  // Só a primeira subida anima de vez: descer e subir de novo devolve o que a descida tirou.
  const up = state.academies?.desk?.kids[prospectId]?.up;
  const next = addToRoster({ ...state, academy: state.academy.filter((p) => p.id !== prospectId) }, {
    ...prospect, contractMonths: 24, morale: up ? Math.min(90, prospect.morale + BACK_TOLL) : 90,
    buyoutK: marketBuyoutK(prospect.overall, prospect.potential, 24, prospect.salaryK),
  });
  // Cria da base vale pelo que mostrar em campo: subir e vender no dia seguinte não rende.
  const { ties, academyFocus } = getDepth(next);
  const promoted = withDepth(next, {
    // Quem foi comprado segue com o preço pago e a parte prometida ao clube de onde veio.
    ties: { ...ties, [prospect.id]: ties[prospect.id] ?? { paidK: SCOUTING_COST_K, absWeek: absWeek(state) } },
    academyFocus: academyFocus?.prospectId === prospect.id ? undefined : academyFocus,
  });
  return syncRebuild(pushNews(syncFinances(noteGrad(promoted, prospect)), {
    category: 'Equipe', title: `${prospect.nick} sobe da base`,
    body: `${prospect.role} de ${prospect.age} anos, potencial ${prospect.potential}. Contrato de 24 meses.`,
  }));
}
