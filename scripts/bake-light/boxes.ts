// Acha as caixas do mapa: tampo reto e retangular com laterais livres que descem até o piso. Caixote, tonel, mureta e pilar
// saem daqui com a medida exata, e o compositor troca cada um por uma peça modelada do mesmo tamanho.

export interface Box {
  /** Centro da base, em unidades da cena. */
  at: [number, number, number];
  yaw: number;
  /** Metros: largura (ao longo de +X da caixa), altura e fundura. */
  w: number;
  h: number;
  d: number;
  /** Lados livres (de 4) e lados encostados em algo mais alto. */
  free: number;
  shut: number;
  /** Quanto do retângulo o tampo cobre. */
  fill: number;
  seen: boolean;
}

export interface BoxInput {
  pos: Float32Array;
  open: Uint8Array;
  seen: Uint8Array;
  metre: number;
  /** Primeira superfície abaixo de (x, y, z), ou null; e se há algo entre dois pontos. */
  down: (x: number, y: number, z: number, reach: number) => number | null;
}


export function findBoxes({ pos, open, seen, metre, down }: BoxInput): Box[] {
  const n = pos.length / 9;
  // Tampos: triângulos deitados ligados por vértice e na mesma altura.
  const parent = new Map<number, number>();
  const find = (i: number): number => {
    let r = i;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (parent.get(i) !== r) { const next = parent.get(i)!; parent.set(i, r); i = next; }
    return r;
  };
  const corner = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    const p = (v: number, k: number) => pos[t * 9 + v * 3 + k];
    const ny = (p(1, 2) - p(0, 2)) * (p(2, 0) - p(0, 0)) - (p(1, 0) - p(0, 0)) * (p(2, 2) - p(0, 2));
    const nx = (p(1, 1) - p(0, 1)) * (p(2, 2) - p(0, 2)) - (p(1, 2) - p(0, 2)) * (p(2, 1) - p(0, 1));
    const nz = (p(1, 0) - p(0, 0)) * (p(2, 1) - p(0, 1)) - (p(1, 1) - p(0, 1)) * (p(2, 0) - p(0, 0));
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6 || Math.abs(ny) / l < 0.985) continue;
    if (!open[t * 2 + (ny > 0 ? 0 : 1)]) continue;
    parent.set(t, t);
    for (let v = 0; v < 3; v++) {
      const key = `${Math.round(p(v, 0) * 200)},${Math.round(p(v, 1) * 60)},${Math.round(p(v, 2) * 200)}`;
      const other = corner.get(key);
      if (other === undefined) corner.set(key, t); else parent.set(find(t), find(other));
    }
  }
  const tops = new Map<number, number[]>();
  for (const t of parent.keys()) {
    const r = find(t);
    const list = tops.get(r);
    if (list) list.push(t); else tops.set(r, [t]);
  }
  const found: Box[] = [];
  for (const tris of tops.values()) {
    const points: [number, number][] = [];
    let [area, y] = [0, -Infinity];
    for (const t of tris) {
      const q = [0, 1, 2].map((v) => [pos[t * 9 + v * 3], pos[t * 9 + v * 3 + 2]] as [number, number]);
      points.push(...q);
      area += Math.abs((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2;
      for (let v = 0; v < 3; v++) y = Math.max(y, pos[t * 9 + v * 3 + 1]);
    }
    if (area < 0.08 * metre ** 2 || area > 30 * metre ** 2) continue;
    // Menor retângulo: um dos lados corre com alguma aresta do tampo.
    let best: { yaw: number; u: [number, number]; v: [number, number]; size: number } | null = null;
    const angles = new Set<number>();
    for (const t of tris) for (let v = 0; v < 3; v++) {
      const [a, b] = [v * 3, ((v + 1) % 3) * 3];
      const [dx, dz] = [pos[t * 9 + b] - pos[t * 9 + a], pos[t * 9 + b + 2] - pos[t * 9 + a + 2]];
      if (Math.hypot(dx, dz) < 0.12 * metre) continue;
      let k = Math.atan2(dx, dz) % (Math.PI / 2);
      if (k < 0) k += Math.PI / 2;
      angles.add(Math.round(k * 200) / 200);
    }
    for (const yaw of angles) {
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      // +X da peça = (cos, -sin) e +Z = (sin, cos), como em Kit.at.
      let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const [x, z] of points) {
        const [u, v] = [x * c - z * s, x * s + z * c];
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      const size = (u1 - u0) * (v1 - v0);
      if (!best || size < best.size * 0.995) best = { yaw, u: [u0, u1], v: [v0, v1], size };
    }
    if (!best) continue;
    const fill = area / best.size;
    const [w, d] = [(best.u[1] - best.u[0]) / metre, (best.v[1] - best.v[0]) / metre];
    if (fill < 0.8 || Math.min(w, d) < 0.25 || Math.max(w, d) > 9) continue;
    const [c, s] = [Math.cos(best.yaw), Math.sin(best.yaw)];
    const place = (u: number, v: number): [number, number] => [u * c + v * s, -u * s + v * c];
    const [cu, cv] = [(best.u[0] + best.u[1]) / 2, (best.v[0] + best.v[1]) / 2];
    // Cada lado: desce por fora em cinco pontos.
    let [free, shut] = [0, 0];
    const drops: number[] = [];
    for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const own: number[] = [];
      let high = 0;
      for (const f of [-0.35, -0.18, 0, 0.18, 0.35]) {
        const u = du ? (du > 0 ? best.u[1] : best.u[0]) + du * 0.1 * metre : cu + f * (best.u[1] - best.u[0]);
        const v = dv ? (dv > 0 ? best.v[1] : best.v[0]) + dv * 0.1 * metre : cv + f * (best.v[1] - best.v[0]);
        const [x, z] = place(u, v);
        const at = down(x, y + 0.9 * metre, z, 7 * metre);
        if (at === null) continue;
        if (at > y + 0.06 * metre) high++; else own.push((y - at) / metre);
      }
      if (high >= 3) shut++;
      else if (own.length >= 3) {
        own.sort((a, b) => a - b);
        const m = own[own.length >> 1];
        if (m > 0.25) {
          free++;
          drops.push(m);
        }
      }
    }
    if (free < 2 || free + shut < 3) continue;
    drops.sort((a, b) => a - b);
    const h = drops[drops.length - 1];
    const [x, z] = place(cu, cv);
    found.push({ at: [x, y - h * metre, z], yaw: best.yaw, w, h, d, free, shut, fill, seen: tris.some((t) => seen[t * 2] || seen[t * 2 + 1]) });
  }
  return found.sort((a, b) => b.w * b.d * b.h - a.w * a.d * a.h);
}
