/**
 * O escudo de quem não tem arquivo, num quadro de 100 por 108. As mesmas camadas no placar (SVG) e no uniforme da partida (canvas).
 *
 * Cada clube tem quatro escolhas: o formato, a partição do campo, a figura, tirada do nome dele, e o tom. O menor uso tem 18 px, por
 * isso não há linha fina. É desenho do jogo: não imita a marca verdadeira de ninguém.
 */
export interface CrestClub { id?: string; tag: string; primaryColor: string; secondaryColor: string; accentColor: string; /** O que a pessoa desenhou para o clube dela. Vence o da lista. */ crest?: CrestLook }

export interface CrestLayer {
  d: string;
  fill?: string;
  line?: string;
  width?: number;
  /** Só aparece dentro do formato. */
  inside?: true;
  /** Figura: vem de um quadro de 64 com o meio em zero para este ponto, neste tamanho. */
  at?: readonly [x: number, y: number, scale: number];
}

export interface CrestArt {
  /** O contorno que corta as camadas de dentro. Nulo na figura solta. */
  shape: string | null;
  layers: CrestLayer[];
  text: { value: string; x: number; y: number; size: number; fill: string } | null;
}

// ─── Geometria ───────────────────────────────────────────────────────────────

const fix = (v: number) => Math.round(v * 10) / 10;
/** Ponto a `r` do centro; 0 grau é para cima, no sentido do relógio. */
const polar = (r: number, deg: number) => `${fix(r * Math.sin((deg * Math.PI) / 180))} ${fix(-r * Math.cos((deg * Math.PI) / 180))}`;
const loop = (points: string[]) => `M${points.join('L')}Z`;
const poly = (sides: number, r: number, turn = 0) => loop(Array.from({ length: sides }, (_, i) => polar(r, turn + (i * 360) / sides)));
const star = (tips: number, out: number, inn: number, turn = 0) =>
  loop(Array.from({ length: tips * 2 }, (_, i) => polar(i % 2 ? inn : out, turn + (i * 180) / tips)));
const dot = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
/** Uma roda de dentes: cada passo sobe reto de `inn` a `out` e volta. `lean` inclina o dente, como na serra. */
const cog = (teeth: number, out: number, inn: number, lean = 0) => loop(Array.from({ length: teeth }, (_, i) => {
  const [a, step] = [(i * 360) / teeth, 360 / teeth];
  return [polar(inn, a), polar(out, a + step * (0.12 + lean)), polar(out, a + step * (0.42 + lean * 0.4)), polar(inn, a + step * 0.55)].join('L');
}));
type Points = readonly (readonly [number, number])[];
/** A mesma peça, dada por pontos, repetida em volta do centro. */
const around = (times: number, points: Points, turn = 0) => Array.from({ length: times }, (_, i) => {
  const [c, s] = [Math.cos(((turn + (i * 360) / times) * Math.PI) / 180), Math.sin(((turn + (i * 360) / times) * Math.PI) / 180)];
  return loop(points.map(([x, y]) => `${fix(x * c - y * s)} ${fix(x * s + y * c)}`));
}).join('');

// ─── Formatos: contorno, meio e tamanho da figura ────────────────────────────

const SHAPES = {
  escudo: ['M50 5C62 11 78 14 93 14V52C93 76 74 94 50 104C26 94 7 76 7 52V14C22 14 38 11 50 5Z', 50, 51, 0.94],
  reto: ['M9 8H91V54C91 76 72 94 50 104C28 94 9 76 9 54Z', 50, 49, 0.96],
  roda: ['M4 54a46 46 0 1 0 92 0a46 46 0 1 0-92 0Z', 50, 54, 0.98],
  hexa: ['M50 4L93 28V80L50 104L7 80V28Z', 50, 54, 0.98],
  faixa: ['M10 6H90V102L50 84L10 102Z', 50, 45, 0.94],
  losango: ['M50 3L97 54L50 105L3 54Z', 50, 54, 0.8],
  quadro: ['M22 8H78A14 14 0 0 1 92 22V86A14 14 0 0 1 78 100H22A14 14 0 0 1 8 86V22A14 14 0 0 1 22 8Z', 50, 54, 1],
  folha: ['M50 4C70 20 94 26 94 54C94 80 72 95 50 105C28 95 6 80 6 54C6 26 30 20 50 4Z', 50, 55, 0.92],
  solto: [null, 50, 54, 1.5],
} as const satisfies Record<string, readonly [d: string | null, x: number, y: number, scale: number]>;
export type CrestShape = keyof typeof SHAPES;

// ─── Partições do campo, desenhadas por cima da cor de fundo ─────────────────

