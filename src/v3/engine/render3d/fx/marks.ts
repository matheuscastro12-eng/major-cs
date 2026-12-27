// Marcas que ficam no mapa até o fim do round: chão queimado e furo de bala. Cada uma é recortada dos triângulos de verdade
// em volta do ponto: acompanha degrau e quina e nunca sobra no ar. Elas multiplicam a cor que já está na superfície, então
// a luz, a sombra e o material de baixo valem de graça, e um desenho só serve a qualquer parede.
import * as THREE from 'three';
import { GI_HEAD } from '../gi.ts';
import type { MeshRay } from '../meshRay.ts';
import { GROUND_HEAD } from './ground.ts';
import type { FloorPatch } from './floorPatch.ts';
import type { GroundRows } from './ground.ts';
import type { ParticleUniforms } from './layer.ts';
import type { Pieces } from './pieces.ts';
import { SURFACES } from './surfaces.ts';
import type { Strike } from './surfaces.ts';

export type ScarKind = 'fire' | 'he' | 'c4';
const SCARS: Record<ScarKind, number> = { fire: 0, he: 1, c4: 2 };

/** Furos guardados. Cada um raramente passa de quatro triângulos recortados. */
export const MAX_HOLES_SHOWN = 160;
const HOLE_VERTICES = 48;
export const MAX_SCARS = 20;
const SCAR_VERTICES = 2400;
const STRIDE = 16;
/** Quanto a marca fica à frente da superfície, em metros. */
const LIFT = 0.003;

