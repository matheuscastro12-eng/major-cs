// O terreno como um jogador o conhece: onde se segura cada callout, por onde o inimigo aparece e que chão é perigoso.
// Nada aqui é desenhado à mão: sai da visão assada no mundo e da presença que as demos mediram em cada callout.
import { MAP_LANES, MAP_UNIT_POSITIONS, STAGE_LANES } from '../../data/maps.ts';
import type { MapId, Side, UtilityId } from '../../types.ts';
import { ctHolds, demoZoneOf, GUARDED_COST, guardedByCt, trHolds } from '../tactics/demoPlaybooks.ts';
import type { Zone } from '../tactics/demoPlaybooks.ts';
import { eyeHeight, KNIFE_TOP } from './guns.ts';
import { SMOKE_DOORS } from './smokeDoors.ts';
import { SPAWNS } from './spawns.ts';
import type { EngineWorld, Vec } from './world.ts';
import { THROW_KINDS } from './worldFormat.ts';
import type { BakedSpot } from './worldFormat.ts';

/** Um ponto do mapa que merece a mira: a altura já é a da cabeça de quem aparece ali. */
export interface Watch extends Vec { weight: number; cell: number }

/** Onde alguém se posiciona dentro de um callout, e para onde olha. */
export interface Spot { cell: number; weight: number; watch: Watch[]; /** Parte do tempo que os profissionais passam agachados ali. */ low?: number }

/** Um arremesso das demos: o pé, a hora, a mira, e a granada saindo da mão. `share` é quantas vezes por round alguém o faz. */
export interface LineUp extends Vec {
  kind: UtilityId; share: number; from: number; until: number; after: boolean; cell: number;
  run: number; dir: number; air: boolean; yaw: number; pitch: number;
  hx: number; hy: number; hz: number; vx: number; vy: number; vz: number; fly: number; px: number; py: number; pz: number;
}

/** Um lugar que se fecha com fumaça, o peso dele na escolha, e de que a que segundo do round se fecha. */
export interface Door extends Vec { weight: number; from: number; until: number }

/** As portas dos mapas sem demo. Não saem do livro de jogadas: trocar a granada de uma mudaria o round de quem não joga nenhuma. */
const CALLOUT_DOORS: Partial<Record<MapId, Record<Side, readonly string[]>>> = {
  de_anubis: { TR: ['Middle', 'Heaven', 'TunnelStairs', 'Bricks', 'Alley'], CT: ['MidDoors', 'Main', 'TStairs', 'OutsideLong'] },
  de_nuke: { TR: ['Cross', 'Rafters', 'Admin', 'Garage'], CT: ['Outside', 'Hut', 'Squeaky', 'Tunnels'] },
  de_train: { TR: ['Connector', 'Tunnels', 'Ivy', 'CTSpawn'], CT: ['Ivy', 'Alley'] },
};
/** Nos mesmos mapas, onde a flash, a HE e o molotov de cada lado costumam cair: o TR tira o CT do canto, o CT para quem vem. */
const CALLOUT_LANDINGS: Partial<Record<MapId, Record<Side, readonly string[]>>> = {
  de_anubis: {
    TR: ['BombsiteA', 'BombsiteB', 'Heaven', 'Connector', 'BackofB', 'Walkway', 'PalaceInterior', 'Middle', 'MidDoors', 'Alley', 'Bricks'],
    CT: ['Main', 'OutsideLong', 'Ruins', 'Middle', 'MidDoors', 'Bridge', 'Canal', 'TStairs', 'Street', 'TunnelStairs', 'Connector'],
  },
  de_nuke: {
    TR: ['BombsiteA', 'BombsiteB', 'Hut', 'Squeaky', 'Heaven', 'Rafters', 'Mini', 'Garage', 'Cross', 'Control', 'Admin', 'Decon', 'Outside'],
    CT: ['Hut', 'Squeaky', 'Lobby', 'Main', 'Outside', 'Silo', 'Red', 'Yard', 'Ramp', 'Control', 'Secret', 'Tunnels'],
  },
  de_train: {
    TR: ['BombsiteA', 'BombsiteB', 'Connector', 'Ivy', 'LongDog', 'ElectricalBox', 'BackofB', 'Tunnels', 'Entrance', 'Alley'],
    CT: ['TMain', 'TStairs', 'TSideUpper', 'Ivy', 'Alley', 'Dumpster', 'LongDog', 'Connector'],
  },
};
/** A altura em que a flash abre, acima do chão do callout. */
const FLASH_UP = 1.8;
/** Quantos cantos de cada callout entram na lista, e quanto a smoke num deles pesa perto da que fecha uma porta. */
const SPOTS_EACH = 4;
const SPOT_SMOKE = 0.3;

