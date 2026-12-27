import type { LiveMatchState } from '../types.ts';
import { openCall } from './calls.ts';
import { askOpen, MOMENT_SECONDS } from './roundDecision.ts';
import { climaxOf, NINJA_SECONDS } from './climax.ts';
import type { Climax } from './climax.ts';
import { isPistolRound } from './liveMatch.ts';
import { isMapPoint } from './overtime.ts';

/**
 * Melhores momentos. O round inteiro é simulado antes de aparecer; a tela recebe só os trechos que contam e pula o
 * resto. Nada muda no resultado: são os mesmos estados que a partida completa mostraria, em passos de REEL_STEP.
 */
export const REEL_STEP = 0.1;

type Beat = 'start' | 'kill' | 'utility' | 'plant' | 'defuse' | 'end' | 'call' | 'turn' | 'ask';
/** Segundos de tela antes e depois de cada lance. O começo do round diz o plano; o fim diz por que acabou assim. */
const LEAD: Record<Beat, number> = { start: 0, kill: 3.6, utility: 2, plant: 1.4, defuse: 1.2, end: 1.6, call: 0, turn: 1.2, ask: 0 };
const TAIL: Record<Beat, number> = { start: 2.6, kill: 1.4, utility: 4, plant: 1.2, defuse: 0.8, end: 3.2, call: 5, turn: 2.6, ask: MOMENT_SECONDS };

/**
 * Quanto do round merece tela. Se todo round vira momento grande, nenhum é: a maioria passa em dois trechos, e o que
 * decide a partida aparece quase inteiro.
 */
export type RoundWeight = 'BIG' | 'GOOD' | 'PLAIN';
/** Cenas do meio do round, fora o começo e o desfecho, e a distância em segundos que junta duas numa só. */
const SCENES: Record<RoundWeight, { most: number; join: number }> = {
  BIG: { most: 2, join: 8 }, GOOD: { most: 1, join: 6 }, PLAIN: { most: 0, join: 5 },
};
/** Os dois lados com isto ou mais: o fim do mapa está perto. */
const LATE_SCORE = 11;
/** O round mais longo possível, com folga: relógio, C4 e intervalo. */
const MAX_TICKS = 260 / REEL_STEP;

/** Avança a partida em segundos de jogo, sem a velocidade da tela. */
export type ReelTick = (m: LiveMatchState, dtSec: number) => LiveMatchState;

interface Spot { states: LiveMatchState[]; shown: boolean[]; index: number; climax: Climax | null }

/** De que rolo saiu cada estado. Qualquer mudança feita pelo usuário cria outro objeto, e daí nasce um rolo novo. */
const spots = new WeakMap<LiveMatchState, Spot>();

const endedOf = (states: readonly LiveMatchState[]) => states.find((m) => m.roundPhase === 'ended');
/** Lances do round que entraram na lista da partida: 3K, 4K, ACE e clutch vencido. */
const starsOf = (ended: LiveMatchState) => ended.highlights.filter((h) => h.round === ended.round);

/** O que este round vale na tela. */
export function roundWeight(states: readonly LiveMatchState[]): RoundWeight {
  const first = states[0], ended = endedOf(states);
  // Sem fim, o rolo parou para esperar a pessoa: é a hora dela, e ela precisa ter visto como chegou ali.
  if (!ended) return 'BIG';
  if (isPistolRound(first.round) || isMapPoint(first.scoreTR, first.scoreCT) || Math.min(first.scoreTR, first.scoreCT) >= LATE_SCORE) return 'BIG';
  const stars = starsOf(ended);
  if (stars.some((h) => h.kind !== '3K')) return 'BIG';
  if (ended.c4State === 'defused') return ended.c4TimerSec <= NINJA_SECONDS ? 'BIG' : 'GOOD';
  return stars.length || ended.c4State === 'exploded' ? 'GOOD' : 'PLAIN';
}

