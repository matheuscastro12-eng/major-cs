// Oficina das peças de cenário: portas, janelas, caixas, carros, cabos. Cada peça é geometria em metros com acabamento
// (que foto e que brilho ela tem), cor por vértice e UV em metros. Quem junta tudo e assa a luz é scripts/bake-light.
import * as THREE from 'three';
import { FINISH_NAMES, FINISHES } from './finishes.ts';
import type { Finish } from './finishes.ts';

export { FINISH_NAMES, FINISHES } from './finishes.ts';
export type { Finish, FinishInfo } from './finishes.ts';

export type Vec3 = readonly [number, number, number];
export type Rand = () => number;

/** Lâmpada de verdade para o traçador de luz: posição no mundo, intensidade por cor e, se for facho, para onde aponta. */
export interface KitLamp { at: Vec3; color: Vec3; aim?: Vec3; edge?: number }

/** Malha pronta: um vértice por canto, com índice. */
export interface KitMesh {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  /** Cor linear, 0..1. */
  color: Float32Array;
  finish: Uint8Array;
  index: Uint32Array;
  /** Quanto cada vértice balança ao vento, em metros. Sem isto, nada se mexe. */
  sway?: Float32Array;
}

/** Balanço de um ponto, em metros: posição no espaço da peça e acabamento. */
export type Blow = (at: THREE.Vector3, finish: Finish) => number;

const UP = new THREE.Vector3(0, 1, 0);

export interface BoxOptions {
  /** Faces que não aparecem, como '-z -y' (encostada na parede e no chão): saem da malha, e desse lado não há chanfro. */
  hide?: string;
  /** Em quantos pedaços cortar cada eixo: a luz é gravada por vértice. */
  cuts?: Vec3;
  /** Multiplica a cor da quina: acima de 1 = gasta e clara, abaixo = encardida. */
  edge?: number;
}

/** Caixa com as quinas chanfradas: a quina pega luz e a peça deixa de parecer papelão. Medida externa w x h x d, centro na origem. */
export function bevelBox(w: number, h: number, d: number, bevel = 0.01, { hide = '', cuts = [1, 1, 1], edge = 1 }: BoxOptions = {}): THREE.BufferGeometry {
  const b = Math.max(0, Math.min(bevel, w * 0.45, h * 0.45, d * 0.45));
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const half = [w / 2, h / 2, d / 2];
  const gone = (k: number, s: number) => hide.includes(`${s < 0 ? '-' : '+'}${'xyz'[k]}`);
  // Onde a face vizinha saiu, a peça encosta em outra e vai até o fim.
  const reach = (k: number, s: number) => (gone(k, s) ? half[k] : half[k] - b);
  /** Ponto da face `k` do lado `s`; `t` = lugar 0..1 nos outros eixos. */
  const spot = (k: number, s: number, t: Vec3) => [0, 1, 2].map((i) => (i === k ? s * half[k] : -reach(i, -1) + (reach(i, 1) + reach(i, -1)) * t[i]));
  const axis = (k: number, s: number) => [0, 1, 2].map((i) => (i === k ? s : 0));
  const face = (points: number[][], n: number[][], shade: number) => {
    const at = position.length / 3;
    points.forEach((p, i) => {
      position.push(...p);
      normal.push(...n[i]);
      color.push(shade, shade, shade);
    });
    // Ordem pelo lado de fora.
    const [u, v] = [1, 2].map((q) => points[q].map((c, k) => c - points[0][k]));
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const mean = [0, 1, 2].map((k) => n.reduce((sum, m) => sum + m[k], 0));
    const out = cross[0] * mean[0] + cross[1] * mean[1] + cross[2] * mean[2] >= 0;
    for (const [i, j, k] of points.length === 3 ? [[0, 1, 2]] : [[0, 1, 2], [0, 2, 3]]) index.push(at + i, at + (out ? j : k), at + (out ? k : j));
  };
  for (let k = 0; k < 3; k++) {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3];
    const t = (ti: number, tj: number, tk = 0) => { const r = [0, 0, 0]; r[i] = ti; r[j] = tj; r[k] = tk; return r as unknown as Vec3; };
    for (const s of [-1, 1]) {
      if (!gone(k, s)) {
        const n = Array.from({ length: 4 }, () => axis(k, s));
        for (let p = 0; p < cuts[i]; p++) for (let q = 0; q < cuts[j]; q++) {
          const [p0, p1, q0, q1] = [p / cuts[i], (p + 1) / cuts[i], q / cuts[j], (q + 1) / cuts[j]];
          face([spot(k, s, t(p0, q0)), spot(k, s, t(p1, q0)), spot(k, s, t(p1, q1)), spot(k, s, t(p0, q1))], n, 1);
        }
      }
      // Chanfro das quatro arestas paralelas a k.
      for (const e of [-1, 1]) {
        if (b < 1e-4 || gone(i, s) || gone(j, e)) continue;
        const [a, c] = [(m: number) => spot(i, s, t(0, e < 0 ? 0 : 1, m)), (m: number) => spot(j, e, t(s < 0 ? 0 : 1, 0, m))];
        const n = [axis(i, s), axis(i, s), axis(j, e), axis(j, e)];
        for (let m = 0; m < cuts[k]; m++) face([a(m / cuts[k]), a((m + 1) / cuts[k]), c((m + 1) / cuts[k]), c(m / cuts[k])], n, edge);
      }
    }
  }
  if (b >= 1e-4) for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    if (gone(0, x) || gone(1, y) || gone(2, z)) continue;
    const t = [x, y, z].map((s) => (s < 0 ? 0 : 1)) as unknown as Vec3;
    face([spot(0, x, t), spot(1, y, t), spot(2, z, t)], [axis(0, x), axis(1, y), axis(2, z)], edge);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  if (edge !== 1) geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

