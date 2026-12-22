// O grupo de dezesseis do Major e a chave dos playoffs. A sua campanha é a de verdade; os outros quinze são clubes da
// casa, simulados por ELO. Tudo sai da seed: a mesma campanha mostra sempre a mesma tabela.
import { makeRng, shuffle } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { hashSeed } from '../career.ts';
import { communityOpponents } from './arena.ts';
import type { UtReward } from './rewards.ts';
import { SWISS_TARGET } from './swiss.ts';
import type { SwissRound, SwissRun } from './swiss.ts';

export const FIELD_SIZE = 16;
export type MajorKind = 'ONLINE' | 'TREINO';

export interface FieldResult {
  round: number;
  opponentName: string;
  won: boolean;
  scoreFor: number;
  scoreAgainst: number;
}

export interface FieldTeam {
  /** "voce", id de clube da casa ou, no online, id de outra pessoa. */
  id: string;
  name: string;
  tag: string;
  elo: number;
  isUser: boolean;
  /** Clube da casa que joga por esta vaga nos playoffs. */
  house: { id: string; name: string; tag: string };
  wins: number;
  losses: number;
  /** Saldo de rounds. */
  diff: number;
  results: FieldResult[];
}

export interface SwissField {
  /** Da melhor campanha para a pior; saldo de rounds desempata. */
  teams: FieldTeam[];
  roundsPlayed: number;
  /** Adversário da próxima rodada, ou null com a campanha encerrada. */
  nextOpponent: FieldTeam | null;
  complete: boolean;
}

export interface FieldSetup {
  seed: number;
  user: { name: string; tag: string; elo: number };
  run: SwissRun | null | undefined;
}

const USER = 'voce';
export const recordOf = (t: Pick<FieldTeam, 'wins' | 'losses'>) => `${t.wins}-${t.losses}`;
const isAlive = (t: FieldTeam) => t.wins < SWISS_TARGET && t.losses < SWISS_TARGET;
const winChance = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

function playOut(a: { elo: number }, b: { elo: number }, rng: Rng): { aWon: boolean; loserScore: number } {
  const aWon = rng() < winChance(a.elo, b.elo);
  return { aWon, loserScore: 4 + Math.floor(rng() * 8) };
}

function settle(a: FieldTeam, b: FieldTeam, scoreA: number, scoreB: number, round: number): void {
  const note = (t: FieldTeam, other: FieldTeam, scoreFor: number, scoreAgainst: number, won: boolean) => {
    if (won) t.wins++;
    else t.losses++;
    t.diff += scoreFor - scoreAgainst;
    t.results.push({ round, opponentName: other.name, won, scoreFor, scoreAgainst });
  };
  const aWon = scoreA > scoreB;
  note(a, b, scoreA, scoreB, aWon);
  note(b, a, scoreB, scoreA, !aWon);
}

/** Quem está na mesma campanha, com o ELO mais próximo, sem repetir confronto. */
function userOpponent(user: FieldTeam, group: FieldTeam[], faced: Set<string>): FieldTeam | null {
  const options = group.filter((t) => t !== user);
  const fresh = options.filter((t) => !faced.has(t.id));
  return (fresh.length ? fresh : options).sort((a, b) => Math.abs(a.elo - user.elo) - Math.abs(b.elo - user.elo) || a.id.localeCompare(b.id))[0] ?? null;
}

