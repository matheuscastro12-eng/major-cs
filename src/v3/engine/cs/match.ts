// A ponte entre a partida e a engine. A partida (liveMatch.ts) decide rota, hora e economia por callout; aqui isso vira
// ponto no chão, espera e granada para cada jogador, e o que a engine viveu volta como posição, dano e abate.
import { weightedIndex } from '../../../engine/rng.ts';
import { MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import type { LethalNade, LiveMatchState, LiveUnit, Side, UtilityId } from '../../types.ts';
import { callInForce, isBait, isFooled, isSent } from '../calls.ts';
import { callPose } from '../callPlays.ts';
import { guideNow } from '../guide.ts';
import { craftOf } from '../plays.ts';
import { tradeChance } from '../roleplay.ts';
import { guardedByCt, guardedByTr, throwTime } from '../tactics/demoPlaybooks.ts';
import { BARE, exposed, share } from './brain.ts';
import { dropC4, note } from './combat.ts';
import { DemoLog } from './demo.ts';
import { EXPOSED } from './ground.ts';
import type { Landing, LineUp } from './ground.ts';
import { reaches } from './nades.ts';
import { tickSim } from './sim.ts';
import { between, createSim, DOOR_POST, KEPT, quiet, roll, TICK } from './state.ts';
import type { Ask, Bot, Report, Sim, Stage, Toss } from './state.ts';

/** Passo da partida com a engine: três passos dela. */
export const ENGINE_STEP = 0.1;
const TICKS = Math.round(ENGINE_STEP / TICK);

/** O que a partida empresta à engine a cada passo. */
export interface MatchHooks {
  /** Habilidade deste instante, em pontos: carta, forma, humor, plano, entrosamento. `foe` é quem ele enfrenta. */
  sharpness(unit: LiveUnit, foe: LiveUnit | null): number;
  kill(killer: LiveUnit, victim: LiveUnit, headshot: boolean, throughSmoke: boolean, assist: LiveUnit | null, flash: boolean, nade?: LethalNade): void;
  /** Já procura briga, ou ainda se guarda para a hora marcada? */
  bold(unit: LiveUnit): boolean;
  /** Joga com o pacote: se ficar sozinho, procura companhia. Quem faz o lurk ou cumpre uma ordem, não. */
  packs(unit: LiveUnit): boolean;
  /** A C4 caída foi pega. */
  pickup(unit: LiveUnit): void;
}

const newLog = (m: LiveMatchState, { record }: Stage) => new DemoLog(m.units.map((u) => u.side), m.units.map((u) => u.weapon), typeof record === 'number' ? record : undefined);
const siteName = (m: LiveMatchState, site: 'A' | 'B') => MAP_UNIT_POSITIONS[m.mapId][site === 'A' ? 'siteA' : 'siteB'];
const destination = (u: LiveUnit) => u.route[u.route.length - 1] ?? u.targetLandmark;

// ─── Começo do round ─────────────────────────────────────────────────────────

/** Célula do corredor em que a partida diz que ele está. */
function cellOnRoute(st: Stage, u: LiveUnit): number {
  const w = st.world;
  const field = w.field(w.anchor(u.targetLandmark));
  let node = w.nodeOf[w.anchor(u.originLandmark)];
  const left = field[node] * (1 - u.progress);
  for (let k = 0; k < 900 && field[node] > left; k++) {
    const next = w.onward(field, node);
    if (next === node) break;
    node = next;
  }
  return w.nodeCell[node];
}

/** Sorteio fixo do round, de 0 a 1, para o que se decide antes de ele começar. */
const fate = (seed: number, k: number): number => {
  const t = Math.imul(seed ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
};

/** Metade da compra cheia do TR leva a segunda flash no lugar da HE: é o que as demos mostram. */
function pouch(u: LiveUnit, seed: number, i: number): UtilityId[] {
  const full = u.side === 'TR' && u.utilities.length > 3;
  return full && fate(seed, 100 + i) < 0.75 ? u.utilities.map((k) => (k === 'he' ? 'flash' : k)) : [...u.utilities];
}

/** Parte das fumaças do TR sai no começo; o resto fica para a execução. */
const EARLY_SMOKE = 0.4;

/** Põe os dez no mapa. No começo do round, cada um no seu lugar do spawn; no meio dele, onde a partida os deixou. */
export function openRound(m: LiveMatchState, st: Stage, seed: number, tapper: (u: LiveUnit) => number): Sim {
  const w = st.world;
  const free: Record<Side, number[]> = { TR: [...st.ground.spawns('TR')], CT: [...st.ground.spawns('CT')] };
  const taken: number[] = [];
  const s = createSim(w, seed, m.units.map((u, i) => {
    const spawn = u.side === 'TR' ? 'TSpawn' : 'CTSpawn';
    const home = u.originLandmark === spawn && (u.progress === 0 || u.targetLandmark === spawn);
    let cell: number;
    if (home) {
      const cells = free[u.side];
      cell = cells.splice(Math.floor(fate(seed, i) * cells.length), 1)[0] ?? w.anchor(spawn);
    } else {
      const at = cellOnRoute(st, u);
      const spots = u.progress < 1 ? [] : st.ground.spots(u.targetLandmark, u.side).map((p) => p.cell);
      cell = [...spots, at].find((c) => taken.every((o) => w.gap(o, c) > 1.4)) ?? at;
    }
    taken.push(cell);
    const ahead = w.nodeCell[w.onward(w.field(w.anchor(destination(u))), w.nodeOf[cell])];
    const nades = pouch(u, seed, i);
    const ripe = nades.map((kind, k) => {
      const r = fate(seed, 200 + i * 8 + k);
      if (kind !== 'smoke' || u.side === 'CT') return throwTime(m.mapId, u.side, kind, r);
      return r < EARLY_SMOKE ? throwTime(m.mapId, u.side, kind, r) : KEPT;
    });
    return {
      side: u.side, skill: u.skill, tapper: tapper(u), gun: u.weapon, armor: u.armor, hp: u.hp, nades, ripe, cell,
      yaw: Math.atan2(w.cellX(ahead) - w.cellX(cell), w.cellZ(ahead) - w.cellZ(cell)),
    };
  }), st.record ? newLog(m, st) : null);
  m.units.forEach((u, i) => {
    s.bots[i].alive = u.alive;
    s.bots[i].c4 = u.hasC4;
  });
  // Os arremessos das demos que este round vai ter: cada um sai na proporção em que os profissionais o fazem.
  for (const side of ['TR', 'CT'] as const) {
    const all = st.ground.throws(side);
    s.book[side] = all.flatMap((t, k) => (fate(seed, 1000 + k * 2 + (side === 'CT' ? 1 : 0)) < t.share * BOOK_BOOST ? [k] : []));
  }
  if (m.c4State === 'planted' && m.c4Site) {
    const [cell] = st.ground.plants(siteName(m, m.c4Site));
    s.bomb = { ...w.at(cell), cell, planted: true };
  }
  return s;
}

// ─── Um passo ────────────────────────────────────────────────────────────────

/** Leva a engine um passo da partida adiante. `waiting` são os que a partida mandou parar. */
export function stepEngine(m: LiveMatchState, s: Sim, st: Stage, waiting: ReadonlySet<LiveUnit>, hooks: MatchHooks): void {
  s.over = m.roundPhase === 'ended';
  if (st.record && !s.log) resumeLog(m, s, st);
  if (s.asks.length) hand(s, st);
  m.units.forEach((u, i) => {
    const b = s.bots[i];
    if (b.alive && !u.alive) return fall(s, b, m.c4State === 'exploded');
    if (!b.alive) return;
    // Conta cara: refaz a cada segundo, e a toda hora para quem está na briga.
    if (b.foe >= 0 || (s.tick / TICKS + i) % 10 < 1) b.skill = hooks.sharpness(u, b.foe >= 0 ? m.units[b.foe] : null);
    b.c4 = u.hasC4;
    b.bold = hooks.bold(u);
    b.help = tradeChance(u.attributes, 0.7);
    if (!s.over) order(m, s, st, u, b, waiting.has(u), hooks);
  });
  if (!s.over) scoop(m, s, st);
  const report: Report = {
    damage: (by, to, amount) => {
      m.units[by].stats.damage += amount;
      m.units[to].hp = Math.max(0, m.units[to].hp - amount);
    },
    kill: (by, to, headshot, smoke, assist, flash, nade) => {
      if (m.units[to].alive) hooks.kill(m.units[by], m.units[to], headshot, smoke, assist >= 0 ? m.units[assist] : null, flash, nade);
    },
    shot: (by, at) => {
      if (at < 0) return;
      m.activeTracers = [...m.activeTracers.slice(-3), [by, at]];
      m.tracerTimerSec = 0.35;
    },
  };
  for (let k = 0; k < TICKS; k++) tickSim(st, s, report);
  writeBack(m, s, st, hooks);
}

/** Registro que nasce no meio do round (partida salva, ou pulada até aqui): começa contando o que já está no chão. */
function resumeLog(m: LiveMatchState, s: Sim, st: Stage): void {
  s.log = newLog(m, st);
  s.frames = s.events = 0;
  for (const [kind, list] of [['smoke', s.smokes], ['molotov', s.fires]] as const) {
    for (const c of list) note(s, { k: 'pop', t: c.born, id: c.id, kind, x: c.x, y: c.y, z: c.z, ends: c.ends });
  }
  if (s.bomb) note(s, { k: s.bomb.planted ? 'planted' : 'drop', t: s.t, by: -1, x: s.bomb.x, y: s.bomb.y, z: s.bomb.z });
}

/** Caiu fora da troca de tiro: no momento-chave da carreira solo ou na explosão da C4. */
function fall(s: Sim, b: Bot, blown: boolean): void {
  b.alive = false;
  b.hp = 0;
  b.vx = b.vz = 0;
  dropC4(s, b);
  // Na explosão o corpo é jogado para longe dela.
  const { bomb } = s;
  const away = blown && bomb ? Math.atan2(b.x - bomb.x, b.z - bomb.z) : b.yaw;
  note(s, { k: 'kill', t: s.t, by: -1, to: b.i, gun: b.gun, headshot: false, dx: Math.sin(away), dz: Math.cos(away) });
}

// ─── Ordens ──────────────────────────────────────────────────────────────────

function order(m: LiveMatchState, s: Sim, st: Stage, u: LiveUnit, b: Bot, wait: boolean, hooks: MatchHooks): void {
  const w = st.world;
  const { ground } = st;
  const execute = m.roundPhase === 'execute';
  const planted = m.c4State === 'planted';
  // A C4 no chão e o defuse mandam no destino; no resto do tempo, a rota da partida.
  if (planted && m.defuserId === u.id && s.bomb) {
    if (b.post !== 'defuse') send(s, b, 'defuse', w.anchor(w.landmarkOf(s.bomb.cell)), s.bomb.cell);
    b.task = 'defuse';
    b.via = [];
    b.wait = false;
    b.rush = true;
    return;
  }
  if (b.task === 'fetch') {
    if (s.bomb && !s.bomb.planted) return;
    b.task = 'hold';
    b.post = '';
  }
  const end = destination(u);
  const site = siteName(m, m.targetSite);
  const planting = u.hasC4 && execute && end === site;
  const door = s.asks.length ? doorSpot(m, s, st, b) : -1;
  const friend = door < 0 && !planting ? company(m, s, st, u, b, hooks) : null;
  if (door >= 0) {
    if (b.post !== DOOR_POST || b.goal !== door) {
      const near = w.landmarkOf(door);
      b.task = 'hold';
      send(s, b, DOOR_POST, w.anchor(near), door);
      const spots = ground.spots(near, b.side);
      b.watch = share(s, b, spots.length ? spots.reduce((a, p) => (w.gap(p.cell, door) < w.gap(a.cell, door) ? p : a)).watch : []);
    }
    b.via = [];
    b.road = '';
    b.toss = null;
  } else if (friend) {
    const near = w.anchor(w.landmarkOf(friend.cell));
    if (b.post !== JOIN_POST || b.mark !== near) send(s, b, JOIN_POST, near, near);
    b.task = 'hold';
    b.via = [];
    b.road = '';
  } else {
    const want = `${end}${planting ? '+C4' : planted ? '+bomba' : execute ? '+exec' : ''}`;
    if (b.post !== want) {
      if (b.task === 'hold' && !planting && b.post.split('+')[0] === end && !(planted && b.side === 'TR' && onTop(s, st, b.goal))) b.post = want;
      else {
        b.task = planting ? 'plant' : 'hold';
        const goal = planting ? pickFrom(s, ground.plants(end)) : chooseSpot(s, st, b, end);
        send(s, b, want, w.anchor(end), goal);
        b.watch = share(s, b, ground.spots(end, b.side).find((p) => p.cell === goal)?.watch ?? []);
      }
    }
    passBy(st, u, b);
  }
  const duty = guideNow(m, u);
  const held = b.wait;
  b.wait = door >= 0 ? b.arrived : wait;
  // Execução, retomada e troca são correndo; o resto do round respeita o barulho.
  // Troca de bomb por chamada é no shift até o CT perceber; quem faz barulho corre, e quem acreditou nele também.
  const pose = duty ? null : callPose(m, u);
  const quiet = (m.hushed === true && u.side === 'TR' && !isBait(m, u)) || pose === 'QUIET';
  b.rush = u.fleeing !== undefined || (execute && u.side === 'TR' && !quiet) || (planted && u.side === 'CT' && m.retakeAtC4Sec === null) || (u.side === 'CT' && !b.arrived && (m.ctRotated || isFooled(m, u) || isSent(m, u)));
  // A orientação do técnico para este jogador passa na frente do ritmo do time.
  b.still = duty === 'SEGURA' || pose === 'STILL';
  if (duty) b.rush = duty !== 'SEGURA';
  if (pose === 'STILL' && !m.ctRotated) b.rush = false;
  // Sozinho ele não compra a briga: atira, some e volta para perto de alguém.
  if (friend) b.bold = b.wait = false;
  if (pose === 'PUSH') b.brave = Math.max(b.brave, s.t + 1);
  if (duty && duty !== 'SEGURA') b.brave = Math.max(b.brave, s.t + 1);
  if (!duty && u.side === 'CT' && execute && !planted && alone(m, s, st, b)) b.wait = true;
  if (!duty && u.side === 'TR' && execute && s.t < s.pack.TR && !b.toss && b.foe < 0 && w.distance(w.field(w.anchor(site)), b.cell) < 30) b.wait = true;
  // Solta a espera, e cada um arranca no seu tempo.
  if (held && !b.wait && b.mode === 'hold') b.until = Math.max(b.until, s.t + between(s, 0, craftOf(m, u.side).start));
  // Na saída todo mundo corre, para passar antes de o outro lado ter tempo de olhar.
  const late = planted ? m.c4TimerSec < LATE_SEC : execute ? m.roundClockSec < LATE_SEC : s.t < OPENING_SEC;
  b.shy = quiet ? 1 : late ? 0 : u.side === 'CT' && !planted && b.rush ? 0.1 : SHY[planted ? 'postplant' : execute ? 'execute' : 'setup'][u.side];
  if (quiet && !b.sneak) b.gaitUntil = s.t;
  if (door < 0 && u.fleeing === undefined) utility(m, s, st, u, b);
}

/** Parte do caminho que os profissionais fazem no shift em cada momento do round, com a arma na mão, nas demos do Major. */
const SHY: Record<'setup' | 'execute' | 'postplant', Record<Side, number>> = {
  setup: { TR: 0.6, CT: 0.5 }, execute: { TR: 0.27, CT: 0.48 }, postplant: { TR: 0.4, CT: 0.42 },
};
/** Com menos que isto no relógio, ou na bomba, ninguém mais anda no shift. */
const LATE_SEC = 20;
const OPENING_SEC = 10;

/** Destino de quem ficou sozinho e vai ao encontro do companheiro. */
const JOIN_POST = 'junta';
/** Metros até o parceiro em que o TR está sozinho, e em que ele já tem companhia. */
const LONE_M = 18;
const JOINED_M = 10;
/** Até quantos metros a pé ele vai atrás de alguém, e quanto aceita dar de volta a caminho do bomb. */
const JOIN_WALK_M = 55;
const JOIN_DETOUR_M = 30;
/** Segundos em que ele tenta alcançar alguém, e até quando o susto ainda conta. */
const JOIN_SEC = 12;
const SCARE_SEC = 4;
const SCARE_M = 30;

/**
 * O TR que ficou sozinho não espera parado nem compra a briga: vai ao encontro do companheiro mais perto. Vale na execução, se for
 * quase caminho, e a qualquer hora quando alguém do outro lado apareceu perto dele. Devolve quem ele procura.
 */
function company(m: LiveMatchState, s: Sim, st: Stage, u: LiveUnit, b: Bot, hooks: MatchHooks): Bot | null {
  if (b.side !== 'TR' || m.c4State !== 'carried' || b.mode === 'toss' || m.roundClockSec < LATE_SEC || guideNow(m, u) || u.fleeing !== undefined || !hooks.packs(u)) return null;
  const mates = s.bots.filter((o) => o !== b && o.alive && o.side === 'TR');
  if (!mates.length) return null;
  const near = Math.min(...mates.map((o) => Math.hypot(o.x - b.x, o.z - b.z)));
  const on = s.t < (b.joining ?? 0);
  if (near < (on ? JOINED_M : LONE_M)) { b.joining = 0; return null; }
  const w = st.world;
  const scared = s.t - b.hurtAt < SCARE_SEC || !quiet(s, b, SCARE_M, SCARE_SEC);
  if (!on && !scared && m.roundPhase !== 'execute') return null;
  const site = w.field(w.anchor(siteName(m, m.targetSite)));
  const left = w.distance(site, b.cell);
  let friend: Bot | null = null;
  let least = JOIN_WALK_M;
  for (const o of mates) {
    const far = w.distance(w.field(w.anchor(w.landmarkOf(o.cell))), b.cell);
    if (far < least && (on || scared || far + w.distance(site, o.cell) < left + JOIN_DETOUR_M)) [friend, least] = [o, far];
  }
  if (friend && !on) b.joining = s.t + JOIN_SEC;
  return friend;
}

/** Metros de caminho em que alguém já está no bomb, e em que quem vem de fora ainda pode parar. */
const INSIDE_M = 13;
const OUTSIDE_M = 32;

/** O bomb já é do TR e ele chega sozinho: segura a entrada até ter companhia, em vez de entrar para morrer. */
function alone(m: LiveMatchState, s: Sim, st: Stage, b: Bot): boolean {
  const w = st.world;
  const field = w.field(w.anchor(siteName(m, m.targetSite)));
  const far = w.distance(field, b.cell);
  if (far < INSIDE_M || far > OUTSIDE_M) return false;
  const inside = (side: Side) => s.bots.filter((o) => o.alive && o.side === side && w.distance(field, o.cell) < INSIDE_M).length;
  if (inside('CT') > 0 || inside('TR') < 2) return false;
  return !s.bots.some((o) => o !== b && o.alive && o.side === 'CT' && Math.hypot(o.x - b.x, o.z - b.z) < 12);
}

function send(s: Sim, b: Bot, post: string, mark: number, goal: number): void {
  b.post = post;
  b.mark = mark;
  b.goal = goal;
  b.arrived = false;
  b.stepAt = 0;
  b.edge = -1;
  b.peek = null;
  if (b.mode === 'hold' || b.mode === 'pace' || b.mode === 'bomb') b.until = Math.min(b.until, s.t);
}

const pickFrom = <T>(s: Sim, list: T[]): T => list[Math.floor(roll(s) * list.length)];

/** Metros da C4 plantada em que quem a guarda está em cima dela, e o que sobra do peso de um canto desses. */
const ON_TOP_M = 11;
const HUGGING = 0.15;
/** Quem defende a bomba a vigia de longe: em cima dela a primeira granada da retomada pega todos juntos. */
const onTop = (s: Sim, st: Stage, cell: number): boolean => !!s.bomb?.planted && st.world.gap(s.bomb.cell, cell) < ON_TOP_M;

/** Um ponto livre do callout: dois companheiros não seguram o mesmo canto. */
function chooseSpot(s: Sim, st: Stage, b: Bot, landmark: string): number {
  const taken = s.bots.filter((o) => o !== b && o.alive && o.side === b.side).map((o) => o.goal);
  const spots = st.ground.spots(landmark, b.side);
  const free = spots.filter((p) => taken.every((c) => st.world.gap(c, p.cell) > 1.7));
  const list = free.length ? free : spots;
  return list[weightedIndex(() => roll(s), list.map((p) => p.weight * (exposed(st, s, b, p.cell) ? BARE : 1) * (b.side === 'TR' && onTop(s, st, p.cell) ? HUGGING : 1)))].cell;
}

/** Metros de folga para trocar o centro do callout pelo caminho natural. */
const CUT_M = 6;

/** Os pontos do outro lado que o caminho a pé de um lugar a outro atravessa, fora aquele de onde ele sai. */
function guardedOn({ world: w, ground }: Stage, side: Side, from: number, goal: number): Set<string> {
  const field = w.field(goal);
  const guarded = (side === 'TR' ? guardedByCt : guardedByTr)(ground.mapId);
  const here = w.landmarkOf(from);
  const names = new Set<string>();
  for (let node = w.nodeOf[from], k = 0; k < 900; k++) {
    const next = w.onward(field, node);
    if (next === node) break;
    node = next;
    const name = w.landmarkOf(w.nodeCell[node]);
    if (name !== here && guarded.has(name)) names.add(name);
  }
  return names;
}

/** Ir direto à última destas paradas atravessa um ponto do CT que a rota, passando por todas elas, contorna. Só o TR dá essa volta. */
function barred(st: Stage, b: Bot, path: string[], stops: number[]): boolean {
  if (b.side === 'CT') return false;
  const direct = guardedOn(st, b.side, b.cell, stops[stops.length - 1]);
  for (const name of path) direct.delete(name);
  if (!direct.size) return false;
  const around = stops.map((stop, i) => guardedOn(st, b.side, i ? stops[i - 1] : b.cell, stop));
  return [...direct].some((name) => around.every((names) => !names.has(name)));
}

/**
 * Que callouts da rota ainda faltam. Na saída, corta os que o caminho direto já cumpre; depois só risca os que passou.
 * Refazer a conta no caminho faria ele hesitar entre dois corredores. A volta que a rota manda dar por fora de um ponto do
 * CT o corpo também dá: estar mais perto da parada seguinte pelo caminho proibido não é ter passado por esta.
 */
function passBy(st: Stage, u: LiveUnit, b: Bot): void {
  const w = st.world;
  const path = u.progress < 1 ? [u.targetLandmark, ...u.route] : u.route;
  const road = path.join('>');
  const far = (goal: number, c = b.cell) => w.distance(w.field(goal), c);
  if (!b.road.endsWith(road) || !b.road) {
    const cells = path.map((name) => w.anchor(name));
    let skip = 0;
    let chain = cells.length ? far(cells[0]) : 0;
    for (let k = 1; k < cells.length; k++) {
      chain += far(cells[k], cells[k - 1]);
      if (far(cells[k]) >= chain - CUT_M - chain * 0.06 && !barred(st, b, path, cells.slice(0, k + 1))) skip = k;
    }
    // O último trecho vai direto para o ponto, que fica em volta do callout.
    b.via = cells.slice(skip, -1);
    b.stepAt = 0;
  }
  b.road = road;
  while (b.via.length) {
    const [at, next = b.mark] = b.via;
    if (far(at) >= 4 && (far(next) >= far(next, at) + 1 || barred(st, b, path, [at, next]))) break;
    b.via = b.via.slice(1);
  }
}

// ─── C4 caída ────────────────────────────────────────────────────────────────

/** Alguém do TR vai buscar a C4 que ficou no chão. */
function scoop(m: LiveMatchState, s: Sim, st: Stage): void {
  if (!s.bomb || s.bomb.planted) return;
  const w = st.world;
  const { bomb } = s;
  const team = s.bots.filter((b) => b.alive && b.side === 'TR');
  if (!team.length || team.some((b) => b.task === 'fetch')) return;
  const field = w.reach(bomb.cell);
  const far = (b: Bot) => field[w.nodeOf[b.cell]];
  const next = team.filter((b) => b.foe < 0).sort((a, b) => far(a) - far(b))[0];
  if (!next) return;
  send(s, next, 'fetch', w.anchor(w.landmarkOf(bomb.cell)), bomb.cell);
  next.task = 'fetch';
  next.via = [];
  next.wait = false;
  next.rush = m.roundPhase === 'execute';
}

// ─── Utilitário ──────────────────────────────────────────────────────────────

const toss = (s: Sim, kind: UtilityId, x: number, y: number, z: number, seconds: number): Toss =>
  ({ kind, x, y, z, by: s.t + seconds, yaw: 0, pitch: 0, speed: 0, at: s.t });

/** Esta porta já tem fumaça: no chão, no ar ou na mão de alguém deste lado. */
const isShut = (s: Sim, side: Side, x: number, z: number): boolean => {
  const near = (px: number, pz: number) => Math.hypot(px - x, pz - z) < 5;
  return s.smokes.some((c) => near(c.x, c.z)) || s.nades.some((n) => n.kind === 'smoke' && near(n.tx, n.tz))
    || s.bots.some(({ alive, side: own, toss: t }) => alive && own === side && t?.kind === 'smoke' && near(t.pro?.px ?? t.x, t.pro?.pz ?? t.z));
};

/** Quanto quem entra espera a fumaça pedida abrir. */
const SMOKE_HOLD_SEC = 3.4;
/** Quanto um arremesso ensaiado pode demorar para sair depois que quem joga chegou ao lugar. */
const PLACED_SEC = 5;

/** Folga, em segundos, de quem sai para o lugar de uma granada com hora marcada. */
const AHEAD_SEC = 2;

/** Até quantos metros a pé alguém vai ao lugar ensaiado de uma granada, em vez de jogar de onde está. */
const PLACE_M = 18;
/** O dono da granada anda mais: já vai para o lugar dela estes segundos antes da saída, de até tantos metros a pé. */
const LEAVE_SEC = 9;
const LEAVE_M = 38;
/** Quanto tempo depois do pedido o dono, interrompido por uma troca de tiro ou por outra granada, ainda volta à da jogada. */
const AGAIN_SEC = 4;

/** Quantas granadas deste tipo ele ainda tem. */
const holds = (b: Bot | undefined, kind: UtilityId): number => (b?.alive ? b.nades.filter((k) => k === kind).length : 0);

/**
 * Cada granada pedida vai para o dono dela ou, sem ele, para quem a tem e está mais perto: primeiro cada um com a própria, e só
 * depois alguém assume a de quem caiu. A ensaiada sai do lugar dela, e o dono já espera nele quando a hora chega. Quem não joga
 * espera as primeiras fumaças abrirem.
 */
function hand(s: Sim, st: Stage): void {
  const w = st.world;
  const walk = (b: Bot, pro: LineUp) => w.reach(pro.cell)[w.nodeOf[b.cell]];
  const own = ({ by = -1, kind }: Ask) => Number(holds(s.bots[by], kind) > 0);
  const away = ({ by = -1, at = 0, pro }: Ask) => (pro && at <= s.t && s.bots[by]?.alive ? walk(s.bots[by], pro) : 0);
  s.asks = [...s.asks].sort((a, b) => own(b) - own(a) || away(a) - away(b)).flatMap((ask) => {
    const { side, kind, landmark, by = -1, at = 0, until = 0, hold = kind === 'smoke' ? SMOKE_HOLD_SEC : 0, pro } = ask;
    const owner = s.bots[by];
    const held = holds(owner, kind);
    if (ask.sent !== undefined) {
      if (held < ask.sent || s.t > until + AGAIN_SEC) return [];
      if (owner.toss || owner.foe >= 0) return [ask];
    }
    if (at > s.t) {
      // Com hora marcada, ele sai a tempo de estar lá com ela na mão.
      if (pro && at < KEPT && held && !owner.toss && owner.foe < 0 && s.t >= at - walk(owner, pro) / RUN_THERE - AHEAD_SEC) {
        owner.toss = { ...toss(s, kind, pro.px, pro.py, pro.pz, KEPT), pro: { ...pro, from: KEPT } };
      }
      return [ask];
    }
    if (held && owner.toss) {
      // Já no lugar dela, é só soltar.
      if (pro && owner.toss.kind === kind && owner.toss.pro?.from === KEPT) {
        const way = walk(owner, pro) / RUN_THERE;
        owner.toss = { ...owner.toss, by: s.t + way + PLACED_SEC, pro };
        if (hold) s.pack[side] = s.t + way + hold;
        return [{ ...ask, sent: held }];
      }
      // Um arremesso que ainda nem achou de onde sair dá a vez ao ensaiado; no meio de outro, o pedido espera por ele.
      if (pro && owner.toss.pro?.until !== KEPT && owner.mode !== 'toss' && walk(owner, pro) <= LEAVE_M) owner.toss = null;
      else if (until + (pro ? AGAIN_SEC : 0) > s.t) return [ask];
    }
    // Sem jogada, quem pede só diz o callout: a fumaça vai para a porta dele. Já fechada, fica para quem a tem escolher outra.
    const to = kind === 'smoke' && !pro ? st.ground.door(side, landmark, (d) => isShut(s, side, d.x, d.z)) : w.at(w.anchor(landmark));
    if (!to) return [];
    const from = pro ?? to;
    const far = (b: Bot) => Math.hypot(b.x - from.x, b.z - from.z);
    // O dono que ficou longe demais do lugar passa a vez a quem está perto dele com a mesma granada.
    const first = owner && !(pro && walk(owner, pro) > LEAVE_M) ? owner : null;
    const free = s.bots.filter((b) => b.alive && b.side === side && !b.toss && b.nades.includes(kind) && (b === owner || !isKept(s, b, kind)))
      .sort((a, b) => Number(b === first) - Number(a === first) || Number(a.c4) - Number(b.c4) || far(a) - far(b))
      .find((b) => pro || kind !== 'smoke' || reaches(st, b, { kind, ...to }));
    if (!free) return until > s.t ? [ask] : [];
    const way = pro ? walk(free, pro) : Infinity;
    const placed = way <= (free === owner ? LEAVE_M : PLACE_M);
    free.toss = pro && placed
      ? { ...toss(s, kind, pro.px, pro.py, pro.pz, way / RUN_THERE + PLACED_SEC), pro }
      : toss(s, kind, to.x, to.y + (kind === 'flash' ? 1.8 : 0), to.z, kind === 'flash' ? 11 : 9);
    if (hold && ask.sent === undefined) s.pack[side] = s.t + hold + (placed ? way / RUN_THERE : 0);
    return placed && free === owner ? [{ ...ask, sent: held }] : [];
  });
}

/**
 * O lugar da granada que este guarda para a largada ou para a porta: é ali, com a arma na mão, que ele espera a hora. A da
 * largada, quando o time está para sair; a da porta, com a execução (ou a retomada) já correndo e ele perto.
 */
function doorSpot(m: LiveMatchState, s: Sim, st: Stage, b: Bot): number {
  // No meio de um arremesso, ou com outra da jogada já na mão, essa vem antes.
  if (b.mode === 'toss' || s.asks.some((o) => o.by === b.i && o.sent !== undefined)) return -1;
  const leaving = m.roundPhase === 'setup' && m.roundClockSec - m.executeAtClockSec < LEAVE_SEC;
  const ask = s.asks.find((o) => o.by === b.i && o.at === KEPT && b.nades.includes(o.kind)
    && (o.early ? leaving : m.roundPhase === (o.pro?.after ? 'postplant' : 'execute')));
  if (!ask?.pro) return -1;
  const { cell } = ask.pro;
  return (b.post === DOOR_POST && b.goal === cell) || st.world.reach(cell)[st.world.nodeOf[b.cell]] <= (ask.early || b.side === 'CT' ? LEAVE_M : PLACE_M) ? cell : -1;
}

/** Esta granada é de um pedido que ainda não saiu: ele não a gasta antes. */
const isKept = (s: Sim, b: Bot, kind: UtilityId): boolean =>
  s.asks.some((ask) => ask.by === b.i && ask.kind === kind) && b.nades.filter((k) => k === kind).length < 2;

/** Quanto se sorteia a mais, porque nem sempre há alguém por perto com a granada certa. */
const BOOK_BOOST = 1.8;
/** Até que segundo se vai longe por um arremesso, e quantos metros a mais ele aceita andar: na abertura e depois. */
const OPENING_BOOK_SEC = 24;
const OPENING_DETOUR_M = 26;
const DETOUR_M = 15;
/** A quantos metros por segundo ele chega lá, e quanto o caminho costuma ser mais longo que a linha reta. */
const RUN_THERE = 5.6;
const WINDING = 1.25;
/** Folga de relógio, em segundos, antes e depois da hora em que os profissionais jogam. */
const SOONER = 4;
const LATER_ON = 2;

/** Aquele lugar, ou o caminho de lá ao posto dele, passa por onde o TR para, e o caminho de agora não. */
function strays(st: Stage, b: Bot, from: number, post: number): boolean {
  const { world: w, ground } = st;
  const at = w.landmarkOf(from);
  const now = guardedOn(st, b.side, b.cell, post).add(w.landmarkOf(b.cell));
  const names = guardedOn(st, b.side, from, post);
  if (guardedByTr(ground.mapId).has(at)) names.add(at);
  return [...names].some((name) => !now.has(name));
}

/** Um arremesso das demos que fica no caminho, na hora certa e com a granada certa no bolso: vai lá e repete. */
function lineUp(m: LiveMatchState, s: Sim, st: Stage, u: LiveUnit, b: Bot): boolean {
  const w = st.world;
  const planted = m.c4State === 'planted';
  const all = st.ground.throws(b.side);
  const posted = b.arrived && !b.wait;
  const post = w.anchor(destination(u));
  const goal = w.field(post);
  let best = -1;
  let far = 0;
  let least = s.t < OPENING_BOOK_SEC ? OPENING_DETOUR_M : DETOUR_M;
  for (const k of s.book[b.side]) {
    const p = all[k];
    if (p.after !== planted || !b.nades.includes(p.kind) || isKept(s, b, p.kind)) continue;
    const way = Math.hypot(p.x - b.x, p.z - b.z) * WINDING;
    const at = s.t + way / RUN_THERE;
    const slack = p.from * 0.06;
    if (!planted && (at < p.from - SOONER - slack || at > p.until + LATER_ON + slack)) continue;
    const extra = posted ? way * 1.6 : way + w.distance(goal, p.cell) - w.distance(goal, b.cell);
    if (extra >= least) continue;
    if (b.wait && st.ground.danger(b.side)[w.data.visOf[p.cell]] >= EXPOSED) continue;
    if (p.kind === 'smoke' ? isShut(s, b.side, p.px, p.pz) : cleared(st, s, b.side, p.px, p.py, p.pz)) continue;
    // O CT a caminho do posto não vai por uma granada que o deixa com o meio do TR entre os dois.
    if (b.side === 'CT' && m.roundPhase === 'setup' && strays(st, b, p.cell, post)) continue;
    [best, least, far] = [k, extra, way];
  }
  if (best < 0) return false;
  const p = all[best];
  // A linha reta engana: outro andar, ou o lado de lá de uma parede.
  const real = w.reach(p.cell)[w.nodeOf[b.cell]];
  if (real > far * 1.4 + 5) return false;
  s.book[b.side] = s.book[b.side].filter((k) => k !== best);
  b.toss = { ...toss(s, p.kind, p.px, p.py, p.pz, Math.max(real / RUN_THERE, p.from - s.t) + 5), pro: p };
  return true;
}

/** Quantas ideias de arremesso se resolve por vez: cada uma voa a granada inteira, e a partida roda no aparelho de quem joga. */
const BORROW_TRIES = 5;
/** Entre quantos metros a granada emprestada cai, e a quantos de um companheiro o fogo não pode abrir. */
const BORROW_M = { min: 9, max: 34 };
const OWN_FIRE_M = 8;
/** Quantos de um lado podem estar de granada na mão ao mesmo tempo. */
const HANDS_BUSY = 3;

/**
 * Sem estar no lugar do profissional, ele joga de onde está e a granada abre onde a deles abre: a smoke na porta que se fecha,
 * o molotov no canto que se limpa. Só na hora em que as demos a jogam, e num ponto que ainda não é do time.
 */
function borrow(m: LiveMatchState, s: Sim, st: Stage, u: LiveUnit, b: Bot, ripe: readonly UtilityId[]): boolean {
  const planted = m.c4State === 'planted';
  const execute = m.roundPhase === 'execute';
  const goal = st.world.at(st.world.anchor(destination(u)));
  const ideas = st.ground.landings(b.side).filter((p) => {
    if ((p.after !== null && p.after !== planted) || !ripe.includes(p.kind)) return false;
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    if (d < BORROW_M.min || d > BORROW_M.max) return false;
    // Na execução só serve o que abre o bomb em que se entra; antes dela, o que os profissionais já jogaram a esta altura.
    if (execute && b.side === 'TR' ? Math.hypot(p.x - goal.x, p.z - goal.z) > DOOR_SITE_M : !planted && (s.t < p.from - SOONER || s.t > p.until + LATE_DOOR_SEC)) return false;
    if (p.kind === 'smoke') return !isShut(s, b.side, p.x, p.z);
    // A execução no outro bomb não é motivo para o CT gastar tudo num corredor vazio.
    if (execute && b.side === 'CT' && !hasNews(s, b.side, p)) return false;
    if (p.kind === 'molotov' && (s.fires.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 5)
      || s.bots.some((o) => o.alive && o.side === b.side && Math.hypot(o.x - p.x, o.z - p.z) < OWN_FIRE_M))) return false;
    return !cleared(st, s, b.side, p.x, p.y, p.z);
  });
  for (let k = 0; k < BORROW_TRIES && ideas.length; k++) {
    // Primeiro o tipo, depois o ponto: a smoke tem muito mais arremesso gravado e tomaria a vez das outras.
    const kind = pickFrom(s, [...new Set(ideas.map((i) => i.kind))]);
    const [p] = ideas.splice(weightedIndex(() => roll(s), ideas.map((i) => (i.kind !== kind ? 0 : i.share * (hasNews(s, b.side, i) ? 3 : 1)))), 1);
    if (!reaches(st, b, p)) continue;
    b.toss = toss(s, p.kind, p.x, p.y, p.z, 4);
    return true;
  }
  return false;
}
const hasNews = (s: Sim, side: Side, p: Landing): boolean => p.kind !== 'smoke' && heardAt(s, side, p.x, p.z);

/** Até quantos metros a porta fechada fica do bomb que o TR vai abrir, e do ponto que o CT vigia. */
const DOOR_SITE_M = 24;
const DOOR_WATCH_M = 9;
/** Quantos segundos depois da hora de costume uma porta ainda se fecha. */
const LATE_DOOR_SEC = 12;

/** O que o time viu ou ouviu há menos destes segundos, e a menos destes metros do ponto, justifica uma granada nele. */
const NEWS_SEC = 6;
const NEWS_M = 12;
/** Um companheiro a menos disto do ponto já é dono dele, e a menos disto, de frente para ele, vê que está vazio. */
const OURS_M = 5;
const CLEARED_M = 22;
/** Metros até o bomb em que o TR já limpa os cantos dele: antes disso a granada acaba antes de alguém entrar. */
const ENTRY_M = 34;

/** O time sabe de alguém vivo por ali. */
const heardAt = (s: Sim, side: Side, x: number, z: number): boolean => s.bots.some((e) => {
  const k = s.know[side][e.i];
  return !!k && e.alive && e.side !== side && s.t - k.t < NEWS_SEC && Math.hypot(k.x - x, k.z - z) < NEWS_M;
});

/** O ponto já é do time: tem um companheiro em cima dele, ou alguém olhando para ele sem ver ninguém. */
function cleared(st: Stage, s: Sim, side: Side, x: number, y: number, z: number): boolean {
  return s.bots.some((o) => {
    if (!o.alive || o.side !== side) return false;
    const [dx, dz] = [x - o.x, z - o.z];
    const d = Math.hypot(dx, dz);
    if (d < OURS_M && Math.abs(y - o.y) < 2.5) return true;
    return d < CLEARED_M && s.t >= o.blind && dx * Math.sin(o.yaw) + dz * Math.cos(o.yaw) > d * 0.8 && st.world.clear(o.x, o.y + 1.6, o.z, x, y + 1.2, z);
  });
}

/** Granadas, uma ideia a cada meio segundo para tirar alguém do canto, e a cada segundo e meio para gastar na hora certa a que segura ou abre caminho. */
function utility(m: LiveMatchState, s: Sim, st: Stage, u: LiveUnit, b: Bot): void {
  // Os cinco do outro lado já caíram: falta só a C4, e granada nenhuma ajuda.
  if (!s.bots.some((e) => e.alive && e.side !== u.side)) return;
  if (b.nades.length && !b.toss && b.foe < 0 && b.mode !== 'bomb' && b.mode !== 'cover' && (Math.round(s.t * 10) + b.i) % 4 === 0 && lineUp(m, s, st, u, b)) return;
  const beat = Math.round(s.t * 10) + b.i * 3;
  if (!b.nades.length || b.toss || b.foe >= 0 || b.mode === 'bomb' || beat % 5 || s.t < 2) return;
  const w = st.world;
  const execute = m.roundPhase === 'execute';
  const go = (kind: UtilityId, x: number, y: number, z: number, seconds = 4): boolean => {
    const d = Math.hypot(x - b.x, z - b.z);
    if (!b.nades.includes(kind) || isKept(s, b, kind) || d < 7.5 || d > 38) return false;
    if (kind === 'smoke' && isShut(s, b.side, x, z)) return false;
    if (kind === 'molotov' && s.fires.some((c) => Math.hypot(c.x - x, c.z - z) < 5)) return false;
    b.toss = toss(s, kind, x, y, z, seconds);
    return true;
  };
  // Sabe onde alguém está e não o vê: tira ele de lá.
  for (const e of s.bots) {
    const k = s.know[b.side][e.i];
    if (!k || e.side === b.side || !e.alive || s.t - k.t > 3.5 || b.vis[e.i] || Math.hypot(k.x - b.x, k.z - b.z) > 34) continue;
    const r = roll(s);
    if (r < 0.14 && go('flash', k.x, k.y + 1.5, k.z)) return;
    if (r < 0.32 && go('he', k.x, k.y, k.z)) return;
    if (r < 0.45 && go('molotov', k.x, k.y, k.z)) return;
  }
  // O resto não tem essa pressa, menos na entrada do TR, em que cada meio segundo conta.
  if (beat % 15 && !(execute && u.side === 'TR')) return;
  // Com metade do time de granada na mão ninguém segura a mira: os outros esperam a vez.
  if (s.bots.filter((o) => o.alive && o.side === b.side && o.toss).length >= HANDS_BUSY) return;
  // Bomba no chão: o TR queima quem desarma, o CT entra atrás de flash e fumaça.
  if (m.c4State === 'planted' && s.bomb) {
    const { x, y, z } = s.bomb;
    if (u.side === 'TR') { if (m.defuseProgressSec > 0.4 && !go('molotov', x, y, z)) go('he', x, y, z); }
    else if (m.retakeAtC4Sec === null && roll(s) < 0.6) { if (roll(s) > 0.6 || !go('flash', x, y + 2.2, z)) go('smoke', x, y, z); }
    if (!b.toss) borrow(m, s, st, u, b, b.nades.filter((kind) => !isKept(s, b, kind)));
    return;
  }
  // Na execução ninguém guarda granada; antes dela, só a que já chegou na hora.
  // Mandado segurar, o CT guarda as dele para a entrada.
  const keep = u.side === 'CT' && callInForce(m, 'CT') === 'SEGURAR_BOMB';
  // Com os arremessos das demos no mapa, o resto fica para a execução e para quem se deixou ver. A fumaça, que tem porta certa, não espera.
  const ripe = b.nades.filter((kind, k) => !isKept(s, b, kind) && (execute || (!keep && s.t >= b.ripe[k] && (kind === 'smoke' || !st.ground.throws(u.side).length))));
  const due = b.nades.filter((kind, k) => !isKept(s, b, kind) && (execute || (!keep && s.t >= b.ripe[k])));
  if (due.length && borrow(m, s, st, u, b, due)) return;
  if (!ripe.length) return;
  const kind = pickFrom(s, ripe);
  if (kind === 'smoke') {
    // Fumaça fecha porta e janela: o TR, as do bomb em que vai entrar; o CT, as que a posição dele vigia.
    const near = u.side === 'CT' ? b.watch : [w.at(w.anchor(destination(u)))];
    const doors = st.ground.doors(u.side).filter((p) => s.t > p.from - SOONER && s.t < p.until + LATE_DOOR_SEC && !isShut(s, u.side, p.x, p.z) && near.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < (u.side === 'CT' ? DOOR_WATCH_M : DOOR_SITE_M)));
    // Só vale a que ele alcança de onde está.
    while (doors.length) {
      const [p] = doors.splice(weightedIndex(() => roll(s), doors.map((q) => q.weight)), 1);
      if (reaches(st, b, { kind, ...p }) && go(kind, p.x, p.y, p.z, 5)) return;
    }
    return;
  }
  if (u.side === 'CT') {
    // Fecha por onde eles vêm: o ponto que a posição dele vigia.
    // Sem notícia de ninguém ali ele guarda: a execução no outro bomb não é motivo para gastar tudo num corredor vazio.
    const points = b.watch.filter((p) => { const d = Math.hypot(p.x - b.x, p.z - b.z); return d > 8 && d < 36 && heardAt(s, 'CT', p.x, p.z); });
    if (!points.length) return;
    const p = points[weightedIndex(() => roll(s), points.map((q) => q.weight))];
    go(kind, p.x, p.y - 1.62 + (kind === 'flash' ? 1.8 : 0), p.z, 6);
    return;
  }
  // O TR limpa o canto ou cega o ângulo que vai abrir.
  if (w.distance(w.field(w.anchor(destination(u))), b.cell) > ENTRY_M) return;
  // Com alguém do time já lá dentro, só interessa o canto em que ainda se sabe de gente. A HE, sempre: sem ninguém ali ela não faz nada.
  const inside = kind === 'he' || s.bots.some((o) => o.alive && o.side === 'TR' && w.distance(w.field(w.anchor(destination(u))), o.cell) < OURS_M * 2);
  const corners = st.ground.posts(destination(u), 'CT').filter((p) => { const d = Math.hypot(p.x - b.x, p.z - b.z); return d > 8 && d < 34 && !w.maySee(b.cell, p.cell) && (inside ? heardAt(s, 'TR', p.x, p.z) : !cleared(st, s, 'TR', p.x, p.y - 1.62, p.z)); });
  if (!corners.length) return;
  const p = corners[weightedIndex(() => roll(s), corners.map((q) => q.weight * (heardAt(s, 'TR', q.x, q.z) ? 4 : 1)))];
  go(kind, p.x, p.y - 1.62 + (kind === 'flash' ? 2.2 : 0), p.z, 5);
}

