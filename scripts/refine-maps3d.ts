/**
 * Endireita a malha dos mapas. A redução de triângulos de build-maps3d.py funde vértices por célula e entorta tudo:
 * parede ondulada, quina derretida, piso com bolhas. Aqui a malha é separada em planos e cada vértice vai para o
 * encontro dos planos que passam por ele. Folha solta que sobrou da redução é descartada.
 * Lê a malha que build-maps3d.py gera: para refazer, parta dela, e não da malha já corrigida.
 *
 * Rode com: node scripts/refine-maps3d.ts [de_train ...]
 * Caminhos, caixas sólidas e visão continuam os gravados a partir da malha de origem; collision.test.ts confere que batem.
 *
 * Saída em public/maps3d:
 *   <mapa>.bin        a mesma malha, com as posições corrigidas.
 *   <mapa>_shape.bin  uint32 planos, triângulos · float32[planos * 4] normal e área · uint16[triângulos] plano de cada
 *                     um (65535 = solto, desenhado com a normal dele).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MAP_IDS } from '../src/v3/data/maps.ts';
import type { MapId } from '../src/v3/types.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
/** Célula usada na redução de cada mapa, em unidades da cena: é o tamanho do erro a desfazer. */
const CELL: Record<MapId, number> = {
  de_mirage: 0.12, de_nuke: 0.1, de_dust2: 0.22, de_anubis: 0.4, de_ancient: 0.34, de_train: 0.52, de_inferno: 0.45,
};
const NONE = 65535;
const PASSES = 4;
/** Área, em células, abaixo da qual uma folha de borda solta é lixo da redução. */
const LASCA = 1.6;
/** O mesmo para o grupo de folhas pequenas ligadas entre si. */
const PATCH = 6;
/** Calombo colado num plano grande que é achatado. */
const BUMP = 11;
/** Pedaço solto no alto que é descartado. */
const FLOATING = 220;

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

interface Plane { n: V3; d: number; area: number }