export function buildSwissField({ seed, user, run }: FieldSetup): SwissField {
  const rounds = run?.rounds ?? [];
  const over = !!run && run.status !== 'ATIVO';
  const house = [...communityOpponents()].sort((a, b) => Math.abs(a.elo - user.elo) - Math.abs(b.elo - user.elo)).slice(0, FIELD_SIZE - 1);
  const blank = { wins: 0, losses: 0, diff: 0 };
  const me: FieldTeam = { id: USER, ...user, isUser: true, house: { id: USER, name: user.name, tag: user.tag }, ...blank, results: [] };
  const teams: FieldTeam[] = [me, ...house.map((c): FieldTeam => ({
    id: c.id, name: c.clubName, tag: c.clubTag, elo: c.elo, isUser: false, house: { id: c.id, name: c.clubName, tag: c.clubTag }, ...blank, results: [],
  }))];
  const pairs = new Set<string>();
  const pairKey = (a: FieldTeam, b: FieldTeam) => [a.house.id, b.house.id].sort().join('|');
  const faced = new Set<string>();

  const groupsOf = () => {
    const groups = new Map<string, FieldTeam[]>();
    for (const t of teams.filter(isAlive)) groups.set(recordOf(t), [...(groups.get(recordOf(t)) ?? []), t]);
    return groups;
  };

  let round = 0;
  for (; round < 2 * SWISS_TARGET - 1; round++) {
    // Campanha em andamento: a rodada só acontece para os outros quando acontece para você.
    if (round >= rounds.length && !over) break;
    for (const [record, group] of groupsOf()) {
      const rng = makeRng(hashSeed(`${seed}-suico-${round}-${record}`));
      let rest = group;
      if (group.includes(me)) {
        const mine = rounds[round];
        if (!mine) break;
        let rival = group.find((t) => !t.isUser && t.id === mine.opponentId);
        if (!rival) {
          // O servidor sorteou alguém fora desta chave: a vaga passa a ser dele.
          rival = userOpponent(me, group, faced)!;
          const twin = teams.find((t) => t.id === mine.opponentId);
          if (twin) {
            const { id, name, tag, elo, house: slot } = twin;
            Object.assign(twin, { id: rival.id, name: rival.name, tag: rival.tag, elo: rival.elo, house: rival.house });
            Object.assign(rival, { id, name, tag, elo, house: slot });
          } else Object.assign(rival, { id: mine.opponentId, name: mine.opponentName, tag: mine.opponentName.slice(0, 4).toUpperCase() });
        }
        faced.add(rival.id);
        pairs.add(pairKey(me, rival));
        settle(me, rival, mine.scoreYou, mine.scoreOpponent, round + 1);
        rest = group.filter((t) => t !== me && t !== rival);
      }
      const queue = shuffle(rng, rest);
      while (queue.length > 1) {
        const a = queue.shift()!;
        const at = Math.max(0, queue.findIndex((t) => !pairs.has(pairKey(a, t))));
        const [b] = queue.splice(at, 1);
        pairs.add(pairKey(a, b));
        const { aWon, loserScore } = playOut(a, b, rng);
        settle(a, b, aWon ? 13 : loserScore, aWon ? loserScore : 13, round + 1);
      }
    }
  }
  const nextOpponent = over || !isAlive(me) ? null : userOpponent(me, groupsOf().get(recordOf(me))!, faced);
  return {
    roundsPlayed: round, nextOpponent, complete: teams.every((t) => !isAlive(t)),
    teams: [...teams].sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.diff - a.diff || b.elo - a.elo),
  };
}

// ─── Playoffs ────────────────────────────────────────────────────────────────

export const PLAYOFF_ROUNDS = ['Quartas', 'Semifinal', 'Final'] as const;

export interface MajorPlayoff {
  /** Campanha a que pertence: a data da sexta-feira ou "treino-3". */
  runId: string;
  status: 'ATIVO' | 'CAMPEAO' | 'ELIMINADO';
  rounds: SwissRound[];
}

export interface BracketSide {
  id: string;
  name: string;
  tag: string;
  isUser: boolean;
  seed: number;
}

export interface BracketMatch {
  a: BracketSide | null;
  b: BracketSide | null;
  scoreA: number | null;
  scoreB: number | null;
  winnerId: string | null;
}

export interface MajorBracket {
  rounds: { name: (typeof PLAYOFF_ROUNDS)[number]; matches: BracketMatch[] }[];
  /** Seu próximo adversário, se ainda há partida. */
  opponent: BracketSide | null;
  champion: BracketSide | null;
}

/** 1º × 8º, 4º × 5º, 2º × 7º e 3º × 6º, para os dois primeiros só se verem na final. */
const SEEDING = [[0, 7], [3, 4], [1, 6], [2, 5]];

