// Fuzis de ferrolho: AWP e SSG 08, com luneta, torres e lentes de verdade.
import * as THREE from 'three';
import { round } from './kit.ts';
import type { Kit, P2 } from './kit.ts';
import type { FinishName } from './finishes.ts';

const BORE = 4.4;

/** Luneta: ocular com borracha, anel de zoom, tubo, torres com escala, sino e lentes recuadas. */
function scope(k: Kit, y: number, f0: number, length: number, finish: FinishName): void {
  const end = f0 + length;
  const bell = end - 9.5;
  k.lathe([[f0 + 0.6, 1.72], [f0, 1.95], [f0, 2.25], [f0 + 0.3, 2.42], [f0 + 1.7, 2.42], [f0 + 1.9, 2.3], [f0 + 4.4, 2.25], [f0 + 4.7, 2.38], [f0 + 6.6, 2.38], [f0 + 6.9, 2.2], [f0 + 8.6, 1.55], [bell, 1.55], [bell + 4.4, 2.75], [end - 3.6, 2.9], [end - 0.3, 2.9], [end, 2.78], [end, 2.52], [end - 1.6, 2.44]], y, finish, { seg: 40 });
  k.tube(f0 + 0.05, f0 + 1.7, y, 2.46, 'rubber', { seg: 40, chamfer: 0.2 }).lathe([[f0 + 0.04, 2.3], [f0, 2.2], [f0 + 0.1, 1.95], [f0 + 1, 1.8]], y, 'rubber', { seg: 40 });
  k.lathe([[end - 1.7, 2.45], [end - 1.35, 1.4], [end - 1.25, 0]], y, 'void', { seg: 30 }, 'scopeGlass').lathe([[f0 + 0.75, 0], [f0 + 0.85, 1], [f0 + 1, 1.8]], y, 'void', { seg: 30 }, 'scopeGlass');
  k.detail(() => {
    for (let a = 0; a < 20; a++) k.put(new THREE.BoxGeometry(0.34, 0.16, 1.7).translate(0, 2.38, 0).rotateZ((a / 20) * Math.PI * 2).translate(0, y, -(f0 + 5.65)), 'rubber');
    for (let i = 0; i < 5; i++) k.put(new THREE.BoxGeometry(0.05, 0.02, 0.45).translate(0, 2.3, 0).rotateZ(0.7 - i * 0.22).translate(0, y, -(f0 + 3.9)), 'white');
    k.lathe([[end - 2.6, 2.91], [end - 2.5, 2.96], [end - 2.1, 2.96], [end - 2, 2.91]], y, finish, { seg: 40 });
  });
  const f = f0 + length * 0.44;
  // Bloco das torres: elevação em cima, vento à direita e paralaxe à esquerda.
  k.tube(f - 1.7, f + 1.7, y, 1.85, finish, { seg: 32, chamfer: 0.3 });
  const turret = (turn: number, r: number, reach: number, cap: number): void => {
    const place = (g: THREE.BufferGeometry) => g.rotateZ(turn).translate(0, y, -f);
    const spin = (profile: P2[], seg = 26) => place(new THREE.LatheGeometry(profile.map(([h, q]) => new THREE.Vector2(q, h)), k.fine ? seg : 8));
    k.put(spin([[1.2, r * 1.12], [reach, r * 1.12], [reach + 0.12, r * 1.02]]), finish);
    k.put(spin([[reach + 0.12, r * 0.95], [reach + 0.2, r], [reach + cap - 0.14, r], [reach + cap, r - 0.14], [reach + cap, 0]]), finish);
    k.detail(() => {
      for (let a = 0; a < 18; a++) k.put(place(new THREE.BoxGeometry(0.16, cap * 0.5, 0.1).translate(0, reach + cap * 0.62, r).rotateY((a / 18) * Math.PI * 2)), 'void');
      for (let a = 0; a < 14; a++) k.put(place(new THREE.BoxGeometry(0.045, a % 5 ? 0.16 : 0.3, 0.02).translate(0, reach + 0.36, r + 0.005).rotateY((a / 14) * Math.PI * 2)), 'white');
    });
  };
  turret(0, 1.15, 2.1, 1.5);
  turret(-Math.PI / 2, 1.05, 2, 1.25);
  turret(Math.PI / 2, 1.15, 1.95, 1);
}

