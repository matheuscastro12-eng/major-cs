// Fuzis ocidentais: M4A4, M4A1-S e FAMAS.
import * as THREE from 'three';
import { arch, round } from './kit.ts';
import type { Kit, P2, Section } from './kit.ts';

/** Eixo do cano da família M4. */
const BORE = 4;

/** Punho A2: dedo saliente, costas retas e textura de aderência nos dois lados. */
function pistolGrip(k: Kit): void {
  k.loft([[3.9, 0.2, 1.2, 2.05, 2.7], [3.35, -2.2, 1.28, 1.8, 2.5], [2.4, -5, 1.4, 1.95, 2.5], [1.4, -7.9, 1.42, 2.1, 2.6], [0.9, -9.5, 1.45, 2.3, 2.8]], 'grip', {
    steps: 5, cap: 0.2, shape: ({ u, angle }) => (Math.sin(angle) > 0.2 ? 0.1 * Math.exp(-(((u - 0.4) / 0.06) ** 2)) * Math.sin(angle) : 0),
  });
}

/** Receptores, coronha e controles, iguais nas duas M4. */
function lower(k: Kit): void {
  // Receptor superior: corpo, trilho, defletor de cápsula e anel delta na frente.
  const half: Section = [[1.44, 2.1], [1.6, 2.75], [1.7, 3.4], [1.72, 4], [1.64, 4.6], [1.46, 5.1], [1.2, 5.52], [0.98, 5.78], [0.95, 6.25]];
  k.bar(0.1, 19.8, [...half, ...half.map(([x, y]): [number, number] => [-x, y]).reverse()], 'anodized', { bevel: 0.2, crease: 0.55 });
  k.rail(0.5, 19.6, 6.2, 'anodized');
  k.side(round([[0.3, 2.15], [19.6, 2.15], [19.6, 2.75], [0.3, 2.75]], 0.2), 3.36, 'anodized', { bevel: 0.14 });
  // Olhais dos dois pinos que unem os receptores.
  for (const f of [2.2, 18.7]) k.side(round([[f - 0.95, 0.55], [f + 0.95, 0.55], [f + 0.95, 2.3], [f - 0.95, 2.3]], 0.75), 2.95, 'anodized', { bevel: 0.16 }).pin(-1.6, 1.6, f, 1.35, 0.36, 'parkerized', 16);
  // Receptor inferior com o poço do carregador alargado na boca.
  k.side(round([[0.2, 2.2], [19.6, 2.2], [19.5, -0.2], [19.1, -3.5], [11.4, -3.5], [11.1, -1.2], [10.5, -0.5], [4.8, -0.5], [2.6, 0.3], [0.2, 0.7]], 0.45), 2.72, 'anodized', { bevel: 0.3 });
  k.side(round([[11, -2.7], [19.4, -2.7], [19.25, -3.95], [11.2, -3.95]], 0.35), 3.06, 'anodized', { bevel: 0.26 });
  k.detail(() => {
    // Rebaixo prensado do poço, dos dois lados.
    for (const s of [-1, 1]) {
      const plate = (g: number): P2[] => round([[12.2 - g, -2.2 - g], [18.4 + g, -2.2 - g], [18.6 + g, 1.4 + g], [12.2 - g, 1.4 + g]], 0.4 + g, 3);
      k.side(plate(0.18), 0.14, 'anodized', { x: s * 1.38, bevel: 0.06, hole: plate(-0.06), wear: 0.7 });
    }
  });
  k.etch('ROAD TO MAJOR', -1, 18, 0.5, 1.372, 0.4).etch('CARBINE MOD.4', -1, 18, -0.22, 1.372, 0.28).etch('CAL 5.56 MM', -1, 18, -0.72, 1.372, 0.28).etch('SN 073556', -1, 18, -1.5, 1.372, 0.34);
  // Retém do ferrolho e seletor à esquerda; botão do carregador e auxílio de fechamento à direita.
  k.side(round([[10.4, 0.5], [11.6, 0.4], [11.7, 2.3], [11.2, 3.1], [10.3, 3.1], [10.5, 2]], 0.25), 0.36, 'parkerized', { x: -1.56, bevel: 0.1 }).pin(-1.72, -1.3, 11, 1.7, 0.2, 'satin', 10);
  k.detail(() => { for (let i = 0; i < 4; i++) k.block(10.5, 11.4, 2.35 + i * 0.19, 2.44 + i * 0.19, 0.06, 'void', { x: -1.75, bevel: 0 }); });
  k.pin(-1.3, -1.72, 5.6, 1.15, 0.52, 'parkerized', 18).side(round([[5.2, 0.85], [8.1, 1.05], [8.2, 1.5], [5.5, 1.55]], 0.22), 0.28, 'parkerized', { x: -1.72, bevel: 0.09 });
  k.etch('SEMI', -1, 5.2, 2, 1.4, 0.24).etch('SAFE', -1, 9.7, 1.05, 1.372, 0.24).etch('AUTO', -1, 5, -0.2, 1.372, 0.24);
  k.pin(1.3, 1.8, 10.2, 0.9, 0.55, 'parkerized', 16).pin(1.3, 1.62, 5.6, 1.15, 0.42, 'parkerized', 14);
  for (const f of [6.8, 9.1]) k.pin(-1.44, 1.44, f, 0.45, 0.24, 'satin', 12);
  k.loft([[2.6, 3.75, 0.55, 0.62, 2], [5.6, 4.35, 0.62, 0.62, 2]], 'anodized', { x: 1.7, seg: 16, steps: 2 }).pin(1.75, 2.7, 2.6, 3.7, 0.42, 'parkerized', 14);
  // Janela de ejeção com a tampa aberta e o defletor.
  k.bar(8.6, 14.8, [[1.4, 3.05], [1.67, 3.05], [1.73, 3.45], [1.745, 4], [1.67, 4.55], [1.56, 4.85], [1.3, 4.85]], 'void', { bevel: 0.02 });
  k.side(round([[8.5, 2.35], [14.9, 2.35], [14.9, 2.65], [8.5, 2.65]], 0.1), 1.1, 'anodized', { x: 2.05, bevel: 0.06 }).side(round([[5.7, 3.1], [8.4, 3.1], [8.2, 4.9], [7.2, 4.8]], 0.3), 0.9, 'anodized', { x: 1.75, bevel: 0.24 });
  pistolGrip(k);
  // Guarda-mato, gatilho e a mola do poço.
  k.strip([[4.5, -0.4], [5, -2], [5.9, -3], [8.2, -3.3], [10.4, -3], [11.2, -2.2], [11.3, -0.9]], 0.26, 1.05, 'anodized', { steps: 24, bevel: 0.08 });
  k.slot = 'trigger';
  k.strip([[7.4, 0], [7.5, -0.9], [7.9, -1.7], [8.45, -2.35]], 0.42, 0.66, 'satin', { steps: 14, bevel: 0.12 });
  k.slot = 'charge';
  // Alavanca de manejo em T, atrás do trilho: a mão esquerda puxa daqui.
  k.block(-1.2, 1.2, 5.25, 5.95, 1.15, 'anodized', { bevel: 0.1 });
  k.side(round([[-1.55, 5.2], [-0.35, 5.2], [-0.2, 5.95], [-1.4, 6.05]], 0.18), 3.9, 'anodized', { bevel: 0.16 });
  k.side(round([[-1.35, 5.15], [0.5, 5.2], [0.5, 5.9], [-1.35, 6.1]], 0.2), 0.75, 'anodized', { x: -1.95, bevel: 0.14 });
  k.detail(() => { for (let i = 0; i < 5; i++) k.block(-1.2 + i * 0.27, -1.08 + i * 0.27, 5.3, 5.95, 0.08, 'void', { x: -2.33, bevel: 0 }); });
  k.slot = 'slide';
  // Transportador, visto pela janela.
  k.tube(8.7, 14.7, 3.95, 1.25, 'bare', { x: 0.53, seg: 20 });
  k.slot = 'body';
}

