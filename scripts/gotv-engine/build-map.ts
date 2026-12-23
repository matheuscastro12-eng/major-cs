/**
 * Converte um mapa do projeto (public/maps3d) para o BSP que o Xash3D desenha, com luz e rebatimento assados.
 * Nada aqui vem do CS 1.6 nem do CS:GO: a malha é a mesma do GOTV atual e as texturas são as CC0 da Poly Haven.
 *
 * Uso: node scripts/gotv-engine/build-map.ts de_dust2 [de_mirage ...]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { parseMapMesh } from '../../src/v3/engine/render3d/environment.ts';
import { dressMesh } from '../../src/v3/engine/render3d/mapSkins.ts';
import { MAP_SUN_DIRECTION, MAP_THEMES } from '../../src/v3/engine/render3d/mapThemes.ts';
import { LOOSE, parseLightData, parseMapShape } from '../../src/v3/engine/render3d/navPaths.ts';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';
import { PBR_INFO } from '../../src/v3/engine/render3d/textures.ts';
import { createTrainYard } from '../../src/v3/engine/render3d/trainYard.ts';
import type { MapId, MapMeta } from '../../src/v3/types.ts';
import { packLight } from '../../src/v3/engine/gotvEngine/mapFile.ts';
import { mapPaints } from '../../src/v3/engine/gotvEngine/paints.ts';
import { UNITS_PER_METRE } from '../../src/v3/engine/gotvEngine/protocol.ts';
import { writeBsp } from './bsp.ts';
import type { BspFace, BspTexinfo, BspTexture } from './bsp.ts';
import { lin, MapPaint } from './light.ts';
import type { V3 } from './light.ts';

const ROOT = new URL('../../', import.meta.url).pathname;
/** Lado do luxel, em unidades da engine (40 = 1 m). */
const LUXEL = 10;
/** Lightmap maior que isto por face não cabe na página do motor. */
const MAX_LUXELS = 60;

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

interface Poly {
  loop: number[]; n: V3; skin: number;
  /** Eixos do ladrilho, os mesmos do shader do GOTV atual. */
  side: V3; up: V3;
  /** Altura do piso no pé desta parede. */
  foot: number;
}