/** Trechos do rolo que vão para a tela, como [início, fim] em índices. */
export function reelWindows(states: readonly LiveMatchState[]): [number, number][] {
  const found: { at: number; kind: Beat }[] = [];
  // Quem deu a chamada vê o time cumprir, e vê a hora em que ela pega ou falha.
  const called = (m: LiveMatchState) => openCall(m, m.userSide);
  const opens = states[0].roundPhase !== 'ended';
  if (opens && called(states[0])?.at === states[0].roundElapsedSec) found.push({ at: 0, kind: 'call' });
  // Com a pergunta aberta o jogo não pula: a pessoa está vendo o que decide.
  if (askOpen(states[0])) found.push({ at: 0, kind: 'ask' });
  for (let i = 1; i < states.length; i++) {
    const [a, b] = [states[i - 1], states[i]];
    if (a.round !== b.round) break;
    if (b.roundKills.length > a.roundKills.length) found.push({ at: i, kind: 'kill' });
    if (b.activeSmokes.length > a.activeSmokes.length) found.push({ at: i, kind: 'utility' });
    if (a.c4State === 'carried' && b.c4State === 'planted') found.push({ at: i, kind: 'plant' });
    if (!a.defuserId && b.defuserId) found.push({ at: i, kind: 'defuse' });
    if (a.roundPhase !== 'ended' && b.roundPhase === 'ended') found.push({ at: i, kind: 'end' });
    const [was, is] = [called(a), called(b)];
    if (was && is && was !== is && (was.testedAt !== is.testedAt || was.noticedAt !== is.noticedAt || was.arrivedAt !== is.arrivedAt)) found.push({ at: i, kind: 'turn' });
  }
  const weight = roundWeight(states);
  const ended = endedOf(states);
  const all = (kind: Beat) => found.filter((e) => e.kind === kind);
  const kills = all('kill');
  // Os abates de quem brilhou no round, para o lance aparecer do começo.
  const star = ended && starsOf(ended)[0]?.playerId;
  const starring = kills.filter((e) => states[e.at].roundKills.at(-1)?.killerId === star);
  const ticks = (sec: number) => Math.round(sec / REEL_STEP);
  const { most, join } = SCENES[weight];
  const merge = (events: { at: number; kind: Beat }[]): [number, number][] => {
    const merged: [number, number][] = [];
    const windows = events.map(({ at, kind }): [number, number] => [Math.max(0, at - ticks(LEAD[kind])), Math.min(states.length - 1, at + ticks(TAIL[kind]))])
      .sort((a, b) => a[0] - b[0]);
    for (const w of windows) {
      const last = merged[merged.length - 1];
      if (last && w[0] - last[1] < ticks(join)) last[1] = Math.max(last[1], w[1]);
      else merged.push([...w]);
    }
    return merged;
  };
  // Sempre entram: o começo, o que a pessoa mandou fazer, e o desfecho com o último abate. O rolo que parou no meio
  // termina no instante da decisão, com o que levou até ali.
  const always = [
    ...(opens ? [{ at: 0, kind: 'start' as const }] : []), ...all('call'), ...all('ask'), ...all('turn'), ...kills.slice(-1),
    // A pessoa mexeu em algo no intervalo: o desfecho continua na tela.
    ...(!opens ? [{ at: 0, kind: 'end' as const }] : ended ? all('end') : [{ at: states.length - 1, kind: 'end' as const }]),
  ];
  const wanted: Record<RoundWeight, { at: number; kind: Beat }[]> = {
    BIG: [...starring, ...all('plant'), ...all('defuse'), ...kills.slice(0, 1), ...kills.toReversed(), ...all('utility')],
    GOOD: [...starring, ...all('plant'), ...kills.slice(0, 1)],
    PLAIN: [],
  };
  let picked = always, windows = merge(picked);
  const limit = windows.length + most;
  for (const event of wanted[weight]) {
    const next = merge([...picked, event]);
    if (next.length > limit) continue;
    picked = [...picked, event];
    windows = next;
  }
  return windows;
}

/** Rolo em gravação: os estados já simulados e se a gravação acabou. */
interface Draft { states: LiveMatchState[]; done: boolean }
const drafts = new WeakMap<LiveMatchState, Draft>();

