// O que se vê por cima dos muros: cidade (casas com platibanda, janela e tralha no telhado, cúpula e minarete), mata, pátio
// industrial e marcos ao longe. Entra no cenário assado como qualquer peça, então pega a mesma luz do mapa. Perto tem detalhe;
// longe, só o volume.
import * as THREE from 'three';
import type { Kit, Rand, Vec3 } from '../../src/v3/engine/render3d/dressing/kit.ts';
import type { Spray } from '../../src/v3/engine/render3d/dressing/foliage.ts';
import { seeded } from '../../src/v3/engine/render3d/textures.ts';
import { backdrop, bush, cypress, grass, jungleTree, olive, pine } from './flora.ts';
import * as LAND from './landmarks.ts';
import type { YardStyle } from './landmarks.ts';

const TREES = { jungle: jungleTree, olive, cypress, pine };

/** Marco ao longe: o que é, para que lado do centro (graus, 0 = +x, 90 = +z) e a quantos metros da borda do mapa. */
export type Landmark = readonly [name: 'coolingTower' | 'chimney' | 'pyramid' | 'steppedPyramid' | 'obelisk' | 'silos' | 'waterTower' | 'gantry', degrees: number, away: number, size?: number];

export interface VistaStyle {
  walls: string[];
  trims: string[];
  /** Venezianas, portas e toldos. */
  accents: string[];
  roof: 'flat' | 'tile';
  tile?: string;
  /** Casas perto do mapa e longe dele. */
  near: number;
  far: number;
  domes: number;
  towers: number;
  /** Altura das casas, em metros. */
  low: number;
  high: number;
  /** Árvores: quantas a até 24 m do mapa e quantas depois disso. */
  trees?: { kind: keyof typeof TREES; near: number; far: number; low: number; high: number; tones: string[] }[];
  /** Paredão de copas que fecha o fundo. */
  backdrop?: { spray: Spray; rows: number; high: number; tones: string[] };
  bushes?: { count: number; spray: Spray; tones: string[]; w: number; h: number };
  grass?: { count: number; tones: string[]; h: number };
  yard?: YardStyle & { sheds: number; far: number; tanks: number; lights: number; pylons: number; containers: number };
  landmarks?: { tone: string; moss?: string; list: Landmark[] };
}

export interface VistaInput {
  kit: Kit;
  /** Nove números por triângulo do mapa: onde já há construção não entra casa. */
  pos: Float32Array;
  metre: number;
  /** Altura do terreno em volta, em unidades da cena. */
  heightAt: (x: number, z: number) => number;
  sun: Vec3;
  style: VistaStyle;
  seed: number;
  /** Peça do catálogo (palmeira, antena), ou falso se não existe. */
  put: (name: string, at: Vec3, yaw: number, options?: Record<string, unknown>) => boolean;
  palms: number;
  /** Metros quadrados de chão jogado dentro de uma caixa; medidas em metros. */
  trodden: (box: { at: Vec3; yaw: number; w: number; h: number; d: number }) => number;
}

const span = (rand: Rand, a: number, b: number) => a + (b - a) * rand();
const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length) % list.length];

