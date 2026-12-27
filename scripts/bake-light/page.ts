// Assa a luz global de um mapa na GPU. Abre pelo vite: /scripts/bake-light/index.html?map=de_dust2&spp=256
// Quem chama é scripts/bake-light.mjs, que recebe os arquivos prontos por window.save.
import * as THREE from 'three';
import { MAP_UNIT_POSITIONS } from '../../src/v3/data/maps.ts';
import { unpackWorld } from '../../src/v3/engine/cs/worldFormat.ts';
import { buildDress, packDress, SPRAY_ID } from '../../src/v3/engine/render3d/dressing/format.ts';
import { FINISH_NAMES } from '../../src/v3/engine/render3d/dressing/kit.ts';
import { applyRendererSettings, createMapEnvironment, createTerrain, createTerrainHeight, parseMapMesh, TERRAIN_SEED } from '../../src/v3/engine/render3d/environment.ts';
import { GI_GAMMA, meshHash, packGi } from '../../src/v3/engine/render3d/giFormat.ts';
import { createMapProps } from '../../src/v3/engine/render3d/mapProps.ts';
import { MAP_DRESS, skinNames } from '../../src/v3/engine/render3d/mapSkins.ts';
import { MAP_SUN_DIRECTION, MAP_THEMES } from '../../src/v3/engine/render3d/mapThemes.ts';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';
import { LOOSE, loadMapBake, NavPaths, sampleLight } from '../../src/v3/engine/render3d/navPaths.ts';
import type { MapId } from '../../src/v3/types.ts';
import { atlasPoints, buildAtlas } from './charts.ts';
import { denoise } from './denoise.ts';
import { compose } from './compose.ts';
import { lookAround, playedCells } from './eyes.ts';
import { drawnRay } from './gaps.ts';
import { levelGround, sinkGround } from './ground.ts';
import { STYLES } from './styles.ts';
import { OUT, Tracer } from './tracer.ts';
import type { Lamp } from './tracer.ts';

const q = new URLSearchParams(location.search);
const id = (q.get('map') ?? 'de_dust2') as MapId;
const num = (name: string, fallback: number) => (q.get(name) ? Number(q.get(name)) : fallback);
const spp = num('spp', 256);
const [W, H] = [num('w', 2048), num('h', 2048)];
const say = (...text: unknown[]) => console.log('[b]', ...text);
const w = window as unknown as { save?: (name: string, base64: string) => Promise<void>; __DONE?: boolean; __S?: unknown };
const linear = (hex: number) => new THREE.Color(hex);
const base64 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
};

const meta = await (await fetch(`/maps3d/${id}_meta.json`)).json();
const buffer = await (await fetch(`/maps3d/${id}.bin`)).arrayBuffer();
const bake = { ...(await loadMapBake(id)), gi: null, dress: null };
/** dress=0 assa o mapa como era: caixas soltas espalhadas e nenhuma peça modelada. */
const dressed = q.get('dress') !== '0';
const metre = 100 / (meta.radarTransform.scale * 1024) / 0.0254;
const theme = MAP_THEMES[id];
const renderer = new THREE.WebGLRenderer();
applyRendererSettings(renderer as never, id);
const env = createMapEnvironment({ metre, mapId: id, meta, geometry: parseMapMesh(buffer, bake.shape), bake, quality: 'high' });
const nav = new NavPaths(meta, bake.nav);
const spotsOf = MAP_UNIT_POSITIONS[id];
const props = createMapProps({
  mapId: id, mapPositions: env.mapMesh.geometry.getAttribute('position').array, nav: bake.nav, light: env.lightUniforms, metre,
  sites: { A: nav.node(spotsOf.siteA), B: nav.node(spotsOf.siteB) },
  spots: Object.keys(meta.landmarks).filter((n) => !/Spawn|^Bombsite/.test(n)).map((n) => nav.node(n)), dressed,
});
/** As letras dos bombs que a cena pinta na parede: nada se pendura em cima delas. */
const painted = props.group.children.filter(({ name }) => /^site-.-wall$/.test(name)).map(({ position: p, scale, quaternion }) => {
  const out = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
  return { at: [p.x, p.y - scale.y / 2, p.z] as [number, number, number], yaw: Math.atan2(out.x, out.z), w: scale.x / metre, h: scale.y / metre };
});
await new Promise((done) => setTimeout(done, 1500));

