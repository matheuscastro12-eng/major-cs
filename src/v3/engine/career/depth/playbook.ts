// Livro de táticas por mapa e plano anti-strat contra o próximo adversário.
import { MAP_IDS } from '../../../data/maps.ts';
import type { RealClub } from '../../../data/realTeams.ts';
import type { MapId, PlayerRole, Side } from '../../../types.ts';
import { clamp, mapDisplayName } from '../../career.ts';
import { readHeatmap } from '../demo.ts';
import { analyzeDemo, demoSessionsLeft, getHiddenVices, getRevealedVices, spendDemoSession } from '../depthMechanics.ts';
import { absWeek, getUserClub, pushNews, startersOf } from '../shared.ts';
import type { FmCareerState, MapZone, OpponentHeatmap } from '../types.ts';
import { getStaffAttributes } from './staff.ts';
import { getDepth, pct, round1, withDepth } from './state.ts';
import type { AntiEcoProtocol, AntiStratPlan, CtSetup, MapPlaybook, MapPlaybookChange, PistolProtocol, PlaybookMods, TrSetup } from './types.ts';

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
  const anchors = startersOf(club).filter((p) => p.role === 'ANCHOR' || p.role === 'LURKER');
  return {
    mapId, ctSetup: '2-1-2', trSetup: 'DEFAULT_CONTROL', ctAnchors: { A: anchors[0]?.id ?? null, B: anchors[1]?.id ?? null },
    pistol: { CT: 'DEFAULT_ESPACADO', TR: 'EXECUCAO_RAPIDA' }, antiEco: 'DISTANCIA',
    familiarity: Math.round(clamp(50 + (club.mapWinrates[mapId] - 55) * 0.5, 35, 65)),
  };
}

/** Livro do mapa. Âncora que não é mais titular fica vaga. */
export function getMapPlaybook(state: FmCareerState, mapId: MapId): MapPlaybook {
  const book = getDepth(state).playbooks[mapId] ?? defaultPlaybook(state, mapId);
  const starters = new Set(startersOf(getUserClub(state)).map((p) => p.id));
  const keep = (id: string | null) => (id && starters.has(id) ? id : null);
  return { ...book, ctAnchors: { A: keep(book.ctAnchors.A), B: keep(book.ctAnchors.B) } };
}
export const getPlaybooks = (state: FmCareerState): MapPlaybook[] => MAP_IDS.map((id) => getMapPlaybook(state, id));

const savePlaybook = (state: FmCareerState, book: MapPlaybook) =>
  withDepth(state, { playbooks: { ...getDepth(state).playbooks, [book.mapId]: book } });

const FAMILIARITY_FLOOR = 10;

