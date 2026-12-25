// Overall, função, números e perfil dos jogadores reais da v3, a partir da estatística pública do bo3.gg.
// Uso: node scripts/v3-ratings.mts [pasta com player-stats-2026.json e player-attrs-2026.json]
//
// A régua, na ordem:
//  1. O rating em evento tier S/A manda. O resto conta menos e com desconto, maior para quem quase não joga contra a elite.
//  2. Amostra pequena, ou feita em outro time, puxa para o nível do time no ranking oficial da Valve.
//  3. O time anda metade da distância entre a média dele e o que a posição nesse ranking pede.
//  4. A curva vira overall. O capitão ganha o que o placar não mostra, e nome consagrado tem piso.
// O resto do circuito (circuit.json) usa a mesma régua, sem piso de elite: a base da lista chega a 60.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CIRCUIT_CLUBS } from '../src/v3/data/circuitClubs.ts';
import { CIRCUIT, FORMER_CLUBS, FREE_AGENTS, PLAYER_ROLES, REAL_CLUBS, VRS_2026_12_07 } from '../src/v3/data/realTeams.ts';
import type { PlayerRole } from '../src/v3/types.ts';
import type { Person, Stats } from './v3-people.mts';

const OUT = 'src/v3/data/playerRatings.json';
const dir = process.argv[2] ?? 'src/data';
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

interface Base { id: string; nick: string; role: string; aim: number; igl?: number }
interface Row { o: number; r: PlayerRole; s?: number[]; h?: number[]; d?: number[]; w: [number, PlayerRole] }

const stats = read(resolve(dir, 'player-stats-2026.json')) as Stats;
const attrs = read(resolve(dir, 'player-attrs-2026.json')) as Record<string, { a: Record<string, number>; h: Record<string, number> }>;
const bo3 = read('src/data/bo3-2026.json') as { id: string; team: string; honors?: string; players: Base[] }[];
let before: Record<string, Row> = {};
try { before = read(OUT); } catch { /* primeira geração */ }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);

const baseOf = new Map(bo3.flatMap((t) => t.players.map((p) => [p.nick.toLowerCase(), { p, t }] as const)));
const keyByBo3 = new Map(Object.entries(stats.players).filter(([, p]) => p.bo3).map(([k, p]) => [`bo3_${p.bo3}`, k]));
const keyByNick = new Map<string, string>();
for (const [k, p] of Object.entries(stats.players)) {
  const nick = p.nick.toLowerCase(), old = keyByNick.get(nick);
  if (!old || (p.s?.rounds ?? 0) > (stats.players[old].s?.rounds ?? 0)) keyByNick.set(nick, k);
}
const keyOf = (nick: string) => keyByBo3.get(baseOf.get(nick.toLowerCase())?.p.id ?? '') ?? keyByNick.get(nick.toLowerCase());

/** Média de nota que um time nesta posição do ranking da Valve costuma ter (ajuste sobre 111 times da lista de 07/12/2026). */
const expected = (rank: number) => 6.786 - 0.423 * Math.log(rank + 4);
/** Time que trocou de nome depois do arquivo de elencos: é o nome novo que está na estatística. */
const RENAMED: Record<string, string> = { Sharks: 'DENDELE' };

function adjusted(p: Person | undefined, prior: number, sameTeam: boolean): number | null {
  const s = p?.s;
  if (!s || s.rounds < 100) return null;
  const top = Math.min(p.t1?.rounds ?? 0, s.rounds), rest = s.rounds - top;
  const topSum = (p.t1?.rating ?? 0) * top;
  const discount = 0.55 + 0.55 * (1 - top / s.rounds);
  const restRating = rest ? (s.rating * s.rounds - topSum) / rest - discount : 0;
  const pull = sameTeam ? 150 : 500;
  return (topSum + restRating * rest * 0.6 + prior * pull) / (top + rest * 0.6 + pull);
}

const CURVE = [[4.2, 62], [4.8, 68.5], [5.1, 73], [5.4, 77.5], [5.7, 82], [6, 86.3], [6.2, 88.8], [6.45, 92], [6.85, 96.4], [7.2, 97]];
function curve(x: number): number {
  const i = CURVE.findIndex(([at]) => x <= at);
  if (i <= 0) return i ? 97 : 62;
  const [[a, y], [b, z]] = [CURVE[i - 1], CURVE[i]];
  return y + ((z - y) * (x - a)) / (b - a);
}
/** O que o capitão entrega fora do placar. Quem já mata muito ganha menos. */
const iglBonus = (overall: number) => clamp(4.5 - 0.35 * (overall - 72), 1, 5);
/** Suporte de verdade fica 0,30 de rating atrás de quem abre round, pelo papel que faz: metade volta. */
const SUPPORT_BONUS = 2;