/** Coronha retrátil de seis posições: tubo, porca castelo, corpo oco, alavanca e soleira. */
function stock(k: Kit): void {
  k.tube(-19, 0.3, BORE, 1.42, 'anodized', { seg: 26 }).tube(-0.55, 0.15, BORE, 1.72, 'parkerized', { seg: 26 });
  k.side(round([[-0.55, 1.4], [0.1, 1.4], [0.1, 3], [-0.55, 3]], 0.2), 2.1, 'parkerized', { bevel: 0.14 });
  k.tube(-1.9, -0.6, BORE, 1.7, 'parkerized', { seg: 24 });
  k.detail(() => { for (let a = 0; a < 8; a++) k.put(new THREE.BoxGeometry(0.42, 0.3, 0.7).translate(0, 1.62, 0).rotateZ((a / 8) * Math.PI * 2 + 0.2).translate(0, BORE, 1.55), 'void'); });
  k.loft([[-6.4, 3.95, 1.72, 1.72, 2.6], [-8.2, 3.95, 1.86, 1.86, 2.7], [-22, 3.95, 1.82, 1.95, 3]], 'polymer', { cap: 0.12, steps: 3 });
  k.side(round([[-7.4, 2.8], [-22.2, 3.4], [-22.8, -5.8], [-19.6, -5.8], [-14.4, 0.2], [-9, 1.4]], 1), 2.6, 'polymer', { bevel: 0.5, hole: round([[-16.6, 1.3], [-20.4, 1.5], [-20.8, -3.2], [-19.8, -3.2]], 0.6) });
  k.side(round([[-8, 1.8], [-13, 0.8], [-12.6, 0], [-8, 0.9]], 0.4), 1.2, 'polymer', { bevel: 0.2 });
  k.loft([[-22.6, -0.1, 1.55, 5.9, 3.4], [-23.6, -0.1, 1.5, 5.8, 3.4]], 'rubber', { cap: 0.2, steps: 2 });
}