function refine(mapId: MapId): void {
  const file = readFileSync(`${DIR}${mapId}.bin`);
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  const stored = new Float32Array(buffer, 8, nv * 3);
  const idx = new Uint32Array(buffer, 8 + nv * 20, nt * 3);
  const cell = CELL[mapId];

  // Vértices repetidos no mesmo lugar contam como um só.
  const slot = new Map<string, number>();
  const weld = new Uint32Array(nv);
  const points: number[] = [];
  for (let v = 0; v < nv; v++) {
    const key = `${Math.round(stored[v * 3] * 500)},${Math.round(stored[v * 3 + 1] * 500)},${Math.round(stored[v * 3 + 2] * 500)}`;
    let at = slot.get(key);
    if (at === undefined) slot.set(key, at = points.push(stored[v * 3], stored[v * 3 + 1], stored[v * 3 + 2]) / 3 - 1);
    weld[v] = at;
  }
  const origin = Float64Array.from(points);
  const pos = origin.slice();
  const tri = Uint32Array.from(idx, (v) => weld[v]);
  const at = (v: number): V3 => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];

  const fans: number[][] = Array.from({ length: pos.length / 3 }, () => []);
  for (let t = 0; t < nt; t++) for (const v of new Set([tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]])) fans[v].push(t);
  const edges = new Map<number, number[]>();
  const edge = (a: number, b: number) => Math.min(a, b) * fans.length + Math.max(a, b);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const key = edge(tri[t * 3 + k], tri[t * 3 + (k + 1) % 3]);
    const list = edges.get(key);
    if (list) list.push(t); else edges.set(key, [t]);
  }

  // Direções das paredes: a obra é feita em ângulo reto, com uma ou outra ala girada.
  const normals = new Float64Array(nt * 3);
  const areas = new Float64Array(nt);
  const measure = (only?: number[]) => {
    for (let i = 0; i < (only?.length ?? nt); i++) {
      const t = only ? only[i] : i;
      const [a, b, c] = [at(tri[t * 3]), at(tri[t * 3 + 1]), at(tri[t * 3 + 2])];
      const [u, w]: V3[] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]];
      const n: V3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...n);
      areas[t] = l / 2;
      for (let k = 0; k < 3; k++) normals[t * 3 + k] = n[k] / (l || 1);
    }
  };
  const normalOf = (t: number): V3 => [normals[t * 3], normals[t * 3 + 1], normals[t * 3 + 2]];

  let region = new Uint16Array(nt).fill(NONE);
  let planes: Plane[] = [];
  const straighten = (n: V3, area: number): V3 => {
    // Quase em pé, quase deitado ou quase no esquadro: é o que a redução entortou. Plano pequeno entorta mais.
    const slack = Math.min(0.36, Math.max(0.11, 0.6 * cell / Math.sqrt(area)));
    let [x, y, z] = n;
    if (Math.abs(y) > Math.sqrt(1 - slack * slack)) return [0, Math.sign(y), 0];
    if (Math.abs(y) < slack) y = 0;
    if (Math.abs(x) < slack) x = 0;
    if (Math.abs(z) < slack) z = 0;
    return unit([x, y, z]);
  };

  for (let pass = 0; pass < PASSES; pass++) {
    measure();
    region = new Uint16Array(nt).fill(NONE);
    planes = [];
    const order = Array.from({ length: nt }, (_, t) => t).sort((a, b) => areas[b] - areas[a]);
    const near = cell * [0.62, 0.5, 0.4, 0.35][pass];
    const cosine = [0.8, 0.84, 0.88, 0.9][pass];
    for (const seed of order) {
      if (region[seed] !== NONE || planes.length >= NONE - 1) continue;
      if (areas[seed] < cell * cell * 0.35) break;
      const id = planes.length;
      let n = straighten(normalOf(seed), areas[seed]);
      let d = (dot(n, at(tri[seed * 3])) + dot(n, at(tri[seed * 3 + 1])) + dot(n, at(tri[seed * 3 + 2]))) / 3;
      const members = [seed];
      region[seed] = id;
      const sum: V3 = [0, 0, 0];
      let [area, next] = [0, 8];
      for (let head = 0; head < members.length; head++) {
        const t = members[head];
        const face = normalOf(t);
        for (let k = 0; k < 3; k++) sum[k] += face[k] * areas[t];
        area += areas[t];
        for (let k = 0; k < 3; k++) for (const other of edges.get(edge(tri[t * 3 + k], tri[t * 3 + (k + 1) % 3])) ?? []) {
          if (region[other] !== NONE) continue;
          // Triângulo menor que a célula tem normal de ruído: vale a distância até o plano, com folga no ângulo.
          const tiny = areas[other] < cell * cell * 0.5;
          if (dot(normalOf(other), n) < (tiny ? cosine - 0.3 : cosine)) continue;
          if ([0, 1, 2].some((c) => Math.abs(dot(n, at(tri[other * 3 + c])) - d) > near)) continue;
          region[other] = id;
          members.push(other);
        }
        if (members.length >= next || head === members.length - 1) {
          next = members.length * 2;
          n = straighten(unit(sum), area);
          let [mass, weight] = [0, 0];
          for (const m of members) for (let c = 0; c < 3; c++) {
            mass += dot(n, at(tri[m * 3 + c])) * areas[m];
            weight += areas[m];
          }
          d = mass / weight;
        }
      }
      if (area < cell * cell * 0.8) {
        for (const m of members) region[m] = NONE;
        // Marca como visto para não virar semente de novo nesta passada.
        areas[seed] = Math.min(areas[seed], cell * cell * 0.34);
        continue;
      }
      planes.push({ n, d, area });
    }

    // Planos quase iguais (os dois lados de uma parede partida por uma porta) param na mesma linha.
    const lines = planes.map((_, i) => i).sort((a, b) => planes[b].area - planes[a].area);
    const kept: Plane[] = [];
    for (const i of lines) {
      const p = planes[i];
      const twin = p.area < 400 && kept.find((k) => dot(k.n, p.n) > 0.9995 && Math.abs(k.d - p.d) < cell * 0.3);
      if (twin) p.d = twin.d; else kept.push(p);
    }

    const target = pos.slice();
    for (let v = 0; v < fans.length; v++) {
      const weights = new Map<number, number>();
      for (const t of fans[v]) if (region[t] !== NONE) weights.set(region[t], (weights.get(region[t]) ?? 0) + Math.max(areas[t], 0.02));
      if (!weights.size) continue;
      const total = [...weights.values()].reduce((a, b) => a + b, 0);
      // Mínimos quadrados: perto de todos os planos do vértice, sem sair do lugar no que eles não decidem.
      const p = at(v);
      const m = [0.012, 0, 0, 0.012, 0, 0.012];
      const r: V3 = [0, 0, 0];
      for (const [id, w] of weights) {
        const { n, d } = planes[id];
        const s = Math.max(w / total, 0.12);
        const e = d - dot(n, p);
        m[0] += s * n[0] * n[0]; m[1] += s * n[0] * n[1]; m[2] += s * n[0] * n[2];
        m[3] += s * n[1] * n[1]; m[4] += s * n[1] * n[2]; m[5] += s * n[2] * n[2];
        for (let k = 0; k < 3; k++) r[k] += s * n[k] * e;
      }
      const c0 = m[3] * m[5] - m[4] * m[4], c1 = m[2] * m[4] - m[1] * m[5], c2 = m[1] * m[4] - m[2] * m[3];
      const det = m[0] * c0 + m[1] * c1 + m[2] * c2;
      const move: V3 = [
        (c0 * r[0] + c1 * r[1] + c2 * r[2]) / det,
        (c1 * r[0] + (m[0] * m[5] - m[2] * m[2]) * r[1] + (m[1] * m[2] - m[0] * m[4]) * r[2]) / det,
        (c2 * r[0] + (m[1] * m[2] - m[0] * m[4]) * r[1] + (m[0] * m[3] - m[1] * m[1]) * r[2]) / det,
      ];
      const to: V3 = [p[0] + move[0] - origin[v * 3], p[1] + move[1] - origin[v * 3 + 1], p[2] + move[2] - origin[v * 3 + 2]];
      const far = Math.min(1, cell * 1.05 / (Math.hypot(...to) || 1));
      for (let k = 0; k < 3; k++) target[v * 3 + k] = origin[v * 3 + k] + to[k] * far;
    }
    pos.set(target);
  }

  // Triângulo que o ajuste virou do avesso ou que ficou torto demais volta a ter normal própria.
  measure();
  const gone = new Uint8Array(nt);
  let [flat, all, moved] = [0, 0, 0];
  for (let t = 0; t < nt; t++) {
    all += areas[t];
    if (region[t] !== NONE && dot(normalOf(t), planes[region[t]].n) < 0.9) region[t] = NONE;
    if (region[t] !== NONE) flat += areas[t];
    if (areas[t] < 1e-6) gone[t] = 1;
  }
  // Lasca: folha pequena com borda solta, ou grupinho isolado delas. É resto de grade, mato e cano que a redução amassou.
  // Acima de onde se anda (tesoura de telhado, fio, toldo) a redução deixou cacos soltos.
  const nav = JSON.parse(readFileSync(`${DIR}${mapId}_nav.json`, 'utf8')) as { lanes: Record<string, number[][]> };
  const walked = Object.values(nav.lanes).flat();
  const reachOf = new Map<string, number>();
  const aloft = (t: number): boolean => {
    const [x, y, z] = at(tri[t * 3]);
    const key = `${Math.round(x / 3)},${Math.round(z / 3)}`;
    let top = reachOf.get(key);
    if (top === undefined) {
      const near = walked.filter((p) => Math.hypot(p[0] - x, p[2] - z) < 12);
      reachOf.set(key, top = Math.max(-99, ...near.map((p) => p[1])));
    }
    return y > top + 3.6;
  };
  const sizeOf = (t: number) => (region[t] === NONE ? areas[t] : planes[region[t]].area);
  /** Grupos de triângulos vizinhos que passam em `pick`, com a área somada. */
  const groups = (pick: (t: number) => boolean): { members: number[]; area: number }[] => {
    const seen = new Uint8Array(nt);
    const out: { members: number[]; area: number }[] = [];
    for (let t = 0; t < nt; t++) {
      if (seen[t] || gone[t] || !pick(t)) continue;
      const members = [t];
      seen[t] = 1;
      let area = 0;
      for (let head = 0; head < members.length; head++) {
        area += areas[members[head]];
        for (let k = 0; k < 3; k++) for (const o of edges.get(edge(tri[members[head] * 3 + k], tri[members[head] * 3 + (k + 1) % 3]))!) {
          if (seen[o] || gone[o] || !pick(o)) continue;
          seen[o] = 1;
          members.push(o);
        }
      }
      out.push({ members, area });
    }
    return out;
  };
  const unitArea = cell * cell;

  // Lasca: folha pequena com borda solta, ou grupinho isolado delas. É resto de grade, mato e cano que a redução amassou.
  const spare = (t: number) => sizeOf(t) < unitArea * PATCH && normals[t * 3 + 1] < 0.85;
  const cluster = new Float64Array(nt);
  for (const { members, area } of groups(spare)) for (const m of members) cluster[m] = area;
  for (let peeled = true; peeled;) {
    peeled = false;
    for (let t = 0; t < nt; t++) {
      if (gone[t] || !spare(t) || (sizeOf(t) > unitArea * LASCA && cluster[t] > unitArea * PATCH)) continue;
      const loose = [0, 1, 2].some((k) => edges.get(edge(tri[t * 3 + k], tri[t * 3 + (k + 1) % 3]))!.filter((o) => !gone[o]).length < 2);
      if (!loose) continue;
      gone[t] = 1;
      peeled = true;
    }
  }
  // Pedaço sem ligação com nada: caco em qualquer altura, ou placa solta acima de quem anda.
  for (const { members, area } of groups(() => true)) {
    if (area < unitArea * PATCH || (area < unitArea * FLOATING && members.every(aloft))) for (const m of members) gone[m] = 1;
  }

  // Calombo: grupinho fechado, sem borda, colado num piso ou parede grande. Encosta no plano e some, sem abrir furo.
  const bumpy = (t: number) => sizeOf(t) < unitArea * BUMP;
  for (const { members, area } of groups(bumpy)) {
    if (area > unitArea * BUMP) continue;
    const bases = new Map<number, number>();
    for (const m of members) for (let k = 0; k < 3; k++) for (const o of fans[tri[m * 3 + k]]) {
      if (!gone[o] && region[o] !== NONE && planes[region[o]].area > unitArea * 40) bases.set(region[o], (bases.get(region[o]) ?? 0) + 1);
    }
    const base = [...bases].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (base === undefined) continue;
    const { n, d } = planes[base];
    const inGroup = new Set(members);
    for (const v of new Set(members.flatMap((m) => [tri[m * 3], tri[m * 3 + 1], tri[m * 3 + 2]]))) {
      // Vértice que também segura outra coisa fica onde está.
      if (fans[v].some((t) => !gone[t] && !inGroup.has(t))) continue;
      const off = d - dot(n, at(v));
      if (Math.abs(off) < cell * 2.4) for (let k = 0; k < 3; k++) pos[v * 3 + k] += n[k] * off;
    }
    // O que ficou deitado no plano veste ele; o fundo do calombo, virado para dentro, sai.
    measure(members);
    for (const m of members) {
      const turn = dot(normalOf(m), n);
      if (turn > 0.95) region[m] = base;
      else if (turn < -0.95 && Math.abs(dot(n, at(tri[m * 3])) - d) < cell * 0.3) gone[m] = 1;
    }
  }
  const keep = Array.from({ length: nt }, (_, t) => t).filter((t) => !gone[t]);
  for (let v = 0; v < nv; v++) {
    const w = weld[v];
    moved = Math.max(moved, Math.hypot(pos[w * 3] - stored[v * 3], pos[w * 3 + 1] - stored[v * 3 + 1], pos[w * 3 + 2] - stored[v * 3 + 2]));
    for (let k = 0; k < 3; k++) stored[v * 3 + k] = pos[w * 3 + k];
  }
  const head = Buffer.from(buffer.slice(0, 8 + nv * 20));
  head.writeUInt32LE(keep.length, 4);
  writeFileSync(`${DIR}${mapId}.bin`, Buffer.concat([head, Buffer.from(Uint32Array.from(keep.flatMap((t) => [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]])).buffer)]));
  // Só entram na tabela os planos em uso.
  const used = [...new Set(keep.map((t) => region[t]))].filter((r) => r !== NONE);
  const rank = new Map(used.map((r, i) => [r, i]));
  const table = new Float32Array(used.flatMap((r) => [...planes[r].n, planes[r].area]));
  writeFileSync(`${DIR}${mapId}_shape.bin`, Buffer.concat([
    Buffer.from(new Uint32Array([used.length, keep.length]).buffer), Buffer.from(table.buffer),
    Buffer.from(Uint16Array.from(keep, (t) => rank.get(region[t]) ?? NONE).buffer),
  ]));
  console.log(`${mapId}: ${used.length} planos, ${(100 * flat / all).toFixed(1)}% da área plana, ${nt - keep.length} lascas fora, maior ajuste ${moved.toFixed(2)}`);
}

const wanted = process.argv.slice(2).filter((a) => a.startsWith('de_')) as MapId[];
// Duas voltas: a primeira tira o lixo que ainda puxava os planos vizinhos para fora do lugar.
for (const id of wanted.length ? wanted : MAP_IDS) for (let round = 0; round < 2; round++) refine(id);
