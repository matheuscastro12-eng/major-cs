// Corta a malha em retalhos planos e os arruma num atlas: cada texel vira um ponto do mundo onde a luz é medida.

export interface Atlas {
  width: number;
  height: number;
  /** Texels por metro nas superfícies que se vê jogando. */
  density: number;
  count: number;
  /** Oito números por retalho: u = dot(p, A) + a, v = dot(p, B) + b, em texels do atlas. */
  frame: Float32Array;
  /** x, y, largura, altura. */
  rect: Uint16Array;
  /** Retalho de cada lado (frente, verso) de cada triângulo, mais 1; 0 = não existe na tela. */
  of: Uint32Array;
}

interface Chart { sides: number[]; n: [number, number, number]; a: number[]; b: number[]; lo: [number, number]; size: [number, number]; fine: boolean; w: number; h: number; x: number; y: number; flat: boolean }

const cross = (pos: Float32Array, t: number): [number, number, number] => {
  const p = (v: number, k: number) => pos[t * 9 + v * 3 + k];
  const [ux, uy, uz, vx, vy, vz] = [p(1, 0) - p(0, 0), p(1, 1) - p(0, 1), p(1, 2) - p(0, 2), p(2, 0) - p(0, 0), p(2, 1) - p(0, 1), p(2, 2) - p(0, 2)];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

/**
 * `pos`: só os triângulos do mapa. `open`/`seen`: dois bytes por triângulo (frente, verso).
 * `plane`: normal da tabela de planos por triângulo, ou null se solto.
 */
export function buildAtlas(pos: Float32Array, planeOf: (t: number) => number, open: Uint8Array, seen: Uint8Array, metre: number, width: number, height: number, start: number): Atlas {
  const n = open.length / 2;
  // Vértice pelo lugar, em décimos de milímetro.
  const weld = new Map<string, number>();
  const vertex = new Uint32Array(n * 3);
  for (let v = 0; v < n * 3; v++) {
    const key = `${Math.round(pos[v * 3] * 2000)},${Math.round(pos[v * 3 + 1] * 2000)},${Math.round(pos[v * 3 + 2] * 2000)}`;
    let id = weld.get(key);
    if (id === undefined) weld.set(key, id = weld.size);
    vertex[v] = id;
  }
  const normals = new Float32Array(n * 3);
  const areas = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    const c = cross(pos, t);
    const l = Math.hypot(...c);
    areas[t] = l / 2;
    if (l > 0) normals.set(c.map((v) => v / l), t * 3);
  }
  // Une lados vizinhos do mesmo plano virados para o mesmo lado.
  const parent = Uint32Array.from({ length: n * 2 }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const first = new Map<string, number>();
  const ref = new Map<number, [number, number, number]>();
  for (let t = 0; t < n; t++) {
    const plane = planeOf(t);
    for (let s = 0; s < 2; s++) {
      if (!open[t * 2 + s] || areas[t] < 1e-7) continue;
      const m: [number, number, number] = [0, 1, 2].map((k) => normals[t * 3 + k] * (s ? -1 : 1)) as [number, number, number];
      let key: string;
      if (plane >= 0) {
        let r = ref.get(plane);
        if (!r) ref.set(plane, r = m);
        key = `${plane}${m[0] * r[0] + m[1] * r[1] + m[2] * r[2] >= 0 ? '+' : '-'}`;
      } else key = `L${Math.round(m[0] * 60)},${Math.round(m[1] * 60)},${Math.round(m[2] * 60)}`;
      for (let v = 0; v < 3; v++) {
        const k = `${key}|${vertex[t * 3 + v]}`;
        const other = first.get(k);
        if (other === undefined) first.set(k, t * 2 + s);
        else parent[find(t * 2 + s)] = find(other);
      }
    }
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n * 2; i++) {
    if (!open[i] || areas[i >> 1] < 1e-7) continue;
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(i); else groups.set(root, [i]);
  }
  const charts: Chart[] = [];
  for (const sides of groups.values()) {
    // Normal média do retalho, pesada pela área.
    const m = [0, 0, 0];
    let [area, looked] = [0, 0];
    for (const i of sides) {
      const [t, s] = [i >> 1, i & 1];
      for (let k = 0; k < 3; k++) m[k] += normals[t * 3 + k] * (s ? -1 : 1) * areas[t];
      area += areas[t];
      if (seen[i]) looked += areas[t];
    }
    const l = Math.hypot(...m) || 1;
    const c = m.map((v) => v / l) as [number, number, number];
    // Parede: horizontal e subida. Piso: eixo da aresta mais comprida, para o retângulo sobrar pouco.
    let a = [1, 0, 0];
    if (Math.abs(c[1]) < 0.85) a = [c[2], 0, -c[0]];
    else {
      let long = 0;
      for (const i of sides) for (let v = 0; v < 3; v++) {
        const [p, q] = [((i >> 1) * 3 + v) * 3, ((i >> 1) * 3 + ((v + 1) % 3)) * 3];
        const d = [pos[q] - pos[p], pos[q + 1] - pos[p + 1], pos[q + 2] - pos[p + 2]];
        const len = Math.hypot(...d);
        if (len > long) [long, a] = [len, d];
      }
    }
    const along = a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    a = a.map((v, k) => v - along * c[k]);
    const al = Math.hypot(...a) || 1;
    a = a.map((v) => v / al);
    const b = [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]];
    const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]];
    for (const i of sides) for (let v = 0; v < 3; v++) {
      const o = ((i >> 1) * 3 + v) * 3;
      const [x, y] = [pos[o] * a[0] + pos[o + 1] * a[1] + pos[o + 2] * a[2], pos[o] * b[0] + pos[o + 1] * b[1] + pos[o + 2] * b[2]];
      lo[0] = Math.min(lo[0], x);
      lo[1] = Math.min(lo[1], y);
      hi[0] = Math.max(hi[0], x);
      hi[1] = Math.max(hi[1], y);
    }
    const size: [number, number] = [hi[0] - lo[0], hi[1] - lo[1]];
    const chart: Chart = { sides, n: c, a, b, lo: [lo[0], lo[1]], size, fine: looked > area * 0.02, w: 0, h: 0, x: 0, y: 0, flat: false };
    // Deitado: o lado comprido na horizontal arruma melhor.
    if (size[1] > size[0]) Object.assign(chart, { a: b, b: a, lo: [lo[1], lo[0]], size: [size[1], size[0]] });
    charts.push(chart);
  }
  let density = start;
  const pack = (): boolean => {
    for (const c of charts) {
      const d = (c.fine ? density : density / 5) / metre;
      const [w, h] = [c.size[0] * d, c.size[1] * d];
      c.flat = w < 1.2 && h < 1.2;
      c.w = c.flat ? 1 : Math.min(width, Math.ceil(w) + 2);
      c.h = c.flat ? 1 : Math.ceil(h) + 2;
      if (Math.ceil(w) + 2 > width) return false;
    }
    const sorted = [...charts].sort((p, q) => q.h - p.h || q.w - p.w);
    // Prateleiras: a mais baixa em que ainda cabe.
    const shelves: { y: number; h: number; x: number }[] = [];
    let top = 0;
    for (const c of sorted) {
      let best: (typeof shelves)[number] | null = null;
      for (const s of shelves) if (s.x + c.w <= width && c.h <= s.h && (!best || s.h < best.h || (s.h === best.h && s.x > best.x))) best = s;
      if (!best) {
        if (top + c.h > height) return false;
        shelves.push(best = { y: top, h: c.h, x: 0 });
        top += c.h;
      }
      [c.x, c.y] = [best.x, best.y];
      best.x += c.w;
    }
    return true;
  };
  while (!pack()) density *= 0.95;
  const frame = new Float32Array(charts.length * 8);
  const rect = new Uint16Array(charts.length * 4);
  const of = new Uint32Array(n * 2);
  charts.forEach((c, i) => {
    rect.set([c.x, c.y, c.w, c.h], i * 4);
    const d = (c.fine ? density : density / 5) / metre;
    if (c.flat) frame.set([0, 0, 0, c.x + 0.5, 0, 0, 0, c.y + 0.5], i * 8);
    else frame.set([...c.a.map((v) => v * d), c.x + 1 - c.lo[0] * d, ...c.b.map((v) => v * d), c.y + 1 - c.lo[1] * d], i * 8);
    for (const s of c.sides) of[s] = i + 1;
  });
  return { width, height, density, count: charts.length, frame, rect, of };
}

