// Simula a economia do Road to Ultimate com milhares de clubes por semanas a fio, com as regras de verdade do jogo.
//   node scripts/ut-economy-sim.ts [--jogadores 1200] [--semanas 10] [--processos 4] [--semente 1] [--saida arquivo.json]
// Nada sai da máquina: sem rede, sem banco. Perfis e hábitos ficam em server/ut-economy-sim.testkit.ts, e a leitura dos números
// em docs/ECONOMIA-ULTIMATE.md.
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { playEconomy, SQUAD_MARKS } from '../server/ut-economy-sim.testkit.ts';
import type { PlayerRun, Profile } from '../server/ut-economy-sim.testkit.ts';

/** Um em cada vinte vive de revender carta; um em cada dez joga tudo o que o dia deixa. */
const MIX: [Profile, number][] = [['casual', 0.5], ['medio', 0.35], ['hardcore', 0.1], ['negociante', 0.05]];

interface Task { profile: Profile; seed: number; weeks: number }

if (!isMainThread) {
  parentPort!.on('message', (task: Task) => parentPort!.postMessage(playEconomy(task.profile, task.seed, task.weeks)));
} else {
  const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const players = Number(arg('jogadores', '1200')), weeks = Number(arg('semanas', '10')), seed = Number(arg('semente', '1'));
  const threads = Number(arg('processos', String(Math.max(1, Math.min(4, availableParallelism() - 1)))));
  const tasks: Task[] = MIX.flatMap(([profile, share]) => Array.from({ length: Math.round(players * share) }, (_, i) => ({ profile, seed: seed * 1_000_003 + i * 7 + profile.length, weeks })));
  // Os mais longos primeiro: ninguém fica esperando um hardcore que começou por último.
  tasks.sort((a, b) => Number(b.profile === 'hardcore') - Number(a.profile === 'hardcore'));
  const runs: PlayerRun[] = [], startedAt = Date.now();
  await new Promise<void>((done, fail) => {
    let next = 0;
    for (let t = 0; t < threads; t++) {
      const worker = new Worker(new URL(import.meta.url), { workerData });
      const feed = () => (next < tasks.length ? worker.postMessage(tasks[next++]) : void worker.terminate());
      worker.on('message', (run: PlayerRun) => { runs.push(run); feed(); if (runs.length === tasks.length) done(); }).on('error', fail);
      feed();
    }
  });

  const at = (values: number[], q: number) => values.sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] ?? 0;
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
  const n = (v: number) => Math.round(v).toLocaleString('pt-BR');
  const summary = Object.fromEntries(MIX.map(([profile]) => {
    const mine = runs.filter((r) => r.profile === profile);
    const sum = (key: 'earned' | 'spent') => {
      const labels = [...new Set(mine.flatMap((r) => Object.keys(r[key])))];
      return Object.fromEntries(labels.map((label) => [label, Math.round(mean(mine.map((r) => (r[key][label] ?? 0) / weeks)))]).sort((a, b) => Number(b[1]) - Number(a[1])));
    };
    return [profile, {
      players: mine.length, matchesPerWeek: mean(mine.map((r) => r.matches / weeks)), packsPerWeek: mean(mine.map((r) => r.packs / weeks)),
      coins: Array.from({ length: weeks }, (_, w) => [0.1, 0.5, 0.9].map((q) => at(mine.map((r) => r.weeks[w].coins), q))),
      worth: Array.from({ length: weeks }, (_, w) => at(mine.map((r) => r.weeks[w].worth), 0.5)),
      squad: Array.from({ length: weeks }, (_, w) => [0.1, 0.5, 0.9].map((q) => at(mine.map((r) => r.weeks[w].squad), q))),
      reached: Object.fromEntries(SQUAD_MARKS.map((m) => {
        const days = mine.flatMap((r) => r.reached[m] ?? []);
        return [m, { share: days.length / mine.length, day: days.length ? at(days, 0.5) : null }];
      })),
      brokeShare: mean(mine.map((r) => r.brokeDays / r.daysPlayed)), stall: [0.5, 0.9].map((q) => at(mine.map((r) => r.longestStall), q)),
      earned: sum('earned'), spent: sum('spent'),
    }];
  }));

  for (const [profile, s] of Object.entries(summary)) {
    console.log(`\n${profile.toUpperCase()}  ${s.players} clubes, ${s.matchesPerWeek.toFixed(1)} partidas e ${s.packsPerWeek.toFixed(1)} packs por semana`);
    console.log(`  saldo (p10/p50/p90): ${[0, 1, 3, 5, 7, weeks - 1].filter((w, i, all) => w < weeks && all.indexOf(w) === i).map((w) => `sem ${w + 1}: ${s.coins[w].map(n).join(' / ')}`).join(' | ')}`);
    console.log(`  quinteto (p50): ${s.squad.map((q) => q[1].toFixed(1)).join(' ')}   patrimônio (p50): ${n(s.worth[0])} -> ${n(s.worth[weeks - 1])}`);
    console.log(`  chegou a: ${Object.entries(s.reached).map(([m, r]) => `${m}: ${Math.round(r.share * 100)}%${r.day ? ` (dia ${r.day})` : ''}`).join('  ')}`);
    console.log(`  dias sem dinheiro para um pack: ${(s.brokeShare * 100).toFixed(1)}%   maior espera por melhora, p50/p90: ${s.stall.join('/')} dias`);
    for (const key of ['earned', 'spent'] as const) {
      const rows = Object.entries(s[key]) as [string, number][];
      console.log(`  ${key === 'earned' ? 'entra' : 'sai'} por semana ${n(rows.reduce((a, [, v]) => a + v, 0))}: ${rows.map(([label, v]) => `${label} ${n(v)}`).join(', ')}`);
    }
  }
  console.log(`\n${runs.length} clubes, ${weeks} semanas, ${((Date.now() - startedAt) / 1000).toFixed(0)} s em ${threads} processos.`);
  const out = arg('saida', '');
  if (out) writeFileSync(out, `${JSON.stringify({ players: runs.length, weeks, seed, summary }, null, 1)}\n`);
}
