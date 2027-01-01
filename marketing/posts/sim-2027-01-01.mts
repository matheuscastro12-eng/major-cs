import { CS2_REAL_2026 } from '../../src/data/bo3';
import { teamSeasonToTTeam } from '../../src/engine/ratings';
import { simulateSeries } from '../../src/engine/match';
import { autoVeto } from '../../src/engine/veto';
import { makeRng } from '../../src/engine/rng';
const by = (n: string) => teamSeasonToTTeam(CS2_REAL_2026.find((t) => t.team === n)!);
const rng = makeRng(20270101);
const runs = 1000;
for (const [a, b] of [['FURIA', 'Vitality'], ['FURIA', 'MOUZ']] as const) {
  const A = by(a), B = by(b);
  let w = 0;
  for (let i = 0; i < runs; i++) {
    const maps = autoVeto([A, B], rng, 3);
    if (simulateSeries(rng, A, B, maps, 3).winner === 0) w++;
  }
  console.log(`${a} x ${b} bo3: ${a} ${(w / runs * 100).toFixed(1)}% (strength ${A.strength.toFixed(1)} x ${B.strength.toFixed(1)})`);
}
