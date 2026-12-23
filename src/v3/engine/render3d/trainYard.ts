// O pátio da Train: vagões, trilhos e tapume, desenhados aqui em medidas reais. Os borrões que a malha de
// colisão tem no lugar dos vagões continuam valendo para raio e colisão, e somem da tela (`hides`).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Material de cada peça. A foto e a cor base de cada um ficam em environment.ts; a cor por vértice pinta por cima. */
export type PieceKind = 'paint' | 'sheet' | 'steel' | 'wood' | 'gravel';
export interface SetPieces {
  parts: { kind: PieceKind; geometry: THREE.BufferGeometry }[];
  /** O triângulo da malha do mapa que uma peça substitui não é desenhado. */
  hides: (x: number, y: number, z: number) => boolean;
}
type GroundAt = (x: number, z: number, from: number) => number | null;

/** Junta peças por material. As medidas entram em metros, no espaço da peça. */
class Kit {
  private readonly parts = new Map<PieceKind, THREE.BufferGeometry[]>();
  private readonly tint = new THREE.Color();
  private frame = new THREE.Matrix4();

  /** Leva as próximas peças para um lugar do mapa. */
  at(x: number, y: number, z: number, yaw: number, scale: number): this {
    this.frame = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(scale, scale, scale));
    return this;
  }

  add(kind: PieceKind, source: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, turn?: [number, number, number]): this {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    geometry.deleteAttribute('uv');
    const place = new THREE.Matrix4().makeTranslation(x, y, z);
    if (turn) place.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
    geometry.applyMatrix4(place.premultiply(this.frame));
    this.tint.set(color);
    const n = geometry.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([this.tint.r, this.tint.g, this.tint.b], i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const list = this.parts.get(kind);
    if (list) list.push(geometry); else this.parts.set(kind, [geometry]);
    return this;
  }

  box(kind: PieceKind, w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, turn?: [number, number, number]): this {
    return this.add(kind, new THREE.BoxGeometry(w, h, d), color, x, y, z, turn);
  }

  /** Cilindro deitado no eixo x (padrão), z ou em pé. */
  tube(kind: PieceKind, r: number, length: number, color: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'x', sides = 12): this {
    const turn: [number, number, number] | undefined = axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : undefined;
    return this.add(kind, new THREE.CylinderGeometry(r, r, length, sides), color, x, y, z, turn);
  }

  build(): SetPieces['parts'] {
    return [...this.parts].map(([kind, list]) => {
      const geometry = mergeGeometries(list, false)!;
      list.forEach((g) => g.dispose());
      return { kind, geometry };
    });
  }
}

const BLACK = 0x2b2c2d;
const IRON = 0x4b4a48;
const WHEEL = 0x6d665f;
const LADDER = 0xb9b4a4;

/** Truque de dois eixos: laterais, rodas com friso, molas e caixas de eixo. */
function bogie(k: Kit, x: number, half: number): void {
  for (const dx of [-0.9, 0.9]) {
    k.tube('steel', 0.08, half * 2, IRON, x + dx, 0.46, 0, 'z', 8);
    for (const s of [1, -1]) {
      k.tube('steel', 0.46, 0.12, WHEEL, x + dx, 0.46, s * (half - 0.32), 'z', 20);
      k.tube('steel', 0.52, 0.04, WHEEL, x + dx, 0.46, s * (half - 0.4), 'z', 20);
      k.tube('steel', 0.2, 0.05, BLACK, x + dx, 0.46, s * (half - 0.24), 'z', 10);
      k.box('paint', 0.3, 0.3, 0.16, BLACK, x + dx, 0.48, s * (half - 0.14));
    }
  }
  for (const s of [1, -1]) {
    k.box('paint', 2.3, 0.16, 0.12, BLACK, x, 0.68, s * (half - 0.14));
    k.box('paint', 0.8, 0.3, 0.12, BLACK, x, 0.48, s * (half - 0.14));
    for (const dx of [-0.2, 0, 0.2]) k.tube('steel', 0.07, 0.26, WHEEL, x + dx, 0.5, s * (half - 0.05), 'y', 8);
  }
  k.box('paint', 0.5, 0.2, half * 1.7, BLACK, x, 0.74, 0);
}

