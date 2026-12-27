// Diretoria: metas de patrocinador, ultimato, pressão da organização e finanças projetadas.
// A confiança mora em state.board.confidence; aqui ficam as metas e o ultimato.
import { partnersOf } from '../../data/partners.ts';
import { REAL_CLUBS, yearGoal } from '../../data/realTeams.ts';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import { gatePct, rentK } from './base/rules.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { clamp, decimalText, formatMoneyK } from '../career.ts';
import { tellDeadline } from './news.ts';
import { absWeek, book, getUserClub, isBuilding, mean, pushInbox, pushNews, rungOf, shiftBoard, updateClub, updateUserPlayers, syncFinances, weekOfYear } from './shared.ts';
import type {
  BoardNote, BoardroomState, BoardWeight, DismissalRisk, FmCareerState, FmLedgerCategory, FmMatchRecord, SponsorGoal, SponsorGoalKind, Ultimatum, YearVerdict,
} from './types.ts';
import { judgeYear, yearAsk } from './yearAsk.ts';

// ─── Splits ──────────────────────────────────────────────────────────────────

/** Última semana de cada split. Cada um termina na pausa ou no fim do ano e tem um Major dentro. */
export const SPLIT_ENDS = [10, 19, SEASON_WEEKS];
export const splitOf = (week: number) => SPLIT_ENDS.findIndex((end) => week <= end);
export const isSplitStart = (week: number) => week === 1 || SPLIT_ENDS.includes(week - 1);

// ─── Risco e pressão ─────────────────────────────────────────────────────────

export const ULTIMATUM_BELOW = 18;
const ULTIMATUM_WEEKS = 4;
const ULTIMATUM_WINS = 2;
/** Séries que o prazo precisa ter tido para julgar alguém. Com menos, ele estica uma vez. */
const ULTIMATUM_SERIES = 3;
/** O que o prazo de save antigo tira, no lugar do cargo: por cento do patrocínio e pontos de moral de cada jogador. A carta e a página dizem estes números. */
export const ULTIMATUM_COST = { sponsorPct: 10, morale: 6 } as const;
/** Semanas que ainda dão para jogar, contando a de hoje: o prazo só vence na segunda depois da última. */
const weeksToPlay = (state: FmCareerState, deadlineAbsWeek: number) => Math.max(0, deadlineAbsWeek - absWeek(state) + 1);

/** O pior degrau é o ultimato: prazo vencido custa o cargo. */
export const RISK_LABEL: Record<DismissalRisk, string> = {
  SEGURO: 'Diretoria tranquila', ATENCAO: 'Diretoria atenta', PRESSAO: 'Diretoria cobrando', ULTIMATO: 'Ultimato em vigor',
};

const losingStreak = (state: FmCareerState) => {
  const firstWin = state.matchHistory.findIndex((m) => m.result === 'V');
  return firstWin < 0 ? state.matchHistory.length : firstWin;
};

/** 0..100: confiança baixa, caixa negativo, derrotas seguidas e metas perdidas na temporada. */
export function computeOrgPressure(state: FmCareerState): number {
  const failed = state.boardroom.goals.filter((g) => g.status === 'FALHOU' && g.season === state.season).length;
  return Math.round(clamp(
    (100 - state.board.confidence) * 0.75 + (getUserClub(state).balanceK < 0 ? 18 : 0) + Math.min(5, losingStreak(state)) * 4 + failed * 6, 0, 100,
  ));
}

export function getDismissalRisk(state: FmCareerState): DismissalRisk {
  const { confidence } = state.board;
  if (state.boardroom.ultimatum || confidence < ULTIMATUM_BELOW) return 'ULTIMATO';
  if (confidence < 35 || (confidence < 55 && getUserClub(state).balanceK < 0)) return 'PRESSAO';
  return confidence < 55 ? 'ATENCAO' : 'SEGURO';
}

/** Confiança que some a cada mês fechado com o caixa negativo. */
export const DEBT_MONTH = 8;

/** Moral que a cobrança tira do time quando passa do ponto. */
export const PRESSURE_LIMIT = 65;
export const orgMoraleShift = (state: FmCareerState): number => -Math.round(Math.max(0, computeOrgPressure(state) - PRESSURE_LIMIT) * 0.15);

/** No ultimato a diretoria não assina cheque: compra, troca, empréstimo e agente livre param. */
export const isMarketFrozen = (state: FmCareerState) => state.boardroom.ultimatum !== null;

// ─── Metas de patrocinador ───────────────────────────────────────────────────

/** Degraus de ranking que um patrocinador coloca em contrato. */
const RANK_STEPS = [1, 3, 5, 8, 12, 15, 20, 25, 30, 35, 42, 50, 60, 75, 90, 105, 120, 140];

