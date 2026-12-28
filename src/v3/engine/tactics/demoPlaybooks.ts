// Playbooks táticos minerados de demos profissionais (scripts/mine-cs2-demos.py + merge-cs2-demo-tactics.py).
// Nenhum valor tático nasce aqui: tudo sai de demoPlaybooks.data.json. As funções são puras; quem sorteia recebe o rng.
//
// Callouts: as demos usam o last_place_name do CS2 e a engine só anda pelos nós de MAP_LANES. Um callout que não é nó
// (ex.: Outside na Ancient, Graveyard na Inferno) é descartado, e o peso dele se redistribui entre os que sobram.
import type { Rng } from '../../../engine/rng.ts';
import { weightedIndex } from '../../../engine/rng.ts';
import { MAP_LANES } from '../../data/maps.ts';
import type { LiveMatchState, MapId, Side, UtilityId } from '../../types.ts';
import rawData from './demoPlaybooks.data.json' with { type: 'json' };

// ─── Tipos ───────────────────────────────────────────────────────────────────

/** Mapas minerados: os sete da engine e a Overpass, que está fora do pool. */
export type DemoMapId = MapId | 'de_overpass';
export type DemoBuy = 'pistol' | 'eco' | 'force' | 'gun';
export type DemoSide = 't' | 'ct';
export type Bomb = 'A' | 'B';
export type Zone = 'A' | 'M' | 'B';
export type TrTempo = 'fast' | 'mid' | 'late';
/** late = poucos TR em posição aos 20 s: o time ainda está saindo do spawn. */
export type TrShape = 'grouped' | 'split' | 'default' | 'late';

/** Listas vêm cortadas nos mais frequentes: a soma das shares pode ficar abaixo de 1. */
export interface DemoShare {
  k: string;
  n: number;
  share: number;
}

export interface DemoQuantiles {
  p10?: number;
  p25: number;
  p50: number;
  p75: number;
  p90?: number;
  mean?: number;
  n?: number;
}

type FullQuantiles = Required<DemoQuantiles>;

export interface DemoMapPlaybook {
  demos: number;
  rounds: number;
  events: number;
  years: number[];
  ctWinRate: number;
  endReasons: Record<string, number>;
  roundLengthSec: FullQuantiles;
  trBuyMix: Record<DemoBuy, number>;
  ct: {
    setups: DemoShare[];
    styles: Record<string, number>;
    setupsByBuy: Partial<Record<DemoBuy, DemoShare[]>>;
    setupCtWinRate: Record<string, { n: number; ctWin: number }>;
    holds: Record<Zone, DemoShare[]>;
    anchorsEarly: Record<string, DemoShare[]>;
    /** Segundos entre o plant e a chegada do primeiro CT de fora. */
    rotationDelaySec: Record<Bomb, FullQuantiles & { arrivedShare: number }>;
    retakeWinRate: Record<Bomb, { plants: number; retakeWin: number }>;
    retakeShape: Partial<Record<Bomb, DemoShare[]>>;
  };
  tr: {
    earlyShape: Partial<Record<TrShape, number>>;
    earlyShapeByBuy: Partial<Record<DemoBuy, Partial<Record<TrShape, number>>>>;
    earlyPresence: Partial<Record<Zone, DemoShare[]>>;
    plantSite: Record<Bomb, number>;
    plantRate: number;
    /** Segundos depois do fim do freeze. */
    plantTimeSec: Record<Bomb, FullQuantiles>;
    tempo: Record<string, number>;
    tempoByBuy: Partial<Record<DemoBuy, Partial<Record<TrTempo, number>>>>;
    /** Os dois callouts mais ocupados pelo TR logo antes do plant, do mais cheio para o menos. */
    entryRoutes: Record<Bomb, DemoShare[]>;
    /** "tipo:callout" das granadas do TR perto do plant. */
    executeUtility: Record<Bomb, DemoShare[]>;
    utilityCombos: Partial<Record<Bomb, DemoShare[]>>;
    /** "bomb:tipo:callout" → de onde ela costuma ser jogada. */
    utilityOrigin: Record<string, string>;
  };
  utility: {
    perRound: Record<DemoSide, Partial<Record<UtilityId, number>>>;
    throwTimeSec: Record<string, DemoQuantiles>;
  };
  combat: {
    firstContactSec: FullQuantiles;
    firstContactZone: Partial<Record<Zone, number>>;
    openingKillWinner: Record<DemoSide, number>;
    duelDistanceM: Record<string, DemoQuantiles>;
    /** Parcela dos abates que foi na cabeça. */
    headshotRate: Record<DemoSide, number>;
    tradeRate: Record<DemoSide, number>;
    tradeTimeSec: DemoQuantiles;
    killsPerRound: DemoQuantiles;
  };
  /** Poucas demos .dem por mapa (demFiles): serve para dar cara ao movimento, não para balancear. */
  telemetry: {
    demFiles: number;
    demRounds: number;
    counterStrafeShare: number;
    stillAtShotShare: number;
    duckAtShotShare: number;
    duckAtKillShare: number;
    speedAtShotUps: DemoQuantiles;
    timeToKillSec: DemoQuantiles;
    tradeDelaySec: DemoQuantiles;
    yawChangePerSecDeg: DemoQuantiles;
    pitchAtShotDeg: DemoQuantiles;
    pitchMedianByZoneSide: Record<string, number>;
    duckShareByZoneSide: Record<string, number>;
    demHeadshotRate: number;
  };
}

