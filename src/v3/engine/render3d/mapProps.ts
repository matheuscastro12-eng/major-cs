// Objetos de cena que fazem o mapa ser lido como CS2: caixas de madeira com travessa diagonal, letras A e B pintadas
// nos bombsites, containers, barris, paletes e sacos de areia. Tudo procedural, encostado nas paredes da malha real
// por raio, fora dos corredores por onde a câmera anda, e com a mesma luz pré-calculada do mapa.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapId } from '../../types.ts';
import { patchMaterial } from './environment.ts';
import type { LightUniforms } from './environment.ts';
import type { MapNavData, NavPoint } from './navPaths.ts';
import { loadPbrTextures, PBR_INFO, seeded, tileNoise } from './textures.ts';
import type { PbrTextures, Rand } from './textures.ts';

type PropKind = 'crate' | 'smallCrate' | 'barrel' | 'pallet' | 'sandbags' | 'container';

/** O que cada mapa espalha pelos callouts, além das caixas dos bombsites. */
const MAP_PROPS: Record<MapId, { kinds: PropKind[]; crate: number; barrel: number[]; container: number[]; paint: number }> = {
  de_mirage: { kinds: ['crate', 'smallCrate', 'sandbags', 'barrel', 'pallet'], crate: 0x8c6a40, barrel: [0x3f5d78, 0x7a4a2a], container: [0x2e5878], paint: 0xc23a2a },
  de_dust2: { kinds: ['crate', 'smallCrate', 'sandbags', 'barrel'], crate: 0x8e6b3e, barrel: [0x4f5a3a, 0x8a4f2a], container: [0x6b5a3c], paint: 0xc8402c },
  de_inferno: { kinds: ['crate', 'smallCrate', 'barrel', 'pallet'], crate: 0x7c5a36, barrel: [0x5a6b3a, 0x7d3f2a], container: [0x5a4a3a], paint: 0xb8322a },
  de_ancient: { kinds: ['crate', 'smallCrate', 'sandbags', 'pallet'], crate: 0x6e5636, barrel: [0x4c5a36], container: [0x4c5a3a], paint: 0xd4a43a },
  de_anubis: { kinds: ['crate', 'smallCrate', 'sandbags', 'barrel'], crate: 0x95744a, barrel: [0x2f6a7a, 0x8a5a2a], container: [0x6a5a3a], paint: 0x2f7fb0 },
  de_nuke: { kinds: ['container', 'barrel', 'pallet', 'crate'], crate: 0x7a6040, barrel: [0x2f5e8c, 0xd0a22a, 0x8a2f24], container: [0x2f5e8c, 0xc99a26, 0x2d6b4a], paint: 0xd8b22a },
  de_train: { kinds: ['container', 'barrel', 'pallet', 'smallCrate'], crate: 0x76593a, barrel: [0x7a3424, 0x3a5a7a], container: [0x7a3424, 0x2f4f6e, 0x5a6a3a], paint: 0xe0c040 },
};

// ─── Raio contra a malha, só com os triângulos perto ─────────────────────────

interface Hit { point: THREE.Vector3; normal: THREE.Vector3; distance: number }

class LocalMesh {
  private readonly tris: Float32Array;
  private readonly count: number;

  constructor(position: ArrayLike<number>, center: THREE.Vector3, radius: number) {
    const keep: number[] = [];
    for (let i = 0; i + 8 < position.length; i += 9) {
      let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity; let minY = Infinity; let maxY = -Infinity;
      for (let k = 0; k < 9; k += 3) {
        minX = Math.min(minX, position[i + k]); maxX = Math.max(maxX, position[i + k]);
        minY = Math.min(minY, position[i + k + 1]); maxY = Math.max(maxY, position[i + k + 1]);
        minZ = Math.min(minZ, position[i + k + 2]); maxZ = Math.max(maxZ, position[i + k + 2]);
      }
      if (maxX < center.x - radius || minX > center.x + radius || maxZ < center.z - radius || minZ > center.z + radius) continue;
      if (maxY < center.y - radius || minY > center.y + radius) continue;
      for (let k = 0; k < 9; k++) keep.push(position[i + k]);
    }
    this.tris = Float32Array.from(keep);
    this.count = keep.length / 9;
  }