/** Chassi: longarinas, travessas de choque, para-choques, engate, estribos e reservatório de ar. */
function frame(k: Kit, length: number, width: number, deck: number): void {
  const half = width / 2;
  const end = length / 2;
  k.box('paint', length, 0.18, width * 0.94, BLACK, 0, deck - 0.09, 0);
  for (const s of [1, -1]) k.box('paint', length, 0.24, 0.1, IRON, 0, deck - 0.14, s * (half - 0.05));
  bogie(k, -end + 1.75, half);
  bogie(k, end - 1.75, half);
  for (const e of [1, -1]) {
    k.box('paint', 0.14, 0.34, width, IRON, e * end, deck - 0.17, 0);
    k.box('steel', 0.5, 0.2, 0.22, WHEEL, e * (end + 0.22), deck - 0.2, 0);
    for (const s of [1, -1]) {
      k.tube('steel', 0.08, 0.34, WHEEL, e * (end + 0.2), deck - 0.18, s * 0.85, 'x', 10);
      k.tube('steel', 0.21, 0.05, WHEEL, e * (end + 0.39), deck - 0.18, s * 0.85, 'x', 16);
      k.box('steel', 0.32, 0.03, 0.2, LADDER, e * (end - 0.3), deck - 0.55, s * half);
      for (const dx of [-0.15, 0.15]) k.box('steel', 0.03, 0.4, 0.03, LADDER, e * (end - 0.3) + dx, deck - 0.36, s * half);
    }
  }
  k.tube('paint', 0.19, 1.3, BLACK, 0.3, deck - 0.45, half * 0.45, 'x', 12);
  k.box('paint', 0.6, 0.34, 0.4, BLACK, -0.8, deck - 0.4, -half * 0.5);
}

function ladder(k: Kit, x: number, from: number, to: number, z: number): void {
  for (const dx of [-0.19, 0.19]) k.box('steel', 0.035, to - from, 0.035, LADDER, x + dx, (from + to) / 2, z);
  for (let y = from + 0.15; y < to; y += 0.3) k.box('steel', 0.4, 0.028, 0.028, LADDER, x, y, z);
}

/** Vagão fechado: chapa com montantes, porta de correr nos dois lados e teto em arco. */
function boxcar(k: Kit, length: number, width: number, height: number, color: number, trim: number): void {
  const deck = 1.12;
  frame(k, length, width, deck);
  const top = height - 0.36;
  const half = width / 2 - 0.1;
  k.box('sheet', length - 0.1, top - deck, half * 2, color, 0, (top + deck) / 2, 0);
  for (const s of [1, -1]) {
    k.box('paint', length, 0.14, 0.1, trim, 0, deck + 0.07, s * half);
    k.box('paint', length, 0.12, 0.1, trim, 0, top - 0.06, s * half);
    for (let x = -length / 2 + 0.06; x <= length / 2; x += (length - 0.12) / 12) {
      if (Math.abs(x) > 1.35) k.box('paint', 0.09, top - deck, 0.09, color, x, (top + deck) / 2, s * (half + 0.03));
    }
    // Porta de correr, com trilho, travessas e trinco.
    k.box('paint', 2.3, top - deck - 0.2, 0.07, trim, 0, (top + deck) / 2 - 0.02, s * (half + 0.06));
    for (const dx of [-0.72, 0, 0.72]) k.box('paint', 0.07, top - deck - 0.3, 0.05, color, dx, (top + deck) / 2 - 0.02, s * (half + 0.11));
    for (const y of [deck + 0.5, top - 0.55]) k.box('paint', 2.2, 0.08, 0.05, color, 0, y, s * (half + 0.11));
    k.box('steel', 4.9, 0.07, 0.1, IRON, 1.15, top - 0.1, s * (half + 0.1));
    k.box('steel', 4.9, 0.05, 0.1, IRON, 1.15, deck + 0.04, s * (half + 0.1));
    k.box('steel', 0.06, 0.5, 0.06, LADDER, -0.95, deck + 1.15, s * (half + 0.16));
    // Placa de tara e faixa clara, como em vagão de carga.
    k.box('paint', 0.9, 0.5, 0.012, 0xd8d3c2, -length / 2 + 1.9, deck + 1.35, s * (half + 0.012));
    k.box('paint', 0.62, 0.05, 0.014, 0x3a3a38, -length / 2 + 1.85, deck + 1.46, s * (half + 0.014));
    k.box('paint', 0.45, 0.05, 0.014, 0x3a3a38, -length / 2 + 1.77, deck + 1.32, s * (half + 0.014));
    ladder(k, length / 2 - 0.45, deck - 0.3, top, s * (half + 0.12));
  }
  // Teto em arco com nervuras.
  const arc = (r: number, len: number) => new THREE.CylinderGeometry(r, r, len, 14, 1, true, -0.62, 1.24).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
  const r = half / Math.sin(0.62) + 0.04;
  k.add('sheet', arc(r, length + 0.1), 0x8f9392, 0, top - r * Math.cos(0.62));
  // Testeira: só o segmento acima da caixa. A tampa do próprio cilindro desce em cunha até o centro do arco.
  const gable = new THREE.Shape().absarc(0, 0, r, Math.PI / 2 - 0.62, Math.PI / 2 + 0.62, false) as THREE.Shape;
  for (const e of [1, -1]) k.add('paint', new THREE.ShapeGeometry(gable, 14).rotateY(e * Math.PI / 2), color, e * (length / 2 + 0.03), top - r * Math.cos(0.62), 0);
  for (let x = -length / 2 + 0.8; x < length / 2; x += 1.6) k.add('paint', arc(r + 0.03, 0.07), 0x7c807e, x, top - r * Math.cos(0.62));
  k.box('steel', length * 0.96, 0.04, 0.42, LADDER, 0, height + 0.02, 0);
  for (const e of [1, -1]) for (const z of [-0.8, 0, 0.8]) k.box('paint', 0.08, top - deck, 0.09, color, e * (length / 2 - 0.02), (top + deck) / 2, z);
}

