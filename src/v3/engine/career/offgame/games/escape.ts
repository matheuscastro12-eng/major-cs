// Escape room com o elenco: três trancas em um minuto. Os enigmas nascem da semente e todo enigma tem saída, porque é
// montado a partir da resposta ou conferido contra todas as outras.
import { makeRng, shuffle } from '../../../../../engine/rng.ts';
import type { Rng } from '../../../../../engine/rng.ts';
import { hashSeed } from '../../../career.ts';
import { grade } from './grade.ts';
import type { GameResult, GameSetup } from './types.ts';

export const LIMIT = 60;
/** Trancas até a saída. */
export const DOORS = 3;
export const ERROR_COST = 2;
export const HINT_COST = 5;
/** Sobrou isto no relógio: a melhor nota. */
const SWIFT = 30;

export const COLORS = ['red', 'blue', 'yellow', 'green', 'white', 'purple'] as const;
export type Color = (typeof COLORS)[number];
export const SHAPES = ['circle', 'square', 'triangle', 'diamond'] as const;
export const FILLS = ['empty', 'full', 'striped'] as const;
export const MARKS = ['dot', 'bar', 'cross'] as const;
export interface Sign { shape: (typeof SHAPES)[number]; fill: (typeof FILLS)[number]; mark: (typeof MARKS)[number] }

/** Uma fala de quem está vendo o que você não vê. */
export interface Clue { by: string; kind: 'before' | 'first' | 'last' | 'notFirst'; a: Color; b?: Color }
export interface Sum { by: string; text: string; holds: (d: readonly number[]) => boolean }
export type SignCall = { by: string; feature: 'shape' | 'fill' | 'mark'; value: string; /** Segundos depois de a rodada abrir. */ at: number; /** Conserta a fala errada da mesma pessoa. */ fix?: boolean };
export interface CallRound { tiles: Sign[]; answer: number; calls: SignCall[] }

export type Lock =
  /** Cortar os cabos na ordem das dicas. */
  | { kind: 'wires'; by: string; cables: Color[]; order: Color[]; clues: Clue[] }
  /** Cofre de três números com contas. */
  | { kind: 'safe'; by: string; max: number; code: number[]; sums: Sum[] }
  /** Acender tudo: cada botão vira ele e os vizinhos. */
  | { kind: 'lights'; by: string; size: number; start: boolean[]; presses: number[] }
  /** Girar as peças até a energia chegar ao outro lado. */
  | { kind: 'pipes'; by: string; size: number; tiles: Pipe[]; from: number; to: number }
  /** Achar a placa que três pessoas descrevem ao mesmo tempo. */
  | { kind: 'calls'; by: string; rounds: CallRound[] };
export type LockKind = Lock['kind'];
export interface Escape {
  setup: GameSetup;
  /** A primeira tem uma tranca só; depois, dois caminhos e você escolhe. */
  doors: Lock[][];
}
/** O que aconteceu lá dentro. */
export interface EscapeRun {
  solved: { kind: LockKind; by: string }[];
  /** Segundos no relógio quando a última porta abriu; 0 se não abriu. */
  left: number;
  errors: number;
  hints: number;
  /** Quem estava na tranca em que o tempo acabou. */
  stuck: string | null;
}

const any = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)];

// ─── Cabos ───────────────────────────────────────────────────────────────────
const permutations = <T>(list: readonly T[]): T[][] => (list.length < 2 ? [[...list]] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((r) => [x, ...r])));
export const clueHolds = (c: Clue, order: readonly Color[]) =>
  c.kind === 'before' ? order.indexOf(c.a) < order.indexOf(c.b!) : c.kind === 'first' ? order[0] === c.a : c.kind === 'last' ? order.at(-1) === c.a : order[0] !== c.a;