/** Vitórias pedidas por split, com cada evento valendo de duas a seis séries. */
const LAN_WINS = 8;
const WINS = 12;

/** Última semana absoluta do split. Quase no fim, vale a do próximo. */
export function splitDeadline(state: Pick<FmCareerState, 'season' | 'week'>): number {
  const split = splitOf(state.week);
  const end = SPLIT_ENDS[split] - state.week < 3 ? split + 1 : split;
  return (state.season - 1) * SEASON_WEEKS + (end < SPLIT_ENDS.length ? SPLIT_ENDS[end] : SEASON_WEEKS + SPLIT_ENDS[0]);
}
/** Unidade do bônus de meta, na medida do patrocínio. */
export const goalBaseK = (state: FmCareerState) => Math.max(8, Math.round(getUserClub(state).monthlySponsorK * 0.4));

/** Idade até a qual um titular conta como jovem para o conselho. */
export const YOUNG_AGE = 21;
const youngStarters = (state: FmCareerState) => getUserClub(state).players.filter((p) => p.isStarter && p.age <= YOUNG_AGE).length;

/** Quem assina a meta que saiu de uma conversa: o próprio conselho, que não é patrocinador. */
const COUNCIL = 'Conselho do clube';
/** Metas que contam a cada série e fecham ao bater o alvo. */
const COUNTED: readonly SponsorGoalKind[] = ['VITORIAS', 'VITORIAS_LAN', 'TITULOS', 'JOVENS'];

/** Meta que nasceu do que o técnico disse. Fica em goals[0]. */
export function addPledgedGoal(state: FmCareerState, draft: Pick<SponsorGoal, 'kind' | 'target' | 'rewardK' | 'confidenceReward' | 'confidencePenalty' | 'deadlineAbsWeek' | 'arcId' | 'young' | 'advance'>): FmCareerState {
  const { kind, target, young = 1 } = draft;
  const label = kind === 'TITULOS' ? 'Levantar uma taça' : kind === 'JOVENS' ? `Jogar ${target} séries com ${young} de até ${YOUNG_AGE} anos no time` : `Vencer ${target} séries oficiais`;
  const goal: SponsorGoal = { ...draft, id: `meta-${state.nextSerial}`, season: state.season, sponsor: COUNCIL, label, progress: 0, samples: 0, status: 'ATIVA' };
  return { ...state, nextSerial: state.nextSerial + 1, boardroom: { ...state.boardroom, goals: [goal, ...state.boardroom.goals].slice(0, GOAL_LIMIT) } };
}

/** A meta de vitórias do patrocinador. É ela que a conversa com o conselho aperta ou alivia. */
export const winsGoal = (state: FmCareerState) =>
  state.boardroom.goals.find((g) => g.status === 'ATIVA' && !g.arcId && !g.advance && (g.kind === 'VITORIAS' || g.kind === 'VITORIAS_LAN'));

// ─── Adiantamento ────────────────────────────────────────────────────────────

/**
 * A confiança é crédito: acima de `floor` cada ponto vale uma parte do patrocínio de um mês, e em 100 ele sai inteiro.
 * O pedido custa `cost` na hora. Com as vitórias ela volta; sem elas o dinheiro volta e a confiança cai mais `penalty`.
 */
export const ADVANCE = { from: 55, floor: 40, cost: 20, penalty: 10 } as const;
/** Vitórias por semana de quem ainda não tem história no save, por tamanho do clube. Medido em 13 clubes. */
const USUAL_WINS = { 1: 2.6, 2: 2, 3: 1.1 };
/** Semanas que dizem o ritmo do time, e quanto a mais o conselho pede dele. */
const PACE_WEEKS = 8;
const STRETCH = 1.05;
const MIN_WINS = 3;

export interface BoardAdvance {
  amountK: number;
  /** Quanto cada ponto de confiança acrescenta ao pedido. */
  pointK: number;
  /** A meta que vem junto: vitórias em séries até o prazo. */
  wins: number;
  /** Quantas viriam no ritmo de hoje. */
  pace: number;
  deadlineAbsWeek: number;
  /** Por que o conselho não atende hoje. Um pedido por split: `opensAbsWeek` diz quando ele volta a abrir. */
  blocked: 'ULTIMATUM' | 'SPLIT' | 'LOW' | null;
  opensAbsWeek: number;
}

/** O ritmo do time: vitórias por semana nas últimas semanas. */
export const winsPerWeek = (state: FmCareerState): number => {
  const now = absWeek(state);
  if (now - PACE_WEEKS < 1) return USUAL_WINS[getUserClub(state).tier];
  return state.matchHistory.filter((m) => m.result === 'V' && absWeek(m) >= now - PACE_WEEKS && absWeek(m) < now).length / PACE_WEEKS;
};

