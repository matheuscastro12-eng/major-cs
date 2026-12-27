// Coletivas, rivalidades e o painel único de pressão externa.
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { VENUE_THEMES } from '../../../data/tournaments.ts';
import type { ArenaPressure, Tournament } from '../../../data/tournaments.ts';
import { clamp, decimalText, formatMoneyK } from '../../career.ts';
import { publishArticle, shiftFans } from '../../hltv/hltvEngine.ts';
import { again } from '../../hltv/tale.ts';
import { getBoardReport } from '../board.ts';
import type { BoardReport } from '../board.ts';
import { absDay, getDiary } from '../diary.ts';
import { absWeek, getUserClub, mean, pushInbox, shiftBoard, shiftChemistry, updateUserPlayers } from '../shared.ts';
import { momentOf, takesTheRoom } from '../story/aftermath.ts';
import { personOf, reunionOf } from '../story/people.ts';
import type { FmCareerState, FmMatchRecord, FmStar, InboxChoice, SponsorGoal } from '../types.ts';
import { getPersonalityTraits } from './scouting.ts';
import { getDepth, pct, withDepth } from './state.ts';
import type { ClubRivalry, PressAnswer, PressConference, PressRecall, PressTone } from './types.ts';

// ─── Rivalidade ──────────────────────────────────────────────────────────────

export const CLASSIC_HEAT = 45;
export const rivalryHeat = (state: FmCareerState, clubId: string) => getDepth(state).clubRivalries[clubId]?.heat ?? 0;

const PRESSURE: readonly ArenaPressure[] = ['BAIXA', 'MEDIA', 'ALTA', 'MAXIMA'];
/** Clássico aperta a arena um nível acima do que o torneio já tem. */
export const matchPressure = (state: FmCareerState, clubId: string, base: ArenaPressure): ArenaPressure =>
  (rivalryHeat(state, clubId) >= CLASSIC_HEAT ? PRESSURE[Math.min(PRESSURE.indexOf(base) + 1, PRESSURE.length - 1)] : base);

/** Esquenta ou esfria. Passar da marca de clássico vira notícia na caixa, uma vez por rival. */
export function shiftRivalry(state: FmCareerState, clubId: string, delta: number, reason: string): FmCareerState {
  const club = state.clubs.find((c) => c.id === clubId);
  const before = rivalryHeat(state, clubId);
  if (!club || clubId === state.userClubId || !delta || (before === 0 && delta < 0)) return state;
  const heat = pct(before + delta);
  const old = getDepth(state).clubRivalries[clubId];
  const announced = !!old?.announced || before >= CLASSIC_HEAT;
  const born = !announced && heat >= CLASSIC_HEAT;
  const rivalry: ClubRivalry = { ...old, clubId, heat, reason: delta > 0 ? reason : old?.reason ?? reason, lastAbsWeek: absWeek(state), ...((announced || born) && { announced: true }) };
  const next = withDepth(state, { clubRivalries: { ...getDepth(state).clubRivalries, [clubId]: rivalry } });
  return born ? pushInbox(next, {
    from: 'IMPRENSA', senderName: 'Mesa-redonda do CS', subject: `${getUserClub(state).name} x ${club.name} virou clássico`, link: 'HLTV', opponentId: clubId, choices: [],
    body: `${reason} A partir de agora, vencer vale mais para a torcida. Perder também.`,
  }) : next;
}

/** O jogo alimenta a rivalidade, e o clássico mexe com torcida e elenco. */
export function recordRivalryMatch(state: FmCareerState, record: FmMatchRecord, tournament: Tournament): FmCareerState {
  const won = record.result === 'V';
  const close = Math.abs(record.scoreUser - record.scoreOpponent) <= (record.bestOf ? 1 : 3);
  const classic = rivalryHeat(state, record.opponentId) >= CLASSIC_HEAT;
  const next = shiftRivalry(state, record.opponentId, 5 + (close ? 6 : 0) + (tournament.kind === 'MAJOR' ? 8 : 0) + (won ? 0 : 2),
    `${record.scoreUser}–${record.scoreOpponent} no ${tournament.name}.`);
  if (!classic) return next;
  return { ...updateUserPlayers(next, (p) => ({ ...p, morale: pct(p.morale + (won ? 2 : -2)) })), hltv: shiftFans(next.hltv, won ? 3 : -3) };
}

