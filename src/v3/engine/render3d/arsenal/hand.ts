// Mão enluvada: anatomia em campo de distância, virada em malha com esqueleto de dezessete ossos.
// Espaço da mão direita, em centímetros: pulso na origem, +Y para os dedos, +Z o dorso, -X o polegar. A esquerda é o espelho.
import * as THREE from 'three';

type V3 = [number, number, number];

/** Raiz, abertura lateral em graus, falanges e raios (raiz, meio, ponta). Do indicador ao mínimo. */
const FINGERS: { root: V3; splay: number; bones: V3; radii: [number, number, number, number] }[] = [
  { root: [-3.1, 9.1, 0.3], splay: 9, bones: [4.5, 2.7, 2.2], radii: [1.16, 1.08, 1.0, 0.86] },
  { root: [-0.95, 9.6, 0.5], splay: 2, bones: [5, 3.1, 2.3], radii: [1.19, 1.11, 1.03, 0.89] },
  { root: [1.2, 9.15, 0.36], splay: -6, bones: [4.6, 2.9, 2.3], radii: [1.14, 1.06, 0.98, 0.86] },
  { root: [3.15, 8.15, 0], splay: -15, bones: [3.7, 2.1, 2], radii: [1.04, 0.96, 0.88, 0.78] },
];
const THUMB = { root: [-2.3, 2.5, -0.9] as V3, along: [-0.52, 0.78, -0.35] as V3, back: [-0.62, -0.1, 0.8] as V3, bones: [4.4, 3.4, 2.7] as V3, radii: [1.72, 1.32, 1.14, 0.94] as [number, number, number, number] };
/** Dobra da pose de repouso da malha: meio caminho entre a mão aberta e a fechada, para a pele não amassar em nenhuma. */
const BIND = { mcp: 0.5, pip: 0.62, dip: 0.36, thumb: 0.22 };

export const FOREARM = 16;
export const BONES = 17;
/** Pai de cada osso: palma, três por dedo, três do polegar, antebraço. */
export const PARENTS = [-1, 0, 1, 2, 0, 4, 5, 0, 7, 8, 0, 10, 11, 0, 13, 14, 0];

