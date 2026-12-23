// Pick'Em do Major: 16 clubes, três baldes de palpite, um cadeado e a conferência depois da fase suíça.
// A tabela suíça sai da força dos clubes no save. A campanha do usuário manda: se ele passou ou caiu, a tabela concorda.
import { makeRng, shuffle } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { CalendarState, Tournament } from '../../data/tournaments.ts';
import { hashSeed } from '../career.ts';

export type PickBucket = 'INVICTO' | 'AVANCA' | 'ZERADO';
export type PickMedal = 'OURO' | 'PRATA' | 'BRONZE' | null;
export type MajorCycle = NonNullable<Tournament['majorCycle']>;

/** Quantos clubes cabem em cada balde e quanto vale cada acerto. */
export const PICK_RULES: Record<PickBucket, { label: string; size: number; points: number }> = {
  INVICTO: { label: '3–0', size: 2, points: 2 },
  AVANCA: { label: 'Avançam', size: 6, points: 1 },
  ZERADO: { label: '0–3', size: 2, points: 2 },
};
export const PICK_BUCKETS = Object.keys(PICK_RULES) as PickBucket[];
export const MAX_PICK_POINTS = PICK_BUCKETS.reduce((s, b) => s + PICK_RULES[b].size * PICK_RULES[b].points, 0);
const MEDALS: [PickMedal, number][] = [['OURO', 10], ['PRATA', 7], ['BRONZE', 4]];

export type Picks = Record<PickBucket, string[]>;

export interface SwissStanding {
  clubId: string;
  wins: number;
  losses: number;
}

export interface PickemBoard {
  season: number;
  cycle: MajorCycle;
  majorName: string;
  /** Os 16 do cadeado em diante. O ranking muda, a lista não. */
  field: string[];
  picks: Picks;
  locked: boolean;
  /** null enquanto a fase não acaba. */
  standings: SwissStanding[] | null;
  /** O usuário já abriu o resultado. */
  checked: boolean;
}

export const emptyPicks = (): Picks => ({ INVICTO: [], AVANCA: [], ZERADO: [] });

const FIELD_SIZE = 16;

export interface MajorEvent {
  cycle: MajorCycle;
  name: string;
  week: number;
}

/** O Major cuja fase suíça ainda não acabou, ou null depois do último do ano. */
export function nextMajor(week: number): MajorEvent | null {
  for (const w of SEASON_CALENDAR) {
    const major = w.tournaments.find((t) => t.majorStage === 'CHALLENGERS');
    if (major && w.week >= week) return { cycle: major.majorCycle!, name: major.name, week: w.week };
  }
  return null;
}

export const challengersWeekOf = (cycle: MajorCycle): number =>
  SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.majorCycle === cycle && t.majorStage === 'CHALLENGERS'))!.week;

/** Os 16 melhores do ranking, e o clube do usuário se ele foi convidado. */
export function majorField(clubs: Pick<RealClub, 'id' | 'vrsRank'>[], userClubId: string | null, hasSpot: boolean): string[] {
  const ranked = [...clubs].sort((a, b) => a.vrsRank - b.vrsRank);
  const field = ranked.slice(0, FIELD_SIZE).map((c) => c.id);
  if (hasSpot && userClubId && !field.includes(userClubId) && ranked.some((c) => c.id === userClubId)) field[FIELD_SIZE - 1] = userClubId;
  return field;
}

/** Põe o clube no balde. De novo no mesmo balde, tira. Balde cheio ou palpite travado não muda nada. */
export function togglePick(board: PickemBoard, bucket: PickBucket, clubId: string): PickemBoard {
  if (board.locked || !board.field.includes(clubId)) return board;
  const had = board.picks[bucket].includes(clubId);
  if (!had && board.picks[bucket].length >= PICK_RULES[bucket].size) return board;
  const picks = Object.fromEntries(PICK_BUCKETS.map((b) => [b, board.picks[b].filter((id) => id !== clubId)])) as Picks;
  if (!had) picks[bucket] = [...picks[bucket], clubId];
  return { ...board, picks };
}

export const isBoardFull = (board: PickemBoard) => PICK_BUCKETS.every((b) => board.picks[b].length === PICK_RULES[b].size);

export const lockBoard = (board: PickemBoard): PickemBoard => (isBoardFull(board) ? { ...board, locked: true } : board);

function playSwiss(field: string[], strength: (id: string) => number, rng: Rng): SwissStanding[] {
  const table = field.map((clubId): SwissStanding => ({ clubId, wins: 0, losses: 0 }));
  const met = new Set<string>();
  const key = (a: string, b: string) => [a, b].sort().join('|');
  while (table.some((t) => t.wins < 3 && t.losses < 3)) {
    const alive = shuffle(rng, table.filter((t) => t.wins < 3 && t.losses < 3));
    const groups = new Map<string, SwissStanding[]>();
    for (const t of alive) groups.set(`${t.wins}-${t.losses}`, [...(groups.get(`${t.wins}-${t.losses}`) ?? []), t]);
    for (const group of groups.values()) {
      while (group.length > 1) {
        const a = group.shift()!;
        // Sem revanche quando dá para evitar.
        const at = Math.max(0, group.findIndex((t) => !met.has(key(a.clubId, t.clubId))));
        const [b] = group.splice(at, 1);
        met.add(key(a.clubId, b.clubId));
        const chance = 1 / (1 + Math.exp(-(strength(a.clubId) - strength(b.clubId)) / 420));
        const [w, l] = rng() < chance ? [a, b] : [b, a];
        w.wins++;
        l.losses++;
      }
    }
  }
  return table.sort((a, b) => b.wins - a.wins || a.losses - b.losses || strength(b.clubId) - strength(a.clubId));
}

