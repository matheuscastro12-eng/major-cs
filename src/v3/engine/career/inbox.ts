// Caixa de entrada do treinador.
import { ACTIVE_DUTY_MAPS, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { getActiveTournamentForWeek, getCalendarWeek, VENUE_THEMES } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { clamp } from '../career.ts';
import {
  absWeek, benchOf, getUserClub, mean, pushInbox, rngFor, shiftBoard, shiftChemistry, startersOf, updateUserPlayers,
} from './shared.ts';
import { renewalAskK } from './market.ts';
import type { FmCareerState, FmMatchRecord, InboxChoice, MapZone } from './types.ts';

const choice = (
  id: string, label: string, [moraleDelta, chemistryDelta, boardDelta]: [number, number, number], responseSummary: string,
): InboxChoice => ({ id, label, moraleDelta, chemistryDelta, boardDelta, responseSummary });

/** Aplica a escolha uma única vez. Mensagem com playerId mexe na moral só daquele jogador. */
export function answerInboxMessage(state: FmCareerState, messageId: string, choiceId: string): FmCareerState {
  const message = state.inbox.find((m) => m.id === messageId);
  const chosen = message?.choices.find((c) => c.id === choiceId);
  if (!message || message.answered || !chosen) return state;
  let next = updateUserPlayers(state, (p) => (!message.playerId || message.playerId === p.id
    ? { ...p, morale: clamp(p.morale + chosen.moraleDelta, 0, 100) } : p));
  next = shiftBoard(shiftChemistry(next, chosen.chemistryDelta), chosen.boardDelta);
  return {
    ...next,
    inbox: next.inbox.map((m) => (m.id === messageId ? { ...m, read: true, answered: true, answerSummary: chosen.responseSummary } : m)),
  };
}

export function markInboxRead(state: FmCareerState, messageId: string): FmCareerState {
  if (!state.inbox.some((m) => m.id === messageId && !m.read)) return state;
  return { ...state, inbox: state.inbox.map((m) => (m.id === messageId ? { ...m, read: true } : m)) };
}

const ZONE_LABEL: Record<MapZone, string> = { A: 'no A', MID: 'no meio', B: 'no B' };

/** Calibra a carta da diretoria pela expectativa do clube, sem prometer o que o motor não cobra. */
function boardAsk(club: RealClub): string {
  const goal = club.boardExpectation.replace(/\.$/, '');
  return `Treinador, começamos a temporada em ${club.vrsRank}º no VRS. A meta do conselho é: ${goal.charAt(0).toLowerCase() + goal.slice(1)}.`;
}

/**
 * Seis cartas na abertura do save: três decisões (diretoria, capitão, imprensa) e três informes
 * do staff (pré-jogo, scout do adversário e agenda). Empilha na ordem inversa da leitura.
 */
export function sendWelcomeInbox(state: FmCareerState): FmCareerState {
  const club = getUserClub(state);
  const starters = startersOf(club);
  const captain = starters.find((p) => p.role === 'IGL') ?? club.players[0];
  const tournament = getActiveTournamentForWeek(state);
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId) ?? null;
  const mapId = state.selectedMapId;
  const mapName = ACTIVE_DUTY_MAPS.find((m) => m.id === mapId)?.displayName ?? mapId;
  const fatigue = Math.round(mean(starters.map((p) => p.fatigue)));
  const analyst = state.staff.find((m) => m.role === 'ANALISTA_DEMO');
  const assistant = state.staff.find((m) => m.role === 'ASSISTENTE_TATICO');
  const freeSession = state.weeklyPlan.lastTrainedAbsWeek !== absWeek(state);
  const spots = MAP_UNIT_POSITIONS[mapId];
  const callout = (spots.calloutLabels.find(([id]) => spots.ct.includes(id) && id !== 'CTSpawn' && !id.startsWith('Bombsite'))
    ?? spots.calloutLabels[0])?.[1].toLowerCase() ?? 'bomb';
  let next = pushInbox(state, {
    from: 'IMPRENSA', senderName: 'Mesa-redonda do CS', subject: 'Primeira coletiva',
    body: `Você assume ${club.name} em #${club.vrsRank} no VRS. O que a torcida pode esperar?`,
    choices: [
      choice('ambicioso', 'Viemos para brigar por título', [3, 0, 3], 'A manchete subiu a régua. A diretoria gostou, e vai cobrar.'),
      choice('pes-no-chao', 'Um mapa de cada vez', [1, 3, 0], 'O elenco agradeceu a proteção.'),
      choice('base', 'Vamos formar jogadores', [2, 1, 1], 'Os mais novos leram a entrevista no vestiário.'),
    ],
  });
  next = pushInbox(next, {
    from: 'JOGADOR', senderName: captain.nick, playerId: captain.id, subject: 'Como vamos jogar?',
    body: 'Coach, quero saber quanto da chamada fica comigo no meio do round.',
    link: 'ELENCO',
    choices: [
      choice('liberdade', 'O servidor é seu', [6, 1, 0], `${captain.nick} assume a chamada com confiança.`),
      choice('estrutura', 'Quero protocolo e estrutura', [-2, 4, 0], 'Menos improviso, mais entrosamento.'),
    ],
  });
  const following = getCalendarWeek(state.week + 1).tournaments[0];
  const theme = tournament ? VENUE_THEMES[tournament.venue] : null;
  next = pushInbox(next, {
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
    const optionNames = review.options.slice(0, 2).map((o) => o.label.toLowerCase());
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
        + (freeSession ? `Temos uma sessão livre. Se mantivermos a ${mapName}, sugiro ensaiar a defesa a partir de ${callout}.` : 'A sessão desta semana já foi usada.'),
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
      from: 'TECNICO', senderName: assistant?.name ?? 'Assistente técnico', subject: 'Sessão livre para o quinteto',
      kind: 'SESSAO_LIVRE', link: 'TATICA',
      body: `O quinteto está com fadiga média de ${fatigue}. ${freeSession ? 'Temos uma sessão livre para treino de mapa ou descanso.' : 'A sessão desta semana já foi usada.'}`,
      choices: [],
    });
  }
  return pushInbox(next, {
    from: 'DIRETORIA', senderName: 'Conselho do clube', subject: 'Bem-vindo à cabine', link: 'FINANCAS',
    body: `${boardAsk(club)}${rival ? ` Antes da estreia contra ${rival.name}, precisamos saber` : ' Precisamos saber'} se você assume essa meta com o elenco atual.`,
    choices: [
      choice('aceitar', 'Aceitar meta', [0, 0, 4], 'O conselho saiu da reunião confiante.'),
      choice('prazo', 'Pedir prazo para reconstruir', [2, 1, -3], 'O conselho aceitou, com o pé atrás.'),
    ],
  });
}