const PARTS = {
  liso: '',
  meio: 'M50 0H100V108H50Z',
  banda: 'M0 108L100 0V108Z',
  base: 'M0 62H100V108H0Z',
  topo: 'M0 0H100V28H0Z',
  faixas: 'M0 22H100V42H0ZM0 64H100V84H0Z',
  palas: 'M22 0H40V108H22ZM60 0H78V108H60Z',
  tira: 'M0 78L100 6V46L0 118Z',
  asna: 'M0 108V84L50 40L100 84V108Z',
  raios: around(8, [[0, 0], [-15, -90], [15, -90]]),
} as const satisfies Record<string, string>;
export type CrestPart = keyof typeof PARTS;

// ─── Figuras, num quadro de 64 com o meio em zero ────────────────────────────

interface Figure {
  fill?: string;
  line?: string;
  width?: number;
  /** Vinco: linha na cor do campo, por cima da figura. */
  cut?: string;
}
const SWORD: Points = [[0, -37], [4, -29], [4, 11], [11, 11], [11, 17], [3, 17], [3, 29], [-3, 29], [-3, 17], [-11, 17], [-11, 11], [-4, 11], [-4, -29]];
const SLASH: Points = [[-3, -34], [4, -12], [5, 8], [-2, 34], [-5, 10], [-5, -10]];