/** Simula o rolo que começa em `from` até acabar ou até `deadline` (performance.now). */
function draw(from: LiveMatchState, tick: ReelTick, stop: (m: LiveMatchState) => boolean, deadline = Infinity): Draft {
  let draft = drafts.get(from);
  if (!draft) {
    draft = { states: [from], done: false };
    drafts.set(from, draft);
  }
  const { states } = draft;
  // Confere o relógio a cada poucos passos: performance.now também custa.
  for (let step = 0; !draft.done; step++) {
    if (step % 8 === 7 && performance.now() > deadline) return draft;
    const m = states[states.length - 1];
    if (states.length >= MAX_TICKS || m.finished) {
      draft.done = true;
      break;
    }
    const next = tick(m, REEL_STEP);
    // Parada: a partida espera alguém. O rolo termina aqui e a tela mostra este instante.
    if (next === m) {
      draft.done = true;
      break;
    }
    states.push(next);
    if (next.round !== m.round || stop(next)) draft.done = true;
  }
  return draft;
}

function record(from: LiveMatchState, tick: ReelTick, stop: (m: LiveMatchState) => boolean): Spot {
  const { states } = draw(from, tick, stop);
  drafts.delete(from);
  const shown = states.map(() => false);
  for (const [a, b] of reelWindows(states)) shown.fill(true, a, b + 1);
  // O último estado é o começo do próximo round, o fim da partida ou uma decisão: sempre passa pela tela.
  shown[states.length - 1] = true;
  const ended = endedOf(states), climax = ended ? climaxOf(ended) : null;
  states.forEach((state, index) => spots.set(state, { states, shown, index, climax }));
  return spots.get(from)!;
}

/** O lance que decide o round que está passando, se ele tem um. O rolo já foi gravado até o fim; no intervalo, o round também. */
export const climaxAhead = (m: LiveMatchState): Climax | null => {
  const climax = spots.get(m)?.climax ?? (m.roundPhase === 'ended' ? climaxOf(m) : null);
  return climax?.round === m.round ? climax : null;
};

/** O estado a partir do qual o rolo vai precisar gravar de novo: o fim do rolo atual, ou o próprio estado fora de rolo. */
export function nextRecording(m: LiveMatchState): LiveMatchState {
  const spot = spots.get(m);
  return spot ? spot.states[spot.states.length - 1] : m;
}

/**
 * Grava aos poucos, até `budgetMs` por chamada, o rolo que vai começar em `from`. Gravar o round inteiro de uma vez
 * parava a tela de 50 a 120 ms no começo de cada round. true quando o rolo está pronto (ou não há o que gravar).
 * O resultado é o mesmo da gravação de uma vez: a simulação é determinística e o rolo só termina onde terminaria.
 */
export function prepareReel(from: LiveMatchState, tick: ReelTick, budgetMs: number, stop: (m: LiveMatchState) => boolean = () => false): boolean {
  if (from.paused || from.finished || stop(from)) return true;
  const spot = spots.get(from);
  if (spot && spot.index < spot.states.length - 1) return true;
  if (!draw(from, tick, stop, performance.now() + budgetMs).done) return false;
  record(from, tick, stop);
  return true;
}

/**
 * O estado que a tela mostra `ticks` passos depois de `from`, pulando o que não conta. `stop` marca o instante que
 * depende do usuário (oferta de clutch, momento da carreira): o rolo não passa dele. É pura: a mesma entrada dá a mesma saída.
 */
export function advanceReel(from: LiveMatchState, ticks: number, tick: ReelTick, stop: (m: LiveMatchState) => boolean = () => false): LiveMatchState {
  if (from.paused || from.finished || stop(from)) return from;
  let spot = spots.get(from);
  if (!spot || spot.index === spot.states.length - 1) spot = record(from, tick, stop);
  const { states, shown } = spot;
  let { index } = spot;
  for (let left = ticks; left > 0 && index < states.length - 1; left--) {
    index++;
    while (!shown[index]) index++;
  }
  return states[index];
}

/** Segundos de round que a tela pulou entre dois estados seguidos. */
export const skippedSeconds = (a: LiveMatchState, b: LiveMatchState): number =>
  (a.round === b.round ? Math.max(0, b.roundElapsedSec - a.roundElapsedSec) : 0);