/** Quanto o jogador já faz de cada função, pelos rounds de verdade. */
function roleScores(nick: string, p: Person | undefined, curated: PlayerRole | null): Record<PlayerRole, number> {
  const base = baseOf.get(nick.toLowerCase())?.p, r = p?.roles ?? {}, is = (role: string, v: number) => (p?.role === role ? v : 0);
  return {
    IGL: (base?.role === 'IGL' || curated === 'IGL' ? 1.6 : 0) + is('IGL', 1.2) + Math.max(0, (base?.igl ?? 0) - 70) * 0.03,
    AWP: 3 * (r.awp ?? 0) + is('AWP', 1) + (p?.s && p.s.hsk < 0.42 ? 0.6 : 0) + (!p && curated === 'AWP' ? 1 : 0),
    ENTRY: 2.2 * (r.tEntry ?? 0) + is('Entry', 0.5) + 6 * (p?.s?.fkpr ?? 0.1),
    LURKER: 2.2 * (r.tLurk ?? 0) + is('Lurker', 0.5),
    ANCHOR: 1.2 * (r.ctAnchor ?? 0) + (r.tTrade ?? 0) + is('Support', 0.5),
  };
}
const orders = (list: PlayerRole[]): PlayerRole[][] => (list.length < 2 ? [list] : list.flatMap((r) => orders(list.filter((x) => x !== r)).map((o) => [r, ...o])));
const ORDERS = orders(PLAYER_ROLES);
const assign = (scores: Record<PlayerRole, number>[]) =>
  ORDERS.map((o) => ({ o, v: o.reduce((s, r, i) => s + scores[i][r], 0) })).reduce((a, b) => (b.v > a.v ? b : a)).o;

const round = (v: number, at = 2) => Math.round(v * 10 ** at) / 10 ** at;
/** Rating na escala da HLTV, ADR, KAST e impacto. */
function numbers(p: Person | undefined, level: number | null): number[] | undefined {
  if (!p?.s || level == null || p.s.rounds < 300) return undefined;
  const elite = p.t1 && p.t1.rounds >= 500 ? p.t1 : null, kpr = elite?.kpr ?? p.s.kpr * 0.95;
  const rating = 0.95 + (level - 5.15) * 0.229;
  const kast = p.smp && p.smp.rounds >= 400 ? (100 * p.smp.kast) / p.smp.rounds : 68 + (rating - 0.95) * 24;
  return [round(rating), round(elite?.adr ?? p.s.adr * 0.94, 1), Math.round(kast), round(2.13 * kpr + 0.42 * p.s.apr - 0.41)];
}
/** Primeira kill, kill de troca e dano de granada, a cada mil rounds. É daqui que sai o jeito de jogar do time (teamStyle.ts). */
const habits = ({ fkpr, tkpr, utilpr }: NonNullable<Person['s']>) => [fkpr, tkpr, utilpr].map((v) => Math.round(v * 1000));

// ─── Perfil: Aim, Reflexo, Posic., Utilitário, Clutch, Comunic., Liderança, Consist., Mental ───
function shapeOf(key: string | undefined, role: PlayerRole): number[] | null {
  const x = key ? attrs[key] : undefined;
  if (!x) return null;
  const { a, h } = x, m = (...v: number[]) => mean(v);
  const raw = [
    m(a.aim, a.spray, a.tap, role === 'AWP' ? a.awp : a.crosshair), m(a.reflexes, a.reaction, a.aimMovement, a.preAim),
    m(a.positioning, a.anticipation, a.offAngles, a.gameSense), m(a.coordination, a.teamwork), m(a.clutch, a.composure),
    m(a.communication, a.communication, a.teamwork), m(a.leadership, a.leadership, a.vision), m(a.consistency, a.concentration),
    m(a.decisions, a.discipline, a.adaptability, h.temperament),
  ];
  const own = mean(raw);
  return raw.map((v) => v - own);
}

