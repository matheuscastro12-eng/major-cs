// A mesa do clube fecha no campeonato e reabre depois: o que esperava volta com o prazo que tinha, e os nomes marcados chegam numa carta.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { absDay, addNote, getDiary, openDecision } from '../diary.ts';
import { STAFF_CATALOG } from '../market.ts';
import { absWeek, getUserClub, pushInbox } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { findPlayer, getDepth, withDepth } from './state.ts';
import type { ClosedDesk, DeskLetter, NegotiationTable } from './types.ts';
import { deskLock, heldByMajor, tableLock, talkLock } from './window.ts';

// ─── Fila ────────────────────────────────────────────────────────────────────

export const isQueued = (state: FmCareerState, playerId: string): boolean => getDepth(state).deskQueue.some((q) => q.playerId === playerId);

/** Um campeonato segura a conversa com ele: a nossa mesa, a do clube dele, ou o Major de quem está classificado. Renovar com quem é nosso só depende da nossa. */
const mustWait = (state: FmCareerState, player: RealPlayer): boolean =>
  !!talkLock(state, 'COMPRA', player.clubId) || (player.clubId !== state.userClubId && heldByMajor(state, player));

/** Falar com ele depois do torneio: o nome fica marcado, e a carta do dia em que a mesa abre leva até ele. */
export function queueTalk(state: FmCareerState, playerId: string): FmCareerState {
  const { deskQueue } = getDepth(state);
  const found = findPlayer(state, playerId);
  if (!found || !mustWait(state, found.player) || deskQueue.some((q) => q.playerId === playerId && q.toldDay === undefined)) return state;
  return withDepth(state, { deskQueue: [...deskQueue.filter((q) => q.playerId !== playerId), { playerId }] });
}

export const unqueueTalk = (state: FmCareerState, playerId: string): FmCareerState =>
  (isQueued(state, playerId) ? withDepth(state, { deskQueue: getDepth(state).deskQueue.filter((q) => q.playerId !== playerId) }) : state);

// ─── Fecha e abre ────────────────────────────────────────────────────────────

const isTalking = (t: NegotiationTable) => t.status === 'ABERTA' || t.status === 'ACORDO';
/** Conversa que ainda espera alguém, contando quem ficou de ligar. */
export const isWaiting = (t: NegotiationTable): boolean => isTalking(t) || t.status === 'LIGAM';

export const WEEKS_PER_MONTH = 4;
/** Última semana absoluta deste mês: é no fim dela que os contratos correm. */
export const monthEnd = (state: FmCareerState): number => Math.ceil(absWeek(state) / WEEKS_PER_MONTH) * WEEKS_PER_MONTH;
/** O contrato que esperou o fim do torneio e ainda não foi renovado. */
export const heldContract = (state: FmCareerState, playerId: string): boolean =>
  playerId in getDepth(state).heldContracts && getUserClub(state).players.some((p) => p.id === playerId && !p.loan && p.contractMonths === 1);
/** Última semana absoluta de um contrato de tantos meses, contando o mês que corre. Quem já foi embora cumpre só ele. */
export const termEnd = (state: FmCareerState, months: number): number => monthEnd(state) + (Math.max(1, months) - 1) * WEEKS_PER_MONTH;
/** Última semana absoluta dele no clube, sem renovar. Contrato que venceu com a mesa fechada vai até a semana que ele ganhou. */
export const contractEnd = (state: FmCareerState, player: RealPlayer): number =>
  (heldContract(state, player.id) ? getDepth(state).heldContracts[player.id] : termEnd(state, player.contractMonths));
/** O contrato acaba no fim desta semana: a do fechamento do mês, ou a que ele ganhou por ter vencido com a mesa fechada. Quem já foi embora sai no mesmo fechamento. */
export function endsThisWeek(state: FmCareerState, player: RealPlayer): boolean {
  const now = absWeek(state);
  const { heldContracts } = getDepth(state);
  return !player.loan && player.contractMonths <= 1 && (player.id in heldContracts ? heldContracts[player.id] <= now : now % WEEKS_PER_MONTH === 0);
}

