// Traçador de caminhos em WebGPU: recebe triângulos com cor e devolve, para cada ponto pedido, a luz que chega ali.
import { buildBvh } from './bvh.ts';

export interface Lamp { at: [number, number, number]; /** Intensidade por cor. */ color: [number, number, number]; /** Direção do facho e cosseno da borda; sem isto, ilumina para todo lado. */ aim?: [number, number, number]; edge?: number }

export interface Sky { zenith: number[]; middle: number[]; horizon: number[]; ground: number[]; gain: number }

export interface Scene {
  /** Nove números por triângulo. */
  pos: Float32Array;
  /** Três por triângulo. */
  albedo: Float32Array;
  /** Chance de o raio parar no triângulo, 0..1: folhagem recortada deixa passar parte da luz. Sem isto, tudo é cheio. */
  opacity?: Float32Array;
  sunDir: [number, number, number];
  sun: [number, number, number];
  sky: Sky;
  lamps: Lamp[];
}

const WGSL = /* wgsl */ `
struct Node { lo: vec3f, left: u32, hi: vec3f, count: u32 };
struct Tri { a: vec3f, id: u32, e1: vec3f, f0: u32, e2: vec3f, f1: u32 };
struct Point { p: vec3f, a: f32, n: vec3f, b: f32 };
struct Out { rgb: vec3f, w: f32, dir: vec3f, sky: f32, bad: f32, near: f32, sun: f32, sq: f32 };
struct Lamp { at: vec3f, edge: f32, color: vec3f, r: f32, aim: vec3f, s: f32 };
struct Params {
  first: u32, count: u32, sample0: u32, samples: u32,
  sunDir: vec3f, bounces: u32,
  sun: vec3f, lamps: u32,
  zenith: vec3f, gain: f32,
  middle: vec3f, mode: u32,
  horizon: vec3f, unit: f32,
  ground: vec3f, spare: u32,
};
@group(0) @binding(0) var<storage, read> nodes: array<Node>;
@group(0) @binding(1) var<storage, read> tris: array<Tri>;
@group(0) @binding(2) var<storage, read> albedo: array<vec4f>;
@group(0) @binding(3) var<storage, read> open: array<u32>;
@group(0) @binding(4) var<storage, read> points: array<Point>;
@group(0) @binding(5) var<storage, read_write> outs: array<Out>;
@group(0) @binding(6) var<uniform> P: Params;
@group(0) @binding(7) var<storage, read> lamps: array<Lamp>;
@group(0) @binding(8) var<storage, read> eyes: array<vec4f>;
const PI = 3.14159265;
var<private> stack: array<u32, 40>;
var<private> rng: u32;

fn next() -> f32 {
  rng = rng * 747796405u + 2891336453u;
  let w = ((rng >> ((rng >> 28u) + 4u)) ^ rng) * 277803737u;
  return f32((w >> 22u) ^ w) * 2.3283064365386963e-10;
}
fn mixu(a: u32) -> u32 {
  var h = a; h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u; return h;
}
struct Hit { t: f32, tri: u32, back: bool, slot: u32 };
fn slab(n: Node, o: vec3f, inv: vec3f, far: f32) -> f32 {
  let a = (n.lo - o) * inv; let b = (n.hi - o) * inv;
  let lo = min(a, b); let hi = max(a, b);
  let t0 = max(max(lo.x, lo.y), max(lo.z, 0.0)); let t1 = min(min(hi.x, hi.y), min(hi.z, far));
  return select(1e30, t0, t0 <= t1 * 1.0000004);
}
fn trace(o: vec3f, d: vec3f, far: f32, any: bool) -> Hit {
  var h = Hit(far, 0xffffffffu, false, 0u);
  let inv = 1.0 / select(d, vec3f(1e-20), abs(d) < vec3f(1e-20));
  var sp = 0u; var at = 0u;
  if (slab(nodes[0], o, inv, h.t) > 1e29) { return h; }
  loop {
    let n = nodes[at];
    if (n.count > 0u) {
      for (var i = n.left; i < n.left + n.count; i++) {
        let t = tris[i];
        let q = cross(d, t.e2);
        let det = dot(t.e1, q);
        if (abs(det) < 1e-12) { continue; }
        let f = 1.0 / det;
        let s = o - t.a;
        let u = f * dot(s, q);
        if (u < 0.0 || u > 1.0) { continue; }
        let r = cross(s, t.e1);
        let v = f * dot(d, r);
        if (v < 0.0 || u + v > 1.0) { continue; }
        let z = f * dot(t.e2, r);
        if (z > 0.0 && z < h.t) {
          let solid = albedo[t.id].a;
          if (solid < 1.0 && next() > solid) { continue; }
          h.t = z; h.tri = t.id; h.back = det < 0.0; h.slot = i;
          if (any) { return h; }
        }
      }
    } else {
      let a = slab(nodes[n.left], o, inv, h.t);
      let b = slab(nodes[n.left + 1u], o, inv, h.t);
      if (a < 1e29 && b < 1e29) {
        if (a <= b) { stack[sp] = n.left + 1u; at = n.left; } else { stack[sp] = n.left; at = n.left + 1u; }
        sp++;
        continue;
      }
      if (a < 1e29) { at = n.left; continue; }
      if (b < 1e29) { at = n.left + 1u; continue; }
    }
    if (sp == 0u) { break; }
    sp--;
    at = stack[sp];
  }
  return h;
}
fn normalOf(slot: u32) -> vec3f { return normalize(cross(tris[slot].e1, tris[slot].e2)); }
fn isOpen(tri: u32, back: bool) -> bool { let k = tri * 2u + select(0u, 1u, back); return (open[k >> 5u] & (1u << (k & 31u))) != 0u; }
fn skyLight(d: vec3f) -> vec3f {
  if (d.y < 0.0) { return P.ground; }
  var c = mix(P.horizon, P.middle, smoothstep(0.0, 0.22, d.y));
  c = mix(c, P.zenith, smoothstep(0.15, 0.85, d.y));
  // Em volta do sol o céu é mais claro.
  let s = max(dot(d, P.sunDir), 0.0);
  c += P.sun * 0.03 * pow(s, 6.0);
  return c * P.gain;
}
fn cosine(n: vec3f, u: vec2f) -> vec3f {
  let r = sqrt(u.x); let phi = 2.0 * PI * u.y;
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z); let b = n.x * n.y * a;
  let t = vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x); let w = vec3f(b, s + n.y * n.y * a, -n.y);
  return normalize(t * r * cos(phi) + w * r * sin(phi) + n * sqrt(max(0.0, 1.0 - u.x)));
}
fn sphere(u: vec2f) -> vec3f {
  let z = 1.0 - 2.0 * u.x; let r = sqrt(max(0.0, 1.0 - z * z)); let phi = 2.0 * PI * u.y;
  return vec3f(r * cos(phi), r * sin(phi), z);
}
fn lampWeight(i: u32, o: vec3f, n: vec3f) -> f32 {
  let l = lamps[i]; let v = l.at - o; let r2 = dot(v, v); let d = v / sqrt(r2);
  return max(0.0, dot(n, d)) / max(r2 / (P.unit * P.unit), 0.2) * smoothstep(l.edge, mix(l.edge, 1.0, 0.45), dot(-d, l.aim)) * (l.color.x + l.color.y + l.color.z);
}
/** Lâmpadas: sorteia uma pelo que ela entregaria sem sombra. */
fn lampLight(o: vec3f, n: vec3f) -> vec3f {
  if (P.lamps == 0u) { return vec3f(0.0); }
  var sum = 0.0;
  for (var i = 0u; i < P.lamps; i++) { sum += lampWeight(i, o, n); }
  if (sum <= 0.0) { return vec3f(0.0); }
  var left = next() * sum; var pick = 0u; var w = 0.0;
  for (var i = 0u; i < P.lamps; i++) {
    let k = lampWeight(i, o, n);
    if (k <= 0.0) { continue; }
    pick = i; w = k; left -= k;
    if (left <= 0.0) { break; }
  }
  if (w <= 0.0) { return vec3f(0.0); }
  let l = lamps[pick];
  let goal = l.at + (vec3f(next(), next(), next()) - 0.5) * 2.0 * l.r;
  let v = goal - o; let dist = length(v); let d = v / dist;
  let cone = smoothstep(l.edge, mix(l.edge, 1.0, 0.45), dot(-d, l.aim));
  let c = max(0.0, dot(n, d));
  if (c * cone <= 0.0) { return vec3f(0.0); }
  if (trace(o, d, dist - l.r * 1.8, true).tri != 0xffffffffu) { return vec3f(0.0); }
  return l.color * c * cone / max(dist * dist / (P.unit * P.unit), 0.2) / PI * (sum / w);
}
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

@compute @workgroup_size(64)
fn light(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= P.count) { return; }
  let i = gid.x + P.first;
  let at = points[i];
  rng = mixu(i * 9781u + P.sample0 * 6271u + 17u);
  let spin = vec2f(f32(mixu(i)) , f32(mixu(i ^ 0x9e3779b9u))) * 2.3283064365386963e-10;
  // a = quanto o ponto se afasta da superfície, em metros.
  let eps = max(at.a, 0.004) * P.unit;
  var sum = vec3f(0.0); var way = vec3f(0.0); var seen = 0.0; var bad = 0.0; var near = 0.0; var straight = 0.0; var sq = 0.0;
  for (var s = 0u; s < P.samples; s++) {
    let k = f32(s + P.sample0) + 0.5;
    let u = fract(vec2f(0.7548776662466927, 0.5698402909980532) * k + spin);
    var d: vec3f; var o = at.p; var L = vec3f(0.0);
    if (P.mode == 2u) { d = sphere(u); } else {
      d = cosine(at.n, u);
      o = at.p + at.n * eps;
      L = lampLight(o, at.n);
    }
    let first = d;
    var thr = vec3f(1.0);
    for (var b = 0u; b < P.bounces; b++) {
      let h = trace(o, d, 1e9, false);
      if (h.tri == 0xffffffffu) { L += thr * skyLight(d); if (b == 0u) { seen += 1.0; } break; }
      if (b == 0u && h.t < 0.5 * P.unit) { near += 1.0; }
      if (!isOpen(h.tri, h.back)) { if (b == 0u) { bad += 1.0; } break; }
      let n = normalOf(h.slot) * select(1.0, -1.0, h.back);
      let q = o + d * h.t + n * 0.004 * P.unit;
      thr *= albedo[h.tri].rgb;
      let c = dot(n, P.sunDir);
      if (c > 0.0 && trace(q, P.sunDir, 1e9, true).tri == 0xffffffffu) { L += thr * P.sun * c / PI; }
      L += thr * lampLight(q, n);
      if (b >= 2u) { let keep = clamp(max(thr.x, max(thr.y, thr.z)), 0.1, 0.95); if (next() > keep) { break; } thr /= keep; }
      d = cosine(n, vec2f(next(), next()));
      o = q;
    }
    L = min(L, vec3f(12.0));
    sum += L;
    way += lum(L) * first;
    sq += lum(L) * lum(L);
  }
  if (P.mode == 2u) {
    straight = select(0.0, 1.0, trace(at.p, P.sunDir, 1e9, true).tri == 0xffffffffu) * f32(P.samples);
  }
  outs[i].rgb += sum; outs[i].w += f32(P.samples); outs[i].dir += way; outs[i].sky += seen; outs[i].bad += bad; outs[i].near += near; outs[i].sun += straight; outs[i].sq += sq;
}

/** Que lado do triângulo está no ar: enxerga o céu, um ponto onde se joga ou outro lado que já se sabe aberto. */
@compute @workgroup_size(64)
fn sides(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= P.count) { return; }
  let i = gid.x + P.first;
  let at = points[i];
  rng = mixu(i * 9781u + P.sample0 * 6271u + 91u);
  let eps = 0.006 * P.unit;
  var seen = 0.0; var play = 0.0; var via = 0.0;
  let o = at.p + at.n * eps;
  for (var s = 0u; s < P.samples; s++) {
    let h = trace(o, cosine(at.n, vec2f(next(), next())), 1e9, false);
    if (h.tri == 0xffffffffu) { seen += 1.0; } else if (isOpen(h.tri, h.back)) { via += 1.0; }
  }
  // a = onde começa a lista de pontos de jogo desta região; b = quantos.
  let begin = u32(at.a);
  for (var k = begin; k < begin + u32(at.b); k++) {
    let v = eyes[k].xyz - o; let len = length(v);
    if (dot(v, at.n) > 0.02 * len && trace(o, v / len, len, true).tri == 0xffffffffu) { play += 1.0; }
  }
  outs[i].w += f32(P.samples); outs[i].sky += seen; outs[i].bad += play; outs[i].near += via;
}

/** Curvatura da superfície: canto fechado junta sujeira, quina viva gasta. rgb.x = canto, rgb.y = quina. */
@compute @workgroup_size(64)
fn bend(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= P.count) { return; }
  let i = gid.x + P.first;
  let at = points[i];
  rng = mixu(i * 9781u + P.sample0 * 6271u + 53u);
  let CORNER = 0.7; let EDGE = 0.2;
  var corner = 0.0; var edge = 0.0;
  for (var s = 0u; s < P.samples; s++) {
    let d = cosine(at.n, vec2f(next(), next()));
    let h = trace(at.p + at.n * 0.006 * P.unit, d, CORNER * P.unit, false);
    if (h.tri != 0xffffffffu) { corner += 1.0 - h.t / (CORNER * P.unit); }
    // Por dentro do sólido: sair logo por uma face de outro lado quer dizer que a quina está perto.
    let g = trace(at.p - at.n * 0.012 * P.unit, -cosine(at.n, vec2f(next(), next())), EDGE * P.unit, false);
    if (g.tri != 0xffffffffu && abs(dot(normalOf(g.slot), at.n)) < 0.75) { edge += 1.0 - g.t / (EDGE * P.unit); }
  }
  outs[i].rgb += vec3f(corner, edge, 0.0); outs[i].w += f32(P.samples);
}
`;