const FIGURES = {
  chama: { fill: 'M3-32C6-19 24-11 24 9A24 23 0 0 1-24 9C-24-2-17-8-15-19C-9-15-7-11-6-6C2-12 5-21 3-32ZM0 26C6 26 10 21 10 15C10 8 3 5 1-3C-5 3-10 8-10 15C-10 21-6 26 0 26Z' },
  estrela: { fill: star(5, 33, 14) },
  rosa: { fill: star(4, 33, 9) + dot(0, 0, 4) },
  sol: { fill: dot(0, 0, 13) + around(12, [[-3.6, -18], [0, -32], [3.6, -18]]) },
  lua: { fill: 'M13-29A31 31 0 1 0 29 15A25 25 0 0 1 13-29Z' },
  luacheia: { fill: `M8-30A30 30 0 1 0 29 12A24 24 0 0 1 8-30Z${loop(['19 -30', '22.5 -20.5', '32 -17', '22.5 -13.5', '19 -4', '15.5 -13.5', '6 -17', '15.5 -20.5'])}` },
  gota: { fill: 'M0-32C10-14 23-4 23 9A23 22 0 0 1-23 9C-23-4-10-14 0-32ZM-13 9C-13 17-7 22 0 22V16C-4 16-7 13-7 9Z' },
  raio: { fill: 'M9-33L-21 6H-4L-10 33L21-9H3Z' },
  serra: { fill: cog(12, 32, 23, 0.25) + dot(0, 0, 8) },
  cadeado: { fill: 'M-22-4H22V30H-22ZM-4 8H4V20H-4Z', line: 'M-13-4V-14A13 13 0 0 1 13-14V-4', width: 7 },
  espadas: { fill: around(1, SWORD, 42) + around(1, SWORD, -42) },
  mira: { fill: `${dot(0, 0, 25)}${dot(0, 0, 18)}${dot(0, 0, 5)}`, line: 'M0-34V-14M0 14V34M-34 0H-14M14 0H34', width: 7 },
  asas: { fill: 'M0 31L-7 9C-19 13-28 5-33-14C-25-8-20-7-15-8C-23-14-26-21-26-31C-17-21-9-15-5-7L0-18L5-7C9-15 17-21 26-31C26-21 23-14 15-8C20-7 25-8 33-14C28 5 19 13 7 9Z' },
  eclipse: { fill: dot(0, 0, 31) + dot(4, -4, 21) },
  bandeira: { fill: 'M-22-32H-14V32H-22ZM-11-29H29L17-12L29 5H-11Z' },
  subida: { fill: 'M-30 14L-10-6L2 6L18-10L11-17H32V4L25-3L2 20L-10 8L-23 21Z' },
  galo: { fill: 'M-7-20C-12-30-2-34 1-27C4-34 13-31 10-23C15-26 20-20 15-15L23-7L14-5C16 10 9 24-4 32H-24C-14 20-18-6-7-20ZM5-14a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z' },
  vela: { fill: 'M-3-33V10H-27C-25-9-15-24-3-33ZM4-25C16-16 23-4 25 10H4ZM-32 16H32C28 27 19 31 10 31H-10C-19 31-28 27-32 16Z' },
  infinito: { line: 'M0 0C-7-10-12-14-18-14A14 14 0 1 0-18 14C-12 14-7 10 0 0C7-10 12-14 18-14A14 14 0 1 1 18 14C12 14 7 10 0 0Z', width: 9 },
  omega: { line: 'M-26 25H-10V20C-19 14-23 6-23-4A23 23 0 0 1 23-4C23 6 19 14 10 20V25H26', width: 10 },
  martelo: { fill: 'M-28-29H15L28-17V-6H-28ZM-7-2H7V32H-7Z' },
  escada: { fill: 'M-31-27H-13V-10H4V6H20V21H32V32H-31Z' },
  quasar: { fill: dot(0, 0, 9) + 'M-3.5-33H3.5L2-13H-2ZM-3.5 33H3.5L2 13H-2Z', line: 'M-11-7C-32 4-34 15-24 15C-12 15 34-6 31-12C29-16 21-14 12-9', width: 6 },
  gato: { fill: 'M-29-31L-12-17H12L29-31L31 4C31 20 17 30 0 30C-17 30-31 20-31 4ZM-20-1L-5 6C-9 11-18 9-20-1ZM20-1L5 6C9 11 18 9 20-1Z' },
  mascara: { fill: 'M-3-30V30C-20 25-28 9-28-14C-28-25-17-30-3-30ZM-23-12L-7-6L-9-1C-15 2-21-3-23-12ZM-19 9C-15 13-10 14-7 13V19C-13 19-18 15-19 9ZM23-12L7-6L9-1C15 2 21-3 23-12Z', line: 'M6-27C18-27 25-23 25-14C25 7 18 21 6 26ZM8 17C12 13 16 12 19 14', width: 5 },
  ampulheta: { fill: 'M-22-32H22V-24C22-9 8-7 8 0C8 7 22 9 22 24V32H-22V24C-22 9-8 7-8 0C-8-7-22-9-22-24Z' },
  borboleta: { fill: 'M-3-10C-9-29-31-33-33-18C-34-4-20 2-9 2C-23 4-27 17-18 24C-11 30-4 18-3 9ZM3-10C9-29 31-33 33-18C34-4 20 2 9 2C23 4 27 17 18 24C11 30 4 18 3 9Z' },
  divisas: { fill: 'M0-31L29-4V11L0-16L-29 11V-4ZM0-2L29 25V40L0 13L-29 40V25Z' },
  ondas: { line: 'M-30-14C-20-24-10-24 0-14S20-4 30-14M-30 4C-20-6-10-6 0 4S20 14 30 4M-30 22C-20 12-10 12 0 22S20 32 30 22', width: 8 },
  semteto: { fill: around(1, [[-34, -14], [0, -37], [34, -14], [29, -7], [0, -27], [-29, -7]], 14) + 'M-23 1H23V32H8V14H-8V32H-23Z' },
  xis: { fill: 'M-32-30H-12L0-13L12-30H32L11 0L32 30H12L0 13L-12 30H-32L-11 0Z' },
  leao: { fill: `${star(14, 34, 26)}${dot(0, 1, 18)}M-12-5L-3-2L-9 3ZM12-5L3-2L9 3ZM-5 5H5L0 11Z`, line: 'M0 10V14M-9 13C-7 18-1 18 0 13C1 18 7 18 9 13', width: 3 },
  pandeiro: { fill: `${dot(0, 0, 32)}${dot(0, 0, 17)}${Array.from({ length: 6 }, (_, i) => { const [x, y] = polar(24.5, i * 60).split(' ').map(Number); return dot(x, y, 4.4); }).join('')}` },
  fantasma: { fill: `M-25 31V-6A25 26 0 0 1 25-6V31L16.5 22L8 31L0 22L-8 31L-16.5 22Z${dot(-10, -6, 5.5)}${dot(10, -6, 5.5)}` },
  elmo: { fill: 'M-24 31V-2C-24-20-13-27-3-28V-34H3V-28C13-27 24-20 24-2V31H9V6L15-4H-15L-9 6V31Z' },
  palmeira: { fill: 'M-4 32C-2 16-1 4-3-8C-10-14-20-13-29-4C-28-17-18-23-8-19C-14-26-22-28-29-26C-20-34-7-32-1-22C5-32 18-33 27-25C20-27 12-25 6-19C17-22 27-15 28-2C21-12 12-14 4-9C6 4 6 16 6 32Z' },
  sorriso: { fill: `${dot(0, 0, 31)}${dot(-11, -9, 5)}${dot(11, -9, 5)}M-20 5H20C18 17 10 22 0 22C-10 22-18 17-20 5Z` },
  ramo: { fill: 'M-22 32C-34 2-14-28 29-31C33 8 8 28-13 21L-16 32ZM-15 13C-6-2 4-11 16-18C8-6-1 6-10 16Z' },
  chapeu: { fill: 'M-33 13C-17 5 17 5 33 13C24 25-24 25-33 13ZM-19 4C-21-18-14-29-7-27C-3-25 3-25 7-27C14-29 21-18 19 4C8 1-8 1-19 4Z' },
  ferradura: { fill: `M-26-32H-12C-19-8-18 17 0 17C18 17 19-8 12-32H26C37 2 26 33 0 33C-26 33-37 2-26-32Z${dot(-22, -12, 2.6)}${dot(22, -12, 2.6)}${dot(-22, 5, 2.6)}${dot(22, 5, 2.6)}${dot(-13, 20, 2.6)}${dot(13, 20, 2.6)}` },
  garras: { fill: [-19, 0, 19].map((x, i) => around(1, SLASH.map(([a, b]) => [a + x, b + (i - 1) * -2] as const), 18)).join('') },
  cutelo: { fill: around(1, [[-33, -15], [4, -15], [4, 15], [-25, 15], [-31, 9]], 45) + around(1, [[9, -15], [34, -15], [34, -4], [9, -4]], 45) },
  eme: { fill: 'M-30 28V-28H-16L0-3L16-28H30V28H17V-4L0 21L-17-4V28Z' },
  coroa: { fill: 'M-28 14L-33-19L-14-3L0-29L14-3L33-19L28 14ZM-27 19H27V28H-27Z' },
  runa: { line: 'M-12-31V31M-12-26L14-8L-12 8M-2 4L16 30', width: 9 },
  quaxinim: { fill: `M-27-30L-11-18H11L27-30L32 0L12 18L0 31L-12 18L-32 0ZM-27-3L-13-10L-3 2L-13 9ZM27-3L13-10L3 2L13 9Z${dot(0, 21, 4)}` },
  machado: { fill: 'M-4.5-34H4.5V34H-4.5ZM9-20C16-20 22-25 27-32C35-17 35 3 27 18C22 11 16 6 9 6ZM-9-20C-16-20-22-25-27-32C-35-17-35 3-27 18C-22 11-16 6-9 6Z' },
  impacto: { fill: `${dot(0, 0, 32)}${dot(0, 0, 23)}${dot(0, 0, 14)}` },
  engrenagem: { fill: cog(8, 32, 23) + dot(0, 0, 11) },
  caneca: { fill: 'M-26-20C-26-32-10-34-4-27C4-35 18-30 16-20V31H-26ZM-18-10V22H-12V-10ZM-8-10V22H-2V-10ZM2-10V22H8V-10Z', line: 'M18-10H24A6 6 0 0 1 30-4V10A6 6 0 0 1 24 16H18', width: 6 },
  avante: { fill: 'M-32-27H-15L7 0L-15 27H-32L-10 0ZM-3-27H14L36 0L14 27H-3L19 0Z' },
  bufalo: { fill: 'M-14-10C-25-8-30-16-26-31C-38-18-36 4-17 5L-10 26C-6 33 6 33 10 26L17 5C36 4 38-18 26-31C30-16 25-8 14-10C6-15-6-15-14-10ZM-8 19H-2V25H-8ZM2 19H8V25H2Z' },
  roseta: { fill: around(6, [[0, -3], [-11, -20], [0, -33], [11, -20]]) + around(6, [[0, -10], [-3, -18], [0, -22], [3, -18]], 30) },
  javali: { fill: `M-31-31L-14-20C-6-23 6-23 14-20L31-31L28-9C29 3 22 11 14 15L11 31H-11L-14 15C-22 11-29 3-28-9ZM-20-9L-6-4L-17 1ZM20-9L6-4L17 1Z${dot(-5, 22, 3.2)}${dot(5, 22, 3.2)}M-17 20C-24 21-30 15-31 5C-37 18-31 31-16 31ZM17 20C24 21 30 15 31 5C37 18 31 31 16 31Z` },
  barbatana: { fill: 'M-30 14C-18-8-4-24 20-32C12-14 14 2 26 14ZM-32 20C-22 16-12 26 0 20S22 16 32 20V28C22 24 12 34 0 28S-22 24-32 28Z' },
  pneu: { fill: cog(18, 33, 29) + dot(0, 0, 18) + star(5, 14, 6) },
  ve: { fill: 'M-33-28H-15L0 8L15-28H33L8 30H-8Z' },
  volta: { line: 'M20-14A24 24 0 1 0 24 6', width: 9, fill: 'M29-31V-4H3Z' },
  mesa: { fill: 'M-27-30H-19V30H-27ZM-4-30H4V30H-4ZM19-30H27V30H19ZM-31 4H-15V15H-31ZM-8-16H8V-5H-8ZM15 10H31V21H15Z' },
  compasso: { line: 'M0-27L-21 25M0-27L21 25', width: 7, fill: `${dot(0, -27, 6)}M-32-6L0 26L32-6V7L0 38L-32 7Z` },
  pico: { fill: 'M0-32L33 29H15L0 1L-15 29H-33ZM0 11L9 29H-9Z' },
  porca: { fill: `${poly(6, 33, 30)}${dot(0, 0, 18)}${dot(0, 0, 9)}` },
  quincunce: { fill: [dot(0, 0, 12), ...[-21, 21].flatMap((x) => [-21, 21].map((y) => dot(x, y, 8.5)))].join('') },
  espiral: { line: 'M3-1A6 6 0 1 0-6 5C-1 15 17 9 15-5C12-23-13-24-20-8C-28 12-8 30 11 25', width: 7 },
  relogio: { fill: dot(0, 0, 32) + dot(0, 0, 24) + 'M-3.5-19H3.5V3.5H-3.5Z', line: 'M0 2L9 11', width: 6 },
  espada: { fill: 'M0-36L7-26V9H-7V-26ZM-20 12H20V20H-20ZM-4 23H4V30H-4Z' + dot(0, 34, 4) },
  montanha: { fill: 'M-34 27L-12-22L0 0L10-14L34 27ZM-12-10L-19 5L-12 1L-6 6L-4 4Z' },
  caveira: { fill: `M0-31A28 26 0 0 1 28-5C28 6 22 11 17 14V21H7V29H-7V21H-17V14C-22 11-28 6-28-5A28 26 0 0 1 0-31Z${dot(-11, -4, 7)}${dot(11, -4, 7)}M0 5L5 13H-5Z` },
  paleto: { fill: `M-12-33L-33-23V33H33V-23L12-33L0 4Z${dot(0, 15, 2.8)}${dot(0, 25, 2.8)}M-5-33H5L3-25L6-9L0 0L-6-9L-3-25Z`, cut: 'M-15-31L-23-14L-15-11L-2 9M15-31L23-14L15-11L2 9' },
  catavento: { fill: around(4, [[0, 0], [0, -33], [15, -26], [18, -14]]) },
  torre: { fill: 'M-27-31H-15V-21H-6V-31H6V-21H15V-31H27V-8H20V31H8V16A8 8 0 0 0-8 16V31H-20V-8H-27Z' },
  venda: { fill: 'M-33-14C-20-20-8-16 0-9C8-16 20-20 33-14C34 4 22 16 9 14L0 5L-9 14C-22 16-34 4-33-14ZM-23-5C-16-9-10-7-6-2C-12 3-20 2-23-5ZM23-5C16-9 10-7 6-2C12 3 20 2 23-5Z' },
  broto: { fill: 'M-3 6C-5-14-17-24-33-22C-32-4-19 7-3 6ZM3-2C5-20 17-31 33-30C32-12 19-1 3-2ZM-3.5 2H3.5V20H-3.5ZM-20 21H20C17 31 9 34 0 34C-9 34-17 31-20 21Z' },
  ankh: { fill: 'M0-34C12-34 17-24 14-14C12-7 7-3 5-1H25V9H5V33H-5V9H-25V-1H-5C-7-3-12-7-14-14C-17-24-12-34 0-34ZM0-25C-6-25-8-19-6-14C-5-10-2-7 0-5C2-7 5-10 6-14C8-19 6-25 0-25Z' },
  nos: { line: 'M-19-19V19M-19-19L19 19M19-19V19', width: 6, fill: dot(-19, -21, 9) + dot(-19, 21, 9) + dot(19, -21, 9) + dot(19, 21, 9) },
  elos: { line: `${dot(-11, 0, 18)}${dot(11, 0, 18)}`, width: 8 },
  visor: { line: 'M-14-29H-29V-14M14-29H29V-14M-14 29H-29V14M14 29H29V14', width: 8, fill: dot(0, 0, 10) },
  olho: { fill: `M-34 0C-20-20 20-20 34 0C20 20-20 20-34 0ZM-20 0C-11 11 11 11 20 0C11-11-11-11-20 0Z${dot(0, 0, 8)}` },
  leque: { fill: 'M0 26L-33 4A40 40 0 0 1 33 4Z', cut: 'M0 26L-23-12M0 26L-8-20M0 26L8-20M0 26L23-12M-14 16A17 17 0 0 1 14 16' },
  pergunta: { line: 'M-14-17C-13-34 17-34 15-13C14-1 0-2 0 11', width: 10, fill: dot(0, 27, 6.5) },
  cubo: { fill: poly(6, 34), cut: 'M0 0V34M0 0L-29.4-17M0 0L29.4-17' },
  cifrao: { line: 'M14-15C10-24-15-25-15-11C-15 3 15-3 15 11C15 25-10 24-15 14M0-34V34', width: 8 },
  esse: { line: 'M18-18C13-31-19-32-19-14C-19 2 19-2 19 14C19 32-13 31-19 18', width: 13 },
} as const satisfies Record<string, Figure>;
export type CrestFigure = keyof typeof FIGURES;