function wires(rng: Rng, hard: number, by: string, voice: () => string): Lock {
  const size = hard < 0.34 ? 4 : 5, cables = shuffle(rng, [...COLORS]).slice(0, size), order = shuffle(rng, cables), all = permutations(cables);
  const facts: Omit<Clue, 'by'>[] = order.flatMap((a, i) => order.slice(i + 1).map((b) => ({ kind: 'before' as const, a, b })));
  // No fácil alguém entrega uma ponta; no difícil só há comparações.
  if (hard < 0.67) facts.push({ kind: 'first', a: order[0] }, { kind: 'last', a: order[size - 1] });
  facts.push({ kind: 'notFirst', a: order[1 + Math.floor(rng() * (size - 1))] });
  const open = (list: Omit<Clue, 'by'>[]) => all.filter((o) => list.every((c) => clueHolds(c as Clue, o))).length;
  let clues: Omit<Clue, 'by'>[] = [];
  for (const f of shuffle(rng, facts)) {
    if (open(clues) === 1) break;
    if (open([...clues, f]) < open(clues)) clues.push(f);
  }
  // Fala que não ajuda em nada sai.
  for (const c of [...clues]) if (open(clues.filter((x) => x !== c)) === 1) clues = clues.filter((x) => x !== c);
  return { kind: 'wires', by, cables, order, clues: clues.map((c) => ({ ...c, by: voice() })) };
}

// ─── Cofre ───────────────────────────────────────────────────────────────────
const LETTER = ['A', 'B', 'C'];
function safe(rng: Rng, hard: number, by: string, voice: () => string): Lock {
  const max = hard < 0.34 ? 5 : hard < 0.67 ? 7 : 9, code = [0, 0, 0].map(() => 1 + Math.floor(rng() * max));
  const facts: Omit<Sum, 'by'>[] = [];
  for (const [i, j] of [[0, 1], [1, 2], [0, 2]] as const) {
    const sum = code[i] + code[j], gap = code[i] - code[j], [hi, lo] = gap >= 0 ? [i, j] : [j, i], far = Math.abs(gap);
    facts.push({ text: `${LETTER[i]} + ${LETTER[j]} = ${sum}`, holds: (d) => d[i] + d[j] === sum });
    facts.push(far ? { text: `${LETTER[hi]} = ${LETTER[lo]} + ${far}`, holds: (d) => d[hi] - d[lo] === far } : { text: `${LETTER[i]} = ${LETTER[j]}`, holds: (d) => d[i] === d[j] });
    if (code[hi] === 2 * code[lo]) facts.push({ text: `${LETTER[hi]} = 2 × ${LETTER[lo]}`, holds: (d) => d[hi] === 2 * d[lo] });
  }
  const total = code[0] + code[1] + code[2], codes: number[][] = [];
  if (hard >= 0.34) facts.push({ text: `A + B + C = ${total}`, holds: (d) => d[0] + d[1] + d[2] === total });
  for (let a = 1; a <= max; a++) for (let b = 1; b <= max; b++) for (let c = 1; c <= max; c++) codes.push([a, b, c]);
  const open = (list: Omit<Sum, 'by'>[]) => codes.filter((d) => list.every((s) => s.holds(d))).length;
  const known = Math.floor(rng() * 3);
  let sums: Omit<Sum, 'by'>[] = hard < 0.67 ? [{ text: `${LETTER[known]} = ${code[known]}`, holds: (d) => d[known] === code[known] }] : [];
  const given = sums[0], direct: Omit<Sum, 'by'>[] = code.map((v, i) => ({ text: `${LETTER[i]} = ${v}`, holds: (d) => d[i] === v }));
  for (const f of [...shuffle(rng, facts), ...direct]) {
    if (open(sums) === 1) break;
    if (open([...sums, f]) < open(sums)) sums.push(f);
  }
  for (const s of [...sums]) if (s !== given && open(sums.filter((x) => x !== s)) === 1) sums = sums.filter((x) => x !== s);
  return { kind: 'safe', by, max, code, sums: sums.map((s) => ({ ...s, by: voice() })) };
}

// ─── Luzes ───────────────────────────────────────────────────────────────────
export function pressLight(on: readonly boolean[], size: number, at: number): boolean[] {
  const x = at % size, y = Math.floor(at / size);
  return on.map((v, i) => (Math.abs((i % size) - x) + Math.abs(Math.floor(i / size) - y) <= 1 ? !v : v));
}
function lights(rng: Rng, hard: number, by: string): Lock {
  const size = 3, count = hard < 0.34 ? 2 : hard < 0.67 ? 3 : 4, presses = shuffle(rng, Array.from({ length: 9 }, (_, i) => i)).slice(0, count);
  const start = presses.reduce<boolean[]>((on, p) => pressLight(on, size, p), Array<boolean>(9).fill(true));
  return { kind: 'lights', by, size, start, presses };
}
/** O que ainda falta apertar. Em 3 por 3 a resposta é uma só. */
export function lightsLeft(on: readonly boolean[]): number[] {
  for (let mask = 0; mask < 512; mask++) {
    let now = [...on];
    for (let i = 0; i < 9; i++) if (mask & (1 << i)) now = pressLight(now, 3, i);
    if (now.every(Boolean)) return Array.from({ length: 9 }, (_, i) => i).filter((i) => mask & (1 << i));
  }
  return [];
}

