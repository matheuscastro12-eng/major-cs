// O que a malha de colisão de origem deixou no ar. A parede que acaba a um palmo ou a um metro do chão, com o nada atrás, desce até
// ele no mesmo plano, e por isso com a mesma pedra: por baixo dela se via o horizonte, e no bomb A da Ancient a casa flutuava. E o
// miolo de prédio (`roofs` do _nav.json) que passava da parede para o lado de quem joga recua para trás dela.
// Tudo em metros da engine. Sem three e sem DOM: serve ao script e ao teste.
import { RayTree } from '../../src/v3/engine/cs/rays.ts';
import { DEEP } from './walls.ts';
import type { Columns, Eye } from './walls.ts';

/** Um pedaço de parede: nove números por triângulo, e o triângulo da malha que ele continua. */
export interface Foot { tris: number[]; from: number }

/** Vão mais baixo que isto é rodapé. Mais alto é passagem, marquise ou viga. */
const LEAST = 0.15;
const MOST = 1.75;
/** Quanto de parede tem de haver acima do vão: tábua e viga não descem. */
const TALL = 0.8;
/** De quão longe se procura quem vê o vão, e o chão dele. */
const SIGHT = 6;
/** Até onde não pode haver onde pisar atrás: por baixo de carro e de andaime se passa de verdade. */
const BEHIND = 1.5;
/** Parede mais recuada que isto embaixo do vão não esconde o vão. */
const RECESS = 0.5;
/** Quanto a parede pode ser tombada: a dos túneis da Ancient abre para cima. */
const LEAN = 0.6;
/** O pé entra este tanto no chão. */
const SINK = 0.35;
const STEP = 0.1;
const EYE = 1.6;

/** As casas perto de um ponto. */
class Near {
  private readonly at = new Map<string, Eye[]>();
  constructor(cells: Eye[]) {
    for (const c of cells) {
      const key = `${Math.floor(c.x)},${Math.floor(c.z)}`;
      const list = this.at.get(key);
      if (list) list.push(c); else this.at.set(key, [c]);
    }
  }

  /** Da mais perto para a mais longe. */
  within(x: number, z: number, reach: number, keep: (c: Eye) => boolean): Eye[] {
    const out: [number, Eye][] = [];
    for (let a = Math.floor(x - reach); a <= x + reach; a++) for (let b = Math.floor(z - reach); b <= z + reach; b++) for (const c of this.at.get(`${a},${b}`) ?? []) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (d <= reach && keep(c)) out.push([d, c]);
    }
    return out.sort((p, q) => p[0] - q[0]).map(([, c]) => c);
  }
}

interface FeetInput {
  /** Nove números por triângulo. */
  tris: ArrayLike<number>;
  columns: Columns;
  /** O pé de toda casa andável, e o das casas em que se joga. */
  cells: Eye[];
  played: Eye[];
  /** Os olhos sorteados entre elas, e os pares que a engine já não vê. */
  eyes: Eye[];
  may?: (a: number, b: number) => boolean;
}