/** O que o conselho adianta hoje, e o que pede em troca. */
export function boardAdvance(state: FmCareerState): BoardAdvance {
  const { confidence } = state.board;
  const now = absWeek(state);
  const pointK = getUserClub(state).monthlySponsorK / (100 - ADVANCE.floor);
  const deadlineAbsWeek = splitDeadline(state);
  const pace = (deadlineAbsWeek - now + 1) * winsPerWeek(state);
  const last = state.boardroom.goals.find((g) => g.advance && g.deadlineAbsWeek >= now);
  return {
    amountK: Math.max(1, Math.round(pointK * Math.max(0, confidence - ADVANCE.floor))), pointK, deadlineAbsWeek,
    pace: Math.round(pace), wins: Math.max(MIN_WINS, Math.ceil(pace * STRETCH)),
    blocked: state.boardroom.ultimatum ? 'ULTIMATUM' : last ? 'SPLIT' : confidence < ADVANCE.from ? 'LOW' : null,
    opensAbsWeek: last ? last.deadlineAbsWeek + 1 : now,
  };
}

/** Pede o adiantamento: o dinheiro entra hoje, a confiança sai hoje e a meta fica aberta até o fim do split. */
export function askAdvance(state: FmCareerState): FmCareerState {
  const { amountK, wins, deadlineAbsWeek, blocked } = boardAdvance(state);
  if (blocked) return state;
  const pledged = addPledgedGoal(state, {
    kind: 'VITORIAS', target: wins, rewardK: 0, confidenceReward: ADVANCE.cost, confidencePenalty: ADVANCE.penalty, deadlineAbsWeek, advance: { k: amountK, abs: absWeek(state) },
  });
  return pushNews(shiftBoard(book(pledged, 'Adiantamento do conselho', amountK, 'PATROCINIO'), -ADVANCE.cost), {
    category: 'Equipe', title: `O conselho adianta ${formatMoneyK(amountK)}`, body: `Em troca, ${wins} séries vencidas até a semana ${weekOfYear(deadlineAbsWeek)}.`,
  });
}

/** O adiantamento chegou à meta ou ao prazo: a conta quita ou o dinheiro volta. A carta lembra o pedido. */
function closeAdvance(state: FmCareerState, goal: SponsorGoal, done: boolean): FmCareerState {
  const { k, abs } = goal.advance!;
  const asked = `Na semana ${weekOfYear(abs)} você pediu ${formatMoneyK(k)} adiantados e prometeu vencer ${goal.target} séries.`;
  const settled = done ? shiftBoard(state, goal.confidenceReward) : shiftBoard(book(state, 'Devolução do adiantamento', -k, 'PATROCINIO'), -goal.confidencePenalty);
  const [title, body] = done
    ? ['Adiantamento quitado', `${asked} Elas vieram: o dinheiro é do clube e a confiança da diretoria sobe ${goal.confidenceReward}.`]
    : ['O conselho cobra o adiantamento', `${asked} Foram ${goal.progress}: ${formatMoneyK(k)} saem do caixa e a confiança da diretoria cai ${goal.confidencePenalty}.`];
  return pushInbox(pushNews(settled, { category: 'Equipe', title, body }), { from: 'DIRETORIA', senderName: goal.sponsor, subject: title, body, link: 'FINANCAS', choices: [] });
}

const ratingLabel = (target: number) => `Manter o rating médio do time em ${decimalText(target)} ou mais`;
/** Save antigo escreveu o alvo com ponto. Com o texto em dia, a mesma referência. */
export function freshGoalText(state: FmCareerState): FmCareerState {
  const old = (g: SponsorGoal) => g.kind === 'RATING_MEDIO' && g.label !== ratingLabel(g.target);
  const { boardroom } = state;
  return boardroom.goals.some(old) ? { ...state, boardroom: { ...boardroom, goals: boardroom.goals.map((g) => (old(g) ? { ...g, label: ratingLabel(g.target) } : g)) } } : state;
}