/** Já existe conversa aberta sobre o mesmo jogador e assunto. */
const isOpen = (state: FmCareerState, subject: string, playerId?: string) =>
  state.inbox.some((m) => !m.answered && m.subject === subject && m.playerId === playerId);

const BENCH_SUBJECT = 'Quero jogar';
const RENEWAL_SUBJECT = 'Meu contrato';
const BOARD_SUBJECT = 'Reunião mensal';

/** Mensagens da virada de semana. isNewMonth liga a reunião da diretoria. */
export function sendWeeklyInbox(state: FmCareerState, isNewMonth: boolean): FmCareerState {
  let next = state;
  const club = getUserClub(state);
  const weakest = Math.min(...startersOf(club).map((p) => p.overall));
  const unhappy = benchOf(club).find((p) => p.overall >= weakest - 3 && !isOpen(state, BENCH_SUBJECT, p.id));
  if (unhappy && rngFor(state, 'banco')() < 0.35) {
    next = pushInbox(next, {
      from: 'JOGADOR', senderName: unhappy.nick, playerId: unhappy.id, subject: BENCH_SUBJECT,
      body: 'Estou treinando no nível dos titulares e continuo no banco. Preciso saber qual é o plano.',
      choices: [
        choice('prometer', 'Sua chance vem nas próximas semanas', [8, -1, 0], `${unhappy.nick} voltou animado para o treino.`),
        choice('merito', 'Ganhe a vaga no servidor', [-3, 2, 0], 'Resposta dura. O grupo respeitou.'),
        choice('ignorar', 'Agora não é hora', [-9, -2, 0], `${unhappy.nick} saiu da sala sem responder.`),
      ],
    });
  }
  const expiring = club.players.find((p) => !p.loan && p.contractMonths <= 6 && !isOpen(state, RENEWAL_SUBJECT, p.id));
  if (expiring && isNewMonth) {
    next = pushInbox(next, {
      from: 'JOGADOR', senderName: expiring.nick, playerId: expiring.id, subject: RENEWAL_SUBJECT,
      body: `Faltam ${expiring.contractMonths} meses de contrato. Meu empresário fala em US$ ${renewalAskK(expiring, 24)} mil por mês para dois anos.`,
      choices: [
        choice('renovar', 'Vamos sentar esta semana', [5, 1, 0], 'Conversa aberta. Falta fechar os números na tela de elenco.'),
        choice('esperar', 'Falamos no fim da temporada', [-6, 0, 1], `${expiring.nick} começou a ouvir outras propostas.`),
      ],
    });
  }
  if (isNewMonth && !isOpen(state, BOARD_SUBJECT)) {
    const { confidence } = state.board;
    const calm = confidence >= 55;
    next = pushInbox(next, {
      from: 'DIRETORIA', senderName: 'Conselho do clube', subject: BOARD_SUBJECT,
      body: `${calm ? 'O conselho está satisfeito' : 'O conselho está preocupado'} com ${club.name} em #${club.vrsRank} no VRS. `
        + `Caixa de US$ ${club.balanceK} mil. Qual é o foco do mês?`,
      choices: [
        choice('resultado', 'Resultado imediato', [-3, 0, 5], 'O elenco sentiu a cobrança, o conselho gostou.'),
        choice('processo', 'Confiar no processo', [3, 2, calm ? 0 : -4], calm ? 'O conselho deu o voto de confiança.' : 'O conselho esperava mais urgência.'),
      ],
    });
  }
  return next;
}