  /** Möller–Trumbore contra os triângulos guardados; devolve o mais perto, nos dois lados da face. */
  cast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): Hit | null {
    const t = this.tris;
    let best: Hit | null = null;
    const e1 = new THREE.Vector3(); const e2 = new THREE.Vector3(); const p = new THREE.Vector3(); const s = new THREE.Vector3(); const q = new THREE.Vector3();
    for (let i = 0; i < this.count; i++) {
      const o = i * 9;
      e1.set(t[o + 3] - t[o], t[o + 4] - t[o + 1], t[o + 5] - t[o + 2]);
      e2.set(t[o + 6] - t[o], t[o + 7] - t[o + 1], t[o + 8] - t[o + 2]);
      p.crossVectors(dir, e2);
      const det = e1.dot(p);
      if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det;
      s.set(origin.x - t[o], origin.y - t[o + 1], origin.z - t[o + 2]);
      const u = s.dot(p) * inv;
      if (u < 0 || u > 1) continue;
      q.crossVectors(s, e1);
      const v = dir.dot(q) * inv;
      if (v < 0 || u + v > 1) continue;
      const d = e2.dot(q) * inv;
      if (d <= 1e-4 || d > far || (best && d >= best.distance)) continue;
      const normal = new THREE.Vector3().crossVectors(e1, e2).normalize();
      if (normal.dot(dir) > 0) normal.negate();
      best = { point: origin.clone().addScaledVector(dir, d), normal, distance: d };
    }
    return best;
  }
}

// ─── Peças ───────────────────────────────────────────────────────────────────

/** UV em metros, com o veio no comprimento da peça. Calculada antes de `place`, para girar junto com a caixa. */
function woodUv(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3()).toArray();
  const long = size.indexOf(Math.max(...size));
  const p = geometry.getAttribute('position');
  const n = geometry.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)];
    const normal = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs);
    const face = normal.indexOf(Math.max(...normal));
    const [a, b] = [0, 1, 2].filter((axis) => axis !== face);
    const along = b === long || (a !== long && b !== 1) ? b : a;
    uv.set([at[along], at[along === a ? b : a] + face * 0.37], i * 2);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

class PropBuilder {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly tint = new THREE.Color();
  private readonly wood: boolean;

  constructor(wood = false) {
    this.wood = wood;
  }

  /** Consome a geometria em metros, já no espaço do objeto; `place` leva ao mundo. */
  add(source: THREE.BufferGeometry, color: number, place: THREE.Matrix4, shade = 1): void {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    if (this.wood) woodUv(geometry);
    else geometry.deleteAttribute('uv');
    geometry.applyMatrix4(place);
    this.tint.set(color).multiplyScalar(shade);
    const n = geometry.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([this.tint.r, this.tint.g, this.tint.b], i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(geometry);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.parts.length) return null;
    const merged = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts.length = 0;
    return merged;
  }
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Caixa de madeira do CS2: tábuas, moldura saliente e travessa diagonal em cada face. Base no chão, em metros. */
function crate(b: PropBuilder, m: THREE.Matrix4, size: number, wood: number, rand: Rand): void {
  const h = size;
  const frame = new THREE.Color(wood).multiplyScalar(0.72).getHex();
  b.add(box(size * 0.96, h * 0.96, size * 0.96, 0, h / 2, 0), wood, m, 0.92 + rand() * 0.16);
  const beam = size * 0.11;
  const r = size / 2 - beam / 2;
  // Moldura: 12 arestas.
  for (const [x, z] of [[-r, -r], [r, -r], [r, r], [-r, r]]) b.add(box(beam, h, beam, x, h / 2, z), frame, m);
  for (const y of [beam / 2, h - beam / 2]) {
    for (const s of [-r, r]) {
      b.add(box(size, beam, beam, 0, y, s), frame, m);
      b.add(box(beam, beam, size, s, y, 0), frame, m);
    }
  }
  // Travessa diagonal em cada lado.
  const diag = Math.hypot(size - beam * 2, h - beam * 2);
  const angle = Math.atan2(h - beam * 2, size - beam * 2);
  for (let side = 0; side < 4; side++) {
    const g = box(diag, beam * 0.9, beam * 0.5).rotateZ(side % 2 ? angle : -angle).translate(0, h / 2, size / 2 - beam * 0.2).rotateY((side * Math.PI) / 2);
    b.add(g, frame, m, 0.95);
  }
  // Tábuas do tampo.
  for (let i = 0; i < 4; i++) b.add(box(size * 0.2, 0.02, size * 0.78, -size * 0.3 + i * size * 0.2, h - 0.005, 0), wood, m, 0.85 + rand() * 0.25);
}

function barrel(b: PropBuilder, m: THREE.Matrix4, color: number): void {
  const r = 0.29;
  const h = 0.88;
  b.add(new THREE.CylinderGeometry(r, r, h, 18).translate(0, h / 2, 0), color, m);
  for (const y of [0.04, h * 0.33, h * 0.66, h - 0.04]) b.add(new THREE.CylinderGeometry(r + 0.014, r + 0.014, 0.035, 18).translate(0, y, 0), color, m, 0.7);
  b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.02, 10).translate(r * 0.5, h + 0.008, 0), 0x2a2a2a, m);
}