/** Onde uma granada abre, sem dizer de onde ela sai. `after`: só depois do plant, só antes, ou nos dois (null). */
export interface Landing extends Vec { kind: UtilityId; share: number; from: number; until: number; after: boolean | null }

/** Até quantos metros do callout pedido a porta ainda é a dele. */
const SAME_DOOR_M = 20;

/** Caminho comum de um lado até um callout, do mais longe ao mais perto. */
export interface Road { weight: number; cells: number[] }

const EYE = eyeHeight(0);
const ZONES: Zone[] = ['A', 'M', 'B'];
/** Até onde do callout um ponto ainda é dele, em metros de caminho. */
const REACH_M = 11;
/** Pontos guardados por callout, e a distância mínima entre eles. */
const KEPT = 9;
const APART_M = 1.9;
/** Quem já está na zona do callout ameaça mais do que quem teria de atravessar o mapa. */
const OWN_ZONE = 3;
/** Quanto vale atirar por cima de uma caixa, com só a cabeça de fora. */
const BOX_WORTH = 0.6;

export class Ground {
  readonly world: EngineWorld;
  readonly mapId: MapId;
  private readonly spotTable = new Map<string, Spot[]>();
  private readonly postTable = new Map<string, Watch[]>();
  private readonly plantTable = new Map<string, number[]>();
  private readonly throwTable = new Map<Side, LineUp[]>();
  private readonly doorTable = new Map<Side, Door[]>();
  private readonly landingTable = new Map<Side, Landing[]>();
  private readonly roadTable = new Map<string, Road[]>();
  private readonly dangerTable = new Map<Side, Float32Array>();
  private readonly exposedTable = new Map<Side, Float32Array>();
  private readonly arrivalTable = new Map<Side, Float32Array>();
  private readonly lanes = new Map<string, string[]>();
  private readonly hopTable = new Map<string, Map<string, string>>();

  constructor(world: EngineWorld, mapId: MapId) {
    this.world = world;
    this.mapId = mapId;
    for (const [a, b] of [...MAP_LANES[mapId], ...Object.keys(STAGE_LANES[mapId] ?? {}).map((lane) => lane.split('|'))]) {
      this.lanes.set(a, [...(this.lanes.get(a) ?? []), b]);
      this.lanes.set(b, [...(this.lanes.get(b) ?? []), a]);
    }
  }

  beside(landmark: string): string[] { return this.lanes.get(landmark) ?? []; }

  /** Metros a pé entre dois callouts. */
  metres(from: string, to: string): number {
    const { world: w } = this;
    return w.distance(w.field(w.anchor(to)), w.anchor(from));
  }