// ─── Cada clube sem arquivo ──────────────────────────────────────────────────

/** cheio: campo na cor do clube. escuro: campo escuro com aro e figura na cor. */
type Tone = 'cheio' | 'escuro';
/** Sem figura, o escudo leva a sigla. */
type Look = readonly [CrestShape, CrestPart, CrestFigure | null, Tone];
/** As mesmas quatro escolhas, com nome: é o que o save guarda. */
export interface CrestLook { shape: CrestShape; part: CrestPart; figure: CrestFigure | null; tone: Tone }
export const CREST_SHAPES = Object.keys(SHAPES) as CrestShape[];
export const CREST_PARTS = Object.keys(PARTS) as CrestPart[];
export const CREST_FIGURES = Object.keys(FIGURES) as CrestFigure[];
export const CREST_TONES: readonly Tone[] = ['cheio', 'escuro'];
/** O save pode ter vindo de outra versão, ou mexido à mão: escolha que não existe não derruba a tela. */
const known = (l: CrestLook | undefined): Look | null =>
  l && l.shape in SHAPES && l.part in PARTS && (l.figure === null || l.figure in FIGURES) ? [l.shape, l.part, l.shape === 'solto' ? (l.figure ?? 'estrela') : l.figure, l.tone] : null;

const LOOKS: Record<string, Look | undefined> = {
  '100thieves': ['quadro', 'banda', null, 'cheio'], eternalfire: ['escudo', 'liso', 'chama', 'cheio'], luminosity: ['roda', 'liso', 'sol', 'escuro'],
  sharks: ['folha', 'liso', 'gota', 'cheio'], '3dmax': ['hexa', 'meio', 'olho', 'cheio'], bbl: ['reto', 'topo', null, 'escuro'],
  saw: ['solto', 'liso', 'serra', 'cheio'], private: ['escudo', 'liso', 'cadeado', 'escuro'], iberiansoul: ['roda', 'liso', 'leque', 'cheio'],
  chinggiswarriors: ['roda', 'liso', 'espadas', 'escuro'], nexus: ['hexa', 'liso', 'nos', 'cheio'], fokus: ['quadro', 'liso', 'visor', 'cheio'],
  unity: ['roda', 'meio', 'elos', 'cheio'], blackphoenix: ['solto', 'liso', 'asas', 'cheio'], wbt: ['faixa', 'faixas', null, 'cheio'],
  nexvoid: ['solto', 'liso', 'eclipse', 'cheio'], rbls: ['faixa', 'banda', 'bandeira', 'escuro'], hypetech: ['hexa', 'banda', 'raio', 'cheio'],
  pure: ['roda', 'liso', 'gota', 'escuro'], '5star': ['escudo', 'meio', 'estrela', 'cheio'], luntiki: ['roda', 'liso', 'lua', 'cheio'],
  sportsbetexpert: ['quadro', 'liso', 'subida', 'cheio'], galorys: ['escudo', 'banda', 'galo', 'cheio'], barca: ['reto', 'base', 'vela', 'cheio'],
  infinite: ['hexa', 'liso', 'infinito', 'escuro'], omega: ['roda', 'liso', 'omega', 'escuro'], brute: ['reto', 'liso', 'martelo', 'cheio'],
  basementboys: ['quadro', 'liso', 'escada', 'cheio'], quazar: ['roda', 'liso', 'quasar', 'escuro'], lazercats: ['solto', 'liso', 'gato', 'cheio'],
  alterego: ['escudo', 'meio', 'mascara', 'escuro'], lag: ['faixa', 'liso', 'ampulheta', 'cheio'], nt: ['losango', 'meio', null, 'cheio'],
  butterfly: ['solto', 'liso', 'borboleta', 'cheio'], acend: ['hexa', 'liso', 'divisas', 'cheio'], pcific: ['roda', 'topo', 'ondas', 'cheio'],
  withoutaroof: ['faixa', 'liso', 'semteto', 'cheio'], baks: ['roda', 'liso', 'cifrao', 'cheio'], xmeta: ['quadro', 'banda', 'xis', 'cheio'],
  leo: ['solto', 'liso', 'leao', 'cheio'], aimclub: ['roda', 'liso', 'mira', 'cheio'], lunacy: ['quadro', 'liso', 'luacheia', 'escuro'],
  maybe: ['folha', 'liso', 'pergunta', 'cheio'], turmadopagode: ['solto', 'liso', 'pandeiro', 'cheio'], spectre: ['quadro', 'liso', 'fantasma', 'escuro'],
  illyrians: ['reto', 'palas', 'elmo', 'cheio'], thelastresort: ['roda', 'base', 'palmeira', 'cheio'], famalicao: ['reto', 'palas', null, 'cheio'],
  enjoy: ['solto', 'liso', 'sorriso', 'cheio'], lowcortisol: ['folha', 'liso', 'ramo', 'cheio'], ww: ['hexa', 'asna', null, 'cheio'],
  noirverse: ['faixa', 'liso', 'chapeu', 'escuro'], balkanoutlaws: ['reto', 'liso', 'ferradura', 'cheio'], bushidowildcats: ['quadro', 'liso', 'garras', 'cheio'],
  offchops: ['quadro', 'liso', 'cutelo', 'cheio'], mellren: ['escudo', 'topo', 'eme', 'cheio'], prestige: ['roda', 'liso', 'coroa', 'escuro'],
  runeeaters: ['losango', 'liso', 'runa', 'escuro'], procyon: ['solto', 'liso', 'quaxinim', 'cheio'], axorfy: ['escudo', 'liso', 'machado', 'cheio'],
  groundzero: ['solto', 'liso', 'impacto', 'cheio'], donstu: ['hexa', 'liso', 'engrenagem', 'cheio'], kappabar: ['quadro', 'liso', 'caneca', 'cheio'],
  naocopulas: ['folha', 'faixas', null, 'cheio'], rooster: ['roda', 'liso', 'galo', 'escuro'], nordicpartners: ['roda', 'meio', 'rosa', 'cheio'],
  overtakesector: ['quadro', 'tira', 'avante', 'cheio'], '6yubojlbl': ['escudo', 'liso', 'bufalo', 'cheio'], misa: ['quadro', 'banda', null, 'cheio'],
  kaleido: ['solto', 'liso', 'roseta', 'cheio'], iowastormboar: ['escudo', 'topo', 'javali', 'cheio'], isurus: ['roda', 'base', 'barbatana', 'cheio'],
  borracheiros: ['solto', 'liso', 'pneu', 'cheio'], vexar: ['hexa', 'liso', 've', 'escuro'], regain: ['roda', 'liso', 'volta', 'escuro'],
  lilmix: ['quadro', 'liso', 'mesa', 'cheio'], honved: ['escudo', 'faixas', null, 'cheio'], masonic: ['escudo', 'liso', 'compasso', 'escuro'],
  alka: ['folha', 'liso', 'pico', 'cheio'], nutorious: ['solto', 'liso', 'porca', 'cheio'], quintessencia: ['quadro', 'liso', 'quincunce', 'cheio'],
  mindfreak: ['roda', 'liso', 'espiral', 'cheio'], meianoite: ['escudo', 'liso', 'relogio', 'cheio'], sinqu: ['faixa', 'liso', 'esse', 'cheio'],
  theunit: ['solto', 'liso', 'cubo', 'cheio'], walczaki: ['escudo', 'meio', 'espada', 'cheio'], berg: ['hexa', 'liso', 'montanha', 'cheio'],
  gremio: ['roda', 'faixas', null, 'cheio'], yourend: ['faixa', 'liso', 'caveira', 'cheio'], jogadeterno: ['reto', 'liso', 'paleto', 'cheio'],
  losninos: ['roda', 'liso', 'catavento', 'cheio'], fortress: ['reto', 'topo', 'torre', 'cheio'], villainous: ['escudo', 'liso', 'venda', 'cheio'],
  sementesdomal: ['folha', 'liso', 'broto', 'escuro'], exodia: ['faixa', 'liso', 'ankh', 'escuro'],
};

