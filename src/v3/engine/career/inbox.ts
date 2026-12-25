// Caixa de entrada do treinador.
import { ACTIVE_DUTY_MAPS, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { getActiveTournamentForWeek, getCalendarWeek, VENUE_THEMES } from '../../data/tournaments.ts';
import { clamp } from '../career.ts';
import { getUserClub, lowerFirst, mean, pushInbox, shiftBoard, shiftChemistry, startersOf, updateUserPlayers } from './shared.ts';
import { giveScoutOrder, orderAnswer, orderBlocker } from './depth/academy.ts';
import { makePlayerPromise } from './depth/lockerRoom.ts';
import { answerPressConference } from './depth/press.ts';
import { answerStory, openFirstStories } from './story/story.ts';
import type { FmCareerState, MapZone, PressTone } from './types.ts';

/** Aplica a escolha uma única vez. Mensagem com playerId mexe na moral só daquele jogador. */
export function answerInboxMessage(state: FmCareerState, messageId: string, choiceId: string): FmCareerState {
  const message = state.inbox.find((m) => m.id === messageId);
  const chosen = message?.choices.find((c) => c.id === choiceId);
  if (!message || message.answered || !chosen) return state;
  if (message.story) return answerStory(state, messageId, choiceId);
  if (message.pressId && state.depth?.press.some((p) => p.id === message.pressId)) return answerPressConference(state, message.pressId, chosen.id as PressTone);
  // Ordem que não dá para cumprir hoje não gasta a carta: ela fica à espera.
  if (chosen.scout && orderBlocker(state, chosen.scout)) return state;
  let next = updateUserPlayers(state, (p) => (!message.playerId || message.playerId === p.id
    ? { ...p, morale: clamp(p.morale + chosen.moraleDelta, 0, 100) } : p));
  next = shiftBoard(shiftChemistry(next, chosen.chemistryDelta), chosen.boardDelta);
  // A moral da escolha já foi dada acima: a promessa entra sem somar de novo.
  if (chosen.promise && message.playerId) next = makePlayerPromise(next, message.playerId, chosen.promise, undefined, 0);
  if (chosen.scout) next = giveScoutOrder(next, chosen.scout);
  const answerSummary = chosen.scout ? orderAnswer(state, chosen.scout) : chosen.responseSummary;
  return {
    ...next,
    inbox: next.inbox.map((m) => (m.id === messageId ? { ...m, read: true, answered: true, answerSummary } : m)),
  };
}

export function markInboxRead(state: FmCareerState, messageId: string): FmCareerState {
  if (!state.inbox.some((m) => m.id === messageId && !m.read)) return state;
  return { ...state, inbox: state.inbox.map((m) => (m.id === messageId ? { ...m, read: true } : m)) };
}

const ZONE_LABEL: Record<MapZone, string> = { A: 'no A', MID: 'pelo meio', B: 'no B' };

/**
 * Cinco cartas na abertura do save: duas conversas (diretoria e capitão) e três informes
 * do staff (pré-jogo, scout do adversário e agenda). Empilha na ordem inversa da leitura.
 */
export function sendWelcomeInbox(state: FmCareerState): FmCareerState {
  const club = getUserClub(state);
  const starters = startersOf(club);
  const tournament = getActiveTournamentForWeek(state);
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId) ?? null;
  const mapId = state.selectedMapId;
  const mapName = ACTIVE_DUTY_MAPS.find((m) => m.id === mapId)?.displayName ?? mapId;
  const fatigue = Math.round(mean(starters.map((p) => p.fatigue)));
  const analyst = state.staff.find((m) => m.role === 'ANALISTA_DEMO');
  const assistant = state.staff.find((m) => m.role === 'ASSISTENTE_TATICO');
  const spots = MAP_UNIT_POSITIONS[mapId];
  const callout = (spots.calloutLabels.find(([id]) => spots.ct.includes(id) && id !== 'CTSpawn' && !id.startsWith('Bombsite'))
    ?? spots.calloutLabels[0])[1];
  const following = getCalendarWeek(state.week + 1).tournaments[0];
  const theme = tournament ? VENUE_THEMES[tournament.venue] : null;
  let next = pushInbox(state, {
    from: 'TORNEIO', senderName: 'Operações do clube', subject: `Agenda da semana ${state.week}`, kind: 'AGENDA', link: 'CALENDARIO',
    body: tournament && rival && theme
      ? `Abrimos ${tournament.name} contra ${rival.name} ${tournament.lan ? `na ${theme.arena}, em ${theme.city}` : 'no servidor online'}. `
        + `O veto está em ${state.veto.format}. `
        + (following ? `Na previsão do circuito, a etapa seguinte é ${following.name}, sem convite garantido.` : '')
      : 'Semana sem partida oficial. Use a pausa para treinar e revisar a própria demo.',
    choices: [],
  });
  const review = state.demoReview;
  if (rival && review) {
    const order = (Object.entries(review.attackRates) as [MapZone, number][]).sort((a, b) => b[1] - a[1]);
    const [top] = order;
    const optionNames = review.options.slice(0, 2).map((o) => lowerFirst(o.label));
    next = pushInbox(next, {
      from: 'TECNICO', senderName: analyst?.name ?? 'Departamento de análise', subject: `${rival.tag} concentra os ataques ${ZONE_LABEL[top[0]]}`,
      kind: 'SCOUT', link: 'DEMO', opponentId: rival.id, mapId: review.mapId,
      body: `Na ${ACTIVE_DUTY_MAPS.find((m) => m.id === review.mapId)?.displayName ?? review.mapId}, estimamos `
        + order.map(([zone, pct]) => `${pct}% dos ataques ${ZONE_LABEL[zone]}`).join(', ')
        + `. O relatório tem ${review.confidencePct}% de confiança.`
        + (optionNames.length === 2 ? ` Vale comparar ${optionNames[0]} com ${optionNames[1]}.` : ''),
      choices: [],
    });
    next = pushInbox(next, {
      from: 'TECNICO', senderName: assistant?.name ?? 'Assistente técnico', subject: `Plano para a estreia na ${mapName}`,
      kind: 'PRE_JOGO', link: 'TATICA', opponentId: rival.id, mapId,
      body: `Nosso domínio na ${mapName} é de ${club.mapWinrates[mapId]}%. O da ${rival.tag} é de ${rival.mapWinrates[mapId]}%. `
        + `O quinteto chega com fadiga média de ${fatigue}. `
        + `Se mantivermos a ${mapName}, sugiro começar o ensaio da defesa pela posição ${callout[0]}${callout.slice(1).toLowerCase().replace(/ (a|b|ct)$/, (s) => s.toUpperCase())}.`,
      choices: [],
    });
  } else {
    next = pushInbox(next, {
      from: 'TECNICO', senderName: analyst?.name ?? 'Departamento de análise', subject: 'Revisão da própria demo',
      kind: 'DEMO_PROPRIA', link: 'DEMO',
      body: 'Sem adversário nesta semana. Separamos as últimas partidas do clube para revisar vícios do nosso próprio jogo.',
      choices: [],
    });
    next = pushInbox(next, {
      from: 'TECNICO', senderName: assistant?.name ?? 'Assistente técnico', subject: 'A agenda desta semana',
      kind: 'SESSAO_LIVRE', link: 'TATICA',
      body: `O quinteto está com fadiga média de ${fatigue}. Sem jogo, dá para carregar no treino ou dar descanso.`,
      choices: [],
    });
  }
  return openFirstStories(next);
}