/** O que da carta ainda não se resolveu. */
export function deskPending(state: FmCareerState, { event, talks, tables, contracts }: DeskLetter): DeskLetter {
  const live = getDepth(state).tables.filter(isTalking);
  return {
    event, talks: talks.filter((id) => isQueued(state, id)), tables: tables.filter((id) => live.some((t) => t.playerId === id)), contracts: contracts.filter((id) => heldContract(state, id)),
  };
}
export const hasNames = ({ talks, tables, contracts }: DeskLetter): boolean => talks.length + tables.length + contracts.length > 0;

/** Quem espera um campeonato acabar: nomes marcados, conversas paradas e contratos segurados. */
export function whoWaits(state: FmCareerState): DeskLetter {
  const { desk, deskQueue, tables, heldContracts } = getDepth(state);
  return {
    event: desk?.name ?? null, talks: deskQueue.filter((q) => q.toldDay === undefined && findPlayer(state, q.playerId)).map((q) => q.playerId),
    tables: tables.filter((t) => isTalking(t) && t.heldSince !== undefined).map((t) => t.playerId), contracts: Object.keys(heldContracts).filter((id) => heldContract(state, id)),
  };
}

/** O mercado abriu hoje, depois de um campeonato. */
export const deskOpenedToday = (state: FmCareerState): boolean => getDiary(state).log.some((n) => n.code === 'DESK_OPEN' && n.at === absDay(state));

/** Assunto na lista, com o texto de fm.event.market e fm.event.marketOne em pt-BR: a tela traduz pela frase. */
const DESK_SUBJECT = 'O mercado abriu', ONE_SUBJECT = 'Já dá para conversar';

/** Chama quem esperava. O nome cujo clube ainda está em campo fica para o dia em que ele também puder. */
function callNames(state: FmCareerState, opened: ClosedDesk | undefined): FmCareerState {
  const waiting = whoWaits(state);
  const { deskQueue, tables } = getDepth(state);
  const talks = waiting.talks.filter((id) => !mustWait(state, findPlayer(state, id)!.player));
  const letter: DeskLetter = {
    event: opened?.name ?? null, talks,
    tables: opened ? waiting.tables.filter((id) => tables.some((t) => t.playerId === id && isTalking(t) && !tableLock(state, t))) : [],
    contracts: opened ? waiting.contracts : [],
  };
  if (!hasNames(letter)) return state;
  const told = withDepth(state, { deskQueue: deskQueue.map((q) => (talks.includes(q.playerId) ? { ...q, toldDay: absDay(state) } : q)) });
  const posted = pushInbox(told, {
    from: 'OLHEIRO', senderName: STAFF_CATALOG.OLHEIRO_CHEFE.name, subject: opened ? DESK_SUBJECT : ONE_SUBJECT, body: '', link: 'MERCADO', choices: [], desk: letter,
  });
  return openDecision(posted, { kind: 'MARKET', sourceId: posted.inbox[0].id });
}

/** Põe a mesa em dia com o campeonato. Chamar de novo no mesmo dia não muda nada. */
export function syncDesk(state: FmCareerState): FmCareerState {
  const lock = deskLock(state);
  const { desk, deskQueue, tables } = getDepth(state);
  if (!lock) return callNames(desk ? addNote(withDepth(state, { desk: undefined }), { code: 'DESK_OPEN' }) : state, desk);
  if (desk) return state;
  const closedDay = absDay(state);
  return withDepth(state, {
    desk: { closedDay, name: lock.name },
    // A carta já saiu e a conversa não começou: o nome sai da fila. Com a carta de hoje não houve tempo, e ele volta a esperar.
    deskQueue: deskQueue.flatMap((q) => (q.toldDay === undefined ? q : q.toldDay === closedDay ? { playerId: q.playerId } : [])),
    tables: tables.map((t) => (isWaiting(t) && t.heldSince === undefined && talkLock(state, t.kind, t.clubId) ? { ...t, heldSince: closedDay } : t)),
  });
}
