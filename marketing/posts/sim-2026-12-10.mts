import data from '../../src/data/major-singapore-2026.json';
import { simSeries, seriesWinP, mapWinP, titleOdds } from '../../src/engine/majorSingapore';
import { makeRng } from '../../src/engine/rng';
const T = new Map((data as any).teams.map((t: any) => [t.tag, t]));
function run(a: string, b: string, bo: 1 | 3 | 5, n = 1000) {
  const rng = makeRng(20261210);
  let w = 0;
  for (let i = 0; i < n; i++) {
    const m: any = simSeries(T.get(a) as any, T.get(b) as any, bo, 'x', rng, 4);
    if (m.winner === (T.get(a) as any).id) w++;
  }
  const p = mapWinP((T.get(a) as any).rating, (T.get(b) as any).rating);
  console.log(`${a} x ${b} bo${bo}: ${(w / n * 100).toFixed(1)}% (analítico ${(seriesWinP(p, bo) * 100).toFixed(1)}%)`);
}
run('FURIA','TS',3); run('FUT','NAVI',3); run('FURIA','VIT',3); run('FUT','VIT',3); run('FURIA','TS',1);
const names = new Map((data as any).teams.map((t: any) => [t.id, t.tag]));
const o = titleOdds(data as any, 2000, 20261210);
const arr = [...o.entries()].map(([id, p]) => [names.get(id), p] as [string, number]).sort((a, b) => b[1] - a[1]);
console.log(arr.slice(0, 5).map(([t, p]) => `${t} ${(p * 100).toFixed(1)}%`).join(' | '));
console.log('FURIA', ((arr.find(x => x[0] === 'FURIA') ?? [0, 0])[1] * 100).toFixed(1) + '%');