/** Três metas por split, na medida do clube. */
export function createSponsorGoals(state: FmCareerState): SponsorGoal[] {
  const club = getUserClub(state);
  const split = splitOf(state.week);
  const deadlineAbsWeek = splitDeadline(state);
  const baseK = goalBaseK(state);
  const partners = partnersOf(club.id, club.vrsRank);
  // Clube de base quase não pisa em arena: a meta dele é vencer onde joga.
  const winsKind: SponsorGoalKind = club.vrsRank <= 20 ? 'VITORIAS_LAN' : 'VITORIAS';
  const rankTarget = [...RANK_STEPS].reverse().find((r) => r < club.vrsRank) ?? 1;
  const ratingTarget = club.vrsRank <= 8 ? 1.08 : club.vrsRank <= 20 ? 1.04 : 1;
  const goal = (i: number, kind: SponsorGoalKind, target: number, label: string, weight: number): SponsorGoal => ({
    id: `meta-${state.season}-${split}-${kind}`, season: state.season, kind, label, target, progress: 0, samples: 0,
    sponsor: partners[i], deadlineAbsWeek,
    rewardK: Math.round(baseK * weight), confidenceReward: Math.round(5 * weight), confidencePenalty: Math.round(4 * weight), status: 'ATIVA',
  });
  return [
    { ...goal(0, 'TOP_VRS', rankTarget, rankTarget === 1 ? 'Chegar ao topo do VRS' : `Atingir o top ${rankTarget} do VRS`, 1.5), progress: club.vrsRank },
    winsKind === 'VITORIAS_LAN' ? goal(1, winsKind, LAN_WINS, `Vencer ${LAN_WINS} séries em LAN`, 1.2) : goal(1, winsKind, WINS, `Vencer ${WINS} séries oficiais`, 1.2),
    goal(2, 'RATING_MEDIO', ratingTarget, ratingLabel(ratingTarget), 1),
  ];
}

/** O que a diretoria pede para o ano, a partir de onde o clube está. */
const yearTarget = (state: FmCareerState): Pick<BoardroomState, 'startRank' | 'startAbsWeek' | 'expectedRank'> => {
  const { vrsRank: rank } = getUserClub(state);
  return { startRank: rank, startAbsWeek: absWeek(state), expectedRank: yearGoal(rank) };
};

export const createBoardroom = (state: FmCareerState): BoardroomState => ({ goals: createSponsorGoals(state), ultimatum: null, ...yearTarget(state) });

/** O que cada posição do ranking valia por mês no começo da carreira, na média dos vizinhos. */
const RANK_SPONSOR = [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank).map((c) => c.monthlySponsorK);
export const marketSponsorK = (rank: number): number => Math.round(mean(RANK_SPONSOR.slice(Math.max(0, rank - 3), rank + 2)));

// ─── O pedido do ano ─────────────────────────────────────────────────────────

/** Confiança que o pedido do ano vale. Quem bate antes da hora recebe `early` no dia e o resto na virada. */
export const YEAR_TRUST = { met: 10, missed: -12, early: 6 } as const;
/** Antes da hora: tantas semanas seguidas com tudo cumprido, até esta semana do ano. */
export const EARLY_ASK = { weeks: 3, until: 20 } as const;

const askText = (rank: number) => (rank === 1 ? 'Terminar o ano no topo do VRS' : `Atingir o top ${rank} do VRS`);

/** O que a virada faz com a confiança e com o patrocínio do mês, para cada fim do pedido, na posição de agora. */
export function yearTerms(state: FmCareerState, verdict: YearVerdict): { trust: number; sponsorK: number } {
  const { monthlySponsorK: now, vrsRank } = getUserClub(state);
  const worth = marketSponsorK(vrsRank), half = Math.round((now + worth) / 2);
  const good = { trust: YEAR_TRUST.met, sponsorK: Math.max(worth, half) };
  // O pedido do ano já veio: falhar no maior não tira nada dele.
  if (state.boardroom.met) return verdict === 'CUMPRIU' ? good : { ...good, trust: YEAR_TRUST.met - YEAR_TRUST.early };
  if (verdict === 'CUMPRIU') return good;
  return verdict === 'NAO' ? { trust: YEAR_TRUST.missed, sponsorK: Math.min(now, half) } : { trust: 0, sponsorK: half };
}

/** Virada do ano: a diretoria paga ou cobra o pedido que acabou e faz o próximo. O que ainda corre fica como está. */
export function openBoardYear(state: FmCareerState, verdict: YearVerdict): FmCareerState {
  const { trust, sponsorK } = yearTerms(state, verdict);
  const next = updateClub(state, state.userClubId, (c) => ({ ...c, monthlySponsorK: sponsorK }));
  if (verdict === 'CORRE') return next;
  const paid = noteBoard(next, trust, { kind: state.boardroom.met ? 'CUMPRIU' : verdict });
  const target = yearTarget(state);
  return { ...paid, boardroom: { ...paid.boardroom, ...target, inside: 0, met: undefined }, board: { ...paid.board, expectation: askText(target.expectedRank) } };
}

/** O pedido maior de quem bateu o do ano: o que se pediria a um clube desta posição, ou o degrau logo acima. */
function raisedRank(state: FmCareerState): number {
  const { vrsRank } = getUserClub(state), goal = yearGoal(vrsRank);
  return goal < vrsRank && goal < (yearAsk(state).rank ?? Infinity) ? goal : [...RANK_STEPS].reverse().find((r) => r < vrsRank) ?? 1;
}