/** Alça de mira baixa e fixa: ferradura, tambor de ajuste à direita e abertura. */
function rearSight(k: Kit): void {
  k.side(round([[1.6, 6.95], [7.4, 6.95], [7.4, 7.5], [5.8, 7.65], [4.5, 8.1], [4, 8.8], [1.8, 8.8], [1.6, 8.5]], 0.28), 1.7, 'parkerized', { bevel: 0.18 });
  for (const s of [-1, 1]) k.side(round([[1.9, 8.2], [4.2, 8.2], [3.9, 9.5], [3.3, 9.85], [2.4, 9.85], [1.9, 9.4]], 0.4), 0.28, 'parkerized', { x: s * 0.76, bevel: 0.09 });
  const eye = (r: number): P2[] => Array.from({ length: 16 }, (_, i): P2 => [Math.cos((i / 16) * Math.PI * 2) * r, 9.2 + Math.sin((i / 16) * Math.PI * 2) * r]);
  k.bar(2.7, 3, [...round([[-0.45, 8.6], [0.45, 8.6], [0.45, 9.4], [0.28, 9.68], [-0.28, 9.68], [-0.45, 9.4]], 0.1) as Section], 'parkerized', { bevel: 0.05, hole: eye(0.2) });
  k.turn([[0.9, 0.42], [0.95, 0.52], [1.4, 0.52], [1.46, 0.42], [1.46, 0]], 3, 8.7, 'parkerized', { seg: 18 });
  k.detail(() => { for (let a = 0; a < 12; a++) k.put(new THREE.BoxGeometry(0.36, 0.06, 0.09).translate(1.18, 0.53, 0).rotateX((a / 12) * Math.PI * 2).translate(0, 8.7, -3), 'void'); });
  k.screw(-1, 0.86, 5.9, 7.25, 0.24, 'parkerized', 'slot', 0.4).pin(-1.02, 1.02, 2.2, 7.35, 0.18, 'parkerized', 10);
}