function pallet(b: PropBuilder, m: THREE.Matrix4, wood: number, rand: Rand, stack = 1): void {
  for (let k = 0; k < stack; k++) {
    const y = k * 0.15;
    for (const x of [-0.5, 0, 0.5]) b.add(box(0.1, 0.09, 1.2, x, y + 0.045, 0), wood, m, 0.7);
    for (let i = 0; i < 5; i++) b.add(box(1.2, 0.025, 0.16, 0, y + 0.1, -0.5 + i * 0.25), wood, m, 0.8 + rand() * 0.3);
  }
}

function sandbags(b: PropBuilder, m: THREE.Matrix4, rand: Rand): void {
  const bag = (x: number, y: number, z: number, yaw: number) => {
    const g = new THREE.CapsuleGeometry(0.13, 0.36, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.62, 1.1).rotateY(yaw).translate(x, y, z);
    b.add(g, 0xb8a77e, m, 0.78 + rand() * 0.3);
  };
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 4 - row; i++) bag(-0.85 + row * 0.32 + i * 0.62, 0.1 + row * 0.17, 0, (rand() - 0.5) * 0.15);
  }
}

/** Container de 20 pés com chapa corrugada e portas na ponta. */
function container(b: PropBuilder, m: THREE.Matrix4, color: number): void {
  const [w, h, d] = [6, 2.6, 2.44];
  b.add(box(w, h, d, 0, h / 2, 0), color, m);
  const dark = new THREE.Color(color).multiplyScalar(0.62).getHex();
  for (let x = -w / 2 + 0.25; x < w / 2 - 0.2; x += 0.28) {
    for (const z of [-d / 2 - 0.02, d / 2 + 0.02]) b.add(box(0.1, h * 0.9, 0.04, x, h / 2, z), color, m, 0.85);
  }
  for (const y of [0.06, h - 0.06]) for (const z of [-d / 2, d / 2]) b.add(box(w + 0.04, 0.12, 0.1, 0, y, z), dark, m);
  for (const x of [-w / 2, w / 2]) {
    for (const z of [-d / 2, d / 2]) b.add(box(0.16, h + 0.02, 0.16, x, h / 2, z), dark, m);
    b.add(box(0.05, h * 0.9, d * 0.9, x + Math.sign(x) * 0.02, h / 2, 0), color, m, 0.8);
  }
  // Barras de travamento da porta.
  for (const z of [-0.6, -0.2, 0.2, 0.6]) b.add(box(0.06, h * 0.85, 0.05, w / 2 + 0.07, h / 2, z), 0x9aa0a4, m);
}