/** Quanto uma mudança tira da familiaridade. Mexer em quase tudo de uma vez custa extra. */
export function playbookChangeCost(current: MapPlaybook, next: MapPlaybook): number {
  const changes = [
    [current.ctSetup !== next.ctSetup, 11], [current.trSetup !== next.trSetup, 11],
    [current.ctAnchors.A !== next.ctAnchors.A, 4], [current.ctAnchors.B !== next.ctAnchors.B, 4],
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
  return cost ? savePlaybook(state, { ...next, familiarity: Math.max(Math.min(FAMILIARITY_FLOOR, current.familiarity), current.familiarity - cost) }) : state;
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

/** Lê as tendências do rival num mapa e escolhe o lado que mais ganha com isso. */
function readOpponent(state: FmCareerState, opponent: RealClub, mapId: MapId): Omit<AntiStratPlan, 'id' | 'preparedAbsWeek' | 'status'> {
  const map = readHeatmap(state, opponent, mapId);
  const attack = ranked(map.attackRates);
  const defense = ranked(map.defenseRates);
  const [favorite, favoritePct] = attack[0];
  const [weak, weakPct] = defense[defense.length - 1];
  const vices = getRevealedVices(state, 'ADVERSARIO').filter((v) => v.mapId === null || v.mapId === mapId);
  const skill = getStaffAttributes(state).analise / 100;
  const ct = 1.5 + Math.max(0, favoritePct - 33) * 0.08 + skill * 1.5 + vices.length * 0.4;
  const tr = 1.5 + Math.max(0, 33 - weakPct) * 0.1 + skill * 1.5 + vices.length * 0.4;
  const side: Side = ct >= tr ? 'CT' : 'TR';
  const star = [...startersOf(opponent)].sort((a, b) => b.overall - a.overall)[0];
  const bestMap = MAP_IDS.reduce((a, b) => (opponent.mapWinrates[b] > opponent.mapWinrates[a] ? b : a));
  // O lado principal leva o plano inteiro; o outro, um terço.
  const bonus = (value: number, main: boolean) => round1(clamp(main ? value : value / 3, 0.5, 6));
  return {
    opponentId: opponent.id, opponentName: opponent.name, mapId, side, zone: side === 'CT' ? favorite : weak,
    label: side === 'CT' ? `Travar o ${ZONE[favorite]} de CT` : `Explorar o ${ZONE[weak]} de TR`,
    description: side === 'CT'
      ? `Reforço cedo no ${ZONE[favorite]} e granada guardada para a entrada: é para lá que vão ${favoritePct}% dos ataques.`
      : `Só ${weakPct}% da defesa fica no ${ZONE[weak]}. Mostrar presença no outro lado e entrar por ali.`,
    strengths: [
      `${star.nick} é o nome do time: ${star.role}, rating ${star.stats.rating.toFixed(2)}.`,
      `Ataque concentrado no ${ZONE[favorite]} (${favoritePct}%).`,
      `Melhor mapa: ${mapDisplayName(bestMap)}, ${opponent.mapWinrates[bestMap]}% de vitórias.`,
    ],
    tendencies: [
      `Defesa leve no ${ZONE[weak]} (${weakPct}%).`, `Força compra em ${map.forceBuyPct}% dos rounds depois do pistol.`, ...vices.map((v) => v.title),
    ],
    bonusPct: { CT: bonus(ct, side === 'CT'), TR: bonus(tr, side === 'TR') },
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
 * Uma sessão de estudo do próximo adversário: descobre um vício dele e monta o plano que vale em todos os mapas da
 * série. A segunda sessão descobre outro vício e melhora o mesmo plano. O que se descobre fica para os próximos encontros.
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
  return pushNews(next, { category: 'Equipe', title: `Plano contra ${opponent.name}: ${plan.label.toLowerCase()}`, body: `${mapDisplayName(mapId)}. ${plan.description}` });
}

/** Fecha o plano ativo: gasto na partida contra o rival, vencido se a semana passou. */
export function closeAntiStrat(state: FmCareerState, status: 'CONSUMIDO' | 'EXPIRADO', opponentId?: string): FmCareerState {
  const plan = getActiveAntiStrat(state);
  if (!plan || (opponentId && plan.opponentId !== opponentId)) return state;
  return withDepth(state, { antiStratPlans: getDepth(state).antiStratPlans.map((p) => (p.id === plan.id ? { ...p, status } : p)) });
}

// ─── Na partida ──────────────────────────────────────────────────────────────

/** Esquema com o jogador certo na função rende um pouco mais; âncora vaga rende menos. */
function setupFit(state: FmCareerState, mapId: MapId): Record<Side, number> {
  const book = getMapPlaybook(state, mapId);
  const starters = startersOf(getUserClub(state));
  const team = starters.reduce((s, p) => s + p.overall, 0) / Math.max(1, starters.length);
  const fit = (role: PlayerRole) => {
    const best = Math.max(0, ...starters.filter((p) => p.role === role).map((p) => p.overall));
    return best ? clamp((best - team) * 0.15, -0.8, 0.8) : -1;
  };
  const empty = Number(!book.ctAnchors.A) + Number(!book.ctAnchors.B);
  return { CT: fit(CT_SETUPS[book.ctSetup].need) - empty * 0.4, TR: fit(TR_SETUPS[book.trSetup].need) };
}

/** Quanto cada protocolo rende, por fundamento treinado. */
function protocolEdge(state: FmCareerState, book: MapPlaybook, opponent: RealClub): { pistol: number; antiEco: number } {
  const { utility, retake, antiEco } = state.weeklyPlan.proficiency;
  const known = (book.familiarity - 50) * 0.06;
  // Contra quem força muito, jogar longe rende; contra eco comportada, caçar cedo.
  const entry = startersOf(opponent).find((p) => p.role === 'ENTRY')?.overall ?? 75;
  const eco = { DISTANCIA: entry >= 84 ? 1.2 : 0.2, AGRESSIVO: entry >= 84 ? -0.8 : 1, UTILITARIA_PESADA: (utility - 50) * 0.05 }[book.antiEco];
  const pistol = { EXECUCAO_RAPIDA: 0.4, DEFAULT_ESPACADO: (retake - 50) * 0.04, STACK_SURPRESA: 0 };
  return { pistol: known + (pistol[book.pistol.CT] + pistol[book.pistol.TR]) / 2, antiEco: known * 0.6 + eco + (antiEco - 50) * 0.03 };
}

const MAX_SIDE_PCT = 9;

/** Pontos percentuais do livro e do plano anti-strat, por situação. É o que liveMatch aplica round a round. */
export function getPlaybookMods(state: FmCareerState, opponent: RealClub, mapId: MapId): PlaybookMods {
  const book = getMapPlaybook(state, mapId);
  const plan = antiStratFor(state, opponent.id, mapId);
  const fit = setupFit(state, mapId);
  const known = (book.familiarity - 50) * 0.07;
  const side = (s: Side) => round1(clamp(known + fit[s] + (plan?.bonusPct[s] ?? 0), -MAX_SIDE_PCT, MAX_SIDE_PCT));
  const { pistol, antiEco } = protocolEdge(state, book, opponent);
  return { ct: side('CT'), tr: side('TR'), pistol: round1(clamp(pistol, -5, 5)), antiEco: round1(clamp(antiEco, -5, 5)) };
}

/** O mesmo livro em média por round, para quem simula sem jogar: 2 pistols e cerca de 3 ecos em 24 rounds. */
export const averagePlaybookPct = (mods: PlaybookMods) => (mods.ct + mods.tr) / 2 + (mods.pistol * 2 + mods.antiEco * 3) / 24;
