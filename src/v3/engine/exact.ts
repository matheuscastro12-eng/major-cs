// Seno, exponencial, potência e distância com o mesmo resultado, bit a bit, em qualquer navegador e no servidor.
//
// A linguagem só garante o último bit de + - * / e Math.sqrt. O de Math.sin, Math.exp ou Math.hypot cada navegador arredonda do
// seu jeito, e numa partida longa um bit troca um tiro, e o tiro troca o round. A partida assistida do Squad Battles é refeita no
// servidor (ut/battleProof.ts), então tudo o que decide a partida usa estas contas, e nunca as de Math nem o operador **.
// São as da fdlibm (Sun Microsystems, 1993, uso livre com este aviso), as mesmas que o Chrome e o Node usam.

const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer), i32 = new Int32Array(f64.buffer);
/** Metade alta do número. Todo aparelho que roda o jogo guarda a baixa primeiro. */
const HI = 1, LO = 0;
const hi = (x: number): number => { f64[0] = x; return i32[HI]; };
const topOnly = (x: number): number => { f64[0] = x; u32[LO] = 0; return f64[0]; };
/** x vezes 2^n, para o expoente que ainda cabe. */
const addExp = (x: number, n: number): number => { f64[0] = x; i32[HI] += n << 20; return f64[0]; };

// ─── Distância ───────────────────────────────────────────────────────────────

/** Raiz da soma dos quadrados, com a mesma soma compensada do V8. */
export function hypot(x: number, y: number, z?: number): number {
  const a = Math.abs(x), b = Math.abs(y), c = z === undefined ? 0 : Math.abs(z);
  const max = a > b ? (a > c ? a : c) : b > c ? b : c;
  if (!(max > 0)) return max === 0 ? 0 : NaN;
  if (max === Infinity) return Infinity;
  let n = a / max;
  const first = n * n;
  n = b / max;
  const second = n * n, sum = first + second;
  if (z === undefined) return Math.sqrt(sum) * max;
  n = c / max;
  return Math.sqrt(sum + (n * n - (sum - first - second))) * max;
}

// ─── Seno, cosseno e tangente ────────────────────────────────────────────────

const ATAN_HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.57079632679489655800];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];

const INV_PIO2 = 6.36619772367581382433e-1;
const PIO2_1 = 1.57079632673412561417, PIO2_1T = 6.07710050650619224932e-11;
const PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21;
const PIO2_3 = 2.02226624871116645580e-21, PIO2_3T = 8.47842766036889956997e-32;
const TAU = 6.283185307179586;

/** Resto em relação a meio pi: o valor, a sobra que não coube nele e o quadrante. */
let restY = 0, restT = 0;
function rest(x: number): number {
  // Ângulo de milhões de voltas não existe na partida. Se aparecer, sai igual em todo lugar, só menos exato.
  if (Math.abs(x) > 1e5) x -= TAU * Math.floor(x / TAU);
  const t = Math.abs(x), ix = hi(t) & 0x7fffffff;
  const n = ix <= 0x3fe921fb ? 0 : Math.floor(t * INV_PIO2 + 0.5);
  if (!n) { restY = x; restT = 0; return 0; }
  let r = t - n * PIO2_1, w = n * PIO2_1T, y = r - w;
  const j = ix >> 20;
  if (j - ((hi(y) >> 20) & 0x7ff) > 16) {
    let was = r;
    w = n * PIO2_2;
    r = was - w;
    w = n * PIO2_2T - (was - r - w);
    y = r - w;
    if (j - ((hi(y) >> 20) & 0x7ff) > 49) {
      was = r;
      w = n * PIO2_3;
      r = was - w;
      w = n * PIO2_3T - (was - r - w);
      y = r - w;
    }
  }
  const tail = r - y - w;
  if (x < 0) { restY = -y; restT = -tail; return -n & 3; }
  restY = y;
  restT = tail;
  return n & 3;
}

function kSin(x: number, y: number, tail: boolean): number {
  if ((hi(x) & 0x7fffffff) < 0x3e400000) return x;
  const z = x * x, v = z * x;
  const r = 8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)));
  return tail ? x - (z * (0.5 * y - v * r) - y - v * -1.66666666666666324348e-1) : x + v * (-1.66666666666666324348e-1 + z * r);
}