export interface CtSetup {
  /** "3A-1M-1B" */
  label: string;
  counts: Record<Zone, number>;
  /** Cinco posições, na ordem A, meio, B. A última é a da âncora. */
  holds: { zone: Zone; landmark: string }[];
}

export interface TrUtility {
  type: UtilityId;
  target: string;
  /** Ausente quando a origem não é um nó do mapa. */
  origin?: string;
  share: number;
}

export interface TrEntryRoute {
  nodes: string[];
  share: number;
}

export interface TrStrat {
  site: Bomb;
  tempo: TrTempo;
  shape: TrShape;
  /** Segundos depois do fim do freeze. */
  plantTimeSec: number;
  /** Relógio regressivo em que o execute começa. */
  executeAtClockSec: number;
  /** Entrada sorteada para este round. null se nenhum callout dela é nó. */
  entry: TrEntryRoute | null;
  entryRoutes: TrEntryRoute[];
  utility: TrUtility[];
  label: string;
}

export interface DemoCombatTelemetry {
  headshotRate: Record<Side, number>;
  tradeRate: Record<Side, number>;
  tradeTimeSec: DemoQuantiles;
  counterStrafeShare: number;
  stillAtShotShare: number;
  duckAtShotShare: number;
  duckAtKillShare: number;
  speedAtShotUps: DemoQuantiles;
  timeToKillSec: DemoQuantiles;
  yawChangePerSecDeg: DemoQuantiles;
  pitchAtShotDeg: DemoQuantiles;
  /** Graus; positivo olha para baixo. */
  pitchByZone: Record<Side, Partial<Record<Zone, number>>>;
  duckByZone: Record<Side, Partial<Record<Zone, number>>>;
  /** Tamanho da amostra de counter-strafe, agachado e pitch. */
  sample: { demos: number; rounds: number };
}

// ─── Dados ───────────────────────────────────────────────────────────────────

const data = rawData as unknown as { sources: Record<string, unknown>; maps: Record<DemoMapId, DemoMapPlaybook> };

export const DEMO_SOURCES = data.sources;
export const DEMO_MAP_IDS = Object.keys(data.maps) as DemoMapId[];

const ZONES: readonly Zone[] = ['A', 'M', 'B'];
const DEMO_SIDE: Record<Side, DemoSide> = { TR: 't', CT: 'ct' };

export const getDemoPlaybook = (mapId: DemoMapId): DemoMapPlaybook => data.maps[mapId];

const nodeCache = new Map<MapId, ReadonlySet<string>>();

/** Nós por onde a engine sabe andar. */
function nodesOf(mapId: MapId): ReadonlySet<string> {
  let nodes = nodeCache.get(mapId);
  if (!nodes) nodeCache.set(mapId, nodes = new Set(MAP_LANES[mapId].flat()));
  return nodes;
}

