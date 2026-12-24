// Gera public/textures/arsenal/detail.webp: as texturas de detalhe das armas e das luvas, uma embaixo da outra, na ordem de DETAIL_LAYERS.
// Uso: node scripts/bake-arsenal-textures.ts   (Node 23.6+ lê .ts direto)
// Vermelho e verde são a inclinação do relevo; azul é a máscara (claro = saliente ou polido), que o material usa na cor e na rugosidade.
import { mkdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DETAIL_LAYERS } from '../src/v3/engine/render3d/arsenal/finishes.ts';
import type { DetailLayer } from '../src/v3/engine/render3d/arsenal/finishes.ts';
import { seeded, tileNoise } from '../src/v3/engine/render3d/textures.ts';

const SIZE = 512;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const noise = tileNoise(91);
const other = tileNoise(37);

function fbm(u: number, v: number, period: number, octaves = 4, gain = 0.5, stretch = 1): number {
  let [sum, total, amp, p] = [0, 0, 1, period];
  for (let o = 0; o < octaves; o++) {
    sum += (o % 2 ? other : noise)(u * p, v * p * stretch, Math.max(p, p * stretch)) * amp;
    total += amp;
    amp *= gain;
    p *= 2;
  }
  return sum / total;
}

/** Ruído esticado ao longo de u: veio, risco e escovado. */
const lines = (u: number, v: number, pu: number, pv: number, n = noise) => {
  // Período comum aos dois eixos, com cada um na sua frequência.
  const i = Math.floor(v * pv);
  const t = v * pv - i;
  const row = (k: number) => n(u * pu + (((k % pv) + pv) % pv) * 0, ((k % pv) + pv) % pv, pu * pv);
  const a = row(i);
  const b = row(i + 1);
  return a + (b - a) * t * t * (3 - 2 * t);
};

/** Células: distância ao ponto mais perto e ao segundo, com um sorteio por célula. */
function cells(seed: number, n: number, jitter = 0.9) {
  const rand = seeded(seed);
  const points = Array.from({ length: n * n }, () => [rand() - 0.5, rand() - 0.5, rand()]);
  return (u: number, v: number) => {
    const [x, y] = [u * n, v * n];
    const [i, j] = [Math.floor(x), Math.floor(y)];
    let [d1, d2, id] = [9, 9, 0];
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const p = points[(((i + a) % n) + n) % n + ((((j + b) % n) + n) % n) * n];
        const d = Math.hypot(i + a + 0.5 + p[0] * jitter - x, j + b + 0.5 + p[1] * jitter - y);
        if (d < d1) { d2 = d1; d1 = d; id = p[2]; } else if (d < d2) d2 = d;
      }
    }
    return { d1, d2, id };
  };
}

/** Riscos soltos: cada um é um segmento fino, com ponta afinada. */
function scratches(seed: number, count: number, length: number, slant: number) {
  const rand = seeded(seed);
  const list = Array.from({ length: count }, () => {
    const a = (rand() - 0.5) * slant;
    return { x: rand(), y: rand(), dx: Math.cos(a), dy: Math.sin(a), l: length * (0.3 + rand()), w: 0.0008 + rand() * 0.0013, k: 0.35 + rand() * 0.65 };
  });
  return (u: number, v: number) => {
    let deep = 0;
    for (const s of list) {
      let [x, y] = [u - s.x, v - s.y];
      x -= Math.round(x);
      y -= Math.round(y);
      const along = x * s.dx + y * s.dy;
      if (Math.abs(along) > s.l) continue;
      const off = Math.abs(-x * s.dy + y * s.dx);
      const w = s.w * (1 - (along / s.l) ** 2);
      if (off < w * 2.2) deep = Math.max(deep, s.k * ease(w * 2.2, w * 0.5, off));
    }
    return deep;
  };
}

