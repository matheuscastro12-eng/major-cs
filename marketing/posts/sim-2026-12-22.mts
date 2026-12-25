import data from '../../src/data/major-singapore-2026.json';
import { titleOdds, simSeries, mapWinP } from '../../src/engine/majorSingapore';
import { makeRng } from '../../src/engine/rng';
const d: any = data;
const runs = 1000;
const m = titleOdds(d, runs, 20261222);
const nm = new Map<string, string>(d.teams.map((t: any) => [t.id, t.tag]));
const rows = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
for (const [id, v] of rows) console.log(`${nm.get(id) ?? id}: ${(v * (v <= 1 ? 100 : 100 / runs)).toFixed(1)}% (raw ${v})`);
const T = new Map<string, any>(d.teams.map((t: any) => [t.tag, t]));
const rng = makeRng(20261222);
for (const [a, b, bo] of [['FURIA', 'NAVI', 3], ['MOUZ', 'FLC', 3]] as const) {
  let w = 0;
  for (let i = 0; i < runs; i++) if ((simSeries(T.get(a), T.get(b), bo, 'x', rng, 4) as any).winner === T.get(a).id) w++;
  console.log(`${a} x ${b} bo${bo}: ${a} ${(w / runs * 100).toFixed(1)}% (${T.get(a).rating} x ${T.get(b).rating})`);
}