/** Tremonha: paredes inclinadas embaixo, montantes, borda e carga de minério. */
function hopper(k: Kit, length: number, width: number, height: number, color: number, bays: number, load: number): void {
  const deck = 1.12;
  frame(k, length, width, deck);
  const half = width / 2 - 0.12;
  const waist = deck + 0.7;
  const bay = (length - 0.5) / bays;
  for (const s of [1, -1]) {
    k.box('sheet', length - 0.3, height - waist, 0.08, color, 0, (height + waist) / 2, s * half);
    k.box('sheet', length - 0.3, 0.95, 0.07, color, 0, deck + 0.42, s * (half - 0.32), [s * -0.75, 0, 0]);
    k.box('paint', length - 0.1, 0.13, 0.16, color, 0, height, s * half);
    k.box('paint', length - 0.2, 0.1, 0.12, color, 0, waist, s * (half + 0.02));
    for (let i = 0; i <= bays * 2; i++) k.box('paint', 0.1, height - deck, 0.12, color, -length / 2 + 0.25 + (i * bay) / 2, (height + deck) / 2, s * (half + 0.05));
    k.box('paint', 1.3, 0.34, 0.012, 0xd8d3c2, length / 2 - 2.2, height - 0.55, s * (half + 0.05));
    ladder(k, -length / 2 + 0.3, deck - 0.3, height, s * (half + 0.16));
  }
  for (const e of [1, -1]) k.box('sheet', 0.08, height - deck, half * 2, color, e * (length / 2 - 0.2), (height + deck) / 2, 0);
  for (let i = 0; i < bays; i++) {
    const x = -length / 2 + 0.25 + bay * (i + 0.5);
    // Montes de carga: cone achatado por compartimento.
    k.add('gravel', new THREE.ConeGeometry(bay * 0.72, 0.55, 9).scale(1, 1, (half * 1.25) / (bay * 0.72)), load, x, height - 0.18, 0);
    k.box('steel', 0.9, 0.34, 0.8, IRON, x, 0.86, 0);
  }
  k.box('gravel', length - 0.4, 0.1, half * 1.96, load, 0, height - 0.42, 0);
}

