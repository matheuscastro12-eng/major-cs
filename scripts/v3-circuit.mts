// Os clubes do circuito fora dos 50 principais: posição, técnico e elenco, em src/v3/data/circuit.json.
// Uso: node scripts/v3-circuit.mts [pasta com player-stats-2026.json e a lista da Valve em global_2026_12_07.md]
//
//  1. Posição, pontos e os cinco nomes vêm da lista oficial da Valve (github.com/ValveSoftware/counter-strike_regional_standings).
//  2. País, idade, nome e técnico vêm da ficha pública do bo3.gg. O que falta lá está em circuit-facts.json, com a fonte de cada um.
//  3. Ninguém entra sem país, ninguém joga em dois clubes, e menor de idade dá lugar a um jovem fictício: o jogo não dá nota a menor.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CIRCUIT_CLUBS } from '../src/v3/data/circuitClubs.ts';
import { REAL_CLUBS } from '../src/v3/data/realTeams.ts';
import facts from './circuit-facts.json' with { type: 'json' };
import { peopleFinder } from './v3-people.mts';
import type { Stats } from './v3-people.mts';

const OUT = 'src/v3/data/circuit.json', YEAR = 2026;
const dir = process.argv[2] ?? 'src/data';
const stats = JSON.parse(readFileSync(resolve(dir, 'player-stats-2026.json'), 'utf8')) as Stats;
const find = peopleFinder(stats);

const list = [...readFileSync(resolve(dir, 'global_2026_12_07.md'), 'utf8').matchAll(/^\| *(\d+) *\| *(\d+) *\| (.*?) *\| (.*?) *\|/gm)]
  .map(([, rank, points, name, roster]) => ({ rank: Number(rank), points: Number(points), name: name.trim(), roster: roster.split(', ').map((n) => n.trim()) }));

/** Titular menor de idade: quem joga no lugar dele, inventado. */
const YOUNG = facts.minors as Record<string, [nick: string, country: string]>;
const hand = new Map(facts.players.map((f) => [`${f.club}/${f.nick}`.toLowerCase(), f]));
/** Titular que mudou de time depois da lista, com a fonte no arquivo. */
const swaps = new Map(facts.swaps.map((s) => [`${s.club}/${s.out}`.toLowerCase(), s.in]));

/** Técnico que mudou depois da ficha do bo3.gg. Nulo: o clube está sem. */
const NEW_COACHES: Record<string, { nick: string | null } | undefined> = facts.coaches;
/** Clube com dois elencos na lista: vale o que ainda joga. */
const rosters: Record<string, number> = facts.rosters;
const inCircuit = new Set(CIRCUIT_CLUBS.map((c) => c.id));
const taken = new Map(REAL_CLUBS.filter((c) => !inCircuit.has(c.id)).flatMap((c) => c.players.filter((p) => p.isStarter).map((p) => [p.nick.toLowerCase(), c.name] as const)));
const out: Record<string, unknown> = {};
const wrong: string[] = [];
for (const club of CIRCUIT_CLUBS) {
  const row = list.find((r) => r.name === club.valve && r.roster.length === 5 && r.rank === (rosters[club.valve] ?? r.rank));
  if (!row) { wrong.push(`${club.valve}: fora da lista da Valve ou sem cinco nomes`); continue; }
  const roster = row.roster.map((n) => swaps.get(`${club.valve}/${n}`.toLowerCase()) ?? n);
  const players = roster.map((nick) => {
    const fact = hand.get(`${club.valve}/${nick}`.toLowerCase()), key = fact?.other ? null : find(nick, club.valve, roster), p = key ? stats.players[key] : undefined;
    const young = YOUNG[nick];
    const age = fact?.born ? YEAR - fact.born : p?.age ?? null;
    if (young) return [young[0], young[1], 18];
    if (age !== null && age < 18) wrong.push(`${club.valve}: ${nick} tem ${age} anos e precisa de um jovem fictício em circuit-facts.json`);
    const country = (fact?.country ?? p?.country ?? '').toUpperCase();
    if (!country) wrong.push(`${club.valve}: sem país para ${nick}`);
    const rival = taken.get(nick.toLowerCase());
    if (rival && !fact?.namesake) wrong.push(`${club.valve}: ${nick} já joga na ${rival}`);
    taken.set(nick.toLowerCase(), club.valve);
    return [fact?.shown ?? nick, country, age, fact?.name ?? p?.name ?? null, key];
  });
  const coach = NEW_COACHES[club.valve] ? NEW_COACHES[club.valve]!.nick : Object.values(stats.teams).find((t) => t.name.toLowerCase() === club.valve.toLowerCase())?.coaches?.[0]?.nick;
  out[club.id] = { vrs: [row.rank, row.points], ...(coach ? { coach } : {}), players };
}
if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
const rows = Object.entries(out).sort(([, a], [, b]) => (a as { vrs: number[] }).vrs[0] - (b as { vrs: number[] }).vrs[0]);
writeFileSync(OUT, `{\n${rows.map(([id, row]) => `  ${JSON.stringify(id)}: ${JSON.stringify(row)}`).join(',\n')}\n}\n`);
console.log(`${rows.length} clubes em ${OUT}`);