// ─── Cores ───────────────────────────────────────────────────────────────────

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
const light = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contraste entre duas cores, de 1 a 21. */
export const crestContrast = (a: string, b: string): number => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
/** A figura tem de se ler no campo em qualquer tamanho. */
export const CREST_READS = 3;

const WHITE = '#ffffff';
const HEX = /^#[0-9a-f]{6}$/i;
const sure = (hex: string, or: string) => (HEX.test(hex) ? hex : or);
/** A segunda cor do clube, quando ele tem uma de verdade, depois as outras: a primeira que se lê nos dois lados do campo. */
const readable = (fields: string[], colors: string[]) => {
  const worst = (c: string) => Math.min(...fields.map((f) => crestContrast(c, f)));
  return colors.find((c) => worst(c) >= CREST_READS) ?? colors.reduce((a, b) => (worst(b) > worst(a) ? b : a));
};

// ─── Montagem ────────────────────────────────────────────────────────────────

const WIDE: Record<string, number | undefined> = { W: 1.08, M: 0.94, N: 0.8, O: 0.82, Q: 0.82, G: 0.8, D: 0.78, I: 0.34, J: 0.62, L: 0.6, E: 0.64, F: 0.62, '1': 0.5 };
/** Largura da sigla em letras de altura 1, no peso da marca. */
const width = (text: string) => [...text].reduce((s, c) => s + (WIDE[c] ?? 0.73), 0);