// ─── De volta para a partida ─────────────────────────────────────────────────

/** Segundos que um contato segue aberto depois da última troca. */
const CONTACT_LINGER = 0.8;

function writeBack(m: LiveMatchState, s: Sim, st: Stage, hooks: MatchHooks): void {
  const w = st.world;
  const k = w.metre;
  const [siteA, siteB] = (['A', 'B'] as const).map((site) => w.field(w.anchor(siteName(m, site))));
  m.units.forEach((u, i) => {
    const b = s.bots[i];
    u.pos = { x: b.x * k, y: b.y * k, z: b.z * k };
    u.siteM = { A: w.distance(siteA, b.cell), B: w.distance(siteB, b.cell) };
    u.utilities = [...b.nades];
    if (!b.alive) return;
    if (s.bomb && !s.bomb.planted && b.side === 'TR' && !s.over && Math.hypot(b.x - s.bomb.x, b.z - s.bomb.z) < 1.1 && Math.abs(b.y - s.bomb.y) < 1.5) {
      s.bomb = null;
      b.c4 = u.hasC4 = true;
      b.post = '';
      b.task = 'hold';
      note(s, { k: 'pickup', t: s.t, by: i, x: b.x, y: b.y, z: b.z });
      hooks.pickup(u);
    }
    progressOf(st, u, b);
  });
  // Quem está de frente com quem: a partida usa para não mandar ninguém embora no meio da briga.
  m.contacts = [];
  for (const b of s.bots) {
    if (!b.alive || b.side !== 'TR') continue;
    for (const e of s.bots) {
      if (!e.alive || e.side !== 'CT') continue;
      const met = b.foe === e.i || e.foe === b.i || (b.hurtBy === e.i && s.t - b.hurtAt < CONTACT_LINGER) || (e.hurtBy === b.i && s.t - e.hurtAt < CONTACT_LINGER);
      if (met) m.contacts.push({ tr: b.i, ct: e.i, in: 0, left: 1 });
    }
  }
  const name = (c: { x: number; y: number; z: number }) => w.landmarkOf(Math.max(0, w.below(c.x, c.z, c.y, 1)));
  m.activeSmokes = s.smokes.length ? [...new Set(s.smokes.map(name))] : [];
  m.smokeTimerSec = s.smokes.reduce((t, c) => Math.max(t, c.ends - s.t), 0);
  m.activeMolotov = s.fires.length ? name(s.fires[s.fires.length - 1]) : null;
  m.molotovTimerSec = s.fires.reduce((t, c) => Math.max(t, c.ends - s.t), 0);
}

