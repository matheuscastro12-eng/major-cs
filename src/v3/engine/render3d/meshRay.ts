// Raio contra a malha do mapa. O Raycaster do three testa os mais de 100 mil triângulos a cada chamada;
// aqui eles ficam numa grade no plano do chão e o raio só olha as células por onde passa. Sem three, sem DOM.
import type { Point3 } from './solids.ts';

const EPS = 1e-9;

export class MeshRay {
  /** Triângulos soltos, nove números cada. */
  readonly tris: ArrayLike<number>;
  private readonly cell: number;
  private readonly x0: number = 0;
  private readonly z0: number = 0;
  private readonly nx: number = 0;
  private readonly nz: number = 0;
  /** Triângulos da célula c: `items[start[c]]` até `items[start[c + 1]]`. */
  private readonly start: Uint32Array;
  private readonly items: Uint32Array;
  /** Última consulta que testou cada triângulo: os grandes ocupam várias células. */
  private readonly stamp: Uint32Array;
  private readonly seen: Uint8Array | null;
  private tick = 0;
  private struck = -1;

  /** `position` são triângulos soltos, nove números cada. `seen` diz de que lado cada um aparece (1 frente, 2 verso); sem ele, dos dois. */
  constructor(position: ArrayLike<number>, cell = 1.5, seen: Uint8Array | null = null) {
    this.tris = position;
    this.cell = cell;
    this.seen = seen;
    const count = Math.floor(position.length / 9);
    this.stamp = new Uint32Array(count);
    let [minX, minZ, maxX, maxZ] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count * 9; i += 3) {
      minX = Math.min(minX, position[i]);
      maxX = Math.max(maxX, position[i]);
      minZ = Math.min(minZ, position[i + 2]);
      maxZ = Math.max(maxZ, position[i + 2]);
    }
    if (count) {
      this.x0 = minX;
      this.z0 = minZ;
      this.nx = Math.floor((maxX - minX) / cell) + 1;
      this.nz = Math.floor((maxZ - minZ) / cell) + 1;
    }
    this.start = new Uint32Array(this.nx * this.nz + 1);
    // Duas passadas: conta quantos caem em cada célula, depois preenche.
    this.eachCell(count, (c) => { this.start[c + 1]++; });
    for (let c = 0; c < this.nx * this.nz; c++) this.start[c + 1] += this.start[c];
    this.items = new Uint32Array(this.start[this.nx * this.nz]);
    const next = this.start.slice();
    this.eachCell(count, (c, t) => { this.items[next[c]++] = t; });
  }

  private eachCell(count: number, visit: (cell: number, tri: number) => void): void {
    const { tris: p, cell, x0, z0, nx } = this;
    for (let t = 0; t < count; t++) {
      const i = t * 9;
      const [ax, bx, cx, az, bz, cz] = [p[i], p[i + 3], p[i + 6], p[i + 2], p[i + 5], p[i + 8]];
      const [i0, i1] = [Math.floor((Math.min(ax, bx, cx) - x0) / cell), Math.floor((Math.max(ax, bx, cx) - x0) / cell)];
      const [k0, k1] = [Math.floor((Math.min(az, bz, cz) - z0) / cell), Math.floor((Math.max(az, bz, cz) - z0) / cell)];
      for (let k = k0; k <= k1; k++) for (let j = i0; j <= i1; j++) visit(j + k * nx, t);
    }
  }

  /** Fração 0..1 do segmento até a primeira parede, dos dois lados da face, ou null com o caminho livre. */
  hit(from: Point3, to: Point3): number | null {
    const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
    const { cell, nx, nz } = this;
    // Trecho do segmento que cruza a grade.
    let [enter, leave] = [0, 1];
    for (const [o, d, lo, hi] of [[from.x, dx, this.x0, this.x0 + nx * cell], [from.z, dz, this.z0, this.z0 + nz * cell]]) {
      if (Math.abs(d) < EPS) {
        if (o < lo || o > hi) return null;
        continue;
      }
      const [a, b] = [(lo - o) / d, (hi - o) / d];
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter > leave || !nx) return null;
    const tick = ++this.tick;
    const at = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v / cell)));
    let i = at(from.x + dx * enter - this.x0, nx);
    let k = at(from.z + dz * enter - this.z0, nz);
    const [si, sk] = [Math.sign(dx), Math.sign(dz)];
    const edge = (o: number, d: number, n: number) => (Math.abs(d) < EPS ? Infinity : (n * cell - o) / d);
    let best = Infinity;
    for (;;) {
      const [tx, tz] = [edge(from.x - this.x0, dx, i + (si > 0 ? 1 : 0)), edge(from.z - this.z0, dz, k + (sk > 0 ? 1 : 0))];
      const c = i + k * nx;
      for (let n = this.start[c]; n < this.start[c + 1]; n++) {
        const t = this.items[n];
        if (this.stamp[t] === tick) continue;
        this.stamp[t] = tick;
        const d = this.triangle(t * 9, from, dx, dy, dz);
        if (d < best) [best, this.struck] = [d, t];
      }
      const next = Math.min(tx, tz);
      // Achado dentro desta célula: nada adiante está mais perto.
      if (best <= next || next >= leave) break;
      if (tx <= tz) i += si;
      if (tz <= tx) k += sk;
      if (i < 0 || k < 0 || i >= nx || k >= nz) break;
    }
    return best <= 1 ? best : null;
  }

  /** Número do triângulo da última parede achada por `hit`. */
  get last(): number { return this.struck; }

  /** Triângulos nas células que a caixa toca em planta, cada um uma vez. */
  near(x0: number, z0: number, x1: number, z1: number, visit: (tri: number) => void): void {
    const { cell, nx, nz } = this;
    const tick = ++this.tick;
    const [i0, i1] = [Math.max(0, Math.floor((x0 - this.x0) / cell)), Math.min(nx - 1, Math.floor((x1 - this.x0) / cell))];
    const [k0, k1] = [Math.max(0, Math.floor((z0 - this.z0) / cell)), Math.min(nz - 1, Math.floor((z1 - this.z0) / cell))];
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      for (let n = this.start[i + k * nx]; n < this.start[i + k * nx + 1]; n++) {
        const t = this.items[n];
        if (this.stamp[t] === tick) continue;
        this.stamp[t] = tick;
        visit(t);
      }
    }
  }

  /** Normal da face da última parede achada por `hit`, virada para `from`. */
  normalTo(from: Point3): Point3 {
    const p = this.tris;
    const i = this.struck * 9;
    const u = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]];
    const v = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const side = n[0] * (from.x - p[i]) + n[1] * (from.y - p[i + 1]) + n[2] * (from.z - p[i + 2]) < 0 ? -1 : 1;
    const size = side / (Math.hypot(...n) || 1);
    return { x: n[0] * size, y: n[1] * size, z: n[2] * size };
  }

  /** Möller–Trumbore. O verso da face só é descartado quando `seen` diz que ele não aparece. */
  private triangle(i: number, o: Point3, dx: number, dy: number, dz: number): number {
    const p = this.tris;
    const [ax, ay, az] = [p[i], p[i + 1], p[i + 2]];
    const ux = p[i + 3] - ax, uy = p[i + 4] - ay, uz = p[i + 5] - az;
    const vx = p[i + 6] - ax, vy = p[i + 7] - ay, vz = p[i + 8] - az;
    const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
    const det = ux * hx + uy * hy + uz * hz;
    if (Math.abs(det) < 1e-12) return Infinity;
    if (this.seen && !(this.seen[i / 9] & (det > 0 ? 1 : 2))) return Infinity;
    const sx = o.x - ax, sy = o.y - ay, sz = o.z - az;
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) return Infinity;
    const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) return Infinity;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    return t >= 0 ? t : Infinity;
  }
}