function kCos(x: number, y: number): number {
  const ix = hi(x) & 0x7fffffff;
  if (ix < 0x3e400000) return 1;
  const z = x * x;
  const r = z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 + z * -1.13596475577881948265e-11)))));
  if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));
  let q = 0.28125;
  if (ix <= 0x3fe90000) { u32[LO] = 0; i32[HI] = ix - 0x00200000; q = f64[0]; }
  const half = 0.5 * z - q;
  return 1 - q - (half - (z * r - x * y));
}

export function sin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const n = rest(x);
  return n === 0 ? kSin(restY, restT, restY !== x) : n === 1 ? kCos(restY, restT) : n === 2 ? -kSin(restY, restT, true) : -kCos(restY, restT);
}

export function cos(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  const n = rest(x);
  return n === 0 ? kCos(restY, restT) : n === 1 ? -kSin(restY, restT, true) : n === 2 ? -kCos(restY, restT) : kSin(restY, restT, true);
}

const TAN = [
  3.33333333333334091986e-1, 1.33333333333201242699e-1, 5.39682539762260521377e-2, 2.18694882948595424599e-2, 8.86323982359930005737e-3, 3.59207910759131235356e-3, 1.45620945432529025516e-3,
  0.0005880412408202641, 0.0002464631348184699, 0.00007817944429395571, 0.00007140724913826082, -0.000018558637485527546, 0.000025907318586363373,
];

export function tan(at: number): number {
  if (!Number.isFinite(at)) return NaN;
  const odd = (rest(at) & 1) === 1, h = hi(restY), ix = h & 0x7fffffff, big = ix >= 0x3fe59428;
  let x = restY, y = restT;
  if (ix < 0x3e300000) return odd ? -1 / (x + y) : x;
  if (big) {
    if (h < 0) { x = -x; y = -y; }
    x = ATAN_HI[1] - x + (ATAN_LO[1] - y);
    y = 0;
  }
  const z = x * x, w = z * z, s = z * x;
  const even = TAN[1] + w * (TAN[3] + w * (TAN[5] + w * (TAN[7] + w * (TAN[9] + w * TAN[11]))));
  const odds = z * (TAN[2] + w * (TAN[4] + w * (TAN[6] + w * (TAN[8] + w * (TAN[10] + w * TAN[12])))));
  const r = y + z * (s * (even + odds) + y) + TAN[0] * s, sum = x + r;
  if (big) {
    const v = odd ? -1 : 1;
    return (h < 0 ? -1 : 1) * (v - 2 * (x - ((sum * sum) / (sum + v) - r)));
  }
  if (!odd) return sum;
  const top = topOnly(sum), a = -1 / sum, t = topOnly(a);
  return t + a * (1 + t * top + t * (r - (top - x)));
}

// ─── Arcos ───────────────────────────────────────────────────────────────────

export function atan(x: number): number {
  if (Number.isNaN(x)) return NaN;
  const h = hi(x), ix = h & 0x7fffffff;
  if (ix >= 0x44100000) return h > 0 ? ATAN_HI[3] + ATAN_LO[3] : -ATAN_HI[3] - ATAN_LO[3];
  let id = -1;
  if (ix < 0x3fdc0000) {
    if (ix < 0x3e400000) return x;
  } else {
    x = Math.abs(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) { id = 0; x = (2 * x - 1) / (2 + x); } else { id = 1; x = (x - 1) / (x + 1); }
    } else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); } else { id = 3; x = -1 / x; }
  }
  const z = x * x, w = z * z;
  const s1 = z * (3.33333333333329318027e-1 + w * (1.42857142725034663711e-1 + w * (9.09088713343650656196e-2 + w * (6.66107313738753120669e-2 + w * (4.97687799461593236017e-2 + w * 1.62858201153657823623e-2)))));
  const s2 = w * (-1.99999999998764832476e-1 + w * (-1.11111104054623557880e-1 + w * (-7.69187620504482999495e-2 + w * (-5.83357013379057348645e-2 + w * -3.65315727442169155270e-2))));
  if (id < 0) return x - x * (s1 + s2);
  const out = ATAN_HI[id] - (x * (s1 + s2) - ATAN_LO[id] - x);
  return h < 0 ? -out : out;
}

const PI = 3.141592653589793, PI_LO = 1.2246467991473532e-16;