interface Texel { h: number; mask: number }
/** `h` em alturas relativas; `k` diz quanto o relevo inclina a normal. */
const PAINT: Record<DetailLayer, { k: number; at: (u: number, v: number) => Texel }> = {
  // Máscara do desgaste, das manchas de mão e dos riscos fundos: vale para todos os metais.
  grunge: (() => {
    const deep = scratches(5, 90, 0.09, 2.6);
    const long = scratches(8, 26, 0.24, 0.5);
    const chips = cells(12, 26);
    return {
      k: 5,
      at: (u, v) => {
        const cloud = fbm(u, v, 4, 5, 0.6);
        const c = chips(u + (fbm(u, v, 16, 3) - 0.5) * 0.05, v + (fbm(v, u, 16, 3) - 0.5) * 0.05);
        const chip = ease(0.55, 0.1, c.d1) * (c.id > 0.45 ? 1 : 0.3);
        const s = Math.max(deep(u, v), long(u, v));
        const m = clamp(0.5 + (cloud - 0.5) * 1.5 + (chip - 0.35) * 0.5 + (fbm(u, v, 48, 3) - 0.5) * 0.7);
        return { h: -s, mask: m };
      },
    };
  })(),
  // Cristal do fosfato: grão miúdo e fosco.
  parkerized: {
    k: 3.2,
    at: (u, v) => {
      const g = fbm(u, v, 96, 3, 0.7);
      const cloud = fbm(u, v, 5, 4);
      return { h: g * 0.6, mask: clamp(0.5 + (g - 0.5) * 0.9 + (cloud - 0.5) * 0.9) };
    },
  },
  // Chapa estampada e oxidada: ondulação de prensa, risco leve no comprimento e mancha de óleo.
  stamped: (() => {
    const hair = scratches(21, 170, 0.12, 0.35);
    return {
      k: 4,
      at: (u, v) => {
        const wave = fbm(u, v, 6, 3, 0.45);
        const fine = fbm(u, v, 128, 2, 0.6);
        const s = hair(u, v);
        const oil = ease(0.42, 0.7, fbm(u + 0.3, v, 4, 4, 0.55));
        return { h: wave * 0.55 + fine * 0.05 - s * 0.22, mask: clamp(0.42 + (wave - 0.5) * 0.6 + oil * 0.3 + (fine - 0.5) * 0.22 + s * 0.3) };
      },
    };
  })(),
  brushed: {
    k: 2.4,
    at: (u, v) => {
      const l = lines(u, v, 5, 256) * 0.6 + lines(u + 0.37, v, 9, 128, other) * 0.4;
      return { h: l * 0.5, mask: clamp(0.5 + (l - 0.5) * 1.3 + (fbm(u, v, 4, 3) - 0.5) * 0.5) };
    },
  },
  // Plástico injetado: textura de molde, miúda e uniforme.
  polymer: (() => {
    const c = cells(33, 72);
    return {
      k: 3.4,
      at: (u, v) => {
        const g = ease(0.75, 0.05, c(u, v).d1);
        const f = fbm(u, v, 128, 2);
        return { h: g * 0.35 + f * 0.25, mask: clamp(0.5 + (g - 0.45) * 0.5 + (fbm(u, v, 4, 4) - 0.5) * 0.9) };
      },
    };
  })(),
  // Aderência do punho: pontas arredondadas de tamanhos diferentes.
  stipple: (() => {
    const c = cells(47, 30, 0.75);
    return {
      k: 5.2,
      at: (u, v) => {
        const { d1, id } = c(u, v);
        const g = ease(0.62, 0.12, d1) * (0.6 + id * 0.4);
        return { h: g * 0.8, mask: clamp(0.18 + g * 0.72 + (fbm(u, v, 6, 3) - 0.5) * 0.4) };
      },
    };
  })(),
  // Veio da madeira no comprimento da arma: anéis que ondulam, fibra fina e poro escuro.
  wood: {
    k: 2.2,
    at: (u, v) => {
      const bend = (fbm(u, v, 2, 3, 0.5) - 0.5) * 0.16 + (noise(u * 3, v * 9, 9) - 0.5) * 0.03;
      const w = v + bend;
      const rings = 0.5 + 0.5 * Math.sin((w * 13 + noise(0.5, (((w * 13) % 13) + 13) % 13, 13) * 0.9) * Math.PI * 2);
      const late = rings ** 3;
      const fiber = lines(u + bend * 0.3, (((w % 1) + 1) % 1), 7, 220) * 0.65 + lines(u, (((w % 1) + 1) % 1), 15, 330, other) * 0.35;
      const pore = ease(0.77, 0.86, lines(u, v, 34, 190, other));
      const figure = fbm(u, v, 3, 4, 0.55);
      const mask = clamp(0.72 - late * 0.42 + (fiber - 0.5) * 0.62 - pore * 0.34 + (figure - 0.5) * 0.62);
      return { h: fiber * 0.35 - pore * 0.6 - late * 0.1, mask };
    },
  },
  // Trama com a grade de reforço do ripstop.
  ripstop: {
    k: 4.4,
    at: (u, v) => {
      const n = 44;
      const [x, y] = [u * n, v * n];
      const over = (Math.floor(x) + Math.floor(y)) % 2 === 0;
      const [fx, fy] = [(x % 1) - 0.5, (y % 1) - 0.5];
      const bump = over ? Math.cos(fx * 2.4) * Math.cos(fy * Math.PI * 0.92) : Math.cos(fy * 2.4) * Math.cos(fx * Math.PI * 0.92);
      const grid = Math.max(ease(0.075, 0.02, Math.abs(((u * 4) % 1) - 0.5)), ease(0.075, 0.02, Math.abs(((v * 4) % 1) - 0.5)));
      const slub = fbm(u, v, 22, 3);
      return { h: bump * 0.42 + grid * 0.42 + (slub - 0.5) * 0.3, mask: clamp(0.3 + bump * 0.42 + grid * 0.12 + (slub - 0.5) * 0.5) };
    },
  },
  // Couro sintético: grão em placas e vinco fino.
  leather: (() => {
    const big = cells(61, 34);
    const small = cells(67, 70);
    return {
      k: 5,
      at: (u, v) => {
        const [b, s] = [big(u + (fbm(u, v, 9, 2) - 0.5) * 0.03, v), small(u, v)];
        const plate = ease(0.02, 0.32, b.d2 - b.d1);
        const grain = ease(0, 0.4, s.d2 - s.d1);
        return { h: plate * 0.6 + grain * 0.22, mask: clamp(0.18 + plate * 0.5 + grain * 0.14 + (fbm(u, v, 5, 4) - 0.5) * 0.55) };
      },
    };
  })(),
  // Malha técnica do dorso da luva: laços em V.
  knit: {
    k: 5,
    at: (u, v) => {
      const n = 26;
      const col = u * n;
      const fx = (col % 1) - 0.5;
      const y = v * n * 0.75 + Math.abs(fx) * 0.95 + (Math.floor(col) % 2) * 0;
      const fy = (((y % 1) + 1) % 1) - 0.5;
      const loop = Math.cos(fy * Math.PI) ** 0.7 * (1 - ease(0.36, 0.5, Math.abs(fx)));
      const spine = ease(0.09, 0, Math.abs(fx));
      return { h: loop * 0.6 - spine * 0.35, mask: clamp(0.14 + loop * 0.72 - spine * 0.25 + (fbm(u, v, 5, 3) - 0.5) * 0.4) };
    },
  },
  // Recartilhado em losango.
  knurl: {
    k: 6,
    at: (u, v) => {
      const n = 14;
      const [a, b] = [(((u + v) * n) % 1 + 1) % 1, (((u - v) * n) % 1 + 1) % 1];
      const h = Math.min(1 - Math.abs(a - 0.5) * 2, 1 - Math.abs(b - 0.5) * 2);
      return { h: h * 1.1, mask: clamp(0.15 + h * 0.95 + (fbm(u, v, 16, 2) - 0.5) * 0.25) };
    },
  },
  // Tinta: casca de laranja suave e poeira.
  enamel: {
    k: 3,
    at: (u, v) => {
      const peel = fbm(u, v, 28, 2, 0.5);
      return { h: peel * 0.35, mask: clamp(0.55 + (fbm(u, v, 5, 5, 0.55) - 0.5) * 1.1 + (peel - 0.5) * 0.25) };
    },
  },
};

