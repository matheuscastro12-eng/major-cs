// O circuito dos academies: quem joga onde, a liga de cada região, o mata-mata e o mundial. Roda sozinho, uma rodada por semana.
import { ACADEMY_SIZE, kidAt, LEAVES_AT, originOf } from '../../../data/academies.ts';
import type { AcademyProspect, RealClub, RegionId } from '../../../data/realTeams.ts';
import { SEASON_WEEKS } from '../../../data/tournaments.ts';
import { makeRng } from '../../../../engine/rng.ts';
import { hashSeed } from '../../career.ts';
import { getPersonalityTraits } from '../depth/scouting.ts';
import { PLAYING } from '../growth.ts';
import { absWeek, ageGrowthFactor, changeOverall, clubById, drawKey, mean, rngFor, winProbability } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import type { AcademyGroup, AcademyRow, AcademyTie, AcademyTitle, AcademyWorld } from './types.ts';

export const REGIONS: RegionId[] = ['BR/SA', 'EU', 'CIS', 'NA', 'ASIA'];
const GROUP_MAX = 10;

// ─── Calendário ──────────────────────────────────────────────────────────────

export type AcademyPhase = { kind: 'LIGA'; split: 1 | 2; round: number } | { kind: 'SEMI' | 'FINAL'; split: 1 | 2 } | { kind: 'MUNDIAL'; round: 0 | 1 | 2 } | { kind: 'FERIAS' };
export const ROUNDS = 9;
/** Dois turnos de nove rodadas com mata-mata, o mundial e uma semana de folga. */
export function phaseOf(week: number): AcademyPhase {
  const split = week <= 11 ? 1 : 2, at = split === 1 ? week : week - 11;
  if (at <= ROUNDS) return { kind: 'LIGA', split, round: at - 1 };
  if (at === ROUNDS + 1) return { kind: 'SEMI', split };
  if (at === ROUNDS + 2) return { kind: 'FINAL', split };
  return week < SEASON_WEEKS ? { kind: 'MUNDIAL', round: (week - 23) as 0 | 1 | 2 } : { kind: 'FERIAS' };
}

// ─── Garotos dos rivais ──────────────────────────────────────────────────────

const seasonOf = (abs: number) => Math.ceil(abs / SEASON_WEEKS);
const FIRST: [number, number] = [0, 1];
export const slotOf = (world: AcademyWorld, clubId: string, slot: number): [gen: number, since: number] => world.slots[clubId]?.[slot] ?? FIRST;
export function setSlot(world: AcademyWorld, clubId: string, slot: number, now: [number, number]): AcademyWorld {
  const slots = Array.from({ length: ACADEMY_SIZE }, (_, i) => (i === slot ? now : slotOf(world, clubId, i)));
  return { ...world, slots: { ...world.slots, [clubId]: slots } };
}
/** A vaga passa para outro garoto, que chega nesta semana. */
export const nextKid = (world: AcademyWorld, clubId: string, slot: number, abs: number): AcademyWorld => setSlot(world, clubId, slot, [slotOf(world, clubId, slot)[0] + 1, abs]);

/** O ritmo de quem só treina e joga no academy, por semana: o mesmo do profissional da idade dele. */
export const paceOf = (p: Pick<AcademyProspect, 'id' | 'age'>): number => PLAYING * ageGrowthFactor(p.age) * (0.7 + getPersonalityTraits(p.id).workEthic / 170);

/** Quanto um garoto de rival já subiu. Sai do tempo de casa: nada disso precisa ser guardado. */
function risen(kid: AcademyProspect, since: number, abs: number): number {
  const head = (hashSeed(`${kid.id}-fase`) % 100) / 100;
  return Math.min(kid.potential - kid.overall, Math.floor(Math.max(0, abs - since) * paceOf(kid) + head));
}
/** Nível de cada vaga de um academy rival nesta semana. */
export function kidLevel(world: AcademyWorld, club: RealClub, slot: number, abs: number): number {
  const [gen, since] = slotOf(world, club.id, slot), kid = kidAt(club, slot, gen);
  return kid.overall + risen(kid, since, abs);
}
/** O garoto como ele está hoje, com os atributos que acompanharam. */
export function rivalKid(world: AcademyWorld, club: RealClub, slot: number, abs: number): AcademyProspect {
  const [gen, since] = slotOf(world, club.id, slot), kid = kidAt(club, slot, gen), rng = makeRng(hashSeed(`${kid.id}-subiu`));
  let now: AcademyProspect = { ...kid, attributes: [...kid.attributes], form: [...kid.form], stats: { ...kid.stats }, age: kid.age + seasonOf(abs) - seasonOf(since) };
  for (let i = risen(kid, since, abs); i > 0; i--) now = { ...now, ...changeOverall(now, 1, rng) };
  return now;
}
export const rivalFive = (world: AcademyWorld, club: RealClub, abs: number): AcademyProspect[] => Array.from({ length: ACADEMY_SIZE }, (_, slot) => rivalKid(world, club, slot, abs));

