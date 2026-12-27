// Vendas por dia e previsão de receita: a conta do CRM anterior, conferida contra ele em forecast.test.ts.
import type { RevenueData } from '../../state/adminAccounts';
import { sum } from './labels';
export interface DaySales {
  day: string;
  /** contas vendidas · dadas de cortesia · vendidas sem método gravado */
  sold: number;
  gifts: number;
  unknown: number;
  totalCents: number;
  /** A receita do dia por método. Venda sem método gravado entra no Pix (decisão de 05/07/2026: sem sessão do Stripe, foi Pix). */
  pixCents: number;
  cardCents: number;
  /** e por produto */
  accountCents: number;
  coinsCents: number;
  passCents: number;
  visitors: number;
}
export const salesByDay = (data: Pick<RevenueData, 'days'>): DaySales[] =>
  data.days.map((d) => {
    const totalCents = d.vitCents + d.ordPixCents + d.ordStripeCents,
      cardCents = d.vitStripeCents + d.ordStripeCents;
    return {
      day: d.day,
      sold: d.vitPix + d.vitStripe + d.vitOther,
      gifts: d.vitAdmin,
      unknown: d.vitOther,
      totalCents,
      pixCents: totalCents - cardCents,
      cardCents,
      accountCents: d.vitCents,
      coinsCents: d.coinsCents,
      passCents: d.passeCents,
      visitors: d.visitors,
    };
  });
export const HORIZONS = [7, 30, 90];
const average = (ns: number[]) => (ns.length ? sum(ns) / ns.length : 0);
/** Ninguém cresce nem encolhe mais que isto a cada 14 dias: base pequena não vira explosão. */
const limit = (growth: number) => Math.min(0.5, Math.max(-0.5, growth));
/** Visitantes esperados × contas vendidas por visitante × receita por conta, dia a dia. */
export function forecast(days: DaySales[]) {
  const past = days.slice(0, -1), // hoje ainda não acabou
    visitors = past.map((d) => d.visitors),
    before = (end: number, n: number) =>
      average(visitors.slice(Math.max(0, end - n), Math.max(0, end)));
  /** os 14 dias até `end` contra os 14 anteriores */
  const growth = (end: number) => {
    const from = before(end - 14, 14);
    return from > 0 ? limit(before(end, 14) / from - 1) : undefined;
  };
  const trend = growth(visitors.length) ?? 0,
    history: number[] = [];
  for (let end = visitors.length; end >= 28; end -= 14) {
    const g = growth(end);
    if (g !== undefined) history.push(g);
  }
  const mean = average(history),
    /** quanto a tendência costuma variar; sem histórico, 15% */
    spread =
      history.length > 1
        ? Math.sqrt(average(history.map((g) => (g - mean) ** 2)))
        : 0.15;
  const last = (n: number) => {
    const span = past.slice(-n),
      sold = sum(span.map((d) => d.sold)),
      seen = sum(span.map((d) => d.visitors));
    return {
      visitors: average(span.map((d) => d.visitors)),
      sold,
      conversion: seen > 0 ? sold / seen : 0,
      cents: sum(span.map((d) => d.totalCents)),
    };
  };
  const month = last(28),
    week = last(7),
    perSale = month.sold > 0 ? month.cents / month.sold : 0;
  const project = (g: number, horizon: number) => {
    const daily = Math.pow(1 + g, 1 / 14);
    let expected = month.visitors,
      cents = 0;
    for (let d = 1; d <= horizon; d++) {
      expected *= daily;
      cents += expected * month.conversion * perSale;
    }
    return Math.round(cents);
  };
  return {
    enough: month.visitors > 0 && month.sold > 0,
    month,
    week,
    trend,
    spread,
    perSale,
    scenarios: (
      [
        ['Conservador', 0],
        ['Base', trend],
        ['Otimista', limit(trend + spread)],
      ] as const
    ).map(([name, g]) => ({
      name,
      growth: g,
      cents: HORIZONS.map((h) => project(g, h)),
    })),
  };
}