export function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (x === 1) return atan(y);
  const left = x < 0 || Object.is(x, -0), under = y < 0 || Object.is(y, -0);
  if (y === 0) return left ? (under ? -PI : PI) : y;
  if (x === 0) return under ? -PI / 2 : PI / 2;
  if (Math.abs(x) === Infinity) {
    const turn = Math.abs(y) === Infinity ? (left ? 3 * (PI / 4) : PI / 4) : left ? PI : 0;
    return under ? -turn : turn;
  }
  if (Math.abs(y) === Infinity) return under ? -PI / 2 : PI / 2;
  const k = ((hi(y) & 0x7fffffff) - (hi(x) & 0x7fffffff)) >> 20;
  let z: number, flat = left;
  if (k > 60) { z = PI / 2 + 0.5 * PI_LO; flat = false; } else if (left && k < -60) z = 0;
  else z = atan(Math.abs(y / x));
  if (!flat) return under ? -z : z;
  return under ? z - PI_LO - PI : PI - (z - PI_LO);
}

const PIO2_HI = 1.57079632679489655800, PIO2_LO = 6.12323399573676603587e-17;
const acosTail = (z: number): number => {
  const p = z * (1.66666666666666657415e-1 + z * (-3.25565818622400915405e-1 + z * (2.01212532134862925881e-1 + z * (-4.00555345006794114027e-2 + z * (7.91534994289814532176e-4 + z * 3.47933107596021167570e-5)))));
  const q = 1 + z * (-2.40339491173441421878 + z * (2.02094576023350569471 + z * (-6.88283971605453293030e-1 + z * 7.70381505559019352791e-2)));
  return p / q;
};

export function acos(x: number): number {
  const h = hi(x), ix = h & 0x7fffffff;
  if (!(x >= -1 && x <= 1)) return NaN;
  if (x === 1) return 0;
  if (x === -1) return PI + 2 * PIO2_LO;
  if (ix < 0x3fe00000) return ix <= 0x3c600000 ? PIO2_HI + PIO2_LO : PIO2_HI - (x - (PIO2_LO - x * acosTail(x * x)));
  if (h < 0) {
    const z = (1 + x) * 0.5, s = Math.sqrt(z);
    return PI - 2 * (s + (acosTail(z) * s - PIO2_LO));
  }
  const z = (1 - x) * 0.5, s = Math.sqrt(z), df = topOnly(s), c = (z - df * df) / (s + df);
  return 2 * (df + (acosTail(z) * s + c));
}

// ─── Exponencial, logaritmo e potência ───────────────────────────────────────

const LN2_HI = 6.93147180369123816490e-1, LN2_LO = 1.90821492927058770002e-10;

/** x vezes 2^k, mesmo quando o resultado passa pelos números pequenos demais. */
function scale(x: number, k: number): number {
  if (k > 1023) return k > 2046 ? Infinity : addExp(x, k - 1) * 2;
  return k >= -1021 ? addExp(x, k) : k < -1100 ? 0 : addExp(x, k + 1000) * 9.33263618503218878990e-302;
}

export function exp(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x > 7.09782712893383973096e2) return Infinity;
  if (x < -7.45133219101941108420e2) return 0;
  const ix = hi(x) & 0x7fffffff;
  let up = 0, lo = 0, k = 0;
  if (ix > 0x3fd62e42) {
    if (ix < 0x3ff0a2b2) {
      if (x === 1) return 2.718281828459045;
      k = x < 0 ? -1 : 1;
      up = x - k * LN2_HI;
      lo = k * LN2_LO;
    } else {
      k = Math.trunc(1.44269504088896338700 * x + (x < 0 ? -0.5 : 0.5));
      up = x - k * LN2_HI;
      lo = k * LN2_LO;
    }
    x = up - lo;
  } else if (ix < 0x3e300000) return 1 + x;
  const t = x * x;
  const c = x - t * (1.66666666666666019037e-1 + t * (-2.77777777770155933842e-3 + t * (6.61375632143793436117e-5 + t * (-1.65339022054652515390e-6 + t * 4.13813679705723846039e-8))));
  if (!k) return 1 - ((x * c) / (c - 2) - x);
  return scale(1 - (lo - (x * c) / (2 - c) - up), k);
}