/** Anel de montagem em duas metades com quatro parafusos, preso no trilho. */
function mount(k: Kit, f: number, y: number, base: number, width = 2.2): void {
  k.tube(f, f + width, y, 1.98, 'parkerized', { seg: 32 });
  for (const s of [-1, 1] as const) {
    k.block(f, f + width, y - 0.42, y + 0.42, 0.7, 'parkerized', { x: s * 2, bevel: 0.1 });
    k.detail(() => { for (const g of [0.5, width - 0.5]) k.spin([[y + 0.42, 0.24], [y + 0.55, 0.22], [y + 0.56, 0]], 'satin', { x: s * 2.05, f: f + g, seg: 10 }); });
  }
  k.side(round([[f, base], [f + width, base], [f + width - 0.15, y - 1.2], [f + 0.15, y - 1.2]], 0.15), 2.3, 'parkerized', { bevel: 0.2 });
  k.pin(-1.75, 1.75, f + width / 2, base + 0.35, 0.36, 'satin', 6);
}

/** Ferrolho: corpo polido, raiz da alavanca e o punho em bola, que gira e recua junto. */
function bolt(k: Kit): void {
  k.slot = 'slide';
  k.tube(-4.4, 14, BORE, 1.12, 'bare', { seg: 24 });
  k.tube(-7.2, -4.2, BORE, 1.32, 'parkerized', { seg: 24, chamfer: 0.3 }).tube(-7.7, -7, BORE, 0.62, 'satin', { seg: 16 });
  k.detail(() => { for (let a = 0; a < 6; a++) k.put(new THREE.BoxGeometry(0.3, 0.1, 9).translate(0, 1.1, 0).rotateZ((a / 6) * Math.PI * 2 + 0.3).translate(0, BORE, -8.6), 'void'); });
  k.wire([[0.7, BORE, -2.6], [2, BORE - 0.15, -2.7], [3.3, BORE - 0.75, -3], [4.5, BORE - 1.7, -3.4]], 0.46, 'satin', { steps: 14, seg: 12 });
  k.ball(5, BORE - 2.15, -3.55, 1.06, 'parkerized');
  k.slot = 'body';
}

