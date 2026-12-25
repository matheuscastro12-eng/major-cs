import data from '../../src/data/major-singapore-2026.json';
import { simSeries, seriesWinP, mapWinP, titleOdds } from '../../src/engine/majorSingapore';
import { makeRng } from '../../src/engine/rng';
const T = new Map((data as any).teams.map((t: any) => [t.tag, t]));
const F: any = T.get('FURIA');
const rng = makeRng(20261216);
const n = 1000;
for (const tag of ['NAVI']) {
  const O: any = T.get(tag);
  let w = 0;
  for (let i = 0; i < n; i++) {
    const m: any = simSeries(F, O, 5, 'x', rng, 4);
    if (m.winner === F.id) w++;
  }
  const p = mapWinP(F.rating, O.rating);
  console.log(`FURIA x ${tag} (${F.rating} x ${O.rating}) bo5: FURIA ${(w / n * 100).toFixed(1)}% (analitico ${(seriesWinP(p, 5) * 100).toFixed(1)}%)`);
}
const odds = titleOdds(data as any, 1000, 20261216);
const top = [...odds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
const nameOf = (id: string) => ((data as any).teams.find((t: any) => t.id === id) || {}).tag || id;
console.log('titulo em 1000 majors:', top.map(([id, v]) => `${nameOf(id)} ${(v > 1 ? v / 10 : v * 100).toFixed(1)}%`).join(', '), '| FURIA', odds.get(F.id));