/** Sem jogo e sem declaração, a rivalidade esfria um ponto por semana. */
export function coolRivalries(state: FmCareerState): FmCareerState {
  const { clubRivalries } = getDepth(state);
  const now = absWeek(state);
  return withDepth(state, {
    clubRivalries: Object.fromEntries(Object.entries(clubRivalries)
      .map(([id, r]): [string, ClubRivalry] => [id, r.lastAbsWeek === now ? r : { ...r, heat: r.heat - 1 }]).filter(([, r]) => r.heat > 0)),
  });
}

// ─── Coletivas ───────────────────────────────────────────────────────────────

type Effects = Pick<PressAnswer, 'morale' | 'chemistry' | 'board' | 'fans' | 'rivalry'>;
const fx = (morale: number, chemistry: number, board: number, fans: number, rivalry: number): Effects => ({ morale, chemistry, board, fans, rivalry });

type Moment = 'VITORIA' | 'DERROTA' | 'ANTES';
const EFFECTS: Record<Moment, Record<PressTone, Effects>> = {
  VITORIA: { BLINDAR_ELENCO: fx(2, 3, 0, 1, 0), COBRAR_DESEMPENHO: fx(-2, 0, 3, 0, 0), TRASH_TALK: fx(3, 0, -2, 4, 16), HUMILDE_PROFISSIONAL: fx(1, 1, 1, 1, -4) },
  DERROTA: { BLINDAR_ELENCO: fx(4, 2, -3, -1, 0), COBRAR_DESEMPENHO: fx(-6, -2, 3, 1, 0), TRASH_TALK: fx(1, 0, -4, -2, 14), HUMILDE_PROFISSIONAL: fx(1, 1, 0, 1, -3) },
  ANTES: { BLINDAR_ELENCO: fx(3, 2, 0, 0, 0), COBRAR_DESEMPENHO: fx(-2, 0, 3, 1, 0), TRASH_TALK: fx(3, 0, -2, 5, 20), HUMILDE_PROFISSIONAL: fx(0, 1, 1, 0, -5) },
};
const TONES: PressTone[] = ['BLINDAR_ELENCO', 'COBRAR_DESEMPENHO', 'TRASH_TALK', 'HUMILDE_PROFISSIONAL'];
export const PRESS_TONE_LABEL: Record<PressTone, string> = {
  BLINDAR_ELENCO: 'Blindar o elenco', COBRAR_DESEMPENHO: 'Cobrar desempenho', TRASH_TALK: 'Provocar', HUMILDE_PROFISSIONAL: 'Humildade',
};

/** Fala e consequência de cada tom, conforme o momento. A primeira é a de sempre; as outras entram quando ela já saiu. */
const LINES: Record<Moment, Record<PressTone, (rival: string) => [label: string, outcome: string]>> = {
  VITORIA: {
    BLINDAR_ELENCO: () => ['O mérito é todo dos jogadores', 'O elenco se fechou ainda mais.'],
    COBRAR_DESEMPENHO: () => ['Vencemos, mas jogamos abaixo', 'A diretoria aprovou. O vestiário achou duro.'],
    TRASH_TALK: (r) => [`${r} não foi adversário hoje`, `O corte rodou a noite toda. ${r} guardou.`],
    HUMILDE_PROFISSIONAL: (r) => [`Respeito a ${r}, foi um jogo difícil`, 'Coletiva curta, postura elogiada.'],
  },
  DERROTA: {
    BLINDAR_ELENCO: () => ['A responsabilidade é minha', 'O elenco se sentiu protegido. A diretoria anotou.'],
    COBRAR_DESEMPENHO: () => ['Faltou entrega, e eles sabem', 'O recado chegou ao vestiário, e doeu.'],
    TRASH_TALK: (r) => [`${r} ganhou na sorte`, 'Virou meme antes de você sair da sala.'],
    HUMILDE_PROFISSIONAL: (r) => [`Mérito de ${r}, vamos trabalhar`, 'Sem polêmica, com crédito para a próxima.'],
  },
  ANTES: {
    BLINDAR_ELENCO: () => ['A pressão fica comigo, eles só jogam', 'O grupo entra mais leve.'],
    COBRAR_DESEMPENHO: () => ['É jogo para mostrar por que estão aqui', 'A régua subiu. A diretoria gostou.'],
    TRASH_TALK: (r) => [`${r} sabe que vai perder`, `A torcida foi à loucura. ${r} colou a frase na parede.`],
    HUMILDE_PROFISSIONAL: (r) => [`${r} merece respeito, fizemos a lição`, 'Nada para a imprensa usar.'],
  },
};