/** Massa de mira em A, com o bloco de gás, o poste e o olhal da bandoleira. */
function frontTower(k: Kit, f: number): void {
  k.tube(f - 0.4, f + 1.1, BORE, 1.12, 'parkerized', { seg: 22 }).tube(f + 2.9, f + 4.2, BORE, 1.12, 'parkerized', { seg: 22 });
  k.side(round([[f - 0.3, 3.4], [f + 4.2, 3.4], [f + 2.9, 8.2], [f + 2.8, 9], [f + 1.1, 9], [f + 0.9, 8.2]], 0.35), 1.15, 'parkerized', { bevel: 0.2, hole: round([[f + 1.05, 5.4], [f + 2.9, 5.4], [f + 2.3, 7.6], [f + 1.6, 7.6]], 0.3) });
  for (const s of [-1, 1]) k.side(round([[f + 1.1, 8.5], [f + 2.8, 8.5], [f + 2.7, 10.4], [f + 2.2, 10.75], [f + 1.5, 10.6], [f + 1.1, 9.8]], 0.3), 0.26, 'parkerized', { x: s * 0.62, bevel: 0.08 });
  k.spin([[8.9, 0.26], [9.25, 0.26], [9.3, 0.13], [10.15, 0.11], [10.2, 0]], 'satin', { f: f + 1.95, seg: 12 });
  k.side(round([[f + 0.2, 1.2], [f + 1.8, 1.2], [f + 1.8, 3.1], [f + 0.2, 3.1]], 0.3), 0.8, 'parkerized', { bevel: 0.1 }).ring(0, 0.85, f + 1, 0.8, 0.14, 'parkerized');
  k.tube(f - 4, f + 0.2, 5.85, 0.24, 'satin', { seg: 10 });
  k.detail(() => { for (const g of [f + 0.4, f + 3.5]) k.pin(-0.5, 0.5, g, 2.95, 0.14, 'satin', 8); });
}

function stanag(k: Kit): void {
  k.slot = 'mag';
  const body: P2[] = [[12, 1.2], [18.1, 1.2], [18.15, -4], [18.5, -8], [19.5, -14.5], [20.3, -18.3], [14.3, -19.6], [13.3, -15], [12.4, -9], [12.05, -4]];
  k.side(round(body, 0.3), 2.14, 'magazine', { bevel: 0.26 });
  // Nervuras prensadas que acompanham a curva.
  for (const [a, w] of [[0.24, 0.32], [0.5, 0.32], [0.76, 0.32]]) {
    const at = (y0: number, y1: number, xl: number, xr: number, t: number): P2 => [xl + (xr - xl) * t, y0 + (y1 - y0) * t];
    const rib = (d: number): P2[] => [at(-5, -5, 12.1, 18.2, a + d), at(-9, -8, 12.4, 18.5, a + d), at(-15, -14.5, 13.3, 19.5, a + d), at(-18.3, -17.3, 14.05, 20.1, a + d)];
    const s = w / 12;
    k.side(round([...rib(-s), ...rib(s).reverse()], 0.2, 2), 2.4, 'magazine', { bevel: 0.12 });
  }
  k.side(round([[14, -18.9], [20.4, -17.6], [20.75, -18.9], [14.2, -20.3]], 0.25), 2.55, 'magazine', { bevel: 0.2 });
  k.etch('RTM 30', -1, 17.6, -4.6, 1.075, 0.4);
  k.slot = 'body';
}

