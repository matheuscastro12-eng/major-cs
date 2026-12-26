// As bandeiras dos países da criação do Solo, desenhadas num quadro de 30 por 20. O menor uso tem 24 px de largura: brasão vira
// silhueta, estrela pequena vira ponto.

/** Um pedaço da bandeira. Com `line`, é traço desta largura; sem, é área cheia. */
export type FlagLayer = readonly [d: string, color: string, line?: number];

const fix = (v: number) => Math.round(v * 100) / 100;
const loop = (points: readonly (readonly [number, number])[]) => `M${points.map(([x, y]) => `${fix(x)} ${fix(y)}`).join("L")}Z`;
const box = (x: number, y: number, w: number, h: number, color: string): FlagLayer => [`M${fix(x)} ${fix(y)}h${fix(w)}v${fix(h)}h${fix(-w)}Z`, color];
const field = (color: string) => box(0, 0, 30, 20, color);
const round = (x: number, y: number, r: number) => `M${fix(x - r)} ${fix(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const disc = (x: number, y: number, r: number, color: string): FlagLayer => [round(x, y, r), color];
const ring = (x: number, y: number, r: number, color: string, line: number): FlagLayer => [round(x, y, r), color, line];
const star = (x: number, y: number, r: number, color: string, { tips = 5, inner = 0.382, turn = 0 } = {}): FlagLayer => [
  loop(Array.from({ length: tips * 2 }, (_, i) => {
    const a = ((turn + (i * 180) / tips) * Math.PI) / 180, d = i % 2 ? r * inner : r;
    return [x + d * Math.sin(a), y - d * Math.cos(a)] as const;
  })), color];
/** Faixas deitadas (`rows`) e em pé (`cols`): a cor e, se não for igual às outras, quantas partes ela ocupa. */
type Band = string | readonly [color: string, parts: number];
const bands = (all: readonly Band[], size: number, draw: (at: number, by: number, color: string) => FlagLayer): FlagLayer[] => {
  const list = all.map((b) => (typeof b === "string" ? ([b, 1] as const) : b)), unit = size / list.reduce((sum, [, parts]) => sum + parts, 0);
  let at = 0;
  return list.map(([color, parts]) => draw((at += parts * unit) - parts * unit, parts * unit, color));
};
const rows = (...all: Band[]) => bands(all, 20, (y, h, color) => box(0, y, 30, h, color));
const cols = (...all: Band[]) => bands(all, 30, (x, w, color) => box(x, 0, w, 20, color));
const stripes = (count: number, a: string, b: string) => rows(...Array.from({ length: count }, (_, i) => (i % 2 ? b : a)));
/** Triângulo da tralha até `x`. */
const wedge = (x: number, color: string): FlagLayer => [`M0 0L${x} 10L0 20Z`, color];
/** Cruz nórdica: o braço em pé fica mais perto do mastro. */
const nordic = (ground: string, cross: string, inner?: string): FlagLayer[] => [
  field(ground), ["M10.5 0V20M0 10H30", cross, inner ? 5 : 3.6], ...(inner ? [["M10.5 0V20M0 10H30", inner, 2.4] as const] : []),
];
/** Lua com a boca para a direita. `back` é a cor do que está atrás. */
const moon = (x: number, y: number, r: number, color: string, back: string): FlagLayer[] => [disc(x, y, r, color), disc(x + r * 0.3, y, r * 0.8, back)];
/** Metade direita de uma figura, espelhada no eixo dela. */
const both = (points: readonly (readonly [number, number])[], x: number, y: number, k = 1) =>
  loop([...points.map(([dx, dy]) => [x + dx * k, y + dy * k] as const), ...[...points].reverse().map(([dx, dy]) => [x - dx * k, y + dy * k] as const)]);
/** Águia de asas abertas, com duas cabeças. */
const eagle = (x: number, y: number, k: number, color: string): FlagLayer => [both([
  [0, -3.6], [0.9, -4.6], [1.9, -5.6], [3, -5], [2.2, -4.3], [2.1, -3.2], [4, -3.9], [6, -4.8], [5.6, -3.4], [6.7, -3], [5.7, -1.8], [6.4, -1.1], [5.1, -0.3], [5.5, 0.6], [3.8, 1], [2.2, 0.6],
  [2.4, 1.9], [4, 3.1], [2.6, 3.2], [2, 4.5], [1.1, 3.8], [0, 6],
], x, y, k), color];
/** Brasão de escudo. */
const shield = (x: number, y: number, k: number, color: string): FlagLayer => [
  `M${fix(x - 3 * k)} ${fix(y - 3.4 * k)}h${fix(6 * k)}v${fix(3.6 * k)}c0 ${fix(2 * k)} ${fix(-1.4 * k)} ${fix(3 * k)} ${fix(-3 * k)} ${fix(3.7 * k)}c${fix(-1.6 * k)} ${fix(-0.7 * k)} ${fix(-3 * k)} ${fix(-1.7 * k)} ${fix(-3 * k)} ${fix(-3.7 * k)}Z`, color];
/** A bandeira britânica num quadro qualquer, a partir do canto de cima. */
function jack(w = 30, h = 20): FlagLayer[] {
  const long = Math.hypot(w, h),
    slant = (t: number) => {
      const dx = (t * long) / h, dy = (t * long) / w;
      return loop([[0, 0], [dx, 0], [w, h - dy], [w, h], [w - dx, h], [0, dy]]) + loop([[w, 0], [w, dy], [dx, h], [0, h], [0, h - dy], [w - dx, 0]]);
    },
    cross = (t: number) => `M${fix(w / 2 - t)} 0h${fix(2 * t)}V${h}h${fix(-2 * t)}ZM0 ${fix(h / 2 - t)}h${w}v${fix(2 * t)}h${-w}Z`;
  return [box(0, 0, w, h, "#012169"), [slant(h * 0.1), "#fff"], [slant(h * 0.034), "#c8102e"], [cross(h * 0.167), "#fff"], [cross(h * 0.1), "#c8102e"]];
}
/** Estrelas em volta de um centro, da mais à esquerda no sentido do relógio. */
const wheel = (count: number, x: number, y: number, r: number, size: number, color: string, from = 0, to = 360): FlagLayer[] =>
  Array.from({ length: count }, (_, i) => {
    const a = ((from + ((to - from) * i) / (to - from === 360 ? count : count - 1)) * Math.PI) / 180;
    return star(x + r * Math.sin(a), y - r * Math.cos(a), size, color);
  });
/** Cruzeiro do Sul da Austrália e da Nova Zelândia. */
const SOUTH = [[22.5, 3.6], [25.6, 8], [22.5, 16], [19.3, 9.2]] as const;
/** Trigrama da Coreia: três riscos, inteiros ou partidos. */
const gram = (x: number, y: number, turn: number, broken: readonly boolean[]): FlagLayer => {
  const a = (turn * Math.PI) / 180, at = (u: number, v: number) => `${fix(x + u * Math.cos(a) - v * Math.sin(a))} ${fix(y + u * Math.sin(a) + v * Math.cos(a))}`;
  return [broken.map((cut, i) => { const v = (i - 1) * 1.05; return cut ? `M${at(-1.6, v)}L${at(-0.2, v)}M${at(0.2, v)}L${at(1.6, v)}` : `M${at(-1.6, v)}L${at(1.6, v)}`; }).join(""), "#111", 0.7];
};
const LEAF = "M15 3.6l1.1 2.1 1.6-.8-.6 3.3 1.5-1.5.4 1 2-.4-.7 2 .9.5-3 2.4.3 1.1-3-.5.1 2.6h-1.2l.1-2.6-3 .5.3-1.1-3-2.4.9-.5-.7-2 2 .4.4-1 1.5 1.5-.6-3.3 1.6.8Z";
const CEDAR = both([[0, -4.6], [1.6, -2.9], [1, -2.9], [3, -1.1], [2, -1.1], [4.2, 0.9], [2.8, 0.8], [5, 2.7], [0.7, 2.4], [0.8, 4.4]], 15, 10, 0.95);

const [CREAM, GOLD, BLACK] = ["#fff", "#fcd116", "#000"];

export const FLAGS: Record<string, readonly FlagLayer[]> = {
  // América do Sul e Central
  BR: [field("#009739"), ["M15 2L27.4 10L15 18L2.6 10Z", "#fedd00"], disc(15, 10, 4.3, "#012169"), ["M10.9 9.1Q15.4 8.2 19.1 11.7", CREAM, 0.9]],
  AR: [...rows("#74acdf", CREAM, "#74acdf"), star(15, 10, 2.9, "#f6b40e", { tips: 16, inner: 0.6 }), disc(15, 10, 1.7, "#f6b40e")],
  UY: [...stripes(9, CREAM, "#0038a8"), box(0, 0, 11.1, 11.1, CREAM), star(5.5, 5.5, 4.4, "#fcd116", { tips: 16, inner: 0.55 }), disc(5.5, 5.5, 2.3, "#fcd116")],
  CL: [box(0, 0, 30, 10, CREAM), box(0, 10, 30, 10, "#d52b1e"), box(0, 0, 10, 10, "#0039a6"), star(5, 5, 2.9, CREAM)],
  PE: cols("#d91023", CREAM, "#d91023"),
  CO: rows([GOLD, 2], "#003893", "#ce1126"),
  PY: [...rows("#d52b1e", CREAM, "#0038a8"), ring(15, 10, 2.3, "#3f8a3c", 0.8), star(15, 10, 1.4, "#e8b500")],
  BO: rows("#d52b1e", "#f9e300", "#007934"),
  EC: [...rows(["#ffdd00", 2], "#034ea2", "#ed1c24"), ["M15 5.6a2.7 3.6 0 1 0 .01 0Z", "#5bb3e4"], ["M12.5 10.2L15 7.6L17.5 10.2V11.2Q15 13.4 12.5 11.2Z", "#3d8b46"], ["M11 5.2Q13.5 3.3 15 5.1Q16.5 3.3 19 5.2Q16.5 5.2 15 6.7Q13.5 5.2 11 5.2Z", "#3a2a1c"]],
  VE: [...rows("#ffcc00", "#00247d", "#cf142b"), ...wheel(8, 15, 13.4, 4.8, 0.85, CREAM, -72, 72)],
  GT: [...cols("#4997d0", CREAM, "#4997d0"), ring(15, 10, 2.5, "#4b8b3b", 0.8), ["M13.8 9.2L16.4 8.2L15.2 12Z", "#2f7d5b"]],
  // CIS
  RU: rows(CREAM, "#0039a6", "#d52b1e"),
  UA: rows("#0057b7", "#ffd700"),
  KZ: [field("#00afca"), box(1, 0, 1.3, 20, "#fec50c"), star(16, 8, 4.6, "#fec50c", { tips: 20, inner: 0.72 }), ["M8.2 11.4C11 11.2 13.6 11.9 16 13.8C18.4 11.9 21 11.2 23.8 11.4C22 14 19.6 14.8 17.6 14.7L16 16.2L14.4 14.7C12.4 14.8 10 14 8.2 11.4Z", "#fec50c"]],
  BY: [box(0, 0, 30, 13.33, "#ce1720"), box(0, 13.33, 30, 6.67, "#007c30"), box(0, 0, 3.4, 20, CREAM), ["M1.7 0L3 2.5L1.7 5L.4 2.5ZM1.7 5L3 7.5L1.7 10L.4 7.5ZM1.7 10L3 12.5L1.7 15L.4 12.5ZM1.7 15L3 17.5L1.7 20L.4 17.5Z", "#ce1720"]],
  UZ: [box(0, 0, 30, 6.4, "#0099b5"), box(0, 6.4, 30, 7.2, "#ce1126"), box(0, 7.1, 30, 5.8, CREAM), box(0, 13.6, 30, 6.4, "#1eb53a"), ...moon(4.6, 3.2, 2.1, CREAM, "#0099b5"), ...[[8.2, 5], [10, 5], [11.8, 5], [10, 3.2], [11.8, 3.2], [11.8, 1.4]].map(([x, y]) => disc(x, y, 0.55, CREAM))],
  AM: rows("#d90012", "#0033a0", "#f2a800"),
  AZ: [...rows("#0092bc", "#e4002b", "#00ae65"), ...moon(14, 10, 2.4, CREAM, "#e4002b"), star(17.2, 10, 1.3, CREAM, { tips: 8, inner: 0.5 })],
  KG: [field("#e8112d"), star(15, 10, 6.4, "#ffef00", { tips: 24, inner: 0.72 }), disc(15, 10, 3.6, "#e8112d"), disc(15, 10, 2.8, "#ffef00"), ["M12.8 8.4L17.2 11.6M12.8 11.6L17.2 8.4M15 7.3V12.7", "#e8112d", 0.5]],
  GE: [field(CREAM), ["M15 0V20M0 10H30", "#e8112d", 3.6], ["M6.6 3V7M4.6 5H8.6M23.4 3V7M21.4 5H25.4M6.6 13V17M4.6 15H8.6M23.4 13V17M21.4 15H25.4", "#e8112d", 1.2]],
  // América do Norte
  US: [...stripes(13, "#b22234", CREAM), box(0, 0, 12.6, 10.77, "#3c3b6e"), ...Array.from({ length: 23 }, (_, i) => { const row = Math.floor((i * 2) / 9), odd = row % 2; return disc(1.6 + ((i * 2) % 9) * 1.17 + (odd ? 0 : 0), 1.4 + row * 2, 0.48, CREAM); })],
  CA: [...cols("#d80621", [CREAM, 2], "#d80621"), [LEAF, "#d80621"]],
  MX: [...cols("#006847", CREAM, "#ce1126"), ["M12.6 9.8Q12.9 12.8 15 12.8Q17.1 12.8 17.4 9.8", "#4b8b3b", 0.8], eagle(15, 9.4, 0.36, "#7a4a21")],
  // Ásia e Oceania
  CN: [field("#ee1c25"), star(5, 5, 3, "#ffff00"), star(10, 2, 1, "#ffff00", { turn: 23 }), star(12, 4, 1, "#ffff00", { turn: 46 }), star(12, 7, 1, "#ffff00", { turn: 70 }), star(10, 9, 1, "#ffff00", { turn: 21 })],
  MN: [...cols("#da2032", "#0066b3", "#da2032"), box(2.4, 8.6, 1, 6.2, "#ffd900"), box(6.6, 8.6, 1, 6.2, "#ffd900"), disc(5, 6.4, 1, "#ffd900"), ["M3.2 6.8Q5 9.3 6.8 6.8", "#ffd900", 0.8], ["M5 3.2L5.9 4.9H4.1ZM4 9H6L5 10.2ZM4 13.4H6L5 14.6Z", "#ffd900"], ring(5, 11.8, 0.9, "#ffd900", 0.5)],
  JP: [field(CREAM), disc(15, 10, 6, "#bc002d")],
  KR: [field(CREAM), disc(15, 10, 5, "#cd2e3a"), ["M10.84 7.23A2.5 2.5 0 0 0 15 10A2.5 2.5 0 0 1 19.16 12.77A5 5 0 0 1 10.84 7.23Z", "#0047a0"], gram(6.4, 4.3, -56, [false, false, false]), gram(23.6, 4.3, 56, [true, false, true]), gram(6.4, 15.7, 56, [false, true, false]), gram(23.6, 15.7, -56, [true, true, true])],
  AU: [field("#012169"), ...jack(15, 10), star(7.5, 15.2, 2.3, CREAM, { tips: 7, inner: 0.45 }), ...SOUTH.map(([x, y]) => star(x, y, 1.3, CREAM, { tips: 7, inner: 0.45 })), star(24.2, 11, 0.8, CREAM)],
  NZ: [field("#012169"), ...jack(15, 10), ...SOUTH.flatMap(([x, y]) => [star(x, y, 1.7, CREAM), star(x, y, 1.1, "#c8102e")])],
  IN: [...rows("#ff9933", CREAM, "#138808"), ring(15, 10, 2.4, "#000080", 0.6), ["M15 7.6V12.4M12.6 10H17.4M13.3 8.3L16.7 11.7M13.3 11.7L16.7 8.3", "#000080", 0.35]],
  ID: rows("#e70011", CREAM),
  MY: [...stripes(14, "#cc0001", CREAM), box(0, 0, 15, 11.43, "#010066"), ...moon(6, 5.7, 3.7, "#ffcc00", "#010066"), star(10.2, 5.7, 2.7, "#ffcc00", { tips: 14, inner: 0.5 })],
  PK: [field("#01411c"), box(0, 0, 7.5, 20, CREAM), disc(18.4, 10.4, 5, CREAM), disc(19.9, 9, 4.5, "#01411c"), star(21.6, 7, 1.8, CREAM, { turn: 40 })],
  JO: [...rows(BLACK, CREAM, "#007a3d"), wedge(14, "#ce1126"), star(4.8, 10, 1.6, CREAM, { tips: 7, inner: 0.5 })],
  LB: [...rows("#ed1c24", [CREAM, 2], "#ed1c24"), [CEDAR, "#00a651"]],
  SA: [field("#165d31"), ["M8 14H20.5M20.5 12.9V15.1M20.5 14H22", CREAM, 0.8], ["M8 10.4C9.6 11.6 10.4 10.2 10.3 7.2M12 10.6V6.4M13.7 7.6C13.4 10.8 15.6 11 16 9.2V6.6M17.8 10.6V6.4M19.5 8C19.5 11 22 10.8 22 7.2", CREAM, 0.9]],
  IQ: [...rows("#ce1126", CREAM, BLACK), ["M9.4 11.2C10.8 12 11.4 11 11.3 8.7M13 11.3V8.5M14.6 9.2C14.5 11.5 16.3 11.5 16.5 10V8.6M18.2 11.3V8.5M19.6 11.2H20.8V8.7", "#007a3d", 0.9]],
  PS: [...rows(BLACK, CREAM, "#007a3d"), wedge(10, "#ce1126")],
  // Europa
  PT: [...cols(["#046a38", 2], ["#da291c", 3]), ring(12, 10, 3.6, "#ffe900", 1), shield(12, 10, 0.72, CREAM), shield(12, 10, 0.44, "#da291c")],
  ES: [...rows("#aa151b", ["#f1bf00", 2], "#aa151b"), shield(9.5, 10.2, 0.62, "#aa151b"), box(8.3, 6.6, 2.4, 0.9, "#aa151b"), box(6.2, 7.8, 0.8, 4.4, "#c9a26b"), box(12, 7.8, 0.8, 4.4, "#c9a26b")],
  FR: cols("#0055a4", CREAM, "#ef4135"),
  DE: rows("#000", "#dd0000", "#ffce00"),
  GB: jack(),
  IE: cols("#169b62", CREAM, "#ff883e"),
  NL: rows("#ae1c28", CREAM, "#21468b"),
  BE: cols("#000", "#fae042", "#ed2939"),
  LU: rows("#ed2939", CREAM, "#00a1de"),
  CH: [field("#da291c"), ["M15 4.5V15.5M9.5 10H20.5", CREAM, 3.4]],
  AT: rows("#c8102e", CREAM, "#c8102e"),
  IT: cols("#008c45", "#f4f5f0", "#cd212a"),
  DK: nordic("#c8102e", CREAM),
  SE: nordic("#006aa7", "#fecc02"),
  NO: nordic("#ba0c2f", CREAM, "#00205b"),
  FI: nordic(CREAM, "#003580"),
  IS: nordic("#02529c", CREAM, "#dc1e35"),
  PL: rows(CREAM, "#dc143c"),
  CZ: [...rows(CREAM, "#d7141a"), wedge(15, "#11457e")],
  SK: [...rows(CREAM, "#0b4ea2", "#ee1c25"), shield(10, 10.2, 1.5, CREAM), shield(10, 10.1, 1.25, "#ee1c25"), ["M10 6.6V13M8.2 8.2H11.8M7.6 10.2H12.4", CREAM, 0.95], ["M7.5 12.6Q8.7 11.2 10 12.4Q11.3 11.2 12.5 12.6Q11.7 14.1 10 14.7Q8.3 14.1 7.5 12.6Z", "#0b4ea2"]],
  HU: rows("#ce2939", CREAM, "#477050"),
  RO: cols("#002b7f", GOLD, "#ce1126"),
  MD: [...cols("#0046ae", "#ffd200", "#cc092f"), eagle(15, 9.6, 0.62, "#a77b3b"), shield(15, 10, 0.5, "#cc092f")],
  BG: rows(CREAM, "#00966e", "#d62612"),
  GR: [...stripes(9, "#0d5eaf", CREAM), box(0, 0, 11.11, 11.11, "#0d5eaf"), ["M5.55 0V11.11M0 5.55H11.11", CREAM, 2.22]],
  TR: [field("#e30a17"), disc(10.8, 10, 5, CREAM), disc(12.1, 10, 4, "#e30a17"), star(17.3, 10, 2.6, CREAM, { turn: -90 })],
  RS: [...rows("#c6363c", "#0c4076", CREAM), shield(10.5, 9.8, 1.1, CREAM), shield(10.5, 9.7, 0.92, "#c6363c"), eagle(10.5, 9.4, 0.4, CREAM)],
  HR: [...rows("#f00", CREAM, "#171796"), shield(15, 10, 1.35, "#f00"), ...[[0, 1], [0, 3], [1, 0], [1, 2], [2, 1], [2, 3], [3, 2]].map(([r, c]) => box(10.95 + c * 2.02, 5.4 + r * 2.02, 2.02, 2.02, CREAM))],
  SI: [...rows(CREAM, "#005da4", "#ed1c24"), shield(8, 6.9, 0.95, "#ed1c24"), shield(8, 6.8, 0.8, "#005da4"), ["M5.9 8L7 6.7L8 5L9 6.7L10.1 8Q9.4 9.2 8 9.7Q6.6 9.2 5.9 8Z", CREAM]],
  BA: [field("#002395"), ["M8 0H23V20Z", "#fecb00"], ...Array.from({ length: 7 }, (_, i) => star(5.6 + i * 2.15, 1.4 + i * 2.87, 1.15, CREAM))],
  MK: [field("#d20000"), ["M0 0H4.5L15 10L25.5 0H30L15 10L30 20H25.5L15 10L4.5 20H0L15 10ZM0 8V12L15 10ZM30 8V12L15 10ZM13 0H17L15 10ZM13 20H17L15 10Z", "#ffe600"], disc(15, 10, 3.7, "#d20000"), disc(15, 10, 3, "#ffe600")],
  ME: [field("#d3ae3b"), box(1.1, 1.1, 27.8, 17.8, "#c40308"), eagle(15, 9.8, 1.05, "#d3ae3b"), shield(15, 10.4, 0.55, "#1d5e91")],
  AL: [field("#e41e20"), eagle(15, 9.8, 1.25, BLACK)],
  XK: [field("#244aa5"), ["M14.6 7.2L17 8.4L19.3 10.2L17.6 12L17.9 13.9L15.6 15.7L14.2 13.7L11.7 12.7L11.2 10.3L13.3 9.3Z", "#d0a650"], ...wheel(6, 15, 12, 8, 1, CREAM, -46, 46)],
  LT: rows("#fdb913", "#006a44", "#c1272d"),
  LV: rows(["#9e3039", 2], CREAM, ["#9e3039", 2]),
  EE: rows("#0072ce", BLACK, CREAM),
  IL: [field(CREAM), box(0, 2, 30, 2.8, "#0038b8"), box(0, 15.2, 30, 2.8, "#0038b8"), [loop([[15, 6.4], [18.1, 11.8], [11.9, 11.8]]) + loop([[15, 13.6], [18.1, 8.2], [11.9, 8.2]]), "#0038b8", 0.8]],
  // África
  ZA: [box(0, 0, 30, 10, "#e03c31"), box(0, 10, 30, 10, "#001489"), ["M-3 -2.3L13 10L-3 22.3M13 10H31", CREAM, 6.6], ["M-3 -2.3L13 10L-3 22.3M13 10H31", "#007749", 4], ["M0 4.4L7.3 10L0 15.6Z", "#ffb81c"], ["M0 6L5.2 10L0 14Z", BLACK]],
  AO: [...rows("#cc092f", BLACK), ["M12.6 5.6A4.7 4.7 0 1 1 13 14.3", "#ffcb00", 1.3], ["M11.6 7.6L18.2 14.2", "#ffcb00", 1.1], star(14.2, 8.4, 1.7, "#ffcb00")],
  MZ: [box(0, 0, 30, 6.67, "#007168"), box(0, 6.67, 30, 6.67, CREAM), box(0, 7.4, 30, 5.2, BLACK), box(0, 13.33, 30, 6.67, "#fce100"), wedge(11.5, "#d21034"), star(4.2, 10, 3, "#fce100"), ["M2.6 11.4L6 8.6", BLACK, 0.6]],
  CV: [field("#003893"), box(0, 10, 30, 5, CREAM), box(0, 11.67, 30, 1.67, "#cf2027"), ...wheel(10, 11.25, 12.5, 5, 1.15, "#f7d116")],
  MA: [field("#c1272d"), [((r) => { const at = (i: number) => { const a = (i * 144 * Math.PI) / 180; return [15 + r * Math.sin(a), 10.4 - r * Math.cos(a)] as const; }; return loop([0, 1, 2, 3, 4].map(at)); })(4.6), "#006233", 1]],
  DZ: [box(0, 0, 15, 20, "#006233"), box(15, 0, 15, 20, CREAM), ["M18.8 6.7A5 5 0 1 0 18.8 13.3A4 4 0 1 1 18.8 6.7Z", "#d21034"], star(18, 10, 2.1, "#d21034", { turn: -90 })],
  TN: [field("#e70013"), disc(15, 10, 5, CREAM), disc(15.2, 10, 3.6, "#e70013"), disc(16.2, 10, 2.9, CREAM), star(16.4, 10, 1.8, "#e70013", { turn: -90 })],
  EG: [...rows("#ce1126", CREAM, BLACK), eagle(15, 9.8, 0.56, "#c09300")],
  NG: cols("#008751", CREAM, "#008751"),
};