/** Pedido do ano cumprido com o ano pela metade: a diretoria reconhece no dia e pede mais. Quem já começou dentro da posição tem de segurar até o fim. */
function checkEarlyAsk(state: FmCareerState): FmCareerState {
  const { boardroom, board } = state, { rank, major } = yearAsk(state);
  if (boardroom.met || state.week > EARLY_ASK.until || (!major && boardroom.startRank <= rank!)) return state;
  const inside = judgeYear(state) === 'CUMPRIU' ? (boardroom.inside ?? 0) + 1 : 0;
  if (inside < EARLY_ASK.weeks) return inside === (boardroom.inside ?? 0) ? state : { ...state, boardroom: { ...boardroom, inside } };
  const expectation = askText(raisedRank(state));
  const told = noteBoard(state, YEAR_TRUST.early, { kind: 'CEDO' });
  return pushInbox({
    ...told, board: { ...told.board, expectation }, boardroom: { ...told.boardroom, inside: 0, met: { ask: board.expectation, abs: absWeek(state) } },
  }, {
    from: 'DIRETORIA', senderName: 'Conselho do clube', subject: 'Pedido do ano cumprido antes da hora', link: 'FINANCAS', choices: [],
    body: `O pedido era: ${board.expectation}. Já são ${EARLY_ASK.weeks} semanas seguidas com ele cumprido, e a confiança sobe ${YEAR_TRUST.early}. Agora queremos mais: ${expectation}. Se não vier, nada se perde.`,
  });
}

export const GOAL_LIMIT = 18;
/** Mapas mínimos para uma média valer. */
const MIN_RATING_MAPS = 3;

export function closeGoal(state: FmCareerState, goal: SponsorGoal, done: boolean): FmCareerState {
  const next: FmCareerState = {
    ...state,
    boardroom: { ...state.boardroom, goals: state.boardroom.goals.map((g) => (g.id === goal.id ? { ...goal, status: done ? 'CUMPRIDA' : 'FALHOU' } : g)) },
  };
  if (goal.advance) return closeAdvance(next, goal, done);
  const noted = noteBoard(next, done ? goal.confidenceReward : -goal.confidencePenalty, { kind: done ? 'META' : 'META_NAO', goal: { sponsor: goal.sponsor, label: goal.label } });
  const paid = done ? book(noted, goal.sponsor === COUNCIL ? 'Meta do conselho' : `Meta de patrocínio: ${goal.sponsor}`, goal.rewardK, 'META') : noted;
  const [title, body] = done
    ? [`${goal.sponsor} paga o bônus`, `${goal.label}: cumprida. Entram ${formatMoneyK(goal.rewardK)} e a confiança da diretoria sobe ${goal.confidenceReward}.`]
    : [`${goal.sponsor}: meta não cumprida`, `${goal.label}: não deu. O bônus de ${formatMoneyK(goal.rewardK)} ficou na mesa e a confiança da diretoria cai ${goal.confidencePenalty}.`];
  const told = pushNews(paid, { category: 'Equipe', title, body });
  // Meta de uma conversa com o conselho já tem a carta da história.
  return goal.arcId ? told : pushInbox(told, { from: 'DIRETORIA', senderName: goal.sponsor, subject: title, body, link: 'FINANCAS', choices: [] });
}

/** Ranking conta na hora em que é atingido, não só no fim do prazo. */
function checkRankGoals(state: FmCareerState): FmCareerState {
  const rank = getUserClub(state).vrsRank;
  let next: FmCareerState = {
    ...state,
    boardroom: {
      ...state.boardroom,
      goals: state.boardroom.goals.map((g) => (g.status === 'ATIVA' && g.kind === 'TOP_VRS' ? { ...g, progress: rank } : g)),
    },
  };
  for (const g of next.boardroom.goals) if (g.status === 'ATIVA' && g.kind === 'TOP_VRS' && rank <= g.target) next = closeGoal(next, g, true);
  return next;
}