/** Tabela da fase. user diz se o clube do usuário passou; sem ele, só a força decide. A mesma semente dá a mesma tabela. */
export function simulateMajorSwiss(
  field: string[], clubs: Pick<RealClub, 'id' | 'vrsPoints'>[], seed: string, user: { clubId: string; advanced: boolean } | null,
): SwissStanding[] {
  const points = new Map(clubs.map((c) => [c.id, c.vrsPoints]));
  const forced = user && field.includes(user.clubId) ? user : null;
  for (let attempt = 0; ; attempt++) {
    // O empurrão cresce até a tabela concordar com o que o usuário jogou.
    const push = forced ? attempt * 40 * (forced.advanced ? 1 : -1) : 0;
    const table = playSwiss(field, (id) => (points.get(id) ?? 0) + (id === forced?.clubId ? push : 0), makeRng(hashSeed(`${seed}-suico-${attempt}`)));
    if (!forced || (table.find((t) => t.clubId === forced.clubId)!.wins === 3) === forced.advanced) return table;
  }
}

/** Acertou o clube no balde? 3–0 e 0–3 pedem o placar exato; Avançam vale para qualquer classificado que perdeu uma. */
export function isHit(bucket: PickBucket, standing: SwissStanding | undefined): boolean {
  if (!standing) return false;
  if (bucket === 'INVICTO') return standing.wins === 3 && standing.losses === 0;
  if (bucket === 'ZERADO') return standing.wins === 0;
  return standing.wins === 3 && standing.losses > 0;
}

export function scoreBoard(board: PickemBoard): { points: number; hits: number; medal: PickMedal } | null {
  const { standings } = board;
  if (!standings || !board.locked) return null;
  let points = 0;
  let hits = 0;
  for (const bucket of PICK_BUCKETS) {
    for (const id of board.picks[bucket]) {
      if (!isHit(bucket, standings.find((s) => s.clubId === id))) continue;
      hits++;
      points += PICK_RULES[bucket].points;
    }
  }
  return { points, hits, medal: MEDALS.find(([, min]) => points >= min)?.[0] ?? null };
}

/** O que o Pick'Em lê de um save. A carreira de técnico e a solo atendem. */
export interface PickemWorld extends Pick<CalendarState, 'week' | 'majorSpot' | 'majorRun'> {
  season: number;
  clubs: Pick<RealClub, 'id' | 'vrsRank' | 'vrsPoints'>[];
  userClubId: string | null;
  seed: string;
  playedThisWeek: boolean;
  /** Os 16 da fase, quando quem chama já sabe. Sem ele, os 16 primeiros do ranking. */
  field?: string[];
}

/** Cartela do próximo Major, com a lista de clubes de hoje enquanto não trava. null sem Major pela frente. */
export function draftBoard(boards: PickemBoard[], world: PickemWorld): PickemBoard | null {
  const major = nextMajor(world.week);
  if (!major) return null;
  const saved = boards.find((b) => b.season === world.season && b.cycle === major.cycle);
  if (saved?.locked) return saved;
  const field = world.field ?? majorField(world.clubs, world.userClubId, world.majorSpot === major.cycle || world.majorRun?.cycle === major.cycle);
  const picks = Object.fromEntries(PICK_BUCKETS.map((b) => [b, (saved?.picks[b] ?? []).filter((id) => field.includes(id))])) as Picks;
  return { season: world.season, cycle: major.cycle, majorName: major.name, field, picks, locked: false, standings: null, checked: false };
}

/** Depois da própria partida na fase, já se sabe demais: a cartela fecha. */
export const canStillPick = (world: PickemWorld): boolean => {
  const major = nextMajor(world.week);
  return !!major && !(world.week === major.week && world.playedThisWeek);
};

const BOARD_LIMIT = 12;

export const saveBoard = (boards: PickemBoard[], board: PickemBoard): PickemBoard[] =>
  [board, ...boards.filter((b) => b.season !== board.season || b.cycle !== board.cycle)].slice(0, BOARD_LIMIT);

/** Virada da semana: a cartela travada cuja fase acabou ganha a tabela. Sem nada a resolver, volta a mesma referência. */
export function settleBoards(boards: PickemBoard[], world: PickemWorld): PickemBoard[] {
  const due = (b: PickemBoard) => b.locked && !b.standings && (b.season < world.season || challengersWeekOf(b.cycle) < world.week);
  if (!boards.some(due)) return boards;
  return boards.map((b) => {
    if (!due(b)) return b;
    const run = b.season === world.season && world.majorRun?.cycle === b.cycle ? world.majorRun : null;
    const user = run && world.userClubId ? { clubId: world.userClubId, advanced: run.stage !== 'CHALLENGERS' } : null;
    return { ...b, standings: simulateMajorSwiss(b.field, world.clubs, `${world.seed}-${b.season}-${b.cycle}`, user) };
  });
}