/** Metros a mais, passando pelas duas pontas do corredor da partida, para o corpo já não estar nele. */
const OFF_LANE_M = 6;

/** Traduz a posição de volta para corredor e progresso, que é a língua da tática. */
function progressOf(st: Stage, u: LiveUnit, b: Bot): void {
  if (u.progress >= 1) return;
  const w = st.world;
  const { ground } = st;
  const end = destination(u);
  // Chegou ao posto: a rota acabou, mesmo que ele não tenha pisado em cada callout dela.
  if (b.arrived && b.task !== 'fetch' && b.post.split('+')[0] === end) {
    u.originLandmark = u.targetLandmark = end;
    u.route = [];
    u.progress = 1;
    return;
  }
  const to = (name: string) => w.distance(w.field(w.anchor(name)), b.cell);
  // Passou do callout quando já está mais perto do próximo do que estaria dali.
  while (u.route.length && (to(u.targetLandmark) < 3.5 || to(u.route[0]) < ground.metres(u.targetLandmark, u.route[0]) + 1)) {
    u.originLandmark = u.targetLandmark;
    u.targetLandmark = u.route.shift()!;
  }
  // `passBy` corta callouts, e o corpo vai por onde a rota não previu: o corredor passa a ser o de onde ele está.
  if (offLane(st, b, u.originLandmark, u.targetLandmark) > OFF_LANE_M && b.road.endsWith([u.targetLandmark, ...u.route].join('>'))) realign(st, u, b, end);
  u.progress = Math.max(0, Math.min(0.99, 1 - to(u.targetLandmark) / Math.max(1, ground.metres(u.originLandmark, u.targetLandmark))));
}