/** Clube que não está na lista, como a org fundada pela pessoa: a sigla decide o formato, e não muda de tela para tela. */
const PLAIN: Look[] = [
  ['escudo', 'meio', null, 'cheio'], ['reto', 'topo', null, 'escuro'], ['hexa', 'banda', null, 'cheio'], ['roda', 'base', null, 'cheio'],
  ['quadro', 'tira', null, 'cheio'], ['folha', 'asna', null, 'cheio'], ['faixa', 'meio', null, 'escuro'],
];
const plainLook = (tag: string) => PLAIN[[...tag].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7) % PLAIN.length];

const lookOf = (club: CrestClub): Look => known(club.crest) ?? LOOKS[club.id ?? ''] ?? plainLook(club.tag);
/** De onde o editor começa: o desenho que o clube tem hoje. */
export function crestLook(club: CrestClub): CrestLook {
  const [shape, part, figure, tone] = lookOf(club);
  return { shape, part, figure, tone };
}

/** Quem tem escudo escolhido à mão, para o teste cobrar a lista inteira. */
export const drawnCrests = (): string[] => Object.keys(LOOKS);

export function crestArt(club: CrestClub): CrestArt {
  const [form, part, figure, tone] = lookOf(club);
  const [shape, x, y, scale] = SHAPES[form];
  const main = sure(club.primaryColor, '#7c8794'), dark = sure(club.secondaryColor, '#0b0e14'), second = sure(club.accentColor, WHITE);
  const own = second.toLowerCase() === WHITE ? [] : [second];
  const full = tone === 'cheio';
  const field = shape === null ? dark : full ? main : dark;
  const other = PARTS[part] ? (full ? mix(main, dark, 0.26) : mix(dark, main, 0.24)) : field;
  const ink = shape === null ? main : readable([field, other], full ? [...own, dark, WHITE] : [...own, main, WHITE]);
  const layers: CrestLayer[] = [];
  const art: Figure | null = figure && FIGURES[figure];
  const at = [x, y, scale] as const;
  if (shape) {
    layers.push({ d: shape, fill: field });
    if (PARTS[part]) layers.push(part === 'raios' ? { d: PARTS[part], fill: other, inside: true, at: [x, y, 1] } : { d: PARTS[part], fill: other, inside: true });
    layers.push({ d: shape, line: full ? dark : main, width: 6 });
  } else if (art) {
    // Figura solta: um contorno escuro por baixo, para ela se ler também em fundo claro.
    if (art.fill) layers.push({ d: art.fill, fill: dark, line: dark, width: 6, at });
    if (art.line) layers.push({ d: art.line, line: dark, width: (art.width ?? 6) + 6, at });
  }
  if (art?.line) layers.push({ d: art.line, line: ink, width: art.width, at });
  if (art?.fill) layers.push({ d: art.fill, fill: ink, at });
  if (art?.cut) layers.push({ d: art.cut, line: field, width: 3, at });
  if (art) return { shape, layers, text: null };
  const value = club.tag.toUpperCase().slice(0, form === 'losango' || form === 'faixa' ? 3 : 4);
  const size = Math.min(46, ((form === 'losango' ? 58 : form === 'hexa' || form === 'roda' ? 72 : 70) * 1) / width(value));
  return { shape, layers, text: { value, x, y: fix(y + size * 0.36), size: fix(size), fill: ink } };
}