/** Metas e ultimato depois de uma partida. teamRating é a média dos titulares. */
export function recordBoardMatch(state: FmCareerState, record: FmMatchRecord, tournament: Tournament, teamRating: number): FmCareerState {
  const won = record.result === 'V';
  const { boardroom } = state;
  const goals = boardroom.goals.map((g): SponsorGoal => {
    if (g.status !== 'ATIVA') return g;
    if (g.kind === 'VITORIAS' || (g.kind === 'VITORIAS_LAN' && tournament.lan)) return { ...g, progress: g.progress + Number(won), samples: g.samples + 1 };
    if (g.kind === 'TITULOS') return { ...g, progress: g.progress + Number(record.place?.[1] === 1), samples: g.samples + 1 };
    if (g.kind === 'JOVENS') return { ...g, progress: g.progress + Number(youngStarters(state) >= (g.young ?? 1)), samples: g.samples + 1 };
    if (g.kind !== 'RATING_MEDIO') return g;
    return { ...g, samples: g.samples + 1, progress: Math.round(((g.progress * g.samples + teamRating) / (g.samples + 1)) * 1000) / 1000 };
  });
  const { ultimatum } = boardroom;
  let next: FmCareerState = {
    ...state, boardroom: { ...boardroom, goals, ultimatum: ultimatum && { ...ultimatum, wins: ultimatum.wins + Number(won) } },
  };
  for (const g of goals) {
    if (g.status === 'ATIVA' && COUNTED.includes(g.kind) && g.progress >= g.target) next = closeGoal(next, g, true);
  }
  next = checkRankGoals(next);
  const saved = next.boardroom.ultimatum;
  if (saved && saved.wins >= saved.winsNeeded) {
    next = shiftBoard({ ...tellDeadline(next, 'CUMPRIDO', saved), boardroom: { ...next.boardroom, ultimatum: null } }, 22);
    next = pushInbox(next, {
      from: 'DIRETORIA', senderName: 'Conselho do clube', subject: 'Ultimato encerrado', choices: [],
      body: 'As vitórias vieram. O conselho recua e devolve o mercado a você, entre um campeonato e outro.',
    });
  }
  return next;
}

/** Fecha as metas com prazo antes desta semana. Na virada do ano elas fecham primeiro, e o balanço sai com a confiança certa. */
export function closeDueGoals(state: FmCareerState, now = absWeek(state)): FmCareerState {
  let next = checkRankGoals(state);
  for (const g of next.boardroom.goals) {
    if (g.status !== 'ATIVA' || g.deadlineAbsWeek >= now) continue;
    next = closeGoal(next, g, g.kind === 'RATING_MEDIO' && g.samples >= MIN_RATING_MAPS && g.progress >= g.target);
  }
  return next;
}

/** Virada da semana: prazos, ultimato novo e ultimato vencido. */
export function advanceBoardWeek(state: FmCareerState): FmCareerState {
  // Sem os cinco não há resultado para cobrar: o pedido é fechar a linha.
  if (isBuilding(state)) return state;
  const now = absWeek(state);
  let next = checkEarlyAsk(closeDueGoals(state));
  if (isSplitStart(state.week)) {
    // Meta que atravessa o split continua valendo: só entram as que faltam.
    const running = next.boardroom.goals.filter((g) => g.status === 'ATIVA' && !g.arcId && !g.advance).map((g) => g.kind);
    const fresh = createSponsorGoals(next).filter((g) => !running.includes(g.kind));
    const ids = new Set(fresh.map((g) => g.id));
    next = { ...next, boardroom: { ...next.boardroom, goals: [...fresh, ...next.boardroom.goals.filter((g) => !ids.has(g.id))].filter((g, i) => i < GOAL_LIMIT || g.status === 'ATIVA') } };
  }
  return next.fired ? next : checkUltimatum(next, now);
}

const COUNCIL_MAIL = { from: 'DIRETORIA' as const, senderName: COUNCIL };