/** Gôndola: borda baixa e carga até a boca. */
function gondola(k: Kit, length: number, width: number, height: number, color: number, load: number): void {
  const deck = 1.12;
  const half = width / 2 - 0.1;
  for (const s of [1, -1]) {
    k.box('sheet', length, height - deck, 0.08, color, 0, (height + deck) / 2, s * half);
    k.box('paint', length, 0.12, 0.15, color, 0, height, s * half);
    for (let x = -length / 2 + 0.05; x <= length / 2 + 0.01; x += (length - 0.1) / 7) k.box('paint', 0.1, height - deck, 0.1, color, x, (height + deck) / 2, s * (half + 0.05));
  }
  for (const e of [1, -1]) k.box('sheet', 0.08, height - deck, half * 2, color, e * (length / 2 - 0.04), (height + deck) / 2, 0);
  k.box('gravel', length - 0.1, 0.08, half * 1.96, load, 0, height - 0.24, 0);
  for (let i = 0; i < 4; i++) k.add('gravel', new THREE.ConeGeometry(0.85, 0.4, 8), load, -length / 2 + (length / 4) * (i + 0.5), height - 0.06, i % 2 ? 0.25 : -0.2);
}

/** Vagão-tanque: cilindro com cintas, domo, passarela e escadas. */
function tanker(k: Kit, length: number, width: number, height: number, color: number, stripe: number): void {
  const deck = 1.12;
  frame(k, length, width, deck);
  const r = Math.min((height - deck - 0.25) / 2, width / 2 - 0.12);
  const y = deck + 0.12 + r;
  const body = length - 0.9;
  k.tube('paint', r, body, color, 0, y, 0, 'x', 28);
  for (const e of [1, -1]) k.add('paint', new THREE.SphereGeometry(r, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.3, 1), color, e * (body / 2), y, 0, [0, 0, e * -Math.PI / 2]);
  k.tube('paint', r + 0.008, 0.9, stripe, 0, y, 0, 'x', 28);
  for (const x of [-body * 0.36, -body * 0.17, body * 0.17, body * 0.36]) k.tube('steel', r + 0.025, 0.07, IRON, x, y, 0, 'x', 28);
  for (const x of [-body * 0.36, body * 0.36]) k.box('paint', 0.35, r * 0.9, width * 0.7, BLACK, x, deck + r * 0.42, 0);
  k.tube('paint', 0.5, 0.42, color, 0, y + r + 0.1, 0, 'y', 20);
  k.tube('steel', 0.42, 0.07, IRON, 0, y + r + 0.33, 0, 'y', 20);
  k.box('steel', body * 0.8, 0.04, 0.5, LADDER, 0, y + r + 0.03, 0.78);
  for (const s of [1, -1]) ladder(k, 0.75, deck - 0.2, y + r * 0.8, s * (width / 2 - 0.02));
}

/** Plataforma de tábuas, com fueiros. */
function flatcar(k: Kit, length: number, width: number, deck: number): void {
  frame(k, length, width, deck - 0.08);
  for (let x = -length / 2 + 0.14; x < length / 2; x += 0.27) k.box('wood', 0.25, 0.08, width - 0.1, 0x8d8271, x, deck - 0.04, 0);
  for (const s of [1, -1]) for (let x = -length / 2 + 0.7; x < length / 2; x += 1.5) k.box('steel', 0.09, 0.42, 0.07, IRON, x, deck - 0.02, s * (width / 2 + 0.02));
}

/** Silo de pé sobre a plataforma, com cintas, faixa zebrada, tampa e válvula. */
function silo(k: Kit, x: number, deck: number, r: number, height: number): void {
  const y = deck + height / 2;
  k.tube('paint', r, height - 0.5, 0xc7c9c2, x, y - 0.15, 0, 'y', 28);
  k.add('paint', new THREE.SphereGeometry(r, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1), 0xc7c9c2, x, deck + height - 0.42, 0);
  k.tube('steel', 0.3, 0.2, IRON, x, deck + height - 0.06, 0, 'y', 16);
  for (const h of [0.12, height * 0.4, height - 0.5]) k.tube('steel', r + 0.03, 0.09, IRON, x, deck + h, 0, 'y', 28);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    k.box('paint', 0.02, 0.3, (r * Math.PI * 2) / 24 + 0.01, i % 2 ? 0x2a2a28 : 0xc79a2c, x + Math.cos(a) * (r + 0.01), deck + 0.55, Math.sin(a) * (r + 0.01), [0, -a, 0]);
  }
  for (const a of [0.7, 2.3, 3.9, 5.5]) k.box('steel', 0.1, 0.16, 0.4, IRON, x + Math.cos(a) * (r + 0.12), deck + 0.08, Math.sin(a) * (r + 0.12), [0, -a, 0]);
  ladder(k, x, deck + 0.1, deck + height - 0.4, r + 0.12);
}