/** Mesmos cortes do minerador (buy_type), em valor médio de equipamento por jogador. */
export function classifyDemoBuy(pistolRound: boolean, averageEquipment: number): DemoBuy {
  if (pistolRound) return 'pistol';
  if (averageEquipment < 2000) return 'eco';
  return averageEquipment < 3800 ? 'force' : 'gun';
}

function pickKey<K extends string>(weights: Partial<Record<K, number>>, rng: Rng): K {
  const entries = Object.entries(weights) as [K, number][];
  return entries[weightedIndex(rng, entries.map(([, w]) => w))][0];
}

// ─── CT ──────────────────────────────────────────────────────────────────────

export function parseSetup(label: string): Record<Zone, number> {
  const [, a, m, b] = /^(\d)A-(\d)M-(\d)B$/.exec(label) ?? [];
  if (b === undefined) throw new Error(`Setup de CT inválido: ${label}`);
  return { A: Number(a), M: Number(m), B: Number(b) };
}

/**
 * Callout grande demais para um ponto só: as demos contam o pátio inteiro da Nuke como "Outside", e os dois times
 * acabavam no mesmo lugar. Aqui a presença se divide pelos pontos em que cada lado joga dentro dele.
 */
const WIDE_CALLOUTS: Partial<Record<MapId, Record<string, Record<Side, Record<string, number>>>>> = {
  de_nuke: {
    Outside: { TR: { Red: 0.4, Silo: 0.35, Yard: 0.25 }, CT: { Main: 0.45, Garage: 0.3, Cross: 0.25 } },
  },
};

function spread(mapId: MapId, side: Side, holds: DemoShare[]): DemoShare[] {
  const wide = WIDE_CALLOUTS[mapId];
  if (!wide) return holds;
  const out = new Map<string, DemoShare>();
  for (const hold of holds) {
    for (const [k, part] of Object.entries(wide[hold.k]?.[side] ?? { [hold.k]: 1 })) {
      const known = out.get(k);
      out.set(k, { k, n: Math.round(hold.n * part) + (known?.n ?? 0), share: hold.share * part + (known?.share ?? 0) });
    }
  }
  return [...out.values()].sort((a, b) => b.share - a.share);
}

/** Callouts em que o CT segura cada zona e que existem no mapa. O TSpawn sai: é onde o TR nasce. */
export function ctHolds(mapId: MapId, zone: Zone): DemoShare[] {
  return spread(mapId, 'CT', getDemoPlaybook(mapId).ct.holds[zone].filter((h) => h.k !== 'TSpawn' && h.share > 0 && nodesOf(mapId).has(h.k)));
}

type SetupWeight = (counts: Record<Zone, number>) => number;
/** Os setups que os profissionais usam com aquela compra. */
const setupsFor = (mapId: MapId, buy: DemoBuy): DemoShare[] => {
  const { setups, setupsByBuy } = getDemoPlaybook(mapId).ct;
  const byBuy = setupsByBuy[buy];
  return byBuy?.length ? byBuy : setups;
};
/** Quanto de uma partida se joga com cada compra. */
const BUY_SHARE: Record<DemoBuy, number> = { gun: 0.63, force: 0.15, eco: 0.13, pistol: 0.09 };

/** Gente em cada zona, de cinco, na média de uma partida, com o peso que o time der a cada setup das demos. */
export function averageSetup(mapId: MapId, weigh: SetupWeight = () => 1): Record<Zone, number> {
  const people: Record<Zone, number> = { A: 0, M: 0, B: 0 };
  for (const [buy, part] of Object.entries(BUY_SHARE) as [DemoBuy, number][]) {
    const list = setupsFor(mapId, buy).map(({ k, share }) => { const counts = parseSetup(k); return { counts, weight: share * weigh(counts) }; });
    const total = list.reduce((sum, s) => sum + s.weight, 0);
    for (const { counts, weight } of list) for (const zone of ZONES) people[zone] += (part * weight * counts[zone]) / total;
  }
  return people;
}

/** Time que deixa uma zona mais leve do que os outros: os setups com um a menos ali saem mais, os com um a mais quase nunca. */
export function lightOn(mapId: MapId, zone: Zone): SetupWeight {
  const usual = Math.round(averageSetup(mapId)[zone]);
  return (counts) => (counts[zone] < usual ? 3 : counts[zone] === usual ? 1 : 0.2);
}

