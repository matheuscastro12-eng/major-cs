// Teste diferencial: a tabela por dia e a previsão contra a conta do CRM anterior, em séries inventadas.
import { expect, test } from 'vitest';
import type { RevenueDay } from '../../state/adminAccounts';
import { forecast, salesByDay } from './forecast';

// ── o oráculo: src/components/RevenueCRM.tsx em 597c71c1 (a produção até a troca), só sem os textos ──
type Old = Omit<RevenueDay, 'vitCents' | 'vitStripeCents' | 'vitEstCents'>;
interface DayRow { day: string; sold: number; granted: number; pixCents: number; stripeCents: number; totalCents: number; vitCents: number; coinsCents: number; passeCents: number; visitors: number }
function deriveDays(p: number, days: Old[]): DayRow[] {
  return days.map((d) => {
    const vitCents = (d.vitPix + d.vitStripe + d.vitOther) * p;
    const pixCents = (d.vitPix + d.vitOther) * p + d.ordPixCents;
    const stripeCents = d.vitStripe * p + d.ordStripeCents;
    return { day: d.day, sold: d.vitPix + d.vitStripe + d.vitOther, granted: d.vitAdmin, pixCents, stripeCents, totalCents: pixCents + stripeCents, vitCents, coinsCents: d.coinsCents, passeCents: d.passeCents, visitors: d.visitors };
  });
}
const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
const avg = (arr: number[]) => (arr.length ? sum(arr) / arr.length : 0);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
function computeForecast(all: DayRow[]) {
  const hist = all.slice(0, -1);
  const vis = hist.map((d) => d.visitors);
  const v7 = avg(vis.slice(-7));
  const v28 = avg(vis.slice(-28));
  const prev14 = avg(vis.slice(-28, -14));
  const last14 = avg(vis.slice(-14));
  const g14 = prev14 > 0 ? clamp(last14 / prev14 - 1, -0.5, 0.5) : 0;
  const growths: number[] = [];
  for (let end = vis.length; end - 28 >= 0; end -= 14) {
    const a = avg(vis.slice(end - 28, end - 14));
    const b = avg(vis.slice(end - 14, end));
    if (a > 0) growths.push(clamp(b / a - 1, -0.5, 0.5));
  }
  const sigma = growths.length >= 2 ? Math.sqrt(avg(growths.map((x) => (x - avg(growths)) ** 2))) : 0.15;
  const sold28 = sum(hist.slice(-28).map((d) => d.sold));
  const vis28 = sum(vis.slice(-28));
  const vis7 = sum(vis.slice(-7));
  const sold7 = sum(hist.slice(-7).map((d) => d.sold));
  const conv28 = vis28 > 0 ? sold28 / vis28 : 0;
  const conv7 = vis7 > 0 ? sold7 / vis7 : 0;
  const rev28 = sum(hist.slice(-28).map((d) => d.totalCents));
  const arpuCents = sold28 > 0 ? rev28 / sold28 : 0;
  const project = (g: number, horizon: number) => {
    const r = Math.pow(1 + g, 1 / 14) - 1;
    let v = v28, total = 0;
    for (let d = 1; d <= horizon; d++) { v *= 1 + r; total += v * conv28 * arpuCents; }
    return Math.round(total);
  };
  const mk = (g: number) => ({ g, cents: [7, 30, 90].map((days) => project(g, days)) });
  return { v7, v28, g14, sigma, conv28, conv7, arpuCents, scenarios: [mk(0), mk(g14), mk(clamp(g14 + sigma, -0.5, 0.5))], enough: v28 > 0 && sold28 > 0 };
}

// ── séries inventadas, sempre as mesmas (mulberry32) ──
function dice(seed: number) {
  let a = seed;
  return (max: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max + 1));
  };
}
/** `price` é o de hoje; `paid(n)` é o que as n vendas do dia valeram de verdade. */
function series(seed: number, price: number, paid = (n: number) => n * price): RevenueDay[] {
  const roll = dice(seed);
  // a cada série, um tamanho: a API manda 60 dias, e a conta aguenta menos
  const length = seed % 4 ? 60 : roll(75), traffic = [0, 3, 140, 9000][seed % 4 === 2 ? 0 : roll(3)], sales = [0, 1, 6][roll(2)];
  return Array.from({ length }, (_, i) => {
    const [vitPix, vitStripe, vitOther] = [roll(sales), roll(sales), roll(1) && roll(sales)];
    const ordPixCents = roll(3) * 1000, ordStripeCents = roll(2) * 1500, coinsCents = Math.min(roll(4) * 1000, ordPixCents + ordStripeCents), vitStripeCents = paid(vitStripe);
    return {
      day: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
      vitPix, vitStripe, vitOther, vitAdmin: roll(1), vitCents: vitStripeCents + paid(vitPix + vitOther), vitStripeCents, vitEstCents: 0,
      orders: 0, ordPixCents, ordStripeCents, coinsCents, passeCents: ordPixCents + ordStripeCents - coinsCents, visitors: roll(9) ? roll(traffic * 2) : 0,
    };
  });
}

test('vendas por dia: a mesma linha do CRM anterior, dia a dia', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const price = [1490, 2000, 2990][seed % 3], days = series(seed, price);
    const ours = salesByDay({ days }).map((d) => ({ day: d.day, sold: d.sold, granted: d.gifts, pixCents: d.pixCents, stripeCents: d.cardCents, totalCents: d.totalCents, vitCents: d.accountCents, coinsCents: d.coinsCents, passeCents: d.passCents, visitors: d.visitors }));
    expect(ours, `série ${seed}`).toEqual(deriveDays(price, days));
  }
});

test('previsão: os mesmos números do CRM anterior, até o centavo', () => {
  let projected = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const price = [1490, 2000, 2990][seed % 3], days = series(seed, price);
    const f = forecast(salesByDay({ days })), old = computeForecast(deriveDays(price, days));
    expect({
      v7: f.week.visitors, v28: f.month.visitors, g14: f.trend, sigma: f.spread, conv28: f.month.conversion, conv7: f.week.conversion, arpuCents: f.perSale,
      scenarios: f.scenarios.map((s) => ({ g: s.growth, cents: s.cents })), enough: f.enough,
    }, `série ${seed}`).toEqual(old);
    if (old.enough) projected++;
  }
  // com poucas séries previstas, o teste não provaria nada
  expect(projected).toBeGreaterThan(100);
});

test('venda com o valor gravado vale o que entrou; o CRM anterior punha o preço de hoje em todas', () => {
  const days = series(1, 2990, (n) => n * 1490), old = deriveDays(2990, days);
  salesByDay({ days }).forEach((d, i) => {
    expect(d.totalCents).toBe(old[i].totalCents - d.sold * (2990 - 1490));
    expect(d.pixCents + d.cardCents).toBe(d.totalCents);
    expect(d.accountCents + d.coinsCents + d.passCents).toBe(d.totalCents);
  });
});
