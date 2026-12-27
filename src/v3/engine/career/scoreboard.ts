// Abates, assistências e mortes de cada jogador, como no TAB. O mapa jogado guarda os de verdade. No do assistente e no
// relatório de save antigo eles saem dos números que já estão lá, pelas mesmas contas de computeHltvPostMatchSummary.
import type { Rng } from '../../../engine/rng.ts';
import type { HltvStatLine, KillLine } from '../hltv/hltvEngine.ts';

type Kda = Omit<KillLine, 'hs'>;
type Rates = Pick<HltvStatLine, 'rating' | 'adr' | 'kast' | 'impact'>;
/** Por jogador e por round, na média das partidas da engine. */
const KILLS = 0.61;
const ASSISTS = 0.11;
const HEADSHOTS = 44;

/** O caminho de ida: ADR, KAST e rating de quem tem o TAB contado round a round. */
export function rateLine(t: Pick<KillLine, 'kills' | 'assists' | 'deaths'> & { damage: number; kastRounds: number }, rounds: number): Pick<HltvStatLine, 'adr' | 'kast' | 'rating'> {
  const n = Math.max(1, rounds), kpr = t.kills / n, adr = t.damage / n, kast = Math.min(100, (100 * t.kastRounds) / n);
  const impact = Math.max(0, 2.13 * kpr + (0.42 * t.assists) / n - 0.41);
  const rating = Math.max(0, 0.0073 * kast + 0.3591 * kpr - (0.5329 * t.deaths) / n + 0.2372 * impact + 0.0032 * adr + 0.1587);
  return { adr: Math.round(adr * 10) / 10, kast: Math.round(kast * 10) / 10, rating: Math.round(rating * 100) / 100 };
}

const add = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
const killsOf = (l: Rates, assists: number, rounds: number) => ((l.impact + 0.41) * rounds - 0.42 * assists) / 2.13;
const deathsOf = (l: Rates, kills: number, rounds: number) =>
  ((0.0073 * l.kast + 0.2372 * l.impact + 0.0032 * l.adr + 0.1587 - l.rating) * rounds + 0.3591 * kills) / 0.5329;
const whole = (v: number, slack: number) => Math.abs(v - Math.round(v)) <= slack;

/** Todo K, A e D que dá estes números arredondados. Vazio quando eles não são de um mapa jogado. */
function candidates(l: Rates, rounds: number): Kda[] {
  if (!whole(l.rating * 100, 1e-6) || !whole((l.kast * rounds) / 100, 0.02)) return [];
  return Array.from({ length: rounds + 1 }, (_, assists) => {
    const kills = killsOf(l, assists, rounds), deaths = deathsOf(l, Math.round(kills), rounds);
    return whole(kills, (0.0052 * rounds) / 2.13) && whole(deaths, (0.0075 * rounds) / 0.5329) ? { kills: Math.round(kills), assists, deaths: Math.round(deaths) } : null;
  }).filter((x) => x !== null && x.kills >= 0 && x.deaths >= 0 && x.deaths <= rounds) as Kda[];
}

/** Cada soma possível de abates e mortes de um time, com a combinação de assistências mais comum. */
function totals(five: Kda[][], rounds: number): Map<string, { cost: number; pick: Kda[] }> {
  let all = new Map([['0/0', { cost: 0, pick: [] as Kda[] }]]);
  for (const options of five) {
    const next = new Map<string, { cost: number; pick: Kda[] }>();
    for (const [key, { cost, pick }] of all) {
      const [kills, deaths] = key.split('/').map(Number);
      for (const x of options) {
        const at = `${kills + x.kills}/${deaths + x.deaths}`, now = cost + (x.assists - ASSISTS * rounds) ** 2, old = next.get(at);
        if (!old || now < old.cost) next.set(at, { cost: now, pick: [...pick, x] });
      }
    }
    all = next;
  }
  return all;
}

/** Quem abateu de um lado é quem morreu do outro: entre os candidatos, só servem os que fecham essa conta. */
function solve(us: Rates[], them: Rates[], rounds: number): [Kda[], Kda[]] | null {
  const [a, b] = [us, them].map((side) => totals(side.map((l) => candidates(l, rounds)), rounds));
  let best: { cost: number; pick: [Kda[], Kda[]] } | null = null;
  for (const [key, mine] of a) {
    const theirs = b.get(key.split('/').reverse().join('/'));
    if (theirs && (!best || mine.cost + theirs.cost < best.cost)) best = { cost: mine.cost + theirs.cost, pick: [mine.pick, theirs.pick] };
  }
  return best && best.pick;
}

/** Reparte um total inteiro na proporção dos pesos, sem ninguém passar do teto. */
function share(total: number, weights: number[], cap = Infinity): number[] {
  const sum = add(weights) || 1,
    exact = weights.map((w) => (w / sum) * total),
    out = exact.map((v) => Math.min(cap, Math.floor(v))),
    order = exact.map((v, i) => [v % 1, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, i]) => i);
  for (let left = Math.min(total, cap * weights.length) - add(out), i = 0; left > 0; i = (i + 1) % order.length)
    if (out[order[i]] < cap) {
      out[order[i]]++;
      left--;
    }
  return out;
}

/** Os abates de `us` são as mortes de `them`, repartidos pelos números de cada um. */
function estimate(us: Rates[], them: Rates[], rounds: number): { kills: number[]; assists: number[]; deaths: number[] } {
  const typical = ASSISTS * rounds,
    kills = us.map((l) => Math.max(0, killsOf(l, typical, rounds))),
    deaths = them.map((l) => Math.max(0, deathsOf(l, killsOf(l, typical, rounds), rounds))),
    dead = share(Math.round((add(kills) + add(deaths)) / 2), deaths, rounds),
    total = add(dead);
  return { kills: share(total, kills), deaths: dead, assists: share(Math.round((total * ASSISTS) / KILLS), us.map((l) => l.kast)) };
}

/** As dez linhas com K, A e D. Quem já tem fica como está. `rng` só no mapa simulado: é de onde sai a taxa de tiro na cabeça. */
export function withKills<T extends HltvStatLine>(lines: T[], isMine: (line: T) => boolean, rounds: number, rng?: Rng): T[] {
  if (!rounds || lines.every((l) => l.kills !== undefined)) return lines;
  const us = lines.filter(isMine), them = lines.filter((l) => !isMine(l)),
    exact = rng ? null : solve(us, them, rounds),
    [ours, theirs] = exact ?? [estimate(us, them, rounds), estimate(them, us, rounds)].map(({ kills, assists }, i, both) =>
      kills.map((k, n): Kda => ({ kills: k, assists: assists[n], deaths: both[1 - i].deaths[n] })));
  return lines.map((l) => ({
    ...l, ...(isMine(l) ? ours[us.indexOf(l)] : theirs[them.indexOf(l)]),
    ...(rng && { hs: Math.round(HEADSHOTS + (rng() + rng() - 1) * 26) }),
  }));
}