export function buildVista({ kit, pos, metre, heightAt, sun, style, seed, put, palms, trodden }: VistaInput): string {
  const rand = seeded(seed);
  // ── Onde já há mapa, em casas de 1 m, e a que distância cada ponto está dele ──
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    minX = Math.min(minX, pos[i]);
    maxX = Math.max(maxX, pos[i]);
    minZ = Math.min(minZ, pos[i + 2]);
    maxZ = Math.max(maxZ, pos[i + 2]);
  }
  const cell = metre;
  const margin = 70 * metre;
  const [x0, z0] = [minX - margin, minZ - margin];
  const [nx, nz] = [Math.ceil((maxX - minX + margin * 2) / cell), Math.ceil((maxZ - minZ + margin * 2) / cell)];
  const away = new Float32Array(nx * nz).fill(1e3);
  for (let t = 0; t < pos.length; t += 9) {
    const [ax, bx, cx, az, bz, cz] = [pos[t], pos[t + 3], pos[t + 6], pos[t + 2], pos[t + 5], pos[t + 8]];
    const [i0, i1] = [Math.floor((Math.min(ax, bx, cx) - x0) / cell), Math.floor((Math.max(ax, bx, cx) - x0) / cell)];
    const [k0, k1] = [Math.floor((Math.min(az, bz, cz) - z0) / cell), Math.floor((Math.max(az, bz, cz) - z0) / cell)];
    // Placa enorme de colisão embaixo do mapa não conta como construção.
    if ((i1 - i0) * (k1 - k0) > 400) {
      const steps = Math.ceil(Math.max(Math.hypot(bx - ax, bz - az), Math.hypot(cx - ax, cz - az)) / cell);
      if (Math.max(pos[t + 1], pos[t + 4], pos[t + 7]) - Math.min(pos[t + 1], pos[t + 4], pos[t + 7]) < 0.5 * metre) continue;
      for (let a = 0; a <= steps; a++) for (let b = 0; a + b <= steps; b++) {
        const [u, v] = [a / steps, b / steps];
        away[Math.floor((ax + (bx - ax) * u + (cx - ax) * v - x0) / cell) + nx * Math.floor((az + (bz - az) * u + (cz - az) * v - z0) / cell)] = 0;
      }
      continue;
    }
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) away[i + nx * k] = 0;
  }
  const relax = (i: number, k: number, steps: readonly (readonly [number, number, number])[]) => {
    for (const [a, b, d] of steps) {
      if (i + a < 0 || k + b < 0 || i + a >= nx || k + b >= nz) continue;
      away[i + nx * k] = Math.min(away[i + nx * k], away[i + a + nx * (k + b)] + d);
    }
  };
  const D = Math.SQRT2;
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) relax(i, k, [[-1, 0, 1], [0, -1, 1], [-1, -1, D], [1, -1, D]]);
  for (let k = nz - 1; k >= 0; k--) for (let i = nx - 1; i >= 0; i--) relax(i, k, [[1, 0, 1], [0, 1, 1], [1, 1, D], [-1, 1, D]]);
  /** Metros até a construção mais próxima do mapa. */
  const far = (x: number, z: number) => {
    const [i, k] = [Math.floor((x - x0) / cell), Math.floor((z - z0) / cell)];
    return i < 0 || k < 0 || i >= nx || k >= nz ? 70 : away[i + nx * k];
  };
  const [cx, cz] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  /** Altura que não faz sombra dentro do mapa além da que um muro de 5 m já faria. */
  const flatSun = Math.hypot(sun[0], sun[2]) || 1;
  const climb = sun[1] / flatSun;
  const shade = (x: number, z: number, r: number): number => {
    for (let s = r; s < 40; s++) if (far(x - (sun[0] / flatSun) * s * metre, z - (sun[2] / flatSun) * s * metre) < 0.5) return 5 + (s - r) * climb;
    return Infinity;
  };

  // ── Casas ──
  const built: { x: number; z: number; r: number }[] = [];
  const room = (x: number, z: number, r: number, gap: number) => built.every((b) => Math.hypot(b.x - x, b.z - z) > (b.r + r) * gap * metre);
  let [close, distant, domes, towers, trees] = [0, 0, 0, 0, 0];
  const start = kit.triangles;
  const facing = (x: number, z: number, yaw: number): boolean[] => {
    // Lados da casa que olham para o mapa: +z, +x, -z, -x.
    const to = [cx - x, cz - z];
    const l = Math.hypot(to[0], to[1]) || 1;
    return [0, 1, 2, 3].map((q) => (Math.sin(yaw + (q * Math.PI) / 2) * to[0] + Math.cos(yaw + (q * Math.PI) / 2) * to[1]) / l > -0.3);
  };

  const windows = (w: number, d: number, h: number, sides: boolean[], accent: string, trim: string, from: number, near: boolean) => {
    [[w, d], [d, w], [w, d], [d, w]].forEach(([wide, deep], q) => {
      if (!sides[q]) return;
      const n = Math.floor((wide - 0.8) / span(rand, 2.1, 3));
      if (n < 1) return;
      const [ww, hh] = [span(rand, 0.75, 1), span(rand, 1.05, 1.45)];
      const shut = rand() < 0.65;
      kit.group([0, 0, 0], (q * Math.PI) / 2, () => {
        for (let y = from; y + hh + 0.5 < h; y += 3) for (let i = 0; i < n; i++) {
          if (rand() < 0.16) continue;
          const x = ((i + 0.5) / n - 0.5) * (wide - 0.6);
          const z = deep / 2;
          const closed = rand() < 0.35;
          kit.box(closed ? 'woodpaint' : 'glass', [ww, hh, 0.02], closed ? accent : '#1d2326', [x, y + hh / 2, z + 0.01], { bevel: 0, hide: '-z -x +x -y +y', clean: true });
          if (!near) continue;
          // Moldura: verga e peitoril saltados, que fazem a sombra da janela.
          kit.box('plaster', [ww + 0.24, 0.12, 0.14], trim, [x, y - 0.06, z + 0.07], { bevel: 0, hide: '-z' });
          kit.box('plaster', [ww + 0.24, 0.14, 0.1], trim, [x, y + hh + 0.07, z + 0.05], { bevel: 0, hide: '-z' });
          if (shut && !closed) for (const s of [-1, 1]) kit.box('woodpaint', [ww * 0.48, hh, 0.045], accent, [x + s * ww * 0.76, y + hh / 2, z + 0.03], { bevel: 0, hide: '-z', shade: span(rand, 0.85, 1.1) });
          else if (rand() < 0.14) kit.box('paint', [0.8, 0.55, 0.32], '#b9b5a8', [x + ww * 0.95, y + 0.05, z + 0.18], { bevel: 0, hide: '-z' });
        }
      });
    });
  };
  /** Mureta em volta da laje. */
  const parapet = (w: number, d: number, y: number, tone: string, high: number) => {
    const t = 0.22;
    for (const s of [-1, 1]) {
      kit.box('plaster', [w, high, t], tone, [0, y + high / 2, s * (d / 2 - t / 2)], { bevel: 0, hide: '-y' });
      kit.box('plaster', [t, high, d - t * 2], tone, [s * (w / 2 - t / 2), y + high / 2, 0], { bevel: 0, hide: '-y -z +z' });
    }
  };
  const clutter = (w: number, d: number, y: number, tone: string) => {
    const at = () => [span(rand, -0.32, 0.32) * w, span(rand, -0.32, 0.32) * d] as const;
    if (rand() < 0.6) {
      // Caixa da escada.
      const [x, z] = [(rand() < 0.5 ? -1 : 1) * w * 0.27, (rand() < 0.5 ? -1 : 1) * d * 0.27];
      const [a, b, c] = [span(rand, 2, 2.8), span(rand, 2.1, 2.7), span(rand, 2, 2.8)];
      kit.box('plaster', [a, b, c], tone, [x, y + b / 2, z], { bevel: 0, hide: '-y', shade: 0.96 });
      kit.box('plaster', [a + 0.24, 0.14, c + 0.24], tone, [x, y + b + 0.07, z], { bevel: 0 });
    }
    if (rand() < 0.6) {
      const [x, z] = at();
      if (rand() < 0.55) kit.tube('paint', 0.55, 0.55, 1.25, pick(rand, ['#c9c4b4', '#3f6f8f', '#8f8a7c', '#b8b2a0']), [x, y + 1.15, z], { sides: 9 });
      else kit.box('sheet', [1.3, 1, 1.1], '#9aa3a2', [x, y + 1, z], { bevel: 0 });
      for (const [a, b] of [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]]) kit.box('rust', [0.07, 0.55, 0.07], '#5b4a3c', [x + a, y + 0.27, z + b], { bevel: 0, hide: '-y +y' });
    }
    if (rand() < 0.55) {
      const [x, z] = at();
      const high = span(rand, 2.4, 4.2);
      kit.box('rust', [0.045, high, 0.045], '#4a4541', [x, y + high / 2, z], { bevel: 0, hide: '-y' });
      for (let k = 0; k < 4; k++) kit.box('rust', [0.75 - k * 0.12, 0.025, 0.025], '#4a4541', [x, y + high - 0.12 - k * 0.22, z], { bevel: 0, turn: [0, 0.5, 0] });
    }
    if (rand() < 0.4) {
      const [x, z] = at();
      kit.group([x, y + 0.75, z], [span(rand, 0.4, 0.8), Math.PI + span(rand, -0.6, 0.6), 0], () => kit.tube('paint', 0.42, 0.06, 0.12, '#bdb8a8', [0, 0, 0.1], { sides: 10, turn: [Math.PI / 2, 0, 0] }));
    }
    if (rand() < 0.3) {
      // Varal na laje.
      const [x, z] = [0, span(rand, -0.2, 0.2) * d];
      const wide = w * 0.6;
      for (const s of [-1, 1]) kit.box('rust', [0.05, 1.7, 0.05], '#4a4541', [x + s * wide * 0.5, y + 0.85, z], { bevel: 0, hide: '-y' });
      for (let k = 0; k < 4; k++) {
        const [a, b] = [span(rand, 0.5, 1), span(rand, 0.6, 1.1)];
        kit.box('cloth', [a, b, 0.02], pick(rand, ['#d9d3c2', '#8f4a3c', '#4f7f86', '#c9a35a', '#6d7f5a']), [x + ((k + 0.5) / 4 - 0.5) * wide, y + 1.62 - b / 2, z], { bevel: 0, hide: '-x +x -y +y' });
      }
    }
  };
  /** Telhado de duas águas, com beiral. */
  const gable = (w: number, d: number, y: number, tone: string) => {
    const [a, b, rise] = [w / 2 + 0.35, d / 2 + 0.35, Math.min(w, d) * 0.26];
    const long = w >= d;
    const g = new THREE.BufferGeometry();
    const corners = long ? [[-a, 0, b], [a, 0, b], [a, rise, 0], [-a, rise, 0], [-a, 0, -b], [a, 0, -b]] : [[a, 0, b], [a, 0, -b], [0, rise, -b], [0, rise, b], [-a, 0, b], [-a, 0, -b]];
    const faces = long ? [[0, 1, 2], [0, 2, 3], [5, 4, 3], [5, 3, 2], [4, 0, 3], [1, 5, 2]] : [[0, 1, 2], [0, 2, 3], [5, 4, 3], [5, 3, 2], [4, 0, 3], [1, 5, 2]];
    g.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap((f) => f.flatMap((i) => corners[i])), 3));
    g.computeVertexNormals();
    kit.add('carved', g, tone, [0, y, 0], { shade: span(rand, 0.85, 1.12) });
    kit.box('plaster', [a * 2, 0.12, b * 2], '#8a7a66', [0, y - 0.05, 0], { bevel: 0, hide: '+y' });
  };
  /** Falso quando a casa cairia onde se joga: há base cujo piso é uma placa só, que `far` não conta como construção. */
  const house = (x: number, z: number, near: boolean): boolean => {
    const y = heightAt(x, z);
    const yaw = (rand() < 0.7 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.1;
    const [w, d] = [span(rand, 6.5, 12.5), span(rand, 6.5, 11.5)];
    /** Há chão jogado sob este volume, com meio metro de folga? `off` vai para o lado da casa. */
    const onFloor = (off: number, bw: number, bd: number) => trodden({ at: [x + Math.cos(yaw) * off * metre, y - 3 * metre, z - Math.sin(yaw) * off * metre], yaw, w: bw + 1, h: style.high + 6, d: bd + 1 }) > 0;
    if (onFloor(0, w, d)) return false;
    // Sobra uns 3 m para a mureta e o segundo volume.
    const h = Math.min(span(rand, style.low, style.high) * (near ? 1 : 1.1), Math.max(3.2, shade(x, z, Math.max(w, d) / 2) - 3));
    const [wall, trim, accent] = [pick(rand, style.walls), pick(rand, style.trims), pick(rand, style.accents)];
    const sides = facing(x, z, yaw);
    kit.at(x, y, z, yaw, metre);
    const cuts: Vec3 = near ? [2, 3, 2] : [1, 2, 1];
    const body = (bw: number, bh: number, bd: number, at: Vec3, from: number, shade: number) => kit.group(at, 0, () => {
      kit.box('plaster', [bw, bh - from, bd], wall, [0, (bh + from) / 2, 0], { bevel: 0, hide: '-y', cuts, shade, shift: rand() * 5 });
      if (style.roof === 'tile') gable(bw, bd, bh, style.tile ?? '#a9583a');
      else {
        parapet(bw, bd, bh, wall, near ? span(rand, 0.45, 0.95) : 0.6);
        if (near && rand() < 0.6) kit.box('plaster', [bw + 0.16, 0.16, bd + 0.16], trim, [0, bh - 0.1, 0], { bevel: 0 });
        if (near) clutter(bw, bd, bh, wall);
      }
      windows(bw, bd, bh, sides, accent, trim, Math.max(1, from + 1), near);
    });
    body(w, h, d, [0, 0, 0], -3, span(rand, 0.92, 1.06));
    // Segundo volume: mais alto e menor, ou um puxado do lado.
    const kind = rand();
    if (style.roof === 'flat' && kind < 0.42) body(w * span(rand, 0.45, 0.65), h + span(rand, 2.6, 3.4), d * span(rand, 0.5, 0.8), [w * span(rand, -0.16, 0.16), 0, d * span(rand, -0.1, 0.1)], h, span(rand, 0.95, 1.08));
    else if (kind < 0.7) {
      const [up, side] = [h * span(rand, 0.5, 0.72), rand() < 0.5 ? -1 : 1];
      // O puxado passa do espaço reservado para a casa: na Inferno ele fechava a Banana. Vai para o lado livre, ou some dentro dela.
      const way = [side, -side].find((v) => !onFloor(v * w * 0.7, w * 0.55, d * 0.8)) ?? 0;
      body(w * 0.55, up, d * 0.8, [way * w * 0.7, 0, 0], -3, span(rand, 0.88, 1.02));
    }
    built.push({ x, z, r: Math.max(w, d) * 0.62 });
    return true;
  };
  /** Um ponto entre `a` e `b` metros da construção mais próxima. */
  const spot = (a: number, b: number): [number, number] | null => {
    for (let tries = 0; tries < 60; tries++) {
      const [x, z] = [span(rand, x0, x0 + nx * cell), span(rand, z0, z0 + nz * cell)];
      const f = far(x, z);
      if (f >= a && f <= b) return [x, z];
    }
    return null;
  };
  // ── Marcos, bem depois da borda ──
  let marks = 0;
  const [halfX, halfZ] = [(maxX - minX) / 2, (maxZ - minZ) / 2];
  for (const [name, degrees, gap, size] of style.landmarks?.list ?? []) {
    const { tone, moss = '#5b6a3c' } = style.landmarks!;
    const a = (degrees * Math.PI) / 180;
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const edge = Math.min(halfX / Math.max(1e-3, Math.abs(dx)), halfZ / Math.max(1e-3, Math.abs(dz)));
    const [x, z] = [cx + dx * (edge + gap * metre), cz + dz * (edge + gap * metre)];
    const yard = style.yard ?? { walls: [tone], roofs: [tone], masonry: [tone], accents: [tone], concrete: tone };
    kit.at(x, heightAt(x, z) - 0.3 * metre, z, Math.atan2(cx - x, cz - z) + span(rand, -0.25, 0.25), metre);
    const r = name === 'pyramid' ? LAND.pyramid(kit, rand, tone, size, size && size * 1.27)
      : name === 'steppedPyramid' ? LAND.steppedPyramid(kit, rand, tone, moss, size)
        : name === 'obelisk' ? LAND.obelisk(kit, rand, tone, size)
          : name === 'gantry' ? LAND.gantry(kit, rand)
            : name === 'waterTower' ? LAND.waterTower(kit, rand, yard)
              : name === 'silos' ? LAND.silos(kit, rand, yard, gap < 40)
                : name === 'chimney' ? LAND.chimney(kit, rand, yard, size) : LAND.coolingTower(kit, rand, yard, size);
    built.push({ x, z, r });
    marks++;
  }
  // ── Pátio industrial ──
  let [sheds, tanks, boxes] = [0, 0, 0];
  if (style.yard) {
    const { yard } = style;
    for (let tries = 0; tries < yard.sheds * 40 && sheds < yard.sheds; tries++) {
      const p = spot(12, 34);
      if (!p || !room(p[0], p[1], 14, 0.95)) continue;
      kit.at(p[0], heightAt(p[0], p[1]), p[1], (rand() < 0.5 ? 0 : Math.PI / 2) + span(rand, -0.04, 0.04), metre);
      built.push({ x: p[0], z: p[1], r: LAND.warehouse(kit, rand, yard, true, shade(p[0], p[1], 9)) });
      sheds++;
    }
    for (let tries = 0; tries < yard.tanks * 40 && tanks < yard.tanks; tries++) {
      const p = spot(9, 40);
      if (!p || !room(p[0], p[1], 8, 1)) continue;
      kit.at(p[0], heightAt(p[0], p[1]), p[1], 0, metre);
      built.push({ x: p[0], z: p[1], r: LAND.tank(kit, rand, yard, far(p[0], p[1]) < 28, shade(p[0], p[1], 6)) });
      tanks++;
    }
    for (let n = 0, tries = 0; tries < yard.far * 40 && n < yard.far; tries++) {
      const p = spot(34, 70);
      if (!p || !room(p[0], p[1], 14, 0.95)) continue;
      kit.at(p[0], heightAt(p[0], p[1]), p[1], (rand() < 0.5 ? 0 : Math.PI / 2) + span(rand, -0.04, 0.04), metre);
      built.push({ x: p[0], z: p[1], r: LAND.warehouse(kit, rand, yard, false) });
      n++;
      sheds++;
    }
    // Pilhas de contêiner, retas com o mapa.
    for (let tries = 0; tries < yard.containers * 40 && boxes < yard.containers; tries++) {
      const p = spot(4.5, 22);
      if (!p || !room(p[0], p[1], 3.6, 0.95)) continue;
      const yaw = rand() < 0.5 ? 0 : Math.PI / 2;
      const floors = shade(p[0], p[1], 3) > 8 && rand() < 0.45 ? 2 : 1;
      let ok = true;
      for (let k = 0; k < floors && ok; k++) ok = put('container', [p[0], heightAt(p[0], p[1]) + k * 2.6 * metre, p[1]], yaw + (k ? span(rand, -0.03, 0.03) : 0));
      if (!ok) break;
      built.push({ x: p[0], z: p[1], r: 3.4 });
      boxes++;
    }
    for (let n = 0, tries = 0; tries < yard.lights * 30 && n < yard.lights; tries++) {
      const p = spot(3, 16);
      if (!p || !room(p[0], p[1], 2.2, 1) || built.some((b) => b.r < 1.2 && Math.hypot(b.x - p[0], b.z - p[1]) < 22 * metre)) continue;
      kit.at(p[0], heightAt(p[0], p[1]), p[1], rand() * 6, metre);
      LAND.floodlight(kit, rand);
      built.push({ x: p[0], z: p[1], r: 1 });
      n++;
    }
    // Linha de alta tensão que passa ao lado do mapa.
    if (yard.pylons) {
      const [h, side] = [30, halfX > halfZ ? 1 : 0];
      const along = (i: number): [number, number] => { const t = (i - (yard.pylons - 1) / 2) * 62 * metre; return side ? [cx + t, minZ - 34 * metre] : [minX - 34 * metre, cz + t]; };
      let last: Vec3[] | null = null;
      for (let i = 0; i < yard.pylons; i++) {
        const [x, z] = along(i);
        const y = heightAt(x, z);
        const yaw = side ? Math.PI / 2 : 0;
        kit.at(x, y, z, yaw, metre);
        const tips = LAND.pylon(kit, h).map(([a, b, c]): Vec3 => [x / metre + a * Math.cos(yaw) + c * Math.sin(yaw), y / metre + b, z / metre - a * Math.sin(yaw) + c * Math.cos(yaw)]);
        kit.at(0, 0, 0, 0, metre);
        if (last) tips.forEach((b, k) => {
          const a = last![k];
          kit.wire('rubber', Array.from({ length: 9 }, (_, s): Vec3 => { const t = s / 8; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * t * (1 - t) * 3.4, a[2] + (b[2] - a[2]) * t]; }), 0.035, '#26282a', { sides: 3, steps: 12 });
        });
        last = tips;
        built.push({ x, z, r: 3 });
      }
    }
  }
  // Cúpulas e minaretes, um pouco mais longe, para recortar o céu.
  for (let i = 0; i < style.domes; i++) {
    const p = spot(12, 45);
    if (!p || !room(p[0], p[1], 9, 1)) continue;
    const [w, h] = [span(rand, 9, 13), span(rand, 8, 11)];
    const [wall, trim] = [pick(rand, style.walls), pick(rand, style.trims)];
    kit.at(p[0], heightAt(p[0], p[1]), p[1], span(rand, 0, 0.3), metre);
    kit.box('plaster', [w, h + 3, w], wall, [0, (h - 3) / 2, 0], { bevel: 0, hide: '-y', cuts: [3, 3, 3] });
    kit.box('plaster', [w + 0.4, 0.35, w + 0.4], trim, [0, h, 0], { bevel: 0 });
    const r = w * 0.36;
    kit.tube('plaster', r * 1.04, r * 1.04, 1.8, wall, [0, h + 0.9, 0], { sides: 16, open: true });
    kit.lathe('plaster', Array.from({ length: 9 }, (_, k) => { const a = (k / 8) * Math.PI * 0.5; return [Math.max(0.02, Math.cos(a) * r * (1 + Math.sin(a * 2) * 0.06)), h + 1.8 + Math.sin(a) * r * 1.12] as const; }), trim, [0, 0, 0], { sides: 18 });
    kit.box('steel', [0.09, 1.7, 0.09], '#b98f45', [0, h + 1.8 + r * 1.12 + 0.8, 0], { bevel: 0 });
    built.push({ x: p[0], z: p[1], r: w * 0.7 });
    domes++;
  }
  for (let i = 0; i < style.towers; i++) {
    const p = spot(10, 40);
    if (!p || !room(p[0], p[1], 3, 1)) continue;
    const [wall, trim] = [pick(rand, style.walls), pick(rand, style.trims)];
    const h = span(rand, 20, 27);
    kit.at(p[0], heightAt(p[0], p[1]), p[1], span(rand, 0, 0.6), metre);
    kit.box('plaster', [3.6, h * 0.42 + 3, 3.6], wall, [0, h * 0.21 - 1.5, 0], { bevel: 0, hide: '-y', cuts: [1, 4, 1] });
    if (style.roof === 'tile') {
      // Campanário: caixa até o alto, vãos do sino e telhado de quatro águas.
      kit.box('plaster', [3.2, h * 0.58, 3.2], wall, [0, h * 0.71, 0], { bevel: 0, hide: '-y', cuts: [1, 4, 1] });
      for (let q = 0; q < 4; q++) kit.group([0, 0, 0], (q * Math.PI) / 2, () => kit.box('glass', [1.2, 2.2, 0.02], '#1b1c1e', [0, h - 1.9, 1.61], { bevel: 0, hide: '-z -x +x -y +y', clean: true }));
      kit.box('plaster', [3.7, 0.3, 3.7], trim, [0, h, 0], { bevel: 0 });
      kit.tube('carved', 2.7, 0.05, 2.6, style.tile ?? '#a9583a', [0, h + 1.45, 0], { sides: 4, turn: [0, Math.PI / 4, 0] });
    } else {
      kit.box('plaster', [3.9, 0.3, 3.9], trim, [0, h * 0.42, 0], { bevel: 0 });
      kit.lathe('plaster', [[1.45, h * 0.42], [1.35, h * 0.74], [1.4, h * 0.755], [2.15, h * 0.79], [2.15, h * 0.835], [1.95, h * 0.835], [1.95, h * 0.8], [1.02, h * 0.8], [0.98, h * 0.94], [1.3, h * 0.95], [1.3, h * 0.965]], wall, [0, 0, 0], { sides: 12 });
      kit.lathe('plaster', [[1.15, h * 0.965], [1.28, h * 0.985], [1.05, h * 1.025], [0.5, h * 1.06], [0.05, h * 1.09]], trim, [0, 0, 0], { sides: 12 });
      for (let q = 0; q < 6; q++) kit.group([0, 0, 0], (q * Math.PI) / 3, () => kit.box('glass', [0.42, 1.5, 0.05], '#22211f', [0, h * 0.87, 1], { bevel: 0, hide: '-z -x +x -y +y', clean: true }));
      kit.box('steel', [0.08, 1.5, 0.08], '#b98f45', [0, h * 1.09 + 0.7, 0], { bevel: 0 });
    }
    built.push({ x: p[0], z: p[1], r: 3 });
    towers++;
  }
  for (let tries = 0; tries < style.near * 40 && close < style.near; tries++) {
    const p = spot(6.5, 26);
    if (!p || !room(p[0], p[1], 6, 0.92)) continue;
    if (house(p[0], p[1], true)) close++;
  }
  for (let tries = 0; tries < style.far * 30 && distant < style.far; tries++) {
    const p = spot(26, 70);
    if (!p || !room(p[0], p[1], 6, 0.95)) continue;
    if (house(p[0], p[1], false)) distant++;
  }
  // Árvores entre as casas.
  for (let tries = 0; tries < palms * 40 && trees < palms; tries++) {
    const p = spot(2.2, 24);
    if (!p || !room(p[0], p[1], 0.8, 0.95)) continue;
    if (!put('palm', [p[0], heightAt(p[0], p[1]) - 0.1 * metre, p[1]], rand() * 6.28, { h: span(rand, 6.5, 10), fronds: 15, dead: 3 })) break;
    built.push({ x: p[0], z: p[1], r: 1.6 });
    trees++;
  }
  // ── Mata ──
  const planted: string[] = [];
  for (const { kind, near, far: more, low, high, tones } of style.trees ?? []) {
    let [n, m] = [0, 0];
    for (const [total, a, b, detail] of [[near, 3, 24, 1], [more, 24, 66, 0.4]] as const) for (let tries = 0, done = 0; tries < total * 40 && done < total; tries++) {
      const p = spot(a, b);
      const wide = kind === 'cypress' ? 1 : kind === 'jungle' ? 2.6 : 1.9;
      if (!p || !room(p[0], p[1], wide, 1)) continue;
      // Um pouco de copa sobre o muro pode: a sombra picada no chão do mapa é bonita. Muita, não.
      const h = Math.min(span(rand, low, high), shade(p[0], p[1], 1) + 5);
      if (h < low * 0.6) continue;
      kit.at(p[0], heightAt(p[0], p[1]) - 0.1 * metre, p[1], rand() * 6.28, metre);
      TREES[kind](kit, rand, { h, detail, tone: pick(rand, tones) });
      built.push({ x: p[0], z: p[1], r: wide });
      done++;
      if (detail === 1) n++; else m++;
    }
    planted.push(`${n}+${m} ${kind}`);
  }
  if (style.backdrop) {
    const { rows, tones, ...rest } = style.backdrop;
    let n = 0;
    for (let row = 0; row < rows; row++) {
      const gap = (60 + row * 15) * metre;
      const [w, d] = [halfX + gap, halfZ + gap];
      const round = 4 * (w + d);
      const count = Math.floor(round / (rest.high * 0.52 * metre));
      for (let i = 0; i < count; i++) {
        // Anda pelo retângulo em volta do mapa, com folga para não virar cerca.
        let t = ((i + span(rand, -0.3, 0.3)) / count) * round;
        t = ((t % round) + round) % round;
        const [x, z] = t < 2 * w ? [-w + t, -d] : t < 2 * w + 2 * d ? [w, -d + (t - 2 * w)] : t < 4 * w + 2 * d ? [w - (t - 2 * w - 2 * d), d] : [-w, d - (t - 4 * w - 2 * d)];
        const at = [cx + x + span(rand, -5, 5) * metre, cz + z + span(rand, -5, 5) * metre];
        kit.at(at[0], heightAt(at[0], at[1]), at[1], Math.atan2(cx - at[0], cz - at[1]), metre);
        backdrop(kit, rand, { ...rest, tone: pick(rand, tones) });
        n++;
      }
    }
    planted.push(`${n} de fundo`);
  }
  if (style.bushes) {
    const { count, spray, tones, w, h } = style.bushes;
    let n = 0;
    for (let tries = 0; tries < count * 20 && n < count; tries++) {
      const p = spot(1, 20);
      if (!p || !room(p[0], p[1], w * 0.4, 0.8)) continue;
      const k = span(rand, 0.6, 1.4);
      kit.at(p[0], heightAt(p[0], p[1]), p[1], rand() * 6.28, metre);
      bush(kit, rand, { w: w * k, h: h * k * span(rand, 0.8, 1.2), spray, tone: pick(rand, tones), detail: far(p[0], p[1]) < 9 ? 1 : 0.4 });
      n++;
    }
    planted.push(`${n} arbustos`);
  }
  if (style.grass) {
    const { count, tones, h } = style.grass;
    let n = 0;
    for (let tries = 0; tries < count * 8 && n < count; tries++) {
      const p = spot(0.7, 11);
      if (!p || !room(p[0], p[1], 0.1, 1)) continue;
      kit.at(p[0], heightAt(p[0], p[1]), p[1], rand() * 6.28, metre);
      grass(kit, rand, { w: h * span(rand, 1.7, 2.6), h: h * span(rand, 0.7, 1.35), tone: pick(rand, tones) });
      n++;
    }
    planted.push(`${n} moitas`);
  }
  if (style.landmarks || style.yard) planted.push(`${marks} marcos, ${sheds} galpões, ${tanks} tanques, ${boxes} contêineres`);
  return `vista: ${planted.length ? `${planted.join(', ')}; ` : ''}${close} casas perto, ${distant} longe, ${domes} cúpulas, ${towers} torres, ${trees} palmeiras; ${((kit.triangles - start) / 1000).toFixed(1)} mil triângulos`;
}
