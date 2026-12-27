// O treino do dia: monta os dois times, joga os 24 rounds e deixa o que se aprendeu.
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import type { MapId } from '../../../types.ts';
import { clamp } from '../../career.ts';
import { rivalLean } from '../demo.ts';
import { getPairChemistry, growPairs } from '../depth/lockerRoom.ts';
import { getMapPlaybook, learnBook, learnPlay, levelOf, showPlays } from '../depth/playbook.ts';
import { getPlayerKnowledge, raiseKnowledge } from '../depth/scouting.ts';
import { getDepth, pct, round1, withDepth } from '../depth/state.ts';
import type { ScrimResult, TrainingBlock } from '../depth/types.ts';
import { pistolDrillPp } from '../prepCards.ts';
import { absWeek, benchOf, clubById, drawKey, getUserClub, lineupStrength, mean, startersOf, updateUserPlayers } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { playOf } from '../depth/ownPlays.ts';
import { callDrills, learnCalls } from '../callDrill.ts';
import { closeDate, scrimDates, validSetup } from './room.ts';
import { tierOf } from './groups.ts';
import { repsOf, simulateScrim, spotsOf } from './sim.ts';
import type { ScrimInput, ScrimSim } from './sim.ts';
import type { ScrimAim, ScrimSetup } from './types.ts';

/** Domínio que uma scrim ensina ao livro, antes da força do outro time: a referência de todos os outros focos. */
export const SCRIM_LESSON = 28;
/** Quanto cada foco deixa para o livro inteiro do mapa. O resto do tempo vai para o que se escolheu. */
const BOOK_SHARE: Record<ScrimAim, number> = { BOOK: 1, PLAY: 0.25, CALLS: 0.4, PISTOL: 0.5, RETAKE: 0.5, ECO: 0.5, PAIR: 0.4, BENCH: 0.7 };
const PLAY_SHARE = 0.6;
const RETAKE_GAIN = 1.5, ECO_GAIN = 1, PAIR_GAIN = 6, CALL_GAIN = 8;
/** Escondendo as jogadas o time aprende menos, e vê menos deles também. */
export const HIDDEN_LEARN = 0.65;
const KNOWN = { open: 6, hidden: 4 };
/** Cada intervenção ensina mais e cansa mais. */
export const CALL_LEARN = 0.15;
export const CALL_FATIGUE = 1;
/** Derrotas seguidas em treino que começam a incomodar. */
const BAD_RUN = 3;
/** Treinos que guardam o TAB. */
const REPORTS = 8;

const USUAL: ScrimSetup = { aim: 'BOOK', open: true, hour: 20 };

function fiveOf(club: RealClub, setup: ScrimSetup): RealPlayer[] {
  const starters = startersOf(club);
  const sub = setup.aim === 'BENCH' && setup.bench ? benchOf(club).find((p) => p.id === setup.bench!.inId) : undefined;
  return sub ? starters.map((p) => (p.id === setup.bench!.outId ? sub : p)) : starters;
}

/** O combinado ainda serve? A jogada pode ter saído do livro e alguém do elenco: aí o treino vira o do livro inteiro. */
function setupNow(state: FmCareerState, mapId: MapId, setup: ScrimSetup): ScrimSetup {
  if (validSetup(state, mapId, setup)) return setup;
  const next: ScrimSetup = { ...setup, aim: 'BOOK' };
  for (const key of ['playId', 'pair', 'bench'] as const) delete next[key];
  return next;
}

/** Tudo o que o treino de um dia usa. A tela ao vivo e a agenda chegam ao mesmo placar. */
export function scrimInput(state: FmCareerState, day: number, mapId: MapId, opponent: RealClub, setup: ScrimSetup = USUAL): ScrimInput {
  const book = getMapPlaybook(state, mapId);
  const list = (ids: string[]) => ids.map((id) => ({ id, level: levelOf(book, id), site: playOf(state, id)?.site ?? null }));
  return {
    seed: `${drawKey(state)}-${absWeek(state)}-scrim-${day}`, us: fiveOf(getUserClub(state), setup), them: startersOf(opponent), setup,
    book: { TR: list(book.plays.TR), CT: list(book.plays.CT) }, attackA: rivalLean(state, opponent, mapId).attackA,
  };
}

/** O treino marcado para um dia, pronto para a tela. null sem adversário. */
export function scrimOf(state: FmCareerState, day: number): { input: ScrimInput; sim: ScrimSim; opponent: RealClub; mapId: MapId; setup: ScrimSetup } | null {
  const block = getDepth(state).schedule.blocks[day];
  const opponent = block?.scrim && block.opponentId ? clubById(state, block.opponentId) : undefined;
  if (!opponent) return null;
  const mapId = block.mapId ?? state.selectedMapId;
  const setup = setupNow(state, mapId, block.scrim!), input = scrimInput(state, day, mapId, opponent, setup);
  return { input, sim: simulateScrim(input), opponent, mapId, setup };
}

/** O número do que se treinou, para mostrar antes e depois. */
function aimLevel(state: FmCareerState, mapId: MapId, setup: ScrimSetup): number {
  const { players } = getUserClub(state);
  const pair = (a: string, b: string) => {
    const [x, y] = [a, b].map((id) => players.find((p) => p.id === id));
    return x && y ? getPairChemistry(state, x, y).affinity : 0;
  };
  switch (setup.aim) {
    case 'PLAY': return levelOf(getMapPlaybook(state, mapId), setup.playId!);
    case 'RETAKE': return state.weeklyPlan.proficiency.retake;
    case 'ECO': return state.weeklyPlan.proficiency.antiEco;
    case 'PISTOL': return pistolDrillPp(state);
    case 'PAIR': return pair(...setup.pair!);
    case 'BENCH': return mean(startersOf(getUserClub(state)).filter((p) => p.id !== setup.bench!.outId).map((p) => pair(p.id, setup.bench!.inId)));
    case 'CALLS': return mean(Object.values(callDrills(state)));
    case 'BOOK': return getMapPlaybook(state, mapId).familiarity;
  }
}