const PRESS_LIMIT = 20;

/** Outros jeitos de dizer a mesma coisa, para a frase e a manchete não se repetirem. Humildade não vira manchete. */
const MORE_LINES: Record<Moment, Partial<Record<PressTone, (rival: string, star?: string) => string[]>>> = {
  VITORIA: {
    BLINDAR_ELENCO: (_, star) => [...(star ? [`${star} apareceu, mas a vitória é dos cinco`] : []), 'Eles acreditaram até o fim'],
    COBRAR_DESEMPENHO: () => ['O placar foi melhor que o jogo', 'Assim não ganhamos de time grande'],
    TRASH_TALK: (r) => [`Esperava mais de ${r}`],
  },
  DERROTA: {
    BLINDAR_ELENCO: () => ['Quem escolheu o plano fui eu', 'Ninguém aqui desaprendeu a jogar'],
    COBRAR_DESEMPENHO: () => ['Esse nível não serve para este clube', 'Quero ver reação já no próximo treino'],
    TRASH_TALK: (r) => [`${r} não ganha da gente de novo`],
  },
  ANTES: {
    BLINDAR_ELENCO: () => ['Se der errado, cobrem de mim', 'Confio em cada um dos cinco'],
    COBRAR_DESEMPENHO: () => ['Hoje ninguém tem desculpa', 'Vaga de titular se ganha em jogo assim'],
    TRASH_TALK: (r) => [`Quero ver ${r} falar depois do jogo`],
  },
};
/** A frase que faz mais tempo que não aparece na sala. */
function freshLabel(state: FmCareerState, moment: Moment, tone: PressTone, rival: string, star?: string): string {
  const lines = [LINES[moment][tone](rival)[0], ...(MORE_LINES[moment][tone]?.(rival, star) ?? [])];
  const heard = getDepth(state).press.flatMap((p) => p.answers.filter((a) => a.tone === p.answeredTone).map((a) => a.label));
  const age = (x: string) => { const at = heard.indexOf(x); return at < 0 ? Infinity : at; };
  return lines.reduce((best, x) => (age(x) > age(best) ? x : best));
}

/** Abre a coletiva e a carta que leva a ela. A mesma resposta vale pelos dois caminhos. */
function openPress(state: FmCareerState, draft: Pick<PressConference, 'kind' | 'question' | 'recall'>, moment: Moment, opponent: { id: string; name: string }, sender: string, subject: string, star?: string): FmCareerState {
  const ethic = mean(getUserClub(state).players.map((p) => getPersonalityTraits(p.id).workEthic));
  const answers = TONES.map((tone): PressAnswer => {
    const [, outcome] = LINES[moment][tone](opponent.name);
    const label = freshLabel(state, moment, tone, opponent.name, star);
    const effects = EFFECTS[moment][tone];
    // Elenco profissional aguenta cobrança.
    return { tone, label, outcome, ...effects, morale: effects.morale + (tone === 'COBRAR_DESEMPENHO' && ethic >= 58 ? 2 : 0) };
  });
  const press: PressConference = {
    ...draft, id: `coletiva-${state.nextSerial}`, season: state.season, week: state.week, opponentId: opponent.id, opponentName: opponent.name, answers, answeredTone: null,
  };
  const next = withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { press: [press, ...getDepth(state).press].slice(0, PRESS_LIMIT) });
  return pushInbox(next, {
    from: 'IMPRENSA', senderName: sender, subject, body: press.question, pressId: press.id, opponentId: opponent.id,
    choices: answers.map((a): InboxChoice => ({ id: a.tone, label: a.label, moraleDelta: a.morale, chemistryDelta: a.chemistry, boardDelta: a.board, responseSummary: a.outcome })),
  });
}

/** Semanas em que uma provocação ainda é lembrada. */
const WORD_WEEKS = 26;
const answerOf = (press: PressConference) => press.answers.find((a) => a.tone === press.answeredTone);
/** A última provocação do técnico a este clube. */
const lastWord = (state: FmCareerState, clubId: string) => getDepth(state).press
  .find((p) => p.opponentId === clubId && p.answeredTone === 'TRASH_TALK' && absWeek(state) - absWeek(p) <= WORD_WEEKS);