/** Com que peso o CT deles escolhe cada setup contra o nosso ataque: o bomb que este rival costuma deixar leve. */
export const rivalDefence = ({ mapId, rivalLean }: Pick<LiveMatchState, 'mapId' | 'rivalLean'>): SetupWeight => (rivalLean ? lightOn(mapId, rivalLean.light) : () => 1);

/** De cada cem rounds de compra cheia, em quantos o CT põe pelo menos `men` neste bomb, com o peso que o time der a cada setup. */
export function crowdOdds(mapId: MapId, site: Bomb, men: number, weigh: SetupWeight = () => 1): number {
  const list = setupsFor(mapId, 'gun').map(({ k, share }) => { const counts = parseSetup(k); return { full: counts[site] >= men, weight: share * weigh(counts) }; });
  return Math.round((100 * list.reduce((sum, s) => sum + (s.full ? s.weight : 0), 0)) / list.reduce((sum, s) => sum + s.weight, 0));
}
/** Parte dos rounds em que um bomb está cheio, para saber quantos fazem um cheio neste mapa. */
const FULL_SHARE = 35;
export const heavyAt = (mapId: MapId, site: Bomb): number =>
  [2, 3, 4].reduce((a, n) => (Math.abs(crowdOdds(mapId, site, n) - FULL_SHARE) < Math.abs(crowdOdds(mapId, site, a) - FULL_SHARE) ? n : a));

/** Sorteia o setup pela frequência real e um callout por CT, sem repetir enquanto a zona tiver opção. */
export function pickCtSetup(mapId: MapId, buy: DemoBuy, rng: Rng, weigh: SetupWeight = () => 1, lean?: PostLean): CtSetup {
  const list = setupsFor(mapId, buy);
  return fillSetup(mapId, parseSetup(list[weightedIndex(rng, list.map((s) => s.share * weigh(parseSetup(s.k))))].k), rng, lean);
}

/** Quanto um posto pesa a mais, ou a menos, do que nas demos. */
export type PostLean = (zone: Zone, landmark: string) => number;
/** Põe cada um num posto das demos, com esta conta de gente por zona. */
export function fillSetup(mapId: MapId, counts: Readonly<Record<Zone, number>>, rng: Rng, lean: PostLean = () => 1): CtSetup {
  const holds: CtSetup['holds'] = [];
  for (const zone of ZONES) {
    const all = ctHolds(mapId, zone);
    let free = [...all];
    for (let i = 0; i < counts[zone]; i++) {
      if (!free.length) free = [...all];
      const [hold] = free.splice(weightedIndex(rng, free.map((h) => h.share * lean(zone, h.k))), 1);
      holds.push({ zone, landmark: hold.k });
    }
  }
  return { label: `${counts.A}A-${counts.M}M-${counts.B}B`, counts: { ...counts }, holds };
}

/**
 * O mesmo setup com um homem a mais neste bomb, tirado do meio ou do outro bomb: o que deixar o time mais parecido com o dos
 * profissionais. null quando não há de onde tirar, porque ninguém deixa um bomb vazio.
 */
export function oneMoreAt(mapId: MapId, buy: DemoBuy, setup: CtSetup, site: Bomb): CtSetup | null {
  if (setup.counts[site] > Math.round(averageSetup(mapId)[site])) return setup;
  const shares = new Map(setupsFor(mapId, buy).map((s) => [s.k, s.share]));
  const [best] = ZONES.filter((from) => from !== site && setup.counts[from] > Number(from !== 'M')).map((from) => {
    const counts = { ...setup.counts, [from]: setup.counts[from] - 1, [site]: setup.counts[site] + 1 };
    const label = `${counts.A}A-${counts.M}M-${counts.B}B`;
    return { from, counts, label, share: shares.get(label) ?? 0 };
  }).sort((a, b) => b.share - a.share);
  if (!best) return null;
  const holds = setup.holds.toSpliced(setup.holds.findLastIndex((h) => h.zone === best.from), 1);
  const all = ctHolds(mapId, site);
  const { k: landmark } = all.find((h) => !holds.some((o) => o.landmark === h.k)) ?? all[0];
  return { label: best.label, counts: best.counts, holds: ZONES.flatMap((zone) => [...holds.filter((h) => h.zone === zone), ...(zone === site ? [{ zone, landmark }] : [])]) };
}

