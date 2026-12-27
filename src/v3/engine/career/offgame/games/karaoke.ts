// Karaokê em dupla: cada um canta a sua pista e o refrão é dos dois. A música é composta aqui, sem letra e sem nada de fora. Regra pura.
import { makeRng } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import { levelOf } from './jogos.ts';
import type { GameResult, GameSetup } from './types.ts';

/** Pista 0 é do primeiro da dupla; 1, do segundo. */
export interface SongNote { at: number; lane: 0 | 1; pitch: number }
export interface SongGame {
  level: 0 | 1 | 2;
  bpm: number;
  /** Segundos. */
  length: number;
  notes: SongNote[];
  /** Baixo de cada compasso, em semitons a partir da tônica. */
  chords: number[];
  /** Frequência da tônica. */
  root: number;
  /** Compassos de refrão, para a luz da tela. */
  chorus: number[];
  /** Folga em segundos para "perfeito" e para valer. */
  windows: [number, number];
  /** Segundos que a nota leva da borda até a linha. */
  lead: number;
}
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
/** Quatro sequências de acorde comuns a qualquer estilo. */
const TURNS = [[0, 9, 5, 7], [0, 5, 9, 7], [9, 5, 0, 7], [0, 7, 9, 5]];
const BARS = 14;

export function create({ seed, difficulty }: GameSetup): SongGame {
  const rng = makeRng(hashSeed(`${seed}-musica`)), level = levelOf(difficulty);
  const bpm = [96, 108, 120][level] + Math.floor(rng() * 5), beat = 60 / bpm, bar = beat * 4;
  const turn = TURNS[Math.floor(rng() * TURNS.length)], chords = Array.from({ length: BARS }, (_, i) => turn[i % 4]);
  const chorus = [5, 6, 11, 12];
  const notes: SongNote[] = [];
  // Um desenho de compasso para o verso e outro para o refrão: a música se repete e o ouvido aprende.
  const cell = (busy: number) => Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? rng() < 0.62 + busy * 0.18 : rng() < [0, 0.16, 0.34][level] + busy * 0.08));
  const verse = [cell(0), cell(0)], hook = cell(1);
  verse.forEach((v) => (v[0] = true));
  hook[0] = hook[4] = true;
  let step = 2;
  // Um compasso de entrada para achar o tempo.
  for (let b = 1; b < BARS - 1; b++) {
    const sung = chorus.includes(b), shape = sung ? hook : verse[b % 2], lead = ((b - 1) % 2) as 0 | 1;
    for (let i = 0; i < 8; i++) {
      if (!shape[i]) continue;
      step = Math.max(0, Math.min(SCALE.length - 1, step + Math.floor(rng() * 5) - 2));
      const at = b * bar + (i * beat) / 2, pitch = SCALE[step];
      if (sung && i % 4 === 0) notes.push({ at, lane: 0, pitch }, { at, lane: 1, pitch: SCALE[Math.max(0, step - 2)] });
      else notes.push({ at, lane: (sung ? (i >> 1) % 2 : level === 2 && i % 2 ? 1 - lead : lead) as 0 | 1, pitch });
    }
  }
  return { level, bpm, length: BARS * bar, notes, chords, root: 196 * 2 ** (Math.floor(rng() * 5) / 12), chorus, windows: [[0.075, 0.17], [0.06, 0.14], [0.048, 0.115]][level] as [number, number], lead: [1.9, 1.6, 1.35][level] };
}

export type Hit = 'perfect' | 'good' | 'miss';
export interface SongRun { marks: (Hit | null)[]; combo: number; best: number; stray: number }
export const start = (game: SongGame): SongRun => ({ marks: game.notes.map(() => null), combo: 0, best: 0, stray: 0 });
/** Um toque na pista: acerta a nota mais perto. Toque solto só quebra a sequência. */
export function press(game: SongGame, run: SongRun, lane: 0 | 1, now: number): { run: SongRun; hit: Hit | null; note: number } {
  const [tight, wide] = game.windows;
  let note = -1;
  game.notes.forEach((n, i) => { if (n.lane === lane && !run.marks[i] && Math.abs(n.at - now) <= wide && (note < 0 || Math.abs(n.at - now) < Math.abs(game.notes[note].at - now))) note = i; });
  if (note < 0) return { run: { ...run, combo: 0, stray: run.stray + 1 }, hit: null, note };
  const hit: Hit = Math.abs(game.notes[note].at - now) <= tight ? 'perfect' : 'good', combo = run.combo + 1;
  return { run: { ...run, marks: run.marks.map((m, i) => (i === note ? hit : m)), combo, best: Math.max(run.best, combo) }, hit, note };
}
/** O que passou da linha sem ninguém cantar. */
export function sweep(game: SongGame, run: SongRun, now: number): SongRun {
  if (!game.notes.some((n, i) => !run.marks[i] && now - n.at > game.windows[1])) return run;
  return { ...run, combo: 0, marks: run.marks.map((m, i) => m ?? (now - game.notes[i].at > game.windows[1] ? 'miss' : null)) };
}
const WORTH: Record<Hit, number> = { perfect: 1, good: 0.7, miss: 0 };
export function score(game: SongGame, run: SongRun, setup: Pick<GameSetup, 'guests' | 'pair'>): GameResult {
  const value = (lane?: 0 | 1) => {
    const mine = run.marks.filter((_, i) => lane === undefined || game.notes[i].lane === lane);
    return mine.reduce((n, m) => n + (m ? WORTH[m] : 0), 0) / Math.max(1, mine.length);
  };
  // Apertar sem parar não é cantar.
  const raw = Math.max(0, value() - (run.stray / game.notes.length) * 0.35), voice = [value(0), value(1)];
  const ids = setup.pair ?? setup.guests.slice(0, 2).map((g) => g.id), nick = (id?: string) => setup.guests.find((g) => g.id === id)?.nick ?? '';
  const stars = ids.filter((_, i) => voice[i] >= 0.85), cold = ids.filter((_, i) => voice[i] < 0.45);
  return {
    score: grade(raw, 1.9), ...(stars.length && { stars }), ...(cold.length && { cold }),
    story: { key: raw >= 0.8 ? 'offgame.karaoke.story.encore' : raw >= 0.45 ? 'offgame.karaoke.story.fine' : 'offgame.karaoke.story.rough', params: { a: nick(ids[0]), b: nick(ids[1]), streak: run.best } },
  };
}