// ─── Força e placar ──────────────────────────────────────────────────────────

/** Os cinco que o técnico do academy escala: um por função, depois os melhores. */
export function coachFive(kids: readonly AcademyProspect[]): AcademyProspect[] {
  const best = [...kids].sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
  const byRole = best.filter((p, i) => best.findIndex((x) => x.role === p.role) === i);
  return [...byRole, ...best.filter((p) => !byRole.includes(p))].slice(0, ACADEMY_SIZE);
}

/** Força de cada academy na semana. O nosso vem de fora: quem escala é a pessoa. */
export type Strength = (clubId: string) => number;
export function strengths(state: FmCareerState, world: AcademyWorld, abs: number, ours: number): Strength {
  const known = new Map<string, number>([[state.userClubId, ours]]);
  return (clubId) => {
    let value = known.get(clubId);
    if (value === undefined) {
      const club = clubById(state, clubId);
      value = club ? mean(Array.from({ length: ACADEMY_SIZE }, (_, slot) => kidLevel(world, club, slot, abs))) : 60;
      known.set(clubId, value);
    }
    return value;
  };
}

/** Um mapa: quem fez 13 e quantos o outro fez. */
function playMap(rng: () => number, gap: number): [number, number] {
  const p = winProbability(gap), won = rng() < p;
  const loser = Math.max(2, Math.min(11, Math.round(10 - Math.abs(p - 0.5) * (won === p > 0.5 ? 9 : 1) - rng() * 5)));
  return won ? [13, loser] : [loser, 13];
}
function playSeries(rng: () => number, a: string, b: string, gap: number): AcademyTie {
  let sa = 0, sb = 0;
  while (sa < 2 && sb < 2) { if (playMap(rng, gap)[0] === 13) sa++; else sb++; }
  return { a, b, sa, sb };
}
export const winnerOf = ({ a, b, sa, sb }: AcademyTie): string => (sa > sb ? a : b);
export const loserIn = (tie: AcademyTie): string => (winnerOf(tie) === tie.a ? tie.b : tie.a);

// ─── Liga ────────────────────────────────────────────────────────────────────

/** Divisões de até dez, pela ordem do ranking. */
function drawGroups(clubs: readonly RealClub[]): AcademyGroup[] {
  return REGIONS.flatMap((region) => {
    const ids = clubs.filter((c) => c.region === region).sort((a, b) => a.vrsRank - b.vrsRank).map((c) => c.id);
    const count = Math.max(1, Math.ceil(ids.length / GROUP_MAX));
    return Array.from({ length: count }, (_, div): AcademyGroup => ({
      region, div, rows: ids.slice(Math.round((div * ids.length) / count), Math.round(((div + 1) * ids.length) / count)).map((id): AcademyRow => [id, 0, 0, 0]),
    }));
  });
}
export const standings = (g: AcademyGroup): AcademyRow[] => [...g.rows].sort((a, b) => b[1] - a[1] || a[2] - b[2] || b[3] - a[3] || (a[0] < b[0] ? -1 : 1));

/** Turno novo: sobem dois e caem dois de cada divisão, e a conta zera. */
function nextSplit(groups: readonly AcademyGroup[]): AcademyGroup[] {
  return groups.map((g) => {
    const above = groups.find((x) => x.region === g.region && x.div === g.div - 1), below = groups.find((x) => x.region === g.region && x.div === g.div + 1);
    const mine = standings(g).map((r) => r[0]);
    const kept = mine.slice(above ? 2 : 0, below ? -2 : undefined);
    const ids = [...(above ? standings(above).slice(-2).map((r) => r[0]) : []), ...kept, ...(below ? standings(below).slice(0, 2).map((r) => r[0]) : [])];
    return { region: g.region, div: g.div, rows: ids.map((id): AcademyRow => [id, 0, 0, 0]) };
  });
}

