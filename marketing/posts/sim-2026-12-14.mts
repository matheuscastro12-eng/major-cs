import data from '../../src/data/major-singapore-2026.json';
import { simSeries, seriesWinP, mapWinP } from '../../src/engine/majorSingapore';
import { makeRng } from '../../src/engine/rng';
const T = new Map((data as any).teams.map((t: any) => [t.tag, t]));
const F: any = T.get('FURIA'), N: any = T.get('NAVI');
const rng = makeRng(20261214);
const n = 1000;
let w = 0, w31 = 0;
for (let i = 0; i < n; i++) {
  const m: any = simSeries(F, N, 5, 'x', rng, 4);
  if (m.winner === F.id) { w++; if (m.score[0] === 3 && m.score[1] === 1) w31++; }
}
const p = mapWinP(F.rating, N.rating);
console.log(`FURIA x NAVI bo5: FURIA ${(w / n * 100).toFixed(1)}% (analitico ${(seriesWinP(p, 5) * 100).toFixed(1)}%)`);
console.log(`FURIA 3-1 NAVI: ${(w31 / n * 100).toFixed(1)}% das series (${w31}/${n})`);
console.log(`chance FURIA por mapa: ${(p * 100).toFixed(1)}%`);