export function drawAwp(k: Kit): void {
  // Chassi esculpido: punho com furo de polegar, encosto alto e guarda-mão que afina.
  k.side(round([[-29, 4.2], [-30, -8.2], [-25.6, -8.6], [-16.4, -5], [-10.8, -4], [-8.6, -11], [-3.2, -11], [-0.2, -3.2], [4, -2.9], [10.2, -2.8], [19.8, -2.8], [31, -2.3], [45.6, -0.1], [46.4, 2.4], [4, 2.9], [-1, 2.2], [-9, 2.2], [-13, 4.4]], 1.8), 4.6, 'olive', {
    bevel: 1.2, hole: round([[-15.6, 0.7], [-17.6, -2.4], [-10.4, -2.4], [-5, -1.7], [-4.2, 0.2], [-8, 0.9]], 1.2),
  });
  k.loft([[17, -0.2, 2.25, 2.2, 3], [26, -0.3, 2.5, 2.3, 2.8], [38, 0.2, 2.35, 2, 2.8], [46.2, 1.1, 1.95, 1.4, 3]], 'olive', { cap: 0.3, steps: 3 });
  // Encosto de rosto regulável, com as hastes.
  k.loft([[-13.4, 5.2, 1.5, 0.95, 2.6], [-19, 5.6, 1.78, 1.2, 2.6], [-27, 5.3, 1.62, 1.05, 2.8]], 'olive', { steps: 3 });
  k.detail(() => {
    for (const f of [-16, -24]) k.pin(-1.95, 1.95, f, 4.1, 0.42, 'satin', 14);
    // Costura das duas metades e os parafusos do chassi.
    for (const s of [-1, 1] as const) {
      for (const [f, q] of [[2.6, 0.6], [12, 0.7], [20.6, 0.4], [-12.6, -1.4], [-26.4, 1.4], [-26.6, -5.8]] as const) k.screw(s, 2.27, f, q, 0.46, 'satin', 'hex', f);
      // Fendas do guarda-mão.
      for (const f of [24.5, 29.2, 33.9]) k.side(round([[f, -0.8], [f + 3.4, -0.7], [f + 3.2, 0.35], [f + 0.2, 0.3]], 0.5), 0.2, 'void', { x: s * 2.4, bevel: 0.04 });
    }
  });
  k.etch('RTM .338', -1, 18.6, -1.4, 2.306, 0.5);
  k.loft([[-29.2, -1.9, 1.9, 6.5, 3.2], [-31.2, -1.9, 1.85, 6.4, 3.2]], 'rubber', { cap: 0.25, steps: 2 });
  // Pega texturizada do punho.
  for (const s of [-1, 1]) k.side(round([[-7.9, -5], [-3.1, -5], [-4.1, -10], [-7.6, -10]], 0.9), 0.3, 'grip', { x: s * 2.25, bevel: 0.1 });
  // Caixa da culatra com trilho, janela e a haste do retém.
  k.side(round([[-5, 2.4], [24, 2.6], [24, 5.6], [21, 6], [-3.6, 6], [-5, 5.4]], 0.5), 3.4, 'parkerized', { bevel: 0.7 });
  k.rail(-3, 22.6, 5.95, 'parkerized');
  k.side(round([[7.6, 3.6], [16.6, 3.6], [16.6, 5.6], [7.6, 5.6]], 0.4), 0.1, 'void', { x: 1.69, bevel: 0.02 });
  k.side(round([[-3.4, 3.1], [-1.2, 3.1], [-1.4, 3.9], [-3, 3.9]], 0.3), 0.35, 'red', { x: 1.78, bevel: 0.08 });
  k.etch('L96-R', -1, 6.2, 4.3, 1.712, 0.55).etch('7355608', -1, 14, 4.35, 1.712, 0.42);
  // Cano pesado canelado e o freio de boca com três câmaras.
  k.lathe([[23, 0], [23, 1.75], [26.5, 1.75], [29.5, 1.42], [60, 1.2], [84.5, 1.02], [84.5, 0]], BORE, 'parkerized', { seg: 32 });
  k.detail(() => { for (let a = 0; a < 6; a++) k.put(new THREE.BoxGeometry(0.4, 0.14, 40).translate(0, 1.21, 0).rotateX(-0.0088).rotateZ((a / 6) * Math.PI * 2 + 0.52).translate(0, BORE, -54), 'void'); });
  k.lathe([[84, 1], [84.4, 1.55], [85, 1.8], [87.2, 1.8], [87.5, 1.62], [88.1, 1.62], [88.4, 1.8], [90.6, 1.8], [90.9, 1.62], [91.5, 1.62], [91.8, 1.8], [94.9, 1.8], [95.6, 1.5], [95.6, 0.72], [93.8, 0.64]], BORE, 'parkerized', { seg: 34 }).lathe([[93.8, 0.66], [93.8, 0]], BORE, 'void', { seg: 12 });
  k.detail(() => { for (const f of [85.5, 88.9, 92.3]) for (const s of [-1, 1]) k.side(round([[f, 3.6], [f + 1.3, 3.6], [f + 1.3, 5.2], [f, 5.2]], 0.45), 0.3, 'void', { x: s * 1.68, bevel: 0.03 }); });
  // Guarda-mato e gatilho.
  k.strip([[-0.4, -2.8], [0, -4.3], [1.2, -5.25], [4, -5.5], [7, -5.15], [8.2, -4.1], [8.4, -2.6]], 0.36, 1.4, 'parkerized', { steps: 26, bevel: 0.12 });
  k.slot = 'trigger';
  k.strip([[3.6, -2.6], [3.7, -3.6], [4.1, -4.4], [4.7, -5]], 0.44, 0.74, 'satin', { steps: 12, bevel: 0.12 });
  k.slot = 'body';
  mount(k, 2.2, 9.8, 6.3);
  mount(k, 15.4, 9.8, 6.3);
  scope(k, 9.8, -8, 41, 'parkerized');
  // Olhal da bandoleira na frente e atrás.
  k.pin(-2.7, -2.2, 41, 0.4, 0.42, 'satin', 14).ring(-2.75, -0.35, 41, 0.75, 0.13, 'satin', [0, Math.PI / 2]);
  bolt(k);
  k.slot = 'mag';
  k.side(round([[10.4, -1.4], [19.4, -1.4], [19.6, -7], [10.8, -7.5]], 0.5), 3, 'parkerized', { bevel: 0.4 });
  k.side(round([[10.6, -6.8], [19.8, -6.3], [19.8, -7.4], [10.7, -7.9]], 0.3), 3.3, 'polymer', { bevel: 0.24 });
  k.detail(() => { for (const s of [-1, 1]) for (const q of [-3.4, -4.4, -5.4]) k.side(round([[11.4, q], [18.6, q + 0.06], [18.6, q + 0.4], [11.4, q + 0.34]], 0.16), 0.14, 'parkerized', { x: s * 1.5, bevel: 0.05 }); });
  k.slot = 'body';
}