const VERTEX = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler3D;
#define varying out
${GI_HEAD}
#undef varying
in vec3 position;
in vec3 aLocal;
in vec3 aNormal;
in vec3 aAxis;
in vec4 aInfo;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uEye;
uniform vec2 uFogRange;
out vec3 vLocal;
out vec3 vAt;
out float vFog;
flat out vec3 vNormal;
flat out vec3 vAxis;
flat out vec4 vInfo;
flat out vec3 vToward;
void main() {
  vLocal = aLocal;
  vAt = position;
  vNormal = aNormal;
  vAxis = aAxis;
  vInfo = aInfo;
  // De onde vem a maior parte da luz: ela desenha o relevo da cratera.
  vec3 sky = uGi > 0.5 ? giWay(position).xyz : vec3(0.0, 1.0, 0.0);
  float open = uGi > 0.5 ? giLight(position).a : 1.0;
  vToward = normalize(sky + uSunDir * open * 0.9 + vec3(0.0, 0.05, 0.0));
  vFog = smoothstep(uFogRange.x, uFogRange.y, distance(position, uEye));
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
uniform highp sampler3D uCloud;
uniform float uNow;
uniform float uMetre;
in vec3 vLocal;
in vec3 vAt;
in float vFog;
flat in vec3 vNormal;
flat in vec3 vAxis;
flat in vec4 vInfo;
flat in vec3 vToward;
layout(location = 0) out vec4 outColor;
float ramp(float a, float b, float v) { float t = clamp((v - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
/** A marca pronta: \`tint\` multiplica a parede, e longe some na neblina. */
void lay(vec3 tint) { outColor = vec4(mix(tint, vec3(1.0), vFog), 1.0); }
`;

/** \`vInfo\`: material, sorteio, nascimento, raio do desenho em metros. */
const HOLE = /* glsl */ `${HEAD}
vec4 grain(vec2 q, float scale) { return texture(uCloud, vec3(q * scale + vInfo.y * 3.7, vInfo.y * 11.0)); }
/** Contorno torto: distância ao centro com a beirada mordida. */
float bitten(vec2 q, float bite) { return length(q) * (1.0 + bite * (grain(q, 0.16).r - 0.38)); }
/** Relevo em raios do desenho: negativo é para dentro da parede. */
float high(vec2 q, int kind) {
  if (kind == 3) { float r = length(q); return -0.34 * exp(-r * r * 26.0) + 0.05 * exp(-pow((r - 0.3) * 9.0, 2.0)); }
  if (kind == 4) { vec2 g = vec2(q.x * 2.1, q.y * 0.72); float r = bitten(g, 0.9); return -0.5 * (1.0 - ramp(0.1, 0.24, r)) - 0.13 * (1.0 - ramp(0.2, 0.7, r)) * (0.4 + grain(vec2(q.x * 3.0, q.y * 0.16), 0.5).g); }
  if (kind == 6) { float r = bitten(q, 0.5); return -0.2 * exp(-r * r * 9.0) + 0.09 * exp(-pow((r - 0.5) * 6.0, 2.0)); }
  if (kind == 7) return -0.12 * (1.0 - ramp(0.04, 0.09, length(q)));
  if (kind == 8) return -0.35 * (1.0 - ramp(0.04, 0.2, bitten(q, 0.6)));
  float r = bitten(q, kind == 1 ? 1.1 : 0.8);
  float bowl = kind == 5 ? 0.42 : kind == 1 ? 0.62 : 0.52;
  return -0.5 * (1.0 - ramp(0.09, 0.2, r)) - 0.2 * (1.0 - ramp(bowl * 0.62, bowl, r)) * (0.75 + 0.5 * grain(q, 0.55).g);
}
void main() {
  vec2 q = vLocal.xy / vInfo.w;
  int kind = int(vInfo.x + 0.5);
  float r = length(q);
  if (r > 1.0) discard;
  float e = 0.02;
  float h = high(q, kind);
  vec2 slope = vec2(high(q + vec2(e, 0.0), kind) - h, high(q + vec2(0.0, e), kind) - h) / e;
  vec3 side = cross(vNormal, vAxis);
  vec3 n = normalize(vNormal - vAxis * slope.x - side * slope.y);
  float relief = clamp(1.0 + 1.15 * (dot(n, vToward) - dot(vNormal, vToward)), 0.25, 1.9);
  vec4 g = grain(q, 0.3);
  float tint = 1.0, shown = 1.0 - ramp(0.8, 1.0, r);
  vec3 stain = vec3(1.0);
  if (kind == 3) {
    // Metal: tinta arrancada em volta de um amassado, com riscos de metal vivo.
    float bare = 1.0 - ramp(0.2, 0.46, bitten(q, 1.0));
    float ray = ramp(0.55, 0.95, grain(vec2(atan(q.y, q.x) * 1.4, r * 0.12), 0.45).g) * (1.0 - ramp(0.3, 0.95, r));
    tint = mix(1.0, 2.3, max(bare, ray * 0.6)) * mix(0.12, 1.0, ramp(0.07, 0.19, r));
  } else if (kind == 4) {
    // Madeira: buraco escuro e fibra clara levantada no sentido do veio.
    vec2 v = vec2(q.x * 2.1, q.y * 0.72);
    float torn = 1.0 - ramp(0.24, 0.62, bitten(v, 0.9));
    float fibre = grain(vec2(q.x * 3.2, q.y * 0.14), 0.5).g;
    tint = mix(1.0, 1.15 + 0.75 * fibre, torn) * mix(0.1, 1.0, ramp(0.1, 0.24, bitten(v, 0.9)));
  } else if (kind == 6) {
    tint = 1.0 - 0.22 * exp(-r * r * 9.0);
    // A areia se fecha.
    shown *= 1.0 - ramp(12.0, 24.0, uNow - vInfo.z);
  } else if (kind == 7) {
    // Vidro: furo pequeno, trincas claras em estrela, cada uma de um tamanho, e pedaços de anel entre elas.
    float turn = (atan(q.y, q.x) / 6.28318 + 0.5) * 11.0 + 0.5 * (grain(q, 0.1).r - 0.4) + vInfo.y * 5.0;
    float id = mod(floor(turn), 11.0), luck = fract(sin(id * 12.99 + vInfo.y * 78.2) * 43758.5);
    float gap = abs(fract(turn) - 0.5) / 11.0 * 6.28318 * r;
    float line = (1.0 - smoothstep(0.006, 0.022, gap)) * (1.0 - ramp(0.35 + 0.5 * luck, 0.5 + 0.5 * luck, r));
    float ring = (1.0 - smoothstep(0.006, 0.02, abs(r - 0.2 - 0.16 * luck))) * step(0.35, luck);
    tint = (1.0 + 7.0 * max(line, ring * 0.7) + 3.0 * exp(-r * r * 90.0)) * mix(0.05, 1.0, ramp(0.035, 0.07, r));
  } else if (kind == 8) {
    tint = mix(0.2, 1.0, ramp(0.05, 0.17, bitten(q, 0.6)));
  } else {
    float edge = bitten(q, kind == 1 ? 1.1 : 0.8), bowl = kind == 5 ? 0.42 : kind == 1 ? 0.62 : 0.52;
    float open = 1.0 - ramp(bowl * 0.9, bowl, edge);
    // Material novo aparece claro; no reboco dá para ver o tijolo no fundo.
    float fresh = kind == 2 ? 1.12 : kind == 5 ? 0.82 : 1.28;
    tint = mix(1.0, fresh * (0.82 + 0.4 * g.g), open);
    if (kind == 1) stain = mix(vec3(1.0), vec3(0.9, 0.76, 0.66), open * ramp(0.42, 0.24, edge));
    tint *= mix(0.09, 1.0, ramp(0.09, 0.21, edge));
    // Trincas saindo da cratera; no azulejo elas vão até a beirada.
    float crack = ramp(0.7, 0.92, grain(q, kind == 5 ? 0.24 : 0.2).r) * step(bowl * 0.8, edge);
    tint *= 1.0 - crack * (kind == 5 ? 0.6 : 0.42) * (1.0 - ramp(0.55, 1.0, r));
    // Pó claro que gruda em volta.
    tint *= 1.0 + 0.1 * (1.0 - ramp(0.4, 0.95, r)) * (1.0 - open);
  }
  // De longe o desenho cabe em poucos pontos: vira uma mancha média em vez de cintilar.
  float small = clamp(length(fwidth(q)) * 1.1 - 0.25, 0.0, 1.0);
  tint = mix(tint * relief, kind == 3 ? 1.1 : 0.72, small);
  lay(mix(vec3(1.0), stain * tint, shown));
}`;

/** \`vInfo\`: linha do piso + 32 x tipo, meio lado da grade, nascimento, raio em metros. \`vLocal\`: leste, sul e altura. */
const SCAR = /* glsl */ `${HEAD}
${GROUND_HEAD}
void main() {
  int kind = int(vInfo.x) / 32;
  vec2 g = groundAt(vLocal.xy, vInfo.x - float(kind * 32), vInfo.y);
  // Na beirada de um degrau alto a face desce além do piso: ali a mancha também some.
  float R = vInfo.w, age = uNow - vInfo.z, up = max(vLocal.z - g.x, (g.x - vLocal.z) * 1.5 - 0.25);
  up = max(up, 0.0);
  vec3 w = vAt / uMetre;
  vec4 wide = texture(uCloud, vec3(w.x * 0.19, w.y * 0.19, w.z * 0.19));
  vec4 fine = texture(uCloud, vec3(w.zx * 0.83, w.y * 0.83));
  // Atrás da parede a mancha não chega.
  float reach = 1.0 - ramp(R * 1.02, R * 1.2, g.y);
  float burnt, soot;
  if (kind == 0) {
    float d = g.y + (wide.b - 0.5) * 1.3 + (fine.b - 0.5) * 0.4;
    burnt = (1.0 - ramp(R * 0.5, R * 0.95, d)) * (0.72 + 0.28 * ramp(0.75, 0.2, wide.r)) * (0.84 + 0.16 * fine.r);
    soot = 1.0 - ramp(R * 0.82, R * 1.08, d);
    // O chão vai escurecendo debaixo do fogo.
    float grown = ramp(-0.3, 4.5, age);
    burnt *= grown;
    soot *= grown;
    burnt *= 1.0 - ramp(0.1, 0.9, up);
    soot *= 1.0 - ramp(0.2, 1.5, up);
  } else {
    vec3 at = vec3(vLocal.xy, up);
    float r = length(at) / R;
    // Raios de fuligem para fora do ponto do estouro.
    vec2 way = normalize(vLocal.xy + 1e-4);
    float ray = texture(uCloud, vec3(way * 0.62, vInfo.z * 0.37 + r * 0.05)).r * 0.7 + texture(uCloud, vec3(way.yx * 1.4, vInfo.z * 0.61)).g * 0.3;
    // A granada só suja o piso; a C4 queima.
    float light = kind == 1 ? 1.0 : 0.0;
    float d = r * mix(0.4 + 1.35 * ray, 0.58 + 0.95 * ray, light) + (fine.b - 0.5) * 0.14;
    burnt = (1.0 - ramp(mix(0.2, 0.08, light), mix(0.66, 0.78, light), d)) * (0.76 + 0.24 * fine.r) * mix(1.0, 0.74, light);
    soot = 1.0 - ramp(0.3, 0.95, d);
    float grown = ramp(0.0, 0.08, age);
    burnt *= grown;
    soot *= grown;
  }
  vec3 tint = mix(vec3(1.0), vec3(0.74, 0.68, 0.62), soot * reach);
  lay(mix(tint, vec3(0.15, 0.134, 0.125), burnt * reach * 0.95));
}`;

/** Vagas de tamanho fixo num buffer só: a marca nova toma o lugar da mais velha. */
class Batch {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;
  private readonly data: Float32Array;
  private readonly buffer: THREE.InterleavedBuffer;
  private readonly slots: number;
  private readonly size: number;
  private next = 0;
  private used = 0;

  constructor(slots: number, size: number, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) {
    this.slots = slots;
    this.size = size;
    this.data = new Float32Array(slots * size * STRIDE);
    this.buffer = new THREE.InterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    [['position', 3], ['aLocal', 3], ['aNormal', 3], ['aAxis', 3], ['aInfo', 4]].reduce((at, [name, n]) => {
      geometry.setAttribute(name as string, new THREE.InterleavedBufferAttribute(this.buffer, n as number, at));
      return at + (n as number);
    }, 0);
    geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geometry, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader, uniforms, side: THREE.DoubleSide, toneMapped: false,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      // Multiplica a cor e deixa o alfa, que guarda a parte de luz direta, como estava.
      blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // Antes de qualquer outra transparência.
    this.mesh.renderOrder = -5;
  }

  /** `vertices` já no formato do buffer. */
  put(vertices: readonly number[]): void {
    const { size, data, buffer } = this;
    const slot = this.next;
    this.next = (this.next + 1) % this.slots;
    this.used = Math.max(this.used, slot + 1);
    const from = slot * size * STRIDE;
    data.fill(0, from, from + size * STRIDE);
    for (let i = 0; i < vertices.length; i++) data[from + i] = vertices[i];
    buffer.addUpdateRange(from, size * STRIDE);
    buffer.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, this.used * size);
    this.mesh.visible = true;
  }

  get count(): number { return this.used; }

  reset(): void {
    this.next = this.used = 0;
    this.mesh.visible = false;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

type Polygon = number[][];

/** Corta o polígono pelo plano `eixo · sinal <= limite` (Sutherland-Hodgman). */
export function cutPolygon(polygon: Polygon, axis: number, sign: number, limit: number): Polygon {
  const out: Polygon = [];
  for (let i = 0; i < polygon.length; i++) {
    const [a, b] = [polygon[i], polygon[(i + 1) % polygon.length]];
    const [da, db] = [a[axis] * sign - limit, b[axis] * sign - limit];
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

const area = (p: Polygon): number => {
  let sum = 0;
  for (let i = 0; i < p.length; i++) { const [a, b] = [p[i], p[(i + 1) % p.length]]; sum += a[0] * b[1] - a[1] * b[0]; }
  return Math.abs(sum) / 2;
};

export class Marks {
  readonly group = new THREE.Group();
  private readonly ray: MeshRay;
  private readonly pieces: Pieces;
  private readonly metre: number;
  private readonly holes: Batch;
  private readonly scars: Batch;
  private seed = 0.61;

  constructor(ray: MeshRay, pieces: Pieces, metre: number, ground: GroundRows, uniforms: ParticleUniforms & Record<string, THREE.IUniform>) {
    this.ray = ray;
    this.pieces = pieces;
    this.metre = metre;
    const shared = { ...uniforms, uGround: { value: ground.texture } };
    this.holes = new Batch(MAX_HOLES_SHOWN, HOLE_VERTICES, HOLE, shared);
    this.scars = new Batch(MAX_SCARS, SCAR_VERTICES, SCAR, shared);
    this.group.add(this.scars.mesh, this.holes.mesh);
  }

  get holeCount(): number { return this.holes.count; }
  get scarCount(): number { return this.scars.count; }

  /** Furo onde a bala bateu, na malha do mapa ou numa peça de cenário. `radius` em metros; `born` no relógio dos efeitos. */
  hole({ at, normal, kind, piece }: Pick<Strike, 'at' | 'normal' | 'kind' | 'piece'>, radius: number, born: number): void {
    const { metre } = this;
    this.seed = (this.seed + 0.6180339887) % 1;
    // Veio da madeira e tijolo seguem a vertical; no chão tanto faz.
    AXIS.crossVectors(Math.abs(normal.y) > 0.9 ? EAST : UP, normal).normalize();
    SIDE.crossVectors(normal, AXIS);
    const info = [SURFACES.indexOf(kind), this.seed, born, radius];
    const cuts: { polygon: Polygon; size: number; deep: number }[] = [];
    const take = (p: ArrayLike<number>, i: number) => {
      const polygon: Polygon = [];
      for (let v = i; v < i + 9; v += 3) {
        const [x, y, z] = [p[v] - at.x, p[v + 1] - at.y, p[v + 2] - at.z];
        const deep = (x * normal.x + y * normal.y + z * normal.z) / metre;
        polygon.push([(x * AXIS.x + y * AXIS.y + z * AXIS.z) / metre, (x * SIDE.x + y * SIDE.y + z * SIDE.z) / metre, deep]);
      }
      const cut = this.crop(polygon, radius, 0.035);
      if (cut.length < 3) return;
      const size = area(cut);
      // De lado para a parede: é outra face, dobrando a quina.
      if (size > 1e-6) cuts.push({ polygon: cut, size, deep: cut.reduce((sum, c) => sum + c[2], 0) / cut.length });
    };
    const r = radius * metre;
    if (piece) this.pieces.near(at, r, (tri) => take(tri, 0));
    else this.ray.near(at.x - r, at.z - r, at.x + r, at.z + r, (t) => take(this.ray.tris, t * 9));
    // Primeiro o que está na frente: fechado o quadrado, o que sobra ficaria escondido atrás.
    cuts.sort((a, b) => b.deep - a.deep);
    const out: number[] = [];
    let covered = 0;
    for (const { polygon, size } of cuts) {
      if (out.length >= HOLE_VERTICES * STRIDE || covered > 3.96 * radius * radius) break;
      covered += size;
      this.fan(polygon, at, normal, info, out, HOLE_VERTICES);
    }
    if (out.length) this.holes.put(out);
  }

  private crop(polygon: Polygon, radius: number, deep: number): Polygon {
    let cut = polygon;
    for (const [axis, limit] of [[0, radius], [1, radius], [2, deep]]) {
      cut = cutPolygon(cut, axis, 1, limit);
      if (cut.length >= 3) cut = cutPolygon(cut, axis, -1, limit);
      if (cut.length < 3) return cut;
    }
    return cut;
  }

  /** Polígono em leque, já de volta à cena. */
  private fan(polygon: Polygon, at: THREE.Vector3, normal: THREE.Vector3, info: readonly number[], out: number[], limit: number): void {
    const { metre } = this;
    const vertex = ([u, v, w]: number[]) => {
      const lift = w + LIFT;
      out.push(
        at.x + (AXIS.x * u + SIDE.x * v + normal.x * lift) * metre, at.y + (AXIS.y * u + SIDE.y * v + normal.y * lift) * metre, at.z + (AXIS.z * u + SIDE.z * v + normal.z * lift) * metre,
        u, v, w, normal.x, normal.y, normal.z, AXIS.x, AXIS.y, AXIS.z, info[0], info[1], info[2], info[3],
      );
    };
    for (let i = 1; i + 1 < polygon.length && out.length < limit * STRIDE; i++) [polygon[0], polygon[i], polygon[i + 1]].forEach(vertex);
  }

  /** Mancha no chão e no pé das paredes em volta de `at` (o chão, na cena). `row` é a linha dela em ground.ts, e `patch` o piso dela. */
  scar(kind: ScarKind, at: THREE.Vector3, radius: number, row: number, patch: FloorPatch, born: number): void {
    const { metre, ray } = this;
    const wide = radius * 1.15;
    const r = wide * metre;
    const p = ray.tris;
    const info = [row + SCARS[kind] * 32, patch.half, born, radius];
    const out: number[] = [];
    const tall = kind === 'fire' ? 1.3 : radius;
    const from = new THREE.Vector3(at.x, at.y + 0.6 * metre, at.z);
    const [mid, u, v, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    // O fogo lambe a face pelo lado em que há piso dele embaixo: o espelho da escada pega, o outro lado da parede não.
    const licked = (polygon: Polygon, side: number): boolean => {
      const [cx, cz, cy] = [(mid.x - at.x) / metre, (mid.z - at.z) / metre, (mid.y - at.y) / metre];
      return [[cx, cz, cy], ...polygon].some(([x, z, y]) => {
        const [px, pz] = [(x + cx) / 2 + n.x * 0.16 * side, (z + cz) / 2 + n.z * 0.16 * side];
        return patch.wayAt(px, pz) < radius * 1.1 && patch.heightAt(px, pz) < (y + cy) / 2 + 0.05;
      });
    };
    const near: number[] = [];
    ray.near(at.x - r, at.z - r, at.x + r, at.z + r, (t) => { near.push(t); });
    for (const t of near) {
      if (out.length >= SCAR_VERTICES * STRIDE) break;
      let polygon: Polygon = [];
      for (let k = 0; k < 3; k++) polygon.push([(p[t * 9 + k * 3] - at.x) / metre, (p[t * 9 + k * 3 + 2] - at.z) / metre, (p[t * 9 + k * 3 + 1] - at.y) / metre]);
      for (const [axis, sign, limit] of [[0, 1, wide], [0, -1, wide], [1, 1, wide], [1, -1, wide], [2, 1, tall], [2, -1, 1.5]]) {
        polygon = cutPolygon(polygon, axis, sign, limit);
        if (polygon.length < 3) break;
      }
      if (polygon.length < 3) continue;
      u.set(p[t * 9 + 3] - p[t * 9], p[t * 9 + 4] - p[t * 9 + 1], p[t * 9 + 5] - p[t * 9 + 2]);
      v.set(p[t * 9 + 6] - p[t * 9], p[t * 9 + 7] - p[t * 9 + 1], p[t * 9 + 8] - p[t * 9 + 2]);
      n.crossVectors(u, v).normalize();
      mid.set(0, 0, 0);
      for (const [x, z, y] of polygon) mid.add(u.set(x, y, z));
      mid.multiplyScalar(metre / polygon.length).add(at);
      if (n.dot(u.subVectors(from, mid)) < 0) n.negate();
      // Parede que o estouro não vê fica limpa: é o outro lado dela, ou outra sala.
      if (Math.abs(n.y) < 0.6 && kind === 'fire') {
        const side = licked(polygon, 1) ? 1 : licked(polygon, -1) ? -1 : 0;
        if (!side) continue;
        n.multiplyScalar(side);
      } else if (Math.abs(n.y) < 0.6) {
        const t2 = ray.hit(from, v.copy(mid).addScaledVector(n, 0.03 * metre));
        if (t2 !== null) continue;
      } else if (n.y < 0) continue;
      for (let i = 1; i + 1 < polygon.length && out.length < SCAR_VERTICES * STRIDE; i++) {
        for (const [x, z, y] of [polygon[0], polygon[i], polygon[i + 1]]) {
          out.push(at.x + x * metre + n.x * LIFT * metre, at.y + y * metre + n.y * LIFT * metre, at.z + z * metre + n.z * LIFT * metre, x, z, y, n.x, n.y, n.z, 1, 0, 0, info[0], info[1], info[2], info[3]);
        }
      }
    }
    if (out.length) this.scars.put(out);
  }

  reset(): void {
    this.holes.reset();
    this.scars.reset();
  }

  dispose(): void {
    this.holes.dispose();
    this.scars.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const EAST = new THREE.Vector3(1, 0, 0);
const AXIS = new THREE.Vector3();
const SIDE = new THREE.Vector3();