/** Um ponto de medida por texel coberto: oito números (posição, 0, normal, 0) e o endereço do texel. */
export function atlasPoints(pos: Float32Array, atlas: Atlas): { points: Float32Array; texel: Uint32Array } {
  const { width, height, frame, rect, of } = atlas;
  const total = width * height;
  const best = new Float32Array(total).fill(Infinity);
  const at = new Float32Array(total * 6);
  const n = of.length / 2;
  for (let t = 0; t < n; t++) {
    const c = cross(pos, t);
    const l = Math.hypot(...c) || 1;
    for (let s = 0; s < 2; s++) {
      const id = of[t * 2 + s];
      if (!id) continue;
      const i = id - 1;
      const m = c.map((v) => (v / l) * (s ? -1 : 1));
      const f = (o: number, v: number) => {
        const p = (t * 3 + v) * 3;
        return pos[p] * frame[i * 8 + o] + pos[p + 1] * frame[i * 8 + o + 1] + pos[p + 2] * frame[i * 8 + o + 2] + frame[i * 8 + o + 3];
      };
      const [x0, y0, w, h] = rect.subarray(i * 4, i * 4 + 4);
      const tri = [[f(0, 0), f(4, 0)], [f(0, 1), f(4, 1)], [f(0, 2), f(4, 2)]];
      const flat = w === 1 && h === 1;
      const put = (x: number, y: number, k: [number, number, number], dist: number) => {
        const q = x + y * width;
        if (dist >= best[q]) return;
        best[q] = dist;
        const p = (axis: number) => pos[t * 9 + axis] * k[0] + pos[t * 9 + 3 + axis] * k[1] + pos[t * 9 + 6 + axis] * k[2];
        at.set([p(0), p(1), p(2), m[0], m[1], m[2]], q * 6);
      };
      if (flat) {
        // Retalho menor que um texel: o centro do maior triângulo dele.
        put(x0, y0, [1 / 3, 1 / 3, 1 / 3], 1 / l);
        continue;
      }
      const [ax, ay] = tri[0];
      const [bx, by] = tri[1];
      const [cx, cy] = tri[2];
      const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(det) < 1e-9) continue;
      const loX = Math.max(x0, Math.floor(Math.min(ax, bx, cx) - 1.5));
      const hiX = Math.min(x0 + w - 1, Math.ceil(Math.max(ax, bx, cx) + 0.5));
      const loY = Math.max(y0, Math.floor(Math.min(ay, by, cy) - 1.5));
      const hiY = Math.min(y0 + h - 1, Math.ceil(Math.max(ay, by, cy) + 0.5));
      for (let y = loY; y <= hiY; y++) for (let x = loX; x <= hiX; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        let u = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / det;
        let v = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / det;
        let dist = 0;
        if (u < 0 || v < 0 || u + v > 1) {
          // Fora: o ponto mais perto da borda, um pouco para dentro.
          dist = Infinity;
          for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) {
            const [ex, ey] = [tri[q][0] - tri[p][0], tri[q][1] - tri[p][1]];
            const k = Math.min(1, Math.max(0, ((px - tri[p][0]) * ex + (py - tri[p][1]) * ey) / (ex * ex + ey * ey || 1)));
            const d = Math.hypot(px - tri[p][0] - ex * k, py - tri[p][1] - ey * k);
            if (d < dist) {
              dist = d;
              const g = [0, 0, 0];
              g[p] = 1 - k;
              g[q] = k;
              [u, v] = [g[1] * 0.98 + 0.02 / 3, g[2] * 0.98 + 0.02 / 3];
            }
          }
          if (dist > 1.6) continue;
        }
        put(x, y, [1 - u - v, u, v], dist);
      }
    }
  }
  let count = 0;
  for (let q = 0; q < total; q++) if (best[q] < Infinity) count++;
  const points = new Float32Array(count * 8);
  const texel = new Uint32Array(count);
  let k = 0;
  for (let q = 0; q < total; q++) {
    if (best[q] === Infinity) continue;
    points.set([at[q * 6], at[q * 6 + 1], at[q * 6 + 2], 0, at[q * 6 + 3], at[q * 6 + 4], at[q * 6 + 5], 0], k * 8);
    texel[k++] = q;
  }
  return { points, texel };
}