/** A provocação a este clube que o placar ainda não cobrou, como saiu na coletiva. */
export function openTaunt(state: FmCareerState, clubId: string): string | undefined {
  const word = lastWord(state, clubId);
  return word && !word.settled ? answerOf(word)?.label : undefined;
}

/** O que a frase rende quando o placar dá razão a ela, e o que custa quando não dá. */
const WORD_KEPT = { fans: 3, board: 1 };
const WORD_LOST = { fans: -4, board: -2 };

/** O placar cobra a provocação que estava no ar, uma vez. */
function settleWord(state: FmCareerState, clubId: string, won: boolean): { state: FmCareerState; recall?: PressRecall } {
  const word = lastWord(state, clubId);
  const label = openTaunt(state, clubId);
  if (!word || !label) return { state };
  const { fans, board } = won ? WORD_KEPT : WORD_LOST;
  const next = withDepth(shiftBoard({ ...state, hltv: shiftFans(state.hltv, fans) }, board), {
    press: getDepth(state).press.map((p) => (p.id === word.id ? { ...p, settled: true } : p)),
  });
  return { state: next, recall: { label, season: word.season, week: word.week, kept: won, fans, board } };
}

/** Por onde a conversa começa quando o jogo virou assunto. */
const TOPIC_QUESTION: Partial<Record<NonNullable<FmMatchRecord['topic']>, (rival: string, star?: FmStar) => string>> = {
  VIRADA: (r) => `Estava perdido contra ${r}. O que mudou na pausa?`,
  COLAPSO: (r) => `O jogo estava na mão contra ${r}. O que aconteceu?`,
  ZEBRA: (r) => `Quase ninguém apostava em vocês contra ${r}. O que o mundo não viu?`,
  CLUTCH: (r, star) => (star?.feat === 'CLUTCH' ? `O 1v${star.n} de ${star.nick} contra ${r} vai rodar a semana inteira. Dá para treinar um lance assim?` : 'Que clutch foi aquele? Dá para treinar um lance assim?'),
  MAJOR: () => 'É Major. O que pesa mais, a arena ou a camisa?',
};

/** Coletiva depois da partida, quando há o que perguntar: primeiro o que o técnico disse, depois o clássico e o que o jogo teve. */
export function sendPressConference(input: FmCareerState, last: FmMatchRecord, tournament: Tournament): FmCareerState {
  // O fim de semana tem várias séries: a provocação vale contra quem ela citou, na ordem em que os jogos saíram.
  const played = input.matchHistory.filter((m) => m.season === last.season && m.week === last.week && m.tournamentId === last.tournamentId).reverse();
  const { state, recall } = played.reduce<ReturnType<typeof settleWord>>((acc, m) => {
    const next = settleWord(acc.state, m.opponentId, m.result === 'V');
    return { state: next.state, recall: next.recall ?? acc.recall };
  }, { state: closeOpenPress(input) });
  // Antes do clássico já houve coletiva: depois dele, só para cobrar a frase.
  const spoke = getDepth(state).press.some((p) => p.kind === 'PRE_CLASSICO' && p.season === last.season && p.week === last.week);
  const classic = recall || spoke ? undefined : played.findLast((m) => rivalryHeat(state, m.opponentId) >= CLASSIC_HEAT);
  // A taça vem antes de qualquer outra pergunta, até do clássico que ficou no caminho dela.
  const title = !recall && last.place?.[1] === 1 && tournament.kind !== 'MAJOR';
  const match = title ? last : classic ?? last;
  const won = match.result === 'V';
  // LAN de estúdio não tem cidade no cadastro.
  const where = tournament.lan && tournament.venue !== 'bootcamp' ? `em ${VENUE_THEMES[tournament.venue].city}` : 'no servidor';
  const streak = state.matchHistory.findIndex((m) => m.result !== last.result);
  const run = streak < 0 ? state.matchHistory.length : streak;
  // A sequência vira assunto na semana em que chega a três.
  const reached = run >= 3 && run - played.length < 3;
  const question = recall ? (recall.kept ? `Você disse “${recall.label}” e cumpriu. O que diz agora?` : `Você disse “${recall.label}” e o placar respondeu. Retira a frase?`)
    : classic ? (won ? `O clássico é de vocês. Algum recado para ${match.opponentName}?` : `Perder justo para ${match.opponentName}. Como fica o vestiário?`)
    : (match.topic && TOPIC_QUESTION[match.topic]?.(match.opponentName, match.star)) ?? (reached && (won ? `São ${run} vitórias seguidas. Até onde vai?` : `São ${run} derrotas seguidas. O que está faltando?`));
  // Jogo sem assunto não abre a sala, e a taça, a queda e a goleada têm conversa própria.
  if (!question || (!recall && takesTheRoom(momentOf(state)))) return state;
  return openPress(state, { kind: 'POS_JOGO', ...(recall && { recall }), question: `${match.scoreUser}–${match.scoreOpponent} ${where}. ${title ? `Campeões do ${tournament.name}. Onde este time pode chegar?` : question}` }, won ? 'VITORIA' : 'DERROTA',
    { id: match.opponentId, name: match.opponentName }, tournament.name, won ? `Coletiva: vitória sobre ${match.opponentName}` : `Coletiva: derrota para ${match.opponentName}`, match.star?.nick);
}