// ─── Planta ──────────────────────────────────────────────────────────────────

/** Vagão no lugar de um volume da malha. Centro, comprimento, largura, piso e topo em unidades da cena; o desenho recebe metros. */
interface Wagon { x: number; z: number; yaw?: number; floor: number; length: number; width: number; top: number; draw: (k: Kit, l: number, w: number, h: number) => void }

const WAGONS: Wagon[] = [
  // Hall do A: o torto no meio do bomb, o reto encostado e a plataforma com um contêiner curto.
  { x: 1.95, z: -6.2, yaw: 0.25, floor: 3.3, length: 12.2, width: 2.75, top: 7.4, draw: (k, l, w, h) => boxcar(k, l, w, h, 0x7d5145, 0x6a443a) },
  { x: 18, z: -11.6, floor: 3.3, length: 10.4, width: 2.8, top: 7.4, draw: (k, l, w, h) => boxcar(k, l, w, h, 0x66776a, 0x56665b) },
  {
    x: 14.5, z: 2.65, floor: 3.3, length: 10.6, width: 2.9, top: 4.9,
    draw: (k, l, w, h) => {
      flatcar(k, l, w, h);
      k.box('sheet', 2.1, 2.55, w - 0.5, 0x58707f, 0.1, h + 1.3, -0.2);
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) k.box('paint', 0.14, 2.66, 0.14, 0x4a606e, 0.1 + dx, h + 1.33, -0.2 + dz * (w / 2 - 0.28));
      for (const y of [h + 0.07, h + 2.61]) for (const dz of [-1, 1]) k.box('paint', 2.1, 0.14, 0.14, 0x4a606e, 0.1, y, -0.2 + dz * (w / 2 - 0.28));
    },
  },
  // Hall do B, no fosso.
  {
    x: 3, z: 24.6, floor: 0.1, length: 9, width: 2.6, top: 3.3,
    draw: (k, l, w, h) => {
      frame(k, l, w, 1.12);
      gondola(k, l, w, h, 0x6b6a62, 0x6f675c);
      // Metade alta: caixa de ferramentas do trem de manutenção.
      k.box('sheet', l * 0.5, 1.12, w - 0.3, 0x8a7a4c, l * 0.23, h + 0.5, 0);
      k.box('paint', l * 0.52, 0.08, w - 0.16, 0x6b6146, l * 0.23, h + 1.08, 0);
    },
  },
  { x: 19.2, z: 24.6, floor: 0.1, length: 10.6, width: 2.5, top: 4.35, draw: (k, l, w, h) => hopper(k, l, w, h, 0x7a5a48, 4, 0x5d564e) },
  {
    x: 4.2, z: 30.55, floor: 0.1, length: 10.8, width: 3.2, top: 1.72,
    draw: (k, l, w, h) => {
      flatcar(k, l, w, h);
      silo(k, 0.05, h, 1.12, 3);
    },
  },
  { x: 11, z: 36.85, floor: 0.1, length: 10.4, width: 2.75, top: 4.1, draw: (k, l, w, h) => tanker(k, l, w, h, 0x9a9c94, 0x9c5a44) },
];

/** Linhas de trem: de (x0, z0) a (x1, z1), com o piso esperado. Onde o piso foge disso, o trilho para. */
const TRACKS: [number, number, number, number, number][] = [
  [-7, -11.6, 42, -11.6, 3.3], [-7, 2.65, 42, 2.65, 3.3], [-6.2, -4.13, 9.2, -8.07, 3.3],
  [-4.6, 24.6, 29.2, 24.6, 0.1], [-4.6, 30.55, 29.2, 30.55, 0.1], [-4.6, 36.85, 29.2, 36.85, 0.1],
];

/** Tapume do lado de fora da rua do TR, por trechos. */
const FENCE: [number, number][] = [[-47.9, -37], [-26.2, -36.9], [-16, -36.4], [-7, -39.8], [-1, -42], [4.7, -42.9]];