/** O mesmo escudo num canvas, com `h` pixels de altura, o meio em `x` e o alto em `y`. */
export function paintCrest(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, club: CrestClub, x: number, y: number, h: number): void {
  const { shape, layers, text } = crestArt(club);
  ctx.save();
  ctx.translate(x - (h * 50) / 108, y);
  ctx.scale(h / 108, h / 108);
  ctx.lineJoin = 'round';
  for (const { d, fill, line, width: w = 1, inside, at } of layers) {
    const path = new Path2D(d);
    ctx.save();
    if (inside && shape) ctx.clip(new Path2D(shape));
    if (at) {
      ctx.translate(at[0], at[1]);
      ctx.scale(at[2], at[2]);
    }
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(path, 'evenodd');
    }
    if (line) {
      ctx.strokeStyle = line;
      ctx.lineWidth = w;
      ctx.stroke(path);
    }
    ctx.restore();
  }
  if (text) {
    ctx.fillStyle = text.fill;
    ctx.font = `900 ${text.size}px Inter, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(text.value, text.x, text.y);
  }
  ctx.restore();
}

/** Escudos brancos: num quadro claro eles somem, então o quadro escurece. */
export const LIGHT_LOGO = /\/(astral|b8|bbl|bestia|bountyhunters|brute|eyeballers|fluxo|hotu|lag|lilmix|omega|phantom|pure|regain|runeeaters|saw|state|voca|walczaki|org-(?:evilgeniuses|north|sprout|titan))\./;
