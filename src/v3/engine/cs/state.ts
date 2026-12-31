// O estado da engine: tudo que decide o próximo instante cabe aqui, em objetos rasos que a partida copia a cada passo.
import type { LethalNade, Side, UtilityId, WeaponId } from '../../types.ts';
import type { Body } from './body.ts';
import type { DemoLog } from './demo.ts';
import type { Ground, LineUp, Watch } from './ground.ts';
import { GUNS, KNIFE_TOP, NADE_TOP } from './guns.ts';
import type { Armor, Gun } from './guns.ts';
import type { EngineWorld, Vec } from './world.ts';
import * as exact from '../exact.ts';

/** Trinta passos por segundo: o bastante para um strafe curto e para a mira. O tiro tem hora própria dentro do passo. */
export const TICK = 1 / 30;

export type Hand = 'gun' | 'knife' | 'c4' | UtilityId;
/** go anda pela rota; hold segura o ângulo; pace dá uma volta curta e fica; fight atira; cover se esconde; toss joga granada; bomb está com a mão na C4. */
export type Mode = 'go' | 'hold' | 'pace' | 'fight' | 'cover' | 'toss' | 'bomb';
export type Task = 'hold' | 'plant' | 'defuse' | 'fetch' | 'hide';

/**
 * Granada pedida pelo time ou pela situação. `by` é até quando ela ainda interessa. `run` solta sem parar de andar, `jump`
 * solta no pulo. `pro` é um arremesso das demos ou da jogada: ele vai até o lugar certo e repete.
 */
export interface Toss { kind: UtilityId; x: number; y: number; z: number; by: number; yaw: number; pitch: number; speed: number; at: number; run?: boolean; jump?: boolean; pro?: LineUp; /** A quantos metros do ponto a mão puxa a granada. */ pull?: number }

/** Jeito de abrir uma quina: o ombro sai e volta; a lenta vai no shift; a curta freia logo depois da linha; a larga é na corrida. */
export type PeekKind = 'shoulder' | 'slow' | 'short' | 'wide';
/** Quina que ele está abrindo: o ponto que vai aparecer, de onde saiu, quando ganhou a linha (-1 = ainda não) e até quando vale. */
export interface Peek { kind: PeekKind; x: number; y: number; z: number; cell: number; from: number; open: number; by: number }

export interface Bot extends Body {
  i: number;
  side: Side;
  alive: boolean;
  hp: number;
  armor: Armor;
  /** Habilidade do momento: carta, forma, humor e bônus. */
  skill: number;
  /** Somado à chance de procurar a cabeça. */
  tapper: number;
  gun: WeaponId;
  ammo: number;
  hand: Hand;
  /** Instante em que a mão fica pronta: saque, recarga, luneta. */
  ready: number;
  reloading: boolean;
  scoped: boolean;

  yaw: number;
  pitch: number;
  yawRate: number;
  pitchRate: number;
  /** Erro da mão agora, em radianos. */
  errYaw: number;
  errPitch: number;

  /** Instante do próximo tiro possível, tiros da rajada e quantos ela terá. */
  nextShot: number;
  shots: number;
  burst: number;
  /** Erro somado pelos tiros. */
  heat: number;
  /** Parte do recuo que ele compensa nesta rajada, e o desvio de lado. */
  pull: number;
  drift: number;
  /** Quanto a mira está abaixo do alvo agora para segurar o recuo, em radianos. */
  comp: number;
  /** Já chegou ao abrigo para onde correu. */
  hid: boolean;
  /** Balas que ainda saem depois que o alvo caiu. */
  spill: number;
  /** Até que parte da velocidade máxima ele aceita dar o primeiro tiro desta rajada. */
  haste: number;
  /** A quantos metros do alvo a mira precisa estar para sair a primeira bala. */
  early: number;
  /** Mira na cabeça nesta rajada. */
  high: boolean;

  /** Por inimigo: o que se vê dele (1 cabeça, 2 peito, 4 e 8 ombros), quanto já o notou e desde quando o conhece. */
  vis: number[];
  notice: number[];
  since: number[];
  foe: number;
  /** Última vez que viu o alvo. */
  foeSeen: number;
  /** Cego até aqui. */
  blind: number;
  /** Último dano levado e de quem. */
  hurtAt: number;
  hurtBy: number;
  /** Parte da velocidade que a última bala ainda segura. */
  brake: number;