/** Tábuas da foto wood_planks: meio e largura em metros, contando da primeira linha da imagem. */
const PHOTO_BOARDS: readonly (readonly [number, number])[] = [
  [0.088, 0.176], [0.251, 0.148], [0.404, 0.157], [0.549, 0.132], [0.681, 0.133], [0.827, 0.157], [0.971, 0.132], [1.104, 0.133], [1.235, 0.128],
];

/** Largura `across` (medida do meio da peça) dentro de uma tábua só da foto: nenhuma junta pintada corta a madeira modelada. */
export function boardU(pick: number, across: number, width: number): number {
  const [middle, wide] = PHOTO_BOARDS[Math.abs(Math.floor(pick)) % PHOTO_BOARDS.length];
  return middle + across * Math.min(1, (wide * 0.9) / Math.max(width, 1e-3));
}

/** UV em metros pela face mais de frente; `grain` diz o eixo do veio (padrão: o lado mais comprido); `pick` escolhe a tábua da foto. */
function metricUv(geometry: THREE.BufferGeometry, grain?: 0 | 1 | 2, pick?: number): Float32Array {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()).toArray();
  const middle = geometry.boundingBox!.getCenter(new THREE.Vector3()).toArray();
  const long = grain ?? size.indexOf(Math.max(...size));
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)];
    const m = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs);
    const face = m.indexOf(Math.max(...m));
    const [a, b] = [0, 1, 2].filter((k) => k !== face);
    const along = b === long || (a !== long && b === 1) ? b : a;
    const across = along === a ? b : a;
    uv.set([pick === undefined ? at[across] + face * 0.37 : boardU(pick + face * 5, at[across] - middle[across], size[across]), at[along]], i * 2);
  }
  return uv;
}

/** Pinta um vértice: posição e normal no espaço da peça (origem do último `at`, metros) e a cor linear, que pode mudar. */
export type Paint = (at: THREE.Vector3, normal: THREE.Vector3, color: THREE.Color) => void;

