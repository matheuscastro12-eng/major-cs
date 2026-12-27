// Árvore de caixas (SAH em faixas) para o traçador de raios da GPU.

export interface Bvh {
  /** Oito números por nó: mínimo, filho esquerdo ou primeiro triângulo, máximo, quantos triângulos (0 = nó interno). */
  nodes: Float32Array;
  /** Ordem dos triângulos nas folhas. */
  order: Uint32Array;
  depth: number;
}

const BINS = 16;
const LEAF = 4;

/** `pos`: nove números por triângulo. */
export function buildBvh(pos: Float32Array): Bvh {
  const n = pos.length / 9;
  const lo = new Float32Array(n * 3);
  const hi = new Float32Array(n * 3);
  const mid = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [pos[t * 9 + k], pos[t * 9 + 3 + k], pos[t * 9 + 6 + k]];
      lo[t * 3 + k] = Math.min(a, b, c);
      hi[t * 3 + k] = Math.max(a, b, c);
      mid[t * 3 + k] = (lo[t * 3 + k] + hi[t * 3 + k]) / 2;
    }
  }
  const order = Uint32Array.from({ length: n }, (_, i) => i);
  const nodes = new Float32Array(Math.max(2, n * 2) * 8);
  const ints = new Uint32Array(nodes.buffer);
  let used = 1;
  let deepest = 0;
  const box = new Float32Array(6);
  const bound = (from: number, to: number) => {
    box.fill(Infinity, 0, 3);
    box.fill(-Infinity, 3, 6);
    for (let i = from; i < to; i++) {
      const t = order[i] * 3;
      for (let k = 0; k < 3; k++) {
        if (lo[t + k] < box[k]) box[k] = lo[t + k];
        if (hi[t + k] > box[k + 3]) box[k + 3] = hi[t + k];
      }
    }
  };
  const count = new Uint32Array(BINS);
  const binLo = new Float32Array(BINS * 3);
  const binHi = new Float32Array(BINS * 3);
  const half = (a: Float32Array | number[], b: Float32Array | number[]) => {
    const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    return x < 0 ? 0 : x * y + y * z + z * x;
  };
  const stack: [node: number, from: number, to: number, depth: number][] = [[0, 0, n, 1]];
  while (stack.length) {
    const [node, from, to, depth] = stack.pop()!;
    deepest = Math.max(deepest, depth);
    bound(from, to);
    const at = node * 8;
    nodes.set([box[0], box[1], box[2]], at);
    nodes.set([box[3], box[4], box[5]], at + 4);
    const size = to - from;
    let best = Infinity;
    let axis = -1;
    let split = 0;
    let [cl, cs] = [0, 0];
    if (size > LEAF) {
      for (let k = 0; k < 3; k++) {
        let [a, b] = [Infinity, -Infinity];
        for (let i = from; i < to; i++) {
          const c = mid[order[i] * 3 + k];
          if (c < a) a = c;
          if (c > b) b = c;
        }
        if (b - a < 1e-6) continue;
        count.fill(0);
        binLo.fill(Infinity);
        binHi.fill(-Infinity);
        const s = BINS / (b - a);
        for (let i = from; i < to; i++) {
          const t = order[i] * 3;
          const j = Math.min(BINS - 1, Math.floor((mid[t + k] - a) * s)) ;
          count[j]++;
          for (let q = 0; q < 3; q++) {
            if (lo[t + q] < binLo[j * 3 + q]) binLo[j * 3 + q] = lo[t + q];
            if (hi[t + q] > binHi[j * 3 + q]) binHi[j * 3 + q] = hi[t + q];
          }
        }
        const right = new Float32Array(BINS);
        const [ra, rb] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
        let rn = 0;
        for (let j = BINS - 1; j > 0; j--) {
          rn += count[j];
          for (let q = 0; q < 3; q++) {
            ra[q] = Math.min(ra[q], binLo[j * 3 + q]);
            rb[q] = Math.max(rb[q], binHi[j * 3 + q]);
          }
          right[j] = rn ? half(ra, rb) * rn : 0;
        }
        const [la, lb] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
        let ln = 0;
        for (let j = 0; j < BINS - 1; j++) {
          ln += count[j];
          for (let q = 0; q < 3; q++) {
            la[q] = Math.min(la[q], binLo[j * 3 + q]);
            lb[q] = Math.max(lb[q], binHi[j * 3 + q]);
          }
          if (!ln || ln === size) continue;
          const cost = half(la, lb) * ln + right[j + 1];
          if (cost < best) [best, axis, split, cl, cs] = [cost, k, j, a, s];
        }
      }
      if (axis >= 0 && best >= half([box[0], box[1], box[2]], [box[3], box[4], box[5]]) * size && size <= 12) axis = -1;
    }
    let cut = -1;
    if (axis >= 0) {
      let [i, j] = [from, to - 1];
      while (i <= j) {
        if (Math.min(BINS - 1, Math.floor((mid[order[i] * 3 + axis] - cl) * cs)) <= split) i++;
        else [order[i], order[j], j] = [order[j], order[i], j - 1];
      }
      cut = i;
    } else if (size > 12) {
      // Centros todos iguais: corta no meio, só para a folha não ficar enorme.
      cut = (from + to) >> 1;
    }
    if (cut <= from || cut >= to) {
      ints[at + 3] = from;
      ints[at + 7] = size;
      continue;
    }
    const left = used;
    used += 2;
    ints[at + 3] = left;
    ints[at + 7] = 0;
    stack.push([left + 1, cut, to, depth + 1], [left, from, cut, depth + 1]);
  }
  return { nodes: nodes.slice(0, used * 8), order, depth: deepest };
}
