// Edição do Major na carreira: campo congelado, suíço de 16 e playoffs. A campanha do usuário vem da partida real; o resto é resumo.
import { makeRng } from '../../../engine/rng.ts';
import { getActiveTournamentForWeek, getCalendarWeek, SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { hashSeed } from '../career.ts';
import { majorField } from '../immersion/pickemBoard.ts';
import type { SwissStanding } from '../immersion/pickemBoard.ts';
import { absDay, firstDayOf, MATCH_DAY } from './diary.ts';
import { absWeek } from './shared.ts';
import type { FmCareerState, FmCompetition, FmMatchRecord, FmNode } from './types.ts';

type Cycle = NonNullable<Tournament['majorCycle']>;
type SwissRound = 'R1' | 'R2' | 'R3' | 'R4' | 'R5';
export const SWISS_ROUNDS: SwissRound[] = ['R1', 'R2', 'R3', 'R4', 'R5'];
const FIELD_SIZE = 16;
/** A edição corrente e seis Majors encerrados. */
const EDITION_LIMIT = 7;
const POINTS_SCALE = 420;
/** Quartas por posição no suíço, na ordem em que alimentam as semifinais. */
const QUARTERS: [number, number][] = [[0, 7], [3, 4], [1, 6], [2, 5]];

export const majorIdOf = (season: number, cycle: Cycle) => `t${season}-major-${cycle}`;
export const competitionIdOf = (season: number, t: Pick<Tournament, 'id' | 'kind' | 'majorCycle'>) =>
  (t.kind === 'MAJOR' && t.majorCycle ? majorIdOf(season, t.majorCycle) : `t${season}-${t.id}`);

const majorOfWeek = (week: number) => getCalendarWeek(week).tournaments.find((t) => t.kind === 'MAJOR') ?? null;
const findEdition = (state: FmCareerState, id: string) => state.competitions?.find((c) => c.id === id);
const saveEdition = (state: FmCareerState, edition: FmCompetition): FmCareerState =>
  ({ ...state, competitions: [edition, ...(state.competitions ?? []).filter((c) => c.id !== edition.id)].slice(0, EDITION_LIMIT) });

const isSwiss = (n: FmNode) => SWISS_ROUNDS.includes(n.round as SwissRound);
const setNode = (nodes: FmNode[], id: string, change: Partial<FmNode>) => nodes.map((n) => (n.id === id ? { ...n, ...change } : n));

// ─── Sorteio ─────────────────────────────────────────────────────────────────

/** Vencedor de um par: mesma edição, rodada e dupla, mesmo resultado, em qualquer ordem. */
function drawWinner(edition: FmCompetition, userClubId: string, round: string, [a, b]: [string, string]): string {
  const [x, y] = [a, b].sort();
  const points = new Map(edition.field.map((f) => [f.clubId, f.points]));
  const chance = 1 / (1 + Math.exp(-((points.get(x) ?? 0) - (points.get(y) ?? 0)) / POINTS_SCALE));
  return makeRng(hashSeed(`${userClubId}-${edition.id}-v1-${round}-${x}-${y}`))() < chance ? x : y;
}

/** Pares do grupo com o mínimo de revanches. O melhor seed procura o pior ainda livre. */
function pairGroup(ids: string[], met: Set<string>): [string, string][] {
  let best: { pairs: [string, string][]; repeats: number } | null = null;
  const search = (rest: string[], pairs: [string, string][], repeats: number) => {
    if (best && (best.repeats === 0 || repeats >= best.repeats)) return;
    if (!rest.length) { best = { pairs, repeats }; return; }
    const [first, ...others] = rest;
    for (let i = others.length - 1; i >= 0; i--) {
      search(others.filter((_, j) => j !== i), [...pairs, [first, others[i]]], repeats + Number(met.has(pairKey(first, others[i]))));
    }
  };
  search(ids, [], 0);
  return best!.pairs;
}
const pairKey = (a: string, b: string) => [a, b].sort().join('|');

/** Campanha de cada clube depois da rodada (0 = antes de começar), só pelos nós com vencedor. */
export function standingsAfter(field: FmCompetition['field'], nodes: FmNode[], round: number): SwissStanding[] {
  const table = new Map(field.map((f) => [f.clubId, { clubId: f.clubId, wins: 0, losses: 0 }]));
  for (const n of nodes) {
    if (!isSwiss(n) || SWISS_ROUNDS.indexOf(n.round as SwissRound) >= round || !n.winnerId) continue;
    for (const id of n.slots) {
      const row = id && table.get(id);
      if (row) row[id === n.winnerId ? 'wins' : 'losses']++;
    }
  }
  const seed = new Map(field.map((f) => [f.clubId, f.seed]));
  return [...table.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || seed.get(a.clubId)! - seed.get(b.clubId)!);
}

/** Completa o suíço a partir da R1. user prende só o desfecho do clube: passa ou cai, por um caminho livre até onde dá. */
function playSwiss(edition: FmCompetition, userClubId: string, user: { advanced: boolean } | null, revealDay: number): FmCompetition {
  let nodes = edition.nodes.map((n) => (n.winnerId ? n : { ...n, winnerId: drawWinner(edition, userClubId, n.round, n.slots as [string, string]), origin: 'SUMMARY' as const, revealDay }));
  const met = new Set(nodes.map((n) => pairKey(n.slots[0]!, n.slots[1]!)));
  for (let r = 1; r < SWISS_ROUNDS.length; r++) {
    const round = SWISS_ROUNDS[r];
    const alive = standingsAfter(edition.field, nodes, r).filter((t) => t.wins < 3 && t.losses < 3);
    const groups = new Map<string, SwissStanding[]>();
    for (const t of alive) groups.set(`${t.wins}-${t.losses}`, [...(groups.get(`${t.wins}-${t.losses}`) ?? []), t]);
    const fresh: FmNode[] = [];
    for (const group of groups.values()) {
      for (const pair of pairGroup(group.map((t) => t.clubId), met)) {
        let winnerId = drawWinner(edition, userClubId, round, pair);
        if (user && pair.includes(userClubId)) {
          const rival = pair.find((id) => id !== userClubId)!;
          const { wins, losses } = group[0];
          if (user.advanced && losses === 2) winnerId = userClubId;
          if (!user.advanced && wins === 2) winnerId = rival;
        }
        fresh.push({ id: `${edition.id}-${round.toLowerCase()}-${fresh.length + 1}`, round, slots: pair, winnerId, origin: 'SUMMARY', revealDay });
      }
    }
    for (const n of fresh) met.add(pairKey(n.slots[0]!, n.slots[1]!));
    nodes = [...nodes, ...fresh];
  }
  const standings = standingsAfter(edition.field, nodes, SWISS_ROUNDS.length);
  return { ...edition, nodes: [...nodes, ...drawBracket(edition.id, standings, revealDay)], standings, phase: 'SWISS' };
}

/** Chave vazia: 1×8, 4×5, 2×7 e 3×6. Cada vencedor alimenta uma única vaga. */
function drawBracket(id: string, standings: SwissStanding[], revealDay: number): FmNode[] {
  const quarters = QUARTERS.map(([a, b], i): FmNode => ({ id: `${id}-qf-${i + 1}`, round: 'QF', slots: [standings[a].clubId, standings[b].clubId], origin: 'SUMMARY', revealDay }));
  const next = (nodeId: string, round: 'SF' | 'F', from: [string, string]): FmNode => ({ id: nodeId, round, slots: [null, null], from, origin: 'SUMMARY', revealDay });
  return [
    ...quarters, next(`${id}-sf-1`, 'SF', [quarters[0].id, quarters[1].id]), next(`${id}-sf-2`, 'SF', [quarters[2].id, quarters[3].id]),
    next(`${id}-f-1`, 'F', [`${id}-sf-1`, `${id}-sf-2`]),
  ];
}

const slotsFrom = (nodes: FmNode[], n: FmNode): FmNode['slots'] =>
  (n.from ? [0, 1].map((i) => nodes.find((x) => x.id === n.from![i])?.winnerId ?? null) as FmNode['slots'] : n.slots);

/** Resolve quartas e semifinais. O usuário classificado chega à final pelo contrato da carreira; sem ele, a final também sai. */
function playBracket(edition: FmCompetition, userClubId: string, userIn: boolean, weekStart: number): FmCompetition {
  let { nodes } = edition;
  for (const { id } of nodes.filter((n) => !isSwiss(n))) {
    const n = nodes.find((x) => x.id === id)!;
    const slots = slotsFrom(nodes, n);
    if (n.round === 'F' && userIn) {
      nodes = setNode(nodes, id, { slots, origin: 'SCHEDULED', revealDay: weekStart + MATCH_DAY });
      continue;
    }
    const winnerId = userIn && slots.includes(userClubId) ? userClubId : drawWinner(edition, userClubId, n.round, slots as [string, string]);
    nodes = setNode(nodes, id, { slots, winnerId, revealDay: weekStart + (n.round === 'F' ? MATCH_DAY : 0) });
  }
  return { ...edition, nodes, phase: 'PLAYOFF' };
}

// ─── Semana ──────────────────────────────────────────────────────────────────

/** Os 16 da entrada, por pontos, com o clube inscrito e o rival já definido. Quem não entrou dá a vaga ao próximo. */
function entryField(state: FmCareerState, userIn: boolean, rivalId: string | null): FmCompetition['field'] {
  const pool = userIn ? state.clubs : state.clubs.filter((c) => c.id !== state.userClubId);
  const ids = majorField(pool, userIn ? state.userClubId : null, userIn);
  if (rivalId && !ids.includes(rivalId)) ids[ids.findLastIndex((id) => id !== state.userClubId)] = rivalId;
  return ids.map((id) => state.clubs.find((c) => c.id === id)!)
    .sort((a, b) => b.vrsPoints - a.vrsPoints || a.vrsRank - b.vrsRank)
    .map((c, i) => ({ clubId: c.id, seed: i + 1, points: c.vrsPoints }));
}

function openChallengers(state: FmCareerState, major: Tournament, rivalId: string | null): FmCareerState {
  const id = competitionIdOf(state.season, major);
  const userIn = rivalId !== null;
  const field = entryField(state, userIn, rivalId);
  if (new Set(field.map((f) => f.clubId)).size !== FIELD_SIZE) return state;
  const reveal = firstDayOf(absWeek(state)) + MATCH_DAY;
  const others = field.map((f) => f.clubId).filter((x) => !userIn || (x !== state.userClubId && x !== rivalId));
  const half = others.length / 2;
  const pairs: [string, string][] = [
    ...(userIn ? [[state.userClubId, rivalId] as [string, string]] : []), ...others.slice(0, half).map((a, i): [string, string] => [a, others[half + i]]),
  ];
  const edition: FmCompetition = {
    id, season: state.season, eventIds: [major.id], cycle: major.majorCycle!, format: 'MAJOR', field, phase: 'ENTRY',
    nodes: pairs.map((slots, i) => ({ id: `${id}-r1-${i + 1}`, round: 'R1', slots, origin: userIn && i === 0 ? 'SCHEDULED' : 'SUMMARY', revealDay: reveal })),
  };
  return saveEdition(state, userIn ? edition : playSwiss(edition, state.userClubId, null, reveal));
}

/**
 * Semana nova: abre ou continua o Major do calendário, com ou sem o clube. Devolve o adversário da semana; em Legends ele
 * sai do outro lado da chave. Sem edição completa, a campanha segue parcial, com o rival que o sorteio de sempre deu.
 */
export function prepareCompetition(state: FmCareerState, tournament: Tournament | null, opponentId: string | null): { state: FmCareerState; opponentId: string | null } {
  const major = majorOfWeek(state.week);
  if (!major) return { state, opponentId };
  const userIn = tournament?.kind === 'MAJOR';
  if (major.majorStage === 'CHALLENGERS') return { state: openChallengers(state, major, userIn ? opponentId : null), opponentId };
  const id = competitionIdOf(state.season, major);
  const edition = findEdition(state, id);
  const qualified = edition?.standings?.slice(0, 8).some((t) => t.clubId === state.userClubId) ?? false;
  if (!edition?.standings || edition.format !== 'MAJOR' || qualified !== userIn) {
    if (!userIn) return { state, opponentId };
    const partial: FmCompetition = {
      id, season: state.season, eventIds: [...(edition?.eventIds ?? []), major.id], cycle: major.majorCycle!, format: 'LEGACY', field: [], nodes: [], phase: 'PLAYOFF',
    };
    return { state: saveEdition(state, partial), opponentId };
  }
  const played = playBracket({ ...edition, eventIds: [...edition.eventIds, major.id] }, state.userClubId, userIn, firstDayOf(absWeek(state)));
  const final = played.nodes.at(-1)!;
  return { state: saveEdition(state, played), opponentId: userIn ? final.slots.find((x) => x !== state.userClubId)! : opponentId };
}

/** Leva o resultado do usuário para o nó dele. Em Challengers, resume o resto da fase. Uma vez por partida. */
export function recordCompetitionMatch(state: FmCareerState, match: FmMatchRecord): FmCareerState {
  const edition = state.competitions?.find((c) => c.season === match.season && c.eventIds.includes(match.tournamentId));
  const node = edition?.nodes.find((n) => n.origin === 'SCHEDULED' && !n.winnerId && n.slots.includes(match.opponentId) && n.slots.includes(state.userClubId));
  if (!edition || !node) return state;
  const won = match.result === 'V';
  const today = absDay(state);
  const nodes = setNode(edition.nodes, node.id, { winnerId: won ? state.userClubId : match.opponentId, matchId: match.id, origin: 'CAREER', revealDay: today });
  const next = { ...edition, nodes };
  return saveEdition(state, node.round === 'F' ? { ...next, phase: 'CLOSED' } : playSwiss(next, state.userClubId, { advanced: won }, today));
}

/** Fim da semana: edição cuja final já aconteceu fecha. */
export function closeCompetitions(state: FmCareerState): FmCareerState {
  const end = firstDayOf(absWeek(state) + 1) - 1;
  const done = (c: FmCompetition) => c.phase === 'PLAYOFF' && (c.format === 'LEGACY' || (!!c.nodes.at(-1)?.winnerId && c.nodes.at(-1)!.revealDay <= end));
  return state.competitions?.some(done) ? { ...state, competitions: state.competitions.map((c) => (done(c) ? { ...c, phase: 'CLOSED' as const } : c)) } : state;
}

/** Tabela da edição para a cartela com os mesmos 16 clubes. null quando a cartela travou com outra lista. */
export function standingsForBoard(state: FmCareerState, season: number, cycle: Cycle, field: string[]): SwissStanding[] | null {
  const edition = findEdition(state, majorIdOf(season, cycle));
  if (!edition?.standings || edition.field.length !== field.length) return null;
  const ids = new Set(edition.field.map((f) => f.clubId));
  return field.every((id) => ids.has(id)) ? edition.standings : null;
}

/** O Major desta semana tem quadro próprio: outros pares do circuito não podem levar o nome dele. */
export const hasOwnBracket = (state: FmCareerState, t: Tournament) => t.kind === 'MAJOR' && !!findEdition(state, competitionIdOf(state.season, t));

// ─── Leitura ─────────────────────────────────────────────────────────────────

export type FmCampaignStatus =
  /** Confronto por jogar. */
  | 'UPCOMING' | 'QUALIFIED' | 'ELIMINATED' | 'RUNNER_UP' | 'CHAMPION'
  /** Evento de uma rodada, jogado. */
  | 'WON' | 'LOST'
  /** O clube não disputou. */
  | 'ABSENT';

export interface FmCompetitionView {
  id: string;
  season: number;
  name: string;
  tournament: Tournament;
  format: FmCompetition['format'];
  cycle: Cycle | null;
  /** O que já pode aparecer. ENTRY enquanto o suíço não foi revelado. */
  phase: FmCompetition['phase'];
  field: FmCompetition['field'];
  /** Resultados futuros vêm sem vencedor e sem os lados que eles definiriam. */
  nodes: FmNode[];
  standings: SwissStanding[] | null;
  status: FmCampaignStatus;
  /** Campanha do clube no suíço, quando apurada. */
  record: { wins: number; losses: number } | null;
  /** Nó do clube mais adiante na edição. */
  focusId: string | null;
  opponentId: string | null;
  /** Partidas da carreira nesta edição, RMR incluso, da primeira à última. */
  matches: FmMatchRecord[];
}

const ALL_EVENTS = SEASON_CALENDAR.flatMap((w) => w.tournaments.map((t) => ({ week: w.week, t })));

/** Identidade de um torneio pela rota. null para id fora do calendário ou temporada que não chegou. */
export function parseCompetitionId(state: FmCareerState, id: string): { season: number; events: { week: number; t: Tournament }[] } | null {
  const [, season, rest] = /^t(\d{1,4})-(.+)$/.exec(id) ?? [];
  if (!rest || Number(season) < 1 || Number(season) > state.season) return null;
  const events = ALL_EVENTS.filter(({ t }) => t.kind !== 'PAUSA' && competitionIdOf(Number(season), t) === id);
  return events.length ? { season: Number(season), events } : null;
}

const hideFuture = (nodes: FmNode[], today: number): FmNode[] => {
  const shown = (id: string | null | undefined) => { const n = nodes.find((x) => x.id === id); return !!n && n.revealDay <= today; };
  // R1 é a entrada; os pares seguintes já contam quem venceu antes.
  const swissOut = nodes.filter(isSwiss).every((n) => n.revealDay <= today && !!n.winnerId);
  return nodes.filter((n) => n.round === 'R1' || swissOut).map((n) => {
    const open = n.revealDay <= today;
    const slots = n.from ? n.slots.map((id, i) => (shown(n.from![i]) ? id : null)) as FmNode['slots'] : n.slots;
    if (open || !n.winnerId) return { ...n, slots };
    const sealed: FmNode = { ...n, slots };
    delete sealed.winnerId;
    return sealed;
  });
};

export function getCompetitionView(state: FmCareerState, id: string, asOfDay = absDay(state)): FmCompetitionView | null {
  const parsed = parseCompetitionId(state, id);
  if (!parsed) return null;
  const { season, events } = parsed;
  const cycle = events[0].t.majorCycle ?? null;
  const isMajor = events[0].t.kind === 'MAJOR';
  const current = events.findLast((e) => season < state.season || e.week <= state.week) ?? events[0];
  const ids = new Set(events.map((e) => e.t.id));
  const rmrs = new Set(isMajor ? ALL_EVENTS.filter(({ t }) => t.kind === 'RMR' && t.majorCycle === cycle).map(({ t }) => t.id) : []);
  const matches = state.matchHistory.filter((m) => m.season === season && (ids.has(m.tournamentId) || rmrs.has(m.tournamentId))).reverse();
  const own = matches.filter((m) => ids.has(m.tournamentId));
  const last = own.at(-1) ?? null;
  const active = season === state.season ? getActiveTournamentForWeek(state) : null;
  const upcoming = !!active && ids.has(active.id) && state.lastMatchAbsWeek !== absWeek(state) && state.nextOpponentId !== null;
  const base = {
    id, season, name: events[0].t.name, tournament: current.t, cycle: isMajor ? cycle : null, matches,
    opponentId: upcoming ? state.nextOpponentId : last?.opponentId ?? null,
  };
  if (!isMajor) {
    return { ...base, format: 'WEEK', phase: last ? 'CLOSED' : 'ENTRY', field: [], nodes: [], standings: null, record: null, focusId: null,
      status: upcoming ? 'UPCOMING' : last ? (last.result === 'V' ? 'WON' : 'LOST') : 'ABSENT' };
  }
  const stageOf = (m: FmMatchRecord) => events.find((e) => e.t.id === m.tournamentId)?.t.majorStage;
  const status: FmCampaignStatus = upcoming ? 'UPCOMING' : !last ? 'ABSENT'
    : stageOf(last) === 'LEGENDS' ? (last.result === 'V' ? 'CHAMPION' : 'RUNNER_UP') : last.result === 'V' ? 'QUALIFIED' : 'ELIMINATED';
  const edition = findEdition(state, id);
  if (!edition || edition.format !== 'MAJOR') {
    // Edição que ainda vai abrir não é parcial: só não tem campo.
    const future = season === state.season && events[0].week > state.week;
    return { ...base, format: future ? 'MAJOR' : 'LEGACY', phase: future ? 'ENTRY' : edition?.phase ?? 'CLOSED', field: [], nodes: [], standings: null, record: null, focusId: null, status };
  }
  const nodes = hideFuture(edition.nodes, asOfDay);
  const revealed = nodes.some((n) => n.round === 'QF');
  const standings = revealed ? edition.standings ?? null : null;
  const mine = nodes.filter((n) => n.slots.includes(state.userClubId));
  const final = nodes.at(-1);
  return {
    ...base, format: 'MAJOR', field: edition.field, nodes, standings, status,
    phase: !revealed ? 'ENTRY' : final?.winnerId ? 'CLOSED' : edition.phase === 'CLOSED' ? 'PLAYOFF' : edition.phase,
    record: standings?.find((t) => t.clubId === state.userClubId) ?? null,
    focusId: mine.at(-1)?.id ?? final?.id ?? null,
  };
}

/** Torneio que a Visão Geral mostra: o da partida da semana, o do Major em curso ou, sem jogo, nenhum. */
export function currentCompetitionId(state: FmCareerState): string | null {
  const played = state.lastMatchAbsWeek === absWeek(state) ? state.matchHistory[0] : undefined;
  if (played?.season === state.season) {
    const t = getCalendarWeek(state.week).tournaments.find((x) => x.id === played.tournamentId);
    if (t) return competitionIdOf(state.season, t);
  }
  const active = getActiveTournamentForWeek(state);
  return active && state.nextOpponentId ? competitionIdOf(state.season, active) : null;
}
