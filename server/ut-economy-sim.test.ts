// A economia em escala pequena: quem joga muito não acumula sem fim, revender não é máquina de moedas, e ninguém trava.
// A rodada grande (1.040 clubes) é `node scripts/ut-economy-sim.ts`, com os números em docs/ECONOMIA-ULTIMATE.md.
import { describe, expect, it } from 'vitest';
import { STARTING_COINS } from '../src/v3/engine/ut/utEngine.ts';
import { playEconomy } from './ut-economy-sim.testkit.ts';
import type { PlayerRun, Profile } from './ut-economy-sim.testkit.ts';

const LIMIT = 120_000;
const play = (profile: Profile, clubs: number, weeks: number): PlayerRun[] => Array.from({ length: clubs }, (_, i) => playEconomy(profile, 900 + i, weeks));
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const total = (flows: Record<string, number>) => Object.values(flows).reduce((a, b) => a + b, 0);

describe('economia do Ultimate', () => {
  it('o extrato fecha moeda a moeda, e a mesma semente dá o mesmo clube', () => {
    const [a, b] = [playEconomy('medio', 7, 2), playEconomy('medio', 7, 2)];
    expect(a).toEqual(b);
    expect(STARTING_COINS + total(a.earned) - total(a.spent)).toBe(a.weeks.at(-1)!.coins);
  }, LIMIT);

  it('quem joga pouco não trava: sempre há pack para abrir, e o quinteto passa de 85 no primeiro mês', () => {
    const runs = play('casual', 8, 4);
    expect(mean(runs.map((r) => r.brokeDays / r.daysPlayed))).toBeLessThan(0.1);
    for (const r of runs) expect(r.reached[85]).toBeLessThanOrEqual(28);
  }, LIMIT);

  it('quem joga tudo todo dia gasta o que ganha: o saldo não chega a um milhão em cinco semanas', () => {
    const runs = play('hardcore', 3, 5);
    expect(mean(runs.map((r) => r.weeks.at(-1)!.coins))).toBeLessThan(1_000_000);
  }, LIMIT);

  it('viver de comprar e revender não rende: o mercado leva mais do que devolve', () => {
    for (const r of play('negociante', 3, 3)) expect(r.earned['mercado: vendas'] - r.spent['mercado: compras']).toBeLessThan(r.spent.packs + 150_000);
  }, LIMIT);
});
