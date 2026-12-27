// Major de Fim de Semana: suíço de verdade. Três vitórias classificam, três derrotas eliminam, e cada rodada é contra
// alguém com a mesma campanha.
import type { Rng } from '../../../engine/rng.ts';

export const SWISS_TARGET = 3;
const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * 24 * HOUR_MS;
/** Abre sexta às 12h e fecha segunda às 3h, no horário de Brasília. */
const OPEN_MS = 63 * HOUR_MS;
/** Sexta-feira, 2 de janeiro de 1970, 15h UTC. */
const FIRST_OPENING_MS = (24 + 15) * HOUR_MS;

export interface SwissWindow {
  /** Data da sexta-feira: "2026-12-25". Durante a semana, é a próxima. */
  week: string;
  open: boolean;
  opensAt: number;
  closesAt: number;
}

export function swissWindow(now: number): SwissWindow {
  const latest = FIRST_OPENING_MS + Math.floor((now - FIRST_OPENING_MS) / WEEK_MS) * WEEK_MS;
  const open = now < latest + OPEN_MS;
  const opensAt = open ? latest : latest + WEEK_MS;
  return { week: new Date(opensAt).toISOString().slice(0, 10), open, opensAt, closesAt: opensAt + OPEN_MS };
}

export type SwissStatus = 'ATIVO' | 'CLASSIFICADO' | 'ELIMINADO';

export interface SwissRound {
  matchId: string;
  /** Campanha dos dois ao entrar: "1-0". */
  record: string;
  opponentId: string;
  opponentName: string;
  won: boolean;
  scoreYou: number;
  scoreOpponent: number;
}

export interface SwissRun {
  week: string;
  wins: number;
  losses: number;
  status: SwissStatus;
  rounds: SwissRound[];
  /** Número da campanha de treino. Ausente no online e em saves antigos. */
  campaign?: number;
}

export const createSwissRun = (week: string): SwissRun => ({ week, wins: 0, losses: 0, status: 'ATIVO', rounds: [] });

export const swissRecord = (run: Pick<SwissRun, 'wins' | 'losses'>) => `${run.wins}-${run.losses}`;

/** Soma a rodada. Campanha encerrada, ou partida já somada, devolve a mesma. */
export function recordSwissRound(run: SwissRun, round: Omit<SwissRound, 'record'>): SwissRun {
  if (run.status !== 'ATIVO' || run.rounds.some((r) => r.matchId === round.matchId)) return run;
  const wins = run.wins + Number(round.won);
  const losses = run.losses + Number(!round.won);
  return {
    ...run, wins, losses, status: wins >= SWISS_TARGET ? 'CLASSIFICADO' : losses >= SWISS_TARGET ? 'ELIMINADO' : 'ATIVO',
    rounds: [...run.rounds, { ...round, record: swissRecord(run) }],
  };
}

export interface SwissCandidate {
  id: string;
  elo: number;
  run: SwissRun | null | undefined;
}

/** Alguém do mesmo fim de semana e da mesma campanha, que ainda não foi enfrentado, entre os três ELOs mais próximos. */
export function pickSwissOpponent<T extends SwissCandidate>(candidates: T[], me: { id: string; elo: number; run: SwissRun }, rng: Rng): T | null {
  const near = candidates
    .filter((c) => c.id !== me.id && c.run?.week === me.run.week && c.run.status === 'ATIVO' && swissRecord(c.run) === swissRecord(me.run)
      && !me.run.rounds.some((r) => r.opponentId === c.id))
    .sort((a, b) => Math.abs(a.elo - me.elo) - Math.abs(b.elo - me.elo)).slice(0, 3);
  return near.length ? near[Math.floor(rng() * near.length)] : null;
}

/** Sem gente na mesma campanha, entra um clube da comunidade: mais forte para quem vence, mais fraco para quem perde. */
export const swissTargetElo = (elo: number, run: Pick<SwissRun, 'wins' | 'losses'>) => elo + (run.wins - run.losses) * 100;

export const SWISS_FRAME = 'MAJOR_SUICO';
export const SWISS_PRIZE_COINS = 12_000;
/** Não começa com "Major": no perfil, esse prefixo abre a conquista do Major de verdade. */
export const swissTrophyLabel = (week: string) => `Campeão do Suíço • Major de Fim de Semana ${week}`;
