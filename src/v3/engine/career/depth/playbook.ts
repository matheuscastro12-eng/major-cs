// Livro de táticas por mapa e plano anti-strat contra o próximo adversário.
import { MAP_IDS } from '../../../data/maps.ts';
import type { RealClub } from '../../../data/realTeams.ts';
import type { MapId, PlayerRole, Side } from '../../../types.ts';
import { clamp, decimalText, mapDisplayName } from '../../career.ts';
import { averagePp } from '../../prep.ts';
import { lightestZone, readHeatmap, usualDefense } from '../demo.ts';
import { analyzeDemo, demoSessionsLeft, getHiddenVices, getRevealedVices, spendDemoSession } from '../depthMechanics.ts';
import { stampPrep } from '../diary.ts';
import { chosenAnswer } from '../prepCards.ts';
import { absWeek, getUserClub, pushNews, startersOf } from '../shared.ts';
import type { FmCareerState, MapZone, OpponentHeatmap } from '../types.ts';
import { getStaffAttributes } from './staff.ts';
import { getDepth, pct, round1, withDepth } from './state.ts';
import type { AntiEcoProtocol, AntiStratPlan, CtSetup, MapPlaybook, MapPlaybookChange, PistolProtocol, TrSetup } from './types.ts';

// ─── Catálogo ────────────────────────────────────────────────────────────────

/** `need`: função que faz o esquema render. */
export const CT_SETUPS: Record<CtSetup, { label: string; description: string; need: PlayerRole }> = {
  '2-1-2': { label: '2-1-2', description: 'Dois em cada bomb e um no meio. Equilibrado, sem surpresa.', need: 'ANCHOR' },
  '1-3-1': { label: '1-3-1', description: 'Meio carregado e um âncora em cada bomb.', need: 'AWP' },
  AGGRESSIVE_INFO: { label: 'Informação agressiva', description: 'Avanço cedo para saber onde eles estão.', need: 'ENTRY' },
  RETAKE_HEAVY: { label: 'Retomada', description: 'Cede o bomb e volta com cinco e utilitária.', need: 'IGL' },
};
export const TR_SETUPS: Record<TrSetup, { label: string; description: string; need: PlayerRole }> = {
  DEFAULT_CONTROL: { label: 'Default e controle', description: 'Ocupa o mapa e decide no último minuto.', need: 'IGL' },
  FAST_EXEC: { label: 'Execução rápida', description: 'Cinco no bomb antes da rotação.', need: 'ENTRY' },
  SPLIT_MID: { label: 'Split pelo meio', description: 'Domina o meio e divide a defesa.', need: 'AWP' },
  LURK_PRESSURE: { label: 'Pressão com lurk', description: 'Quatro fazem barulho, um chega por trás.', need: 'LURKER' },
};
export const PISTOL_PROTOCOLS: Record<PistolProtocol, string> = {
  EXECUCAO_RAPIDA: 'Velocidade em bloco', DEFAULT_ESPACADO: 'Espaçado, sem trocar de graça', STACK_SURPRESA: 'Aposta em um lado',
};
export const ANTI_ECO_PROTOCOLS: Record<AntiEcoProtocol, string> = {
  DISTANCIA: 'Jogar longe', AGRESSIVO: 'Caçar cedo', UTILITARIA_PESADA: 'Gastar granada',
};

// ─── Livro ───────────────────────────────────────────────────────────────────

/** Mapa que o clube já joga bem começa mais familiar. */
function defaultPlaybook(state: FmCareerState, mapId: MapId): MapPlaybook {
  const club = getUserClub(state);
  // Os mesmos donos da prancheta padrão.
  const owner = (role: PlayerRole) => startersOf(club).find((p) => p.role === role)?.id ?? null;
  return {
    mapId, ctSetup: '2-1-2', trSetup: 'DEFAULT_CONTROL', ctAnchors: { A: owner('LURKER'), B: owner('ANCHOR') },
    pistol: { CT: 'DEFAULT_ESPACADO', TR: 'EXECUCAO_RAPIDA' }, antiEco: 'DISTANCIA',
    familiarity: Math.round(clamp(50 + (club.mapWinrates[mapId] - 55) * 0.5, 35, 65)),
  };
}

/** Quem herda um bomb: a âncora primeiro, e quem abre o round por último. */
const HEIRS: PlayerRole[] = ['ANCHOR', 'LURKER', 'IGL', 'AWP', 'ENTRY'];