/** Demora mediana, em segundos, até o CT de fora chegar ao bomb. */
export const ctRotationDelay = (mapId: DemoMapId, site: Bomb): number => getDemoPlaybook(mapId).ct.rotationDelaySec[site].p50;

// ─── TR ──────────────────────────────────────────────────────────────────────

/** Callouts em que o TR está aos 20 s de round em cada zona e que existem no mapa. */
export function trHolds(mapId: MapId, zone: Zone): DemoShare[] {
  return spread(mapId, 'TR', (getDemoPlaybook(mapId).tr.earlyPresence[zone] ?? []).filter((h) => h.k !== 'TSpawn' && h.share >= 0.02 && nodesOf(mapId).has(h.k)));
}

/** Quantos metros de volta valem um metro atravessando um ponto do CT. */
export const GUARDED_COST = 5;
const guardedCache = new Map<string, ReadonlySet<string>>();

/** Callouts que um lado costuma segurar e o outro não. */
function guardedBy(mapId: MapId, side: Side): ReadonlySet<string> {
  const key = `${mapId}|${side}`;
  let points = guardedCache.get(key);
  if (!points) {
    const [own, other] = side === 'CT' ? [ctHolds, trHolds] : [trHolds, ctHolds];
    const shared = new Set(ZONES.flatMap((zone) => other(mapId, zone)).filter((h) => h.share >= 0.08).map((h) => h.k));
    guardedCache.set(key, points = new Set(ZONES.flatMap((zone) => own(mapId, zone)).filter((h) => h.share >= 0.04 && !shared.has(h.k)).map((h) => h.k)));
  }
  return points;
}

/** Os pontos do CT: antes da execução, a rota do TR dá a volta por fora deles. */
export const guardedByCt = (mapId: MapId): ReadonlySet<string> => guardedBy(mapId, 'CT');
/** Os pontos do TR: o CT não passa por eles a caminho do posto. */
export const guardedByTr = (mapId: MapId): ReadonlySet<string> => guardedBy(mapId, 'TR');

const DEMO_ROUND_SECONDS = 115;
/** Do começo do execute ao fim do plant na engine, em segundos: a mediana medida em simulação para cada bomb. */
const EXECUTE_LEAD_SECONDS: Record<MapId, Record<Bomb, number>> = {
  de_mirage: { A: 9, B: 25 }, de_inferno: { A: 18, B: 28 }, de_dust2: { A: 24, B: 34 }, de_ancient: { A: 8, B: 31 },
  de_anubis: { A: 14, B: 27 }, de_nuke: { A: 7, B: 31 }, de_train: { A: 14, B: 20 },
};
/** O mesmo no mapa de verdade, onde o caminho contorna parede e o time se junta na porta: mediana em rounds jogados na engine. */
const ENGINE_LEAD_SECONDS: Record<MapId, Record<Bomb, number>> = {
  de_mirage: { A: 26, B: 33 }, de_inferno: { A: 29, B: 30 }, de_dust2: { A: 35, B: 30 }, de_ancient: { A: 20, B: 26 },
  de_anubis: { A: 21, B: 21 }, de_nuke: { A: 19, B: 27 }, de_train: { A: 22, B: 38 },
};
/** Quantos segundos antes o time sai no mapa de verdade para plantar na mesma hora. */
export const engineHeadStart = (mapId: MapId, site: Bomb): number => ENGINE_LEAD_SECONDS[mapId][site] - EXECUTE_LEAD_SECONDS[mapId][site];
export const EXECUTE_CLOCK_RANGE = { min: 25, max: 95 } as const;
/** Limites do minerador: rápido até 45 s, médio até 75 s. */
const TEMPO_RANGE: Record<TrTempo, [number, number]> = { fast: [0, 45], mid: [45, 75], late: [75, Infinity] };

const curveOf = (q: FullQuantiles): [p: number, sec: number][] =>
  [[0.1, q.p10], [0.25, q.p25], [0.5, q.p50], [0.75, q.p75], [0.9, q.p90]];