const read = (file: string): ArrayBuffer => {
  const b = readFileSync(`${ROOT}public/maps3d/${file}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

function loadMap(mapId: MapId) {
  const meta = JSON.parse(readFileSync(`${ROOT}public/maps3d/${mapId}_meta.json`, 'utf8')) as MapMeta;
  const nav = JSON.parse(readFileSync(`${ROOT}public/maps3d/${mapId}_nav.json`, 'utf8'));
  const shape = parseMapShape(read(`${mapId}_shape.bin`));
  const position = parseMapMesh(read(`${mapId}.bin`), shape).getAttribute('position').array as Float32Array;
  const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
  return { meta, nav, shape, position, metre, light: parseLightData(read(`${mapId}_light.bin`)) };
}

/** Junta triângulos do mesmo plano e da mesma pele em polígonos convexos. Os vértices do meio da aresta ficam, senão abre fresta. */
function mergeConvex(tris: number[][], at: (v: number) => [number, number], limit: number): number[][] {
  const polys: (number[] | null)[] = tris.map((t) => t.slice());
  const owner = new Map<string, number>();
  const claim = (p: number) => polys[p]!.forEach((a, i, l) => owner.set(`${a},${l[(i + 1) % l.length]}`, p));
  polys.forEach((_, i) => claim(i));
  const turn = (a: number, b: number, c: number) => {
    const [p, q, r] = [at(a), at(b), at(c)];
    return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
  };
  const fits = (loop: number[]) => {
    if (loop.length > 28 || new Set(loop).size !== loop.length) return false;
    for (let i = 0; i < loop.length; i++) if (turn(loop[i], loop[(i + 1) % loop.length], loop[(i + 2) % loop.length]) < -1e-5) return false;
    const xs = loop.map((v) => at(v)[0]); const ys = loop.map((v) => at(v)[1]);
    return Math.max(...xs) - Math.min(...xs) < limit && Math.max(...ys) - Math.min(...ys) < limit;
  };
  for (let changed = true; changed;) {
    changed = false;
    for (let p = 0; p < polys.length; p++) {
      const loop = polys[p];
      if (!loop) continue;
      for (let i = 0; i < loop.length; i++) {
        const [a, b] = [loop[i], loop[(i + 1) % loop.length]];
        const q = owner.get(`${b},${a}`);
        if (q === undefined || q === p || !polys[q]) continue;
        const other = polys[q]!;
        const j = other.indexOf(b);
        if (other[(j + 1) % other.length] !== a) continue;
        const rest = [...other.slice(j + 1), ...other.slice(0, j)].slice(1);
        const joined = [...loop.slice(0, i + 1), ...rest, ...loop.slice(i + 1)];
        if (!fits(joined)) continue;
        polys[p] = joined; polys[q] = null;
        claim(p);
        changed = true;
        break;
      }
    }
  }
  return polys.filter((p): p is number[] => p !== null);
}

function polygons(mapId: MapId, data: ReturnType<typeof loadMap>): { vertices: V3[]; polys: Poly[] } {
  const { position: p, shape, metre } = data;
  const skins = dressMesh(mapId, p, shape.of, LOOSE, data.light, data.nav, metre, shape.filled);
  // Na Train o GOTV troca vagão e trilho da malha por peças modeladas, que continuam no three: os da malha só fazem sombra.
  const ray = mapId === 'de_train' ? new MeshRay(p) : null;
  const yard = ray && createTrainYard(metre, (x, z, from) => {
    const t = ray.hit({ x, y: from, z }, { x, y: from - 4, z });
    return t === null ? null : from - 4 * t;
  });
  const vertices: V3[] = [];
  const known = new Map<string, number>();
  const weld = (o: number) => {
    const key = `${Math.round(p[o] * 160)},${Math.round(p[o + 1] * 160)},${Math.round(p[o + 2] * 160)}`;
    let at = known.get(key);
    if (at === undefined) { known.set(key, at = vertices.length); vertices.push([p[o], p[o + 1], p[o + 2]]); }
    return at;
  };
  const groups = new Map<string, { n: V3; skin: number; foot: number; tris: number[][] }>();
  for (let t = 0; t < p.length / 9; t++) {
    if (yard && [0, 3, 6].every((v) => yard.hides(p[t * 9 + v], p[t * 9 + v + 1], p[t * 9 + v + 2]))) continue;
    const tri = [weld(t * 9), weld(t * 9 + 3), weld(t * 9 + 6)];
    if (new Set(tri).size < 3) continue;
    const [a, b, c] = tri.map((v) => vertices[v]);
    const area: V3 = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    if (Math.hypot(...area) < 1e-6) continue;
    const skin = Math.round(skins[t * 6]);
    const key = shape.of[t] === LOOSE ? `t${t}` : `${shape.of[t]}|${skin}|${dot(area, [shape.table[shape.of[t] * 4], shape.table[shape.of[t] * 4 + 1], shape.table[shape.of[t] * 4 + 2]]) > 0}`;
    let group = groups.get(key);
    if (!group) groups.set(key, group = { n: [0, 0, 0], skin, foot: skins[t * 6 + 1], tris: [] });
    for (let k = 0; k < 3; k++) group.n[k] += area[k];
    group.tris.push(tri);
  }
  const paints = mapPaints(mapId); const cuts = new Map<string, number>();
  /** Parede com barra pintada vira duas faces, cortadas na altura da tinta: na luz a borda sairia borrada. */
  const banded = (poly: Poly): Poly[] => {
    const band = paints[poly.skin].band;
    if (!band || Math.abs(poly.n[1]) >= 0.6) return [poly];
    const y = poly.foot + band.height * metre; const [low, high]: number[][] = [[], []];
    poly.loop.forEach((v, i) => {
      const w = poly.loop[(i + 1) % poly.loop.length]; const [a, b] = [vertices[v][1] - y, vertices[w][1] - y];
      if (a <= 0) low.push(v);
      if (a >= 0) high.push(v);
      if (a * b >= 0) return;
      // Vizinha que divide a aresta divide o corte.
      const key = `${Math.min(v, w)},${Math.max(v, w)},${y.toFixed(3)}`; let cut = cuts.get(key);
      if (cut === undefined) { const t = a / (a - b); cuts.set(key, cut = vertices.push([0, 1, 2].map((k) => vertices[v][k] + (vertices[w][k] - vertices[v][k]) * t) as V3) - 1); }
      low.push(cut); high.push(cut);
    });
    return [{ ...poly, loop: high }, { ...poly, loop: low, skin: band.paint }].filter((q) => q.loop.length >= 3);
  };
  const polys: Poly[] = [];
  const limit = (MAX_LUXELS * LUXEL) / UNITS_PER_METRE * metre;
  for (const { n: sum, skin, foot, tris } of groups.values()) {
    const n = unit(sum);
    const flat = Math.abs(n[1]) >= 0.6;
    const side: V3 = flat ? [1, 0, 0] : unit([n[2], 0, -n[0]]);
    let up: V3 = flat ? [0, 0, 1] : cross(n, side);
    if (up[1] < 0) up = [-up[0], -up[1], -up[2]];
    // Base com a mesma mão da normal, para medir convexidade.
    const u = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n));
    const w = cross(n, u);
    for (const loop of mergeConvex(tris, (v) => [dot(vertices[v], u), dot(vertices[v], w)], limit)) polys.push(...banded({ loop, n, skin, side, up, foot }));
  }
  return { vertices, polys };
}

/** Quantos luxels a face ocupa. Tem que dar o mesmo que o motor calcula em Mod_CalcSurfaceExtents. */
function luxelsOf(poly: Poly, vertices: V3[], step: number): { x0: number; y0: number; w: number; h: number } {
  const xs = poly.loop.map((v) => Math.fround(dot(vertices[v], poly.side) / step)); const ys = poly.loop.map((v) => Math.fround(dot(vertices[v], poly.up) / step));
  const [x0, y0] = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys))];
  return { x0, y0, w: Math.ceil(Math.max(...xs)) - x0 + 1, h: Math.ceil(Math.max(...ys)) - y0 + 1 };
}

/** Chama gotv-engine/tools/bake.c, que devolve cinco números por luxel (light.ts). */
function bake(mapId: MapId, data: ReturnType<typeof loadMap>, vertices: V3[], polys: Poly[], owner: Int32Array): { bytes: Uint8Array; at: number[]; size: { w: number; h: number }[] } {
  const theme = MAP_THEMES[mapId]; const tool = `${tmpdir()}/rtm-bake`;
  execFileSync('cc', ['-O3', '-march=native', '-ffast-math', '-o', tool, `${ROOT}gotv-engine/tools/bake.c`, '-lm', '-lpthread']);
  const skins = mapPaints(mapId).map(({ skin }) => lin(skin.color));
  const step = LUXEL / UNITS_PER_METRE * data.metre;
  const scaled = (hex: number, by: number) => lin(hex).map((c) => c * by);
  const boxes = polys.map((poly) => luxelsOf(poly, vertices, step));
  const at: number[] = []; let luxels = 0; let loops = 0;
  for (const b of boxes) { at.push(luxels); luxels += b.w * b.h; }
  for (const poly of polys) loops += poly.loop.length;
  const triangles = data.position.length / 9;
  const file = new ArrayBuffer(24 + 64 + skins.length * 12 + triangles * 36 + vertices.length * 12 + loops * 4 + polys.length * 80 + triangles * 4);
  const f = new Float32Array(file); const n = new Int32Array(file);
  n.set([triangles, polys.length, vertices.length, loops, luxels, skins.length]);
  f.set([...unit(MAP_SUN_DIRECTION[mapId]), ...scaled(theme.sun.color, theme.sun.intensity), ...scaled(theme.ambient.sky, theme.ambient.intensity * 0.62), ...scaled(theme.ambient.ground, theme.ambient.intensity * 0.3), 0.55 * data.metre, theme.ambient.bounce * 0.5, step, 0.012 * data.metre], 6);
  let o = 22;
  for (const s of skins) { f.set(s, o); o += 3; }
  f.set(data.position, o); o += data.position.length;
  for (const v of vertices) { f.set(v, o); o += 3; }
  for (const poly of polys) { n.set(poly.loop, o); o += poly.loop.length; }
  let first = 0;
  polys.forEach((poly, i) => {
    const b = boxes[i]; const c = [0, 1, 2].map((k) => poly.loop.reduce((s, v) => s + vertices[v][k], 0) / poly.loop.length);
    n.set([first, poly.loop.length, poly.skin, b.w, b.h, b.x0, b.y0, at[i]], o); f.set([...poly.n, ...poly.side, ...poly.up, ...c], o + 8); o += 20; first += poly.loop.length;
  });
  n.set(owner, o);
  // Mesma entrada e mesmo programa, mesma luz: mexer só no formato do arquivo não assa tudo outra vez.
  const key = createHash('sha1').update(new Uint8Array(file)).update(readFileSync(`${ROOT}gotv-engine/tools/bake.c`)).digest('hex').slice(0, 16);
  const [input, output] = [`${tmpdir()}/rtm-bake.in`, `${tmpdir()}/rtm-bake-${key}.out`];
  if (!existsSync(output)) {
    writeFileSync(input, new Uint8Array(file));
    execFileSync(tool, [input, `${output}.part`, String(availableParallelism())], { stdio: 'inherit' });
    renameSync(`${output}.part`, output);
  }
  return { bytes: new Uint8Array(readFileSync(output)), at, size: boxes };
}

/**
 * Peças da malha encostadas deixam duas faces no mesmo plano, e a placa de vídeo pisca entre as duas. A que está inteira dentro
 * de outra sai; a que só cruza vem meio centímetro para a frente. `left` guarda o contorno de antes: uma cópia fica no lugar, senão o
 * céu aparece pela fresta entre ela e as vizinhas.
 */
function settleOverlaps(polys: Poly[], vertices: V3[], metre: number, left: Map<Poly, number[]>): Poly[] {
  const near = 0.012 * metre; const nudge = 0.006 * metre;
  interface Flat { poly: Poly; d: number; area: number; points: [number, number][]; lo: [number, number]; hi: [number, number]; u: V3; w: V3 }
  const groups = new Map<string, Flat[]>();
  for (const poly of polys) {
    const { n } = poly; const u = unit(Math.abs(n[1]) < 0.9 ? cross([0, 1, 0], n) : cross([1, 0, 0], n)); const w = cross(n, u);
    const points = poly.loop.map((v) => [dot(vertices[v], u), dot(vertices[v], w)] as [number, number]);
    let area = 0;
    points.forEach(([a, b], i) => { const [c, e] = points[(i + 1) % points.length]; area += (a * e - c * b) / 2; });
    const flat: Flat = { poly, d: dot(vertices[poly.loop[0]], n), area: Math.abs(area), points, u, w,
      lo: [Math.min(...points.map((q) => q[0])), Math.min(...points.map((q) => q[1]))], hi: [Math.max(...points.map((q) => q[0])), Math.max(...points.map((q) => q[1]))] };
    const key = n.map((v) => Math.round(v * 40)).join();
    const list = groups.get(key); if (list) list.push(flat); else groups.set(key, [flat]);
  }
  /** Quanto o ponto está para dentro do polígono (negativo = fora). */
  const depth = (p: [number, number], ring: [number, number][]) => {
    let least = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % ring.length]]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > 1e-6) least = Math.min(least, ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l);
    }
    return least;
  };
  /** O pedaço de `ring` que cai dentro de `cut` (Sutherland-Hodgman). */
  const clip = (ring: [number, number][], cut: [number, number][]) => {
    let out = ring;
    for (let i = 0; i < cut.length && out.length; i++) {
      const [a, b] = [cut[i], cut[(i + 1) % cut.length]]; const side = (p: [number, number]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const next: [number, number][] = [];
      out.forEach((p, j) => {
        const q = out[(j + 1) % out.length]; const [s, t] = [side(p), side(q)];
        if (s >= 0) next.push(p);
        if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const k = s / (s - t); next.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
      });
      out = next;
    }
    return out;
  };
  // Vizinhas do mesmo plano andam juntas e dividem o vértice novo.
  const moves = new Map<string, number>();
  const lifted = (v: number, n: V3, by: number) => {
    const key = `${v}|${n.map((c) => Math.round(c * 40)).join()}|${by}`; let at = moves.get(key);
    if (at === undefined) moves.set(key, at = vertices.push([0, 1, 2].map((k) => vertices[v][k] + n[k] * by) as V3) - 1);
    return at;
  };
  const gone = new Set<Poly>(); let moved = 0;
  for (const list of groups.values()) {
    list.sort((a, b) => b.area - a.area);
    const cells = new Map<string, Flat[]>(); const size = 2;
    for (const f of list) {
      let level = 0; const seen = new Set<Flat>();
      // Folga: normais um fio diferentes giram um pouco as coordenadas de cada plano.
      const loose = 0.3; const span = [0, 1].map((k) => [Math.floor((f.lo[k] - loose) / size), Math.floor((f.hi[k] + loose) / size)]);
      for (let x = span[0][0]; x <= span[0][1]; x++) for (let y = span[1][0]; y <= span[1][1]; y++) for (const big of cells.get(`${x},${y}`) ?? []) {
        if (seen.has(big) || gone.has(f.poly)) continue;
        seen.add(big);
        if (big.lo[0] > f.hi[0] + loose || big.hi[0] < f.lo[0] - loose || big.lo[1] > f.hi[1] + loose || big.hi[1] < f.lo[1] - loose) continue;
        const flat = f.poly.loop.map((v) => [dot(vertices[v], big.u), dot(vertices[v], big.w)] as [number, number]);
        const off = f.poly.loop.map((v) => dot(vertices[v], big.poly.n) - big.d);
        if (off.every((v) => Math.abs(v) < near) && flat.every((p) => depth(p, big.points) > -near)) { gone.add(f.poly); continue; }
        // Só conta o pedaço em que uma cobre a outra: duas paredes compridas um fio tortas se cruzam no meio e se afastam nas pontas.
        const shared = clip(flat, big.points); let area = 0;
        shared.forEach(([a, b], i) => { const [c, e] = shared[(i + 1) % shared.length]; area += (a * e - c * b) / 2; });
        if (Math.abs(area) < (0.07 * metre) ** 2) continue;
        // Altura de f sobre o plano da maior, linear nas coordenadas dele.
        const { n } = f.poly; const tilt = dot(n, big.poly.n); const rise = shared.map(([a, b]) => (f.d - a * dot(n, big.u) - b * dot(n, big.w)) / tilt - big.d);
        const low = Math.min(...rise); if (low > near || Math.max(...rise) < -near) continue;
        level = Math.max(level, Math.min(5, Math.ceil(1 - low / nudge)));
      }
      if (gone.has(f.poly)) continue;
      if (level) {
        moved++;
        left.set(f.poly, f.poly.loop);
        f.poly.loop = f.poly.loop.map((v) => lifted(v, f.poly.n, nudge * level));
      }
      for (let x = span[0][0]; x <= span[0][1]; x++) for (let y = span[1][0]; y <= span[1][1]; y++) { const at = `${x},${y}`; const c = cells.get(at); if (c) c.push(f); else cells.set(at, [f]); }
    }
  }
  console.log(`  sobrepostas: ${gone.size} saíram, ${moved} vieram para a frente`);
  return polys.filter((p) => !gone.has(p));
}

/** Vértice encostado no meio da aresta de outra face abre um furo de um pixel por onde o céu aparece: a aresta passa a ter ele também. */
function stitch(polys: Poly[], vertices: V3[], reach: number, against: Poly[] = polys): number {
  const size = 1; const cells = new Map<string, number[]>(); let added = 0;
  for (const v of new Set(against.flatMap((q) => q.loop))) {
    const key = vertices[v].map((c) => Math.floor(c / size)).join(); const list = cells.get(key); if (list) list.push(v); else cells.set(key, [v]);
  }
  for (const poly of polys) {
    const loop: number[] = [];
    poly.loop.forEach((v, i) => {
      loop.push(v);
      const [a, b] = [vertices[v], vertices[poly.loop[(i + 1) % poly.loop.length]]];
      const e: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...e); const found: [number, number][] = [];
      const [lo, hi] = [0, 1].map((s) => [0, 1, 2].map((k) => Math.floor(((s ? Math.max : Math.min)(a[k], b[k]) + (s ? reach : -reach)) / size)));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (const u of cells.get(`${x},${y},${z}`) ?? []) {
        if (poly.loop.includes(u)) continue;
        const o: V3 = [vertices[u][0] - a[0], vertices[u][1] - a[1], vertices[u][2] - a[2]]; const t = dot(o, e) / l;
        if (t > reach && t < l - reach && Math.hypot(...cross(o, e)) / l < reach) found.push([t, u]);
      }
      // Dois vértices quase no mesmo ponto: um basta.
      let last = -Infinity;
      for (const [t, u] of found.sort((p, q) => p[0] - q[0])) if (t - last > reach && loop.length < 60) { loop.push(u); last = t; added++; }
    });
    poly.loop = loop;
  }
  return added;
}

function build(mapId: MapId): void {
  const began = Date.now(); const data = loadMap(mapId); const { metre } = data;
  const made = polygons(mapId, data); const { vertices } = made;
  // Os dois lados de cada face, como o GOTV desenha: a malha tem triângulo virado ao contrário, e prédio oco se vê por dentro da janela.
  const flip = (q: Poly): Poly => ({ ...q, loop: q.loop.slice().reverse(), n: [-q.n[0], -q.n[1], -q.n[2]] });
  let polys = made.polys.flatMap((poly) => [poly, flip(poly)]);
  const left = new Map<Poly, number[]>();
  polys = settleOverlaps(polys, vertices, metre, left);
  // Caco com menos de 4 cm de lado não aparece na transmissão.
  polys = polys.filter((q) => {
    let twice: V3 = [0, 0, 0];
    for (let i = 1; i + 1 < q.loop.length; i++) {
      const [a, b, c] = [vertices[q.loop[0]], vertices[q.loop[i]], vertices[q.loop[i + 1]]];
      const e = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      twice = [twice[0] + e[0], twice[1] + e[1], twice[2] + e[2]];
    }
    return Math.hypot(...twice) / 2 > (0.04 * metre) ** 2;
  });
  console.log(`${mapId}: ${data.position.length / 9} triângulos -> ${made.polys.length} polígonos -> ${polys.length} faces (${((Date.now() - began) / 1000).toFixed(0)} s)`);

  // Que polígono mora em cada triângulo, para o rebatimento. Cor média do polígono basta.
  const cell = new Map<string, number[]>();
  const size = 1.5;
  polys.forEach((poly, i) => {
    const lo = [0, 1, 2].map((k) => Math.min(...poly.loop.map((v) => vertices[v][k]))); const hi = [0, 1, 2].map((k) => Math.max(...poly.loop.map((v) => vertices[v][k])));
    for (let x = Math.floor(lo[0] / size); x <= Math.floor(hi[0] / size); x++) for (let y = Math.floor(lo[1] / size); y <= Math.floor(hi[1] / size); y++) for (let z = Math.floor(lo[2] / size); z <= Math.floor(hi[2] / size); z++) {
      const key = `${x},${y},${z}`; const list = cell.get(key); if (list) list.push(i); else cell.set(key, [i]);
    }
  });
  // Vértice no meio de uma aresta reta em todas as faces que o usam não segura nada: sai de todas.
  const corner = new Uint8Array(vertices.length);
  for (const { loop } of polys) loop.forEach((v, i) => {
    const [a, b, c] = [vertices[loop[(i + loop.length - 1) % loop.length]], vertices[v], vertices[loop[(i + 1) % loop.length]]];
    const bend = Math.hypot(...cross(unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), unit([c[0] - b[0], c[1] - b[1], c[2] - b[2]])));
    if (bend > 0.012) corner[v] = 1;
  });
  for (const poly of polys) { const kept = poly.loop.filter((v) => corner[v]); if (kept.length >= 3) poly.loop = kept; }
  console.log(`  ${stitch(polys, vertices, 0.012 * metre)} vértices costurados em aresta vizinha`);
  const p = data.position; const polyOf = new Int32Array(p.length / 9).fill(-1);
  for (let t = 0; t < polyOf.length; t++) {
    const c = [0, 1, 2].map((k) => (p[t * 9 + k] + p[t * 9 + 3 + k] + p[t * 9 + 6 + k]) / 3);
    const n = unit(cross([p[t * 9 + 3] - p[t * 9], p[t * 9 + 4] - p[t * 9 + 1], p[t * 9 + 5] - p[t * 9 + 2]], [p[t * 9 + 6] - p[t * 9], p[t * 9 + 7] - p[t * 9 + 1], p[t * 9 + 8] - p[t * 9 + 2]]));
    let best = Infinity;
    for (const i of cell.get(c.map((v) => Math.floor(v / size)).join()) ?? []) {
      const poly = polys[i]; const a = vertices[poly.loop[0]];
      const off = Math.abs(dot(poly.n, [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
      if (off > 0.05 || dot(poly.n, n) < 0.9) continue;
      const m = [0, 1, 2].map((k) => poly.loop.reduce((s, v) => s + vertices[v][k], 0) / poly.loop.length - c[k]);
      const d = Math.hypot(m[0], m[1], m[2]); if (d < best) { best = d; polyOf[t] = i; }
    }
  }
  const count = new Set(polys.flatMap((q) => q.loop)).size;
  console.log(`  ${count} vértices antes da luz`);
  if (process.env.DRY) return;
  const lit = bake(mapId, data, vertices, polys, polyOf);
  const linear = new Float32Array(lit.bytes.buffer, lit.bytes.byteOffset, lit.bytes.length / 4);
  const paint = new MapPaint(mapId, data.light, metre);
  const shade = new Uint8Array((linear.length / 5) * 3);
  const grid = LUXEL / UNITS_PER_METRE * metre;
  polys.forEach((poly, i) => {
    const { x0, y0, w, h } = lit.size[i]; const d = dot(poly.n, vertices[poly.loop[0]]); const flat = Math.abs(poly.n[1]) >= 0.6;
    const range = (axis: V3) => { const list = poly.loop.map((v) => dot(vertices[v], axis)); return [Math.min(...list), Math.max(...list)]; };
    const [xs, ys] = [range(poly.side), range(poly.up)];
    for (let q = 0; q < w * h; q++) {
      const a = Math.min(xs[1], Math.max(xs[0], (x0 + (q % w)) * grid)); const b = Math.min(ys[1], Math.max(ys[0], (y0 + Math.floor(q / w)) * grid));
      // No piso os eixos do ladrilho são x e z do mundo, e a altura sai do plano.
      const at: V3 = flat ? [a, (d - poly.n[0] * a - poly.n[2] * b) / poly.n[1], b] : [0, 1, 2].map((k) => poly.side[k] * a + poly.up[k] * b + poly.n[k] * d) as V3;
      paint.luxel(at, poly.n, poly.skin, poly.foot, { sky: linear, at: (lit.at[i] + q) * 5 }, shade, (lit.at[i] + q) * 3);
    }
  });
  const baked = polys.map((_, i) => shade.subarray(lit.at[i] * 3, (lit.at[i] + lit.size[i].w * lit.size[i].h) * 3));
  console.log(`${mapId}: luz assada, ${(linear.length / 5).toLocaleString('pt-BR')} luxels (${((Date.now() - began) / 1000).toFixed(0)} s)`);

  const k = UNITS_PER_METRE / metre;
  const engine = (v: ArrayLike<number>): V3 => [v[0] * k, -v[2] * k, v[1] * k];
  const turnAxis = (v: V3): V3 => [v[0], -v[2], v[1]];
  const textures: BspTexture[] = mapPaints(mapId).map(({ file: name, skin }) => {
    const units = PBR_INFO[skin.photo].metres * (skin.scale ?? 1) * UNITS_PER_METRE;
    const width = Math.max(16, Math.round(units / LUXEL) * 16);
    return { name, width, height: width };
  });
  textures.push({ name: 'sky', width: 16, height: 16 });
  const texinfos: BspTexinfo[] = []; const infoAt = new Map<string, number>();
  const texinfo = (poly: Poly): number => {
    const key = `${poly.skin}|${[...poly.side, ...poly.up].map((v) => v.toFixed(4)).join()}`;
    let at = infoAt.get(key);
    if (at === undefined) {
      infoAt.set(key, at = texinfos.length);
      // 16 texels por luxel, em qualquer pele: o lightmap e a textura andam juntos no formato.
      const s = 16 / LUXEL;
      texinfos.push({ s: [...turnAxis(poly.side).map((v) => v * s), 0] as [number, number, number, number], t: [...turnAxis(poly.up).map((v) => v * s), 0] as [number, number, number, number], texture: poly.skin });
    }
    return at;
  };
  // Só os vértices usados, para caber em 16 bits.
  const used = new Map<number, number>(); const out: number[][] = [];
  const vertex = (v: number) => { let at = used.get(v); if (at === undefined) { used.set(v, at = out.length); out.push(engine(vertices[v])); } return at; };
  const faces: BspFace[] = polys.map((poly, i) => {
    const normal = turnAxis(poly.n); const loop = poly.loop.map(vertex).reverse();
    return { loop, normal, dist: loop.reduce((s, v) => s + dot(normal, out[v]), 0) / loop.length, texinfo: texinfo(poly), light: baked[i] };
  });
  // As cópias que tapam a fresta usam a luz da face que saiu do lugar, sem gastar espaço. A conta de luxels tem que bater.
  const copies = polys.flatMap((poly, i) => { const loop = left.get(poly); return loop ? [{ ...poly, loop, i }] : []; }); let behind = 0;
  stitch(copies, vertices, 0.012 * metre, polys);
  for (const copy of copies) {
    const [a, b] = [luxelsOf(copy, vertices, grid), lit.size[copy.i]];
    if (a.x0 !== b.x0 || a.y0 !== b.y0 || a.w !== b.w || a.h !== b.h) continue;
    const loop = copy.loop.map(vertex).reverse(); const { normal, texinfo: info, light } = faces[copy.i]; behind++;
    faces.push({ loop, normal, dist: loop.reduce((s, v) => s + dot(normal, out[v]), 0) / loop.length, texinfo: info, light });
  }
  console.log(`  ${behind} de ${copies.length} cópias atrás das que saíram do plano`);
  // Caixa de céu em volta de tudo, virada para dentro. Folgada: a câmera tática fica bem acima do mapa.
  const lo = [0, 1, 2].map((a) => out.reduce((m, v) => Math.min(m, v[a]), Infinity) - (a === 2 ? 900 : 9000)); const hi = [0, 1, 2].map((a) => out.reduce((m, v) => Math.max(m, v[a]), -Infinity) + 9000);
  const sky = texinfos.push({ s: [1, 0, 0, 0], t: [0, 1, 0, 0], texture: textures.length - 1, special: true }) - 1;
  for (let a = 0; a < 3; a++) for (const end of [0, 1]) {
    const [b, c] = [(a + 1) % 3, (a + 2) % 3];
    const corner = (x: number, y: number) => { const v = [0, 0, 0]; v[a] = end ? hi[a] : lo[a]; v[b] = x ? hi[b] : lo[b]; v[c] = y ? hi[c] : lo[c]; return out.push(v) - 1; };
    const loop = [corner(0, 0), corner(0, 1), corner(1, 1), corner(1, 0)];
    const normal: V3 = [0, 0, 0]; normal[a] = end ? -1 : 1;
    faces.push({ loop: end ? loop.reverse() : loop, normal, dist: normal[a] * (end ? hi[a] : lo[a]), texinfo: sky, light: null });
  }
  const spawn = engine(data.nav.nodes[Object.keys(data.nav.nodes).find((n) => /Spawn/.test(n)) ?? Object.keys(data.nav.nodes)[0]]);
  const sunE = turnAxis(unit(MAP_SUN_DIRECTION[mapId]));
  const sc = lin(MAP_THEMES[mapId].sun.color).map((v) => Math.round(255 * v ** (1 / 2.2)));
  const entities = [
    `{\n"classname" "worldspawn"\n"message" "${data.meta.displayName}"\n"skyname" "rtm_${mapId}"\n"MaxRange" "32768"\n}`,
    `{\n"classname" "info_player_start"\n"origin" "${spawn.map((v, a) => Math.round(v + (a === 2 ? 72 : 0))).join(' ')}"\n}`,
    `{\n"classname" "light_environment"\n"pitch" "${(-Math.asin(sunE[2]) * 180 / Math.PI).toFixed(1)}"\n"angles" "0 ${(Math.atan2(-sunE[1], -sunE[0]) * 180 / Math.PI).toFixed(1)} 0"\n"_light" "${sc.join(' ')} 200"\n}`,
  ].join('\n');
  if (process.env.DRY) { console.log(`  ${out.length} vértices, ${faces.length} faces`); return; }
  const file = writeBsp(out, textures, texinfos, faces, `${entities}\n`);
  const packed = gzipSync(packLight(file), { level: 9 });
  mkdirSync(`${ROOT}public/gotv-engine/maps`, { recursive: true });
  writeFileSync(`${ROOT}public/gotv-engine/maps/${mapId}.bin`, packed);
  console.log(`${mapId}: ${faces.length} faces, ${out.length} vértices, ${texinfos.length} texinfos, ${(file.length / 1048576).toFixed(1)} MB, ${(packed.length / 1048576).toFixed(1)} MB comprimido (${((Date.now() - began) / 1000).toFixed(0)} s)`);
}

for (const id of process.argv.slice(2)) build(id as MapId);