// ── Triângulos: primeiro os do mapa, depois os dos objetos ──
const mapPos = env.mapMesh.geometry.getAttribute('position').array as Float32Array;
const T = mapPos.length / 9;
const skins = env.mapMesh.geometry.getAttribute('aSkin').array;
const dress = MAP_DRESS[id];
const colors = skinNames(dress).map((name) => linear(dress.skins[name].color));
const pos: number[] = [];
const albedo: number[] = [];
const twoSided: number[] = [];
const cap = (c: number) => Math.min(0.82, c);
const addMesh = (mesh: THREE.Mesh, color?: THREE.Color) => {
  mesh.updateWorldMatrix(true, false);
  const g = mesh.geometry;
  const p = g.getAttribute('position');
  const c = g.getAttribute('color');
  const material = [mesh.material].flat()[0] as THREE.MeshStandardMaterial;
  const base = color ?? (material.map ? new THREE.Color(1, 1, 1) : material.color);
  const index = g.getIndex();
  const count = index ? index.count : p.count;
  const at = new THREE.Vector3();
  const matrices = mesh instanceof THREE.InstancedMesh ? Array.from({ length: mesh.count }, (_, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return m.premultiply(mesh.matrixWorld); }) : [mesh.matrixWorld];
  matrices.forEach((matrix, inst) => {
    const tint = new THREE.Color(1, 1, 1);
    if (mesh instanceof THREE.InstancedMesh && mesh.instanceColor) mesh.getColorAt(inst, tint);
    for (let i = 0; i < count; i += 3) {
      const rgb = [0, 0, 0];
      for (let v = 0; v < 3; v++) {
        const j = index ? index.getX(i + v) : i + v;
        at.fromBufferAttribute(p, j).applyMatrix4(matrix);
        pos.push(at.x, at.y, at.z);
        rgb[0] += (c ? c.getX(j) : 1) / 3;
        rgb[1] += (c ? c.getY(j) : 1) / 3;
        rgb[2] += (c ? c.getZ(j) : 1) / 3;
      }
      albedo.push(cap(rgb[0] * base.r * tint.r), cap(rgb[1] * base.g * tint.g), cap(rgb[2] * base.b * tint.b));
      twoSided.push(material.side === THREE.DoubleSide ? 1 : 0);
    }
  });
};
const soil = linear(dress.skins[dress.ground].color);
/** Triângulos do terreno provisório: dão lugar ao nivelado quando há cenário. */
const rough: [number, number][] = [];
env.group.traverse((o) => {
  if (!(o instanceof THREE.Mesh) || o === env.mapMesh || !o.visible) return;
  const from = pos.length / 9;
  if (o.name.startsWith('terrain')) addMesh(o, o.name === 'terrain-field' ? linear(theme.terrain.color) : soil);
  if (o.name === 'roofs') addMesh(o, linear(dress.skins[dress.roof].color));
  if (o.name.startsWith('piece')) addMesh(o);
  if (o.name.startsWith('terrain')) rough.push([from, pos.length / 9]);
});
if (!dressed) props.group.traverse((o) => { if (o instanceof THREE.Mesh && o.visible && !/^site-|shadow/.test(o.name)) addMesh(o); });
const extra = pos.length / 9;
let allPos = new Float32Array((T + extra) * 9);
allPos.set(mapPos);
allPos.set(pos, T * 9);
let allColor = new Float32Array((T + extra) * 3);
let opacity: Float32Array | undefined;
for (let t = 0; t < T; t++) {
  const c = colors[skins[t * 6]];
  allColor.set([cap(c.r), cap(c.g), cap(c.b)], t * 3);
}
allColor.set(albedo, T * 3);
say(`${id}: ${T} triângulos do mapa, ${extra} de objetos e terreno`);

// ── Luz ──
const sunColor = linear(theme.sun.color).multiplyScalar(theme.sun.intensity);
const wash = (hex: number, k = 0.4) => { const c = linear(hex); const g = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722; return [c.r + (g - c.r) * k, c.g + (g - c.g) * k, c.b + (g - c.b) * k]; };
const field = linear(theme.terrain.color);
const lamps: Lamp[] = (theme as unknown as { lamps?: Lamp[] }).lamps ?? [];
const sunDir = new THREE.Vector3(...MAP_SUN_DIRECTION[id]).normalize();
const skyDome = { zenith: wash(theme.sky.zenith), middle: wash(theme.sky.middle), horizon: wash(theme.sky.horizon), ground: [field.r * 0.5, field.g * 0.5, field.b * 0.5], gain: num('sky', 1) };
const stage = () => Tracer.create({ pos: allPos, albedo: allColor, opacity, sunDir: sunDir.toArray(), sun: [sunColor.r, sunColor.g, sunColor.b], lamps, sky: skyDome }, metre);
let tracer = await stage();