/** Livro do mapa. O bomb de quem não é mais titular fica com quem entrou: sempre há um dono, e nunca o mesmo nos dois. */
export function getMapPlaybook(state: FmCareerState, mapId: MapId): MapPlaybook {
  const book = getDepth(state).playbooks[mapId] ?? defaultPlaybook(state, mapId);
  const starters = startersOf(getUserClub(state));
  const keep = (id: string | null) => (id && starters.some((p) => p.id === id) ? id : null);
  let A = keep(book.ctAnchors.A);
  let B = keep(book.ctAnchors.B);
  const heir = (taken: string | null) => [...starters].filter((p) => p.id !== taken).sort((a, b) => HEIRS.indexOf(a.role) - HEIRS.indexOf(b.role))[0]?.id ?? null;
  A ??= heir(B);
  B ??= heir(A);
  return { ...book, ctAnchors: { A, B } };
}
export const getPlaybooks = (state: FmCareerState): MapPlaybook[] => MAP_IDS.map((id) => getMapPlaybook(state, id));

const savePlaybook = (state: FmCareerState, book: MapPlaybook) =>
  withDepth(state, { playbooks: { ...getDepth(state).playbooks, [book.mapId]: book } });

const FAMILIARITY_FLOOR = 10;
/** Trocar o dono de um bomb, ou a posição de um homem na prancheta: o time desaprende um pouco do mapa. */
export const MOVE_COST = 4;
const afterCost = (familiarity: number, cost: number): number => Math.max(Math.min(FAMILIARITY_FLOOR, familiarity), familiarity - cost);

/** Quanto uma mudança tira da familiaridade. Mexer em quase tudo de uma vez custa extra. */
export function playbookChangeCost(current: MapPlaybook, next: MapPlaybook): number {
  const changes = [
    [current.ctSetup !== next.ctSetup, 11], [current.trSetup !== next.trSetup, 11],
    [current.ctAnchors.A !== next.ctAnchors.A, MOVE_COST], [current.ctAnchors.B !== next.ctAnchors.B, MOVE_COST],
    [current.pistol.CT !== next.pistol.CT, 2], [current.pistol.TR !== next.pistol.TR, 2], [current.antiEco !== next.antiEco, 3],
  ] as const;
  const made = changes.filter(([changed]) => changed);
  return made.reduce((s, [, cost]) => s + cost, 0) + (made.length >= 4 ? 10 : 0);
}

/** Muda o livro de um mapa. A familiaridade cai na medida da mudança; âncoras precisam ser titulares diferentes. */
export function setMapPlaybook(state: FmCareerState, mapId: MapId, change: MapPlaybookChange): FmCareerState {
  const current = getMapPlaybook(state, mapId);
  const next: MapPlaybook = {
    ...current, ...change, mapId, familiarity: current.familiarity,
    ctAnchors: { ...current.ctAnchors, ...change.ctAnchors }, pistol: { ...current.pistol, ...change.pistol },
  };
  const starters = startersOf(getUserClub(state)).map((p) => p.id);
  const { A, B } = next.ctAnchors;
  if ((A && !starters.includes(A)) || (B && !starters.includes(B)) || (A && A === B)) return state;
  const cost = playbookChangeCost(current, next);
  return cost ? stampPrep(savePlaybook(state, { ...next, familiarity: afterCost(current.familiarity, cost) }), `book-${mapId}`) : state;
}

/** Homens que mudaram de posição na prancheta deste mapa. */
export function relearnSpots(state: FmCareerState, mapId: MapId, men: number): FmCareerState {
  const book = getMapPlaybook(state, mapId);
  return men ? savePlaybook(state, { ...book, familiarity: afterCost(book.familiarity, men * MOVE_COST) }) : state;
}

/** Treino, scrim e partida naquele mapa. O ganho encolhe perto de 100. */
export function growFamiliarity(state: FmCareerState, mapId: MapId, amount: number): FmCareerState {
  const book = getMapPlaybook(state, mapId);
  const gain = amount * (1 + getStaffAttributes(state).tatica / 200) * (1 - book.familiarity / 130);
  return savePlaybook(state, { ...book, familiarity: round1(pct(book.familiarity + gain)) });
}

// ─── Anti-strat ──────────────────────────────────────────────────────────────

const ZONE: Record<MapZone, string> = { A: 'bomb A', MID: 'meio', B: 'bomb B' };
const ranked = (rates: OpponentHeatmap['attackRates']) => (Object.entries(rates) as [MapZone, number][]).sort((a, b) => b[1] - a[1]);