/** Dobras em radianos: [raiz, meio, ponta, abertura extra] por dedo; o polegar é [fechar, cruzar a palma, girar, meio, ponta]. */
export interface HandPose {
  fingers: [number, number, number, number][];
  thumb: [number, number, number, number, number];
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

const thumbBase = (() => {
  const y = new THREE.Vector3(...THUMB.along).normalize();
  const z = new THREE.Vector3(...THUMB.back).addScaledVector(y, -new THREE.Vector3(...THUMB.back).dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
})();

/** Escreve posição e giro locais dos dezesseis ossos da mão numa pose. */
export function poseBones(pose: HandPose, position: THREE.Vector3[], turn: THREE.Quaternion[]): void {
  const q = new THREE.Quaternion();
  FINGERS.forEach((finger, i) => {
    const [mcp, pip, dip, spread] = pose.fingers[i];
    const at = 1 + i * 3;
    position[at].set(...finger.root);
    turn[at].setFromAxisAngle(Z, THREE.MathUtils.degToRad(finger.splay) + spread).multiply(q.setFromAxisAngle(X, -mcp));
    position[at + 1].set(0, finger.bones[0], 0);
    turn[at + 1].setFromAxisAngle(X, -pip);
    position[at + 2].set(0, finger.bones[1], 0);
    turn[at + 2].setFromAxisAngle(X, -dip);
  });
  const [close, cross, twist, mid, tip] = pose.thumb;
  position[13].set(...THUMB.root);
  turn[13].copy(thumbBase).multiply(q.setFromAxisAngle(X, -close)).multiply(q.setFromAxisAngle(Z, -cross)).multiply(q.setFromAxisAngle(Y, twist));
  position[14].set(0, THUMB.bones[0], 0);
  turn[14].setFromAxisAngle(X, -mid);
  position[15].set(0, THUMB.bones[1], 0);
  turn[15].setFromAxisAngle(X, -tip);
}

const BIND_POSE: HandPose = {
  fingers: FINGERS.map((): [number, number, number, number] => [BIND.mcp, BIND.pip, BIND.dip, 0]),
  thumb: [0, 0, 0, BIND.thumb, BIND.thumb],
};

/** Matrizes de todos os ossos no espaço da mão, em centímetros. */
export function boneMatrices(pose: HandPose): THREE.Matrix4[] {
  const position = Array.from({ length: BONES }, () => new THREE.Vector3());
  const turn = Array.from({ length: BONES }, () => new THREE.Quaternion());
  poseBones(pose, position, turn);
  const out: THREE.Matrix4[] = [];
  for (let i = 0; i < BONES; i++) {
    const local = new THREE.Matrix4().compose(position[i], turn[i], new THREE.Vector3(1, 1, 1));
    out.push(PARENTS[i] < 0 ? local : local.premultiply(out[PARENTS[i]]));
  }
  return out;
}

/** Cadeias de ossos com raio: serve à malha e a quem fecha os dedos em volta da arma. */
export function chains(pose: HandPose): { a: THREE.Vector3; b: THREE.Vector3; ra: number; rb: number; bone: number }[] {
  const m = boneMatrices(pose);
  const all = [...FINGERS, THUMB];
  return all.flatMap((finger, i) => [0, 1, 2].map((j) => {
    const bone = 1 + i * 3 + j;
    return { a: new THREE.Vector3().setFromMatrixPosition(m[bone]), b: new THREE.Vector3(0, finger.bones[j], 0).applyMatrix4(m[bone]), ra: finger.radii[j], rb: finger.radii[j + 1], bone };
  }));
}

// ─── Campo de distância ──────────────────────────────────────────────────────

/** Cone de pontas redondas entre dois pontos. */
interface Cone { a: V3; ba: V3; l2: number; ra: number; rr: number; a2: number; il2: number }
function cone(a: V3, b: V3, ra: number, rb: number): Cone {
  const ba: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2;
  const rr = ra - rb;
  return { a, ba, l2, ra, rr, a2: l2 - rr * rr, il2: 1 / l2 };
}
function coneDistance(c: Cone, x: number, y: number, z: number): number {
  const [px, py, pz] = [x - c.a[0], y - c.a[1], z - c.a[2]];
  const h = px * c.ba[0] + py * c.ba[1] + pz * c.ba[2];
  const k = h - c.l2;
  const [qx, qy, qz] = [px * c.l2 - c.ba[0] * h, py * c.l2 - c.ba[1] * h, pz * c.l2 - c.ba[2] * h];
  const x2 = qx * qx + qy * qy + qz * qz;
  const y2 = h * h * c.l2;
  const z2 = k * k * c.l2;
  const s = Math.sign(c.rr) * c.rr * c.rr * x2;
  if (Math.sign(k) * c.a2 * z2 > s) return Math.sqrt(x2 + z2) * c.il2 - (c.ra - c.rr);
  if (Math.sign(h) * c.a2 * y2 < s) return Math.sqrt(x2 + y2) * c.il2 - c.ra;
  return (Math.sqrt(x2 * c.a2 * c.il2) + h * c.rr) * c.il2 - c.ra;
}
const blend = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smooth = THREE.MathUtils.smoothstep;

interface Field { fingers: Cone[][]; palm: Cone[]; bones: THREE.Matrix4[]; inverse: THREE.Matrix4[] }

function buildField(): Field {
  const bones = boneMatrices(BIND_POSE);
  const links = chains(BIND_POSE);
  const v = (p: THREE.Vector3): V3 => [p.x, p.y, p.z];
  const fingers = Array.from({ length: 5 }, (_, i) => links.slice(i * 3, i * 3 + 3).map((l) => cone(v(l.a), v(l.b), l.ra, l.rb)));
  const palm = [
    ...FINGERS.map(({ root }, i) => cone([-1.75 + i * 1.12, 1.1, -0.05], [root[0], root[1] - 0.2, root[2] - 0.35], 1.5, 1.32 - i * 0.03)),
    // Base do polegar e borda do mínimo, os dois volumes carnudos da palma.
    cone([-1.5, 2, -1.15], [-2.9, 5.2, -1.35], 1.75, 1.35),
    cone([2.1, 1.7, -0.85], [2.95, 6.5, -0.8], 1.65, 1.3),
    // Pele entre o polegar e o indicador.
    cone([-2.6, 5.4, -0.75], [-3.05, 7.6, -0.2], 1.02, 0.95),
  ];
  return { fingers, palm, bones, inverse: bones.map((m) => m.clone().invert()) };
}

/** Linha dos nós dos dedos: onde fica a proteção rígida. */
function knuckleLine(x: number): number {
  const points = FINGERS.map((f) => f.root);
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < 4; i++) if (x < points[i][0]) return THREE.MathUtils.lerp(points[i - 1][1], points[i][1], (x - points[i - 1][0]) / (points[i][0] - points[i - 1][0]));
  return points[3][1];
}
/** Retângulo de cantos redondos, com sinal. */
const box2 = (x: number, y: number, hx: number, hy: number, r: number): number => {
  const [dx, dy] = [Math.abs(x) - hx + r, Math.abs(y) - hy + r];
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r;
};
const guardZone = (x: number, y: number): number => box2(x - 0.05, y - knuckleLine(x) + 0.35, 4.35, 1.15, 0.6);

function distance(field: Field, x: number, y: number, z: number): number {
  let palm = 1e9;
  if (y > -3) for (const c of field.palm) palm = blend(palm, coneDistance(c, x, y, z), 1.1);
  // Punho da luva: tubo elíptico que abre para dentro da manga.
  const open = 1 + THREE.MathUtils.clamp(-y - 1.4, 0, 1.4) * 0.03;
  const [wx, wz] = [x / (3.15 * open), (z + 0.12) / (2.3 * open)];
  const wrist = Math.max((Math.hypot(wx, wz) - 1) * 2.3, y - 2, -4.7 - y);
  let d = blend(palm, wrist, 1.5);
  // Tira de velcro: relevo em volta do punho.
  const strap = smooth(1.12 - Math.abs(y + 1.35), 0, 0.3) * 0.17;
  d -= strap;
  if (y > 0) {
    let digits = 1e9;
    for (let i = 0; i < 4; i++) {
      const [a, b, c] = field.fingers[i];
      digits = blend(digits, Math.min(blend(coneDistance(a, x, y, z), coneDistance(b, x, y, z), 0.3), coneDistance(c, x, y, z)), 0.14);
    }
    d = blend(d, digits, 0.7);
    const [a, b, c] = field.fingers[4];
    d = blend(d, blend(blend(coneDistance(a, x, y, z), coneDistance(b, x, y, z), 0.35), coneDistance(c, x, y, z), 0.25), 0.9);
    // Proteção dos nós: casca moldada sobre o dorso, com um domo em cada dedo.
    if (z > -0.4 && y > 6 && y < 11.6) {
      const dome = 0.16 + 0.12 * Math.cos((x - 0.1) * 2.92) ** 2;
      d = blend(d, Math.max(d - dome, guardZone(x, y) - 0.05, -z), 0.16);
    }
  }
  return d;
}

// ─── Malha ───────────────────────────────────────────────────────────────────

/**
 * Atributos da luva, por vértice, todos em centímetros. Distâncias com sinal interpolam retas entre os vértices, então costura e
 * borda saem nítidas de qualquer distância sem textura desenhada.
 * `zone`: borda do reforço de borracha, borda da palma de couro, costura solta, borda da tira do punho (negativo é dentro; a palma é positiva dentro).
 * `surf`: oclusão, posição ao longo do dedo, quanto o tecido enruga, segunda costura (só a manga usa).
 */
export interface HandMesh { geometry: THREE.BufferGeometry; inverse: THREE.Matrix4[] }

let cached: HandMesh | null = null;

/** Malha da mão direita, em metros, com pesos de osso. Uma por sessão. */
export const handMesh = (): HandMesh => cached ??= growHand();
/** A mão que um worker já fez: poupa 200 ms na primeira arma da partida. */
export const keepHandMesh = (mesh: HandMesh): void => { cached ??= mesh; };
export const hasHandMesh = (): boolean => cached !== null;

/** A conta da mão, sem guardar nada. */
export function growHand(cell = 0.49): HandMesh {
  const field = buildField();
  const at = (x: number, y: number, z: number) => distance(field, x, y, z);
  const min: V3 = [-9.6, -5.2, -9.4];
  const size: V3 = [16.6, 22, 12.4];
  const [nx, ny, nz] = size.map((s) => Math.ceil(s / cell) + 1);
  const values = new Float32Array(nx * ny * nz);
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // Passa grosso primeiro: longe da pele o campo não precisa de conta fina.
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const o = id(i, j, k);
    if (i > 0 && Math.abs(values[o - 1]) > cell * 2.6) { values[o] = values[o - 1] - Math.sign(values[o - 1]) * cell; continue; }
    values[o] = at(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
  }
  // Redes de superfície: um vértice por célula que a pele cruza, no meio dos cruzamentos.
  const cellVertex = new Int32Array(nx * ny * nz).fill(-1);
  const points: number[] = [];
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edge = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = corner.map(([a, b, c]) => values[id(i + a, j + b, k + c)]);
    let [sx, sy, sz, n] = [0, 0, 0, 0];
    for (const [a, b] of edge) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t;
      sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t;
      sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t;
      n++;
    }
    if (!n) continue;
    cellVertex[id(i, j, k)] = points.length / 3;
    points.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
  }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // Corta na diagonal mais curta: malha mais lisa nos dedos.
    const far = (p: number, q: number) => (points[p * 3] - points[q * 3]) ** 2 + (points[p * 3 + 1] - points[q * 3 + 1]) ** 2 + (points[p * 3 + 2] - points[q * 3 + 2]) ** 2;
    const tris = far(a, c) < far(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    for (let t = 0; t < 6; t += 3) index.push(tris[t], flip ? tris[t + 2] : tris[t + 1], flip ? tris[t + 1] : tris[t + 2]);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = values[id(i, j, k)] < 0;
    const c = (a: number, b: number, d: number) => cellVertex[id(i - a, j - b, k - d)];
    if (s !== values[id(i + 1, j, k)] < 0) quad(c(0, 1, 1), c(0, 0, 1), c(0, 0, 0), c(0, 1, 0), !s);
    if (s !== values[id(i, j + 1, k)] < 0) quad(c(1, 0, 1), c(1, 0, 0), c(0, 0, 0), c(0, 0, 1), !s);
    if (s !== values[id(i, j, k + 1)] < 0) quad(c(1, 1, 0), c(0, 1, 0), c(0, 0, 0), c(1, 0, 0), !s);
  }

  const count = points.length / 3;
  const normal = new Float32Array(count * 3);
  const gradient = (x: number, y: number, z: number, e: number): V3 => {
    const g: V3 = [at(x + e, y, z) - at(x - e, y, z), at(x, y + e, z) - at(x, y - e, z), at(x, y, z + e) - at(x, y, z - e)];
    const l = Math.hypot(...g) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
  };
  const zone = new Float32Array(count * 4);
  const surf = new Float32Array(count * 4);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const local = new THREE.Vector3();
  const back = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    let p: V3 = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    for (let step = 0; step < 2; step++) {
      const g = gradient(...p, 0.05);
      const d = THREE.MathUtils.clamp(at(...p), -0.2, 0.2);
      p = [p[0] - g[0] * d, p[1] - g[1] * d, p[2] - g[2] * d];
    }
    const n = gradient(...p, 0.09);
    points.splice(i * 3, 3, ...p);
    normal.set(n, i * 3);

    // Oclusão pelo próprio campo: quanto falta de espaço livre à frente da pele.
    let shut = 0;
    for (const [reach, weight] of [[0.35, 0.5], [0.8, 0.32], [1.6, 0.2], [2.8, 0.1]]) shut += weight * Math.max(0, 1 - at(p[0] + n[0] * reach, p[1] + n[1] * reach, p[2] + n[2] * reach) / reach);

    // Dedo mais perto, e onde ao longo dele.
    let best = { finger: -1, d: 1e9, second: -1, d2: 1e9 };
    for (let f = 0; f < 5; f++) {
      const d = Math.min(...field.fingers[f].map((c) => coneDistance(c, ...p)));
      if (d < best.d) best = { finger: f, d, second: best.finger, d2: best.d };
      else if (d < best.d2) best = { ...best, second: f, d2: d };
    }
    const weights = new Map<number, number>();
    const add = (bone: number, w: number) => { if (w > 0.002) weights.set(bone, (weights.get(bone) ?? 0) + w); };
    const spread = (finger: number, share: number): { along: number; back: THREE.Vector3; r: number; inside: number } => {
      const root = 1 + finger * 3;
      const def = finger === 4 ? THUMB : FINGERS[finger];
      const y0 = local.set(...p).applyMatrix4(field.inverse[root]).y;
      const y1 = local.set(...p).applyMatrix4(field.inverse[root + 1]).y;
      const y2 = local.set(...p).applyMatrix4(field.inverse[root + 2]).y;
      // Quem está depois de cada junta segue o osso de lá; a passagem é macia.
      const inside = finger === 4 ? smooth(y0, -0.6, 2.4) * smooth(1.6 - best.d, 0.5, 1.5) : smooth(y0, -0.75, 1);
      const [w1, w2] = [smooth(y1, -0.6, 0.6) * inside, smooth(y2, -0.5, 0.5) * inside];
      add(root, share * (inside - w1));
      add(root + 1, share * (w1 - Math.min(w1, w2)));
      add(root + 2, share * Math.min(w1, w2));
      add(0, share * (1 - inside));
      const [bone, along, t] = y2 > 0 ? [root + 2, def.bones[0] + def.bones[1] + y2, y2 / def.bones[2] + 2] : y1 > 0 ? [root + 1, def.bones[0] + y1, y1 / def.bones[1] + 1] : [root, y0, Math.max(0, y0 / def.bones[0])];
      const k = Math.min(2, Math.floor(t));
      return { along, back: back.setFromMatrixColumn(field.bones[bone], 2).clone(), r: THREE.MathUtils.lerp(def.radii[k], def.radii[k + 1], Math.min(1, t - k)), inside };
    };
    const near = Math.max(0, best.d2 - best.d);
    const other = best.finger < 4 && best.second < 4 && best.second >= 0 ? 0.5 * (1 - smooth(near, 0, 0.7)) : 0;
    const main = spread(best.finger, 1 - other);
    if (other > 0) spread(best.second, other);
    const toArm = smooth(-p[1], 0.1, 2.4);
    if (toArm > 0) {
      for (const [bone, w] of weights) weights.set(bone, w * (1 - toArm));
      add(FOREARM, toArm);
    }
    const top = [...weights].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((s, [, w]) => s + w, 0);
    top.forEach(([bone, w], k) => { skinIndex[i * 4 + k] = bone; skinWeight[i * 4 + k] = w / total; });

    // ── Regiões da luva ──
    const onFinger = main.inside;
    const dorsal = THREE.MathUtils.lerp(n[2], n[0] * main.back.x + n[1] * main.back.y + n[2] * main.back.z, onFinger);
    const angle = Math.acos(THREE.MathUtils.clamp(dorsal, -1, 1));
    // Na mão a emenda corre pela lateral, numa altura só; no dedo, à volta dele.
    const palm = THREE.MathUtils.lerp(-0.42 - p[2], (angle - (best.finger === 4 ? 1.75 : 1.85)) * main.r, onFinger);
    // Reforços: um por falange, no dorso, e a proteção dos nós.
    let pad = 9;
    if (best.finger >= 0) {
      const bones = best.finger === 4 ? THUMB.bones : FINGERS[best.finger].bones;
      const u = angle * main.r;
      if (best.finger < 4) {
        pad = Math.min(pad, box2(u, main.along - bones[0] * 0.58, main.r * 0.78, bones[0] * 0.25, 0.3));
        pad = Math.min(pad, box2(u, main.along - bones[0] - bones[1] * 0.5, main.r * 0.76, bones[1] * 0.32, 0.3));
      } else pad = Math.min(pad, box2(u, main.along - bones[0] - bones[1] * 0.42, main.r * 0.8, bones[1] * 0.3, 0.32));
    }
    if (n[2] > -0.1) pad = Math.min(pad, guardZone(p[0], p[1]) + Math.max(0, 0.25 - n[2]) * 2);
    // Com sinal (negativo no miolo): a linha cruza o zero dentro do triângulo e sai inteira.
    const lane = (x0: number, x1: number) => THREE.MathUtils.lerp(x0, x1, THREE.MathUtils.clamp((p[1] - 0.6) / 7, 0, 1));
    // No dorso, a faixa entre os tendões; na palma, o reforço da base do polegar.
    const seam = n[2] > 0.05
      ? Math.max(lane(-1.1, -2.05) - p[0], p[0] - lane(1.3, 2.25), (p[1] - 7.7) * 0.8, (0.3 - p[1]) * 3)
      : box2(p[0] + 1.9 - (p[1] - 3.6) * -0.16, p[1] - 3.7, 1.55, 2.5, 1.1);
    const strap = Math.abs(p[1] + 1.35) - 0.98;
    // Rugas: lado de dentro das juntas, base do polegar e punho.
    const joints = best.finger < 4 && best.finger >= 0
      ? [0, FINGERS[best.finger].bones[0], FINGERS[best.finger].bones[0] + FINGERS[best.finger].bones[1]] : [0, THUMB.bones[0], THUMB.bones[0] + THUMB.bones[1]];
    const crease = Math.max(...joints.map((j) => Math.exp(-(((main.along - j) / 0.62) ** 2)))) * smooth(angle, 1, 2.1);
    const cuff = Math.exp(-(((p[1] + 0.1) / 0.9) ** 2)) * 0.8 + smooth(-p[1], 2.4, 3) * 0.7;
    const limit = (v: number) => THREE.MathUtils.clamp(v, -2.5, 2.5);
    zone.set([limit(pad), limit(palm), limit(seam), limit(strap)], i * 4);
    surf.set([THREE.MathUtils.clamp(shut * 0.95, 0, 0.9), onFinger > 0.5 ? main.along : p[1], Math.min(1, crease + cuff), 9], i * 4);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('zone', new THREE.BufferAttribute(zone, 4));
  geometry.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);
  geometry.scale(0.01, 0.01, 0.01);
  geometry.computeBoundingSphere();
  return { geometry, inverse: field.inverse.map((m) => { const s = m.clone(); s.elements[12] *= 0.01; s.elements[13] *= 0.01; s.elements[14] *= 0.01; return s; }) };
}