/** Os pares da rodada. Com número ímpar, um folga; divisão pequena joga de novo, com o mando trocado. */
export function pairsOf(rows: readonly AcademyRow[], round: number): [string, string][] {
  const ids: (string | null)[] = rows.map((r) => r[0]);
  if (ids.length % 2) ids.push(null);
  const n = ids.length, turn = round % (n - 1), flip = Math.floor(round / (n - 1)) % 2 === 1;
  const ring = [ids[0], ...ids.slice(1).map((_, i, rest) => rest[(i + turn) % rest.length])];
  return Array.from({ length: n / 2 }, (_, i) => [ring[i], ring[n - 1 - i]] as const).flatMap(([a, b], i) => (a && b ? [(i + turn + Number(flip)) % 2 ? [b, a] as [string, string] : [a, b] as [string, string]] : []));
}
export const groupOf = (world: AcademyWorld, clubId: string): AcademyGroup | undefined => world.groups.find((g) => g.rows.some((r) => r[0] === clubId));

const cupPairs = (teams: readonly string[], ties: readonly AcademyTie[], round: number): [string, string][] => {
  const alive = round === 0 ? [0, 7, 3, 4, 1, 6, 2, 5].map((i) => teams[i]) : ties.slice(round === 1 ? 0 : 4, round === 1 ? 4 : 6).map(winnerOf);
  return Array.from({ length: Math.floor(alive.length / 2) }, (_, i) => [alive[i * 2], alive[i * 2 + 1]]);
};

/** O nosso próximo jogo, ou null quando a semana é de folga ou já caímos. `home`: a escolha do mapa é nossa. */
export function pairingOf(world: AcademyWorld, clubId: string, week: number): { foe: string; home: boolean; phase: AcademyPhase } | null {
  const phase = phaseOf(week), g = groupOf(world, clubId);
  let pairs: [string, string][] = [];
  if (phase.kind === 'LIGA' && g) pairs = pairsOf(g.rows, phase.round);
  if (phase.kind === 'SEMI' && g) pairs = semis(g);
  if (phase.kind === 'FINAL' && g?.po) pairs = [[winnerOf(g.po[0]), winnerOf(g.po[1])]];
  if (phase.kind === 'MUNDIAL' && world.cup) pairs = cupPairs(world.cup.teams, world.cup.ties, phase.round);
  const pair = pairs.find((p) => p.includes(clubId));
  return pair ? { foe: pair[0] === clubId ? pair[1] : pair[0], home: pair[0] === clubId, phase } : null;
}
const semis = (g: AcademyGroup): [string, string][] => { const t = standings(g).slice(0, 4).map((r) => r[0]); return t.length < 4 ? [] : [[t[0], t[3]], [t[1], t[2]]]; };

/** Campeão de cada primeira divisão, e o vice das três maiores. */
function cupField(groups: readonly AcademyGroup[]): string[] {
  const finals = REGIONS.flatMap((region) => { const f = groups.find((g) => g.region === region && g.div === 0)?.po?.[2]; return f ? [{ region, f }] : []; });
  const seconds = finals.filter(({ region }) => region === 'EU' || region === 'CIS' || region === 'BR/SA').map(({ f }) => loserIn(f));
  return [...finals.map(({ f }) => winnerOf(f)), ...seconds];
}

/**
 * Joga a semana inteira. `userMap` decide o mapa do nosso jogo, com a preparação dele somada em `edge`.
 * Tudo sai da semente da carreira, da semana e do confronto.
 */