export function drawM4A4(k: Kit): void {
  lower(k);
  stock(k);
  // Mira traseira dobrável no trilho.
  rearSight(k);
  // Guarda-mão quadrilho: tubo ventilado e trilho nos quatro lados, com tampas de borracha nos laterais.
  k.lathe([[19.4, 0], [19.4, 1.9], [19.8, 2.3], [20.6, 2.3], [21, 2.05]], BORE, 'parkerized', { seg: 26 });
  k.bar(20.8, 41.2, round([[-2.05, 2.15], [2.05, 2.15], [2.05, 5.85], [-2.05, 5.85]], 0.75) as Section, 'anodized', { bevel: 0.16 });
  k.rail(20.7, 41, 6.2, 'anodized', { base: 0.42 }).block(20.9, 41, 5.6, 6.35, 1.75, 'anodized', { bevel: 0.08 });
  for (const s of [-1, 1]) {
    k.rail(21.2, 24.2, BORE, 'anodized', { x: s * 2, turn: -s * (Math.PI / 2) }).rail(38, 41, BORE, 'anodized', { x: s * 2, turn: -s * (Math.PI / 2) });
    // Tampa de borracha com ranhuras, onde a mão apoia.
    k.side(round([[24.4, 2.95], [37.8, 2.95], [37.8, 5.05], [24.4, 5.05]], 0.3), 0.95, 'rubber', { x: s * 2.45, bevel: 0.24 });
    k.detail(() => {
      for (let f = 25.2; f < 37.2; f += 0.95) k.block(f, f + 0.36, 3.2, 4.8, 0.1, 'void', { x: s * 2.92, bevel: 0 });
      for (let f = 22; f < 40; f += 2.6) k.side(round([[f, 5.42], [f + 1.7, 5.42], [f + 1.7, 5.82], [f, 5.82]], 0.19), 0.1, 'void', { x: s * 2.02, bevel: 0 });
    });
  }
  k.rail(21.2, 41, 1.85, 'anodized', { turn: Math.PI });
  // Cano com o rebaixo do lançador, massa de mira e quebra-chamas gaiola.
  k.lathe([[41, 0], [41, 1], [48.6, 0.95], [48.8, 0.78], [52.8, 0.78], [53, 0.94], [59.4, 0.94], [59.4, 0]], BORE, 'parkerized', { seg: 26 });
  frontTower(k, 43.2);
  k.tube(58.8, 59.6, BORE, 1.05, 'satin', { seg: 22 });
  k.pipe(59.5, 64.6, BORE, 1.12, 0.52, 'parkerized', { seg: 26, chamfer: 0.12, depth: 2.4 });
  k.detail(() => { for (let a = 0; a < 5; a++) k.put(new THREE.BoxGeometry(0.34, 0.1, 2.5).translate(0, 1.1, 0).rotateZ((a / 5) * Math.PI * 2).translate(0, BORE, -62.4), 'void'); });
  stanag(k);
}

export function drawM4A1S(k: Kit): void {
  lower(k);
  stock(k);
  rearSight(k);
  // Guarda-mão redondo da carabina, com anéis, furos de ventilação e o anel delta.
  k.lathe([[19.4, 0], [19.4, 1.9], [19.9, 2.55], [20.8, 2.55], [21.3, 2.2]], BORE, 'parkerized', { seg: 28 });
  k.loft([[21, 3.95, 2.35, 2.3, 2.3], [23, 3.9, 2.62, 2.6, 2.3], [34, 3.9, 2.55, 2.5, 2.3], [41.2, 3.95, 2.2, 2.15, 2.3], [42.2, 3.95, 2.1, 2.05, 2.3]], 'polymer', { seg: 30, steps: 16, cap: 0.05, shape: ({ u }) => (u > 0.1 && u < 0.94 && k.fine ? 0.028 * Math.sign(Math.sin(u * 112)) : 0) });
  k.detail(() => {
    for (const turn of [0, Math.PI]) for (let i = 0; i < 6; i++) k.put(new THREE.CylinderGeometry(0.42, 0.42, 0.12, 14).translate(0, 2.55, 0).rotateZ(turn).translate(0, 3.9, -(24.6 + i * 2.7)), 'void');
    for (const s of [-1, 1]) k.block(21.4, 41.6, 3.84, 3.96, 0.1, 'void', { x: s * 2.52, bevel: 0 });
  });
  k.tube(41.8, 42.7, BORE, 2.2, 'parkerized', { seg: 28 });
  k.lathe([[42, 0], [42, 0.96], [51, 0.94], [51, 0]], BORE, 'parkerized', { seg: 26 });
  frontTower(k, 43);
  // Silenciador: porca recartilhada, corpo longo e boca escalonada.
  k.lathe([[48.9, 0], [48.9, 1.3], [49.4, 1.62], [50.2, 1.62], [50.4, 1.9], [50.8, 2.05], [75.6, 2.05], [75.8, 1.98], [76, 1.98], [76.2, 2.05], [76.9, 2.05], [77.3, 1.85], [77.3, 0.62], [75.4, 0.56]], BORE, 'nitride', { seg: 36 });
  k.lathe([[75.4, 0.6], [75.4, 0]], BORE, 'void', { seg: 12 });
  for (const f of [51.4, 52.5, 53.6]) k.lathe([[f, 2.04], [f + 0.1, 2.16], [f + 0.62, 2.16], [f + 0.72, 2.04]], BORE, 'nitride', { seg: 36 });
  k.detail(() => { for (let a = 0; a < 20; a++) k.put(new THREE.BoxGeometry(0.16, 0.1, 0.9).translate(0, 1.62, 0).rotateZ((a / 20) * Math.PI * 2).translate(0, BORE, -49.8), 'void'); });
  k.etch('RTM SD-556', -1, 66, 3.86, 2.062, 0.42);
  // Carregador reto e curto.
  k.slot = 'mag';
  k.side(round([[12, 1.2], [18.1, 1.2], [18.2, -4], [18.5, -12.2], [12.5, -12.6], [12.1, -4]], 0.3), 2.14, 'magazine', { bevel: 0.26 });
  for (const f of [13.35, 15.1, 16.85]) k.side(round([[f - 0.28, -4.8], [f + 0.28, -4.8], [f + 0.55, -11.6], [f, -11.7]], 0.22, 2), 2.4, 'magazine', { bevel: 0.12 });
  k.side(round([[12.2, -12.2], [18.8, -11.9], [18.95, -13.1], [12.3, -13.5]], 0.25), 2.55, 'magazine', { bevel: 0.2 });
  k.etch('RTM 20', -1, 17.6, -4.4, 1.075, 0.4);
  k.slot = 'body';
}