  /** De callout em callout até lá, sem contar o de saída, pelo caminho mais curto a pé. `quiet` é a rota do TR: dá a volta por fora dos pontos do CT. */
  way(from: string, to: string, quiet = false): string[] {
    const key = quiet ? `${to}|quiet` : to;
    let next = this.hopTable.get(key);
    if (!next) {
      const avoid = quiet ? guardedByCt(this.mapId) : null;
      next = new Map();
      const far = new Map([[to, 0]]);
      const open = [to];
      for (let at = open.shift(); at; at = open.shift()) {
        for (const before of this.beside(at)) {
          const metres = far.get(at)! + this.metres(before, at) * (avoid?.has(at) && at !== to ? GUARDED_COST : 1);
          if (metres >= (far.get(before) ?? Infinity)) continue;
          far.set(before, metres);
          next.set(before, at);
          open.push(before);
        }
      }
      this.hopTable.set(key, next);
    }
    const path: string[] = [];
    for (let at = from; at !== to && next.has(at);) path.push(at = next.get(at)!);
    return path;
  }

  /** De onde o outro lado costuma vir até ali: o spawn e os callouts que ele ocupa, pelo peso das demos. Quem está na mesma zona vem primeiro. */
  private sources(side: Side, landmark: string): { cell: number; weight: number }[] {
    const w = this.world;
    const here = demoZoneOf(this.mapId, landmark);
    const holds = ZONES.flatMap((zone) => (side === 'TR' ? trHolds(this.mapId, zone) : ctHolds(this.mapId, zone))
      .map((h) => ({ ...h, share: h.share * (zone === here ? OWN_ZONE : 1) })));
    const total = holds.reduce((sum, h) => sum + h.share, 0) || 1;
    return [
      { cell: w.anchor(side === 'TR' ? 'TSpawn' : 'CTSpawn'), weight: 0.25 },
      ...holds.map((h) => ({ cell: w.anchor(h.k), weight: h.share / total })),
    ];
  }

  /** Os caminhos de cada origem até o callout, do mais longe ao mais perto, sem o miolo do próprio callout. */
  roads(landmark: string, enemy: Side): Road[] {
    const key = `${landmark}|${enemy}`;
    let roads = this.roadTable.get(key);
    if (!roads) this.roadTable.set(key, (roads = this.approach(landmark, enemy)));
    return roads;
  }

  private approach(landmark: string, enemy: Side): Road[] {
    const w = this.world;
    const field = w.field(w.anchor(landmark));
    return this.sources(enemy, landmark).flatMap(({ cell, weight }) => {
      const far = w.distance(field, cell);
      if (!Number.isFinite(far) || far < 8) return [];
      const cells: number[] = [];
      for (let node = w.nodeOf[cell], k = 0; k < 600; k++) {
        if (field[node] < 60 && field[node] > 2) cells.push(w.nodeCell[node]);
        const next = w.onward(field, node);
        if (next === node) break;
        node = next;
      }
      return cells.length ? [{ weight: weight / (1 + far / 60), cells }] : [];
    });
  }

  /** Quem aparece ali tem a cabeça nesta altura. */
  private head(cell: number, weight: number): Watch {
    const w = this.world;
    return { x: w.cellX(cell), y: w.cellY(cell) + EYE, z: w.cellZ(cell), weight, cell };
  }

  sees(from: number, to: number): boolean {
    const w = this.world;
    return w.maySee(from, to) && w.clear(w.cellX(from), w.cellY(from) + EYE, w.cellZ(from), w.cellX(to), w.cellY(to) + EYE, w.cellZ(to));
  }

  /** Quanto do corpo de quem está em `to` a parede esconde de quem está em `from`: 1 só a cabeça de fora, 0 o corpo inteiro. */
  private covered(from: number, to: number): number {
    const w = this.world;
    const [x, y, z] = [w.cellX(to), w.cellY(to), w.cellZ(to)];
    const open = (h: number) => w.clear(w.cellX(from), w.cellY(from) + EYE, w.cellZ(from), x, y + h, z);
    return open(1.15) ? (open(0.55) ? 0 : 0.35) : 1;
  }