  mode: Mode;
  /** Até quando vale a decisão atual. */
  until: number;
  /** Lado do strafe, -1 a 1, e até quando. */
  dodge: number;
  dodgeUntil: number;
  crouch: boolean;

  /** Ponto do mundo para onde olha, e até quando. */
  lookX: number;
  lookY: number;
  lookZ: number;
  lookUntil: number;

  task: Task;
  /** Callout do destino atual e se ele já é parte da execução: mudou, escolhe outro ponto. */
  post: string;
  /** Rota da partida que gerou `via`, e as células a passar antes do destino. */
  road: string;
  via: number[];
  /** Célula do callout de destino e do ponto exato nele. */
  mark: number;
  goal: number;
  watch: Watch[];
  /** O time mandou esperar aqui. */
  wait: boolean;
  /** O técnico mandou este segurar: espera quieto, sem mostrar o ombro. */
  still?: boolean;
  arrived: boolean;
  /** Parte do caminho que se faz no shift neste momento do round: a tática diz. */
  shy: number;
  /** Este trecho é no shift, e até quando. */
  sneak: boolean;
  gaitUntil: number;
  /** Lado do último passo de quem segura, ou desvio de quem anda com a arma na mão, e até quando. */
  sway: number;
  swayUntil: number;
  /** Passinhos que faltam na série, e quando troca de canto. */
  beats: number;
  moveAt: number;
  /** Quina que está abrindo, e a partir de quando pensa na próxima. */
  peek: Peek | null;
  peekAt: number;
  /** Tiros que faltam na rajada às cegas. */
  blindfire: number;
  /** Emenda outro pulo quando cair. */
  bounce: boolean;
  /** Pressa: execução, troca, retomada. */
  rush: boolean;
  /** Já procura briga. Antes da hora ele espia, atira e recua em vez de ir até o fim. */
  bold: boolean;
  /** Já esperou o inimigo abrir: até aqui, segue andando mesmo sabendo dele. */
  brave: number;
  /** Até quando vai abrir o ângulo de um companheiro em briga, e a chance de ele ir. */
  aid?: number;
  help?: number;
  /** Ficou sozinho: até quando vai ao encontro do companheiro mais perto. */
  joining?: number;
  /** Falta um triz para plantar ou desarmar: não solta nem tomando tiro. */
  stick: boolean;
  /** O fogo o pegou e ele está correndo para fora. */
  scald?: boolean;
  /** Para onde pisa agora, e quando refaz a conta. */
  stepX: number;
  stepZ: number;
  stepAt: number;
  /** Borda de onde sai o pulo ou a queda, e onde se cai. */
  edge: number;
  land: number;
  /** Lado do corredor que prefere, -1 a 1. */
  bias: number;
  /** Há quanto tempo quer andar e não sai do palmo em que está, e onde é esse palmo. */
  stuck: number;
  stuckX: number;
  stuckZ: number;

  nades: UtilityId[];
  /** A partir de quando ele quer gastar cada uma de `nades`, na mesma ordem. */
  ripe: number[];
  toss: Toss | null;
  c4: boolean;
  /** Célula para onde recua quando se esconde, e quando começou a corrida. */
  refuge: number;
  fled?: number;
}

/** Segundo que nunca chega: a granada fica guardada com o dono até a hora dela. */
export const KEPT = 999;

/** Destino de quem espera a hora da porta no lugar de onde a granada dele sai. */
export const DOOR_POST = 'porta';
export const atDoor = (b: Bot): boolean => b.post === DOOR_POST && b.arrived;

/** O time quer esta granada naquele callout. */
export interface Ask {
  side: Side;
  kind: UtilityId;
  landmark: string;
  /** Quem joga. Sem ele, ou com ele fora do round, vai o mais perto que a tiver. */
  by?: number;
  /** Segundo do round em que ela sai. Até lá quem joga guarda a granada. */
  at?: number;
  /** Até quando o pedido espera alguém livre que a tenha. */
  until?: number;
  /** Segundos que quem entra espera por ela. Sem ele, o tempo de a fumaça abrir. */
  hold?: number;
  /** O arremesso ensaiado. O dono espera a hora no lugar de onde ele sai: a da porta, com a execução já em andamento. */
  pro?: LineUp;
  /** Sai na largada da jogada, com o time ainda nos pontos de espera. */
  early?: boolean;
  /** Quantas dessa o dono tinha quando foi jogar. Se uma troca de tiro o interrompe, ele volta a ela depois. */
  sent?: number;
}