/** null enquanto o suíço não definiu os oito. */
export function buildMajorBracket(field: SwissField, seed: number, playoff: MajorPlayoff | null | undefined): MajorBracket | null {
  if (!field.complete) return null;
  const elo = new Map(field.teams.map((t) => [t.house.id, t.elo]));
  const top = field.teams.filter((t) => t.wins >= SWISS_TARGET).map((t, i): BracketSide => ({ ...t.house, isUser: t.isUser, seed: i + 1 }));
  const inIt = top.some((t) => t.isUser);
  const played = playoff?.rounds.length ?? 0;
  const showAll = !inIt || (!!playoff && playoff.status !== 'ATIVO');
  let sides: (BracketSide | null)[] = SEEDING.flat().map((i) => top[i]);
  const rounds = PLAYOFF_ROUNDS.map((name, r) => {
    const matches: BracketMatch[] = [];
    for (let m = 0; m < sides.length / 2; m++) {
      const [a, b] = [sides[m * 2], sides[m * 2 + 1]];
      const match: BracketMatch = { a, b, scoreA: null, scoreB: null, winnerId: null };
      const mine = a?.isUser || b?.isUser ? playoff?.rounds[r] : undefined;
      if (a && b && mine) {
        [match.scoreA, match.scoreB] = a.isUser ? [mine.scoreYou, mine.scoreOpponent] : [mine.scoreOpponent, mine.scoreYou];
      } else if (a && b && !a.isUser && !b.isUser && (showAll || r < played)) {
        const { aWon, loserScore } = playOut({ elo: elo.get(a.id)! }, { elo: elo.get(b.id)! }, makeRng(hashSeed(`${seed}-playoff-${r}-${m}`)));
        [match.scoreA, match.scoreB] = aWon ? [13, loserScore] : [loserScore, 13];
      }
      if (match.scoreA !== null && match.scoreB !== null) match.winnerId = (match.scoreA > match.scoreB ? a : b)!.id;
      matches.push(match);
    }
    sides = matches.map((m) => (m.winnerId ? (m.a!.id === m.winnerId ? m.a : m.b) : null));
    return { name, matches };
  });
  const pending = rounds.flatMap((r) => r.matches).find((m) => !m.winnerId && (m.a?.isUser || m.b?.isUser));
  return { rounds, opponent: pending ? (pending.a?.isUser ? pending.b : pending.a) : null, champion: sides[0] };
}

// ─── Colocação, prêmio e histórico ───────────────────────────────────────────

export type MajorPlacement = 'CAMPEAO' | 'VICE' | 'SEMI' | 'QUARTAS' | '9-11' | '12-14' | '15-16';

export interface MajorPrize {
  placement: MajorPlacement;
  label: string;
  detail: string;
  /** Além do prêmio da classificação. null = nada. */
  reward: UtReward | null;
}

/** Vale no Major de fim de semana. O de treino não paga nada. */
export const MAJOR_PRIZES: MajorPrize[] = [
  { placement: 'CAMPEAO', label: 'Campeão', detail: 'Vence a final', reward: { coins: 20_000, packs: { MAJOR_FOIL: 1 }, evoTickets: 2 } },
  { placement: 'VICE', label: 'Vice', detail: 'Perde a final', reward: { coins: 10_000, packs: { OURO_RMR: 1 }, evoTickets: 1 } },
  { placement: 'SEMI', label: '3º e 4º', detail: 'Cai na semifinal', reward: { coins: 5_000, packs: { BRONZE: 1 } } },
  { placement: 'QUARTAS', label: '5º a 8º', detail: 'Classificado, cai nas quartas', reward: null },
  { placement: '9-11', label: '9º a 11º', detail: 'Eliminado em 2-3', reward: null },
  { placement: '12-14', label: '12º a 14º', detail: 'Eliminado em 1-3', reward: null },
  { placement: '15-16', label: '15º e 16º', detail: 'Eliminado em 0-3', reward: null },
];

export interface MajorHistoryEntry {
  id: string;
  kind: MajorKind;
  /** Data da sexta-feira, ou a data em que o treino acabou. */
  date: string;
  record: string;
  diff: number;
  placement: MajorPlacement;
}

export function placementOf(run: Pick<SwissRun, 'wins' | 'losses'>, playoff?: MajorPlayoff | null): MajorPlacement {
  if (run.losses >= SWISS_TARGET) return run.wins === 2 ? '9-11' : run.wins === 1 ? '12-14' : '15-16';
  if (playoff?.status === 'CAMPEAO') return 'CAMPEAO';
  return playoff?.status === 'ELIMINADO' ? (['QUARTAS', 'SEMI', 'VICE'] as const)[playoff.rounds.length - 1] : 'QUARTAS';
}

const HISTORY_LIMIT = 30;

/** A mesma campanha atualiza a própria linha em vez de repetir. */
export const upsertMajorHistory = (history: MajorHistoryEntry[] | undefined, entry: MajorHistoryEntry): MajorHistoryEntry[] => {
  const old = history ?? [];
  return old.some((h) => h.id === entry.id) ? old.map((h) => (h.id === entry.id ? { ...entry, date: h.date } : h)) : [entry, ...old].slice(0, HISTORY_LIMIT);
};

export const runDiff = (rounds: Pick<SwissRound, 'scoreYou' | 'scoreOpponent'>[]) => rounds.reduce((sum, r) => sum + r.scoreYou - r.scoreOpponent, 0);
