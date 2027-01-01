// A jogada que o técnico desenha: o que dá para desenhar, o que a impede de existir e o que ela tem de bom e de ruim, medido
// no mapa. O editor, a ficha da semana e a partida perguntam aqui; a da casa passa pela mesma régua e sai com zero.
import { MAP_LANES, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { isOwnPlay, PLAY_ROLES, playSpots, playsOf } from '../data/plays.ts';
import type { Play, PlayKind, PlayNade } from '../data/plays.ts';
import type { MapId, PlayerRole, Side, UtilityId } from '../types.ts';
import { findPath, laneMetres, zoneOf } from './liveMatch.ts';

// ─── Limites ─────────────────────────────────────────────────────────────────

/** Jogadas do técnico por mapa e por lado: mais que isto nenhum time ensaia. */
export const OWN_LIMIT = 4;
export const NAME_SIZE = { min: 2, max: 32 } as const;
/** Lugares num caminho, contando o de espera. */
export const WAY_LIMIT = 8;
/** Granadas na jogada, na mão de um homem, e o que cada uma custa. Uma de cada tipo por homem, como ele compra. */
export const NADE_LIMIT = { play: 10, man: 4 } as const;
export const NADE_PRICE: Record<UtilityId, number> = { smoke: 300, flash: 200, molotov: 400, he: 300 };
export const NADE_KINDS: readonly UtilityId[] = ['smoke', 'flash', 'molotov', 'he'];
/** O que sobra para granada, por homem, numa compra cheia comum: rifle e colete levam o resto. */
const NADE_BUDGET = 700;
export const SIDE_KINDS: Record<Side, readonly PlayKind[]> = { TR: ['EXEC', 'SPLIT', 'RUSH', 'FAKE', 'DEFAULT'], CT: ['HOLD', 'STACK', 'RETAKE', 'PUSH'] };

type Shape = Pick<Play, 'side' | 'kind' | 'star'>;
/** Toda jogada mira um bomb, menos as que seguram ou abrem o mapa inteiro. */
export const needsSite = (kind: PlayKind): boolean => kind !== 'DEFAULT' && kind !== 'HOLD';
/** Quem tem caminho além do lugar de espera. O default fecha pela leitura do IGL, e de CT só anda quem avança: é o que o time faz em campo. */
export const walks = ({ side, kind, star }: Shape, role: PlayerRole): boolean => (side === 'TR' ? kind !== 'DEFAULT' : kind === 'PUSH' && role === star);
/** Em que hora a granada pode sair: na largada, na porta, ou onde o técnico quiser. */
export const hoursOf = ({ side, kind }: Pick<Play, 'side' | 'kind'>): readonly ('early' | 'door')[] =>
  (side === 'TR' ? (kind === 'DEFAULT' ? ['early'] : ['early', 'door']) : kind === 'PUSH' ? ['early'] : ['door']);
export const siteSpot = (mapId: MapId, site: 'A' | 'B'): string => MAP_UNIT_POSITIONS[mapId][site === 'A' ? 'siteA' : 'siteB'];

// ─── Chão ────────────────────────────────────────────────────────────────────

const doors = new Map<MapId, Map<string, string[]>>();
/** Aonde dá para ir a pé deste lugar sem passar por outro. */
export function nextSpots(mapId: MapId, at: string): readonly string[] {
  let graph = doors.get(mapId);
  if (!graph) {
    graph = new Map(playSpots(mapId).map((id) => [id, []]));
    for (const [a, b] of MAP_LANES[mapId]) for (const [x, y] of [[a, b], [b, a]]) graph.set(x, [...(graph.get(x) ?? []), y]);
    doors.set(mapId, graph);
  }
  return graph.get(at) ?? [];
}
/** Metros a pé por estes lugares, na ordem. */
export function wayMetres(mapId: MapId, stops: readonly string[]): number {
  let metres = 0;
  for (let i = 1; i < stops.length; i++) {
    let at = stops[i - 1];
    for (const next of findPath(mapId, at, stops[i])) {
      metres += laneMetres(mapId, at, next);
      at = next;
    }
  }
  return metres;
}
/** O mesmo caminho com todos os lugares por onde ele passa: as da casa às vezes pulam um. */
export const everyStop = (mapId: MapId, stops: readonly string[]): string[] =>
  stops.slice(1).reduce((way, to) => [...way, ...findPath(mapId, way[way.length - 1], to)], stops.slice(0, 1));

const halves = new Map<string, string[]>();
/** Onde dá para pôr alguém antes de a jogada sair: a metade do mapa que é do lado dele, e onde uma jogada do lado já põe gente. O TR não espera dentro do bomb. */
export function sideSpots(mapId: MapId, side: Side): string[] {
  const key = `${mapId} ${side}`;
  const known = halves.get(key);
  if (known) return known;
  const { siteA, siteB } = MAP_UNIT_POSITIONS[mapId];
  const never = ['TSpawn', 'CTSpawn', ...(side === 'TR' ? [siteA, siteB] : [])];
  const used = new Set(playsOf(mapId, side).flatMap((p) => Object.values(p.men).map(([first]) => first)));
  const list = playSpots(mapId).filter((id) => used.has(id)
    || (!never.includes(id) && (wayMetres(mapId, ['TSpawn', id]) < wayMetres(mapId, ['CTSpawn', id])) === (side === 'TR')));
  halves.set(key, list);
  return list;
}

// ─── Rascunho ────────────────────────────────────────────────────────────────

/** Uma jogada em branco: ninguém no mapa ainda. */
export const blankPlay = (mapId: MapId, side: Side): Play => ({
  id: '', mapId, side, kind: side === 'TR' ? 'EXEC' : 'HOLD', site: side === 'TR' ? 'A' : null, star: side === 'TR' ? 'ENTRY' : 'AWP', tempo: 'mid', name: '',
  men: { IGL: [], AWP: [], ENTRY: [], LURKER: [], ANCHOR: [] }, nades: [],
});

/** O rascunho dentro do que o tipo dele permite: bomb, caminhos e hora das granadas. */
export function fitPlay(drawn: Play): Play {
  // De CT, quem avança é o homem da jogada.
  const runner = drawn.kind === 'PUSH' && drawn.men[drawn.star].length < 2 ? PLAY_ROLES.find((role) => drawn.men[role].length > 1) : undefined;
  const play = runner ? { ...drawn, star: runner } : drawn;
  const hours = hoursOf(play);
  const rest = { ...play };
  delete rest.throws;
  return {
    ...rest, site: needsSite(play.kind) ? play.site ?? 'A' : null,
    men: Object.fromEntries(PLAY_ROLES.map((role) => [role, walks(play, role) ? everyStop(play.mapId, play.men[role]) : play.men[role].slice(0, 1)])) as Play['men'],
    nades: play.nades.map(({ early, ...nade }): PlayNade => (hours.length > 1 ? (early ? { ...nade, early } : nade) : hours[0] === 'early' ? { ...nade, early: true } : nade)),
  };
}

const join = (list: readonly string[]) => list.join('>');
const nadeKey = ({ by, kind, at, early }: PlayNade) => `${by} ${kind} ${at} ${early ?? ''}`;
/** Quanto de uma jogada muda para a outra, de 0 a 1: metade é onde cada um espera, metade por onde anda; o resto são granadas e hora. */
export function changeOf(a: Play, b: Play): number {
  if (a.mapId !== b.mapId || a.side !== b.side) return 1;
  const men = PLAY_ROLES.reduce((sum, role) => {
    const [x, y] = [a, b].map((p) => everyStop(p.mapId, p.men[role]));
    return sum + (x[0] !== y[0] ? 0.07 : 0) + (join(x.slice(1)) !== join(y.slice(1)) ? 0.07 : 0);
  }, 0);
  const [mine, theirs] = [a, b].map((p) => p.nades.map(nadeKey));
  const all = new Set([...mine, ...theirs]);
  const nades = all.size ? [...all].filter((k) => !mine.includes(k) || !theirs.includes(k)).length / all.size : 0;
  return Math.min(1, men + nades * 0.2 + (a.kind !== b.kind ? 0.1 : 0) + (a.site !== b.site ? 0.3 : 0) + (a.tempo !== b.tempo ? 0.05 : 0) + (a.star !== b.star ? 0.05 : 0));
}

/** Até quanto de diferença o outro time ainda vê a mesma jogada. */
const SAME_IDEA = 0.3;
const twins = new WeakMap<Play, WeakMap<Play, boolean>>();
/** Cópia com um retoque não é novidade para quem está do outro lado. Só entra em jogo quando uma das duas é do técnico. */
export function sameIdea(a: Play | undefined, b: Play | undefined): boolean {
  if (!a || !b) return false;
  if (a === b || a.id === b.id) return true;
  if (!isOwnPlay(a.id) && !isOwnPlay(b.id)) return false;
  const known = twins.get(a) ?? new WeakMap<Play, boolean>();
  twins.set(a, known);
  let same = known.get(b);
  if (same === undefined) known.set(b, (same = changeOf(a, b) < SAME_IDEA));
  return same;
}

// ─── Análise ─────────────────────────────────────────────────────────────────

/**
 * O que o assistente vê no desenho. Impede: NAME, SPOT (alguém sem lugar), START (lugar que não é do lado), HOP (sem ligação a pé),
 * LONG, NADES (demais, repetida ou de quem não a tem), OUT (granada que ninguém consegue pôr ali), NO_ENTRY, NO_BAIT, NO_PUSH.
 * Custa: o resto. Vale: TOGETHER, TWO_DOORS, COVERED, SMOKED.
 */
export type IssueId = 'NAME' | 'SPOT' | 'START' | 'HOP' | 'LONG' | 'NADES' | 'OUT' | 'NO_ENTRY' | 'NO_BAIT' | 'NO_PUSH'
  | 'FEW' | 'NO_C4' | 'NO_ENTRY_MAN' | 'APART' | 'SOLO' | 'ALONE' | 'ONE_DOOR' | 'BARE' | 'NO_SMOKE' | 'BLIND' | 'SELF_FIRE' | 'DETOUR' | 'FAR_POST' | 'BUNCHED' | 'OPEN' | 'THIN' | 'SLOW_BACK' | 'COSTLY'
  | 'TOGETHER' | 'TWO_DOORS' | 'COVERED' | 'SMOKED';
export interface Issue {
  id: IssueId;
  /** Pontos no round que o defeito custa. Zero: só aviso, ou o que ela tem de bom. */
  pp: number;
  tone: 'block' | 'warn' | 'good';
  role?: PlayerRole;
  site?: 'A' | 'B';
  /** Homens, segundos, metros ou dólares, conforme o aviso. */
  n?: number;
  /** Lugares citados, e a granada pelo número na lista. */
  from?: string;
  to?: string;
  nade?: number;
}
export interface PlayStudy {
  issues: Issue[];
  /** O que o desenho tira do round, de -6 a 0. A da casa vale zero, e nenhuma vale mais. */
  pp: number;
  blocked: boolean;
  /** Metros e segundos de cada um, do lugar de espera ao fim, e se ele termina dentro do bomb. */
  men: Record<PlayerRole, { metres: number; sec: number; setup: number; enters: boolean }>;
  /** Segundos entre o primeiro e o último a chegar ao bomb. null sem entrada. */
  gap: number | null;
  /** O que cada um gasta de granada. */
  cost: Record<PlayerRole, number>;
}

/** Metros por segundo de quem corre, os mesmos da engine. */
const RUN_MPS = 5.4;
const FLOOR_PP = -6;
/** Segundos sem ninguém por perto em que quem entra não é vingado; o vão entre o primeiro e o último que já parte a entrada, e o que a desfaz. */
const SWAP_SEC = 8;
const GAP_SEC = { long: 20, broken: 28 };
/** Metros até o companheiro mais perto em que um homem fora do bomb está por conta própria. Dois assim as da casa também têm. */
const LONELY_M = 60;
const LONELY_MEN = 2;
/** Quanto o caminho pode ser maior do que o direto; quanto o time demora até o lugar de espera; até onde um bomb tem dono; e quantos o stack põe perto do dele. */
const DETOUR = 1.7;
const POST_SEC = 26;
const COVER_M = 40;
const STACK = { men: 3, metres: 62 };
const RETAKE = { men: 2, metres: 55 };

/** O que não deixa a jogada existir. */
function blocks(play: Play): Issue[] {
  const { mapId, side, kind, site, men, nades, name } = play;
  const out: Issue[] = [];
  const add = (id: IssueId, more: Partial<Issue> = {}) => out.push({ id, pp: 0, tone: 'block', ...more });
  const size = [...name.trim()].length;
  if (size < NAME_SIZE.min || size > NAME_SIZE.max) add('NAME');
  const starts = sideSpots(mapId, side);
  for (const role of PLAY_ROLES) {
    const way = men[role];
    if (!way.length) { add('SPOT', { role }); continue; }
    if (!starts.includes(way[0])) add('START', { role, from: way[0] });
    way.slice(1).forEach((to, i) => { if (!nextSpots(mapId, way[i]).includes(to)) add('HOP', { role, from: way[i], to }); });
    if (way.length > WAY_LIMIT) add('LONG', { role, n: WAY_LIMIT });
  }
  const twice = (n: PlayNade, i: number) => nades.findIndex((x) => x.by === n.by && x.kind === n.kind) !== i;
  if (nades.length > NADE_LIMIT.play) add('NADES', { n: NADE_LIMIT.play });
  nades.forEach((n, i) => { if (twice(n, i) || !playSpots(mapId).includes(n.at) || nades.filter((x) => x.by === n.by).length > NADE_LIMIT.man) add('NADES', { nade: i, role: n.by, n: NADE_LIMIT.man }); });
  play.throws?.forEach((line, i) => { if (!line && nades[i]) add('OUT', { nade: i, role: nades[i].by, to: nades[i].at }); });
  if (PLAY_ROLES.some((role) => !men[role].length)) return out;
  const goal = site && siteSpot(mapId, site);
  if (side === 'TR' && goal) {
    const inside = PLAY_ROLES.filter((role) => men[role].length > 1 && men[role][men[role].length - 1] === goal);
    if (!inside.length) add('NO_ENTRY', { site: site! });
    else if (kind === 'FAKE' && PLAY_ROLES.every((role) => role === 'ANCHOR' || inside.includes(role))) add('NO_BAIT', { site: site! });
  }
  if (kind === 'PUSH' && men[play.star].length < 2) add('NO_PUSH', { role: play.star });
  return out;
}

/** Tudo o que o assistente mede numa jogada, na ordem em que importa. */
export function studyPlay(play: Play): PlayStudy {
  const { mapId, side, kind, site, men, nades } = play;
  const goal = site && siteSpot(mapId, site);
  const issues = blocks(play);
  const add = (id: IssueId, pp: number, more: Partial<Issue> = {}, tone: Issue['tone'] = 'warn') => issues.push({ id, pp, tone, ...more });
  const base = side === 'TR' ? 'TSpawn' : 'CTSpawn';
  const sec = (metres: number) => Math.round((metres / RUN_MPS) * 10) / 10;
  const read = Object.fromEntries(PLAY_ROLES.map((role) => {
    const way = men[role], metres = wayMetres(mapId, way);
    return [role, { metres: Math.round(metres), sec: sec(metres), setup: way.length ? sec(wayMetres(mapId, [base, way[0]])) : 0, enters: side === 'TR' && way.length > 1 && way[way.length - 1] === goal }];
  })) as PlayStudy['men'];
  const cost = Object.fromEntries(PLAY_ROLES.map((role) => [role, nades.filter((n) => n.by === role).reduce((sum, n) => sum + NADE_PRICE[n.kind], 0)])) as PlayStudy['cost'];
  const placed = PLAY_ROLES.filter((role) => men[role].length);
  const far = (a: string, b: string) => wayMetres(mapId, [a, b]);
  const end = (role: PlayerRole) => men[role][men[role].length - 1];
  const inside = placed.filter((role) => read[role].enters);
  let gap: number | null = null;
  if (placed.length === PLAY_ROLES.length) {
    if (side === 'TR' && goal && inside.length) {
      const times = inside.map((role) => read[role].sec);
      gap = Math.round((Math.max(...times) - Math.min(...times)) * 10) / 10;
      if (inside.length < 3) add('FEW', inside.length === 2 ? -2 : -4, { n: inside.length, site: site! });
      if (!read.ANCHOR.enters) add('NO_C4', -1.5, { role: 'ANCHOR', site: site! });
      if (!read.ENTRY.enters) add('NO_ENTRY_MAN', -1, { role: 'ENTRY' });
      if (gap > GAP_SEC.long) add('APART', gap > GAP_SEC.broken ? -2.5 : -1, { n: Math.round(gap) });
      const solo = inside.filter((role) => inside.length > 1 && Math.min(...inside.filter((r) => r !== role).map((r) => Math.abs(read[r].sec - read[role].sec))) > SWAP_SEC);
      // Um que chega depois é lurk; do segundo em diante a entrada virou fila de duelos.
      solo.forEach((role, i) => add('SOLO', i ? -1.5 : 0, { role, n: Math.round(Math.min(...inside.filter((r) => r !== role).map((r) => Math.abs(read[r].sec - read[role].sec)))) }));
      if (inside.length > 2 && gap <= 5) add('TOGETHER', 0, { n: inside.length }, 'good');
      const doorsUsed = new Set(inside.map((role) => men[role][men[role].length - 2])).size;
      if (kind === 'SPLIT' && doorsUsed < 2) {
        // Duas portas ou, no mapa em que a última é uma só, dois lugares de saída.
        if (new Set(inside.map((role) => men[role][0])).size < 2) add('ONE_DOOR', -1.5, { site: site! });
      } else if (doorsUsed > 1) add('TWO_DOORS', 0, { n: doorsUsed }, 'good');
      for (const role of inside) if (read[role].metres > far(men[role][0], goal) * DETOUR) add('DETOUR', -0.8, { role, n: read[role].metres - Math.round(far(men[role][0], goal)) });
      if (nades.some((n) => n.kind === 'smoke' && n.at === goal && !n.spot)) add('BLIND', -1.5, { site: site! });
    }
    if (side === 'TR') {
      const lonely = placed.filter((role) => !read[role].enters && Math.min(...placed.filter((r) => r !== role).map((r) => far(end(role), end(r)))) > LONELY_M);
      lonely.forEach((role, i) => add('ALONE', i < LONELY_MEN ? 0 : -1, { role, to: end(role) }));
      if (kind === 'DEFAULT' && new Set(placed.map((role) => zoneOf(mapId, men[role][0]))).size < 2) add('BUNCHED', -2);
      if (nades.length < 2) add('BARE', nades.length ? -1.5 : -3, { n: nades.length });
      else if (!nades.some((n) => n.kind === 'smoke')) add('NO_SMOKE', -1);
      else if (goal && nades.filter((n) => n.kind === 'smoke' && (n.at !== goal || n.spot) && !n.early).length > 1) add('SMOKED', 0, { n: nades.filter((n) => n.kind === 'smoke' && !n.early).length, site: site! }, 'good');
    } else {
      const spots = placed.map((role) => men[role][0]);
      const near = (bomb: 'A' | 'B', metres: number) => spots.filter((spot) => far(spot, siteSpot(mapId, bomb)) <= metres).length;
      const open = (['A', 'B'] as const).filter((bomb) => !near(bomb, COVER_M));
      for (const bomb of open) if (kind !== 'RETAKE' || bomb !== site) add('OPEN', -2, { site: bomb });
      if (!open.length) add('COVERED', 0, {}, 'good');
      if (kind === 'STACK' && near(site!, STACK.metres) < STACK.men) add('THIN', -2, { site: site!, n: near(site!, STACK.metres) });
      if (kind === 'RETAKE' && near(site!, RETAKE.metres) < RETAKE.men) add('SLOW_BACK', -2, { site: site!, n: near(site!, RETAKE.metres) });
      if (nades.length < 2) add('BARE', nades.length ? -0.7 : -1.5, { n: nades.length });
    }
    for (const role of placed) if (read[role].setup > POST_SEC) add('FAR_POST', -1, { role, n: Math.round(read[role].setup) });
    // O fogo da largada do ataque apaga antes de eles saírem.
    nades.forEach((n, i) => { if (n.kind === 'molotov' && !n.spot && !(side === 'TR' && n.early) && placed.some((role) => men[role].slice(side === 'TR' ? 1 : 0).includes(n.at))) add('SELF_FIRE', -1.5, { nade: i, to: n.at }); });
    for (const role of PLAY_ROLES) if (cost[role] > NADE_BUDGET) add('COSTLY', -0.3, { role, n: cost[role] });
  }
  const pp = Math.max(FLOOR_PP, Math.round(issues.reduce((sum, i) => sum + i.pp, 0) * 10) / 10);
  const order = { block: 0, warn: 1, good: 2 };
  return { issues: issues.sort((a, b) => order[a.tone] - order[b.tone] || a.pp - b.pp), pp, blocked: issues.some((i) => i.tone === 'block'), men: read, gap, cost };
}

const priced = new WeakMap<Play, number>();
/** O que o desenho custa em pontos no round. A da casa é a régua: zero. */
export function designPp(play: Play): number {
  if (!isOwnPlay(play.id)) return 0;
  let pp = priced.get(play);
  if (pp === undefined) priced.set(play, (pp = studyPlay(play).pp));
  return pp;
}

/** Cinco números de verdade: o resto do desenho confia neles. */
const isSpot = (spot: unknown): boolean => spot === undefined || (Array.isArray(spot) && spot.length === 5 && spot.every(Number.isFinite));

/** Uma jogada vinda do save ainda cabe neste mapa? O nome e o alcance de uma granada não a derrubam. */
export function isSoundPlay(play: unknown): play is Play {
  const p = play as Partial<Play> | null;
  if (!p || !isOwnPlay(p.id) || typeof p.name !== 'string' || !p.mapId || !MAP_LANES[p.mapId] || !p.men || !Array.isArray(p.nades)) return false;
  if ((p.side !== 'TR' && p.side !== 'CT') || !SIDE_KINDS[p.side].includes(p.kind!) || !PLAY_ROLES.includes(p.star!) || (needsSite(p.kind!) ? p.site !== 'A' && p.site !== 'B' : p.site !== null)) return false;
  const spots = playSpots(p.mapId);
  return PLAY_ROLES.every((role) => Array.isArray(p.men![role]) && p.men![role].length > 0 && p.men![role].every((at) => spots.includes(at))) && p.nades.every((n) => PLAY_ROLES.includes(n.by) && NADE_KINDS.includes(n.kind) && spots.includes(n.at) && isSpot(n.spot));
}