/** Os pés que faltam. Nenhum corta linha de tiro de dentro do mapa: aquele vão é passagem ou janela. */
export function feetOf({ tris, columns, cells, played, eyes, may = () => true }: FeetInput): Foot[] {
  const solid = new RayTree(tris);
  const [all, seers] = [new Near(cells), new Near(played)];
  const made: (Foot & { eye: Eye; mid: Eye })[] = [];
  for (let t = 0; t + 8 < tris.length; t += 9) {
    const p = [0, 3, 6].map((v): Eye => ({ x: tris[t + v], y: tris[t + v + 1], z: tris[t + v + 2] }));
    const [u, v] = [1, 2].map((k) => ({ x: p[k].x - p[0].x, y: p[k].y - p[0].y, z: p[k].z - p[0].z }));
    const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
    const flat = Math.hypot(n.x, n.z);
    if (flat < 1e-6 || Math.abs(n.y) / flat > LEAN) continue;
    const [nx, nz, lean] = [n.x / flat, n.z / flat, n.y / flat];
    const along = (q: Eye) => q.z * nx - q.x * nz;
    for (let e = 0; e < 3; e++) {
      const [a, b, c] = [p[e], p[(e + 1) % 3], p[(e + 2) % 3]];
      const [from, to] = [along(a), along(b)];
      const long = Math.abs(to - from);
      // Só a beirada de baixo: o triângulo fica acima dela.
      if (long < 0.05 || c.y <= a.y + ((b.y - a.y) * (along(c) - from)) / (to - from) + 0.01) continue;
      /** Um ponto da beirada, `y` acima dela no plano da parede e `off` para a frente. */
      const at = (f: number, y = 0, off = 0): [number, number, number] => {
        const out = off - lean * y;
        return [a.x + (b.x - a.x) * f + nx * out, a.y + (b.y - a.y) * f + y, a.z + (b.z - a.z) * f + nz * out];
      };
      const open = (f: number, y: number, front: number, back: number) => solid.clear(...at(f, y, front), ...at(f, y, back));
      const parts = Math.ceil(long / STEP);
      const judge = (f: number): { low: number; eye: Eye } | null => {
        if (!open(f, -0.01, 0.06, -0.06) || !open(f, -0.05, 0.06, -0.06) || open(f, 0.25, 0.1, -0.1) || open(f, TALL, 0.1, -0.1)) return null;
        const [x, y, z] = at(f);
        for (const side of [1, -1]) {
          const ahead = (q: Eye) => ((q.x - x) * nx + (q.z - z) * nz) * side;
          const eye = seers.within(x, z, SIGHT, (q) => ahead(q) > 0.15 && q.y > y - MOST && q.y < y - LEAST).slice(0, 12)
            .find((q) => solid.clear(q.x, q.y + EYE, q.z, ...at(f, -Math.min(0.15, (y - q.y) / 2), 0.06 * side)));
          if (!eye) continue;
          const gap = y - eye.y;
          if (!open(f, -gap / 2, 0.06 * side, -RECESS * side)) continue;
          if (all.within(x, z, BEHIND, (q) => ahead(q) < -0.1 && Math.abs(q.y - eye.y) < 0.7).length) continue;
          // Mureta no mesmo plano embaixo do vão: o pé para em cima dela.
          let low = eye.y - SINK;
          for (let h = 0.1; h < gap; h += 0.1) if (!open(f, -h, 0.04, -0.04)) {
            let [free, shut] = [h - 0.1, h];
            for (let turn = 0; turn < 5; turn++) { const half = (free + shut) / 2; if (open(f, -half, 0.04, -0.04)) free = half; else shut = half; }
            low = y - shut;
            break;
          }
          return { low, eye };
        }
        return null;
      };
      const found = Array.from({ length: parts }, (_, k) => judge((k + 0.5) / parts));
      for (let k = 0; k < parts;) {
        const first = found[k];
        if (!first) { k++; continue; }
        let last = k + 1;
        while (last < parts && found[last] && Math.abs(found[last]!.low - first.low) < 0.3) last++;
        // Uma amostra só, na ponta de uma aresta comprida, é o canto de um triângulo vizinho.
        if (last - k < 2 && parts > 2) { k = last; continue; }
        const low = Math.min(...found.slice(k, last).map((s) => s!.low));
        const [q, r] = [at(k / parts), at(last / parts)];
        const [q2, r2] = [at(k / parts, low - q[1]), at(last / parts, low - r[1])];
        const half = (k + last) / 2 / parts;
        const mid = at(half, (first.eye.y - at(half)[1]) / 2);
        // O mesmo sentido do triângulo de cima: a borda de baixo dele vai de a para b, e a de cima do pé, de b para a.
        made.push({
          tris: [...r, ...q, ...q2, ...r, ...q2, ...r2], from: t / 9, eye: first.eye,
          mid: { x: mid[0], y: mid[1], z: mid[2] },
        });
        k = last;
      }
    }
  }
  // Parede grossa tem duas faces no ar, e só desce a que se vê: o pé dela já tapa a outra.
  const feet = new RayTree(made.flatMap((f) => f.tris));
  const front = made.filter(({ eye, mid }) => {
    const [ey, long] = [eye.y + EYE, Math.hypot(eye.x - mid.x, eye.y + EYE - mid.y, eye.z - mid.z)];
    const f = 1 - 0.03 / long;
    return feet.clear(eye.x, ey, eye.z, eye.x + (mid.x - eye.x) * f, ey + (mid.y - ey) * f, eye.z + (mid.z - eye.z) * f);
  });
  const each = front.map((f) => new RayTree(f.tris));
  const shut = new Set<number>();
  // Vale de olho a olho. Com a perna na conta a casa do bomb A da Ancient continuava no ar: por baixo dela se via quem estava do outro lado.
  for (let a = 0; a < eyes.length; a++) for (let b = 0; b < a; b++) {
    const [p, q] = [eyes[a], eyes[b]];
    const line = [p.x, p.y, p.z, q.x, q.y, q.z] as const;
    if (feet.clear(...line) || !may(a, b) || !solid.clear(...line) || columns.depth(p, q) > DEEP) continue;
    each.forEach((foot, k) => { if (!foot.clear(...line)) shut.add(k); });
  }
  return front.filter((_, k) => !shut.has(k)).map(({ tris: tri, from }) => ({ tris: tri, from }));
}

/** Miolo de prédio visto de cima: um bloco de `deep` metros abaixo de `top`. */
export type Roof = [x0: number, z0: number, x1: number, z1: number, top: number];

