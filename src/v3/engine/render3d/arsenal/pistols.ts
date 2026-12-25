// Pistolas e a MP9.
import * as THREE from 'three';
import { round } from './kit.ts';
import type { Kit, Section } from './kit.ts';

const BORE = 4;
/** Até onde o cano entra no ferrolho, que recua 3,9 cm a cada tiro: menos que isso e sobra um vão de ar no meio da arma. */
const CHAMBER = 11.4;

/** Ranhuras verticais de pega no ferrolho, dos dois lados. */
function serrations(k: Kit, f0: number, f1: number, y0: number, y1: number, half: number, step = 0.42, lean = 0): void {
  k.detail(() => {
    for (const s of [-1, 1]) for (let f = f0; f < f1; f += step) k.side([[f, y0], [f + step * 0.45, y0], [f + step * 0.45 + lean, y1], [f + lean, y1]], 0.06, 'void', { x: s * (half + 0.004), bevel: 0 });
  });
}

/** Miras de combate: alça em U e massa, com os três pontos brancos. */
function dots(k: Kit, rear: number, front: number, y: number): void {
  k.side(round([[rear, y - 0.12], [rear + 1, y - 0.12], [rear + 1, y + 0.32], [rear + 0.25, y + 0.62], [rear, y + 0.62]], 0.08), 1.9, 'parkerized', { bevel: 0.06 });
  k.block(rear - 0.02, rear + 1.04, y + 0.26, y + 0.66, 0.36, 'void', { bevel: 0 });
  k.side(round([[front, y - 0.12], [front + 1.1, y - 0.12], [front + 0.9, y + 0.22], [front + 0.15, y + 0.6], [front, y + 0.6]], 0.08), 0.38, 'parkerized', { bevel: 0.05 });
  k.detail(() => { for (const [x, f] of [[-0.55, rear], [0.55, rear], [0, front]]) k.put(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 14).rotateX(Math.PI / 2).translate(x, y + 0.4, -f + 0.012), 'white'); });
}

function trigger(k: Kit, f: number, y: number, safe: boolean): void {
  k.slot = 'trigger';
  k.strip([[f, y], [f + 0.05, y - 0.9], [f + 0.35, y - 1.7], [f + 0.95, y - 2.35]], 0.42, 0.74, 'polymer', { steps: 12, bevel: 0.14 });
  // Lâmina de segurança no meio do gatilho.
  if (safe) k.detail(() => k.strip([[f - 0.16, y - 0.3], [f - 0.1, y - 1], [f + 0.16, y - 1.6], [f + 0.6, y - 2.05]], 0.2, 0.22, 'parkerized', { steps: 10, bevel: 0.05 }));
  k.slot = 'body';
}