export interface PartOptions extends BoxOptions {
  /** Giro da peça em volta do próprio centro, em radianos (x, y, z). */
  turn?: Vec3;
  /** Chanfro das quinas em metros. */
  bevel?: number;
  /** Multiplica a cor, para variar tábua a tábua. */
  shade?: number;
  /** Eixo do veio ou do desenho da foto. */
  grain?: 0 | 1 | 2;
  /** Empurra o desenho da foto, para duas tábuas iguais não saírem gêmeas. */
  shift?: number;
  /** Entorta a peça antes de colocar: recebe cada ponto no espaço dela. */
  bend?: (at: THREE.Vector3) => void;
  /** Pintura só desta peça, depois da de `weather`. */
  paint?: Paint;
  /** Madeira com a foto inteira, juntas e tudo (chapa grande); o normal é cada peça caber numa tábua da foto. */
  wide?: boolean;
  /** Fica de fora da poeira e da sujeira de `weather`: fundo escuro, vidro, lâmpada. */
  clean?: boolean;
}

const isWood = (finish: Finish) => FINISHES[finish].photo === 'wood_planks';

export class Kit {
  readonly lamps: KitLamp[] = [];
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  private readonly finish: number[] = [];
  private readonly sway: number[] = [];
  private readonly index: number[] = [];
  private frame = new THREE.Matrix4();
  /** Inverso do último `at`: leva do mundo para o espaço da peça. */
  private home = new THREE.Matrix4();
  private aging: Paint | null = null;
  private wind: Blow | null = null;
  private count = 0;
  private readonly saved: THREE.Matrix4[] = [];
  private readonly tint = new THREE.Color();

  /** Quantos triângulos já entraram. */
  get triangles(): number {
    return this.index.length / 3;
  }

  get vertices(): number {
    return this.position.length / 3;
  }

  /** Onde o vértice `v` caiu no mundo. */
  spot(v: number): Vec3 {
    return [this.position[v * 3], this.position[v * 3 + 1], this.position[v * 3 + 2]];
  }

  /** Os triângulos que entraram do número `from` em diante, no mundo: nove números cada. */
  since(from: number): number[] {
    return this.index.slice(from * 3).flatMap((v) => this.spot(v));
  }