// ─── Letras pintadas ─────────────────────────────────────────────────────────

/** "A" e "B" de stencil, desenhadas por distância a segmentos: funciona em node, sem canvas. */
export function createSiteLetterTexture(letter: 'A' | 'B', color: number, size = 256): THREE.DataTexture {
  const noise = tileNoise(letter === 'A' ? 71 : 83);
  const c = new THREE.Color(color);
  const segment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  };
  const ink = (x: number, y: number): number => {
    const w = 0.085;
    if (letter === 'A') {
      const d = Math.min(segment(x, y, 0.2, 0.12, 0.5, 0.88), segment(x, y, 0.8, 0.12, 0.5, 0.88), segment(x, y, 0.33, 0.4, 0.67, 0.4));
      // Pontes do stencil.
      if (Math.abs(y - 0.62) < 0.025 || (Math.abs(y - 0.4) < 0.1 && Math.abs(x - 0.5) < 0.02)) return 0;
      return d < w ? 1 : 0;
    }
    const stem = segment(x, y, 0.26, 0.12, 0.26, 0.88);
    const bowl = (cy: number, r: number) => {
      if (x < 0.42) return Math.min(segment(x, y, 0.26, cy - r, 0.42, cy - r), segment(x, y, 0.26, cy + r, 0.42, cy + r));
      return Math.abs(Math.hypot(x - 0.42, y - cy) - r);
    };
    const d = Math.min(stem, bowl(0.3, 0.18), bowl(0.68, 0.2));
    if (Math.abs(x - 0.34) < 0.022) return 0;
    return d < w ? 1 : 0;
  };
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const [u, v] = [(i + 0.5) / size, (j + 0.5) / size];
      // Borda de tinta de spray e desgaste no meio do traço.
      const n = noise(u * 24, v * 24, 24);
      const covered = ink(u + (n - 0.5) * 0.012, v + (noise(v * 24, u * 24, 24) - 0.5) * 0.012);
      const worn = noise(u * 9, v * 9, 9) > 0.78 ? 0.45 : 1;
      const o = (i + j * size) * 4;
      data[o] = c.r * 255;
      data[o + 1] = c.g * 255;
      data[o + 2] = c.b * 255;
      data[o + 3] = covered * worn * (0.82 + n * 0.18) * 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// ─── Montagem ────────────────────────────────────────────────────────────────

export interface MapPropsOptions {
  mapId: MapId;
  /** Posições do mapa (sem índice): 9 floats por triângulo, como sai de parseMapMesh. */
  mapPositions: ArrayLike<number>;
  nav: MapNavData | null;
  light: LightUniforms;
  metre: number;
  sites: { A: NavPoint; B: NavPoint };
  /** Outros callouts onde vale pôr objetos. */
  spots: NavPoint[];
}

export interface MapProps {
  group: THREE.Group;
  /** Quantos objetos foram postos, para teste. */
  placed: number;
  dispose: () => void;
}