/** Granada no ar. `tx` e `tz` são onde quem jogou quer que ela abra. */
export interface Nade { id: number; kind: UtilityId; by: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; pop: number; tx: number; tz: number }
/** Fumaça ou fogo no chão. */
export interface Cloud { id: number; by: number; x: number; y: number; z: number; born: number; ends: number }

/** O que um time sabe de um inimigo. */
export interface Sighting { x: number; y: number; z: number; cell: number; t: number; seen: boolean }

export interface Hurt { to: number; by: number; damage: number; flash: boolean; t: number }

export interface Sim {
  /** Segundos desde o começo do round. */
  t: number;
  tick: number;
  seed: number;
  bots: Bot[];
  nades: Nade[];
  smokes: Cloud[];
  fires: Cloud[];
  nextId: number;
  know: Record<Side, (Sighting | null)[]>;
  /** Quem feriu quem: decide a assistência. */
  hurts: Hurt[];
  /** Granadas que o time pediu e ninguém recebeu ainda. */
  asks: Ask[];
  /** Arremessos das demos que cada lado faz neste round, se alguém passar por lá: posições em `ground.throws`. */
  book: Record<Side, number[]>;
  /** Quanto dura a flash de cada lado, em partes da normal. */
  flash: Record<Side, number>;
  /** Até quando cada lado espera as próprias fumaças abrirem antes de entrar. */
  pack: Record<Side, number>;
  /** O round acabou: ninguém mais atira. */
  over: boolean;
  /** C4 no chão, plantada ou caída. */
  bomb: (Vec & { cell: number; planted: boolean }) | null;
  /** Quadros e eventos para a tela. Sem ele a partida corre igual. */
  log: DemoLog | null;
  /** Quantos quadros e eventos deste registro são desta partida. */
  frames: number;
  events: number;
}

/** O que a engine avisa a quem conta a partida. */
export interface Report {
  damage(by: number, to: number, amount: number): void;
  /** `nade` diz qual granada matou; sem ela, foi a arma da mão. */
  kill(by: number, to: number, headshot: boolean, throughSmoke: boolean, assist: number, flashAssist: boolean, nade?: LethalNade): void;
  /** Saiu um tiro de `by` na direção de `at`. */
  shot(by: number, at: number): void;
}

/** O mundo da partida. `record` guarda os quadros de quem está assistindo; em número, quantos segundos o registro já nasce com lugar. */
export interface Stage { world: EngineWorld; ground: Ground; record?: boolean | number }

export const gunOf = (b: Bot): Gun => GUNS[b.gun];
export const opposite = (b: Bot): Side => (b.side === 'TR' ? 'CT' : 'TR');
/** Metros até o inimigo vivo mais perto. Só decide passo e arma na mão, coisa que o jogador sabe pelo mapa. */
export function nearestEnemy(s: Sim, b: Bot): number {
  let least = 999;
  for (const e of s.bots) if (e.alive && e.side !== b.side) least = Math.min(least, exact.hypot(e.x - b.x, e.z - b.z));
  return least;
}

/** O time não sabe de ninguém a menos de `metres` nos últimos `seconds`. */
export function quiet(s: Sim, b: Bot, metres: number, seconds: number): boolean {
  return s.bots.every((e) => {
    const k = s.know[b.side][e.i];
    return !k || !e.alive || e.side === b.side || s.t - k.t > seconds || exact.hypot(k.x - b.x, k.z - b.z) > metres;
  });
}
export const topSpeed = (b: Bot): number => {
  if (b.hand === 'knife' || b.hand === 'c4') return KNIFE_TOP;
  if (b.hand !== 'gun') return NADE_TOP;
  const g = GUNS[b.gun];
  return b.scoped && g.scope ? g.scope.top : g.top;
};