  /** Põe a origem das próximas peças neste lugar do mundo. `scale` = unidades da cena por metro. */
  at(x: number, y: number, z: number, yaw = 0, scale = 1): this {
    this.frame = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(scale, scale, scale));
    this.home = this.frame.clone().invert();
    this.aging = this.wind = null;
    return this;
  }

  /** Vento em tudo que entrar a seguir; o próximo `at` desliga. */
  blow(wind: Blow | null): this {
    this.wind = wind;
    return this;
  }

  /** Poeira, sujeira e mancha de tudo que entrar a seguir; o próximo `at` desliga. */
  weather(paint: Paint | null): this {
    this.aging = paint;
    return this;
  }

  /** Dentro da peça atual: desloca e gira tudo que `work` acrescentar. Pode aninhar. */
  group(offset: Vec3, turn: Vec3 | number, work: () => void): this {
    this.saved.push(this.frame.clone());
    const euler = typeof turn === 'number' ? new THREE.Euler(0, turn, 0) : new THREE.Euler(...turn, 'YXZ');
    this.frame.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...offset), new THREE.Quaternion().setFromEuler(euler), new THREE.Vector3(1, 1, 1)));
    work();
    this.frame = this.saved.pop()!;
    return this;
  }

  /** Qualquer geometria do three, em metros. Consome a geometria. UV própria só vale se já estiver em metros (`keepUv`); atributo `sway` = balanço. */
  add(finish: Finish, geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, offset: Vec3 = [0, 0, 0], options: PartOptions & { keepUv?: boolean } = {}): this {
    const { turn, shade = 1, grain, keepUv = false, bend, paint, wide = false, clean = false } = options;
    this.count++;
    const p = geometry.getAttribute('position');
    const v = new THREE.Vector3();
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    const own = geometry.getAttribute('color');
    const swing = geometry.getAttribute('sway');
    // Sem empurrão pedido, cada madeira cai num lugar da foto; a conta é fixa, então a peça sai sempre igual.
    const wood = isWood(finish) && !wide;
    const shift = options.shift ?? (wood ? (this.count * 0.618034) % 1.3 : 0);
    const uv = keepUv && geometry.getAttribute('uv') ? (geometry.getAttribute('uv').array as ArrayLike<number>) : metricUv(geometry, grain, wood ? this.count * 7 + Math.floor(shift * 13) : undefined);
    if (bend) {
      for (let i = 0; i < p.count; i++) {
        bend(v.fromBufferAttribute(p, i));
        p.setXYZ(i, v.x, v.y, v.z);
      }
    }
    const n = geometry.getAttribute('normal');
    const place = new THREE.Matrix4().compose(new THREE.Vector3(...offset), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(turn ?? [0, 0, 0]), 'YXZ')), new THREE.Vector3(1, 1, 1)).premultiply(this.frame);
    const turnOnly = new THREE.Matrix3().getNormalMatrix(place);
    const inPiece = new THREE.Matrix4().multiplyMatrices(this.home, place);
    const turnInPiece = new THREE.Matrix3().getNormalMatrix(inPiece);
    const [at, facing, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
    this.tint.set(color).multiplyScalar(shade);
    const id = FINISH_NAMES.indexOf(finish);
    const slide = wood ? 0 : shift * 0.37;
    // A foto da madeira emenda a cada 1,3 m: a peça fica entre duas emendas, com o veio esticado se for comprida.
    let along = (value: number) => value + shift;
    if (wood) {
      let [low, high] = [Infinity, -Infinity];
      for (let i = 0; i < p.count; i++) [low, high] = [Math.min(low, uv[i * 2 + 1]), Math.max(high, uv[i * 2 + 1])];
      const long = Math.max(1e-3, high - low);
      const stretch = Math.max(0.46, Math.min(1, 1.23 / long));
      const start = 0.035 + (Math.abs(shift) % 1) * Math.max(0, 1.23 - long * stretch);
      along = (value) => start + (value - low) * stretch;
    }
    const dirt = clean ? null : this.aging;
    // Vértices iguais viram um só: a luz é gravada por vértice, e cada um custa.
    const known = new Map<string, number>();
    const seat: number[] = [];
    for (let i = 0; i < p.count; i++) {
      c.copy(this.tint);
      if (own) c.setRGB(c.r * own.getX(i), c.g * own.getY(i), c.b * own.getZ(i));
      if (dirt || paint || this.wind) at.fromBufferAttribute(p, i).applyMatrix4(inPiece);
      const loose = swing ? swing.getX(i) : this.wind?.(at, finish) ?? 0;
      if (dirt || paint) {
        facing.fromBufferAttribute(n, i).applyMatrix3(turnInPiece).normalize();
        dirt?.(at, facing, c);
        paint?.(at, facing, c);
      }
      const [s, t] = [uv[i * 2] + slide, along(uv[i * 2 + 1])];
      const key = [p.getX(i) * 2e4, p.getY(i) * 2e4, p.getZ(i) * 2e4, n.getX(i) * 200, n.getY(i) * 200, n.getZ(i) * 200, s * 2e3, t * 2e3, c.r * 500, c.g * 500, c.b * 500, loose * 1e3].map(Math.round).join();
      let to = known.get(key);
      if (to === undefined) {
        to = this.position.length / 3;
        known.set(key, to);
        v.fromBufferAttribute(p, i).applyMatrix4(place);
        this.position.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, i).applyMatrix3(turnOnly).normalize();
        this.normal.push(v.x, v.y, v.z);
        this.uv.push(s, t);
        this.color.push(Math.min(1, Math.max(0, c.r)), Math.min(1, Math.max(0, c.g)), Math.min(1, Math.max(0, c.b)));
        this.finish.push(id);
        this.sway.push(loose);
      }
      seat.push(to);
    }
    const index = geometry.getIndex();
    // Triângulo sem área (ponta de cone, folha, pedra) não desenha nada: fica de fora.
    const [e, f, g] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < (index ? index.count : p.count); i += 3) {
      const [j, k, l] = [0, 1, 2].map((o) => seat[index ? index.getX(i + o) : i + o]);
      if (j === k || k === l || l === j) continue;
      e.fromArray(this.position, j * 3);
      f.fromArray(this.position, k * 3).sub(e);
      g.fromArray(this.position, l * 3).sub(e);
      if (f.cross(g).lengthSq() > 1e-16) this.index.push(j, k, l);
    }
    geometry.dispose();
    return this;
  }

  /** Caixa de quinas chanfradas; `offset` é o centro dela. */
  box(finish: Finish, [w, h, d]: Vec3, color: THREE.ColorRepresentation, offset: Vec3 = [0, 0, 0], options: PartOptions = {}): this {
    return this.add(finish, bevelBox(w, h, d, options.bevel ?? Math.min(0.012, Math.min(w, h, d) * 0.18), options), color, offset, options);
  }

  /** Cilindro ou cone em pé (`turn` deita); `offset` é o centro. */
  tube(finish: Finish, bottom: number, top: number, height: number, color: THREE.ColorRepresentation, offset: Vec3 = [0, 0, 0], options: PartOptions & { sides?: number; open?: boolean } = {}): this {
    return this.add(finish, new THREE.CylinderGeometry(top, bottom, height, options.sides ?? 12, 1, options.open ?? false), color, offset, { grain: 1, ...options });
  }

  /** Perfil girado em volta do eixo y: pares [raio, altura] de baixo para cima. */
  lathe(finish: Finish, profile: readonly (readonly [number, number])[], color: THREE.ColorRepresentation, offset: Vec3 = [0, 0, 0], options: PartOptions & { sides?: number } = {}): this {
    return this.add(finish, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), options.sides ?? 16), color, offset, { grain: 1, ...options });
  }

  /** Tubo que passa pelos pontos: cano, cabo, mangueira. */
  wire(finish: Finish, points: readonly Vec3[], radius: number, color: THREE.ColorRepresentation, options: { sides?: number; steps?: number; tension?: number; shade?: number; paint?: Paint } = {}): this {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', options.tension ?? 0.5);
    return this.add(finish, new THREE.TubeGeometry(curve, options.steps ?? Math.max(4, points.length * 4), radius, options.sides ?? 5), color, [0, 0, 0], { grain: 1, shade: options.shade, paint: options.paint });
  }

  /** Lâmpada acesa: acrescenta a luz para o traçador, no ponto da peça atual. `power` em intensidade a um metro. */
  lamp(offset: Vec3, color: THREE.ColorRepresentation, power: number, aim?: Vec3, edge = 0): this {
    const at = new THREE.Vector3(...offset).applyMatrix4(this.frame);
    const c = new THREE.Color(color).multiplyScalar(power);
    const way = aim && new THREE.Vector3(...aim).transformDirection(this.frame);
    this.lamps.push({ at: at.toArray(), color: [c.r, c.g, c.b], ...(way ? { aim: way.toArray(), edge } : {}) });
    return this;
  }

  build(): KitMesh {
    return {
      position: Float32Array.from(this.position), normal: Float32Array.from(this.normal), uv: Float32Array.from(this.uv),
      color: Float32Array.from(this.color), finish: Uint8Array.from(this.finish), index: Uint32Array.from(this.index),
      sway: Float32Array.from(this.sway),
    };
  }
}