export function playAcademyWeek(state: FmCareerState, world: AcademyWorld, abs: number, power: Strength, edge = 0): { world: AcademyWorld; ours: AcademyTie | null; titles: AcademyTitle[] } {
  const week = ((abs - 1) % SEASON_WEEKS) + 1, season = seasonOf(abs), phase = phaseOf(week), me = state.userClubId;
  const rng = (a: string, b: string) => makeRng(hashSeed(`${drawKey(state)}-academy-${abs}-${a}-${b}`));
  const gap = (a: string, b: string) => power(a) - power(b) + (a === me ? edge : b === me ? -edge : 0);
  const series = ([a, b]: [string, string]) => playSeries(rng(a, b), a, b, gap(a, b));
  let ours: AcademyTie | null = null, next = world;
  const titles: AcademyTitle[] = [];
  const mine = (ties: AcademyTie[]) => { ours = ties.find((x) => x.a === me || x.b === me) ?? ours; return ties; };
  if (phase.kind === 'LIGA') {
    const fresh = phase.round === 0 && world.groups.some((g) => g.po || g.rows.some((r) => r[1] + r[2])) ? nextSplit(world.groups) : world.groups;
    let last: AcademyTie[] = [];
    const groups = fresh.map((g) => {
      const ties = mine(pairsOf(g.rows, phase.round).map(([a, b]) => { const [sa, sb] = playMap(rng(a, b), gap(a, b)); return { a, b, sa, sb }; }));
      if (g.rows.some((r) => r[0] === me)) last = ties;
      const add = new Map(ties.flatMap(({ a, b, sa, sb }) => [[a, sa - sb], [b, sb - sa]] as const));
      return { region: g.region, div: g.div, rows: g.rows.map((r): AcademyRow => { const d = add.get(r[0]); return d === undefined ? r : [r[0], r[1] + Number(d > 0), r[2] + Number(d < 0), r[3] + d]; }) };
    });
    next = { ...world, groups, last };
    delete next.cup;
  } else if (phase.kind === 'SEMI') {
    next = { ...world, groups: world.groups.map((g) => { const pairs = semis(g); return pairs.length ? { ...g, po: mine(pairs.map(series)) } : g; }) };
  } else if (phase.kind === 'FINAL') {
    const groups = world.groups.map((g) => {
      if (!g.po || g.po.length > 2) return g;
      const [final] = mine([series([winnerOf(g.po[0]), winnerOf(g.po[1])])]);
      if (g.div === 0 || final.a === me || final.b === me) titles.push({ season, split: phase.split, region: g.region, clubId: winnerOf(final) });
      return { ...g, po: [...g.po, final] };
    });
    const teams = phase.split === 2 ? cupField(groups) : [];
    next = { ...world, groups, ...(teams.length === 8 && { cup: { teams, ties: [] } }) };
  } else if (phase.kind === 'MUNDIAL' && world.cup) {
    const ties = [...world.cup.ties, ...mine(cupPairs(world.cup.teams, world.cup.ties, phase.round).map(series))];
    if (phase.round === 2 && ties[6]) titles.push({ season, split: 3, clubId: winnerOf(ties[6]) });
    next = { ...world, cup: { ...world.cup, ties } };
  }
  return { world: titles.length ? { ...next, titles: [...titles, ...next.titles].slice(0, 24) } : next, ours, titles };
}

/** Virada da temporada: quem fez vinte anos deixa o academy do rival, e outro garoto chega. */
export function turnKids(state: FmCareerState, world: AcademyWorld, abs: number): AcademyWorld {
  let next = world;
  for (const club of state.clubs) {
    if (club.id === state.userClubId) continue;
    for (let slot = 0; slot < ACADEMY_SIZE; slot++) {
      const [gen, since] = slotOf(next, club.id, slot), kid = kidAt(club, slot, gen);
      if (!kid.name && kid.age + seasonOf(abs) - seasonOf(since) >= LEAVES_AT) next = nextKid(next, club.id, slot, abs);
    }
  }
  return next;
}

/** O circuito de quem abre a carreira agora. Save que chega no meio do turno encontra a tabela já andando. */
export function createWorld(state: FmCareerState): AcademyWorld {
  let world: AcademyWorld = { slots: {}, groups: drawGroups(state.clubs), last: [], titles: [], stars: [] };
  const now = absWeek(state), first = now - state.week + (state.week <= 11 ? 1 : 12);
  const own = clubById(state, state.userClubId)!;
  // Numa carreira antiga, os garotos dos rivais têm a idade de hoje, e não a de temporadas atrás.
  if (state.season > 1) world = { ...world, slots: Object.fromEntries(state.clubs.map((c) => [c.id, Array.from({ length: ACADEMY_SIZE }, (): [number, number] => [0, first])])) };
  for (let abs = first; abs < now; abs++) world = playAcademyWeek(state, world, abs, strengths(state, world, abs, mean(Array.from({ length: ACADEMY_SIZE }, (_, i) => kidLevel(world, own, i, abs))))).world;
  return world;
}

/** Quem já saiu do academy do rival, por outro caminho: a vaga dele não pode ter o mesmo garoto. */
export function takenKids(state: FmCareerState): Set<string> {
  return new Set([...state.clubs.flatMap((c) => c.players), ...state.freeAgents, ...state.academy].map((p) => p.id).filter((id) => originOf(id)));
}
export const weekRng = (state: FmCareerState, topic: string) => rngFor(state, `academy-${topic}`);