export function drawSsg(k: Kit): void {
  // Coronha de polímero com vazado triangular, espaçadores e guarda-mão com o bipé embutido.
  k.side(round([[-27, 2.6], [-27.6, -8.4], [-24.4, -8.6], [-15, -3.2], [-7.4, -2.4], [-5.8, -10.2], [-1, -10], [1, -2.2], [10, -1.7], [20, -1.4], [40, 0.4], [41, 2.4], [4, 2.9], [0, 2.5], [-8, 2.6]], 1.2), 3.4, 'polymer', { bevel: 0.75, hole: round([[-21.6, -1.4], [-22.8, -5.2], [-15.6, -0.9]], 0.6) });
  k.loft([[14, 0.4, 1.75, 1.9, 3], [26, 0.6, 1.95, 1.9, 2.8], [40.6, 1.5, 1.6, 1.3, 3]], 'polymer', { cap: 0.3, steps: 3 });
  k.loft([[-26.6, -2.9, 1.6, 5.9, 3.2], [-28.8, -2.9, 1.55, 5.8, 3.2]], 'rubber', { cap: 0.25, steps: 2 });
  k.loft([[-9, 3, 1.35, 0.9, 2.6], [-17, 3.3, 1.55, 1.05, 2.6], [-25, 3.1, 1.45, 0.95, 2.8]], 'polymer', { steps: 3 });
  for (const s of [-1, 1] as const) {
    k.side(round([[-5.2, -3.8], [-1, -3.8], [-1.8, -9.2], [-5, -9.2]], 0.8), 0.28, 'grip', { x: s * 1.66, bevel: 0.1 });
    k.detail(() => {
      for (let f = 24; f < 38; f += 1.9) k.side(round([[f, -0.5 + (f - 24) * 0.05], [f + 0.8, -0.5 + (f - 24) * 0.05], [f + 0.8, 1], [f, 1]], 0.3), 0.2, 'void', { x: s * 1.88, bevel: 0.03 });
      for (const [f, q] of [[3, 0.4], [12, 0.5], [-24.6, 0.6]] as const) k.screw(s, 1.68, f, q, 0.4, 'satin', 'hex', f);
    });
  }
  k.side(round([[-5, 2.6], [23, 2.7], [23, 5.5], [20.4, 5.9], [-3.6, 5.9], [-5, 5.3]], 0.5), 3, 'parkerized', { bevel: 0.65 });
  k.rail(-3, 21.6, 5.8, 'parkerized');
  k.side(round([[7.6, 3.6], [15.6, 3.6], [15.6, 5.4], [7.6, 5.4]], 0.4), 0.1, 'void', { x: 1.49, bevel: 0.02 });
  k.etch('RTM 08', -1, 12, 4.1, 1.512, 0.6).etch('CAL .308', -1, 20.6, 4.2, 1.512, 0.4);
  k.lathe([[22, 0], [22, 1.6], [25, 1.6], [28, 1.2], [60, 0.95], [72.6, 0.9], [72.6, 0]], BORE, 'parkerized', { seg: 28 });
  k.detail(() => { for (let a = 0; a < 40; a++) k.lathe([[30 + a * 0.55, 1.19 - a * 0.0042], [30.12 + a * 0.55, 1.24 - a * 0.0042], [30.3 + a * 0.55, 1.19 - a * 0.0042]], BORE, 'parkerized', { seg: 14 }); });
  k.pipe(72, 76.6, BORE, 1.12, 0.5, 'parkerized', { seg: 26, chamfer: 0.14 });
  for (const s of [-1, 1]) k.side(round([[73.2, 3.8], [75, 3.8], [75, 5], [73.2, 5]], 0.4), 0.2, 'void', { x: s * 1.05, bevel: 0.03 });
  k.strip([[1, -1.8], [1.2, -3.4], [2.2, -4.6], [5, -5], [7.8, -4.6], [9, -3.4], [9.2, -1.7]], 0.36, 1.3, 'polymer', { steps: 26, bevel: 0.12 });
  k.slot = 'trigger';
  k.strip([[4.6, -1.6], [4.7, -2.6], [5.1, -3.4], [5.7, -4]], 0.42, 0.7, 'satin', { steps: 12, bevel: 0.12 });
  k.slot = 'body';
  mount(k, 2.2, 9.2, 6.1, 2);
  mount(k, 14.4, 9.2, 6.1, 2);
  scope(k, 9.2, -7, 36, 'parkerized');
  bolt(k);
  k.slot = 'mag';
  k.side(round([[10.4, -0.8], [18.4, -0.8], [18.6, -5], [10.8, -5.4]], 0.5), 2.5, 'polymer', { bevel: 0.36 });
  k.detail(() => { for (const s of [-1, 1]) for (const q of [-2.6, -3.5]) k.side(round([[11.4, q], [17.8, q + 0.06], [17.8, q + 0.4], [11.4, q + 0.34]], 0.16), 0.12, 'polymer', { x: s * 1.25, bevel: 0.05 }); });
  k.slot = 'body';
}
