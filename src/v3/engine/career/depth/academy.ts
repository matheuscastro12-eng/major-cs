// Ordens que saem das cartas da base: o trabalho individual com um garoto, os olheiros que ficam na região e a subida.
import type { AcademyProspect, RegionId } from '../../../data/realTeams.ts';
import { formatMoneyK } from '../../career.ts';
import { academyOrderAnswer, academyOrderBlocker, giveAcademyOrder } from '../academy/trade.ts';
import type { AcademyOrderBlocker } from '../academy/trade.ts';
import { goalBaseK } from '../board.ts';
import { hiddenProspects, MAX_MISSIONS, missionPlan, promoteAcademyProspect, STAFF_CATALOG } from '../market.ts';
import { absWeek, ageGrowthFactor, book, changeOverall, getUserClub, MAX_ROSTER, pushInbox, pushNews, rngFor, weekOfYear } from '../shared.ts';
import type { FmCareerState, InboxChoice, ScoutOrder } from '../types.ts';
import { getPersonalityTraits } from './scouting.ts';
import { getDepth, withDepth } from './state.ts';
import { deskLock, needsCover } from './window.ts';

/** Semanas de comissão dedicada, e quanto cada uma vale. O empréstimo é de graça e rende menos da metade. */
export const FOCUS_WEEKS = 8;
const FOCUS_GROWTH = 0.42;

const inAcademy = (state: FmCareerState, id: string): AcademyProspect | undefined => state.academy.find((p) => p.id === id);
/** Pontos de overall que o trabalho rende até o fim. A conta é fechada antes de começar: a tela promete e a base entrega. */
export const focusGain = (p: AcademyProspect): number => Math.min(
  p.potential - p.overall, Math.round(FOCUS_WEEKS * FOCUS_GROWTH * ageGrowthFactor(p.age) * (0.7 + getPersonalityTraits(p.id).workEthic / 170)),
);
/** Um mês de meta de patrocinador: pesa igual em clube grande e pequeno. */
export const focusCostK = (state: FmCareerState): number => goalBaseK(state);

/** O que a região ainda esconde, com os olheiros ficando por lá: um nome a mais, os de maior teto primeiro. */
export const watchPlan = (state: FmCareerState): { weeks: number; names: number } => {
  const { weeks, names } = missionPlan(state);
  return { weeks, names: names + 1 };
};

export type OrderBlocker = AcademyOrderBlocker | 'GONE' | 'AWAY' | 'CLOSED' | 'BUSY' | 'CEILING' | 'CASH' | 'FULL' | 'SLOTS' | 'EMPTY';

/** Por que a ordem não pode ser dada hoje. */
export function orderBlocker(state: FmCareerState, order: ScoutOrder): OrderBlocker | null {
  if (order.do === 'KEEP') return null;
  if (order.do === 'ACADEMY') return academyOrderBlocker(state, order);
  if (order.do === 'WATCH') {
    if (!hiddenProspects(state, order.region).length) return 'EMPTY';
    return state.scoutingMissions.length >= MAX_MISSIONS || state.scoutingMissions.some((m) => m.region === order.region) ? 'SLOTS' : null;
  }
  const { academyFocus, academyLoans } = getDepth(state);
  const prospect = inAcademy(state, order.prospectId);
  if (!prospect) return 'GONE';
  if (academyLoans.some((l) => l.prospectId === order.prospectId)) return 'AWAY';
  if (order.do === 'PROMOTE') return getUserClub(state).players.length >= MAX_ROSTER ? 'FULL' : deskLock(state) && !needsCover(state) ? 'CLOSED' : null;
  if (academyFocus) return 'BUSY';
  if (focusGain(prospect) <= 0) return 'CEILING';
  return getUserClub(state).balanceK < focusCostK(state) ? 'CASH' : null;
}