// ── Onde se joga: olhos em pé e agachados, um por metro ──
const world = unpackWorld(new Uint8Array(await new Response((await fetch(`/maps3d/${id}_engine.bin`)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
const eyes: number[] = [];
const every = Math.max(1, Math.round(metre / world.cell));
for (let c = 0; c < world.col.length; c++) {
  const [ix, iz] = [world.col[c] % world.gx, Math.floor(world.col[c] / world.gx)];
  if (ix % every || iz % every) continue;
  const y = world.origin[1] + world.height[c] * 0.005 * metre;
  for (const up of [0.9, 1.62]) eyes.push(world.origin[0] + ix * world.cell, y + up * metre, world.origin[2] + iz * world.cell, 0);
}
const E = eyes.length / 4;
say(`${E} pontos de vista de jogo`);
// Por região de 4 m: os 28 mais perto e 20 sorteados num raio de 45 m.
const zone = 4 * metre;
const lists = new Map<string, number>();
const packed: number[] = [];
const PER = 48;
const eyesFor = (x: number, y: number, z: number): number => {
  const [i, j, k] = [Math.floor(x / zone), Math.floor(y / zone), Math.floor(z / zone)];
  const key = `${i},${j},${k}`;
  const known = lists.get(key);
  if (known !== undefined) return known;
  const c = [(i + 0.5) * zone, (j + 0.5) * zone, (k + 0.5) * zone];
  const far: [number, number][] = [];
  for (let e = 0; e < E; e++) {
    const d = Math.hypot(eyes[e * 4] - c[0], (eyes[e * 4 + 1] - c[1]) * 1.5, eyes[e * 4 + 2] - c[2]);
    if (d < 45 * metre) far.push([d, e]);
  }
  far.sort((a, b) => a[0] - b[0]);
  const start = packed.length / 4;
  for (let n = 0; n < PER; n++) {
    const pick = far.length ? far[n < 28 ? Math.min(n, far.length - 1) : Math.floor(((n * 0.618034) % 1) * far.length)][1] : 0;
    packed.push(eyes[pick * 4], eyes[pick * 4 + 1], eyes[pick * 4 + 2], 0);
  }
  lists.set(key, start);
  return start;
};

// ── Que lado de cada triângulo está no ar ──
const all = T + extra;
let open = new Uint8Array(all * 2);
const seen = new Uint8Array(T * 2);
for (let t = T; t < all; t++) {
  open[t * 2] = 1;
  open[t * 2 + 1] = twoSided[t - T];
}
const TRIES = 4;
const sidePoints = new Float32Array(T * 2 * TRIES * 8);
{
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < T; t++) {
    const p = (v: number, k: number) => mapPos[t * 9 + v * 3 + k];
    const [ux, uy, uz, vx, vy, vz] = [p(1, 0) - p(0, 0), p(1, 1) - p(0, 1), p(1, 2) - p(0, 2), p(2, 0) - p(0, 0), p(2, 1) - p(0, 1), p(2, 2) - p(0, 2)];
    const c = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...c) || 1;
    for (let i = 0; i < TRIES; i++) {
      let [a, b] = [rand(), rand()];
      if (a + b > 1) [a, b] = [1 - a, 1 - b];
      [a, b] = [a * 0.92 + 0.0267, b * 0.92 + 0.0267];
      const [x, y, z] = [0, 1, 2].map((k) => p(0, k) * (1 - a - b) + p(1, k) * a + p(2, k) * b);
      const list = eyesFor(x, y, z);
      for (let s = 0; s < 2; s++) {
        const k = s ? -1 : 1;
        sidePoints.set([x, y, z, list, (c[0] / l) * k, (c[1] / l) * k, (c[2] / l) * k, PER], ((t * 2 + s) * TRIES + i) * 8);
      }
    }
  }
}
tracer.setEyes(Float32Array.from(packed));
for (let round = 0; round < 4; round++) {
  tracer.setOpen(open);
  const r = await tracer.run('sides', sidePoints, 24, 1, `lados, volta ${round + 1}`);
  let changed = 0;
  for (let i = 0; i < T * 2; i++) {
    let [sky, play, via, n] = [0, 0, 0, 0];
    for (let k = 0; k < TRIES; k++) {
      const o = (i * TRIES + k) * OUT;
      n += r[o + 3];
      sky += r[o + 7];
      play += r[o + 8];
      via += r[o + 9];
    }
    if (play > 0) seen[i] = 1;
    // Por fresta entra um raio ou outro; no ar entra uma parte de verdade deles.
    const yes = sky / n > 0.06 || play > 2 || (round > 0 && (sky + via) / n > 0.3) ? 1 : 0;
    if (yes && !open[i]) {
      open[i] = 1;
      changed++;
    }
  }
  say(`volta ${round + 1}: +${changed} lados abertos`);
  if (!changed) break;
}
// Chão onde se pisa aparece sempre, mesmo o triângulo miúdo que nenhum raio acertou.
{
  const floor = new Map<number, number[]>();
  for (let c = 0; c < world.col.length; c++) {
    const key = (world.col[c] % world.gx + 4) * 8192 + Math.floor(world.col[c] / world.gx) + 4;
    const y = world.origin[1] + world.height[c] * 0.005 * metre;
    const list = floor.get(key);
    if (list) list.push(y); else floor.set(key, [y]);
  }
  let more = 0;
  for (let t = 0; t < T; t++) {
    const p = (v: number, k: number) => mapPos[t * 9 + v * 3 + k];
    const [ux, uy, uz, vx, vy, vz] = [p(1, 0) - p(0, 0), p(1, 1) - p(0, 1), p(1, 2) - p(0, 2), p(2, 0) - p(0, 0), p(2, 1) - p(0, 1), p(2, 2) - p(0, 2)];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (Math.abs(ny) < 0.7 * Math.hypot(nx, ny, nz)) continue;
    const side = t * 2 + (ny > 0 ? 0 : 1);
    if (open[side] && seen[side]) continue;
    // Casa a casa dentro do triângulo: ele pode ser grande e só aparecer numa valeta.
    const [xs, zs] = [0, 2].map((k) => [p(0, k), p(1, k), p(2, k)]);
    const [i0, i1] = [Math.floor((Math.min(...xs) - world.origin[0]) / world.cell), Math.ceil((Math.max(...xs) - world.origin[0]) / world.cell)];
    const [k0, k1] = [Math.floor((Math.min(...zs) - world.origin[2]) / world.cell), Math.ceil((Math.max(...zs) - world.origin[2]) / world.cell)];
    const area = (xs[1] - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (zs[1] - zs[0]);
    let walked = false;
    for (let i = i0; i <= i1 && !walked; i++) for (let k = k0; k <= k1 && !walked; k++) {
      const [x, z] = [world.origin[0] + i * world.cell, world.origin[2] + k * world.cell];
      const b = ((x - xs[0]) * (zs[2] - zs[0]) - (xs[2] - xs[0]) * (z - zs[0])) / area;
      const c = ((xs[1] - xs[0]) * (z - zs[0]) - (x - xs[0]) * (zs[1] - zs[0])) / area;
      if (b < -0.02 || c < -0.02 || b + c > 1.02) continue;
      const y = p(0, 1) * (1 - b - c) + p(1, 1) * b + p(2, 1) * c;
      walked = floor.get((i + 4) * 8192 + k + 4)?.some((h) => Math.abs(h - y) < 0.045 * metre) ?? false;
    }
    if (!walked) continue;
    open[side] = seen[side] = 1;
    more++;
  }
  say(`chão de pisar: +${more} lados`);
}
// Volume da malha que uma peça modelada substitui (vagões da Train): só vale para raio e colisão, nunca aparece.
const swapped = new Uint8Array(T).fill(env.mapMesh.geometry.getIndex() ? 1 : 0);
for (const v of env.mapMesh.geometry.getIndex()?.array ?? []) swapped[Math.floor(v / 3)] = 0;

// ── O sorteio mede quatro pontos por triângulo: o que ele perdeu se acha olhando de onde se joga ──
const played = playedCells(world);
const solid = new MeshRay(mapPos);
const standing: number[] = [];
for (let c = 0; c < world.col.length; c++) {
  const [ix, iz] = [world.col[c] % world.gx, Math.floor(world.col[c] / world.gx)];
  if (!played[c] || ix % every || iz % every) continue;
  const [x, y, z] = [world.origin[0] + ix * world.cell, world.origin[1] + world.height[c] * 0.005 * metre, world.origin[2] + iz * world.cell];
  const eye = y + (world.flags[c] ? 1.1 : 1.62) * metre;
  // Olho dentro de parede ou de forro não conta.
  if (solid.hit({ x, y: y + 0.2 * metre, z }, { x, y: eye + 0.06 * metre, z }) === null) standing.push(x, eye, z);
}
/** Pixels num olho só (160 por 90 graus) para a face aparecer, e para contar como parede à vista: ganha luz fina e enfeite. */
const [GLIMPSE, PLAIN] = [3, 150];
/** Abre os lados que alguém vê. `hidden` é o que saiu da malha; devolve quantos estavam fechados. */
const openSeen = (hidden: Uint8Array, eyes: number[]): number => {
  const pixels = lookAround(renderer, mapPos, hidden, eyes);
  let more = 0;
  for (let i = 0; i < T * 2; i++) {
    if (pixels[i] >= PLAIN) seen[i] = 1;
    if (pixels[i] < GLIMPSE || open[i]) continue;
    open[i] = 1;
    more++;
  }
  return more;
};
for (let t = 0; t < T; t++) if (swapped[t]) open[t * 2] = open[t * 2 + 1] = seen[t * 2] = seen[t * 2 + 1] = 0;
// Caixa se reconhece só pelo que o sorteio viu: a lasca vista de raspão emendava no tampo e mudava a medida dela.
const lottery = { open: open.slice(0, T * 2), seen: seen.slice() };
say(`${standing.length / 3} olhos em pé; faces à vista que o sorteio perdeu: ${openSeen(swapped, standing)}`);
tracer.setOpen(open);
{
  let [one, both, none, sees] = [0, 0, 0, 0];
  for (let t = 0; t < T; t++) {
    const s = open[t * 2] + open[t * 2 + 1];
    if (s === 2) both++; else if (s) one++; else none++;
    if (seen[t * 2] || seen[t * 2 + 1]) sees++;
  }
  say(`lados: ${one} com um, ${both} com os dois, ${none} fechados; ${sees} vistos do jogo`);
}

await w.save?.(`${id}_sides.tmp`, base64(Uint8Array.from({ length: T * 2 }, (_, i) => open[i] | (seen[i] << 1))));

// ── Cenário: portas, caixas, cabos. Entram na cena antes da luz ──
const { shape } = bake;
const dressing = dressed && shape ? (() => {
  const walk = new Float32Array(world.col.length * 3);
  for (let c = 0; c < world.col.length; c++) walk.set([world.origin[0] + (world.col[c] % world.gx) * world.cell, world.origin[1] + world.height[c] * 0.005 * metre, world.origin[2] + Math.floor(world.col[c] / world.gx) * world.cell], c * 3);
  const { min: low, max: high } = meta.bounds;
  const sky = (x: number, y: number, z: number) => sampleLight(bake.light, x, y, z)[0];
  const drawn = drawnRay({ pos: mapPos, open, hidden: new Uint8Array(T) });
  const levels = levelGround({ walk, metre, sky, ray: drawn, bounds: [low[0], low[2], high[0], high[2]] });
  const ground = levels.grid;
  const heightAt = createTerrainHeight(meta, bake.light, theme.terrain.relief, TERRAIN_SEED, ground);
  const plain = new THREE.MeshBasicMaterial();
  const terrain = (quality: 'high' | 'low') => createTerrain(meta, heightAt, mapPos, theme.terrain.apron * metre, plain, plain, quality, ground).children as THREE.Mesh[];
  const soils = (['high', 'low'] as const).map((quality) => Float32Array.from(terrain(quality).flatMap((mesh) => [...mesh.geometry.getAttribute('position').array])));
  const sunk = sinkGround(ground, { walk, played, metre, ray: drawn, soils, heightAt });
  const done = compose({
    pos: mapPos, planeOf: (t) => (shape.of[t] === LOOSE ? -1 : shape.of[t]), table: shape.table, filled: shape.filled, lottery, skinOf: (t) => dress.skins[skinNames(dress)[skins[t * 6]]], open: open.subarray(0, T * 2), seen, metre, walk, played, cell: world.cell,
    sky, heightAt, ground: levels, painted, sun: sunDir.toArray(), style: STYLES[id],
  });
  done.log.forEach((line) => say(line));
  // O vagão modelado tapa a luz no lugar do borrão da malha, e o borrão não volta a aparecer.
  for (let t = 0; t < T; t++) done.hidden[t] |= swapped[t];
  // O terreno nivelado entra na lista de objetos no lugar do provisório.
  for (const [a, b] of rough) for (let t = a; t < b; t++) for (let k = 3; k < 9; k++) allPos[(T + t) * 9 + k] = allPos[(T + t) * 9 + (k % 3)];
  const before = pos.length / 9;
  for (const mesh of terrain('high')) addMesh(mesh, mesh.name === 'terrain-field' ? linear(theme.terrain.color) : soil);
  const more = pos.length / 9 - before;
  const [p, c, o] = [new Float32Array(allPos.length + more * 9), new Float32Array(allColor.length + more * 3), new Uint8Array(open.length + more * 2)];
  p.set(allPos);
  p.set(pos.slice(before * 9), allPos.length);
  c.set(allColor);
  c.set(albedo.slice(before * 3), allColor.length);
  o.set(open);
  for (let t = 0; t < more; t++) o[open.length + t * 2] = 1;
  [allPos, allColor, open] = [p, c, o];
  say(`terreno nivelado: ${more} triângulos, ${[...ground.covered].filter((c) => c !== '0').length} casas cobertas, ${ground.covered.split('2').length - 1} enterradas e ${sunk} rebaixadas de ${ground.y.length}`);
  // Sem as caixas e as lascas aparece o que estava atrás delas. Um olho a cada dois basta.
  say(`faces à vista atrás do que saiu da malha: ${openSeen(done.hidden, standing.filter((_, i) => Math.floor(i / 3) % 2 === 0))}`);
  return { mesh: done.kit.build(), hidden: done.hidden, lamps: done.kit.lamps, lightAt: done.lightAt, ground };
})() : null;
if (dressing) {
  const { mesh, hidden } = dressing;
  const D = mesh.index.length / 3;
  const all = allPos.length / 9;
  const grown = new Float32Array((all + D) * 9);
  const tint = new Float32Array((all + D) * 3);
  const sides = new Uint8Array((all + D) * 2);
  grown.set(allPos);
  tint.set(allColor);
  sides.set(open);
  // Triângulo trocado por peça vira um ponto: o raio não acerta e a conta dos índices continua a mesma.
  for (let t = 0; t < T; t++) if (hidden[t]) {
    for (let v = 1; v < 3; v++) grown.copyWithin(t * 9 + v * 3, t * 9, t * 9 + 3);
    sides[t * 2] = sides[t * 2 + 1] = 0;
  }
  // Pano, folha, chapa e fio são finos: valem dos dois lados.
  const thin = new Set(['cloth', 'leaf', 'sheet', 'rubber', 'spray'].map((name) => FINISH_NAMES.indexOf(name as never)));
  const filled = new Float32Array(all + D).fill(1);
  for (let t = 0; t < D; t++) {
    for (let v = 0; v < 3; v++) {
      const i = mesh.index[t * 3 + v];
      grown.set(mesh.position.subarray(i * 3, i * 3 + 3), (all + t) * 9 + v * 3);
      for (let k = 0; k < 3; k++) tint[(all + t) * 3 + k] += cap(mesh.color[i * 3 + k]) / 3;
    }
    if (mesh.finish[mesh.index[t * 3]] === SPRAY_ID) filled[all + t] = 0.55;
    sides[(all + t) * 2] = 1;
    sides[(all + t) * 2 + 1] = thin.has(mesh.finish[mesh.index[t * 3]]) ? 1 : 0;
  }
  [allPos, allColor, open, opacity] = [grown, tint, sides, filled];
  lamps.push(...dressing.lamps.map((l) => ({ at: [...l.at], color: [...l.color], ...(l.aim ? { aim: [...l.aim], edge: l.edge } : {}) }) as Lamp));
  tracer.dispose();
  tracer = await stage();
  tracer.setOpen(open);
}

// ── Atlas ──
const atlas = buildAtlas(mapPos, (t) => (shape && shape.of[t] !== LOOSE ? shape.of[t] : -1), open.subarray(0, T * 2), seen, metre, W, H, num('density', 16));
const { points, texel } = atlasPoints(mapPos, atlas);
say(`atlas ${W}x${H}: ${atlas.count} retalhos, ${atlas.density.toFixed(2)} texels por metro, ${texel.length} texels usados (${((texel.length / W / H) * 100).toFixed(0)}%)`);
const lit = await tracer.run('light', points, spp, num('bounces', 6), 'atlas');
const curve = await tracer.run('bend', points, 64, 1, 'curvatura');
const rgb = new Float32Array(W * H * 3);
/** Curvatura, 0..1: 0,5 = plano, abaixo canto fechado, acima quina viva. */
const bent = new Float32Array(W * H).fill(0.5);
const good = new Uint8Array(W * H);
/** Variância da média: o que o filtro de ruído usa para não apagar sombra de verdade. */
const noise = new Float32Array(W * H);
const take = (at: number, r: Float32Array, i: number): boolean => {
  const o = i * OUT;
  const n = r[o + 3];
  // Texel tapado por outra peça: boa parte dos raios bate no avesso de um sólido.
  if (r[o + 8] / n > 0.3) return false;
  good[at] = 1;
  const keep = 1 / Math.max(1, n - r[o + 8]);
  rgb.set([r[o] * keep, r[o + 1] * keep, r[o + 2] * keep], at * 3);
  const mean = (r[o] * 0.2126 + r[o + 1] * 0.7152 + r[o + 2] * 0.0722) * keep;
  noise[at] = Math.max(0, r[o + 11] * keep - mean * mean) * keep;
  return true;
};
texel.forEach((at, i) => {
  const [corner, edge] = [curve[i * OUT], curve[i * OUT + 1]].map((v) => v / curve[i * OUT + 3]);
  // Parede reta ao pé de outra dá 0,35 de canto; quina de 90 graus dá uns 0,25 de quina.
  bent[at] = 0.5 + 0.5 * Math.min(1, edge / 0.24) - 0.5 * Math.min(1, corner / 0.4);
});
let covered = Array.from(texel.keys()).filter((i) => !take(texel[i], lit, i));
// Face colada na vizinha (meio-fio sobre o piso, reboco sobre a parede): mede de novo um pouco mais longe dela.
for (const away of [0.02, 0.06, 0.15]) {
  if (!covered.length) break;
  const again = new Float32Array(covered.length * 8);
  covered.forEach((i, k) => {
    again.set(points.subarray(i * 8, i * 8 + 8), k * 8);
    again[k * 8 + 3] = away;
  });
  const r = await tracer.run('light', again, spp, num('bounces', 6), `tapados a ${away} m`);
  covered = covered.filter((i, k) => !take(texel[i], r, k));
}
say(`${covered.length} texels tapados`);
// Quem ficou sem luz herda a média dos vizinhos do mesmo retalho.
const chartAt = new Uint32Array(W * H);
for (let c = 0; c < atlas.count; c++) {
  const [x0, y0, cw, ch] = atlas.rect.subarray(c * 4, c * 4 + 4);
  for (let y = y0; y < y0 + ch; y++) chartAt.fill(c + 1, y * W + x0, y * W + x0 + cw);
}
if (num('denoise', 1)) {
  const t0 = performance.now();
  denoise({ rgb, noise, chart: chartAt, good, width: W, height: H });
  say(`ruído filtrado em ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
let edge: number[] = [];
for (let i = 0; i < W * H; i++) if (chartAt[i] && !good[i]) edge.push(i);
for (let turn = 0; turn < 64 && edge.length; turn++) {
  const next: number[] = [];
  const filled: [number, number, number, number, number][] = [];
  for (const i of edge) {
    let [r, g, b, k, n] = [0, 0, 0, 0, 0];
    const x = i % W;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * W + dx;
      if (x + dx < 0 || x + dx >= W || j < 0 || j >= W * H || !good[j] || chartAt[j] !== chartAt[i]) continue;
      r += rgb[j * 3];
      g += rgb[j * 3 + 1];
      b += rgb[j * 3 + 2];
      k += bent[j];
      n++;
    }
    if (n) filled.push([i, r / n, g / n, b / n, k / n]); else next.push(i);
  }
  if (!filled.length) break;
  for (const [i, r, g, b, k] of filled) {
    rgb.set([r, g, b], i * 3);
    bent[i] = k;
    good[i] = 1;
  }
  edge = next;
}
say(`${edge.length} texels sem luz nenhuma por perto`);

// ── Grade de luz ──
const step = num('grid', 1.5) * metre;
const [lowY, highY] = (() => {
  let [a, b] = [Infinity, -Infinity];
  for (let e = 0; e < E; e++) [a, b] = [Math.min(a, eyes[e * 4 + 1]), Math.max(b, eyes[e * 4 + 1])];
  return [a - 1.4 * metre, b + 5 * metre];
})();
const min: [number, number, number] = [meta.bounds.min[0] - step, lowY, meta.bounds.min[2] - step];
const size = [meta.bounds.max[0] + step, highY, meta.bounds.max[2] + step].map((v, k) => Math.ceil((v - min[k]) / step) + 1) as [number, number, number];
const cells = size[0] * size[1] * size[2];
const gridPoints = new Float32Array(cells * 8);
for (let k = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++) {
  gridPoints.set([min[0] + (i + 0.5) * step, min[1] + (j + 0.5) * step, min[2] + (k + 0.5) * step, 0, 0, 1, 0, 0], (i + size[0] * (j + size[1] * k)) * 8);
}
const probes = await tracer.run('probe', gridPoints, spp * 2, num('bounces', 6), 'grade');
const gridLight = new Float32Array(cells * 4);
const gridWay = new Float32Array(cells * 4);
let valid = new Uint8Array(cells);
for (let c = 0; c < cells; c++) {
  const o = c * OUT;
  const n = probes[o + 3];
  if (probes[o + 8] / n > 0.22) continue;
  valid[c] = 1;
  const lum = (probes[o] * 0.2126 + probes[o + 1] * 0.7152 + probes[o + 2] * 0.0722) || 1e-6;
  gridLight.set([probes[o] / n, probes[o + 1] / n, probes[o + 2] / n, probes[o + 7] / n * 2], c * 4);
  gridWay.set([probes[o + 4] / lum, probes[o + 5] / lum, probes[o + 6] / lum, probes[o + 10] / n], c * 4);
}
say(`grade ${size.join('x')}: ${valid.reduce((a, b) => a + b, 0)} pontos no ar de ${cells}`);
for (let turn = 0; turn < 40; turn++) {
  const next = valid.slice();
  let filled = 0;
  for (let k = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++) {
    const c = i + size[0] * (j + size[1] * k);
    if (valid[c]) continue;
    const sum = new Float32Array(8);
    let n = 0;
    for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const [x, y, z] = [i + a, j + b, k + d];
      if (x < 0 || y < 0 || z < 0 || x >= size[0] || y >= size[1] || z >= size[2]) continue;
      const m = x + size[0] * (y + size[1] * z);
      if (!valid[m]) continue;
      for (let f = 0; f < 4; f++) {
        sum[f] += gridLight[m * 4 + f];
        sum[f + 4] += gridWay[m * 4 + f];
      }
      n++;
    }
    if (!n) continue;
    for (let f = 0; f < 4; f++) {
      gridLight[c * 4 + f] = sum[f] / n;
      gridWay[c * 4 + f] = sum[f + 4] / n;
    }
    next[c] = 1;
    filled++;
  }
  valid = next;
  if (!filled) break;
}

// Retalho inteiro sem medida: usa a luz da grade no lugar dele, para nunca aparecer um triângulo preto.
if (edge.length) {
  const where = new Map(Array.from(texel, (at, i) => [at, i] as const));
  let patched = 0;
  for (const at of edge) {
    const i = where.get(at);
    if (i === undefined) continue;
    const c = [0, 1, 2].map((k) => Math.min(size[k] - 1, Math.max(0, Math.floor((points[i * 8 + k] + points[i * 8 + 4 + k] * 0.4 * metre - min[k]) / step))));
    const g = (c[0] + size[0] * (c[1] + size[1] * c[2])) * 4;
    const face = Math.max(0.12, 1 + 2 * (gridWay[g] * points[i * 8 + 4] + gridWay[g + 1] * points[i * 8 + 5] + gridWay[g + 2] * points[i * 8 + 6]));
    rgb.set([gridLight[g] * face, gridLight[g + 1] * face, gridLight[g + 2] * face], at * 3);
    patched++;
  }
  say(`${patched} texels com a luz da grade`);
}

// ── Luz de cada vértice do cenário ──
const fitted = dressing && await (async () => {
  const { mesh } = dressing;
  const n = mesh.position.length / 3;
  // O ponto de medida entra um pouco na face: na quina exata o raio nasce em cima da face vizinha.
  const pull = new Float32Array(n * 4);
  for (let t = 0; t < mesh.index.length; t += 3) {
    const v = mesh.index.subarray(t, t + 3);
    for (let k = 0; k < 3; k++) {
      const c = (mesh.position[v[0] * 3 + k] + mesh.position[v[1] * 3 + k] + mesh.position[v[2] * 3 + k]) / 3;
      for (const i of v) pull[i * 4 + k] += c - mesh.position[i * 3 + k];
    }
    for (const i of v) pull[i * 4 + 3]++;
  }
  const spots = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) {
    const m = [0, 1, 2].map((k) => pull[i * 4 + k] / Math.max(1, pull[i * 4 + 3]));
    const move = Math.min(0.3, (0.025 * metre) / (Math.hypot(...m) || 1));
    const at = dressing.lightAt.get(i);
    for (let k = 0; k < 3; k++) {
      spots[i * 8 + k] = at?.[k] ?? mesh.position[i * 3 + k] + m[k] * move;
      spots[i * 8 + 4 + k] = mesh.normal[i * 3 + k];
    }
  }
  const r = await tracer.run('light', spots, spp, num('bounces', 6), 'cenário');
  const light = new Float32Array(n * 3);
  const sky = new Float32Array(n);
  let known = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * OUT;
    if (r[o + 8] / r[o + 3] > 0.3) continue;
    const keep = 1 / Math.max(1, r[o + 3] - r[o + 8]);
    known[i] = 1;
    light.set([r[o] * keep, r[o + 1] * keep, r[o + 2] * keep], i * 3);
    sky[i] = r[o + 7] * keep;
  }
  const bad = n - known.reduce((a, b) => a + b, 0);
  // Placa com as três quinas enterradas ou no escuro (embaixo do piso, sob a tampa do muro): mede no meio dela, senão sairia preta inteira.
  const least = num('fill', STYLES[id].fill);
  const glow = (data: Float32Array, i: number) => data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
  const dim = known.map((on, i) => (on && glow(light, i * 3) > least ? 0 : 1));
  const blind: number[] = [];
  for (let t = 0; t < mesh.index.length; t += 3) if (dim[mesh.index[t]] && dim[mesh.index[t + 1]] && dim[mesh.index[t + 2]]) blind.push(t);
  if (blind.length) {
    const middle = new Float32Array(blind.length * 8);
    blind.forEach((t, q) => {
      for (let k = 0; k < 3; k++) for (let v = 0; v < 3; v++) {
        middle[q * 8 + k] += mesh.position[mesh.index[t + v] * 3 + k] / 3;
        middle[q * 8 + 4 + k] += mesh.normal[mesh.index[t + v] * 3 + k] / 3;
      }
    });
    const lit = await tracer.run('light', middle, spp, num('bounces', 6), 'placas de quina escura');
    const found = new Map<number, number[]>();
    blind.forEach((t, q) => {
      const o = q * OUT;
      const keep = 1 / Math.max(1, lit[o + 3] - lit[o + 8]);
      if (lit[o + 8] / lit[o + 3] > 0.3 || glow(lit, o) * keep < least) return;
      for (let v = 0; v < 3; v++) {
        const sum = found.get(mesh.index[t + v]) ?? [0, 0, 0, 0, 0];
        [lit[o], lit[o + 1], lit[o + 2], lit[o + 7]].forEach((value, k) => { sum[k] += value * keep; });
        sum[4]++;
        found.set(mesh.index[t + v], sum);
      }
    });
    for (const [i, [red, green, blue, up, times]] of found) {
      light.set([red / times, green / times, blue / times], i * 3);
      sky[i] = up / times;
      known[i] = 1;
    }
  }
  // Vértice enterrado na parede ou no chão: herda dos vizinhos de triângulo.
  for (let turn = 0; turn < 12; turn++) {
    const sum = new Float32Array(n * 5);
    for (let t = 0; t < mesh.index.length; t += 3) for (let a = 0; a < 3; a++) {
      const i = mesh.index[t + a];
      if (known[i]) continue;
      for (let b = 1; b < 3; b++) {
        const j = mesh.index[t + ((a + b) % 3)];
        if (!known[j]) continue;
        for (let k = 0; k < 3; k++) sum[i * 5 + k] += light[j * 3 + k];
        sum[i * 5 + 3] += sky[j];
        sum[i * 5 + 4]++;
      }
    }
    const next = known.slice();
    let filled = 0;
    for (let i = 0; i < n; i++) if (!known[i] && sum[i * 5 + 4]) {
      const k = 1 / sum[i * 5 + 4];
      light.set([sum[i * 5] * k, sum[i * 5 + 1] * k, sum[i * 5 + 2] * k], i * 3);
      sky[i] = sum[i * 5 + 3] * k;
      next[i] = 1;
      filled++;
    }
    known = next;
    if (!filled) break;
  }
  // Peça inteira tapada: a luz da grade naquele lugar.
  let left = 0;
  for (let i = 0; i < n; i++) if (!known[i]) {
    const c = [0, 1, 2].map((k) => Math.min(size[k] - 1, Math.max(0, Math.floor((spots[i * 8 + k] + mesh.normal[i * 3 + k] * 0.5 * metre - min[k]) / step))));
    const g = (c[0] + size[0] * (c[1] + size[1] * c[2])) * 4;
    const face = Math.max(0.12, 1 + 2 * (gridWay[g] * mesh.normal[i * 3] + gridWay[g + 1] * mesh.normal[i * 3 + 1] + gridWay[g + 2] * mesh.normal[i * 3 + 2])) * 0.6;
    light.set([gridLight[g] * face, gridLight[g + 1] * face, gridLight[g + 2] * face], i * 3);
    sky[i] = gridLight[g + 3] * 0.6;
    left++;
  }
  say(`cenário: ${n} vértices, ${bad} tapados, ${left} com a luz da grade`);
  return { light, sky };
})();

// Fundo de corredor não fica preto: um resto de luz morna que some onde já há luz de verdade.
const fill = num('fill', STYLES[id].fill);
const lift = (data: Float32Array, stride: number) => {
  for (let i = 0; i < data.length; i += stride) {
    const rest = fill * Math.exp(-(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) / Math.max(1e-4, fill));
    data[i] += rest * 1.12;
    data[i + 1] += rest;
    data[i + 2] += rest * 0.86;
  }
};
lift(rgb, 3);
lift(gridLight, 4);
if (fitted) lift(fitted.light, 3);

// ── Arquivos ──
const tops = (data: Float32Array, stride: number, channels: number, part: number) => {
  const values: number[] = [];
  for (let i = 0; i < data.length; i += stride * 7) values.push(Math.max(...data.subarray(i, i + channels)));
  values.sort((a, b) => a - b);
  return values[Math.min(values.length - 1, Math.floor(values.length * part))];
};
const scale = Math.max(0.5, tops(rgb, 3, 3, 0.9995) * 1.05);
const gridScale = Math.max(0.5, tops(gridLight, 4, 3, 0.9995) * 1.05);
const encode = (v: number, s: number) => Math.round(255 * Math.min(1, Math.max(0, v / s)) ** (1 / GI_GAMMA));
const picture = async (read: (i: number) => [number, number, number], quality: number): Promise<Blob> => {
  const image = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) image.data.set([...read(i), 255], i * 4);
  const canvas = new OffscreenCanvas(W, H);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: 'image/webp', quality });
};
const webp = await picture((i) => [encode(rgb[i * 3], scale), encode(rgb[i * 3 + 1], scale), encode(rgb[i * 3 + 2], scale)], num('quality', 0.9));
const wear = await picture((i) => { const v = Math.round(bent[i] * 255); return [v, v, v]; }, 0.8);
const light = new Uint8Array(cells * 4);
const way = new Uint8Array(cells * 4);
for (let c = 0; c < cells; c++) {
  for (let f = 0; f < 3; f++) {
    light[c * 4 + f] = encode(gridLight[c * 4 + f], gridScale);
    way[c * 4 + f] = Math.round(255 * Math.min(1, Math.max(0, gridWay[c * 4 + f] * 0.5 + 0.5)));
  }
  light[c * 4 + 3] = Math.round(255 * Math.min(1, gridLight[c * 4 + 3]));
  way[c * 4 + 3] = Math.round(255 * gridWay[c * 4 + 3]);
}
const raw = packGi({
  hash: meshHash(buffer), atlas: { width: W, height: H, scale }, grid: { size, min, cell: step, scale: gridScale },
  frame: atlas.frame, of: atlas.of, light, way, parts: new Uint8Array(0),
});
const zip = async (data: Uint8Array) => new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const gz = await zip(raw);
say(`escala ${scale.toFixed(2)} e ${gridScale.toFixed(2)}; luz ${(webp.size / 1024).toFixed(0)} KB, desgaste ${(wear.size / 1024).toFixed(0)} KB, bin ${(gz.length / 1024).toFixed(0)} KB (cru ${(raw.length / 1024).toFixed(0)} KB)`);
if (dressing && fitted) {
  const top = Math.max(0.5, tops(fitted.light, 3, 3, 0.998) * 1.05);
  const { min: low, max: high } = meta.bounds;
  const data = buildDress(dressing.mesh, fitted.light, fitted.sky, meshHash(buffer), top, 9 * metre, metre, (x, z) => x < low[0] || x > high[0] || z < low[2] || z > high[2]);
  data.vista = !!STYLES[id].vista;
  data.ground = dressing.ground;
  const file = await zip(packDress(data));
  say(`cenário: ${data.chunks.length} blocos, ${data.position.length / 4} vértices, ${data.index.length / 3} triângulos (${data.chunks.reduce((a, c) => a + c.far, 0) / 3} de longe), ${(file.length / 1024).toFixed(0)} KB`);
  await w.save?.(`${id}_dress.bin`, base64(file));
}
await w.save?.(`${id}_gi.webp`, base64(new Uint8Array(await webp.arrayBuffer())));
await w.save?.(`${id}_wear.webp`, base64(new Uint8Array(await wear.arrayBuffer())));
await w.save?.(`${id}_gi.bin`, base64(gz));
w.__DONE = true;
