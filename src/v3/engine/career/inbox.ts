// Caixa de entrada do treinador.
import { VENUE_THEMES } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { clamp } from '../career.ts';
import {
  benchOf, getUserClub, mean, pushInbox, rngFor, shiftBoard, shiftChemistry, startersOf, updateUserPlayers,
} from './shared.ts';
import { renewalAskK } from './market.ts';
import type { FmCareerState, FmMatchRecord, InboxChoice } from './types.ts';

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

export function sendWelcomeInbox(state: FmCareerState): FmCareerState {
  const club = getUserClub(state);
  const captain = startersOf(club).find((p) => p.role === 'IGL') ?? club.players[0];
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
    choices: [
      choice('liberdade', 'O servidor é seu', [6, 1, 0], `${captain.nick} assume a chamada com confiança.`),
      choice('estrutura', 'Quero protocolo e estrutura', [-2, 4, 0], 'Menos improviso, mais entrosamento.'),
    ],
  });
  return pushInbox(next, {
    from: 'DIRETORIA', senderName: 'Conselho do clube', subject: 'Bem-vindo à cabine',
    body: `Meta: ${club.boardExpectation.toLowerCase()}. O caixa e o patrocínio estão na tela de finanças.`,
    choices: [
      choice('aceitar', 'Meta aceita', [0, 0, 4], 'O conselho saiu da reunião confiante.'),
      choice('prazo', 'Preciso de tempo para reconstruir', [2, 1, -3], 'O conselho aceitou, com o pé atrás.'),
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