/** O prazo do conselho na segunda-feira. Sai com a confiança no chão; vencido, custa o cargo. */
function checkUltimatum(state: FmCareerState, now: number): FmCareerState {
  const { ultimatum } = state.boardroom;
  const deadline: Ultimatum = { startedAbsWeek: now, deadlineAbsWeek: now + ULTIMATUM_WEEKS, winsNeeded: ULTIMATUM_WINS, wins: 0, job: true };
  const weeks = weeksToPlay(state, deadline.deadlineAbsWeek);
  const put = (s: FmCareerState, open: Ultimatum | null): FmCareerState => ({ ...s, boardroom: { ...s.boardroom, ultimatum: open } });
  const lose = 'Se o prazo vencer sem elas, o conselho troca de técnico.';
  if (!ultimatum) {
    if (state.board.confidence >= ULTIMATUM_BELOW) return state;
    return pushInbox(tellDeadline(put(state, deadline), 'NOVO', deadline), {
      ...COUNCIL_MAIL, choices: [], subject: 'Ultimato', body: `São ${ULTIMATUM_WINS} vitórias em ${weeks} semanas, e o mercado fica fechado até elas virem. ${lose}`,
    });
  }
  if (ultimatum.deadlineAbsWeek >= now) return state;
  if (!ultimatum.job) {
    // Prazo de save antigo: cobra o que a carta dele dizia, e o próximo vale o cargo.
    let next = updateClub(state, state.userClubId, (c) => ({ ...c, monthlySponsorK: Math.max(1, Math.round((c.monthlySponsorK * (100 - ULTIMATUM_COST.sponsorPct)) / 100)) }));
    next = updateUserPlayers(next, (p) => ({ ...p, morale: clamp(p.morale - ULTIMATUM_COST.morale, 0, 100) }));
    return pushInbox(tellDeadline(put(syncFinances(next), deadline), 'VENCIDO', deadline), {
      ...COUNCIL_MAIL, choices: [], subject: 'Prazo vencido',
      body: `O prazo venceu sem as vitórias. O patrocínio caiu ${ULTIMATUM_COST.sponsorPct}% e a moral do elenco, ${ULTIMATUM_COST.morale} pontos. São ${ULTIMATUM_WINS} vitórias em mais ${weeks} semanas, com o mercado fechado até elas virem. ${lose}`,
    });
  }
  const series = state.matchHistory.filter((m) => absWeek(m) >= ultimatum.startedAbsWeek).length;
  if (series < ULTIMATUM_SERIES && !ultimatum.extended) {
    const longer: Ultimatum = { ...ultimatum, deadlineAbsWeek: deadline.deadlineAbsWeek, extended: true };
    return pushInbox(put(state, longer), {
      ...COUNCIL_MAIL, choices: [], subject: 'O prazo foi esticado', body: `Houve poucos jogos para julgar o trabalho. O prazo vai até a semana ${weekOfYear(longer.deadlineAbsWeek)}, e é o último. ${lose}`,
    });
  }
  return { ...tellDeadline(put(state, null), 'DEMITIDO', ultimatum), fired: { wins: ultimatum.wins, needed: ultimatum.winsNeeded, series } };
}

/** O conselho de um clube que contrata no meio do caminho. Com menos da metade do ano pela frente, o pedido vale até o fim do seguinte. */
export function openBoardJob(state: FmCareerState): FmCareerState {
  const { expectedRank } = state.boardroom;
  const late = state.week > SEASON_WEEKS / 2;
  const expectation = !late ? askText(expectedRank) : expectedRank === 1 ? 'Chegar ao topo do VRS em duas temporadas' : `Atingir o top ${expectedRank} do VRS em duas temporadas`;
  return { ...state, board: { ...state.board, expectation } };
}

/** Onde o clube deveria estar hoje: do ponto de partida até a meta, no prazo do pedido. O pedido maior não aperta esta conta. */
export function expectedRankNow(state: FmCareerState): number {
  const { startRank, startAbsWeek, expectedRank } = state.boardroom;
  const progress = clamp((absWeek(state) - startAbsWeek) / (SEASON_WEEKS * yearAsk(state).seasons), 0, 1);
  return Math.round(startRank + (Math.max(1, expectedRank) - startRank) * progress);
}

// ─── A conta da confiança ────────────────────────────────────────────────────

const NOTE_LIMIT = 12;
/** Séries que a diretoria olha ao fechar o mês. */
const MONTH_SERIES = 16;

/** O que a diretoria vê hoje: posição contra a esperada, as últimas séries e o caixa. */
const boardFacts = (state: FmCareerState): Pick<BoardNote, 'abs' | 'rank' | 'against' | 'wins' | 'series' | 'balanceK'> => {
  const { vrsRank: rank, balanceK } = getUserClub(state);
  const last = state.matchHistory.slice(0, MONTH_SERIES);
  return { abs: absWeek(state), rank, against: expectedRankNow(state), wins: last.filter((m) => m.result === 'V').length, series: last.length, balanceK };
};

/** Muda a confiança e deixa a linha que a página da diretoria mostra. */
export function noteBoard(state: FmCareerState, delta: number, note: Pick<BoardNote, 'kind'> & Partial<BoardNote>): FmCareerState {
  const next = shiftBoard(state, delta);
  const line: BoardNote = { ...boardFacts(state), ...note, delta: next.board.confidence - state.board.confidence };
  return { ...next, boardroom: { ...next.boardroom, notes: [line, ...(next.boardroom.notes ?? [])].slice(0, NOTE_LIMIT) } };
}

/** Semana absoluta em que sai a próxima avaliação. */
export const nextReviewWeek = (state: Pick<FmCareerState, 'season' | 'week'>): number => absWeek(state) + 4 - ((absWeek(state) - 1) % 4);

/**
 * Avaliação do mês: puxa a confiança para o que o trabalho mostra, em vez de deixá-la presa no 0 ou no 100.
 * Mês bom nunca tira: posição no esperado ou melhor, metade das séries vencidas e caixa no azul.
 */