export function createMapProps(options: MapPropsOptions): MapProps {
  const { mapId, mapPositions, nav, light, metre, sites, spots } = options;
  const style = MAP_PROPS[mapId];
  const rand = seeded(mapId.length * 131 + mapId.charCodeAt(3) * 17 + mapId.charCodeAt(5));
  const group = new THREE.Group();
  group.name = 'map-props';
  const builder = new PropBuilder();
  const planks = new PropBuilder(true);
  const lanePoints: THREE.Vector3[] = Object.values(nav?.lanes ?? {}).flat().map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const taken: { at: THREE.Vector3; r: number }[] = [];
  let placed = 0;

  /** Livre se não cobre o caminho da câmera nem outro objeto. */
  const free = (at: THREE.Vector3, r: number) => {
    const lane = 0.75 * metre + r;
    for (const p of lanePoints) if (Math.abs(p.y - at.y) < 2 * metre && Math.hypot(p.x - at.x, p.z - at.z) < lane) return false;
    return !taken.some((t) => Math.hypot(t.at.x - at.x, t.at.z - at.z) < t.r + r);
  };

  /** Pontos de parede ao redor, por raios horizontais na altura da cintura. */
  const walls = (mesh: LocalMesh, from: NavPoint, far: number, rays: number) => {
    const origin = new THREE.Vector3(from.x, from.y + 0.7 * metre, from.z);
    const hits: (Hit & { dir: THREE.Vector3 })[] = [];
    const phase = rand() * Math.PI * 2;
    for (let i = 0; i < rays; i++) {
      const a = phase + (i / rays) * Math.PI * 2;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const hit = mesh.cast(origin, dir, far);
      // Só parede de pé: piso inclinado e teto não servem de encosto.
      if (hit && Math.abs(hit.normal.y) < 0.35 && hit.distance > 1.2 * metre) hits.push({ ...hit, dir });
    }
    return hits;
  };

  /** Encosta um objeto de raio `r` (metros) na parede, de frente para ela, com chão embaixo. */
  const against = (mesh: LocalMesh, hit: Hit, r: number, lift = 0): THREE.Matrix4 | null => {
    const normal = new THREE.Vector3(hit.normal.x, 0, hit.normal.z).normalize();
    const at = hit.point.clone().addScaledVector(normal, (r + 0.06) * metre);
    const floor = mesh.cast(at.clone().setY(at.y + 0.2 * metre), new THREE.Vector3(0, -1, 0), 2.5 * metre);
    if (!floor || floor.normal.y < 0.8) return null;
    at.y = floor.point.y + lift;
    // Nada pode entrar na parede pelos lados.
    const tangent = new THREE.Vector3(-normal.z, 0, normal.x);
    for (const s of [1, -1]) {
      const side = mesh.cast(at.clone().setY(at.y + 0.4 * metre), tangent.clone().multiplyScalar(s), r * metre);
      if (side) return null;
    }
    if (!free(at, r * metre)) return null;
    taken.push({ at, r: r * metre });
    const yaw = Math.atan2(normal.x, normal.z) + (rand() - 0.5) * 0.12;
    return new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(metre, metre, metre));
  };

  const decals: THREE.Mesh[] = [];
  const letterMaterials: THREE.MeshStandardMaterial[] = [];
  const letterGeometry = new THREE.PlaneGeometry(1, 1);

  for (const [letter, site] of Object.entries(sites) as ['A' | 'B', NavPoint][]) {
    const center = new THREE.Vector3(site.x, site.y, site.z);
    const mesh = new LocalMesh(mapPositions, center, 16 * metre);
    const hits = walls(mesh, site, 11 * metre, 24).sort((a, b) => a.distance - b.distance);
    // Pilhas de caixas: uma grande com uma pequena em cima ou ao lado, em até três paredes diferentes.
    let stacks = 0;
    for (const hit of hits) {
      if (stacks >= 3) break;
      const m = against(mesh, hit, 0.8);
      if (!m) continue;
      crate(planks, m, 1.3, style.crate, rand);
      if (rand() < 0.6) crate(planks, m.clone().multiply(new THREE.Matrix4().makeTranslation(0.1, 1.3, 0.05)), 0.9, style.crate, rand);
      else crate(planks, m.clone().multiply(new THREE.Matrix4().makeTranslation(1.15, 0, 0.1)), 0.9, style.crate, rand);
      stacks++;
      placed++;
    }
    const material = patchMaterial(new THREE.MeshStandardMaterial({
      map: createSiteLetterTexture(letter, style.paint), transparent: true, depthWrite: false, roughness: 0.85,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), light);
    letterMaterials.push(material);
    // Letra grande no chão do bombsite.
    const floorLetter = new THREE.Mesh(letterGeometry, material);
    floorLetter.rotation.set(-Math.PI / 2, 0, rand() * 0.3 - 0.15);
    floorLetter.position.set(site.x, site.y + 0.02, site.z);
    floorLetter.scale.setScalar(2.6 * metre);
    floorLetter.name = `site-${letter}-floor`;
    decals.push(floorLetter);
    // E pintada na parede mais próxima, na altura dos olhos.
    const wall = hits.find((h) => h.distance < 9 * metre);
    if (wall) {
      const onWall = new THREE.Mesh(letterGeometry, material);
      onWall.position.copy(wall.point).addScaledVector(wall.normal, 0.03).setY(site.y + 1.9 * metre);
      onWall.lookAt(onWall.position.clone().add(wall.normal));
      onWall.scale.setScalar(1.7 * metre);
      onWall.name = `site-${letter}-wall`;
      decals.push(onWall);
    }
  }

  // Objetos do mapa nos outros callouts.
  for (const spot of spots) {
    const center = new THREE.Vector3(spot.x, spot.y, spot.z);
    const mesh = new LocalMesh(mapPositions, center, 12 * metre);
    const hits = walls(mesh, spot, 8 * metre, 12);
    let done = 0;
    for (const hit of hits) {
      if (done >= 2) break;
      const kind = style.kinds[Math.floor(rand() * style.kinds.length)];
      const size = { crate: 0.75, smallCrate: 0.5, barrel: 0.35, pallet: 0.7, sandbags: 1, container: 3.1 }[kind];
      const m = against(mesh, hit, size);
      if (!m) continue;
      const pick = (list: number[]) => list[Math.floor(rand() * list.length)];
      if (kind === 'crate') crate(planks, m, 1.1, style.crate, rand);
      else if (kind === 'smallCrate') crate(planks, m, 0.75, style.crate, rand);
      else if (kind === 'barrel') {
        barrel(builder, m, pick(style.barrel));
        barrel(builder, m.clone().multiply(new THREE.Matrix4().makeTranslation(0.62, 0, 0.05)), pick(style.barrel));
      } else if (kind === 'pallet') pallet(planks, m, style.crate, rand, 1 + Math.floor(rand() * 3));
      else if (kind === 'sandbags') sandbags(builder, m, rand);
      // O container fica de lado para a parede: gira 90° para encostar o comprido.
      else container(builder, m.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0, 0.0)), pick(style.container));
      done++;
      placed++;
    }
  }

  const geometry = builder.build();
  const solidMaterial = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05 }), light);
  if (geometry) {
    const mesh = new THREE.Mesh(geometry, solidMaterial);
    mesh.name = 'props';
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  // Madeira das caixas e paletes: cor por vértice até a foto chegar.
  const plankGeometry = planks.build();
  const plankMaterial = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }), light);
  let photo: PbrTextures | null = null;
  let disposed = false;
  if (plankGeometry) {
    const mesh = new THREE.Mesh(plankGeometry, plankMaterial);
    mesh.name = 'planks';
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    void loadPbrTextures('wood_planks').then((set) => {
      if (!set || disposed) return set && Object.values(set).forEach((t: THREE.Texture) => t.dispose());
      photo = set;
      const { mean, metres } = PBR_INFO.wood_planks;
      for (const t of Object.values(set) as THREE.Texture[]) t.repeat.setScalar(1 / metres);
      // Dividir pela média deixa o tom com a cor da caixa; meio a meio com a cor da própria foto.
      const grey = (mean[0] + mean[1] + mean[2]) / 3;
      plankMaterial.color.setRGB(...(mean.map((c) => 0.5 / c + 0.5 / grey) as [number, number, number]), THREE.LinearSRGBColorSpace);
      Object.assign(plankMaterial, { map: set.diff, normalMap: set.nor, roughnessMap: set.rough, roughness: 1 });
      plankMaterial.needsUpdate = true;
    });
  }
  group.add(...decals);

  return {
    group,
    placed,
    dispose() {
      disposed = true;
      if (photo) Object.values(photo).forEach((t: THREE.Texture) => t.dispose());
      plankGeometry?.dispose();
      plankMaterial.dispose();
      geometry?.dispose();
      solidMaterial.dispose();
      letterGeometry.dispose();
      for (const m of letterMaterials) {
        m.map?.dispose();
        m.dispose();
      }
      group.clear();
    },
  };
}