export function drawFamas(k: Kit): void {
  const y = 2.6;
  // Corpo bullpup: casca de polímero com a costura entre as metades e a soleira de borracha.
  k.side(round([[-30, 5.2], [-30.8, -4.6], [-28, -5], [-20.6, -3.4], [-12, -2.8], [-4.6, -1.4], [6, -1.2], [21, -0.6], [23.4, 1], [23.4, 3.6], [20, 4.4], [2, 5], [-6, 6.4]], 1), 4.3, 'polymer', { bevel: 0.85 });
  k.loft([[-30, 0.2, 1.75, 5.3, 3.4], [-31.6, 0.2, 1.7, 5.2, 3.4]], 'rubber', { cap: 0.22, steps: 2 });
  k.side(round([[-11, 4.6], [-27.6, 4.4], [-27, 6.4], [-13, 7]], 0.8), 3.1, 'polymer', { bevel: 0.6 });
  // Alça longa sobre o corpo: a silhueta que identifica a arma.
  k.side(round([[-9, 5.6], [21.6, 3.6], [21.4, 7.4], [18.6, 11.2], [15, 12.1], [-4.6, 12.3], [-8, 10.6]], 1.1), 2.5, 'polymer', { bevel: 0.45, hole: round([[-4.4, 7.2], [17.4, 6], [16.8, 8.2], [14.8, 9.9], [-2.6, 10.3]], 0.9) });
  k.block(-3.6, 14.6, 11.95, 12.35, 1.1, 'polymer', { bevel: 0.12 });
  // Miras embutidas na alça.
  k.side(round([[-3.6, 11.8], [-1.6, 11.8], [-1.8, 13.4], [-3.4, 13.4]], 0.3), 1.4, 'parkerized', { bevel: 0.14, hole: round([[-3, 12.5], [-2.2, 12.5], [-2.2, 13], [-3, 13]], 0.2) });
  for (const s of [-1, 1]) k.side(round([[12.6, 11.6], [15, 11.6], [14.6, 13.5], [13, 13.5]], 0.4), 0.3, 'parkerized', { x: s * 0.7, bevel: 0.08 });
  k.spin([[11.8, 0.18], [13.2, 0.12], [13.25, 0]], 'satin', { f: 13.8, seg: 10 });
  k.detail(() => {
    for (const s of [-1, 1]) {
      for (let f = 6; f < 19; f += 2.1) k.side(round([[f, 0.6], [f + 1.3, 0.65], [f + 1.3, 3], [f, 3]], 0.45), 0.12, 'void', { x: s * 2.12, bevel: 0 });
      for (const [f, q] of [[-26, 1], [-10.6, 1.4], [2, 2.4]] as const) k.screw(s as 1 | -1, 2.12, f, q, 0.4, 'satin', 'hex', f);
      k.block(-29, 22, 2.02, 2.1, 0.06, 'void', { x: s * 2.14, bevel: 0 });
    }
  });
  k.etch('RTM F1', -1, -13, 3.6, 2.17, 0.7);
  k.side(round([[-22.4, 1.6], [-15.4, 1.6], [-15.4, 4], [-22.4, 4]], 0.4), 0.2, 'void', { x: 2.1, bevel: 0.02 });
  // Punho, guarda-mato comprido e gatilho.
  k.loft([[-0.2, -0.8, 1.3, 2.1, 2.7], [-0.7, -4, 1.36, 1.85, 2.5], [-1.6, -7.2, 1.42, 1.95, 2.5], [-2.4, -9.8, 1.45, 2.2, 2.8]], 'grip', { cap: 0.22 });
  k.strip([[1.8, -1], [2.2, -3.4], [3.4, -4.9], [6.6, -5.1], [9.4, -4.2], [10.4, -2.4], [10.6, -0.9]], 0.4, 1.5, 'polymer', { steps: 26, bevel: 0.12 });
  k.slot = 'trigger';
  k.strip([[5, -0.9], [5.1, -2], [5.5, -2.9], [6.1, -3.6]], 0.44, 0.7, 'satin', { steps: 12, bevel: 0.12 });
  k.slot = 'body';
  // Cano com anel de granada, bipé recolhido e quebra-chamas.
  k.lathe([[22, 0], [22, 1.5], [24, 1.5], [24.4, 0.9], [38.4, 0.84], [38.4, 0]], y, 'parkerized', { seg: 26 });
  for (const f of [27, 29.4, 31.8]) k.tube(f, f + 0.7, y, 1.15, 'parkerized', { seg: 24 });
  k.pipe(38, 44, y, 1.12, 0.55, 'parkerized', { seg: 26, chamfer: 0.12 });
  k.detail(() => { for (let a = 0; a < 6; a++) k.put(new THREE.BoxGeometry(0.3, 0.1, 3).translate(0, 1.1, 0).rotateZ((a / 6) * Math.PI * 2).translate(0, y, -41.4), 'void'); });
  for (const s of [-1, 1]) k.tube(-8, 17, 5.4, 0.36, 'parkerized', { x: s * 1.75, seg: 12, end: 0.3 });
  // Alavanca sob a alça: puxa por cima, com qualquer mão.
  k.slot = 'charge';
  k.side(round([[8.6, 4.6], [10.4, 4.5], [10.8, 6.9], [9, 7]], 0.35), 0.9, 'satin', { bevel: 0.18 });
  k.slot = 'slide';
  k.block(-21.8, -16, 2, 3.7, 0.4, 'bare', { x: 1.96, bevel: 0.08 });
  k.slot = 'mag';
  k.side(round([[-20.4, -2], [-14, -1.8], [-13.4, -16.2], [-19.2, -17]], 0.3), 2.3, 'canSteel', { bevel: 0.28 });
  for (const f of [-18.4, -16.6, -14.9]) k.side(round([[f - 0.3, -5], [f + 0.3, -5], [f + 0.8, -15.4], [f + 0.2, -15.5]], 0.22, 2), 2.52, 'canSteel', { bevel: 0.12 });
  k.side(round([[-19.5, -16.4], [-13, -15.6], [-12.9, -16.9], [-19.4, -17.8]], 0.25), 2.7, 'canSteel', { bevel: 0.2 });
  k.slot = 'body';
  // Tampa superior arredondada atrás da alça.
  k.bar(-28, -9.4, arch(1.35, 5.6, 6, 7.2, 10), 'polymer', { bevel: 0.2 });
}