const CUT = 0.25;
/** O _nav.json guarda três casas: sem esta folga, em `CUT`, o corte de ontem ganhava uma casa a cada volta. */
const SLIP = 0.02;
/** De quão longe se vê a sobra. */
const FAR = 14;
/** Pedaço menor que isto, em casas, não fica sozinho no ar. */
const CRUMB = 16;

/**
 * O bloco que passa da parede para o lado de quem joga fica no ar, por cima dele. Sai de cada bloco o que está à vista por baixo e
 * na altura da cabeça, mais uma casa em volta, para a borda ficar escondida atrás da parede. O bloco inteiro fica como estava.
 */
export function trimRoofs({ roofs, deep, tris, played }: { roofs: Roof[]; deep: number; tris: ArrayLike<number>; played: Eye[] }): Roof[] {
  const solid = new RayTree(tris);
  // Uma casa por metro basta para ver um telhado.
  const near = new Near([...new Map(played.map((c) => [`${Math.floor(c.x)},${Math.floor(c.z)},${Math.round(c.y)}`, c])).values()]);
  const known = new Map<string, boolean>();
  /** Quem joga vê esta coluna sem parede no meio? */
  const bare = (i: number, k: number, top: number): boolean => {
    const key = `${i},${k},${top}`;
    let is = known.get(key);
    if (is === undefined) {
      const [x, z, under] = [(i + 0.5) * CUT, (k + 0.5) * CUT, top - deep - 0.1];
      // A casa mais perto em cada um de doze rumos, e outra mais longe.
      const seats = new Map<number, Eye>();
      for (const c of near.within(x, z, FAR, (q) => q.y + EYE + 0.4 < under)) {
        const d = Math.hypot(c.x - x, c.z - z);
        const seat = Math.floor(((Math.atan2(c.z - z, c.x - x) / Math.PI + 1) / 2) * 12) + (d < 5 ? 0 : 12);
        if (!seats.has(seat)) seats.set(seat, c);
      }
      is = [...seats.values()].some((c) => solid.clear(c.x, c.y + EYE, c.z, x, under, z) && solid.clear(c.x, c.y + EYE, c.z, x, Math.min(under, c.y + 2), z));
      known.set(key, is);
    }
    return is;
  };
  const out: Roof[] = [];
  for (const roof of roofs) {
    const [x0, z0, x1, z1, top] = roof;
    const [i0, k0] = [x0, z0].map((v) => Math.floor(v / CUT + SLIP));
    const [i1, k1] = [x1, z1].map((v) => Math.ceil(v / CUT - SLIP));
    const [nx, nz] = [i1 - i0, k1 - k0];
    const kept = new Uint8Array(nx * nz).fill(1);
    for (let k = -1; k <= nz; k++) for (let i = -1; i <= nx; i++) {
      if (!bare(i0 + i, k0 + k, top)) continue;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (i + a >= 0 && k + b >= 0 && i + a < nx && k + b < nz) kept[i + a + nx * (k + b)] = 0;
    }
    if (kept.every(Boolean)) { out.push(roof); continue; }
    // Migalha solta sai junto.
    const seen = new Uint8Array(kept.length);
    for (let c = 0; c < kept.length; c++) {
      if (!kept[c] || seen[c]) continue;
      const part = [c];
      seen[c] = 1;
      for (let q = 0; q < part.length; q++) {
        const [i, k] = [part[q] % nx, Math.floor(part[q] / nx)];
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const o = i + a + nx * (k + b);
          if (i + a < 0 || i + a >= nx || k + b < 0 || k + b >= nz || !kept[o] || seen[o]) continue;
          seen[o] = 1;
          part.push(o);
        }
      }
      if (part.length < CRUMB) for (const o of part) kept[o] = 0;
    }
    // O que ficou, em retângulos: fileiras iguais uma embaixo da outra viram um só.
    let above: number[][] = [];
    const blocks: number[][] = [];
    for (let k = 0; k < nz; k++) {
      const rows: number[][] = [];
      for (let i = 0; i < nx; i++) {
        if (!kept[i + nx * k]) continue;
        const from = i;
        while (i + 1 < nx && kept[i + 1 + nx * k]) i++;
        const same = above.find((r) => r[0] === from && r[2] === i + 1);
        if (same) { same[3] = k + 1; rows.push(same); } else { const r = [from, k, i + 1, k + 1]; blocks.push(r); rows.push(r); }
      }
      above = rows;
    }
    for (const [a, b, c, d] of blocks) out.push([Math.max(x0, (i0 + a) * CUT), Math.max(z0, (k0 + b) * CUT), Math.min(x1, (i0 + c) * CUT), Math.min(z1, (k0 + d) * CUT), top]);
  }
  return out;
}
