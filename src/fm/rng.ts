/**
 * PRNG determinístico (mulberry32). O estado é um único uint32, então cabe no save:
 * `createRng(state.rngState)` retoma a sequência exatamente de onde parou.
 */
export interface Rng {
  /** Float em [0, 1). */
  next(): number;
  /** Inteiro em [min, max], inclusivo. */
  int(min: number, max: number): number;
  float(min: number, max: number): number;
  chance(probability: number): boolean;
  /** Distribuição normal truncada em ±3 desvios. */
  gauss(mean: number, deviation: number): number;
  pick<T>(items: readonly T[]): T;
  /** Índice sorteado proporcionalmente aos pesos. Pesos negativos contam como 0. */
  weighted(weights: readonly number[]): number;
  shuffle<T>(items: readonly T[]): T[];
  /** Estado atual, para persistir. */
  state(): number;
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));

  return {
    next,
    int,
    float: (min, max) => min + next() * (max - min),
    chance: (probability) => next() < probability,
    gauss: (mean, deviation) => {
      const u = 1 - next();
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
      return mean + Math.max(-3, Math.min(3, z)) * deviation;
    },
    pick: (items) => {
      if (items.length === 0) throw new Error('rng.pick: lista vazia');
      return items[Math.floor(next() * items.length)];
    },
    weighted: (weights) => {
      const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
      if (total <= 0) return int(0, weights.length - 1);
      let roll = next() * total;
      for (let i = 0; i < weights.length; i++) {
        roll -= Math.max(0, weights[i]);
        if (roll < 0) return i;
      }
      return weights.length - 1;
    },
    shuffle: (items) => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = int(0, i);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
    state: () => state,
  };
}

/** FNV-1a de 32 bits com mistura final: transforma qualquer texto em seed. */
export function hashSeed(...parts: (string | number)[]): number {
  let hash = 0x811c9dc5;
  for (const char of parts.join('|')) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x45d9f3b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** Semana ISO em UTC: o desafio vira na segunda-feira, no mesmo instante no mundo todo. */
export function isoWeek(date: Date): { year: number; week: number } {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  // A quinta-feira decide a qual ano ISO a semana pertence.
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  return { year: day.getUTCFullYear(), week: Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7) };
}

/** Seed compartilhada do Desafio Semanal: igual para todos os jogadores na mesma semana. */
export function weeklyChallengeSeed(date: Date): number {
  const { year, week } = isoWeek(date);
  return hashSeed('rtm-weekly', year, week);
}

/** Código curto para o card compartilhável, ex.: `RTM-1Z141Z3`. */
export function encodeSeed(seed: number): string {
  return `RTM-${(seed >>> 0).toString(36).toUpperCase()}`;
}

export function decodeSeed(code: string): number | null {
  const match = /^RTM-([0-9A-Z]{1,7})$/.exec(code.trim().toUpperCase());
  if (!match) return null;
  const value = parseInt(match[1], 36);
  return value <= 0xffffffff ? value : null;
}