export function drawGlock(k: Kit): void {
  // Armação de polímero: trilho de acessório, guarda-mato quadrado e punho com painéis.
  k.side(round([[-2.2, 0.9], [-1.2, 0.2], [2, -0.4], [9.6, 0], [15.4, 0], [16, 0.7], [16, 2.35], [-2.4, 2.35], [-2.8, 1.8]], 0.35), 2.55, 'polymer', { bevel: 0.32 });
  k.loft([[1, 0.9, 1.3, 2.7, 3], [0.7, -1.4, 1.36, 2.3, 2.7], [0.15, -4, 1.42, 2.4, 2.7], [-0.6, -6.8, 1.44, 2.35, 2.7], [-1.1, -9, 1.46, 2.55, 3]], 'polymer', {
    steps: 6, cap: 0.08, shape: ({ u, angle }) => (Math.cos(angle) ** 2 < 0.45 && Math.sin(angle) > 0 ? -0.035 * Math.max(0, Math.sin(u * 21)) : 0),
  });
  k.side(round([[-3.5, 1.7], [-1, 2.3], [-0.4, -0.9], [-1.9, -0.5]], 0.5), 1.9, 'polymer', { bevel: 0.45 });
  for (const s of [-1, 1]) {
    k.side(round([[2.5, -1.6], [-1.4, -1.6], [-2.7, -8.2], [0.9, -8.2]], 0.6), 0.3, 'grip', { x: s * 1.34, bevel: 0.1 });
    k.pin(s * 1.1, s * 1.36, 4.4, 1, 0.24, 'parkerized', 12).pin(s * 1.1, s * 1.36, 7.9, 1.5, 0.22, 'parkerized', 12).pin(s * 1.1, s * 1.36, 0.2, 0.7, 0.24, 'parkerized', 12);
  }
  k.strip([[3, -0.2], [3.3, -1.5], [4.3, -2.65], [6.8, -2.95], [9.2, -2.8], [9.7, -1.9], [9.75, 0.1]], 0.42, 1.35, 'polymer', { steps: 26, bevel: 0.12 });
  k.detail(() => {
    for (let i = 0; i < 5; i++) k.block(9.86, 9.94, -2.3 + i * 0.4, -2.12 + i * 0.4, 1, 'void', { bevel: 0 });
    for (const f of [11.2, 12.6]) k.block(f, f + 0.55, -0.12, 0.4, 2.7, 'void', { bevel: 0 });
  });
  // Retém do ferrolho, trava de desmontagem e botão do carregador.
  k.side(round([[3.4, 1.55], [7, 1.55], [7.2, 1.95], [4.4, 2.1], [3.5, 2.3]], 0.16), 0.24, 'parkerized', { x: -1.36, bevel: 0.07 }).side(round([[9.2, 1.35], [10.5, 1.35], [10.5, 1.9], [9.2, 1.9]], 0.15), 0.24, 'parkerized', { x: -1.36, bevel: 0.07 });
  k.pin(-1.55, -1.2, 3.3, -0.9, 0.42, 'polymer', 14);
  k.etch('RTM P-18', -1, 14.8, 0.75, 1.282, 0.42).etch('9X19', -1, 9.4, -0.05, 1.282, 0.3);
  trigger(k, 5.4, 0.1, true);
  // Cano e guia da mola.
  k.pipe(CHAMBER, 16.5, BORE + 0.1, 0.72, 0.47, 'nitride', { seg: 26, chamfer: 0.08 }).tube(CHAMBER, 16.2, 2.75, 0.36, 'satin', { seg: 14 });
  k.slot = 'slide';
  const cut: Section = [[-1.28, 2.42], [1.28, 2.42], [1.28, 5], [0.98, 5.5], [-0.98, 5.5], [-1.28, 5]];
  k.bar(-2.5, 16, cut, 'nitride', { bevel: 0.13 });
  serrations(k, -2, 1.9, 2.75, 4.9, 1.28, 0.5);
  // Placa traseira, janela com a câmara de aço e o extrator.
  k.block(-2.62, -2.4, 2.6, 5.05, 1.7, 'polymer', { bevel: 0.08 });
  k.bar(5.4, 9.3, [[-0.4, 4], [1.285, 4], [1.285, 5], [0.985, 5.505], [-0.4, 5.505]], 'void', { bevel: 0 }).bar(5.55, 9.15, [[-0.3, 4.08], [1.3, 4.08], [1.3, 4.98], [0.99, 5.525], [-0.3, 5.525]], 'satin', { bevel: 0.08 });
  k.block(3.9, 5.5, 4.1, 4.5, 0.18, 'satin', { x: 1.26, bevel: 0.05 });
  // Seletor de rajada, que só a 18 tem.
  k.pin(-1.44, -1.2, -0.4, 4.2, 0.52, 'parkerized', 18).side(round([[-0.9, 4.02], [0.7, 4.02], [0.7, 4.38], [-0.9, 4.38]], 0.16), 0.16, 'satin', { x: -1.46, bevel: 0.05 });
  k.etch('18 AUSTRIA', -1, 14.6, 3.6, 1.284, 0.62).etch('AB 7355', 1, 10.2, 3, 1.284, 0.4);
  dots(k, -2.2, 14.4, 5.48);
  k.slot = 'mag';
  k.side(round([[2.5, -8.8], [-3.2, -8.8], [-3.8, -10.4], [1.9, -10.4], [2.6, -9.9]], 0.3), 2.9, 'polymer', { bevel: 0.24 });
  k.side(round([[2, 0.5], [-1.8, 0.5], [-3.2, -9], [1.6, -9]], 0.3), 2, 'parkerized', { bevel: 0.24 });
  k.slot = 'body';
}