const strip = Buffer.alloc(SIZE * SIZE * DETAIL_LAYERS.length * 3);
DETAIL_LAYERS.forEach((name, layer) => {
  const { k, at } = PAINT[name];
  const h = new Float32Array(SIZE * SIZE);
  const mask = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const t = at((x + 0.5) / SIZE, (y + 0.5) / SIZE);
    h[x + y * SIZE] = t.h;
    mask[x + y * SIZE] = t.mask;
  }
  const H = (x: number, y: number) => h[((x + SIZE) % SIZE) + ((y + SIZE) % SIZE) * SIZE];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    // Sobel: menos serrilhado que a diferença simples.
    const gx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) / 8;
    const gy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) / 8;
    const o = (x + (y + layer * SIZE) * SIZE) * 3;
    strip[o] = clamp(0.5 - gx * k * 0.5) * 255;
    strip[o + 1] = clamp(0.5 - gy * k * 0.5) * 255;
    strip[o + 2] = mask[x + y * SIZE] * 255;
  }
});

const out = new URL('../public/textures/arsenal/', import.meta.url);
await mkdir(out, { recursive: true });
const file = fileURLToPath(new URL('detail.webp', out));
await sharp(strip, { raw: { width: SIZE, height: SIZE * DETAIL_LAYERS.length, channels: 3 } }).webp({ quality: 84, effort: 5, smartSubsample: true }).toFile(file);
console.log(`detail.webp  ${((await stat(file)).size / 1024).toFixed(0)} KB  ${DETAIL_LAYERS.length} camadas de ${SIZE}px`);
if (process.argv[2]) await sharp(strip, { raw: { width: SIZE, height: SIZE * DETAIL_LAYERS.length, channels: 3 } }).jpeg({ quality: 90 }).toFile(process.argv[2]);
