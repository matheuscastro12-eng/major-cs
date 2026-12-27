// A jogada contada: por que ela pesa contra este rival, como saiu em campo e no que deu. O intervalo, o meio do round e a
// tela final leem daqui, para dizerem a mesma coisa.
import type { TranslationKey } from '../i18n/types.ts';
import type { PlayEdge, PlayMastery, PlayRow, PlayRun, RoundResult } from '../types.ts';
import type { CallText } from './callStory.ts';

type Tone = 'good' | 'bad' | 'flat';
type Round = Pick<RoundResult, 'winner' | 'facts'>;

export const MASTERY_NAME: Record<PlayMastery, TranslationKey> = { RAW: 'plays.mastery.RAW', DRILLED: 'plays.mastery.DRILLED', SHARP: 'plays.mastery.SHARP' };
/** O que esperar dela em campo, com o domínio de hoje. */
export const MASTERY_MEANS: Record<PlayMastery, TranslationKey> = { RAW: 'live.run.means.RAW', DRILLED: 'live.run.means.DRILLED', SHARP: 'live.run.means.SHARP' };

/** O que eles fazem e a jogada pune, ou alimenta. */
export function edgeLine({ of, habit, style, site, pp }: PlayEdge): CallText {
  if (habit) return { key: `plays.vs.habit.${habit}` as TranslationKey };
  if (style) return { key: `plays.vs.style.${style}` as TranslationKey };
  return { key: of === 'LEAN' ? 'plays.vs.hits' : pp > 0 ? 'plays.vs.light' : 'plays.vs.full', params: { site: site ?? '' } };
}

/** Atraso que já desmancha a entrada, em segundos, e a parte das granadas que ainda é a jogada. */
const LATE_SEC = 3;
const MOST = 0.67;
export const isLate = ({ late = 0 }: PlayRun): boolean => late >= LATE_SEC;
/** Ela chegou a sair: alguma granada teve a sua hora, ou o time largou. */
const hasRun = ({ asked, late, dropped }: PlayRun): boolean => !dropped && (asked > 0 || late !== undefined);
export function runTone(run: PlayRun): Tone {
  if (!hasRun(run)) return 'flat';
  return !isLate(run) && run.out >= run.asked * MOST ? 'good' : 'bad';
}
/** Como ela saiu, em até dois fatos: as granadas e a largada. */
export function runLines(run: PlayRun): CallText[] {
  const { asked, out, late } = run;
  if (!hasRun(run)) return [];
  return [
    ...(asked ? [{ key: 'live.run.nades' as const, params: { out, asked } }] : []),
    ...(isLate(run) ? [{ key: 'live.run.late' as const, params: { sec: late! } }] : late !== undefined && run.mastery === 'SHARP' ? [{ key: 'live.run.together' as const }] : []),
  ];
}

export interface PlayVerdict { id: string; picked: boolean; won: boolean; tone: Tone; head: CallText; mastery?: PlayMastery; lines: CallText[] }
/** Se a jogada do round funcionou, e o motivo. null em round sem jogada. */
export function playVerdict({ winner, facts }: Round): PlayVerdict | null {
  if (!facts?.play) return null;
  const { play: id, run, picked = false, waited } = facts, won = winner === 'USER';
  const say = (key: TranslationKey, tone: Tone, lines: CallText[] = []): PlayVerdict => ({ id, picked, won, tone, head: { key }, ...(run && { mastery: run.mastery }), lines });
  if (run?.dropped) return say('live.run.dropped', 'flat');
  if (run && !hasRun(run)) return say('live.run.none', 'flat');
  const ok = !run || runTone(run) === 'good';
  const lines = run ? runLines(run) : [];
  // Bomb cheio explica a derrota mais do que uma granada a menos.
  if (!won && waited?.site === facts.site) return say(ok ? 'live.run.clean' : 'live.run.failed', 'bad', [{ key: 'live.run.waited', params: { ...waited } }, ...lines.slice(0, 1)]);
  if (won) return say(ok ? 'live.run.worked' : 'live.run.rough', ok ? 'good' : 'flat', lines);
  return say(run && ok ? 'live.run.clean' : 'live.run.failed', 'bad', lines);
}

/** O que cada jogada fez no mapa, da que mais saiu à que menos saiu. */
export function playRows(log: readonly Round[]): PlayRow[] {
  const rows = new Map<string, PlayRow>();
  for (const { winner, facts } of log) {
    if (!facts?.play) continue;
    const { play: id, run } = facts, had = rows.get(id) ?? { id, total: 0, won: 0, asked: 0, out: 0, late: 0 };
    rows.set(id, {
      ...had, ...(run && { mastery: run.mastery }), total: had.total + 1, won: had.won + Number(winner === 'USER'),
      asked: had.asked + (run?.asked ?? 0), out: had.out + (run?.out ?? 0), late: had.late + Number(!!run && isLate(run)),
    });
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || b.won - a.won);
}