export function drawUsp(k: Kit): void {
  k.side(round([[-1.8, 0.8], [2, -0.2], [9.6, -0.1], [10.2, 0.4], [16, 0.4], [16.4, 1], [16.4, 2.35], [-2.2, 2.35], [-2.6, 1.7]], 0.35), 2.7, 'polymer', { bevel: 0.34 });
  // Ranhuras do trilho e a barriga saliente na frente do guarda-mato.
  k.detail(() => { for (const f of [11.3, 13, 14.7]) k.block(f, f + 0.5, 0.32, 0.72, 2.8, 'void', { bevel: 0 }); for (const s of [-1, 1]) k.block(10.6, 16.2, 1.25, 1.45, 0.06, 'void', { x: s * 1.35, bevel: 0 }); });
  k.loft([[1.1, 0.9, 1.34, 2.7, 3], [0.7, -1.8, 1.42, 2.25, 2.7], [0, -4.8, 1.46, 2.3, 2.7], [-0.8, -7.4, 1.48, 2.4, 2.7], [-1.3, -9.4, 1.5, 2.6, 3]], 'polymer', { steps: 5, cap: 0.08 });
  k.side(round([[-3.3, 1.6], [-1, 2.3], [-0.4, -1], [-1.9, -0.6]], 0.5), 2, 'polymer', { bevel: 0.45 });
  for (const s of [-1, 1]) {
    k.side(round([[2.6, -1.8], [-1.3, -1.8], [-2.9, -8.6], [0.8, -8.6]], 0.7), 0.3, 'grip', { x: s * 1.4, bevel: 0.1 });
    k.pin(s * 1.2, s * 1.44, 8, 1.5, 0.24, 'parkerized', 12).pin(s * 1.2, s * 1.44, -0.9, 0.7, 0.24, 'parkerized', 12);
  }
  k.strip([[3.1, -0.2], [3.4, -1.55], [4.4, -2.75], [7, -3.05], [9.6, -2.9], [10.2, -1.95], [10.2, 0.1]], 0.46, 1.4, 'polymer', { steps: 26, bevel: 0.13 });
  k.detail(() => { for (let i = 0; i < 5; i++) k.block(10.38, 10.46, -2.4 + i * 0.4, -2.22 + i * 0.4, 1, 'void', { bevel: 0 }); });
  // Alavanca de segurança com desarme, retém comprido e botão.
  k.pin(-1.35, -1.62, 0.6, 1.6, 0.46, 'parkerized', 16).side(round([[0.2, 1.3], [2.9, 1.65], [3, 2.15], [0.5, 1.95]], 0.18), 0.28, 'parkerized', { x: -1.62, bevel: 0.08 });
  k.side(round([[4.2, 1.5], [8.4, 1.5], [8.6, 1.95], [5.6, 2.05], [4.4, 2.35]], 0.16), 0.28, 'parkerized', { x: -1.46, bevel: 0.08 }).pin(-1.62, -1.3, 3.5, -0.8, 0.44, 'polymer', 14);
  k.etch('RTM .45', -1, 15.8, 1.6, 1.352, 0.4);
  k.side(round([[-0.1, 0.3], [0.1, 0.1], [0.4, 0.4], [0.1, 0.6]], 0.05), 0.02, 'white', { x: -1.36, bevel: 0 });
  trigger(k, 5.7, 0.1, false);
  // Cano com rosca, guia da mola e o silenciador.
  k.tube(CHAMBER, 18.6, BORE, 0.76, 'satin', { seg: 22 }).tube(CHAMBER, 16.2, 2.82, 0.38, 'satin', { seg: 14 });
  k.lathe([[17.4, 0], [17.4, 1.25], [17.8, 1.5], [19, 1.5], [19.2, 1.62], [19.5, 1.74], [35, 1.74], [35.5, 1.52], [35.5, 0.62], [33.8, 0.56]], BORE, 'nitride', { seg: 34 }).lathe([[33.8, 0.6], [33.8, 0]], BORE, 'void', { seg: 12 });
  for (const f of [20.2, 21.3, 22.4]) k.lathe([[f, 1.73], [f + 0.1, 1.84], [f + 0.6, 1.84], [f + 0.7, 1.73]], BORE, 'nitride', { seg: 34 });
  k.detail(() => { for (let a = 0; a < 18; a++) k.put(new THREE.BoxGeometry(0.16, 0.1, 0.9).translate(0, 1.5, 0).rotateZ((a / 18) * Math.PI * 2).translate(0, BORE, -18.4), 'void'); });
  k.etch('SD 45', -1, 30.4, 3.8, 1.752, 0.44);
  k.slot = 'slide';
  k.bar(-2.4, 16.6, [[-1.38, 2.42], [1.38, 2.42], [1.38, 4.3], [1.02, 5.2], [0.78, 5.55], [-0.78, 5.55], [-1.02, 5.2], [-1.38, 4.3]], 'nitride', { bevel: 0.14 });
  serrations(k, -1.9, 2.4, 2.75, 4.35, 1.38, 0.56, 0.12);
  k.block(-2.5, -2.34, 2.7, 4.9, 1.6, 'nitride', { bevel: 0.06 });
  k.bar(5.6, 9.7, [[-0.4, 3.8], [1.385, 3.8], [1.385, 4.3], [1.025, 5.2], [0.785, 5.555], [-0.4, 5.555]], 'void', { bevel: 0 }).bar(5.75, 9.55, [[-0.3, 3.88], [1.4, 3.88], [1.4, 4.3], [1.04, 5.2], [0.79, 5.575], [-0.3, 5.575]], 'satin', { bevel: 0.08 });
  k.block(4, 5.7, 3.9, 4.3, 0.18, 'satin', { x: 1.36, bevel: 0.05 });
  k.etch('U.S.P. TACTICAL', -1, 14.9, 3.2, 1.384, 0.46);
  dots(k, -2.1, 15, 5.53);
  k.slot = 'body';
  // Cão externo.
  k.side(round([[-3.1, 2.9], [-2.2, 2.6], [-2, 4.2], [-2.5, 5.1], [-3.4, 5.2], [-3.3, 4.4]], 0.25), 0.7, 'parkerized', { bevel: 0.14 });
  k.slot = 'mag';
  k.side(round([[2.4, -9.2], [-3.4, -9.2], [-3.9, -10.6], [1.8, -10.6], [2.6, -10]], 0.3), 2.9, 'polymer', { bevel: 0.24 });
  k.side(round([[2, 0.5], [-1.8, 0.5], [-3.4, -9.4], [1.5, -9.4]], 0.3), 2, 'parkerized', { bevel: 0.24 });
  k.slot = 'body';
}