  /** Posições de quem segura o callout contra o outro lado, da melhor para a pior. */
  spots(landmark: string, side: Side): Spot[] {
    const key = `${landmark}|${side}`;
    let spots = this.spotTable.get(key);
    if (!spots) {
      const baked = this.world.data.spots?.[key];
      spots = baked ? baked.map(([cell, weight, watch, low]) => ({ cell, weight, watch: watch.map(([c, w]) => this.head(c, w)), low })) : this.search(landmark, side);
      this.spotTable.set(key, spots);
    }
    return spots;
  }

  /** Todos os pontos de guarda do mapa, para o arquivo assado. */
  bakeSpots(): Record<string, BakedSpot[]> {
    const round = (v: number) => Math.round(v * 1e4) / 1e4;
    return Object.fromEntries(this.world.data.names.flatMap((name) => (['TR', 'CT'] as const).map((side) => [
      `${name}|${side}`, this.search(name, side).map((s): BakedSpot => [s.cell, round(s.weight), s.watch.map((p) => [p.cell, round(p.weight)])]),
    ])));
  }

  private search(landmark: string, side: Side): Spot[] {
    const w = this.world;
    const { visOf, room, flags } = w.data;
    const anchor = w.anchor(landmark);
    const back = w.local(anchor);
    const near = new Map<number, number>();
    const roads = this.roads(landmark, side === 'TR' ? 'CT' : 'TR');
    // Dois candidatos por célula de visão: o mais encostado na parede e o que mais esconde o corpo. Precisa dar para ir e voltar.
    const pool = new Map<number, { wall: number; box: number; hidden: number }>();
    const gate = roads.length ? roads.reduce((a, b) => (b.weight > a.weight ? b : a)).cells : [];
    w.around(anchor, REACH_M, (n, metres) => {
      const c = w.nodeCell[n];
      if (flags[c] || room[c] < 45 || back[n] === Infinity) return;
      near.set(n, metres);
      const first = gate.find((o) => w.maySee(c, o) && w.gap(c, o) < 46);
      const hidden = first !== undefined && this.sees(c, first) ? this.covered(first, c) : 0;
      const held = pool.get(visOf[c]);
      if (!held) pool.set(visOf[c], { wall: c, box: c, hidden });
      else {
        if (room[c] < room[held.wall]) held.wall = c;
        if (hidden > held.hidden) [held.box, held.hidden] = [c, hidden];
      }
    });
    if (!pool.size) pool.set(visOf[anchor], { wall: anchor, box: anchor, hidden: 0 });
    const rated = [...new Set([...pool.values()].flatMap((p) => [p.wall, p.box]))].map((cell) => {
      const watch: Watch[] = [];
      let covered = 0;
      let open = 0;
      let nodes = 0;
      for (const { weight, cells } of roads) {
        let first = -1;
        for (const c of cells) {
          nodes += weight;
          if (!w.maySee(cell, c)) continue;
          open += weight;
          if (first < 0 && w.gap(cell, c) < 46 && this.sees(cell, c)) first = c;
        }
        if (first < 0) continue;
        const far = w.gap(cell, first);
        covered += weight * (far < 6 ? 0.4 : far > 34 ? 0.7 : 1);
        const same = watch.find((p) => w.gap(p.cell, first) < 2.5);
        if (same) same.weight += weight;
        else watch.push(this.head(first, weight));
      }
      watch.sort((a, b) => b.weight - a.weight);
      // Olhar para dois lados ao mesmo tempo não dá: o ângulo entre os pontos pesa contra.
      let wide = 0;
      const [main] = watch;
      const yaw = (p: Vec) => Math.atan2(p.x - w.cellX(cell), p.z - w.cellZ(cell));
      for (const p of watch.slice(1)) wide += (p.weight / main.weight) * Math.abs(turn(yaw(p) - yaw(main))) / Math.PI;
      const cover = main ? this.hasCover(cell, main.cell) : false;
      const total = watch.reduce((sum, p) => sum + p.weight, 0) || 1;
      const box = watch.slice(0, 3).reduce((sum, p) => sum + (p.weight / total) * this.covered(p.cell, cell), 0);
      const score = box * BOX_WORTH + covered * 1.6 - 0.8 * (nodes ? open / nodes : 0) - 0.25 * Math.min(1.5, wide) + (cover ? 0.35 : 0)
        + (room[cell] < 90 ? 0.12 : 0) - (near.get(w.nodeOf[cell]) ?? 0) * 0.018;
      return { cell, score, watch: watch.slice(0, 4) };
    }).sort((a, b) => b.score - a.score);
    const kept: typeof rated = [];
    for (const r of rated) {
      if (kept.length >= KEPT) break;
      if (kept.every((k) => w.gap(k.cell, r.cell) > APART_M)) kept.push(r);
    }
    const best = kept[0].score;
    return kept.map((r) => ({
      cell: r.cell, weight: Math.exp((r.score - best) * 3.2),
      watch: r.watch.length ? r.watch : [this.head(this.outlook(r.cell), 1)],
    }));
  }