// ─── Circuito ────────────────────────────────────────────────────────────────
/** Lados abertos da peça parada: 0 cima, 1 direita, 2 baixo, 3 esquerda. `turn`: quartos de volta. */
export interface Pipe { ends: number[]; turn: number; /** Voltas que acertam a peça; vazio fora do caminho. */ fit: number[] }
const STEP = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const pipeEnds = (p: Pipe, turn = p.turn) => p.ends.map((e) => (e + turn) % 4);
/** Peças com energia, a partir da entrada na esquerda. */
export function flow(size: number, tiles: readonly Pipe[], from: number): Set<number> {
  const lit = new Set<number>(), next: number[] = [];
  if (pipeEnds(tiles[from]).includes(3)) next.push(from);
  while (next.length) {
    const i = next.pop()!;
    if (lit.has(i)) continue;
    lit.add(i);
    for (const e of pipeEnds(tiles[i])) {
      const x = (i % size) + STEP[e][0], y = Math.floor(i / size) + STEP[e][1], j = y * size + x;
      if (x >= 0 && y >= 0 && x < size && y < size && pipeEnds(tiles[j]).includes((e + 2) % 4)) next.push(j);
    }
  }
  return lit;
}
export const powered = (size: number, tiles: readonly Pipe[], from: number, to: number) => flow(size, tiles, from).has(to) && pipeEnds(tiles[to]).includes(1);
function pipes(rng: Rng, hard: number, by: string): Lock {
  const size = hard < 0.34 ? 3 : 4, from = Math.floor(rng() * size) * size, to = Math.floor(rng() * size) * size + size - 1;
  // Um passeio da entrada à saída sem repetir casa; o tamanho cresce com a dificuldade.
  const want = size === 3 ? 4 : hard < 0.67 ? 6 : 8;
  let path: number[] = [];
  const walk = (at: number, seen: number[]): boolean => {
    if (at === to && seen.length >= want) { path = seen; return true; }
    if (at === to || seen.length > want + 3) return false;
    for (const [dx, dy] of shuffle(rng, STEP)) {
      const x = (at % size) + dx, y = Math.floor(at / size) + dy, j = y * size + x;
      if (x >= 0 && y >= 0 && x < size && y < size && !seen.includes(j) && walk(j, [...seen, j])) return true;
    }
    return false;
  };
  if (!walk(from, [from])) {
    // Reta de segurança: anda na linha e desce na última coluna.
    path = Array.from({ length: size }, (_, i) => from + i);
    while (path.at(-1) !== to) path.push(path.at(-1)! + (to > path.at(-1)! ? size : -size));
  }
  const side = (a: number, b: number) => STEP.findIndex(([dx, dy]) => a + dx + dy * size === b);
  const tiles: Pipe[] = Array.from({ length: size * size }, (_, i) => {
    const n = path.indexOf(i);
    if (n < 0) return { ends: any(rng, [[0, 2], [0, 1], [0, 1, 2]]), turn: Math.floor(rng() * 4), fit: [] };
    const need = [n ? side(i, path[n - 1]) : 3, n < path.length - 1 ? side(i, path[n + 1]) : 1].sort(), ends = (need[1] - need[0]) === 2 ? [0, 2] : [0, 1];
    const fit = [0, 1, 2, 3].filter((t) => ends.map((e) => (e + t) % 4).sort().join() === need.join());
    return { ends, turn: any(rng, [0, 1, 2, 3].filter((t) => !fit.includes(t))), fit };
  });
  return { kind: 'pipes', by, size, tiles, from, to };
}