/** Dias em que um print da rede ainda rende pergunta. */
const PRINT_DAYS = 21;
/** Coletiva antes de clássico, de reencontro com quem foi provocado, de mata-mata de Major ou de arena lotada. */
export function sendPreMatchPress(state: FmCareerState, tournament: Tournament | null, opponent: RealClub | null): FmCareerState {
  if (!tournament || !opponent) return state;
  const classic = rivalryHeat(state, opponent.id) >= CLASSIC_HEAT;
  const word = lastWord(state, opponent.id);
  const label = word && answerOf(word)?.label;
  // A primeira vez contra o clube que demitiu o técnico pede a conversa, mesmo sem clássico.
  const stint = state.past?.find((x) => x.clubId === opponent.id);
  const back = stint && !state.matchHistory.some((m) => m.opponentId === opponent.id) ? reunionOf(state, opponent.id) : null;
  if (back) {
    const mate = back.close[0] ?? back.cold[0];
    const ask = !mate ? 'O que passa pela cabeça?' : back.close[0] ? `${mate} ainda fala bem de você. Muda alguma coisa em campo?` : `${mate} não guardou boa lembrança. Muda alguma coisa em campo?`;
    return openPress(state, { kind: 'PRE_CLASSICO', question: `Você comandou ${opponent.name} e saiu demitido. ${ask}` }, 'ANTES', opponent, tournament.name, `Coletiva: o reencontro com ${opponent.name}`);
  }
  // Xingamento que virou print é a primeira pergunta de quem entra na sala.
  const { story } = state.immersion.phone;
  const print = story?.print;
  if (print && !print.asked && absDay(state) - print.day <= PRINT_DAYS) {
    const told = { ...state, immersion: { ...state.immersion, phone: { ...state.immersion.phone, story: { ...story, print: { ...print, asked: true as const } } } } };
    return openPress(told, { kind: 'PRE_CLASSICO', question: `O print da sua resposta a ${print.who} rodou a semana. Passou do ponto?` }, 'ANTES', opponent, tournament.name, 'Coletiva: o print da rede');
  }
  if (!classic && !label && tournament.majorStage !== 'LEGENDS' && tournament.pressure !== 'MAXIMA') return state;
  const question = label ? `Da última vez você disse “${label}”. Repete?`
    : classic ? `É clássico contra ${opponent.name}. O clima esquentou de vez?`
    : `${tournament.name}, ${VENUE_THEMES[tournament.venue].arena} cheia e ${opponent.name} pela frente. O time está pronto?`;
  return openPress(state, { kind: 'PRE_CLASSICO', question }, 'ANTES', opponent, tournament.name, `Coletiva: antes de enfrentar ${opponent.name}`);
}

/** A primeira coletiva do técnico no clube, na véspera da estreia: a pergunta é sobre o que ele decidiu do elenco. */
export const askFirstPress = (state: FmCareerState, question: string, opponent: RealClub): FmCareerState =>
  openPress(state, { kind: 'PRE_CLASSICO', question }, 'ANTES', opponent, 'Mesa-redonda do CS', 'A sua primeira coletiva no clube');

/** Moral que a cobrança em público tira a mais de quem trava com ela. */
export const FROZEN_MORALE = -4;
/** Quem do elenco trava quando é cobrado na frente das câmeras. */
export const frozenByPress = (state: FmCareerState): RealPlayer[] => getUserClub(state).players.filter((p) => personOf(p).nerve === 'COBRANCA');