/** O dossiê do rival num mapa: por onde ele ataca, onde a defesa é leve e quem decide. O valor da resposta está na ficha. */
function readOpponent(state: FmCareerState, opponent: RealClub, mapId: MapId): Omit<AntiStratPlan, 'id' | 'preparedAbsWeek' | 'status'> {
  const map = readHeatmap(state, opponent, mapId);
  const [favorite, favoritePct] = ranked(map.attackRates)[0];
  const weak = lightestZone(mapId, map.defenseRates);
  const weakPct = map.defenseRates[weak];
  const usualPct = usualDefense(mapId)[weak];
  const vices = getRevealedVices(state, 'ADVERSARIO').filter((v) => v.mapId === null || v.mapId === mapId);
  const side: Side = favoritePct - 40 >= (usualPct - weakPct) * 1.5 ? 'CT' : 'TR';
  const star = [...startersOf(opponent)].sort((a, b) => b.overall - a.overall)[0];
  const bestMap = MAP_IDS.reduce((a, b) => (opponent.mapWinrates[b] > opponent.mapWinrates[a] ? b : a));
  return {
    opponentId: opponent.id, opponentName: opponent.name, mapId, side, zone: side === 'CT' ? favorite : weak,
    label: side === 'CT' ? `Travar o ${ZONE[favorite]} de CT` : `Explorar o ${ZONE[weak]} de TR`,
    description: side === 'CT'
      ? `Reforço cedo no ${ZONE[favorite]} e granada guardada para a entrada: é para lá que vão ${favoritePct}% dos ataques.`
      : `Só ${weakPct}% da defesa fica no ${ZONE[weak]}, e o normal neste mapa é ${usualPct}%. Mostrar presença no outro lado e entrar por ali.`,
    strengths: [
      `${star.nick} é o nome do time: ${star.role}, rating ${decimalText(star.stats.rating)}.`,
      `Ataque concentrado no ${ZONE[favorite]} (${favoritePct}%).`,
      `Melhor mapa: ${mapDisplayName(bestMap)}, ${opponent.mapWinrates[bestMap]}% de vitórias.`,
    ],
    tendencies: [
      `Defesa leve no ${ZONE[weak]} (${weakPct}%).`, `Força compra em ${map.forceBuyPct}% dos rounds depois do pistol.`, ...vices.map((v) => v.title),
    ],
  };
}

export const getActiveAntiStrat = (state: FmCareerState): AntiStratPlan | null => getDepth(state).antiStratPlans.find((p) => p.status === 'ATIVO') ?? null;

/** O plano contra este adversário, lido no mapa pedido: o estudo cobre a série inteira. */
export const antiStratFor = (state: FmCareerState, opponentId: string, mapId: MapId): AntiStratPlan | null => {
  const plan = getActiveAntiStrat(state);
  const opponent = plan?.opponentId === opponentId ? state.clubs.find((c) => c.id === opponentId) : undefined;
  return plan && opponent ? { ...plan, ...readOpponent(state, opponent, mapId) } : null;
};

/** Este adversário já foi estudado: a comissão sabe como ele joga. */
export const hasStudied = (state: FmCareerState, opponentId: string) => getActiveAntiStrat(state)?.opponentId === opponentId;

/** Ainda há o que aprender do próximo adversário nesta semana? */
export function canStudyRival(state: FmCareerState): boolean {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  return !!opponent && !state.liveMatch && state.lastMatchAbsWeek !== absWeek(state) && demoSessionsLeft(state) > 0
    && (!hasStudied(state, opponent.id) || getRevealedVices(state, 'ADVERSARIO').length < getHiddenVices(opponent, state.season).length);
}

/**
 * Uma sessão de estudo do próximo adversário: descobre um vício dele, monta o dossiê e deixa ensaiada a melhor resposta
 * que a comissão viu. A segunda sessão descobre outro vício. O que se descobre fica para os próximos encontros.
 */
export function studyRival(state: FmCareerState): FmCareerState {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent || !canStudyRival(state)) return state;
  const seen = analyzeDemo(state, 'ADVERSARIO');
  const read = seen === state ? { ...state, demoRoom: spendDemoSession(state) } : seen;
  if (hasStudied(read, opponent.id)) return read;
  const mapId = state.selectedMapId;
  const plan: AntiStratPlan = { ...readOpponent(read, opponent, mapId), id: `anti-${read.nextSerial}`, preparedAbsWeek: absWeek(read), status: 'ATIVO' };
  const old = getDepth(read).antiStratPlans.map((p) => (p.status === 'ATIVO' ? { ...p, status: 'EXPIRADO' as const } : p));
  const next = withDepth({ ...read, nextSerial: read.nextSerial + 1 }, { antiStratPlans: [plan, ...old].slice(0, 12) });
  const answer = chosenAnswer(next, opponent, mapId);
  return pushNews(next, { category: 'Equipe', title: `Resposta ensaiada contra ${opponent.name}: ${answer?.label ?? plan.label}`, body: `${mapDisplayName(mapId)}. ${answer?.text ?? plan.description}` });
}

