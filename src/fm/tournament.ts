/**
 * Motor de torneios: suíço, pontos corridos e mata-mata, sem saber nada sobre CS.
 * As funções que recebem `TournamentState` e não devolvem nada alteram o rascunho.
 */
import type { BestOf, Fixture, StageId, TournamentEntry, TournamentState } from './types';
import type { Rng } from './rng';

export interface TournamentSetup {
  id: string;
  name: string;
  stage: StageId;
  teamIds: string[];
  prizePool: number;
  userTeamId: string;
  isLan: boolean;
}

const newEntry = (teamId: string): TournamentEntry => ({
  teamId, wins: 0, losses: 0, mapDiff: 0, status: 'alive', opponents: [],
});

function base(setup: TournamentSetup): Omit<TournamentState, 'format' | 'totalRounds'> {
  return {
    id: setup.id, name: setup.name, stage: setup.stage, round: 1,
    winsToAdvance: 0, lossesToExit: 0, advanceCount: 0,
    entries: setup.teamIds.map(newEntry), fixtures: [], finished: false, championId: null, prizePool: setup.prizePool,
  };
}

function fixture(t: TournamentState, a: string, b: string, label: string, bestOf: BestOf, userId: string, isLan: boolean): Fixture {
  return {
    id: `${t.id}_r${t.round}_${t.fixtures.length}`, stage: t.stage, round: t.round, label,
    teamIds: a === userId || b !== userId ? [a, b] : [b, a], // usuário sempre no slot 0
    bestOf, isLan, isUserMatch: a === userId || b === userId, winnerId: null, mapScore: null,
  };
}

/** Suíço: cada time sai com N vitórias (avança) ou N derrotas (cai). Os ids vêm em ordem de seed. */
export function createSwiss(setup: TournamentSetup, target: 2 | 3): TournamentState {
  const t: TournamentState = {
    ...base(setup), format: 'swiss', totalRounds: target * 2 - 1, winsToAdvance: target, lossesToExit: target,
    advanceCount: setup.teamIds.length / 2,
  };
  const half = setup.teamIds.length / 2;
  for (let i = 0; i < half; i++) {
    t.fixtures.push(fixture(t, setup.teamIds[i], setup.teamIds[i + half], 'Rodada 1', 1, setup.userTeamId, setup.isLan));
  }
  return t;
}

/** Turno único, pelo método do círculo. Exige número par de times. */
export function createRoundRobin(setup: TournamentSetup, advanceCount: number, bestOf: BestOf): TournamentState {
  const n = setup.teamIds.length;
  const t: TournamentState = { ...base(setup), format: 'round_robin', totalRounds: n - 1, advanceCount };
  const circle = [...setup.teamIds];
  for (let round = 1; round < n; round++) {
    t.round = round;
    for (let i = 0; i < n / 2; i++) {
      t.fixtures.push(fixture(t, circle[i], circle[n - 1 - i], `Rodada ${round}`, bestOf, setup.userTeamId, setup.isLan));
    }
    circle.splice(1, 0, circle.pop() as string);
  }
  t.round = 1;
  return t;
}

const ELIM_LABELS: Record<number, string> = { 8: 'Quartas de final', 4: 'Semifinal', 2: 'Grande final' };

/** Mata-mata de 8. Os ids vêm em ordem de seed: 1x8, 4x5, 2x7, 3x6. */
export function createSingleElim(setup: TournamentSetup): TournamentState {
  const t: TournamentState = { ...base(setup), format: 'single_elim', totalRounds: 3, advanceCount: 1 };
  for (const [a, b] of [[0, 7], [3, 4], [1, 6], [2, 5]]) {
    t.fixtures.push(fixture(t, setup.teamIds[a], setup.teamIds[b], ELIM_LABELS[8], 3, setup.userTeamId, setup.isLan));
  }
  return t;
}

export const currentFixtures = (t: TournamentState): Fixture[] =>
  t.finished ? [] : t.fixtures.filter((f) => f.round === t.round);

export function entryOf(t: TournamentState, teamId: string): TournamentEntry | undefined {
  return t.entries.find((e) => e.teamId === teamId);
}