/** Responde uma vez: moral, entrosamento, diretoria, torcida, rivalidade e manchete. Marca também a carta. */
export function answerPressConference(state: FmCareerState, pressId: string, tone: PressTone): FmCareerState {
  const press = getDepth(state).press.find((p) => p.id === pressId);
  const answer = press?.answers.find((a) => a.tone === tone);
  if (!press || press.answeredTone || !answer) return state;
  const frozen = new Set(tone === 'COBRAR_DESEMPENHO' ? frozenByPress(state).map((p) => p.id) : []);
  let next = updateUserPlayers(state, (p) => ({ ...p, morale: pct(p.morale + answer.morale + (frozen.has(p.id) ? FROZEN_MORALE : 0)) }));
  next = shiftBoard(shiftChemistry(next, answer.chemistry), answer.board);
  next = {
    ...withDepth(next, { press: getDepth(next).press.map((p) => (p.id === pressId ? { ...p, answeredTone: tone } : p)) }),
    hltv: shiftFans(next.hltv, answer.fans),
    inbox: next.inbox.map((m) => (m.pressId === pressId ? { ...m, read: true, answered: true, answerSummary: answer.outcome } : m)),
  };
  const before = getDepth(state).clubRivalries[press.opponentId]?.taunts;
  const taunts = (before?.season === state.season ? before.times : 0) + 1;
  // Humildade não rende manchete.
  if (tone !== 'HUMILDE_PROFISSIONAL') {
    const us = getUserClub(state).name;
    // Da segunda provocação ao mesmo clube em diante, a notícia é a insistência, e a frase vai para dentro do texto.
    const told = tone === 'TRASH_TALK' && taunts > 1 ? { tale: { code: 'PROVOCA_BIS' as const, say: [], w: { club: us, rival: press.opponentName, ...again(taunts) } }, lead: `“${answer.label}”, disse o técnico. ${answer.outcome}` }
      : { headline: tone === 'TRASH_TALK' ? `“${answer.label}”: técnico de ${us} provoca ${press.opponentName}` : `“${answer.label}”, diz o técnico de ${us}`, lead: answer.outcome };
    next = { ...next, hltv: publishArticle(next.hltv, { season: state.season, week: state.week, day: getDiary(state).day }, {
      kind: 'ENTREVISTA', weight: tone === 'TRASH_TALK' ? 2 : 1, clubIds: [state.userClubId, press.opponentId], ...told, paragraphs: [press.question],
    }, tone === 'COBRAR_DESEMPENHO' ? 'RUIM' : 'NEUTRO') };
  }
  next = shiftRivalry(next, press.opponentId, answer.rivalry, `“${answer.label}”, disse o técnico na coletiva.`);
  const { clubRivalries } = getDepth(next);
  const rivalry = clubRivalries[press.opponentId];
  if (tone === 'TRASH_TALK' && rivalry) next = withDepth(next, { clubRivalries: { ...clubRivalries, [press.opponentId]: { ...rivalry, taunts: { season: state.season, times: taunts } } } });
  const by = (read: (s: FmCareerState) => number) => Math.round(read(next) - read(state));
  const moved = {
    morale: by((s) => mean(getUserClub(s).players.map((p) => p.morale))), chemistry: by((s) => s.chemistry), board: by((s) => s.board.confidence),
    fans: by((s) => s.hltv.fanSupport), rivalry: by((s) => rivalryHeat(s, press.opponentId)),
  };
  return withDepth(next, { press: getDepth(next).press.map((p) => (p.id === pressId ? { ...p, moved } : p)) });
}

/** Pergunta vence com o jogo seguinte: a de antes dele e a que sobrou do jogo anterior. */
function closeOpenPress(state: FmCareerState): FmCareerState {
  const late = new Set(getOpenPress(state).map((p) => p.id));
  return !late.size ? state : {
    ...state, inbox: state.inbox.map((m) => (m.pressId && late.has(m.pressId) ? { ...m, answered: true, answerSummary: 'O jogo passou, e a pergunta ficou sem resposta.' } : m)),
  };
}

export const getOpenPress = (state: FmCareerState): PressConference[] => {
  // A carta já saiu da caixa: a coletiva passou.
  const open = new Set(state.inbox.flatMap((m) => (m.pressId && !m.answered ? [m.pressId] : [])));
  return getDepth(state).press.filter((p) => !p.answeredTone && open.has(p.id));
};

// ─── Pressão externa ─────────────────────────────────────────────────────────

