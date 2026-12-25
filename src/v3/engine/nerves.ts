// A cabeça de quem entrou favorito: a zebra abre, ele sente, para o jogo, briga, e às vezes se acha de novo. Com o placar
// do lado dele é o contrário, e ele joga solto: por isso o começo pesa tanto. Só existe contra quem é muito melhor.
import type { LiveMatchState, NerveEvent, Nerves, TeamBuy } from '../types.ts';
import { clamp, hashSeed } from './career.ts';
import { swapsBy } from './overtime.ts';

export type Mood = 'SHAKEN' | 'FIGHT' | 'LOOSE';

/** O que o round muda na pressão. Perder para quem comprou menos é o que mais dói. */
const WON = 8, WON_POORER = 30, RUNNING = 12, AHEAD = 10, LOST = -15, BEHIND = -6;
/** Rounds seguidos que já são sequência, e a vantagem no placar que já é notícia. */
const RUN = 3, LEAD = 3;
/** Daqui para cima eles sentem, daqui o banco deles para o jogo, aqui se acham de novo e daqui para baixo jogam soltos. */
const FEELS = 40, BREAKS = 70, CALMS = 15, RELAXES = -30;
const LOWEST = -60;
/** O que a pausa deles alivia, e a parte do embalo que sobra depois da nossa. */
const PAUSE_RELIEF = 35, OUR_PAUSE = 0.4;
/** Rounds que a briga dura, e o humor que ela deixa nos dois. */
const FIGHT_ROUNDS = 4;
const FIGHT_TILT = -40;
/** Pontos percentuais por round para o azarão. */
const MOOD_PP: Record<Mood, number> = { SHAKEN: 3, FIGHT: 6, LOOSE: -2 };
const BUY_RANK: Record<TeamBuy, number> = { eco: 0, pistol: 1, force: 1, gun: 2 };

export const freshNerves = (): Nerves => ({ level: 0, log: [] });

/** Como eles estão agora. null é o normal de um time grande. */
export function rivalMood({ nerves, round }: Pick<LiveMatchState, 'nerves' | 'round'>): Mood | null {
  if (!nerves) return null;
  const last = nerves.log[nerves.log.length - 1];
  const fight = nerves.log.findLast((e) => e.kind === 'FIGHT');
  if (fight && round <= fight.round + FIGHT_ROUNDS) return 'FIGHT';
  if (last && last.kind !== 'CALM') return 'SHAKEN';
  return nerves.level <= RELAXES ? 'LOOSE' : null;
}

export const nervesPp = (m: Pick<LiveMatchState, 'nerves' | 'round'>): number => {
  const mood = rivalMood(m);
  return mood ? MOOD_PP[mood] : 0;
};

/** A nossa pausa corta o embalo de quem joga solto. */
export function cutRhythm(m: LiveMatchState): void {
  if (m.nerves && m.nerves.level < 0) m.nerves = { ...m.nerves, level: Math.round(m.nerves.level * OUR_PAUSE) };
}

/** Fecha o round na cabeça deles, com o placar já somado. Devolve o que mudou, quando muda alguma coisa que se veja. */
export function nervesAfterRound(m: LiveMatchState): NerveEvent | null {
  const { nerves, round, userSide } = m;
  if (!nerves || m.finished) return null;
  const foe = userSide === 'TR' ? 'CT' : 'TR';
  const [ours, theirs] = userSide === 'TR' ? [m.scoreTR, m.scoreCT] : [m.scoreCT, m.scoreTR];
  const run = m.opponentLossStreak;
  const poorer = m.roundBuy !== undefined && BUY_RANK[m.roundBuy[userSide]] < BUY_RANK[m.roundBuy[foe]];
  const change = run ? WON + (poorer ? WON_POORER : 0) + (run >= RUN ? RUNNING : 0) + (ours - theirs >= LEAD ? AHEAD : 0) : LOST + (theirs - ours >= LEAD ? BEHIND : 0);
  const before = rivalMood(m);
  let level = clamp(nerves.level + change, LOWEST, 100);
  let kind: NerveEvent['kind'] | null = null;
  if (level >= BREAKS) {
    // Uma pausa por metade segura o time. Sem ela, estoura.
    const paused = nerves.log.some((e) => e.kind === 'PAUSE' && swapsBy(e.round) === swapsBy(round));
    if (!paused) [kind, level] = ['PAUSE', level - PAUSE_RELIEF];
    else if (before !== 'FIGHT') [kind, level] = ['FIGHT', FEELS];
  } else if (level >= FEELS && (!before || before === 'LOOSE')) kind = 'SHAKEN';
  else if (level < CALMS && before === 'SHAKEN') kind = 'CALM';
  const event: NerveEvent | null = kind && { round, kind, ...(kind === 'FIGHT' && { ids: twoOf(m) }) };
  m.nerves = { level, log: event ? [...nerves.log, event] : nerves.log };
  return event;
}

/** Os dois que discutem: o mais nervoso e um dos outros. */
function twoOf(m: LiveMatchState): string[] {
  const [first, ...rest] = m.units.filter((u) => u.side !== m.userSide).sort((a, b) => a.tilt - b.tilt);
  return [first.id, rest[hashSeed(`${m.id}-${m.round}-briga`) % rest.length].id];
}
/** O humor de quem brigou. */
export const fightTilt = (tilt: number): number => Math.min(tilt, FIGHT_TILT);
