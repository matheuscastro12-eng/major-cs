// Forma da fumaça em função da idade. Puro, em metros: a mesma conta serve à tela (volumeShader.ts), ao diretor e aos testes.
// Quem manda é a esfera da simulação (cs/combat.ts): o que ela esconde a nuvem tapa, e a borda solta não passa muito dela.
import { SMOKE_R, smokeRadius } from '../../cs/combat.ts';

/** Altura do centro da esfera sobre o piso, igual à de `smoked`. */
export const SMOKE_RISE = 1.4;
/** Diferença entre o fundo dos vincos e a esfera da simulação. Medido na tela: todo raio que ela esconde passa por fumaça bastante. */
const SURE = -0.03;
/** Largura da borda em couve-flor, do miolo para fora. */
export const SMOKE_EDGE = 0.95;
/** Quanto dessa largura vale na altura dos olhos e no alto da nuvem. */
export const SMOKE_RIM: readonly [number, number] = [0.6, 1.14];
/** Até onde a nuvem aberta chega. */
export const SMOKE_REACH = SMOKE_R + SURE + SMOKE_EDGE * SMOKE_RIM[1];
/** Passagem de vazio para cheio na superfície. */
export const SMOKE_SOFT = 0.2;
/** Quanto um metro de fumaça cheia apaga (expoente). */
export const SMOKE_SIGMA = 3.6;
/** A casca é mais rala: a simulação só esconde depois de 1,3 m de fumaça, e quem está na beirada ainda aparece como vulto. */
export const SMOKE_SHELL = 0.7;
/** Profundidade em que a casca acaba, em metros a partir da superfície. */
export const SMOKE_DEEP: readonly [number, number] = [0.3, 1.2];
/** A simulação leva 0,7 s para abrir e 1,6 s para fechar (`smokeRadius`). */
const OPEN = 0.7;
export const SMOKE_CLOSE = 1.6;
/** Depois do fim ainda sobra um véu ralo por este tempo. */
export const SMOKE_TAIL = 1.4;
/** Densidade do véu que sobra em volta do miolo quando a nuvem se desfaz. */
const WISP = 0.16;
/** Idade de quem não informa quando acaba: aberta, longe do fim. */
export const SMOKE_NO_END = 99;