export interface SponsorGoalView extends SponsorGoal {
  /** 0..100. */
  progressPct: number;
  progressLabel: string;
  weeksLeft: number;
  /** Prazo curto e meta longe. */
  atRisk: boolean;
  /** O que acontece nos dois finais. */
  stakes: string;
}

/** Metas de patrocinador com progresso pronto para a tela. Bônus e penalidade são pagos pela diretoria. */
export function getSponsorGoalViews(state: FmCareerState): SponsorGoalView[] {
  const now = absWeek(state);
  return state.boardroom.goals.map((g) => {
    const start = Math.max(g.target, state.boardroom.startRank);
    const progressPct = g.status === 'CUMPRIDA' ? 100 : Math.round(pct(
      g.kind === 'TOP_VRS' ? (g.progress <= g.target ? 100 : (100 * (start + 1 - g.progress)) / (start + 1 - g.target))
        : g.kind === 'RATING_MEDIO' ? (g.samples ? 100 * clamp((g.progress - (g.target - 0.2)) / 0.2, 0, 1) : 0) : (100 * g.progress) / g.target,
    ));
    const weeksLeft = g.status === 'ATIVA' ? Math.max(0, g.deadlineAbsWeek - now + 1) : 0;
    return {
      ...g, progressPct, weeksLeft, atRisk: g.status === 'ATIVA' && weeksLeft <= 4 && progressPct < 70,
      progressLabel: g.kind === 'TOP_VRS' ? `#${g.progress} de #${g.target}` : g.kind === 'RATING_MEDIO' ? (g.samples ? `${decimalText(g.progress)} de ${decimalText(g.target)}` : 'Sem partidas ainda') : `${g.progress} de ${g.target}`,
      stakes: g.advance ? `Com elas, os ${formatMoneyK(g.advance.k)} ficam e a confiança volta ${g.confidenceReward}. Sem elas, o dinheiro volta ao conselho e a confiança cai ${g.confidencePenalty}.`
        : `Cumprir paga ${formatMoneyK(g.rewardK)} e +${g.confidenceReward} de confiança. Falhar custa ${g.confidencePenalty}.`,
    };
  });
}

export interface RivalryView extends ClubRivalry { name: string; classic: boolean; played: number; lost: number; isNext: boolean }

export function getClubRivalries(state: FmCareerState): RivalryView[] {
  return Object.values(getDepth(state).clubRivalries).flatMap((r) => {
    const club = state.clubs.find((c) => c.id === r.clubId);
    const past = state.immersion.hall.rivalries.find((h) => h.clubId === r.clubId);
    return club ? [{ ...r, name: club.name, classic: r.heat >= CLASSIC_HEAT, played: past?.played ?? 0, lost: past?.lost ?? 0, isNext: state.nextOpponentId === r.clubId }] : [];
  }).sort((a, b) => b.heat - a.heat);
}

export interface ExternalPressure {
  /** 0..100: diretoria, torcida, patrocinador e clássico somados. */
  index: number;
  level: 'TRANQUILA' | 'MODERADA' | 'ALTA' | 'SUFOCANTE';
  board: BoardReport;
  fans: { support: number; label: string };
  goals: SponsorGoalView[];
  hotRivalries: RivalryView[];
  openPress: PressConference[];
}

/** Tudo que vem de fora do servidor, em um painel. */
export function getExternalPressure(state: FmCareerState): ExternalPressure {
  const board = getBoardReport(state);
  const support = state.hltv.fanSupport;
  const goals = getSponsorGoalViews(state).filter((g) => g.status === 'ATIVA');
  const rivalries = getClubRivalries(state);
  const index = Math.round(pct(
    board.orgPressure * 0.5 + (100 - support) * 0.3 + goals.filter((g) => g.atRisk).length * 5 + (rivalries.find((r) => r.isNext)?.heat ?? 0) * 0.1,
  ));
  return {
    index, level: index >= 70 ? 'SUFOCANTE' : index >= 50 ? 'ALTA' : index >= 30 ? 'MODERADA' : 'TRANQUILA', board,
    fans: { support, label: support >= 75 ? 'Torcida em festa' : support >= 50 ? 'Torcida ao lado' : support >= 30 ? 'Torcida impaciente' : 'Torcida em protesto' },
    goals, hotRivalries: rivalries.filter((r) => r.classic), openPress: getOpenPress(state),
  };
}