const POINT = 8;
export const OUT = 12;

export class Tracer {
  private readonly device: GPUDevice;
  private readonly lightPipe: GPUComputePipeline;
  private readonly sidePipe: GPUComputePipeline;
  private readonly bendPipe: GPUComputePipeline;
  private readonly layout: GPUBindGroupLayout;
  private readonly buffers: Record<string, GPUBuffer> = {};
  private readonly scene: Scene;
  private readonly unit: number;
  readonly tris: number;

  static async create(scene: Scene, unit: number): Promise<Tracer> {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('Sem WebGPU');
    const device = await adapter.requestDevice({
      requiredLimits: {
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize,
        maxStorageBuffersPerShaderStage: Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage),
      },
    });
    const messages = (await device.createShaderModule({ code: WGSL }).getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (messages.length) throw new Error(messages.map((m) => `WGSL ${m.lineNum}: ${m.message} | ${WGSL.split('\n')[m.lineNum - 1]}`).join('\n'));
    device.addEventListener('uncapturederror', (e) => console.error('[b] GPU', (e as GPUUncapturedErrorEvent).error.message));
    return new Tracer(device, scene, unit);
  }

  private constructor(device: GPUDevice, scene: Scene, unit: number) {
    this.device = device;
    this.scene = scene;
    this.unit = unit;
    const { pos, albedo } = scene;
    const n = (this.tris = pos.length / 9);
    const t0 = performance.now();
    const bvh = buildBvh(pos);
    console.log(`[b] árvore: ${n} triângulos, ${bvh.nodes.length / 8} nós, fundo ${bvh.depth}, ${Math.round(performance.now() - t0)} ms`);
    if (bvh.depth > 39) throw new Error(`Árvore funda demais: ${bvh.depth}`);
    const tris = new Float32Array(n * 12);
    const ids = new Uint32Array(tris.buffer);
    bvh.order.forEach((t, i) => {
      const [a, o] = [t * 9, i * 12];
      for (let k = 0; k < 3; k++) {
        tris[o + k] = pos[a + k];
        tris[o + 4 + k] = pos[a + 3 + k] - pos[a + k];
        tris[o + 8 + k] = pos[a + 6 + k] - pos[a + k];
      }
      ids[o + 3] = t;
    });
    const colors = new Float32Array(n * 4);
    for (let t = 0; t < n; t++) colors.set([...albedo.subarray(t * 3, t * 3 + 3), scene.opacity?.[t] ?? 1], t * 4);
    const lampData = new Float32Array(Math.max(1, scene.lamps.length) * 12);
    scene.lamps.forEach((l, i) => lampData.set([...l.at, l.aim ? l.edge ?? 0 : -2, ...l.color, 0.12 * unit, ...(l.aim ?? [0, -1, 0]), 0], i * 12));
    const make = (name: string, data: Float32Array | Uint32Array, usage: number) => {
      const b = device.createBuffer({ size: Math.max(16, data.byteLength), usage: usage | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, 0, data as BufferSource);
      this.buffers[name] = b;
    };
    make('nodes', bvh.nodes, GPUBufferUsage.STORAGE);
    make('tris', tris, GPUBufferUsage.STORAGE);
    make('albedo', colors, GPUBufferUsage.STORAGE);
    make('lamps', lampData, GPUBufferUsage.STORAGE);
    make('eyes', new Float32Array(4), GPUBufferUsage.STORAGE);
    make('open', new Uint32Array(Math.ceil((n * 2) / 32)).fill(0), GPUBufferUsage.STORAGE);
    const module = device.createShaderModule({ code: WGSL });
    const kinds = ['read-only-storage', 'read-only-storage', 'read-only-storage', 'read-only-storage', 'read-only-storage', 'storage', 'uniform', 'read-only-storage', 'read-only-storage'] as const;
    this.layout = device.createBindGroupLayout({ entries: kinds.map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })) });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    this.lightPipe = device.createComputePipeline({ layout, compute: { module, entryPoint: 'light' } });
    this.sidePipe = device.createComputePipeline({ layout, compute: { module, entryPoint: 'sides' } });
    this.bendPipe = device.createComputePipeline({ layout, compute: { module, entryPoint: 'bend' } });
  }

  dispose(): void {
    Object.values(this.buffers).forEach((b) => b.destroy());
    this.device.destroy();
  }

  /** Dois bits por triângulo: frente e verso no ar. */
  setOpen(open: Uint8Array): void {
    const bits = new Uint32Array(Math.ceil(open.length / 32));
    open.forEach((v, i) => { if (v) bits[i >> 5] |= 1 << (i & 31); });
    this.device.queue.writeBuffer(this.buffers.open, 0, bits as BufferSource);
  }

  setEyes(eyes: Float32Array): void {
    this.buffers.eyes.destroy();
    this.buffers.eyes = this.device.createBuffer({ size: eyes.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(this.buffers.eyes, 0, eyes as BufferSource);
  }

  /** `points`: oito números cada (posição, a, normal, b). Devolve OUT números por ponto, somados em `spp` amostras. */
  async run(kind: 'light' | 'probe' | 'sides' | 'bend', points: Float32Array, spp: number, bounces = 5, note = ''): Promise<Float32Array> {
    const { device, scene, unit } = this;
    const n = points.length / POINT;
    const input = device.createBuffer({ size: points.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(input, 0, points as BufferSource);
    const output = device.createBuffer({ size: n * OUT * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const uniform = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const { nodes, tris, albedo, open, lamps, eyes } = this.buffers;
    const group = device.createBindGroup({ layout: this.layout, entries: [nodes, tris, albedo, open, input, output, uniform, lamps, eyes].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const params = new ArrayBuffer(128);
    const [u, f] = [new Uint32Array(params), new Float32Array(params)];
    const { sky } = scene;
    f.set(scene.sunDir, 4);
    u[7] = bounces;
    f.set(scene.sun, 8);
    u[11] = scene.lamps.length;
    f.set([...sky.zenith, sky.gain], 12);
    f.set(sky.middle, 16);
    u[19] = kind === 'probe' ? 2 : 1;
    f.set([...sky.horizon, unit], 20);
    f.set(sky.ground, 24);
    const began = performance.now();
    // Fatias curtas: a GPU é a mesma que desenha a tela de quem está usando o computador.
    let chunk = 16384;
    const per = kind === 'sides' ? spp : 8;
    let told = began;
    for (let s = 0; s < spp; s += per) {
      for (let first = 0; first < n;) {
        const count = Math.min(chunk, n - first);
        u.set([first, count, s, Math.min(per, spp - s)], 0);
        device.queue.writeBuffer(uniform, 0, params);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        pass.setPipeline(kind === 'sides' ? this.sidePipe : kind === 'bend' ? this.bendPipe : this.lightPipe);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(count / 64));
        pass.end();
        const t = performance.now();
        device.queue.submit([encoder.finish()]);
        await device.queue.onSubmittedWorkDone();
        const took = performance.now() - t;
        first += count;
        if (took < 20 && chunk < 1 << 20) chunk *= 2;
        else if (took > 70 && chunk > 1024) chunk = Math.max(1024, chunk >> 1);
      }
      if (performance.now() - told > 4000) {
        told = performance.now();
        console.log(`[b] ${note || kind}: ${s + per}/${spp} amostras, ${((told - began) / 1000).toFixed(1)} s`);
      }
    }
    const read = device.createBuffer({ size: output.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(output, 0, read, 0, output.size);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const result = new Float32Array(read.getMappedRange().slice(0));
    [input, output, uniform, read].forEach((b) => b.destroy());
    console.log(`[b] ${note || kind}: ${n} pontos x ${spp} em ${((performance.now() - began) / 1000).toFixed(1)} s`);
    return result;
  }
}