export interface SmokeShape {
  /** Altura do centro sobre o piso. */
  rise: number;
  /** Raio opaco, com ou sem ruído. */
  core: number;
  /** Largura da borda que o ruído esculpe. */
  edge: number;
  /** Densidade do que fica fora do miolo enquanto se desfaz. */
  wisp: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** `left` são os segundos até a simulação dar a fumaça por acabada; negativo depois disso. */
export function smokeShape(age: number, left: number, out: SmokeShape = { rise: 0, core: 0, edge: 0, wisp: 0 }): SmokeShape {
  const open = clamp01(age / OPEN);
  // Sai rápido da granada e freia: em todo instante cobre a esfera da simulação, que cresce por igual.
  const grown = 1 - (1 - open) * (1 - open);
  // Nasce no chão e sobe até o centro da esfera.
  out.rise = 0.25 + (SMOKE_RISE - 0.25) * smooth(0, 0.4, age);
  const full = (SMOKE_R + SURE) * grown;
  // No fim o miolo encolhe junto com o da simulação; o resto fica ralo no lugar.
  const kept = left >= SMOKE_CLOSE ? 1 : clamp01(left / SMOKE_CLOSE);
  out.core = full * kept + (kept > 0 && kept < 1 ? SURE * (1 - kept) : 0);
  out.edge = SMOKE_EDGE * Math.min(1, full / 1.6);
  out.wisp = left >= SMOKE_CLOSE ? 0 : WISP * smooth(SMOKE_CLOSE, SMOKE_CLOSE * 0.6, left) * clamp01(1 + Math.min(0, left) / SMOKE_TAIL);
  return out;
}

/** Até onde há fumaça, do centro. */
export const smokeReach = (s: SmokeShape): number => (s.wisp > 0 ? SMOKE_REACH : s.core + s.edge * SMOKE_RIM[1]);

/** Densidade 0..1 a `r` metros do centro. `noise` é a erosão da borda, de 0 (topo do gomo) a 1 (fundo do vinco). */
export function smokeDensity(s: SmokeShape, r: number, noise: number): number {
  const deep = s.core + s.edge * (1 - noise) - r;
  const dense = smooth(0, SMOKE_SOFT, deep) * (SMOKE_SHELL + (1 - SMOKE_SHELL) * smooth(SMOKE_DEEP[0], SMOKE_DEEP[1], deep));
  if (s.wisp <= 0) return s.core > 0 ? dense : 0;
  const veil = s.wisp * smooth(0, 0.9, SMOKE_REACH - r - 1.1 * noise);
  return Math.max(s.core > 0.05 ? dense : 0, veil);
}

/** Buraco de HE: abre num sopro, segura e fecha em 3 s. */
export const HOLE_SECONDS = 3;
const HOLE_R = 2.7;
export function holeRadius(age: number): number {
  if (age < 0 || age >= HOLE_SECONDS) return 0;
  const open = 1 - (1 - clamp01(age / 0.14)) ** 3;
  return HOLE_R * open * (1 - smooth(0.7, HOLE_SECONDS, age));
}
/** Uma HE a esta distância do centro ainda rasga a nuvem. */
export const HOLE_REACH = SMOKE_REACH + HOLE_R * 0.6;

/** Túnel de bala: um risco fino que fecha logo. */
export const TUNNEL_SECONDS = 0.55;
const TUNNEL_R = 0.17;
export function tunnelRadius(age: number, heavy = false): number {
  if (age < 0 || age >= TUNNEL_SECONDS) return 0;
  const left = 1 - age / TUNNEL_SECONDS;
  return TUNNEL_R * (heavy ? 1.6 : 1) * clamp01(age / 0.03) * left * (2 - left);
}

export interface Ball { x: number; y: number; z: number }
export interface Hole extends Ball { r: number }
export interface Tunnel { a: Ball; b: Ball; r: number }

/** Distância do ponto ao segmento. */
export function segmentGap(p: Ball, a: Ball, b: Ball): number {
  const [ux, uy, uz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const [wx, wy, wz] = [p.x - a.x, p.y - a.y, p.z - a.z];
  const t = clamp01((wx * ux + wy * uy + wz * uz) / (ux * ux + uy * uy + uz * uz || 1));
  return Math.hypot(wx - ux * t, wy - uy * t, wz - uz * t);
}

/** Uma nuvem pronta para consulta: centro já na altura certa e, se houver, o que as paredes deixam passar. */
export interface Cloud extends Ball {
  shape: SmokeShape;
  /** 0 = parede no caminho, 1 = a fumaça chega aqui. */
  open?: (x: number, y: number, z: number) => number;
}

/** Densidade num ponto, com buracos e túneis. */
export function cloudDensity(c: Cloud, p: Ball, noise: number, holes: readonly Hole[] = [], tunnels: readonly Tunnel[] = []): number {
  let r = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z);
  if (r > smokeReach(c.shape)) return 0;
  // Dentro do buraco é como estar do lado de fora: a mesma borda, virada para ele.
  const outer = c.shape.core + c.shape.edge;
  for (const h of holes) if (h.r > 0) r = Math.max(r, outer - (Math.hypot(p.x - h.x, p.y - h.y, p.z - h.z) - h.r));
  let d = smokeDensity(c.shape, r, noise);
  if (d <= 0) return 0;
  for (const t of tunnels) if (t.r > 0) d *= smooth(t.r * 0.6, t.r * 1.3, segmentGap(p, t.a, t.b));
  return c.open ? d * c.open(p.x, p.y, p.z) : d;
}

/** Quanto de luz passa entre dois pontos (1 = livre). `noise` fixo: 1 é o pior caso para esconder, 0 o pior para vazar da borda. */
export function clearance(clouds: readonly Cloud[], a: Ball, b: Ball, noise = 0.45, holes: readonly Hole[] = [], tunnels: readonly Tunnel[] = [], step = 0.12): number {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const len = Math.hypot(dx, dy, dz) || 1e-6;
  let depth = 0;
  for (const c of clouds) {
    const reach = smokeReach(c.shape);
    const [ox, oy, oz] = [c.x - a.x, c.y - a.y, c.z - a.z];
    const along = (ox * dx + oy * dy + oz * dz) / len;
    const off = ox * ox + oy * oy + oz * oz - along * along;
    if (off >= reach * reach) continue;
    const half = Math.sqrt(reach * reach - off);
    const [from, to] = [Math.max(0, along - half), Math.min(len, along + half)];
    const n = Math.ceil((to - from) / step);
    for (let i = 0; i < n; i++) {
      const t = (from + ((i + 0.5) * (to - from)) / n) / len;
      depth += cloudDensity(c, { x: a.x + dx * t, y: a.y + dy * t, z: a.z + dz * t }, noise, holes, tunnels) * ((to - from) / n);
      if (depth * SMOKE_SIGMA > 7) return 0;
    }
  }
  return Math.exp(-depth * SMOKE_SIGMA);
}

export { SMOKE_R, smokeRadius };