/** Classificação: vitórias, menos derrotas, saldo de mapas e, por fim, ordem de seed. */
export function standings(t: TournamentState): TournamentEntry[] {
  return [...t.entries].sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.mapDiff - a.mapDiff);
}

/** (rascunho) */
export function recordFixture(t: TournamentState, fixtureId: string, winnerSlot: 0 | 1, mapScore: [number, number]): void {
  const match = t.fixtures.find((f) => f.id === fixtureId);
  if (!match || match.winnerId !== null) return;
  match.winnerId = match.teamIds[winnerSlot];
  match.mapScore = mapScore;
  match.teamIds.forEach((teamId, slot) => {
    const entry = entryOf(t, teamId);
    if (!entry) return;
    entry.opponents.push(match.teamIds[1 - slot]);
    entry.mapDiff += mapScore[slot] - mapScore[1 - slot];
    if (slot === winnerSlot) entry.wins++;
    else entry.losses++;
    if (t.format === 'swiss') {
      if (entry.wins >= t.winsToAdvance) entry.status = 'advanced';
      else if (entry.losses >= t.lossesToExit) entry.status = 'eliminated';
    } else if (t.format === 'single_elim' && slot !== winnerSlot) {
      entry.status = 'eliminated';
    }
  });
}

/** Emparelha um grupo de mesma campanha evitando revanche sempre que existir solução. */
function pairWithoutRematch(group: TournamentEntry[]): [TournamentEntry, TournamentEntry][] {
  const search = (left: TournamentEntry[]): [TournamentEntry, TournamentEntry][] | null => {
    if (left.length === 0) return [];
    const [first, ...others] = left;
    for (const rival of [...others].reverse()) {
      if (first.opponents.includes(rival.teamId)) continue;
      const tail = search(others.filter((e) => e !== rival));
      if (tail) return [[first, rival], ...tail];
    }
    return null;
  };
  const solution = search(group);
  if (solution) return solution;
  return group.slice(0, group.length / 2).map((entry, i) => [entry, group[group.length - 1 - i]]);
}

/** (rascunho) Fecha a rodada, se todas as partidas acabaram, e monta a próxima. */
export function closeRound(t: TournamentState, userTeamId: string, rng: Rng): void {
  const played = currentFixtures(t);
  if (played.length === 0 || played.some((f) => f.winnerId === null)) return;
  const isLan = played[0].isLan;

  if (t.format === 'round_robin') {
    if (t.round < t.totalRounds) {
      t.round++;
      return;
    }
    standings(t).forEach((entry, index) => { entry.status = index < t.advanceCount ? 'advanced' : 'eliminated'; });
    t.finished = true;
    t.championId = standings(t)[0].teamId;
    return;
  }

  if (t.format === 'single_elim') {
    const winners = played.map((f) => f.winnerId as string);
    if (winners.length === 1) {
      t.finished = true;
      t.championId = winners[0];
      const champion = entryOf(t, winners[0]);
      if (champion) champion.status = 'advanced';
      return;
    }
    t.round++;
    for (let i = 0; i < winners.length; i += 2) {
      const bestOf: BestOf = winners.length === 2 ? 5 : 3;
      t.fixtures.push(fixture(t, winners[i], winners[i + 1], ELIM_LABELS[winners.length], bestOf, userTeamId, isLan));
    }
    return;
  }

  const alive = t.entries.filter((e) => e.status === 'alive');
  if (alive.length === 0) {
    t.finished = true;
    t.championId = standings(t)[0].teamId;
    return;
  }
  t.round++;
  const records = [...new Set(alive.map((e) => e.wins))].sort((a, b) => b - a);
  for (const wins of records) {
    const group = rng.shuffle(alive.filter((e) => e.wins === wins)).sort((a, b) => b.mapDiff - a.mapDiff);
    for (const [a, b] of pairWithoutRematch(group)) {
      const decisive = a.wins === t.winsToAdvance - 1 || a.losses === t.lossesToExit - 1;
      t.fixtures.push(
        fixture(t, a.teamId, b.teamId, `Rodada ${t.round} · ${a.wins}-${a.losses}`, decisive ? 3 : 1, userTeamId, isLan),
      );
    }
  }
}