/** Fecha o plano ativo: gasto na partida contra o rival, vencido se a semana passou. */
export function closeAntiStrat(state: FmCareerState, status: 'CONSUMIDO' | 'EXPIRADO', opponentId?: string): FmCareerState {
  const plan = getActiveAntiStrat(state);
  if (!plan || (opponentId && plan.opponentId !== opponentId)) return state;
  return withDepth(state, { antiStratPlans: getDepth(state).antiStratPlans.map((p) => (p.id === plan.id ? { ...p, status } : p)) });
}

// ─── Na partida ──────────────────────────────────────────────────────────────

/** Cada ponto de familiaridade com o mapa, em pontos por round. Em 50 o livro não ajuda nem atrapalha. */
export const FAMILIARITY_PP = 0.05;

/** Esquema com o jogador certo na função rende mais; sem ninguém na função, ou com bomb sem dono, rende menos. */
function setupFit(state: FmCareerState, mapId: MapId): Record<Side, number> {
  const book = getMapPlaybook(state, mapId);
  const starters = startersOf(getUserClub(state));
  const team = starters.reduce((s, p) => s + p.overall, 0) / Math.max(1, starters.length);
  const fit = (role: PlayerRole) => {
    const best = Math.max(0, ...starters.filter((p) => p.role === role).map((p) => p.overall));
    return best ? clamp((best - team) * 0.25, -1.2, 1.2) : -1.5;
  };
  const empty = Number(!book.ctAnchors.A) + Number(!book.ctAnchors.B);
  return { CT: fit(CT_SETUPS[book.ctSetup].need) - empty * 0.6, TR: fit(TR_SETUPS[book.trSetup].need) };
}

export interface BookValues { side: Record<Side, number>; pistol: Record<Side, number>; antiEco: number }

/** O livro inteiro na média do mapa, em pontos por round: cada parte pesa pelos rounds em que vale. */
export const bookAverage = ({ side, pistol, antiEco }: BookValues): number => averagePp({ pp: side.CT, when: 'CT' }) + averagePp({ pp: side.TR, when: 'TR' })
  + averagePp({ pp: pistol.CT, when: 'PISTOL', side: 'CT' }) + averagePp({ pp: pistol.TR, when: 'PISTOL', side: 'TR' }) + averagePp({ pp: antiEco, when: 'ANTI_ECO' });

/** Quanto o livro rende contra este adversário neste mapa, em pontos nos rounds em que cada parte dele vale. */
export function bookValues(state: FmCareerState, opponent: RealClub, mapId: MapId): BookValues {
  const book = getMapPlaybook(state, mapId);
  const known = (book.familiarity - 50) * FAMILIARITY_PP;
  const fit = setupFit(state, mapId);
  const { utility, retake } = state.weeklyPlan.proficiency;
  const starters = startersOf(getUserClub(state));
  const entry = starters.find((p) => p.role === 'ENTRY')?.overall ?? 0;
  const team = starters.reduce((s, p) => s + p.overall, 0) / Math.max(1, starters.length);
  // Apostar em um lado só com a leitura deles na mão; correr em bloco com um entry que abre; espaçar com retomada treinada.
  // São dois rounds por mapa: para a escolha pesar, ela vale o dobro das outras do livro.
  const protocol: Record<PistolProtocol, number> = {
    EXECUCAO_RAPIDA: clamp(2 + (entry - team) * 0.8, -2, 6), DEFAULT_ESPACADO: clamp(2 + (retake - 50) * 0.1, 0, 6), STACK_SURPRESA: hasStudied(state, opponent.id) ? 6 : -2,
  };
  // Contra entry forte, eco de perto é perigosa: jogar longe rende. Contra os outros, caçar cedo.
  const strong = (startersOf(opponent).find((p) => p.role === 'ENTRY')?.overall ?? 75) >= 84;
  const eco: Record<AntiEcoProtocol, number> = { DISTANCIA: strong ? 2.5 : 0.5, AGRESSIVO: strong ? -1.5 : 2, UTILITARIA_PESADA: clamp((utility - 50) * 0.08, 0, 3) };
  return {
    side: { CT: round1(known + fit.CT), TR: round1(known + fit.TR) },
    pistol: { CT: round1(known + protocol[book.pistol.CT]), TR: round1(known + protocol[book.pistol.TR]) },
    antiEco: round1(known + eco[book.antiEco]),
  };
}