export function reviewBoardMonth(state: FmCareerState): FmCareerState {
  if (isBuilding(state)) return state;
  const { rank, against, wins, series, balanceK } = boardFacts(state);
  const parts: { what: BoardWeight; points: number; good: boolean }[] = [
    { what: 'POSICAO', points: (rungOf(against) - rungOf(rank)) * 3, good: rank <= against },
    { what: 'VITORIAS', points: series ? (wins / series - 0.5) * 36 : 0, good: wins * 2 >= series },
    { what: 'CAIXA', points: balanceK < 0 ? -15 : 4, good: balanceK >= 0 },
  ];
  const bad = parts.filter((x) => !x.good);
  const index = clamp(62 + parts.reduce((sum, x) => sum + x.points, 0), 0, 100);
  const delta = clamp(Math.round((index - state.board.confidence) * 0.2), bad.length ? -8 : 0, 6);
  // Subir com tudo ruim é só a confiança saindo do fundo: aí nada pesou a favor.
  const [heaviest] = (delta < 0 ? bad : parts.filter((x) => x.good)).sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return noteBoard(state, delta, { kind: 'MES', weighed: delta && heaviest ? heaviest.what : undefined });
}

// ─── Finanças ────────────────────────────────────────────────────────────────

/** Loja e bilheteria do mês: torcida, assunto na rede e tamanho do clube. */
export function fanRevenueK(state: FmCareerState): number {
  const base = { 1: 24, 2: 12, 3: 5 }[getUserClub(state).tier];
  const full = Math.round((base * (state.hltv.fanSupport * 0.65 + state.immersion.phone.hype * 0.35)) / 50);
  return Math.round((full * gatePct(state)) / 100);
}

export interface FinanceReport {
  balanceK: number;
  monthly: { sponsorK: number; fansK: number; payrollK: number; staffK: number; netK: number; /** Conta da sede, para quem mora fora. */ baseK?: number };
  /** Soma da temporada por categoria. Saída é negativa. */
  season: Partial<Record<FmLedgerCategory, number>>;
  /** Média de premiação por mês nesta temporada, sem prometer que ela continue. */
  averagePrizeK: number;
  /** Próximos seis meses só com o que é contratado: patrocínio, loja e folha. */
  projection: { month: number; balanceK: number }[];
  /** Meses até o caixa zerar. null = não zera nesse ritmo. */
  runwayMonths: number | null;
  health: 'FOLGADA' | 'EQUILIBRADA' | 'APERTADA' | 'CRITICA';
}

export function buildFinanceReport(state: FmCareerState): FinanceReport {
  const { balanceK, monthlyPayrollK, monthlyStaffK, monthlySponsorK, ledger } = state.finances;
  const fansK = fanRevenueK(state);
  const baseK = rentK(state);
  const netK = monthlySponsorK + fansK - monthlyPayrollK - monthlyStaffK - baseK;
  const season: FinanceReport['season'] = {};
  for (const l of ledger) if (l.season === state.season) season[l.category] = (season[l.category] ?? 0) + l.amountK;
  const runwayMonths = netK < 0 ? Math.max(0, Math.floor(balanceK / -netK)) : null;
  return {
    balanceK, season,
    monthly: { sponsorK: monthlySponsorK, fansK, payrollK: monthlyPayrollK, staffK: monthlyStaffK, netK, ...(baseK && { baseK }) },
    averagePrizeK: Math.round((season.PREMIACAO ?? 0) / Math.max(1, state.week / 4)),
    projection: Array.from({ length: 6 }, (_, i) => ({ month: i + 1, balanceK: balanceK + netK * (i + 1) })),
    runwayMonths,
    health: balanceK < 0 ? 'CRITICA' : runwayMonths !== null && runwayMonths < 4 ? 'APERTADA' : netK >= 0 && balanceK > monthlyPayrollK * 6 ? 'FOLGADA' : 'EQUILIBRADA',
  };
}

export interface BoardReport {
  confidence: number;
  risk: DismissalRisk;
  riskLabel: string;
  orgPressure: number;
  currentRank: number;
  /** Posição que a diretoria espera hoje. */
  expectedRank: number;
  goals: SponsorGoal[];
  ultimatum: (NonNullable<BoardroomState['ultimatum']> & { weeksLeft: number }) | null;
  marketFrozen: boolean;
}

export function getBoardReport(state: FmCareerState): BoardReport {
  const { ultimatum, goals } = state.boardroom;
  const risk = getDismissalRisk(state);
  return {
    confidence: state.board.confidence, risk, riskLabel: RISK_LABEL[risk], orgPressure: computeOrgPressure(state),
    currentRank: getUserClub(state).vrsRank, expectedRank: expectedRankNow(state), goals,
    ultimatum: ultimatum && { ...ultimatum, weeksLeft: weeksToPlay(state, ultimatum.deadlineAbsWeek) },
    marketFrozen: isMarketFrozen(state),
  };
}