/** Cumpre a ordem. Sem como, devolve o mesmo estado. */
export function giveScoutOrder(state: FmCareerState, order: ScoutOrder): FmCareerState {
  if (order.do === 'KEEP' || orderBlocker(state, order)) return state;
  switch (order.do) {
    case 'PROMOTE': return promoteAcademyProspect(state, order.prospectId);
    case 'WATCH': return watchRegion(state, order.region);
    case 'ACADEMY': return giveAcademyOrder(state, order);
    case 'FOCUS': {
      const prospect = inAcademy(state, order.prospectId)!;
      const costK = focusCostK(state);
      return withDepth(book(state, `Trabalho individual: ${prospect.nick}`, -costK, 'OLHEIRO'), {
        academyFocus: { prospectId: prospect.id, from: prospect.overall, gain: focusGain(prospect), costK, weeksLeft: FOCUS_WEEKS, startedAbsWeek: absWeek(state) },
      });
    }
  }
}

function watchRegion(state: FmCareerState, region: RegionId): FmCareerState {
  const { weeks } = watchPlan(state);
  return pushNews({ ...state, scoutingMissions: [...state.scoutingMissions, { id: `scout-${state.nextSerial}`, region, weeksLeft: weeks, costK: 0, again: absWeek(state) }] }, {
    category: 'Olheiro', title: `Olheiros seguem na região: ${region}`, body: `Relatório em ${weeks} ${weeks === 1 ? 'semana' : 'semanas'}.`,
  });
}

/** O que ficou combinado, para a carta já respondida. */
export function orderAnswer(state: FmCareerState, order: ScoutOrder): string {
  if (order.do === 'KEEP') return 'Os nomes ficam na base.';
  if (order.do === 'ACADEMY') return academyOrderAnswer(state, order);
  if (order.do === 'WATCH') {
    const { weeks, names } = watchPlan(state);
    return `Os olheiros ficam por lá. Em ${weeks} ${weeks === 1 ? 'semana' : 'semanas'} voltam com até ${names} nomes.`;
  }
  const nick = inAcademy(state, order.prospectId)?.nick ?? '';
  return order.do === 'PROMOTE' ? `${nick} sobe para o elenco.` : `Trabalho individual com ${nick} por ${FOCUS_WEEKS} semanas: ${formatMoneyK(focusCostK(state))} do caixa.`;
}

const choice = (id: string, label: string, scout: ScoutOrder): InboxChoice => ({ id, label, moraleDelta: 0, chemistryDelta: 0, boardDelta: 0, responseSummary: '', scout });

/** Pontos já entregues com `left` semanas pela frente. */
export const focusDone = (gain: number, left: number): number => Math.round((gain * (FOCUS_WEEKS - left)) / FOCUS_WEEKS);

/** Uma semana de trabalho individual. No fim, a carta lembra o pedido e oferece a subida. */
export function advanceAcademyFocus(state: FmCareerState): FmCareerState {
  const focus = getDepth(state).academyFocus;
  if (!focus) return state;
  let prospect = inAcademy(state, focus.prospectId);
  if (!prospect) return withDepth(state, { academyFocus: undefined });
  const weeksLeft = focus.weeksLeft - 1;
  const rng = rngFor(state, `foco-${prospect.id}`);
  for (let done = focusDone(focus.gain, focus.weeksLeft); done < focusDone(focus.gain, weeksLeft); done++) prospect = { ...prospect, ...changeOverall(prospect, 1, rng) };
  const grown = prospect;
  const next = withDepth({ ...state, academy: state.academy.map((p) => (p.id === grown.id ? grown : p)) }, { academyFocus: weeksLeft ? { ...focus, weeksLeft } : undefined });
  return weeksLeft ? next : pushInbox(next, {
    from: 'OLHEIRO', senderName: STAFF_CATALOG.OLHEIRO_CHEFE.name, subject: `${grown.nick} terminou o trabalho na base`, link: 'MERCADO',
    body: `Na semana ${weekOfYear(focus.startedAbsWeek)} você priorizou ${grown.nick} por ${formatMoneyK(focus.costK)}. Em ${FOCUS_WEEKS} semanas o overall foi de ${focus.from} para ${grown.overall}, com teto ${grown.potential}.`,
    choices: [choice('subir', `Promover ${grown.nick}`, { do: 'PROMOTE', prospectId: grown.id }), choice('guardar', 'Deixar na base', { do: 'KEEP' })],
  });
}