/** Coletiva depois da partida. Uma por resultado. */
export function sendPressConference(state: FmCareerState, match: FmMatchRecord, tournament: Tournament): FmCareerState {
  const won = match.result === 'V';
  const star = [...startersOf(getUserClub(state))].sort((a, b) => b.overall - a.overall)[0];
  const morale = mean(startersOf(getUserClub(state)).map((p) => p.morale));
  const { city } = VENUE_THEMES[tournament.venue];
  const where = tournament.lan ? `em ${city}` : 'no servidor';
  return pushInbox(state, {
    from: 'IMPRENSA', senderName: tournament.name,
    subject: won ? `Coletiva: vitória sobre ${match.opponentName}` : `Coletiva: derrota para ${match.opponentName}`,
    body: `${match.scoreUser}–${match.scoreOpponent} ${where}. `
      + (won ? 'O que fez a diferença hoje?' : morale < 60 ? 'O vestiário está abalado?' : 'Onde o jogo escapou?'),
    choices: won ? [
      choice('grupo', 'O mérito é do grupo', [2, 3, 0], 'O elenco se fechou ainda mais.'),
      choice('estrela', `${star.nick} jogou em outro nível`, [3, -2, 1], `${star.nick} virou manchete. Nem todos gostaram.`),
      choice('cobranca', 'Ainda temos muito a corrigir', [-1, 1, 2], 'A diretoria aprovou a postura.'),
    ] : [
      choice('assumir', 'A responsabilidade é minha', [4, 2, -3], 'O elenco se sentiu protegido.'),
      choice('cobrar', 'Faltou entrega individual', [-6, -2, 2], 'O recado chegou ao vestiário, e doeu.'),
      choice('adversario', `Mérito de ${match.opponentName}`, [1, 0, 0], 'Coletiva curta, sem polêmica.'),
    ],
  });
}