/** Metros a mais que ele andaria se fosse de uma ponta à outra passando por onde está. Zero: está no corredor. */
function offLane({ world: w, ground }: Stage, b: Bot, from: string, to: string): number {
  return w.distance(w.field(w.anchor(from)), b.cell) + w.distance(w.field(w.anchor(to)), b.cell) - ground.metres(from, to);
}

/** Troca o corredor da partida pelo que passa onde o corpo está, no sentido em que ele anda. O destino é o mesmo. */
function realign(st: Stage, u: LiveUnit, b: Bot, end: string): void {
  const w = st.world;
  const { ground } = st;
  const here = w.landmarkOf(b.cell);
  const lanes = ground.beside(here).map((name) => ({ name, off: offLane(st, b, here, name) }));
  const side = lanes.reduce((a, c) => (c.off < a.off ? c : a));
  if (side.off >= offLane(st, b, u.originLandmark, u.targetLandmark)) return;
  // As paradas que o corpo ainda vai fazer, até o destino.
  const stops = [...b.via.map((c) => w.landmarkOf(c)), end];
  const left = (name: string) => w.distance(w.field(w.anchor(name)), b.cell) + ground.metres(name, stops[0]);
  let [from, to] = left(here) <= left(side.name) ? [side.name, here] : [here, side.name];
  const route = stops.flatMap((stop, i) => ground.way(i ? stops[i - 1] : to, stop));
  if (route[0] === from) [from, to] = [to, route.shift()!];
  u.originLandmark = from;
  u.targetLandmark = to;
  u.route = route;
  // O corpo segue no caminho que já escolheu: isto é só o nome dele.
  b.road = [to, ...route].join('>');
}