function learnAim(state: FmCareerState, mapId: MapId, setup: ScrimSetup, total: number, factor: number): FmCareerState {
  const { aim } = setup;
  const team = fiveOf(getUserClub(state), setup).map((p) => p.id);
  const next = growPairs(learnBook(state, mapId, total * factor * BOOK_SHARE[aim]), team, aim === 'PAIR' ? 1.2 : 2.4);
  const { proficiency } = next.weeklyPlan;
  const skill = (key: 'retake' | 'antiEco', by: number): FmCareerState =>
    ({ ...next, weeklyPlan: { ...next.weeklyPlan, proficiency: { ...proficiency, [key]: pct(proficiency[key] + by * factor) } } });
  switch (aim) {
    case 'PLAY': return learnPlay(next, setup.playId!, total * factor * PLAY_SHARE);
    case 'RETAKE': return skill('retake', RETAKE_GAIN);
    case 'ECO': return skill('antiEco', ECO_GAIN);
    case 'PAIR': return growPairs(next, setup.pair!, PAIR_GAIN * factor);
    case 'BENCH': return updateUserPlayers(next, (p) => (p.id === setup.bench!.inId ? { ...p, morale: pct(p.morale + 3) } : p.id === setup.bench!.outId ? { ...p, morale: pct(p.morale - 1) } : p));
    case 'CALLS': return learnCalls(next, CALL_GAIN * factor);
    default: return next;
  }
}

/** Joga contra outro time. O placar não vale ranking: fica o que se aprendeu, e o que cada um viu do outro. */
export function playAgainst(state: FmCareerState, day: number, mapId: MapId, opponent: RealClub, block: TrainingBlock): FmCareerState {
  const setup = setupNow(state, mapId, block.scrim ?? USUAL);
  const input = scrimInput(state, day, mapId, opponent, setup);
  const { start, rounds, score, lines } = simulateScrim(input);
  // Adversário forte ensina mais.
  const gap = lineupStrength(opponent) - lineupStrength(getUserClub(state));
  const factor = (setup.open ? 1 : HIDDEN_LEARN) * (1 + CALL_LEARN * (setup.calls?.length ?? 0));
  const knownOf = (s: FmCareerState) => Math.round(mean(startersOf(opponent).map((p) => getPlayerKnowledge(s, p))));
  let next = learnAim(state, mapId, setup, SCRIM_LESSON + clamp(gap * 1.4, -6, 11), factor);
  next = raiseKnowledge(next, Object.fromEntries(startersOf(opponent).map((p) => [p.id, setup.open ? KNOWN.open : KNOWN.hidden])));
  // Só o treino combinado no grupo mostra o livro: o da agenda antiga não dizia o que levava.
  const shown: Record<string, number> = {};
  if (block.scrim) for (const { playId } of rounds) if (playId) shown[playId] = (shown[playId] ?? 0) + 1;
  next = showPlays(next, mapId, shown);
  const drilled = setup.aim === 'PISTOL' ? pistolDrillPp(state, 1) : aimLevel(next, mapId, setup);
  const hits = rounds.filter((r) => r.side === 'CT');
  const result: ScrimResult = {
    id: `scrim-${state.nextSerial}`, absWeek: absWeek(state), opponentId: opponent.id, opponentName: opponent.name, mapId, roundsUser: score[0], roundsOpponent: score[1],
    report: {
      day, tier: scrimDates(state).find((d) => d.day === day)?.tier ?? tierOf(opponent.vrsRank), setup, start, rounds: rounds.map((r) => (r.won ? 'U' : 'O')).join(''),
      spots: spotsOf(rounds), reps: repsOf(rounds), lines, gained: { from: round1(aimLevel(state, mapId, setup)), to: round1(drilled) }, shown,
      known: [knownOf(state), knownOf(next)], hits: [hits.filter((r) => r.site === 'A').length, hits.filter((r) => r.site === 'B').length],
    },
  };
  const past = getDepth(next).scrims.map((r, i) => {
    if (i < REPORTS - 1 || !r.report) return r;
    const old = { ...r };
    delete old.report;
    return old;
  });
  next = withDepth({ ...next, nextSerial: state.nextSerial + 1 }, { scrims: [result, ...past].slice(0, 30) });
  if (!block.scrim) return next;
  const run = [result, ...past].slice(0, BAD_RUN);
  const mood = run.length === BAD_RUN && run.every((r) => r.roundsUser < r.roundsOpponent) ? -1 : score[0] > score[1] && gap >= 3 ? 1 : 0;
  if (mood) next = updateUserPlayers(next, (p) => ({ ...p, morale: pct(p.morale + mood) }));
  return closeDate(next, day, result, setup.open);
}

/** Semanas em que um time ainda lembra do que viu num treino, e quanto esquece por semana. */
const RECALL = { weeks: 8, keep: 0.6 };
/** Vezes que este adversário já viu cada jogada nossa em treino, além do que está nas demos. */
export function seenInScrims(state: FmCareerState, opponentId: string, mapId: MapId): Record<string, number> {
  const seen: Record<string, number> = {};
  for (const r of getDepth(state).scrims) {
    const ago = absWeek(state) - r.absWeek;
    if (r.opponentId !== opponentId || r.mapId !== mapId || !r.report || ago > RECALL.weeks) continue;
    for (const [id, times] of Object.entries(r.report.shown)) seen[id] = (seen[id] ?? 0) + times * RECALL.keep ** ago;
  }
  return seen;
}