  /** Há como sumir da vista de `from` com um passo ou dois. */
  private hasCover(cell: number, from: number): boolean {
    return this.shelter(cell, [from], 2.2) >= 0;
  }

  /** Célula mais perto que nenhum dos pontos enxerga, até `limit` metros a pé, ou -1. */
  shelter(cell: number, from: number[], limit: number): number {
    const w = this.world;
    let found = -1;
    w.around(cell, limit, (node, metres) => {
      const c = w.nodeCell[node];
      if (metres < 0.3 || w.data.room[c] < 38 || from.some((f) => this.sees(c, f))) return false;
      found = c;
      return true;
    });
    return found;
  }

  /** Sem inimigo previsto, olha para o lado mais aberto. */
  private outlook(cell: number): number {
    const w = this.world;
    let best = cell;
    let far = 0;
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      const [x, y, z] = [w.cellX(cell), w.cellY(cell) + EYE, w.cellZ(cell)];
      const t = w.hit(x, y, z, x + Math.sin(a) * 30, y, z + Math.cos(a) * 30) ?? 1;
      const c = w.below(x + Math.sin(a) * 30 * t * 0.9, z + Math.cos(a) * 30 * t * 0.9, w.cellY(cell), 1.5);
      if (c >= 0 && t > far) [far, best] = [t, c];
    }
    return best;
  }

  /** Onde alguém daquele lado pode estar perto do callout e dos vizinhos: é o que se confere ao passar. */
  posts(landmark: string, side: Side): Watch[] {
    const key = `${landmark}|${side}`;
    let posts = this.postTable.get(key);
    if (!posts) {
      const share = new Map<string, number>();
      for (const zone of ZONES) for (const h of side === 'TR' ? trHolds(this.mapId, zone) : ctHolds(this.mapId, zone)) share.set(h.k, Math.max(share.get(h.k) ?? 0, h.share));
      posts = [landmark, ...this.beside(landmark)].flatMap((name) => {
        const weight = (share.get(name) ?? 0.05) * (name === landmark ? 1.3 : 1);
        return this.spots(name, side).slice(0, 5).map((s) => this.head(s.cell, weight * s.weight));
      });
      this.postTable.set(key, posts);
    }
    return posts;
  }

  /** Os lugares onde aquele lado nasce: os mesmos do jogo, no piso do nosso mapa. */
  spawns(side: Side): number[] {
    return SPAWNS[this.mapId][side].map(([x, y, z]) => this.world.below(x, z, y, 0.9)).filter((c) => c >= 0);
  }

  /** Os arremessos que as demos mostram daquele lado. Vazio nos mapas sem demo. */
  throws(side: Side): LineUp[] {
    let list = this.throwTable.get(side);
    if (!list) {
      const w = this.world;
      list = (w.data.throws ?? []).filter((t) => t[1] === (side === 'TR' ? 0 : 1)).map(
        ([kind, , share, from, until, after, x, y, z, run, dir, air, yaw, pitch, hx, hy, hz, vx, vy, vz, fly, px, py, pz]) => ({
          kind: THROW_KINDS[kind], share, from, until, after: after > 0, x, y, z, cell: Math.max(0, w.below(x, z, y, 0.6)),
          run, dir, air: air > 0, yaw, pitch, hx, hy, hz, vx, vy, vz, fly, px, py, pz,
        }));
      this.throwTable.set(side, list);
    }
    return list;
  }

  /** Onde as granadas daquele lado abrem: as das demos ou, sem demo, as portas e os cantos da lista. */
  landings(side: Side): Landing[] {
    let list = this.landingTable.get(side);
    if (!list) {
      const w = this.world;
      const demo = this.throws(side);
      list = demo.length
        ? demo.map(({ kind, share, from, until, after, px, py, pz }) => ({ kind, share, from, until, after, x: px, y: py, z: pz }))
        : [
          ...this.doors(side).map(({ x, y, z, weight }): Landing => ({ kind: 'smoke', share: weight, from: 0, until: Infinity, after: null, x, y, z })),
          // Em cada callout, o meio dele e os cantos que o outro lado segura: de onde se está, quase sempre um deles dá arco.
          ...(CALLOUT_LANDINGS[this.mapId]?.[side] ?? []).flatMap((at) => [w.anchor(at), ...this.spots(at, side === 'TR' ? 'CT' : 'TR').slice(0, SPOTS_EACH).map((p) => p.cell)].flatMap((cell) => {
            const p = w.at(cell);
            // Smoke no meio do bomb tapa a visão de quem entra.
            const kinds: UtilityId[] = at.startsWith('Bombsite') ? ['flash', 'molotov', 'he'] : ['flash', 'molotov', 'he', 'smoke'];
            return kinds.map((kind): Landing => ({ kind, share: kind === 'smoke' ? SPOT_SMOKE : 1, from: 0, until: Infinity, after: null, x: p.x, y: p.y + (kind === 'flash' ? FLASH_UP : 0), z: p.z }));
          })),
        ];
      this.landingTable.set(side, list);
    }
    return list;
  }

  /** As portas e janelas que aquele lado costuma fechar com fumaça: onde as demos a abrem ou, sem demo, os callouts da lista. */
  doors(side: Side): Door[] {
    let list = this.doorTable.get(side);
    if (!list) {
      const w = this.world;
      list = SMOKE_DOORS[this.mapId]?.[side].map(([x, y, z, weight, from, until]) => ({ x, y, z, weight, from, until }))
        ?? (CALLOUT_DOORS[this.mapId]?.[side] ?? []).map((at) => ({ ...w.at(w.anchor(at)), weight: 1, from: 0, until: Infinity }));
      this.doorTable.set(side, list);
    }
    return list;
  }

  /** Onde se fecha aquele callout: a porta aberta mais perto dele. Sem nenhuma, null se as demos dizem as portas do mapa, ou ele mesmo. */
  door(side: Side, landmark: string, isShut: (door: Vec) => boolean): Vec | null {
    const at = this.world.at(this.world.anchor(landmark));
    const far = (d: Vec) => Math.hypot(d.x - at.x, d.z - at.z);
    const [near] = this.doors(side).filter((d) => far(d) < SAME_DOOR_M && !isShut(d)).sort((a, b) => far(a) - far(b));
    return near ?? (SMOKE_DOORS[this.mapId] || isShut(at) ? null : at);
  }

  /** Onde se planta: os lugares das demos ou, sem elas, dentro do bomb, com espaço, e quanto menos na mira do CT melhor. */
  plants(landmark: string): number[] {
    const key = landmark;
    let list = this.plantTable.get(key) ?? this.world.data.plants?.[key];
    if (!list) {
      const w = this.world;
      const danger = this.danger('TR');
      const all: { c: number; score: number }[] = [];
      w.around(w.anchor(landmark), 4.2, (node, metres) => {
        const c = w.nodeCell[node];
        if (w.data.room[c] >= 50 && Math.abs(w.cellY(c) - w.cellY(w.anchor(landmark))) < 0.8) all.push({ c, score: danger[w.data.visOf[c]] + metres * 0.02 });
      });
      all.sort((a, b) => a.score - b.score);
      this.plantTable.set(key, (list = all.length ? all.slice(0, Math.max(3, Math.ceil(all.length / 2))).map((p) => p.c) : [w.anchor(landmark)]));
    }
    return list;
  }

  /** Quanto cada célula de visão fica na mira das posições comuns do outro lado. É o que o time sabe de cor. */
  danger(side: Side): Float32Array {
    let table = this.dangerTable.get(side);
    if (!table) {
      table = new Float32Array(this.world.data.vis);
      this.overlook(side, (v, share) => { table![v] += share; });
      this.dangerTable.set(side, table);
    }
    return table;
  }

  /** Segundo do round em que cada célula de visão passa a ser exposta: antes dele ninguém do outro lado teve tempo de chegar. */
  exposedAt(side: Side): Float32Array {
    let table = this.exposedTable.get(side);
    if (!table) {
      const { vis } = this.world.data;
      table = new Float32Array(vis).fill(Infinity);
      const sum = new Float32Array(vis);
      this.overlook(side, (v, share, at) => { if (sum[v] < EXPOSED && (sum[v] += share) >= EXPOSED) table![v] = at; });
      this.exposedTable.set(side, table);
    }
    return table;
  }

  /** Segundo do round em que alguém daquele lado já pode estar em cada nó, saindo do spawn na corrida. */
  arrival(side: Side): Float32Array {
    let table = this.arrivalTable.get(side);
    if (!table) {
      const w = this.world;
      const seconds = (table = new Float32Array(w.nodes).fill(Infinity));
      w.around(this.spawns(side), 400, (node, metres) => { seconds[node] = metres / KNIFE_TOP; });
      this.arrivalTable.set(side, table);
    }
    return table;
  }

  /** Cada posição comum do outro lado e o que ela enxerga, da primeira a ser alcançada à última. */
  private overlook(side: Side, visit: (vis: number, share: number, at: number) => void): void {
    const w = this.world;
    const enemy = side === 'TR' ? 'CT' : 'TR';
    const { siteA, siteB } = MAP_UNIT_POSITIONS[this.mapId];
    const arrival = this.arrival(enemy);
    const holds = ZONES.flatMap((zone) => (enemy === 'TR' ? trHolds(this.mapId, zone) : ctHolds(this.mapId, zone))).filter((h) => h.share >= 0.08 || h.k === siteA || h.k === siteB);
    const list = holds.flatMap((h) => {
      const spots = this.spots(h.k, enemy).slice(0, 4);
      const sum = spots.reduce((s, p) => s + p.weight, 0);
      return spots.map((p) => ({ cell: p.cell, share: (h.share * p.weight) / sum, at: arrival[w.nodeOf[p.cell]] }));
    }).sort((a, b) => a.at - b.at);
    const one = new Int32Array(w.data.vis).fill(-1);
    for (let c = 0; c < w.count; c++) one[w.data.visOf[c]] = c;
    for (const p of list) for (let v = 0; v < one.length; v++) if (one[v] >= 0 && w.maySee(p.cell, one[v])) visit(v, p.share, p.at);
  }
}

/** Presença somada das demos que já faz de um ponto um lugar exposto. */
export const EXPOSED = 0.1;

/** Ângulo entre -π e π. */
export const turn = (a: number): number => {
  const r = (a + Math.PI) % (2 * Math.PI);
  return (r < 0 ? r + 2 * Math.PI : r) - Math.PI;
};
