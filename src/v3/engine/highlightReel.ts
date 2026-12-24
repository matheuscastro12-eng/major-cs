import type { LiveMatchState } from '../types.ts';
import { openCall } from './calls.ts';
import { isPistolRound } from './liveMatch.ts';

/**
 * Melhores momentos. O round inteiro é simulado antes de aparecer; a tela recebe só os trechos que contam e pula o
 * resto. Nada muda no resultado: são os mesmos estados que a partida completa mostraria, em passos de REEL_STEP.
 */
export const REEL_STEP = 0.1;

/** Segundos de tela antes e depois de cada lance. */
const LEAD = { kill: 3.6, utility: 2, plant: 1, defuse: 1.2, end: 1, call: 0, turn: 1.2 };
const TAIL = { kill: 1.4, utility: 4, plant: 1.2, defuse: 0.8, end: 2, call: 5, turn: 2.6 };
/** Dois trechos com menos que isto entre eles viram um: cortar por tão pouco só confunde. */
const JOIN_SECONDS = 5;
/** O round mais longo possível, com folga: relógio, C4 e intervalo. */
const MAX_TICKS = 260 / REEL_STEP;

/** Avança a partida em segundos de jogo, sem a velocidade da tela. */
export type ReelTick = (m: LiveMatchState, dtSec: number) => LiveMatchState;

interface Spot { states: LiveMatchState[]; shown: boolean[]; index: number }

/** De que rolo saiu cada estado. Qualquer mudança feita pelo usuário cria outro objeto, e daí nasce um rolo novo. */
const spots = new WeakMap<LiveMatchState, Spot>();

const topKills = (m: LiveMatchState): number => {
  const by = new Map<string, number>();
  for (const k of m.roundKills) by.set(k.killerId, (by.get(k.killerId) ?? 0) + 1);
  return Math.max(0, ...by.values());
};

/** Round que merece ser visto quase inteiro: pistol, match point, clutch, três abates de um só ou bomba decidida no fim. */
export function isKeyRound(states: readonly LiveMatchState[]): boolean {
  const last = states.find((m) => m.roundPhase === 'ended') ?? states[states.length - 1];
  const first = states[0];
  return isPistolRound(first.round) || Math.max(first.scoreTR, first.scoreCT) >= 12 || topKills(last) >= 3
    || states.some((m) => m.clutch) || last.c4State === 'defused' || last.c4State === 'exploded';
}

/** Callout em que caiu a vítima do abate que aparece no estado `at`. */
function placeOfKill(states: readonly LiveMatchState[], at: number): string | undefined {
  const { roundKills, units } = states[at];
  return units.find((u) => u.id === roundKills[roundKills.length - 1]?.victimId)?.targetLandmark;
}

/** Trechos do rolo que vão para a tela, como [início, fim] em índices. */
export function reelWindows(states: readonly LiveMatchState[]): [number, number][] {
  const found: { at: number; kind: keyof typeof LEAD }[] = [];
  // Quem deu a chamada vê o time cumprir, e vê a hora em que ela pega ou falha.
  const called = (m: LiveMatchState) => openCall(m, m.userSide);
  if (states[0].roundPhase !== 'ended' && called(states[0])?.at === states[0].roundElapsedSec) found.push({ at: 0, kind: 'call' });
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
  // No round comum entram o desfecho e o que ele não conta: a abertura, se foi em outro canto do mapa, ou o plant.
  const kills = found.filter((e) => e.kind === 'kill');
  const [opening, closing] = [kills[0], kills[kills.length - 1]];
  const elsewhere = kills.length > 1 && placeOfKill(states, opening.at) !== placeOfKill(states, closing.at);
  const ordinary = [...(elsewhere ? [opening] : found.filter((e) => e.kind === 'plant')), ...kills.slice(-1), ...found.filter((e) => e.kind === 'end' || e.kind === 'call' || e.kind === 'turn')];
  const wanted = isKeyRound(states) ? found : ordinary;
  const ticks = (sec: number) => Math.round(sec / REEL_STEP);
  const windows = wanted.map(({ at, kind }): [number, number] => [Math.max(0, at - ticks(LEAD[kind])), Math.min(states.length - 1, at + ticks(TAIL[kind]))])
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w[0] - last[1] < ticks(JOIN_SECONDS)) last[1] = Math.max(last[1], w[1]);
    else merged.push([...w]);
  }
  return merged;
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
  states.forEach((state, index) => spots.set(state, { states, shown, index }));
  return spots.get(from)!;
}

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