// ─── Bomba ───────────────────────────────────────────────────────────────────

/** Está com a mão na bomba: no ponto, parado, sem briga. */
export const onBomb = (s: Sim, i: number): boolean => s.bots[i].alive && s.bots[i].mode === 'bomb';

/** `i` não solta a bomba nem tomando tiro. Os outros, sim. */
export function grip(s: Sim, i: number, on: boolean): void {
  for (const b of s.bots) b.stick = on && b.i === i;
}

/** Metros a pé até a bomba no chão, de qualquer lugar do mapa. */
export function bombMetres(s: Sim, st: Stage, i: number): number {
  return s.bomb ? st.world.distance(st.world.reach(s.bomb.cell), s.bots[i].cell) : Infinity;
}

/** Já segura o ponto dele naquele callout. O corredor da tática não diz isso de quem cortou caminho. */
export const postedAt = (s: Sim, i: number, landmark: string): boolean => s.bots[i].arrived && s.bots[i].post.split('+')[0] === landmark;

/** A C4 sai da mão para o chão do bomb. */
export function plantAt(s: Sim, i: number): void {
  const b = s.bots[i];
  s.bomb = { x: b.x + Math.sin(b.yaw) * 0.45, y: b.y, z: b.z + Math.cos(b.yaw) * 0.45, cell: b.cell, planted: true };
  b.c4 = false;
  b.task = 'hold';
  b.post = '';
  b.mode = 'hold';
  b.until = s.t;
  note(s, { k: 'planted', t: s.t, by: i, x: s.bomb.x, y: s.bomb.y, z: s.bomb.z });
}

