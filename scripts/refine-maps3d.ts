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
/** Folha torta (fora do prumo e do esquadro do mapa) de borda solta: até esta área é caco encostado na parede. */
const CROOKED = 9;
/** Montinho inteiro de folhas tortas, mesmo colado na parede ou no piso, até esta área. */
const HEAP = 60;
/** O mesmo para a folha amassada, que mistura faces tortas com faces no esquadro. */
const CRUMPLED = 24;
/** Buraco que um montinho deixa ao sair é fechado até esta largura, em células. */
const SCAR = 5;
/** Vão entre dois pisos da mesma altura, em células, que ganha uma ponte. */
const BRIDGE = 1.6;
/** O mesmo quando não há nada embaixo do vão: buraco para o vazio nunca é da obra. */
const CHASM = 5;
/** Placa rente a um piso inteiro, até esta altura em células (e no máximo SKIM_TOP), é sobra: só a lateral preta dela aparece. */
const SKIM = 0.5;
const SKIM_TOP = 0.17;
/** Lasca torta até esta área, em células, encostada num plano de mais de SNAP_PLANE células, vai para ele. */
const SNAP_SIZE = 3;
const SNAP_PLANE = 8;
/** Até quanto ela pode estar torta, em radianos, e afastada do plano, em células. */
const SNAP_ANGLE = 0.7;
const SNAP_GAP = 0.35;
/** Meio-fio amassado (face de baixo torta, rente ao piso) desce até esta altura em células, no máximo SKIM_DEEP_TOP. */
const SKIM_DEEP = 0.6;
const SKIM_DEEP_TOP = 0.21;
/** Parte da área do meio-fio virada para baixo e torta a partir da qual ele conta como amassado. */
const CRUSHED = 0.15;
/** Meio-fio maior que isto, em unidades da cena ao quadrado, é obra: fica. */
const CRUSHED_AREA = 150;
/** Fenda mais estreita que isto, em células, é tapada. */
const SLIT = 1;
/** Fenda com mais lados que isto fica como está. */
const SLIT_SIDES = 48;
/** Cunha de batente: borda solta inclinada entre estes ângulos, em graus, com pelo menos JAMB_TALL de altura... */
const JAMB_TILT = [4, 20];
const JAMB_TALL = 1.2;
/** ...presa numa borda a no máximo JAMB_PLUMB graus do prumo, com a base a até JAMB_LEVEL graus de deitada e até JAMB_BASE células. */
const JAMB_PLUMB = 2;
const JAMB_LEVEL = 3;
const JAMB_BASE = 2;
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