export function log(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN;
  if (x === Infinity) return Infinity;
  let k = 0;
  if (hi(x) < 0x00100000) { k = -54; x *= 1.80143985094819840000e16; }
  let hx = hi(x);
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  let i = (hx + 0x95f64) & 0x100000;
  f64[0] = x;
  i32[HI] = hx | (i ^ 0x3ff00000);
  k += i >> 20;
  const f = f64[0] - 1;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0) return k ? k * LN2_HI + k * LN2_LO : 0;
    const r = f * f * (0.5 - 0.3333333333333333 * f);
    return k ? k * LN2_HI - (r - k * LN2_LO - f) : f - r;
  }
  const s = f / (2 + f), z = s * s, w = z * z;
  i = hx - 0x6147a;
  const j = 0x6b851 - hx;
  const r = z * (6.666666666666735130e-1 + w * (2.857142874366239149e-1 + w * (1.818357216161805012e-1 + w * 1.479819860511658591e-1)))
    + w * (3.999999999940941908e-1 + w * (2.222219843214978396e-1 + w * 1.531383769920937332e-1));
  if ((i | j) > 0) {
    const half = 0.5 * f * f;
    return k ? k * LN2_HI - (half - (s * (half + r) + k * LN2_LO) - f) : f - (half - s * (half + r));
  }
  return k ? k * LN2_HI - (s * (f - r) - k * LN2_LO - f) : f - s * (f - r);
}

/** Potência de base positiva, que é a única que a partida usa. Base zero devolve 0 ou 1. */
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (y === 1) return x;
  if (y === 2) return x * x;
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (x === 1) return 1;
  if (!(x > 0) || !Number.isFinite(y) || x === Infinity) return NaN;
  let ax = x, n = 0;
  if (hi(ax) < 0x00100000) { ax *= 9007199254740992; n -= 53; }
  let ix = hi(ax);
  n += (ix >> 20) - 0x3ff;
  const j = ix & 0x000fffff;
  ix = j | 0x3ff00000;
  let k = 0;
  if (j > 0x3988e) { if (j < 0xbb67a) k = 1; else { n++; ix -= 0x00100000; } }
  f64[0] = ax;
  i32[HI] = ix;
  ax = f64[0];
  const bp = k ? 1.5 : 1;
  let u = ax - bp, v = 1 / (ax + bp);
  const ss = u * v, sH = topOnly(ss);
  u32[LO] = 0;
  i32[HI] = ((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18);
  let tH = f64[0], tL = ax - (tH - bp);
  const sL = v * (u - sH * tH - sH * tL);
  let s2 = ss * ss;
  let r = s2 * s2 * (5.99999999999994648725e-1 + s2 * (4.28571428578550184252e-1 + s2 * (3.33333329818377432918e-1 + s2 * (2.72728123808534006489e-1 + s2 * (2.30660745775561754067e-1 + s2 * 2.06975017800338417784e-1)))));
  r += sL * (sH + ss);
  s2 = sH * sH;
  tH = topOnly(3 + s2 + r);
  tL = r - (tH - 3 - s2);
  u = sH * tH;
  v = sL * tH + tL * ss;
  const pH = topOnly(u + v), pL = v - (pH - u);
  const zH = 9.61796700954437255859e-1 * pH;
  const zL = -7.02846165095275826516e-9 * pH + pL * 9.61796693925975554329e-1 + (k ? 1.35003920212974897128e-8 : 0);
  const dpH = k ? 5.84962487220764160156e-1 : 0;
  const t1 = topOnly(zH + zL + dpH + n), t2 = zL - (t1 - n - dpH - zH);
  const y1 = topOnly(y), low = (y - y1) * t1 + y * t2;
  let high = y1 * t1, z = low + high;
  if (z >= 1024) return Infinity;
  if (z <= -1075) return 0;
  const m = Math.abs(z) > 0.5 ? Math.trunc(z + (z < 0 ? -0.5 : 0.5)) : 0;
  high -= m;
  const t = topOnly(low + high);
  u = t * 6.93147182464599609375e-1;
  v = (low - (t - high)) * 6.93147180559945286227e-1 + t * -1.90465429995776804525e-9;
  z = u + v;
  const w = v - (z - u), q = z * z;
  const c = z - q * (1.66666666666666019037e-1 + q * (-2.77777777770155933842e-3 + q * (6.61375632143793436117e-5 + q * (-1.65339022054652515390e-6 + q * 4.13813679705723846039e-8))));
  return scale(1 - ((z * c) / (c - 2) - (w + z * w) - z), m);
}