function interpolate(points: [number, number][], x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

/**
 * Tempo de plant pela inversa da distribuição real, interpolada entre os quantis. Não sai de p10..p90: fora disso não há
 * dado. Com tempo, sorteia só dentro da faixa dele; se a faixa inteira fica abaixo do p10, devolve o p10.
 */
export function samplePlantTime(mapId: DemoMapId, site: Bomb, rng: Rng, tempo?: TrTempo): number {
  const curve = curveOf(getDemoPlaybook(mapId).tr.plantTimeSec[site]);
  const cdf = (sec: number) => interpolate(curve.map(([p, s]) => [s, p]), sec);
  const [lo, hi] = tempo ? TEMPO_RANGE[tempo].map(cdf) : [0.1, 0.9];
  return interpolate(curve, lo + (hi - lo) * rng());
}

/** Segundo do round em que sai o primeiro contato, pela distribuição real do mapa. */
export const sampleFirstContact = (mapId: DemoMapId, rng: Rng): number =>
  interpolate(curveOf(getDemoPlaybook(mapId).combat.firstContactSec), 0.05 + 0.9 * rng());

/**
 * Onde o TR passa o pós-plant nas demos do Major, por bomb: parte do tempo parado em cada callout. Metade da vida longe da
 * bomba, cruzando a mira das entradas. Os mapas sem demo ficam com a conta de `holdSite`.
 */
const POSTPLANT: Partial<Record<MapId, Record<'A' | 'B', readonly (readonly [callout: string, share: number])[]>>> = {
  de_ancient: {
    A: [['BombsiteA', 0.53], ['SideHall', 0.17], ['MainHall', 0.14], ['CTSpawn', 0.13]],
    B: [['BombsiteB', 0.28], ['Alley', 0.22], ['Ramp', 0.2], ['SideEntrance', 0.12], ['TSideUpper', 0.07]],
  },
  de_dust2: {
    A: [['BombsiteA', 0.29], ['ShortStairs', 0.17], ['ExtendedA', 0.09], ['Catwalk', 0.09], ['TopofMid', 0.08], ['LongDoors', 0.06], ['ARamp', 0.04]],
    B: [['BombsiteB', 0.55], ['Hole', 0.19], ['BDoors', 0.08], ['TRamp', 0.07]],
  },
  de_inferno: {
    A: [['BombsiteA', 0.46], ['Pit', 0.24], ['Middle', 0.16], ['Balcony', 0.12]],
    B: [['BombsiteB', 0.75], ['Banana', 0.14], ['Ruins', 0.09]],
  },
  de_mirage: {
    A: [['TRamp', 0.39], ['PalaceAlley', 0.27], ['BombsiteA', 0.19], ['House', 0.08]],
    B: [['BombsiteB', 0.57], ['Truck', 0.18], ['BackAlley', 0.06], ['Catwalk', 0.06], ['Apartments', 0.05]],
  },
};
export const postplantHolds = (mapId: MapId, site: 'A' | 'B') => POSTPLANT[mapId]?.[site] ?? null;

/** Segundo do round em que aquele lado gasta aquela granada, pelas demos do mapa. `u` vai de 0 a 1. */
export function throwTime(mapId: DemoMapId, side: Side, kind: UtilityId, u: number): number {
  const q = getDemoPlaybook(mapId).utility.throwTimeSec[`${side === 'TR' ? 't' : 'ct'}:${kind}`];
  if (!q) return 0;
  return interpolate([[0, q.p25 * 0.6], [0.25, q.p25], [0.5, q.p50], [0.75, q.p75], [1, q.p75 * 2 - q.p50]], u);
}

/**
 * Zona de cada callout na régua do minerador (scripts/cs2_demo_zones.py): é com ela que as demos contam onde saiu a
 * primeira briga, e o motor precisa medir igual para acertar a proporção. demoPlaybooks.test.ts confere as duas.
 */
export const DEMO_ZONES: Record<MapId, Record<Zone, string>> = {
  de_mirage: { A: 'BombsiteA PalaceInterior PalaceAlley Scaffolding TRamp Stairs Jungle Connector CTSpawn House Balcony', M: 'Middle TopofMid Catwalk SnipersNest Ladder Underpass SideAlley TSpawn', B: 'BombsiteB Apartments Truck Shop BackAlley' },
  de_inferno: { A: 'BombsiteA Pit Library Arch Balcony Graveyard Quad TopofMid', M: 'Middle SecondMid Bridge Deck Upstairs Apartments TSpawn LowerMid Kitchen Underpass TRamp BackAlley', B: 'BombsiteB Banana Ruins CTSpawn' },
  de_dust2: { A: 'BombsiteA LongA LongDoors ARamp UnderA ExtendedA Pit Side OutsideLong ShortStairs', M: 'Middle TopofMid MidDoors Catwalk TSpawn CTSpawn TRamp', B: 'BombsiteB UpperTunnel LowerTunnel TunnelStairs OutsideTunnel BDoors Hole' },
  de_ancient: { A: 'BombsiteA MainHall SideHall House Outside CTSpawn', M: 'Middle TopofMid TSpawn Water Tunnel Ruins TSideUpper', B: 'BombsiteB Ramp Alley SideEntrance TSideLower' },
  de_anubis: { A: 'BombsiteA Main Fountain Walkway Heaven Tunnel TunnelStairs CTSpawn CTSideUpper', M: 'Middle MidDoors Bridge TSpawn Street TStairs Canal TSideUpper Water Ruins', B: 'BombsiteB OutsideLong BackofB Alley Connector PalaceInterior Bricks LowerTunnel SnipersNest' },
  de_nuke: { A: 'BombsiteA Heaven Hell Hut HutRoof Rafters Mini LockerRoom Observation Roof Lobby Squeaky Vending Trophy Control Crane Catwalk', M: 'Outside Secret Garage Silo TSpawn Vents', B: 'BombsiteB Ramp Tunnels Decon Admin CTSpawn' },
  de_train: { A: 'BombsiteA Ivy Tunnels ElectricalBox Dumpster Alley TMain TStairs TSpawn TSideUpper LongDog', M: 'Connector CTSpawn', B: 'BombsiteB Entrance BackofB' },
};
const demoZoneCache = new Map<MapId, Map<string, Zone>>();
/** Zona do callout pela régua das demos, ou nada se o minerador não lista o callout. */
export function demoZoneOf(mapId: MapId, callout: string): Zone | undefined {
  let table = demoZoneCache.get(mapId);
  if (!table) {
    table = new Map(Object.entries(DEMO_ZONES[mapId]).flatMap(([zone, names]) => names.split(' ').map((n) => [n, zone as Zone] as const)));
    demoZoneCache.set(mapId, table);
  }
  return table.get(callout);
}

/** Zona do mapa em que sai o primeiro contato, na proporção das demos. */
export function sampleFirstZone(mapId: DemoMapId, rng: Rng): Zone {
  const zones: Zone[] = ['A', 'M', 'B'];
  const share = getDemoPlaybook(mapId).combat.firstContactZone;
  return zones[weightedIndex(rng, zones.map((zone) => share[zone] ?? 0))];
}

/** Relógio regressivo em que o execute precisa começar para plantar naquele tempo, dentro de uma faixa jogável. */
export function executeAtClock(plantTimeSec: number, mapId: MapId, site: Bomb): number {
  const clock = DEMO_ROUND_SECONDS - plantTimeSec + EXECUTE_LEAD_SECONDS[mapId][site];
  return Math.min(EXECUTE_CLOCK_RANGE.max, Math.max(EXECUTE_CLOCK_RANGE.min, clock));
}

/** Entradas reais do bomb, só com callouts que são nós. */
export function entryRoutes(mapId: MapId, site: Bomb): TrEntryRoute[] {
  return getDemoPlaybook(mapId).tr.entryRoutes[site]
    .map(({ k, share }) => ({ nodes: k.split('+').filter((n) => nodesOf(mapId).has(n)), share }))
    .filter((r) => r.nodes.length > 0);
}

/** Granadas reais do execute, da mais comum para a menos, só as que caem em nós. */
export function executeUtility(mapId: MapId, site: Bomb): TrUtility[] {
  const { tr } = getDemoPlaybook(mapId);
  return tr.executeUtility[site].flatMap(({ k, share }) => {
    const [type, target] = k.split(':') as [UtilityId, string];
    if (!nodesOf(mapId).has(target)) return [];
    const origin = tr.utilityOrigin[`${site}:${k}`];
    return [{ type, target, share, ...(origin && nodesOf(mapId).has(origin) ? { origin } : {}) }];
  });
}

const TEMPO_LABEL: Record<TrTempo, string> = { fast: 'rápido', mid: 'médio', late: 'lento' };
const SHAPE_LABEL: Record<TrShape, string> = { grouped: 'agrupado', split: 'split', default: 'default', late: 'saída tardia' };

/** Parte dos ataques que os profissionais levam ao A neste mapa. */
export function demoAttackShare(mapId: MapId): number {
  const { A, B } = getDemoPlaybook(mapId).tr.plantSite;
  return A / (A + B);
}

/**
 * Sorteia bomb, ritmo e forma pelas frequências reais daquela compra. Com fixedSite, o bomb já veio do plano. `rush` é a
 * parte das ecos em que este time corre junto.
 */
export function pickTrStrat(mapId: MapId, buy: DemoBuy, rng: Rng, fixedSite?: Bomb, called?: { shape?: TrShape; tempo?: TrTempo }, rush?: number): TrStrat {
  const { tr } = getDemoPlaybook(mapId);
  const site = fixedSite ?? pickKey(tr.plantSite, rng);
  const tempos = tr.tempoByBuy[buy] ?? tr.tempoByBuy.gun!;
  const usual = rush === undefined || buy !== 'eco' ? pickKey(tempos, rng) : rng() < rush ? 'fast' : pickKey({ ...tempos, fast: 0 }, rng);
  const tempo = called?.tempo ?? usual;
  const drawn = pickKey(tr.earlyShapeByBuy[buy] ?? tr.earlyShape, rng);
  const shape = called?.shape ?? drawn;
  const plantTimeSec = samplePlantTime(mapId, site, rng, tempo);
  const routes = entryRoutes(mapId, site);
  const entry = routes.length ? routes[weightedIndex(rng, routes.map((r) => r.share))] : null;
  return {
    site, tempo, shape, plantTimeSec, executeAtClockSec: executeAtClock(plantTimeSec, mapId, site), entry, entryRoutes: routes,
    utility: executeUtility(mapId, site), label: `${site} ${TEMPO_LABEL[tempo]} • ${SHAPE_LABEL[shape]}`,
  };
}

// ─── Combate ─────────────────────────────────────────────────────────────────

export const demoHeadshotRate = (mapId: DemoMapId, side: Side): number =>
  getDemoPlaybook(mapId).combat.headshotRate[DEMO_SIDE[side]];

const byZone = (values: Record<string, number>, side: Side): Partial<Record<Zone, number>> =>
  Object.fromEntries(ZONES.flatMap((z) => {
    const value = values[`${DEMO_SIDE[side]}:${z}`];
    return value === undefined ? [] : [[z, value]];
  }));

/** Como os profissionais atiram e se posicionam neste mapa, para a camada 3D e a transmissão. */
export function getDemoCombatTelemetry(mapId: DemoMapId): DemoCombatTelemetry {
  const { combat, telemetry: t } = getDemoPlaybook(mapId);
  return {
    headshotRate: { TR: combat.headshotRate.t, CT: combat.headshotRate.ct },
    tradeRate: { TR: combat.tradeRate.t, CT: combat.tradeRate.ct },
    tradeTimeSec: combat.tradeTimeSec,
    counterStrafeShare: t.counterStrafeShare, stillAtShotShare: t.stillAtShotShare,
    duckAtShotShare: t.duckAtShotShare, duckAtKillShare: t.duckAtKillShare,
    speedAtShotUps: t.speedAtShotUps, timeToKillSec: t.timeToKillSec,
    yawChangePerSecDeg: t.yawChangePerSecDeg, pitchAtShotDeg: t.pitchAtShotDeg,
    pitchByZone: { TR: byZone(t.pitchMedianByZoneSide, 'TR'), CT: byZone(t.pitchMedianByZoneSide, 'CT') },
    duckByZone: { TR: byZone(t.duckShareByZoneSide, 'TR'), CT: byZone(t.duckShareByZoneSide, 'CT') },
    sample: { demos: t.demFiles, rounds: t.demRounds },
  };
}
