// Elencos do PGL Major Singapore 2026 (lista travada da PGL de 09/11 + stand-ins
// anunciados, conferida até 30/11) e o rating de cada time que trocou alguém.
// rating = 19,884 × média(mira, consistência, clutch dos 5, bo3-2026.json)
//          + 4,989 × teamwork − 479,9 (fórmula do event.note). O teamwork fica
// constante, então só o delta da média entra: novo = rating antigo + delta.
// Uso: tsx scripts/major-sg-roster-ratings.mts [--write]
// Sem --write só imprime e confere o JSON (sai com código 1 se divergir).
import { readFileSync, writeFileSync } from 'node:fs';

const JSON_PATH = new URL('../src/data/major-singapore-2026.json', import.meta.url);
const BO3_PATH = new URL('../src/data/bo3-2026.json', import.meta.url);
export const PGL_ROSTERS = 'https://news.pglesports.com/news/1794219566606-pgl-major-singapore-2026-team-rosters';

/** time, rating antes da troca (calibrado em 02/11), cinco antigo e cinco novo */
export const CHANGES = [
  { id: 'legacy', base: 1580, old: ['arT', 'dumau', 'latto', 'n1ssim', 'try'], now: ['arT', 'dumau', 'latto', 'ksloks', 'try'], standIns: [{ in: 'ksloks', out: 'n1ssim' }] },
  { id: 'fut-esports', base: 1543, old: ['cmtry', 'dem0n', 'dziugss', 'Krabeni', 'xfl0ud'], now: ['SunPayus', 'dem0n', 'dziugss', 'Krabeni', 'xfl0ud'], standIns: [{ in: 'SunPayus', out: 'cmtry' }] },
  { id: 'astralis', base: 1500, old: ['HooXi', 'jabbi', 'phzy', 'ryu', 'Staehr'], now: ['phzy', 'Staehr', 'ryu', 'siuhy', 'Anlelele'], standIns: [{ in: 'Anlelele', out: 'jabbi' }] },
  { id: '9z', base: 1559, old: ['dgt', 'HUASOPEEK', 'luchov', 'max', 'meyern'], now: ['dgt', 'HUASOPEEK', 'luchov', 'max', 'history'], standIns: [{ in: 'history', out: 'meyern' }] },
  { id: 'parivision', base: 1547, old: ['FL1T', 'Jame', 'slaxejezzz', 'xiELO', 'zweih'], now: ['FL1T', 'Jame', 'HObbit', 'xiELO', 'zweih'] },
  { id: 'the-mongolz', base: 1555, old: ['910', 'bLitz', 'DarkMeister', 'Techno4K', 'tikuak'], now: ['bLitz', 'Techno4K', '910', 'cobrazera', 'nin9'] },
  { id: 'chinggis-warriors', base: 1331, old: ['cool4st', 'fury5k', 'ROUX', 'sk0R', 'yAmi'], now: ['ROUX', 'sk0R', 'cool4st', 'fury5k', 'tikuak'] },
] as const;

type P = { nick: string; aim: number; consistency: number; clutch: number };
const bo3 = JSON.parse(readFileSync(BO3_PATH, 'utf8')) as { players: P[] }[];
const byNick = new Map<string, P>();
for (const t of bo3) for (const p of t.players) if (!byNick.has(p.nick.toLowerCase())) byNick.set(p.nick.toLowerCase(), p);

function mean(five: readonly string[]): number {
  let s = 0;
  for (const n of five) {
    const p = byNick.get(n.toLowerCase());
    if (!p) throw new Error(`jogador fora do bo3-2026.json: ${n}`);
    s += p.aim + p.consistency + p.clutch;
  }
  return s / (five.length * 3);
}

export function newRating(c: (typeof CHANGES)[number]): number {
  return Math.round(c.base + 19.884 * (mean(c.now) - mean(c.old)));
}

const write = process.argv.includes('--write');
const data = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
let bad = 0;
for (const c of CHANGES) {
  const t = data.teams.find((x: { id: string }) => x.id === c.id);
  if (!t) throw new Error(`time ausente: ${c.id}`);
  const r = newRating(c);
  console.log(`${c.id.padEnd(18)} ${c.base} -> ${r} (${r - c.base >= 0 ? '+' : ''}${r - c.base})  ${c.now.join(', ')}`);
  if (write) {
    t.roster = [...c.now];
    t.rating = r;
    t.rosterSource = PGL_ROSTERS;
    if ('standIns' in c) t.standIns = c.standIns.map((s) => ({ ...s }));
  } else if (t.rating !== r || JSON.stringify(t.roster) !== JSON.stringify(c.now) || t.rosterSource !== PGL_ROSTERS) {
    console.error(`  ✗ JSON diverge em ${c.id}`); bad++;
  }
}
if (write) writeFileSync(JSON_PATH, JSON.stringify(data, null, 1) + '\n');
else if (bad) process.exit(1);
else console.log('JSON confere.');