export function drawDeagle(k: Kit): void {
  // Armação de aço, com a frente quadrada e o guarda-mato grosso.
  k.side(round([[-2.6, 2.4], [-3, 1.4], [-1, 0.6], [4, -0.2], [10.6, -0.2], [11.2, 0.4], [21, 0.4], [21.8, 1.1], [21.8, 2.4]], 0.35), 3, 'satin', { bevel: 0.3 });
  k.loft([[0.6, 0.8, 1.55, 2.9, 3], [0.2, -2, 1.62, 2.5, 2.6], [-0.7, -5.2, 1.66, 2.55, 2.6], [-1.7, -8.4, 1.7, 2.7, 2.7], [-2.2, -10, 1.7, 2.9, 3]], 'rubber', { steps: 5, cap: 0.1 });
  k.side(round([[-4.2, 1.7], [-1.2, 2.3], [-0.4, -1], [-2.2, -0.6]], 0.5), 2.2, 'satin', { bevel: 0.4 });
  for (const s of [-1, 1] as const) {
    k.side(round([[2.6, -1.2], [-1.9, -1.4], [-3.9, -9.2], [0.6, -9.2]], 0.8), 0.34, 'grip', { x: s * 1.6, bevel: 0.12 });
    k.screw(s, 1.74, -1.5, -5.4, 0.42, 'satin', 'slot', 0.9);
  }
  k.strip([[3.5, -0.3], [3.8, -1.75], [4.9, -2.95], [7.6, -3.25], [10.4, -3.1], [11, -2.1], [11, 0]], 0.52, 1.5, 'satin', { steps: 28, bevel: 0.14 });
  k.slot = 'trigger';
  k.strip([[6.2, 0], [6.25, -0.9], [6.55, -1.8], [7.2, -2.55]], 0.5, 0.9, 'parkerized', { steps: 12, bevel: 0.16 });
  k.slot = 'body';
  k.side(round([[4.4, 1.2], [8.8, 1.2], [9, 1.7], [5.8, 1.85], [4.6, 2.3]], 0.16), 0.3, 'parkerized', { x: -1.6, bevel: 0.09 }).pin(-1.85, -1.4, 3.6, -0.7, 0.5, 'parkerized', 16);
  k.pin(-1.62, 1.62, 9.8, 0.9, 0.28, 'parkerized', 12);
  // Cano fixo de seção triangular, com trilho em cima: a assinatura da Deagle.
  const face: Section = [[-1.62, 2.42], [1.62, 2.42], [1.62, 3.7], [1.2, 5.1], [0.86, 6.1], [-0.86, 6.1], [-1.2, 5.1], [-1.62, 3.7]];
  k.bar(9.7, 22.4, face, 'satin', { bevel: 0.24 }).bar(4.6, 9.9, [[-1.15, 2.42], [1.15, 2.42], [1.15, 4.4], [0.8, 5.4], [-0.8, 5.4], [-1.15, 4.4]], 'satin', { bevel: 0 });
  k.pipe(21.6, 22.75, BORE, 1.02, 0.66, 'satin', { seg: 28, chamfer: 0.12, depth: 0.9 });
  k.rail(10.4, 20.2, 5.95, 'satin', { width: 1.9, base: 0.2 });
  k.etch('DESERT EAGLE', -1, 20.6, 2.85, 1.622, 0.52).etch('.50 PISTOL', -1, 13.6, 2.85, 1.622, 0.36).etch('ROAD TO MAJOR', -1, 20.4, 1.1, 1.502, 0.36);
  k.side(round([[20.4, 6], [21.8, 6], [21.6, 6.4], [20.7, 7.4], [20.4, 7.4]], 0.1), 0.5, 'parkerized', { bevel: 0.06 });
  k.slot = 'slide';
  k.bar(-3, 9.6, [[-1.72, 2.42], [1.72, 2.42], [1.72, 4.3], [1.25, 5.6], [0.95, 6.15], [-0.95, 6.15], [-1.25, 5.6], [-1.72, 4.3]], 'satin', { bevel: 0.24 });
  serrations(k, -2.3, 1.9, 2.8, 4.4, 1.72, 0.5);
  k.bar(4, 9.2, [[-0.6, 3.2], [1.725, 3.2], [1.725, 4.3], [1.255, 5.6], [0.955, 6.155], [-0.6, 6.155]], 'void', { bevel: 0 }).bar(4.15, 9.05, [[-0.5, 3.35], [1.74, 3.35], [1.74, 4.3], [1.27, 5.6], [0.96, 6.175], [-0.5, 6.175]], 'bare', { bevel: 0.1 });
  // Trava de segurança no ferrolho.
  k.pin(-2.02, 2.02, -0.2, 3.5, 0.55, 'parkerized', 18).side(round([[-0.6, 3.1], [2.4, 2.9], [2.5, 3.4], [-0.4, 3.95]], 0.2), 0.3, 'parkerized', { x: -1.94, bevel: 0.09 });
  k.block(-3.1, -2.94, 2.7, 5.3, 2, 'parkerized', { bevel: 0.05 });
  k.side(round([[-2.7, 6], [-1.4, 6], [-1.4, 6.5], [-2.3, 7.3], [-2.7, 7.3]], 0.1), 2, 'parkerized', { bevel: 0.08 }).block(-2.74, -1.3, 6.8, 7.4, 0.5, 'void', { bevel: 0 });
  k.slot = 'body';
  k.side(round([[-4.4, 3], [-3, 2.6], [-2.8, 4.4], [-3.4, 5.2], [-4.5, 5.6], [-4.2, 4.6]], 0.28), 0.9, 'parkerized', { bevel: 0.18 });
  k.detail(() => { for (let i = 0; i < 4; i++) k.block(-4.62 + i * 0.06, -4.5 + i * 0.06, 4.7 + i * 0.2, 4.8 + i * 0.2, 0.8, 'void', { bevel: 0 }); });
  k.slot = 'mag';
  k.side(round([[1.9, -9.8], [-4.6, -9.8], [-5, -11.1], [1.2, -11.1]], 0.3), 3.1, 'parkerized', { bevel: 0.24 });
  k.side(round([[2, 0.5], [-1.8, 0.5], [-4.2, -10], [1.2, -10]], 0.3), 2.3, 'satin', { bevel: 0.24 });
  k.slot = 'body';
}