const out: Record<string, Row> = {};
const shapes: { id: string; role: PlayerRole; raw: number[]; scene: boolean }[] = [];
const valveName = new Map(CIRCUIT_CLUBS.map((c) => [c.id, c.valve.toLowerCase()]));
/** Entre quem não tem número nenhum, dois pontos para cima ou para baixo: cinco iguais não são um time. */
const spread = (id: string) => ([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % 5) - 2;
for (const club of REAL_CLUBS) {
  const scene = CIRCUIT[club.id];
  const starters = club.players.filter((p) => p.isStarter);
  const team = scene ? undefined : bo3.find((t) => t.players.some((p) => p.nick === starters[0].nick) && t.players.some((p) => p.nick === starters[1].nick));
  const prior = expected(VRS_2026_12_07[club.id][0]);
  const rows = starters.map((p) => {
    const key = scene ? scene.players.find(([nick]) => nick === p.nick)?.[4] ?? undefined : keyOf(p.nick), real = key ? stats.players[key] : undefined;
    const now = stats.teams[String(real?.team)]?.name;
    const sameTeam = scene ? now?.toLowerCase() === valveName.get(club.id) : !team || now === team.team || now === RENAMED[team.team];
    return { p, key, real, level: adjusted(real, prior, sameTeam) };
  });
  const known = rows.flatMap((r) => (r.level == null ? [] : [r.level]));
  const shift = known.length >= 3 ? (prior - mean(known)) / 2 : 0;
  const roles = assign(rows.map((r) => roleScores(r.p.nick, r.real, team || scene ? null : (before[r.p.id]?.w[1] ?? r.p.role))));
  rows.forEach(({ p, key, real, level }, i) => {
    const was = before[p.id]?.w ?? [p.overall, p.role];
    const role = roles[i];
    // Sem estatística: meio caminho entre o nível do time e a nota que ele já tinha.
    let overall = level == null ? (scene ? curve(prior) - 1 + spread(p.id) : (curve(prior) - 1 + was[0]) / 2) : curve(level + shift);
    if (role === 'IGL') overall += iglBonus(overall);
    else if (level != null && real!.role === 'Support') overall += SUPPORT_BONUS;
    const elite = real?.t1?.rounds ?? 0, fame = baseOf.get(p.nick.toLowerCase())?.p.aim;
    // Quem já provou contra a elite não despenca por uma fase ruim. Quem está subindo não é segurado pela fama antiga.
    if (level != null && fame && elite >= 1000 && elite / real!.s!.rounds >= 0.7) overall = Math.max(overall, 0.7 * overall + 0.3 * fame);
    // Titular de time forte não é amador: ninguém fica mais de nove pontos abaixo do que a posição do clube pede.
    overall = Math.max(overall, curve(prior) - 9);
    // Número alto só contra time pequeno não faz craque: quem quase não enfrentou a elite passa no máximo oito pontos.
    if (level != null && elite < 300) overall = Math.min(overall, curve(prior) + 8);
    const raw = shapeOf(key, role);
    if (raw) shapes.push({ id: p.id, role, raw, scene: !!scene });
    const o = clamp(Math.round(overall), scene ? 60 : 66, 96);
    const line = numbers(real, level);
    out[p.id] = { o, r: role, s: line, ...(line && { h: habits(real!.s!) }), w: scene ? [o, role] : was };
  });
}
// O perfil é a diferença para quem faz a mesma função: soma zero, para não mudar a força.
for (const role of PLAYER_ROLES) {
  const same = shapes.filter((s) => s.role === role), elite = same.filter((s) => !s.scene), usual = same[0].raw.map((_, k) => mean(elite.map((s) => s.raw[k])));
  for (const { id, raw } of same) {
    const d = raw.map((v, k) => clamp((v - usual[k]) * 1.5, -6, 6)), off = mean(d);
    out[id].d = d.map((v) => Math.round(v - off));
  }
}
// Agentes livres: a nota é curada, a função sai dos rounds quando a amostra é clara.
for (const p of FREE_AGENTS) {
  const was = before[p.id]?.w;
  if (was) out[p.id] = { o: p.overall, r: p.role, w: was };
}
// Quem jogava em clube que saiu do jogo fica com a última nota: ela ainda vale para carta e save antigos.
for (const p of FORMER_CLUBS.flatMap((c) => c.players)) if (before[p.id]) out[p.id] = before[p.id];

const lines = Object.keys(out).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(out[id])}`);
writeFileSync(OUT, `{\n${lines.join(',\n')}\n}\n`);
console.log(`${lines.length} jogadores em ${OUT}`);