function refine(mapId: MapId, last: boolean): void {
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

  // Direções de parede que o mapa usa de verdade, em fatias de 5 graus.
  const slices = new Float64Array(36);
  const slice = (n: V3) => Math.round((Math.atan2(n[2], n[0]) * 36) / Math.PI + 72) % 36;
  for (let t = 0; t < nt; t++) if (Math.abs(normals[t * 3 + 1]) < 0.15) slices[slice(normalOf(t))] += areas[t];
  const walls = slices.reduce((x, y) => x + y, 0);
  const crooked = (t: number): boolean => {
    const n = region[t] === NONE ? normalOf(t) : planes[region[t]].n;
    if (Math.abs(n[1]) > 0.93) return false;
    if (Math.abs(n[1]) > 0.15) return true;
    const k = slice(n);
    return slices[(k + 35) % 36] + slices[k] + slices[(k + 1) % 36] < walls * 0.03;
  };
  // Lasca: folha pequena com borda solta, ou grupinho isolado delas. É resto de grade, mato e cano que a redução amassou.
  const shard = (t: number) => sizeOf(t) < unitArea * CROOKED && crooked(t);
  const spare = (t: number) => shard(t) || (sizeOf(t) < unitArea * PATCH && normals[t * 3 + 1] < 0.85);
  const cluster = new Float64Array(nt);
  for (const { members, area } of groups(spare)) for (const m of members) cluster[m] = area;
  for (let peeled = true; peeled;) {
    peeled = false;
    for (let t = 0; t < nt; t++) {
      if (gone[t] || !spare(t) || (!shard(t) && sizeOf(t) > unitArea * LASCA && cluster[t] > unitArea * PATCH)) continue;
      const loose = [0, 1, 2].some((k) => edges.get(edge(tri[t * 3 + k], tri[t * 3 + (k + 1) % 3]))!.filter((o) => !gone[o]).length < 2);
      if (!loose) continue;
      gone[t] = 1;
      peeled = true;
    }
  }
  // Montinho torto inteiro: sai de uma vez, e a cicatriz é fechada junto com as fendas.
  const heaps = groups(shard).filter(({ area }) => area <= unitArea * HEAP).map(({ members }) => members);
  // Folha amassada: pedaços pequenos no esquadro presos em pedaços tortos. O conjunto inteiro é resto, e sai junto.
  const inHeap = new Set(heaps.flat());
  for (const { members, area } of groups((t) => sizeOf(t) < unitArea * CROOKED)) {
    if (area > unitArea * CRUMPLED || members.every((m) => inHeap.has(m))) continue;
    if (members.reduce((sum, m) => sum + (crooked(m) ? areas[m] : 0), 0) < area * 0.25) continue;
    for (let i = heaps.length - 1; i >= 0; i--) if (members.includes(heaps[i][0])) heaps.splice(i, 1);
    heaps.push(members);
  }
  const scar = new Set<number>();
  for (const m of heaps.flat()) {
    gone[m] = 1;
    for (let k = 0; k < 3; k++) scar.add(edge(tri[m * 3 + k], tri[m * 3 + (k + 1) % 3]));
  }
  // Pedaço sem ligação com nada: caco em qualquer altura, ou placa solta acima de quem anda.
  for (const { members, area } of groups(() => true)) {
    if (area < unitArea * PATCH || (area < unitArea * FLOATING && members.every(aloft))) for (const m of members) gone[m] = 1;
  }

  // Calombo: grupinho fechado, sem borda, colado num piso ou parede grande. Encosta no plano e some, sem abrir furo.
  const bumpy = (t: number) => sizeOf(t) < unitArea * BUMP;
  /** Cópias encostadas do que não dava para mover sem arrastar o vizinho. */
  const pressed: { spots: V3[]; like: number; region: number }[] = [];
  const flatten = (members: number[], press = false): void => {
    const bases = new Map<number, number>();
    for (const m of members) for (let k = 0; k < 3; k++) for (const o of fans[tri[m * 3 + k]]) {
      if (!gone[o] && region[o] !== NONE && planes[region[o]].area > unitArea * 40) bases.set(region[o], (bases.get(region[o]) ?? 0) + 1);
    }
    const base = [...bases].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (base === undefined) return;
    const { n, d } = planes[base];
    const inGroup = new Set(members);
    if (press) {
      const spots = members.map((m) => [0, 1, 2].map((k) => {
        const p = at(tri[m * 3 + k]);
        const off = d - dot(n, p);
        return { p: p.map((x, i) => x + n[i] * off) as V3, off: Math.abs(off) };
      }));
      if (spots.flat().some(({ off }) => off > cell * 2.4)) return;
      // Preso longe do plano a outra parede: ali ele faz a quina, e encostar abriria um furo.
      const joins = members.some((m, i) => [0, 1, 2].some((k) => Math.max(spots[i][k].off, spots[i][(k + 1) % 3].off) > cell * 0.5
        && edges.get(edge(tri[m * 3 + k], tri[m * 3 + (k + 1) % 3]))!.some((o) => !gone[o] && !inGroup.has(o) && normals[o * 3 + 1] < 0.8)));
      if (joins) return;
      const flat = spots.map((c) => c.map(({ p }) => p));
      if (n[1] > 0.6 && flat.some(buries)) return;
      members.forEach((m, i) => {
        gone[m] = 1;
        const [a, b, c] = flat[i];
        const [u, w] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
        const turn = n[0] * (u[1] * w[2] - u[2] * w[1]) + n[1] * (u[2] * w[0] - u[0] * w[2]) + n[2] * (u[0] * w[1] - u[1] * w[0]);
        if (Math.abs(turn) > 1e-3) pressed.push({ spots: turn > 0 ? [a, b, c] : [a, c, b], like: idx[m * 3], region: base });
      });
      return;
    }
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
  };
  for (const { members, area } of groups(bumpy)) if (area <= unitArea * BUMP) flatten(members);
  // Onde o boneco pisa, a cada palmo de corredor e um pouco para os lados.
  const soles = new Map<string, V3[]>();
  for (const lane of Object.values(nav.lanes)) for (let i = 1; i < lane.length; i++) {
    const [p, q] = [lane[i - 1], lane[i]];
    const count = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) / 0.25));
    for (let k = 0; k <= count; k++) for (const [ox, oz] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
      const [x, y, z] = [0, 1, 2].map((c) => p[c] + (q[c] - p[c]) * (k / count));
      const key = `${Math.floor(x + ox)},${Math.floor(z + oz)}`;
      const list = soles.get(key);
      if (list) list.push([x + ox, y, z + oz]); else soles.set(key, [[x + ox, y, z + oz]]);
    }
  }
  /** Face deitada por cima do caminho: engoliria os pés de quem passa. */
  const buries = (spots: V3[]): boolean => {
    const [a, b, c] = spots;
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(det) < 1e-6) return false;
    const [xs, zs] = [0, 2].map((k) => spots.map((p) => Math.floor(p[k])));
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let z = Math.min(...zs); z <= Math.max(...zs); z++) {
      for (const p of soles.get(`${x},${z}`) ?? []) {
        const u = ((b[2] - c[2]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[2] - c[2])) / det;
        const w = ((c[2] - a[2]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[2] - c[2])) / det;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const over = u * a[1] + w * b[1] + (1 - u - w) * c[1] - p[1];
        if (over > 0.1 && over < 1.5) return true;
      }
    }
    return false;
  };
  /** Tapa as fendas: laço estreito de bordas soltas entre faces que olham para o mesmo lado. */
  function closeSlits(alive: number[], closed: Set<number>): { v: number[]; region: number }[] {
    const count = new Map<number, number>();
    const owner = new Map<number, { t: number; a: number; b: number }>();
    const way = (a: number, b: number) => a * fans.length + b;
    for (const t of alive) for (let k = 0; k < 3; k++) {
      const [a, b] = [tri[t * 3 + k], tri[t * 3 + (k + 1) % 3]];
      if (a === b) continue;
      count.set(way(a, b), (count.get(way(a, b)) ?? 0) + 1);
      owner.set(way(a, b), { t, a: idx[t * 3 + k], b: idx[t * 3 + (k + 1) % 3] });
    }
    // A borda da fenda corre no sentido contrário ao da face vizinha.
    const ways = new Map<number, number[]>();
    for (const [key, n] of count) {
      const [a, b] = [Math.floor(key / fans.length), key % fans.length];
      if ((count.get(way(b, a)) ?? 0) >= n) continue;
      const list = ways.get(b);
      if (list) list.push(a); else ways.set(b, [a]);
    }
    const used = new Set<number>();
    const out: { v: number[]; region: number }[] = [];
    const cross = (a: V3, b: V3, c: V3): V3 => {
      const [u, w]: V3[] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]];
      return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    };
    for (const [start, firsts] of ways) for (const first of firsts) {
      if (used.has(way(start, first))) continue;
      let loop = [start];
      let next: number | undefined = first;
      while (next !== undefined && loop.length <= SLIT_SIDES) {
        const back = loop.indexOf(next);
        if (back >= 0) { loop = loop.slice(back); break; }
        const from: number = next;
        loop.push(from);
        next = ways.get(from)?.find((to) => !used.has(way(from, to)));
      }
      if (next === undefined || loop.length > SLIT_SIDES || loop.length < 3) continue;
      const size = loop.length;
      const sides = loop.map((v, i) => owner.get(way(loop[(i + 1) % size], v)));
      loop.forEach((v, i) => used.add(way(v, loop[(i + 1) % size])));
      if (sides.some((side) => !side)) continue;
      const spot = loop.map(at);
      // Triangulação de menor área: não depende de achar o plano da fenda.
      const cost = Array.from({ length: size }, () => new Float64Array(size));
      const split = Array.from({ length: size }, () => new Int32Array(size));
      for (let span = 2; span < size; span++) for (let i = 0; i + span < size; i++) {
        const j = i + span;
        cost[i][j] = Infinity;
        for (let k = i + 1; k < j; k++) {
          const c = cost[i][k] + cost[k][j] + Math.hypot(...cross(spot[i], spot[k], spot[j])) / 2;
          if (c < cost[i][j]) [cost[i][j], split[i][j]] = [c, k];
        }
      }
      const around = spot.reduce((sum, p, i) => sum + Math.hypot(...p.map((x, k) => x - spot[(i + 1) % size][k])), 0);
      const healed = loop.filter((v, i) => scar.has(edge(v, loop[(i + 1) % size]))).length > size / 2;
      if ((2 * cost[0][size - 1]) / around > cell * (healed ? SCAR : SLIT)) continue;
      const found: { v: number[]; n: V3 }[] = [];
      const cuts: number[][] = [];
      const cut = (i: number, j: number): void => {
        if (j - i < 2) return;
        const k = split[i][j];
        const n = cross(spot[i], spot[k], spot[j]);
        cuts.push([i, k, j]);
        // O vértice de cada canto vem da face vizinha, com a posição já corrigida.
        if (Math.hypot(...n) > 1e-7) found.push({ v: [i, k, j].map((c) => sides[c]!.b), n: unit(n) });
        cut(i, k);
        cut(k, j);
      };
      cut(0, size - 1);
      // Contorno de placa solta também é um laço, só que virado para o avesso dela.
      const facing: V3 = [0, 0, 0];
      for (const side of sides) for (let k = 0; k < 3; k++) facing[k] += normals[side!.t * 3 + k];
      const whole: V3 = [0, 0, 0];
      for (const f of found) for (let k = 0; k < 3; k++) whole[k] += f.n[k];
      if (dot(facing, whole) <= 0) continue;
      if (cuts.some((c) => buries(c.map((i) => spot[i])))) continue;
      loop.forEach((v, i) => closed.add(edge(v, loop[(i + 1) % size])));
      for (const { v, n } of found) {
        const wear = sides.map((side) => region[side!.t]).filter((r) => r !== NONE).sort((x, y) => dot(planes[y].n, n) - dot(planes[x].n, n))[0];
        out.push({ v, region: wear !== undefined && dot(planes[wear].n, n) > 0.9 ? wear : NONE });
      }
    }
    return out;
  }

  /** Vão reto entre dois pisos vizinhos, que não chega a ser um laço: cada borda solta ganha uma tira até o outro lado. */
  function bridgeFloors(alive: number[]): { spots: V3[]; like: number; region: number }[] {
    const floors = alive.filter((t) => normals[t * 3 + 1] > 0.9);
    const size = 1.5;
    const grid = new Map<string, number[]>();
    for (const t of floors) {
      const [a, b, c] = [0, 1, 2].map((k) => at(tri[t * 3 + k]));
      for (let x = Math.floor(Math.min(a[0], b[0], c[0]) / size); x <= Math.floor(Math.max(a[0], b[0], c[0]) / size); x++) {
        for (let z = Math.floor(Math.min(a[2], b[2], c[2]) / size); z <= Math.floor(Math.max(a[2], b[2], c[2]) / size); z++) {
          const list = grid.get(`${x},${z}`);
          if (list) list.push(t); else grid.set(`${x},${z}`, [t]);
        }
      }
    }
    /** Altura do piso neste ponto, se houver um perto de `y`. */
    const floorAt = (x: number, y: number, z: number, below = cell * 0.7): number | null => {
      for (const t of grid.get(`${Math.floor(x / size)},${Math.floor(z / size)}`) ?? []) {
        const [a, b, c] = [0, 1, 2].map((k) => at(tri[t * 3 + k]));
        const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(det) < 1e-9) continue;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
        const w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const h = u * a[1] + w * b[1] + (1 - u - w) * c[1];
        if (h - y < cell * 0.7 && y - h < below) return h;
      }
      return null;
    };
    const out: { spots: V3[]; like: number; region: number }[] = [];
    const holds = new Set(alive);
    for (const t of floors) for (let k = 0; k < 3; k++) {
      const [va, vb] = [tri[t * 3 + k], tri[t * 3 + (k + 1) % 3]];
      // Vizinho em pé (degrau, sarjeta) conta como borda: a tira passa por cima.
      if (va === vb || edges.get(edge(va, vb))!.some((o) => o !== t && holds.has(o) && normals[o * 3 + 1] > 0.5)) continue;
      const [a, b] = [at(va), at(vb)];
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (length < cell * 0.2) continue;
      // Para fora do triângulo, no plano do chão.
      const out2 = [-(b[2] - a[2]) / length, (b[0] - a[0]) / length];
      const c = at(tri[t * 3 + (k + 2) % 3]);
      const side = Math.sign(out2[0] * (a[0] - c[0]) + out2[1] * (a[2] - c[2]));
      const [ox, oz] = [out2[0] * side, out2[1] * side];
      const parts = Math.max(1, Math.round(length / (cell * 1.5)));
      const reach = (p: V3): V3 | null => {
        if (floorAt(p[0] + ox * cell * 0.06, p[1], p[2] + oz * cell * 0.06) !== null) return null;
        for (let d = 0.15; d <= CHASM; d += 0.12) {
          const h = floorAt(p[0] + ox * cell * d, p[1], p[2] + oz * cell * d);
          if (h === null && d > BRIDGE && floorAt(p[0] + ox * cell * d, p[1], p[2] + oz * cell * d, Infinity) !== null) return null;
          if (h !== null) return [p[0] + ox * cell * (d + 0.1), h, p[2] + oz * cell * (d + 0.1)];
        }
        return null;
      };
      for (let i = 0; i < parts; i++) {
        const along = (f: number): V3 => [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * f) as V3;
        const [p, q] = [along(i / parts), along((i + 1) / parts)];
        // Um fio abaixo dos pisos: onde encosta neles, não briga pelo mesmo plano.
        const [far1, far2] = [reach(along((i + 0.08) / parts)), reach(along((i + 0.92) / parts))];
        if (!far1 || !far2) continue;
        const sink = (v: V3): V3 => [v[0], v[1] - 0.012, v[2]];
        const quad = [sink(p), sink(q), sink(far2), sink(far1)];
        const up = (quad[1][2] - quad[0][2]) * (quad[2][0] - quad[0][0]) - (quad[1][0] - quad[0][0]) * (quad[2][2] - quad[0][2]) > 0;
        out.push({ spots: up ? quad : [quad[0], quad[3], quad[2], quad[1]], like: idx[t * 3 + k], region: region[t] });
      }
    }
    return out;
  }

  /** Lasca torta colada numa parede ou num piso grande vai para o plano dele: a luz deixava ela acesa, solta da parede. */
  function snapSlivers(): void {
    measure();
    const big = unitArea * SNAP_PLANE;
    const axis = (n: V3) => Math.max(...n.map(Math.abs));
    const moved = new Set<number>();
    for (const t of standing()) {
      const n = normalOf(t);
      if (axis(n) > 0.97 || areas[t] > unitArea * SNAP_SIZE || (region[t] !== NONE && planes[region[t]].area > big)) continue;
      let [best, fit] = [-1, Math.cos(SNAP_ANGLE)];
      for (let k = 0; k < 3; k++) for (const o of edges.get(edge(tri[t * 3 + k], tri[t * 3 + (k + 1) % 3]))!) {
        if (o === t || gone[o] || region[o] === NONE) continue;
        const plane = planes[region[o]];
        if (plane.area < big || axis(plane.n) < 0.99 || dot(plane.n, n) <= fit) continue;
        [best, fit] = [region[o], dot(plane.n, n)];
      }
      if (best < 0) continue;
      const plane = planes[best];
      const vs = [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]];
      const off = vs.map((v) => dot(plane.n, at(v)) - plane.d);
      if (off.some((x) => Math.abs(x) > cell * SNAP_GAP)) continue;
      // Só anda o canto que não entorta outro plano grande: cada um em volta é este mesmo ou fica de lado.
      const free = (v: number) => fans[v].every((u) => u === t || gone[u] || region[u] === NONE || planes[region[u]].area < big || region[u] === best || Math.abs(dot(planes[region[u]].n, plane.n)) < 0.05);
      if (!vs.every((v, i) => Math.abs(off[i]) < 1e-4 || free(v))) continue;
      vs.forEach((v, i) => {
        for (let k = 0; k < 3; k++) pos[v * 3 + k] -= off[i] * plane.n[k];
        moved.add(v);
      });
      region[t] = best;
    }
    const touched = [...new Set([...moved].flatMap((v) => fans[v]))];
    measure(touched);
    for (const u of touched) if (region[u] !== NONE && dot(normalOf(u), planes[region[u]].n) < 0.98) region[u] = NONE;
    console.log(`  ${mapId}: ${moved.size} cantos de lasca no plano`);
  }

  /** Cunha de batente: lasca de parede que a redução deixou entrando no vão da porta, com a borda solta inclinada. Sai, e o batente fica no prumo. */
  function squareJambs(): void {
    measure();
    const lean = (p: V3, q: V3) => (Math.atan2(Math.hypot(p[0] - q[0], p[2] - q[2]), Math.abs(p[1] - q[1])) * 180) / Math.PI;
    const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    const cross = (u: V3, w: V3): V3 => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    /** Ponto no mesmo plano da face e dentro dela. */
    const over = (u: number, p: V3): boolean => {
      const [a, b, c] = corners(u);
      const n = normalOf(u);
      if (Math.abs(dot(n, sub(p, a))) > cell * 0.1) return false;
      return [[a, b], [b, c], [c, a]].every(([x, y]) => dot(n, cross(sub(y, x), sub(p, x))) > -1e-6);
    };
    let cut = 0;
    for (const t of standing()) {
      const n = normalOf(t);
      if (Math.abs(n[1]) > 0.05) continue;
      for (let k = 0; k < 3; k++) {
        const [a, b, o] = [0, 1, 2].map((j) => tri[t * 3 + (k + j) % 3]);
        if (edges.get(edge(a, b))!.some((u) => u !== t && !gone[u])) continue;
        const [top, bottom] = pos[a * 3 + 1] > pos[b * 3 + 1] ? [a, b] : [b, a];
        const [p, q, r] = [at(top), at(bottom), at(o)];
        const tilt = lean(p, q);
        if (Math.hypot(...sub(p, q)) < JAMB_TALL || tilt < JAMB_TILT[0] || tilt > JAMB_TILT[1]) continue;
        if (lean(p, r) > JAMB_PLUMB || Math.abs(lean(r, q) - 90) > JAMB_LEVEL || Math.hypot(...sub(r, q)) > cell * JAMB_BASE) continue;
        // A parede continua do outro lado do prumo.
        if (!edges.get(edge(top, o))!.some((u) => u !== t && !gone[u] && dot(normalOf(u), n) > 0.95)) continue;
        // Do lado de fora da borda inclinada não há outra face no mesmo plano: era sobra no vão, não emenda.
        const away = unit(cross(n, sub(p, q)));
        const out = dot(away, sub(r, q)) > 0 ? -0.05 : 0.05;
        const probes = [0.25, 0.5, 0.75].map((f) => [0, 1, 2].map((i) => q[i] + (p[i] - q[i]) * f + away[i] * out) as V3);
        let seam = false;
        for (const s of probes) span([s], (key) => {
          for (const u of near.get(key) ?? []) if (!seam && u !== t && !gone[u] && Math.abs(dot(normalOf(u), n)) > 0.95 && over(u, s)) seam = true;
        });
        if (seam) continue;
        gone[t] = 1;
        cut++;
        break;
      }
    }
    console.log(`  ${mapId}: ${cut} cunhas de batente fora`);
  }

  function skim(): void {
    measure();
    const floors = standing().filter((t) => normals[t * 3 + 1] > 0.98).map((t) => corners(t));
    const size = 1.5;
    const grid = new Map<string, V3[][]>();
    for (const spots of floors) {
      const [lo, hi] = [Math.min, Math.max].map((pick) => [0, 2].map((k) => Math.floor(pick(...spots.map((p) => p[k])) / size)));
      for (let x = lo[0]; x <= hi[0]; x++) for (let z = lo[1]; z <= hi[1]; z++) {
        const list = grid.get(`${x},${z}`);
        if (list) list.push(spots); else grid.set(`${x},${z}`, [spots]);
      }
    }
    const top = Math.min(SKIM_TOP, cell * SKIM);
    /** Altura do piso a uma distância entre `lo` e `hi` abaixo do ponto (negativa: acima), ou nada. */
    const floorAt = ([x, y, z]: V3, lo: number, hi: number): number | null => {
      for (const [a, b, c] of grid.get(`${Math.floor(x / size)},${Math.floor(z / size)}`) ?? []) {
        const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(det) < 1e-9) continue;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
        const w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
        if (u < 0 || w < 0 || u + w > 1) continue;
        const h = u * a[1] + w * b[1] + (1 - u - w) * c[1];
        if (y - h > lo && y - h < hi) return h;
      }
      return null;
    };
    const under = (p: V3, hi = top): number | null => floorAt(p, 0.004, hi);
    // O piso tem de continuar em volta: no degrau de escada ele acaba no espelho, e a escada fica como está.
    const rests = ([x, y, z]: V3, hi = top): boolean => [[-1, 0], [1, 0], [0, -1], [0, 1]].every(([dx, dz]) => under([x + dx * 0.05, y, z + dz * 0.05], hi) !== null);
    // Meio-fio baixo com a face de baixo torta é caixote que a redução esmagou contra o piso: some no piso, um pouco mais alto que a placa.
    // Trilho e dormente são caixas no esquadro e ficam.
    const deep = Math.min(SKIM_DEEP_TOP, cell * SKIM_DEEP);
    const parent = new Map<number, number>();
    const find = (v: number): number => {
      let root = v;
      while (parent.get(root) !== root) root = parent.get(root)!;
      parent.set(v, root);
      return root;
    };
    const low: number[] = [];
    for (const t of standing()) {
      const vs = [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]];
      // Cantos puxados para dentro: o canto em cima da borda do piso não acha piso nenhum.
      const spots = corners(t);
      const mid = [0, 1, 2].map((k) => (spots[0][k] + spots[1][k] + spots[2][k]) / 3);
      if (!spots.every((p) => floorAt(p.map((x, k) => x + (mid[k] - x) * 0.3) as V3, -deep, deep) !== null)) continue;
      // O próprio piso não entra.
      if (normals[t * 3 + 1] > 0.98 && !vs.some((v) => under(at(v), deep) !== null)) continue;
      low.push(t);
      for (const v of vs) if (!parent.has(v)) parent.set(v, v);
      for (const v of vs.slice(1)) parent.set(find(v), find(vs[0]));
    }
    const sums = new Map<number, { all: number; bent: number }>();
    for (const t of low) {
      const root = find(tri[t * 3]);
      const sum = sums.get(root) ?? { all: 0, bent: 0 };
      sum.all += areas[t];
      if (normals[t * 3 + 1] < -0.2 && normals[t * 3 + 1] > -0.98) sum.bent += areas[t];
      sums.set(root, sum);
    }
    const crushed = new Set([...sums].filter(([, sum]) => sum.bent > sum.all * CRUSHED && sum.all < CRUSHED_AREA).map(([root]) => root));
    const sunk: number[] = [];
    for (const v of parent.keys()) {
      if (!crushed.has(find(v))) continue;
      const h = under(at(v), deep);
      if (h !== null && rests(at(v), deep)) {
        pos[v * 3 + 1] = h + 0.006;
        sunk.push(v);
      }
    }
    // O canto da placa que passa da borda do piso não sai: desce até ele.
    const used = new Set(standing().flatMap((t) => [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]]));
    const lower = [...used].flatMap((v) => { const h = under(at(v)); return h !== null && rests(at(v)) ? [[v, h + 0.006]] : []; });
    for (const [v, h] of lower) pos[v * 3 + 1] = h;
    // A face que inclinou junto deixa o plano antigo e passa a ser desenhada com a normal dela.
    const tilted = [...new Set([...lower.map(([v]) => v), ...sunk].flatMap((v) => fans[v]))];
    measure(tilted);
    for (const t of tilted) if (region[t] !== NONE && dot(normalOf(t), planes[region[t]].n) < 0.98) region[t] = NONE;
    const out: number[] = [];
    for (const t of standing()) {
      const spots = corners(t);
      const probes = [[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8], [5, 5, 1], [1, 5, 5], [5, 1, 5]].map((f) => [0, 1, 2]
        .map((k) => (spots[0][k] * f[0] + spots[1][k] * f[1] + spots[2][k] * f[2]) / (f[0] + f[1] + f[2])) as V3);
      if (probes.every((p) => rests(p))) out.push(t);
    }
    for (const t of out) gone[t] = 1;
  }

  const standing = () => Array.from({ length: nt }, (_, t) => t).filter((t) => !gone[t]);
  // Atrás do montinho há parede e piso inteiros? Então ele estava só encostado, e sair não abre furo nenhum.
  const chunk = 1.5;
  const near = new Map<string, number[]>();
  const span = (points: V3[], visit: (key: string) => void) => {
    const [lo, hi] = [Math.min, Math.max].map((pick) => [0, 1, 2].map((k) => Math.floor(pick(...points.map((p) => p[k])) / chunk)));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) visit(`${x},${y},${z}`);
  };
  const corners = (t: number) => [0, 1, 2].map((k) => at(tri[t * 3 + k]));
  for (let t = 0; t < nt; t++) if (!gone[t]) span(corners(t), (key) => { const list = near.get(key); if (list) list.push(t); else near.set(key, [t]); });
  /** De frente para quem olha, a até `reach` do ponto. */
  const covered = (from: V3, dir: V3, reach: number): boolean => {
    let hit = false;
    span([from, from.map((x, k) => x + dir[k] * reach) as V3], (key) => {
      for (const t of hit ? [] : near.get(key) ?? []) {
        const n = normalOf(t);
        const facing = dot(n, dir);
        if (facing > -0.05) continue;
        const [a, b, c] = corners(t);
        const d = (dot(n, a) - dot(n, from)) / facing;
        if (d < -cell * 0.3 || d > reach) continue;
        const p = from.map((x, k) => x + dir[k] * d) as V3;
        if ([[a, b], [b, c], [c, a]].every(([u, v]) => dot(n, [
          (v[1] - u[1]) * (p[2] - u[2]) - (v[2] - u[2]) * (p[1] - u[1]), (v[2] - u[2]) * (p[0] - u[0]) - (v[0] - u[0]) * (p[2] - u[2]),
          (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]),
        ]) > -1e-6)) { hit = true; break; }
      }
    });
    return hit;
  };
  const leaning = (members: number[]): boolean => {
    let [ok, whole] = [0, 0];
    for (const m of members) {
      const spots = corners(m);
      const mid = [0, 1, 2].map((k) => (spots[0][k] + spots[1][k] + spots[2][k]) / 3) as V3;
      const n = normalOf(m);
      whole += areas[m];
      if ([0, 0.7].every((drop) => covered(mid, unit([-n[0], -n[1] - drop, -n[2]]), cell * 7))) ok += areas[m];
    }
    return ok > whole * 0.9;
  };
  // Montinho cuja cicatriz não fecha volta para o lugar: caco incomoda menos que furo. O que volta pode abrir a do vizinho.
  const kept: number[][] = [];
  for (let waiting = heaps.filter((members) => !leaning(members)), again = true; again;) {
    const closed = new Set<number>();
    closeSlits(standing(), closed);
    const [stay, back]: number[][][] = [[], []];
    for (const members of waiting) {
      let [open, rim] = [0, 0];
      for (const m of members) for (let k = 0; k < 3; k++) {
        const [a, b] = [tri[m * 3 + k], tri[m * 3 + (k + 1) % 3]];
        const left = edges.get(edge(a, b))!.filter((t) => !gone[t]).length;
        if (left !== 1) continue;
        const length = Math.hypot(...at(a).map((x, i) => x - at(b)[i]));
        rim += length;
        if (!closed.has(edge(a, b))) open += length;
      }
      (open > Math.max(cell * 0.5, rim * 0.1) ? back : stay).push(members);
    }
    for (const m of back.flat()) gone[m] = 0;
    kept.push(...back);
    again = back.length > 0;
    waiting = stay;
  }
  // O que precisou ficar encosta na parede ou no piso em que está preso.
  for (const members of kept) if (members.reduce((sum, m) => sum + areas[m], 0) < unitArea * BUMP) flatten(members, true);
  if (last) {
    snapSlivers();
    skim();
    squareJambs();
  }
  const keep = standing();
  const patches = closeSlits(keep, new Set());
  // Na segunda volta, com tudo no lugar.
  const bridges = last ? bridgeFloors(keep) : [];
  for (let v = 0; v < nv; v++) {
    const w = weld[v];
    moved = Math.max(moved, Math.hypot(pos[w * 3] - stored[v * 3], pos[w * 3 + 1] - stored[v * 3 + 1], pos[w * 3 + 2] - stored[v * 3 + 2]));
    for (let k = 0; k < 3; k++) stored[v * 3 + k] = pos[w * 3 + k];
  }
  const faces = [...keep.map((t) => [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]]), ...patches.map((p) => p.v),
    ...bridges.flatMap((_, i) => [[0, 1, 2], [0, 2, 3]].map((c) => c.map((k) => nv + i * 4 + k))), ...pressed.map((_, i) => [0, 1, 2].map((k) => nv + bridges.length * 4 + i * 3 + k))];
  const wears = [...keep.map((t) => region[t]), ...patches.map((p) => p.region), ...bridges.flatMap((p) => [p.region, p.region]), ...pressed.map((p) => p.region)];
  const extra = Buffer.from(buffer, 8 + nv * 12, nv * 8);
  const head = Buffer.concat([
    Buffer.from(new Uint32Array([nv + bridges.length * 4 + pressed.length * 3, faces.length]).buffer), Buffer.from(buffer, 8, nv * 12),
    Buffer.from(Float32Array.from([...bridges, ...pressed].flatMap((p) => p.spots.flat())).buffer), extra,
    ...[...bridges, ...pressed].flatMap(({ like, spots }) => Array.from({ length: spots.length }, () => extra.subarray(like * 8, like * 8 + 8))),
  ]);
  writeFileSync(`${DIR}${mapId}.bin`, Buffer.concat([head, Buffer.from(Uint32Array.from(faces.flat()).buffer)]));
  // Só entram na tabela os planos em uso.
  const used = [...new Set(wears)].filter((r) => r !== NONE);
  const rank = new Map(used.map((r, i) => [r, i]));
  const table = new Float32Array(used.flatMap((r) => [...planes[r].n, planes[r].area]));
  writeFileSync(`${DIR}${mapId}_shape.bin`, Buffer.concat([
    Buffer.from(new Uint32Array([used.length, faces.length]).buffer), Buffer.from(table.buffer),
    Buffer.from(Uint16Array.from(wears, (r) => rank.get(r) ?? NONE).buffer),
  ]));
  console.log(`${mapId}: ${used.length} planos, ${(100 * flat / all).toFixed(1)}% da área plana, ${nt - keep.length} lascas fora, ${patches.length} triângulos tapando fendas, ${bridges.length} pontes, ${pressed.length} encostados, maior ajuste ${moved.toFixed(2)}`);
}

const wanted = process.argv.slice(2).filter((a) => a.startsWith('de_')) as MapId[];
// Duas voltas: a primeira tira o lixo que ainda puxava os planos vizinhos para fora do lugar.
for (const id of wanted.length ? wanted : MAP_IDS) for (const last of [false, true]) refine(id, last);