export function drawMp9(k: Kit): void {
  const y = 3.4;
  // Casca superior e armação, de polímero, com a costura entre elas.
  k.side(round([[-6.4, 2.6], [17.6, 2.6], [18.4, 3.4], [17.2, 5.6], [-5.6, 5.9], [-6.8, 4.6]], 0.7), 3.5, 'polymer', { bevel: 0.55 });
  k.side(round([[-6, 0.4], [18.2, 0.2], [18.6, 1.4], [18.4, 2.7], [-6.4, 2.7]], 0.5), 3.2, 'polymer', { bevel: 0.4 });
  k.rail(-4, 15.6, 5.6, 'polymer');
  k.side(round([[2.6, 3.2], [8.4, 3.2], [8.4, 4.9], [2.6, 4.9]], 0.3), 0.1, 'void', { x: 1.74, bevel: 0.02 });
  k.detail(() => {
    for (const s of [-1, 1] as const) {
      for (let f = 10; f < 16.6; f += 1.3) k.side(round([[f, 3.4], [f + 0.6, 3.4], [f + 0.6, 4.8], [f, 4.8]], 0.25), 0.1, 'void', { x: s * 1.74, bevel: 0.02 });
      for (const [f, q] of [[-4.6, 1.4], [8, 1.4], [16.8, 1.3]] as const) k.screw(s, 1.56, f, q, 0.34, 'satin', 'hex', f);
    }
  });
  k.etch('RTM-9', -1, 6.4, 3.8, 1.756, 0.6).etch('9X19', -1, 1.4, 3.8, 1.756, 0.4);
  k.pin(-1.9, 1.9, 5.8, 0.9, 0.44, 'parkerized', 14).side(round([[5.3, 0.65], [7.6, 0.85], [7.6, 1.25], [5.4, 1.25]], 0.18), 0.26, 'parkerized', { x: -1.76, bevel: 0.08 });
  // Punho com o carregador dentro, empunhadura dianteira dobrada para baixo e guarda-mato.
  k.loft([[2.9, 0.8, 1.4, 2.5, 3], [2.6, -2.2, 1.46, 2.2, 2.7], [2, -5.4, 1.5, 2.3, 2.8], [1.6, -7.6, 1.52, 2.4, 3]], 'grip', { cap: 0.08 });
  k.strip([[5.2, 0], [5.5, -2], [6.6, -3.2], [9, -3.4], [11.2, -2.8], [11.8, -1.6], [11.9, 0.4]], 0.44, 1.35, 'polymer', { steps: 24, bevel: 0.12 });
  k.loft([[15, 0.6, 1.25, 1.7, 3], [14.9, -2.2, 1.2, 1.3, 2.4], [14.6, -5, 1.25, 1.35, 2.4], [14.4, -6.6, 1.2, 1.4, 2.6]], 'polymer', { cap: 0.4 });
  trigger(k, 7.5, 0.3, true);
  k.tube(18, 21.6, y, 0.8, 'parkerized', { seg: 22 }).pipe(21, 25.6, y, 1.15, 0.55, 'parkerized', { seg: 26, chamfer: 0.14 });
  k.detail(() => { for (let a = 0; a < 6; a++) k.put(new THREE.BoxGeometry(0.3, 0.1, 2.2).translate(0, 1.13, 0).rotateZ((a / 6) * Math.PI * 2).translate(0, y, -23.6), 'void'); });
  dots(k, -3.4, 14.2, 6.35);
  // Coronha rebatida para a direita: o tubo corre junto da casca e a soleira fecha na frente.
  k.side(round([[-7.6, 2.4], [-6.2, 2.4], [-6.2, 5], [-7.6, 5]], 0.4), 3, 'polymer', { bevel: 0.3 }).pin(1.5, 2.5, -6.9, 3.7, 0.6, 'parkerized', 16);
  k.side(round([[-7.4, 3.2], [8.6, 3.2], [8.6, 4.6], [-7.4, 4.8]], 0.4), 0.95, 'polymer', { x: 2.5, bevel: 0.24 });
  k.side(round([[7.6, 4.8], [9.4, 4.8], [9.6, -2.6], [8.2, -2.6]], 0.5), 1.1, 'rubber', { x: 2.6, bevel: 0.26 });
  k.slot = 'charge';
  // Puxador atrás, com duas orelhas.
  k.side(round([[-7.6, 4.4], [-5.8, 4.4], [-5.8, 5.5], [-7.4, 5.5]], 0.2), 2.6, 'parkerized', { bevel: 0.16 });
  k.slot = 'slide';
  k.block(2.8, 8.2, 3.3, 4.8, 0.4, 'bare', { x: 1.6, bevel: 0.08 });
  k.slot = 'mag';
  k.side(round([[4.6, 0], [1, 0], [0, -18.4], [3.4, -19]], 0.3), 2, 'polymer', { bevel: 0.26 });
  k.detail(() => { for (const s of [-1, 1]) for (let q = -9; q > -17.6; q -= 1.7) k.pin(s * 0.98, s * 1.02, 2 + q * 0.055, q, 0.24, 'void', 10); });
  k.side(round([[3.8, -18.2], [-0.4, -17.6], [-0.5, -18.9], [3.6, -19.6]], 0.25), 2.4, 'polymer', { bevel: 0.2 });
  k.slot = 'body';
}