// ─── Chamada ─────────────────────────────────────────────────────────────────
const sameSign = (a: Sign, b: Sign) => a.shape === b.shape && a.fill === b.fill && a.mark === b.mark;
function calls(rng: Rng, hard: number, by: string, voice: () => string): Lock {
  const count = hard < 0.34 ? 6 : 9, slip = hard < 0.2 ? 1 : Math.floor(rng() * 2) + 1;
  const rounds = [0, 1, 2].map((n): CallRound => {
    const target: Sign = { shape: any(rng, SHAPES), fill: any(rng, FILLS), mark: any(rng, MARKS) };
    const other = <K extends keyof Sign>(k: K): Sign => ({ ...target, [k]: any(rng, ({ shape: SHAPES, fill: FILLS, mark: MARKS }[k] as unknown as readonly Sign[K][]).filter((v) => v !== target[k])) });
    // Quem erra a primeira fala aponta para uma placa que existe: a pressa cobra.
    const wrong = any(rng, ['shape', 'fill', 'mark'] as const), trap = other(wrong), tiles = [target, trap];
    for (let tries = 0; tiles.length < count && tries < 400; tries++) {
      const near = other(any(rng, ['shape', 'fill', 'mark'] as const)), s = rng() < 0.6 ? near : { shape: any(rng, SHAPES), fill: any(rng, FILLS), mark: any(rng, MARKS) };
      if (!tiles.some((t) => sameSign(t, s))) tiles.push(s);
    }
    const mixed = shuffle(rng, tiles), gap = 0.9 - 0.2 * hard;
    const spoken = shuffle(rng, ['shape', 'fill', 'mark'] as const).map((feature, i): SignCall => ({ by: voice(), feature, value: target[feature], at: 0.2 + i * gap }));
    if (n === slip) {
      const bad = spoken.find((c) => c.feature === wrong)!;
      bad.value = trap[wrong];
      spoken.push({ by: bad.by, feature: wrong, value: target[wrong], at: 0.2 + 3 * gap + 0.5, fix: true });
    }
    return { tiles: mixed, answer: mixed.indexOf(target), calls: spoken };
  });
  return { kind: 'calls', by, rounds };
}

export function create(setup: GameSetup): Escape {
  const rng = makeRng(hashSeed(`escape-${setup.seed}`)), hard = Math.min(1, Math.max(0, setup.difficulty)), ids = shuffle(rng, setup.guests.map((g) => g.id));
  let turn = 0;
  // Todo mundo fala: a vez roda pelo grupo.
  const voice = () => (ids.length ? ids[turn++ % ids.length] : '');
  const make: Record<LockKind, (by: string) => Lock> = {
    wires: (by) => wires(rng, hard, by, voice), safe: (by) => safe(rng, hard, by, voice), lights: (by) => lights(rng, hard, by), pipes: (by) => pipes(rng, hard, by), calls: (by) => calls(rng, hard, by, voice),
  };
  const kinds = shuffle(rng, ['wires', 'safe', 'lights', 'pipes', 'calls'] as LockKind[]);
  const locks = kinds.map((k, i) => make[k](ids[i % Math.max(1, ids.length)] ?? ''));
  return { setup, doors: [[locks[0]], [locks[1], locks[2]], [locks[3], locks[4]]] };
}

/** Cada porta aberta aproxima; sair com tempo sobrando mostra um grupo que se ouve. */
export function score(room: Escape, run: EscapeRun): GameResult {
  const guests = room.setup.guests, nick = (id: string | undefined) => guests.find((g) => g.id === id)?.nick ?? '';
  const doors = Math.min(DOORS, run.solved.length), out = doors === DOORS;
  const quality = (doors / DOORS) * 0.5 + (out ? 0.5 * Math.min(1, Math.max(0, run.left) / SWIFT) : 0);
  const stars = [...new Set(run.solved.map((s) => s.by))].filter((id) => id && id !== run.stuck), last = run.solved.at(-1)?.by, seconds = Math.max(1, Math.round(run.left));
  const story: GameResult['story'] = out
    ? run.left <= 6 ? { key: 'offgame.escape.story.wire', params: { nick: nick(last), n: seconds } }
      : !run.errors && !run.hints ? { key: 'offgame.escape.story.clean', params: { n: seconds } }
      : { key: 'offgame.escape.story.out', params: { nick: nick(last), n: seconds } }
    : doors ? { key: 'offgame.escape.story.stuck', params: { nick: nick(run.stuck ?? last), n: doors } } : { key: 'offgame.escape.story.none' };
  return { score: grade(quality, 1), stars, cold: !out && run.stuck ? [run.stuck] : [], story };
}
