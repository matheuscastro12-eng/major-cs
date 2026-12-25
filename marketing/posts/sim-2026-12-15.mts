import data from '../../src/data/major-singapore-2026.json';
import { simSeries, seriesWinP, mapWinP } from '../../src/engine/majorSingapore';
import { makeRng } from '../../src/engine/rng';
const T = new Map((data as any).teams.map((t: any) => [t.tag, t]));
const F: any = T.get('FURIA');
const rng = makeRng(20261215);
const n = 1000;
for (const tag of ['VIT', 'FLC']) {
  const O: any = T.get(tag);
  let w = 0;
  for (let i = 0; i < n; i++) {
    const m: any = simSeries(F, O, 5, 'x', rng, 4);
    if (m.winner === F.id) w++;
  }
  const p = mapWinP(F.rating, O.rating);
  console.log(`FURIA x ${tag} (${F.rating} x ${O.rating}) bo5: FURIA ${(w / n * 100).toFixed(1)}% (analitico ${(seriesWinP(p, 5) * 100).toFixed(1)}%)`);
}