/** Mesmo gerador da partida (mulberry32), com a semente guardada no estado. */
export function roll(s: Sim): number {
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** Normal de média zero e desvio um. */
export const gauss = (s: Sim): number => (roll(s) + roll(s) + roll(s) + roll(s) - 2) * 1.7320508;
export const between = (s: Sim, a: number, b: number): number => a + (b - a) * roll(s);
/** Duração como as das demos: metade abaixo da mediana, e de vez em quando uma bem longa. */
export const lasting = (s: Sim, median: number, spread: number): number => median * exact.exp(gauss(s) * spread);

export interface BotSpec {
  side: Side;
  skill: number;
  gun: WeaponId;
  armor: Armor;
  hp?: number;
  tapper?: number;
  nades?: UtilityId[];
  ripe?: number[];
  cell: number;
  yaw?: number;
}

export function createSim(world: EngineWorld, seed: number, specs: BotSpec[], log: DemoLog | null = null): Sim {
  const s: Sim = {
    t: 0, tick: 0, seed: seed | 0, bots: [], nades: [], smokes: [], fires: [], nextId: 1,
    know: { TR: specs.map(() => null), CT: specs.map(() => null) }, hurts: [], asks: [], book: { TR: [], CT: [] }, flash: { TR: 1, CT: 1 }, pack: { TR: 0, CT: 0 }, over: false, bomb: null, log, frames: 0, events: 0,
  };
  s.bots = specs.map((p, i): Bot => {
    const yaw = p.yaw ?? 0;
    const x = world.cellX(p.cell);
    const z = world.cellZ(p.cell);
    const y = world.cellY(p.cell);
    return {
      i, side: p.side, alive: true, hp: p.hp ?? 100, armor: p.armor, skill: p.skill, tapper: p.tapper ?? 0, gun: p.gun, ammo: GUNS[p.gun].mag, hand: 'gun', ready: 0,
      reloading: false, scoped: false, x, y, z, vx: 0, vz: 0, cell: p.cell, low: 0, hop: null,
      yaw, pitch: 0, yawRate: 0, pitchRate: 0, errYaw: 0, errPitch: 0, nextShot: 0, shots: 0, burst: 0, heat: 0, pull: 1, drift: 0, comp: 0, hid: false, spill: 0, haste: 0.33, early: 0.2, high: true,
      vis: specs.map(() => 0), notice: specs.map(() => 0), since: specs.map(() => -9), foe: -1, foeSeen: -9, blind: -1, hurtAt: -9, hurtBy: -1, brake: 0,
      mode: 'hold', until: 0, dodge: 0, dodgeUntil: 0, crouch: false,
      lookX: x + exact.sin(yaw) * 10, lookY: y + 1.6, lookZ: z + exact.cos(yaw) * 10, lookUntil: 0,
      task: 'hold', post: '', road: '', via: [], mark: p.cell, goal: p.cell, watch: [], wait: false, arrived: true, shy: 0, sneak: false, gaitUntil: 0, sway: 1, swayUntil: 0, beats: 0, moveAt: 0, peek: null, peekAt: 0, blindfire: 0, bounce: false, rush: false, bold: true, brave: 0, stick: false,
      stepX: x, stepZ: z, stepAt: 0, edge: -1, land: -1, bias: 0, stuck: 0, stuckX: x, stuckZ: z, nades: [...(p.nades ?? [])], ripe: (p.nades ?? []).map((_, k) => p.ripe?.[k] ?? 0), toss: null, c4: false, refuge: -1,
    };
  });
  for (const b of s.bots) b.bias = roll(s) * 2 - 1;
  return s;
}

/** Cópia que pode seguir outro futuro. O registro é o mesmo: cada cópia sabe até onde ele é dela. */
export function cloneSim(s: Sim): Sim {
  return {
    ...s,
    bots: s.bots.map((b) => ({ ...b, vis: [...b.vis], notice: [...b.notice], since: [...b.since], via: [...b.via], nades: [...b.nades], ripe: [...b.ripe] })),
    nades: s.nades.map((n) => ({ ...n })),
    smokes: [...s.smokes],
    fires: [...s.fires],
    know: { TR: [...s.know.TR], CT: [...s.know.CT] },
    hurts: [...s.hurts],
    asks: [...s.asks],
    book: { ...s.book },
    flash: { ...s.flash },
    pack: { ...s.pack },
  };
}