function track(k: Kit, line: (typeof TRACKS)[number], metre: number, ground: GroundAt): void {
  const [x0, z0, x1, z1, floor] = line;
  const length = Math.hypot(x1 - x0, z1 - z0);
  const yaw = -Math.atan2(z1 - z0, x1 - x0);
  const step = 0.62 * metre;
  const count = Math.floor(length / step);
  let run = -1;
  for (let i = 0; i <= count; i++) {
    const t = (i + 0.5) / count;
    const [x, z] = [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
    const side = [Math.sin(yaw), Math.cos(yaw)];
    const fits = i < count && [-1.2, 0, 1.2].every((s) => {
      const y = ground(x + side[0] * s * metre, z + side[1] * s * metre, floor + 0.9);
      return y !== null && Math.abs(y - floor) < 0.14;
    });
    if (fits) {
      if (run < 0) run = i;
      k.at(x, floor, z, yaw, metre).box('wood', 0.24, 0.07, 2.5, 0x5a4d42, 0, 0.03, 0);
      continue;
    }
    if (run >= 0 && i - run > 2) {
      const mid = (run + i) / 2 / count;
      const span = (i - run) * 0.62;
      k.at(x0 + (x1 - x0) * mid, floor, z0 + (z1 - z0) * mid, yaw, metre);
      k.box('gravel', span, 0.04, 3, 0x7a756c, 0, 0.012, 0);
      for (const s of [-0.75, 0.75]) {
        k.box('steel', span, 0.03, 0.14, 0x5b4c42, 0, 0.075, s);
        k.box('steel', span, 0.06, 0.03, 0x5b4c42, 0, 0.1, s);
        k.box('steel', span, 0.03, 0.07, 0xa7a59f, 0, 0.13, s);
      }
    }
    run = -1;
  }
}

function fence(k: Kit, metre: number, ground: GroundAt): void {
  for (let i = 1; i < FENCE.length; i++) {
    const [[x0, z0], [x1, z1]] = [FENCE[i - 1], FENCE[i]];
    const length = Math.hypot(x1 - x0, z1 - z0);
    const panels = Math.max(1, Math.round(length / (2.2 * metre)));
    const wide = length / panels / metre;
    for (let p = 0; p < panels; p++) {
      const t = (p + 0.5) / panels;
      const [x, z] = [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
      const y = ground(x, z, 7) ?? ground(x, z + 1, 7) ?? 3.3;
      k.at(x, Math.min(y, 3.6), z, -Math.atan2(z1 - z0, x1 - x0), metre);
      k.box('sheet', wide - 0.02, 2.5, 0.05, p % 5 === 3 ? 0x77604f : 0x7c8784, 0, 1.2, 0);
      k.box('steel', 0.09, 2.75, 0.09, IRON, -wide / 2, 1.3, 0.07);
      for (const h of [0.5, 2.1]) k.box('steel', wide, 0.06, 0.05, IRON, 0, h, 0.05);
    }
  }
}

/** Distância de (x, z) ao tapume. */
function offFence(x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < FENCE.length; i++) {
    const [[ax, az], [bx, bz]] = [FENCE[i - 1], FENCE[i]];
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    best = Math.min(best, Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z));
  }
  return best;
}

export function createTrainYard(metre: number, ground: GroundAt): SetPieces {
  const k = new Kit();
  for (const w of WAGONS) {
    k.at(w.x, w.floor + 0.12, w.z, w.yaw ?? 0, metre);
    w.draw(k, w.length / metre, w.width / metre, (w.top - w.floor - 0.12) / metre);
  }
  for (const line of TRACKS) track(k, line, metre, ground);
  fence(k, metre, ground);
  const slack = 0.45;
  return {
    parts: k.build(),
    hides: (x, y, z) => WAGONS.some((w) => {
      const [dx, dz] = [x - w.x, z - w.z];
      const [c, s] = [Math.cos(w.yaw ?? 0), Math.sin(w.yaw ?? 0)];
      return y > w.floor + 0.1 && y < 7.95 && Math.abs(dx * c - dz * s) < w.length / 2 + slack + 0.4 && Math.abs(dx * s + dz * c) < w.width / 2 + slack;
    }) || (y > 3.42 && y < 6.6 && z < -34.6 && offFence(x, z) < 1.9),
  };
}