/** Marca no registro o que a partida decidiu sobre a bomba. */
export function bombNote(s: Sim, k: 'defused' | 'explode', by: number): void {
  if (s.bomb) note(s, { k, t: s.t, by, x: s.bomb.x, y: s.bomb.y, z: s.bomb.z });
}

// ─── Perigo ──────────────────────────────────────────────────────────────────

/** Está na mira das posições comuns do outro lado. */
export function inDanger(st: Stage, s: Sim, i: number): boolean {
  const b = s.bots[i];
  return st.ground.danger(b.side)[st.world.data.visOf[b.cell]] >= EXPOSED;
}

/** O próximo passo sai da cobertura para a mira das posições comuns do outro lado, e já deu tempo de alguém chegar a elas. */
export function facesDanger(st: Stage, s: Sim, i: number): boolean {
  const w = st.world;
  const b = s.bots[i];
  const [dx, dz] = [b.stepX - b.x, b.stepZ - b.z];
  const d = Math.hypot(dx, dz);
  if (d < 0.2 || b.hop) return false;
  const c = w.below(b.x + (dx / d) * 1.7, b.z + (dz / d) * 1.7, b.y, 0.8);
  if (c < 0) return false;
  // Alguém que o time acabou de ver espera ali: não se abre o mesmo ângulo de novo.
  const hot = s.bots.some((e) => {
    const k = s.know[b.side][e.i];
    return k !== null && k.seen && e.alive && s.t - k.t < HOT_SEC && w.maySee(c, k.cell) && !w.maySee(b.cell, k.cell);
  });
  return hot || (!inDanger(st, s, i) && exposed(st, s, b, c));
}
/** Por quanto tempo o lugar em que se viu alguém ainda é tratado como ocupado. */
const HOT_SEC = 7;
