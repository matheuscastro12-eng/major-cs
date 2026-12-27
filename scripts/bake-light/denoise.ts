// Tira o granulado da luz assada. Cada retalho é uma face plana, então os vizinhos dele olham para o mesmo lado: basta
// respeitar as sombras de verdade. A régua é a variância medida pelo próprio traçador: diferença maior que o ruído fica.

export interface NoisyLight {
  /** Luz por texel, RGB. */
  rgb: Float32Array;
  /** Variância da média da luminância em cada texel. */
  noise: Float32Array;
  /** 0 = fora de retalho; quem tem o mesmo número é vizinho. */
  chart: Uint32Array;
  good: Uint8Array;
  width: number;
  height: number;
}

const TAP = [1 / 16, 1 / 4, 3 / 8, 1 / 4, 1 / 16];
/** Quantos desvios de ruído ainda contam como a mesma luz. */
const SAME = 3.2;

/** À-trous guiado por variância: passadas de 5x5 com o passo dobrando. Escreve em `rgb`. */
export function denoise({ rgb, noise, chart, good, width: W, height: H }: NoisyLight, turns = 4): void {
  let from = rgb.slice();
  let to = rgb;
  let level = noise;
  const lum = new Float32Array(W * H);
  const loose = new Float32Array(W * H);
  for (let turn = 0; turn < turns; turn++) {
    const step = 1 << turn;
    for (let i = 0; i < W * H; i++) lum[i] = from[i * 3] * 0.2126 + from[i * 3 + 1] * 0.7152 + from[i * 3 + 2] * 0.0722;
    // O desvio de um texel sozinho, medido em poucas amostras, engana: vale o da vizinhança.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const c = chart[i];
      if (!c || !good[i]) continue;
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy * W + dx;
        if (x + dx < 0 || x + dx >= W || j < 0 || j >= W * H || chart[j] !== c || !good[j]) continue;
        const k = dx && dy ? 1 : dx || dy ? 2 : 4;
        sum += level[j] * k;
        n += k;
      }
      loose[i] = Math.sqrt(sum / n);
    }
    const next = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const c = chart[i];
      if (!c || !good[i]) continue;
      const near = 1 / (SAME * loose[i] + 1e-4 + lum[i] * 0.012);
      let r = 0;
      let g = 0;
      let b = 0;
      let v = 0;
      let w = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const qy = y + dy * step;
        if (qy < 0 || qy >= H) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const qx = x + dx * step;
          if (qx < 0 || qx >= W) continue;
          const j = qy * W + qx;
          if (chart[j] !== c || !good[j]) continue;
          const k = TAP[dx + 2] * TAP[dy + 2] * Math.exp(-Math.abs(lum[j] - lum[i]) * near);
          r += from[j * 3] * k;
          g += from[j * 3 + 1] * k;
          b += from[j * 3 + 2] * k;
          v += level[j] * k * k;
          w += k;
        }
      }
      to[i * 3] = r / w;
      to[i * 3 + 1] = g / w;
      to[i * 3 + 2] = b / w;
      next[i] = v / (w * w);
    }
    level = next;
    if (turn < turns - 1) [from, to] = [to, from];
  }
  if (to !== rgb) rgb.set(to);
}
