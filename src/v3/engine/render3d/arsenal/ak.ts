// AK-47 e Galil: caixa estampada, transportador de ferrolho à direita e carregador em arco.
import * as THREE from 'three';
import { arch, arcProfile, round } from './kit.ts';
import type { Kit, P2 } from './kit.ts';
import type { FinishName } from './finishes.ts';

/** Eixo do cano. */
const BORE = 3;

/** Compensador em bisel: o lábio de baixo avança e desvia o gás para cima. */
function slantBrake(k: Kit, f0: number, f1: number, r: number): void {
  const profile: P2[] = [[f0, 0], [f0, r - 0.1], [f0 + 0.1, r], [f1 - 0.1, r], [f1, r - 0.08], [f1, 0.62], [f1 - 0.1, 0.56], [f1 - 1.8, 0.56]];
  const geometry = new THREE.LatheGeometry(profile.map(([f, q]) => new THREE.Vector2(q, f)), k.fine ? 32 : 12).rotateX(-Math.PI / 2);
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (-p.getZ(i) > f0 + 1.4) p.setZ(i, p.getZ(i) + (p.getY(i) + p.getX(i) * 0.35) * 0.95);
  k.put(geometry.translate(0, BORE, 0), 'parkerized');
  k.lathe([[f1 - 1.8, 0.6], [f1 - 1.8, 0]], BORE, 'void', { seg: 12 });
}

/** Mira traseira de folha, com cursor e entalhe em U. */
function leafSight(k: Kit, f0: number, f1: number, y: number, finish: FinishName): void {
  k.side(round([[f0, y + 0.25], [f0 + 0.4, y + 0.02], [f1 - 0.6, y - 0.1], [f1, y + 0.1], [f1, y + 0.62], [f1 - 1.2, y + 0.75], [f0 + 1, y + 0.62], [f0, y + 0.7]], 0.12), 1.15, finish, { bevel: 0.07 });
  for (const s of [-1, 1]) k.side(round([[f0 - 0.02, y + 0.5], [f0 + 0.36, y + 0.5], [f0 + 0.36, y + 1.36], [f0 - 0.02, y + 1.36]], 0.08), 0.36, finish, { x: s * 0.38, bevel: 0.05 });
  k.block(f0 - 0.02, f0 + 0.34, y + 0.5, y + 0.86, 0.6, finish, { bevel: 0.04 });
  // Cursor com botões recartilhados e os traços da escala.
  k.side(round([[f0 + 2.6, y - 0.05], [f0 + 3.5, y - 0.05], [f0 + 3.5, y + 0.95], [f0 + 2.6, y + 0.95]], 0.12), 1.7, finish, { bevel: 0.09 });
  k.detail(() => {
    for (const s of [-1, 1]) k.pin(s * 0.8, s * 1.12, f0 + 3.05, y + 0.38, 0.34, finish, 14);
    for (let i = 0; i < 6; i++) k.block(f0 + 1.1 + i * 0.75, f0 + 1.16 + i * 0.75, y + 0.71 + i * 0.012, y + 0.735 + i * 0.012, 0.7, 'white', { bevel: 0 });
  });
}

export function drawAk(k: Kit): void {
  // ── Caixa: chapa dobrada, munhões rebitados e o rebaixo do carregador ──
  k.side(round([[0.1, 0.5, 0.45], [0.5, 0, 0.3], [26.4, 0, 0.2], [26.4, 4.35, 0.15], [0.1, 4.35, 0.35]], 0.2), 3.2, 'blued', { bevel: 0.24 });
  for (const s of [-1, 1]) {
    // Aba superior da chapa e o vinco prensado acima do carregador.
    k.block(0.6, 23.4, 3.95, 4.42, 0.2, 'blued', { x: s * 1.66, bevel: 0.06 });
    const oval = (grow: number): P2[] => round([[14.4 - grow, 0.9 - grow], [20.6 + grow, 0.9 - grow], [20.6 + grow, 2.1 + grow], [14.4 - grow, 2.1 + grow]], 0.55 + grow, 6);
    k.side(oval(0.2), 0.16, 'blued', { x: s * 1.6, bevel: 0.075, hole: oval(-0.06), wear: 0.7 });
  }
  for (const [f, y, r] of [[1.5, 3.2, 0.3], [1.5, 1.1, 0.3], [22.4, 3.2, 0.29], [24.9, 3.2, 0.29], [24.9, 0.95, 0.29], [22.2, 0.8, 0.24], [10.2, 2.9, 0.25]] as const) k.rivet(1.62, f, y, r, 'parkerized');
  // Eixos do gatilho, do cão e do seletor.
  k.pin(-1.74, 1.74, 8.6, 1.75, 0.27, 'satin').pin(-1.74, 1.74, 11.5, 2, 0.27, 'satin').pin(-1.72, 1.76, 5.2, 2.9, 0.62, 'parkerized', 20);

  // ── Tampa: arco com estrias prensadas, e o botão da mola recuperadora atrás ──
  k.bar(0.55, 23.3, arch(1.56, 4.2, 4.95, 6.35, 16), 'blued', { bevel: 0.22, crease: 0.6 });
  for (let f = 3; f < 21; f += 2.25) k.bar(f, f + 0.6, arch(1.61, 4.6, 4.97, 6.44, 14), 'blued', { bevel: 0.085, crease: 0.9, wear: 0.35 });
  k.bar(0.35, 0.95, arch(1.6, 4.25, 4.95, 6.4, 14), 'blued', { bevel: 0.14, crease: 0.6 });
  k.side(round([[-0.3, 4.5], [0.7, 4.5], [0.7, 5.75], [-0.3, 5.75]], 0.16), 0.95, 'satin', { bevel: 0.1 });
  k.detail(() => { for (let i = 0; i < 4; i++) k.block(-0.33, -0.26, 4.72 + i * 0.24, 4.82 + i * 0.24, 0.72, 'void', { bevel: 0 }); });
  // Gravações do lado esquerdo.
  k.etch('RTM-47', -1, 20.4, 3.02, 1.606, 0.46).etch('CAL 7.62X39', -1, 20.4, 2.36, 1.606, 0.28).etch('1987 073556', -1, 7.6, 0.45, 1.606, 0.34);
  // Lado direito: vão da ejeção, seletor comprido com a dobra e o batente.
  k.side(round([[12.9, 4.35], [21.8, 4.35], [21.8, 5.6], [12.9, 5.6]], 0.3), 0.1, 'void', { x: 1.52, bevel: 0.02 });
  k.side(round([[4.4, 2.5], [6, 2.35], [13.8, 3.2], [15.4, 2.7], [15.6, 3.3], [14.2, 3.95], [6, 3.55], [4.6, 3.4]], 0.3), 0.18, 'blued', { x: 1.86, bevel: 0.06 });
  k.side(round([[14.3, 2.8], [15.7, 2.6], [15.7, 3.3], [14.5, 3.7]], 0.2), 0.45, 'blued', { x: 2.02, bevel: 0.08 });

  // ── Punho, guarda-mato, gatilho e retém ──
  k.loft([[4.75, 0.7, 1.3, 2.05, 2.8], [4.35, -1.6, 1.32, 1.72, 2.5], [3.7, -4.6, 1.46, 1.72, 2.4], [2.9, -7.4, 1.5, 1.86, 2.5], [2.3, -9.6, 1.52, 2.1, 2.8]], 'wood', { steps: 5, seg: 22, cap: 0.22, shape: ({ u, angle }) => (u > 0.2 && u < 0.86 && Math.abs(Math.cos(angle)) > 0.62 ? 0.018 * Math.sin(u * 130) * Math.min(1, (u - 0.2) * 12, (0.86 - u) * 12) : 0) });
  k.pin(-0.32, 0.32, 2.2, -10.1, 0.4, 'satin', 12);
  k.strip([[6.1, -0.05], [6.25, -1.4], [6.7, -2.8], [7.9, -3.55], [10.2, -3.65], [11.9, -3.3], [12.55, -2.2], [12.6, -0.05]], 0.2, 1.25, 'blued', { steps: 34 });
  k.block(5.4, 7.2, -0.22, 0.02, 1.6, 'blued', { bevel: 0.07 }).block(11.9, 13.4, -0.22, 0.02, 1.6, 'blued', { bevel: 0.07 });
  k.side(round([[12.95, 0.2], [14, 0.2], [13.95, -0.9], [13.5, -2.5], [12.95, -2.75], [12.75, -2.2], [13, -1]], 0.22), 0.95, 'blued', { bevel: 0.12 });
  k.slot = 'trigger';
  k.strip([[9.5, 0.3], [9.55, -0.7], [9.9, -1.6], [10.45, -2.35]], 0.42, 0.72, 'satin', { steps: 16, bevel: 0.12 });
  k.slot = 'body';

  // ── Coronha laminada, com talas de aço, parafusos e chapa da soleira ──
  k.loft([[0.7, 2.25, 1.42, 1.8, 3.6], [-3.2, 1.95, 1.4, 1.85, 3], [-8.4, 1.05, 1.46, 2.45, 2.7], [-15.4, -0.35, 1.66, 3.55, 2.8], [-24.4, -2.05, 1.8, 4.95, 3.1]], 'wood', { steps: 3, seg: 24, cap: 0.05 });
  k.loft([[-24.35, -2.05, 1.86, 5.05, 3.1], [-25.4, -2.25, 1.82, 5, 3.1]], 'parkerized', { cap: 0.16, steps: 1 });
  k.side(round([[-5.2, 3.35], [0.4, 3.85], [0.4, 4.3], [-0.6, 4.35], [-5.2, 3.72]], 0.12), 1.5, 'blued', { bevel: 0.08 });
  k.detail(() => {
    for (const f of [-1.7, -4.2]) k.spin([[3.7 + (f + 5) * 0.09, 0.42], [3.86 + (f + 5) * 0.09, 0.4], [3.93 + (f + 5) * 0.09, 0.3], [3.94 + (f + 5) * 0.09, 0]], 'satin', { f, seg: 16 }).put(new THREE.BoxGeometry(0.62, 0.012, 0.1).rotateY(f).translate(0, 3.95 + (f + 5) * 0.09, -f), 'void');
  });
  // Zarelho da bandoleira na coronha.
  k.screw(-1, 1.62, -17.4, -2.1, 0.36, 'parkerized', 'slot').ring(-2.1, -2.6, -17.4, 0.85, 0.13, 'parkerized', [0, Math.PI / 2]);

  // ── Guarda-mão: madeira em duas partes, com o cano e o tubo de gás no vão ──
  k.loft([[26.7, 1.9, 1.62, 1.78, 3.6], [28.4, 1.8, 1.95, 2, 3.2], [32, 1.68, 2.16, 2.16, 3], [37, 1.73, 2.14, 2.1, 3], [41, 1.92, 1.86, 1.88, 3.1], [43.4, 2.05, 1.62, 1.68, 3.6]], 'wood', { steps: 3, cap: 0.06 });
  k.loft([[29, 5.26, 1.32, 1.18, 3], [31, 5.26, 1.5, 1.32, 2.7], [36, 5.26, 1.5, 1.32, 2.7], [40.4, 5.25, 1.42, 1.25, 2.8], [42.2, 5.24, 1.28, 1.1, 3]], 'wood', { steps: 3, cap: 0.06 });
  k.block(26.6, 43, 2.6, 4.7, 1.9, 'void', { bevel: 0 });
  k.detail(() => {
    for (const s of [-1, 1]) for (const f of [31.6, 35.2, 38.8]) {
      const slot = (grow: number): P2[] => round([[f - grow, 4.86 - grow], [f + 2.3 + grow, 4.86 - grow], [f + 2.3 + grow, 5.42 + grow], [f - grow, 5.42 + grow]], 0.3 + grow, 5);
      k.side(slot(0), 0.2, 'void', { x: s * 1.44, bevel: 0.01 });
    }
    // Sulcos de pega na madeira de baixo.
    for (const s of [-1, 1]) for (const y of [0.75, 1.45, 2.15]) k.side(round([[30, y], [40, y + 0.12], [40, y + 0.3], [30, y + 0.18]], 0.09), 0.1, 'void', { x: s * 2.12, bevel: 0.02 });
  });
  k.bar(26.1, 27.1, arch(1.72, 0.05, 2.2, 4.1, 14), 'blued', { bevel: 0.1 });
  k.bar(43.2, 44.5, [[-1.35, 0.45], [1.35, 0.45], [1.68, 0.9], [1.68, 2.9], [1.2, 3.7], [-1.2, 3.7], [-1.68, 2.9], [-1.68, 0.9]], 'parkerized', { bevel: 0.14 });
  k.pin(-1.82, 1.82, 43.85, 2.1, 0.22, 'satin', 10);
  k.tube(28.4, 29.3, 5.35, 1.42, 'parkerized').tube(41.9, 42.7, 5.3, 1.3, 'parkerized');

  // ── Bloco da alça de mira, tubo de gás e tomada de gás ──
  k.side(round([[23.3, 3.6], [28.9, 3.6], [28.9, 6.3], [27.6, 6.75], [23.3, 6.6]], 0.3), 2.35, 'parkerized', { bevel: 0.24 });
  leafSight(k, 22.4, 28.7, 6.75, 'blued');
  k.pin(1.1, 1.72, 27.7, 5, 0.42, 'parkerized').side(round([[27.4, 4.85], [30.4, 4.3], [30.6, 4.75], [27.6, 5.4]], 0.2), 0.3, 'parkerized', { x: 1.66, bevel: 0.08 });
  k.tube(42.4, 45.4, 5.3, 0.98, 'parkerized').tube(43.5, 44.4, 5.3, 1.1, 'parkerized');
  k.detail(() => { for (const s of [-1, 1]) k.pin(s * 0.9, s * 1.02, 43, 5.3, 0.17, 'void', 10); });
  k.side(round([[44.7, 2.2], [48.9, 2.2], [48.9, 3.9], [47.7, 4.9], [46.6, 6.35], [44.7, 6.35]], 0.35), 1.9, 'parkerized', { bevel: 0.34 }).tube(44.6, 49.1, BORE, 1.24, 'parkerized');
  k.side(round([[46, 0.75], [48.4, 0.75], [48.4, 2], [46, 2]], 0.2), 0.85, 'parkerized', { bevel: 0.1 });
  k.detail(() => k.pin(-1, 1, 46, 3.9, 0.19, 'satin', 10));
  k.ring(-1.35, 2.2, 45.7, 0.78, 0.12, 'parkerized', [0, Math.PI / 2]);

  // ── Cano, vareta e massa de mira ──
  k.lathe([[26, 0], [26, 1.02], [44, 0.96], [44.4, 0.86], [59, 0.79], [66, 0.77], [66, 0]], BORE, 'parkerized', { seg: 32 });
  k.tube(44.6, 63.6, 1.32, 0.23, 'satin', { seg: 12 }).tube(62.9, 64.6, 1.32, 0.34, 'satin', { seg: 14 });
  k.tube(59, 63.8, BORE, 1.16, 'parkerized');
  k.side(round([[59.2, 1], [62, 1], [62, 2.6], [59.2, 2.6]], 0.3), 0.9, 'parkerized', { bevel: 0.14 });
  k.side(round([[59.3, 3.4], [63.5, 3.4], [63, 5.2], [62.75, 6.75], [60.05, 6.75], [59.75, 5.2]], 0.3), 1.5, 'parkerized', { bevel: 0.26 });
  for (const s of [-1, 1]) k.side(round([[60.1, 6.3], [62.7, 6.3], [62.75, 7.9], [62.2, 8.95], [61.4, 9.2], [60.6, 8.95], [60.05, 7.9]], 0.4), 0.27, 'parkerized', { x: s * 0.72, bevel: 0.08 });
  k.pin(-0.92, 0.92, 61.4, 6.05, 0.3, 'satin', 14);
  k.spin([[6.6, 0.2], [7.3, 0.2], [7.35, 0.13], [8.55, 0.11], [8.6, 0]], 'satin', { f: 61.4, seg: 12 });
  k.detail(() => { for (const f of [60.2, 62.6]) k.pin(-1, 1, f, 2.2, 0.16, 'satin', 10); });
  k.tube(65, 66.3, BORE, 0.95, 'satin');
  slantBrake(k, 65.9, 71, 1.14);
  k.detail(() => k.pin(-0.16, 0.16, 65.6, 2.05, 0.16, 'satin', 10));

  // ── Transportador do ferrolho, com a alavanca de manejo ──
  k.slot = 'slide';
  k.side(round([[13.3, 4.45], [21.5, 4.45], [21.5, 5.45], [13.3, 5.45]], 0.2), 0.3, 'bare', { x: 1.48, bevel: 0.06 });
  k.side(round([[18, 4.4], [20.3, 4.4], [19.8, 5.3], [18.5, 5.3]], 0.2), 0.6, 'bare', { x: 1.7, bevel: 0.1 });
  k.turn([[1.8, 0.34], [2.6, 0.3], [3.2, 0.36], [3.7, 0.52], [4.05, 0.5], [4.2, 0.3], [4.22, 0]], 19.2, 4.85, 'bare', { seg: 20 });

  // ── Carregador em arco: chapa com nervuras, lombada, reforço e tampa ──
  k.slot = 'mag';
  const bend = 0.7;
  const at = (r0: number, r1: number, a0: number, a1: number, steps = 12) => arcProfile(47.6, 1.6, r0, r1, a0, a1, steps);
  k.side(at(26.95, 33.3, -0.02, bend), 2.16, 'blued', { bevel: 0.3 });
  k.side(at(26.8, 28.05, 0.1, bend), 2.42, 'blued', { bevel: 0.26 }).side(at(32.25, 33.45, 0.1, bend), 2.42, 'blued', { bevel: 0.26 });
  for (const [r, w] of [[29.25, 0.3], [30.95, 0.3]]) k.side(round(at(r - w, r + w, 0.19, bend - 0.05, 7), 0.22, 2), 2.44, 'blued', { bevel: 0.17 });
  k.detail(() => { for (const a of [0.115, 0.15]) k.side(round(at(28.2, 32.1, a, a + 0.014, 4), 0.1, 2), 2.34, 'blued', { bevel: 0.08 }); });
  k.side(at(33.35, 33.75, 0.16, bend - 0.02, 10), 0.8, 'blued', { bevel: 0.12 });
  k.side(round(at(26.45, 33.95, bend - 0.03, bend + 0.012, 5), 0.18, 2), 2.72, 'blued', { bevel: 0.14 });
  k.side(round([[13.9, 1.4], [15, 1.4], [15, 0.3], [13.9, -0.6]], 0.2), 1.2, 'parkerized', { bevel: 0.12 });
  k.slot = 'body';
}

/** Galil: a mesma mecânica com guarda-mão de polímero, alça de transporte e coronha dobrável de tubos. */
export function drawGalil(k: Kit): void {
  k.side(round([[0.1, 0.4, 0.4], [0.5, 0, 0.3], [26.4, 0, 0.2], [26.4, 4.5, 0.2], [0.1, 4.5, 0.4]], 0.2), 3.3, 'parkerized', { bevel: 0.26 });
  k.bar(0.55, 23.3, arch(1.6, 4.3, 5.05, 6.35, 16), 'blued', { bevel: 0.24, crease: 0.6 });
  for (let f = 4; f < 20; f += 3) k.bar(f, f + 0.7, arch(1.62, 4.7, 5.07, 6.41, 14), 'blued', { bevel: 0.05, crease: 0.6 });
  k.side(round([[-0.3, 4.6], [0.7, 4.6], [0.7, 5.75], [-0.3, 5.75]], 0.16), 0.95, 'satin', { bevel: 0.1 });
  for (const [f, y] of [[1.5, 3.2], [1.5, 1.1], [22.4, 3.2], [24.9, 3.2], [24.9, 0.95]] as const) k.rivet(1.67, f, y, 0.27, 'satin');
  k.pin(-1.78, 1.78, 8.6, 1.75, 0.27, 'satin').pin(-1.78, 1.78, 11.5, 2, 0.27, 'satin');
  // Seletor de polegar do lado esquerdo.
  k.pin(-1.6, -1.95, 5.4, 2.6, 0.55, 'parkerized').side(round([[5, 2.3], [7.9, 2.5], [7.9, 2.95], [5, 2.95]], 0.2), 0.26, 'parkerized', { x: -1.95, bevel: 0.08 });
  k.side(round([[12.9, 4.45], [21.8, 4.45], [21.8, 5.6], [12.9, 5.6]], 0.3), 0.1, 'void', { x: 1.57, bevel: 0.02 });
  // Punho e guarda-mato.
  k.loft([[4.75, 0.7, 1.3, 2, 2.8], [4.2, -2.2, 1.34, 1.75, 2.6], [3.4, -5.4, 1.46, 1.85, 2.6], [2.4, -9, 1.5, 2.1, 2.8]], 'grip', { steps: 5, cap: 0.22 });
  k.strip([[6.1, -0.05], [6.25, -1.4], [6.9, -2.9], [8.4, -3.6], [10.8, -3.6], [12.2, -3], [12.6, -1.6], [12.6, -0.05]], 0.22, 1.2, 'parkerized', { steps: 30 });
  k.side(round([[12.95, 0.2], [14, 0.2], [13.9, -1], [13.4, -2.5], [12.8, -2.5], [13, -1]], 0.22), 0.95, 'parkerized', { bevel: 0.12 });
  k.slot = 'trigger';
  k.strip([[9.5, 0.3], [9.55, -0.7], [9.9, -1.6], [10.45, -2.35]], 0.42, 0.72, 'satin', { steps: 14, bevel: 0.12 });
  k.slot = 'body';
  // Coronha de tubos com soleira.
  k.tube(-22.6, 0.6, 3.3, 0.72, 'parkerized').side(round([[-1.6, 1.6], [0.6, 1.2], [0.6, 4.4], [-1.6, 4.2]], 0.4), 2.6, 'parkerized', { bevel: 0.3 });
  k.strip([[-1, 1.8], [-8, 0.6], [-16, -2], [-21.6, -4.4]], 0.95, 0.95, 'parkerized', { steps: 24, bevel: 0.3 });
  k.loft([[-21.6, -0.7, 1.25, 5.2, 3.2], [-23.2, -0.8, 1.35, 5.3, 3.2]], 'rubber', { cap: 0.25, steps: 3 });
  // Guarda-mão largo de polímero, com frisos.
  k.loft([[26.4, 1.6, 1.8, 1.85, 3.4], [29, 1.35, 2.3, 2.2, 3], [38, 1.45, 2.3, 2.1, 3], [44, 1.9, 1.8, 1.6, 3.4]], 'polymer', { steps: 6, cap: 0.08, shape: ({ u, angle }) => (u > 0.18 && u < 0.86 && Math.abs(Math.cos(angle)) > 0.6 ? 0.03 * Math.sin(u * 95) : 0) });
  k.loft([[28.6, 5.1, 1.4, 1.15, 3], [32, 5.15, 1.62, 1.3, 2.8], [40, 5.1, 1.55, 1.25, 2.8], [43.4, 5.05, 1.3, 1.05, 3]], 'polymer', { steps: 5, cap: 0.08 });
  k.block(26.6, 43.6, 2.6, 4.6, 2, 'void', { bevel: 0 });
  // Alça de transporte dobrada, bloco de gás, cano e quebra-chamas.
  k.strip([[30, 6.2], [30.6, 7.7], [33, 8.4], [38, 8.4], [40.4, 7.7], [41, 6.2]], 0.5, 0.95, 'parkerized', { steps: 26, bevel: 0.14 }).loft([[32.4, 8.4, 0.75, 0.62, 2.4], [38.6, 8.4, 0.75, 0.62, 2.4]], 'rubber', { steps: 3, seg: 18 });
  k.side(round([[23.3, 3.6], [28.6, 3.6], [28.6, 6.2], [27.4, 6.7], [23.3, 6.6]], 0.3), 2.3, 'parkerized', { bevel: 0.24 });
  k.side(round([[1.6, 6], [5.2, 6], [4.6, 6.7], [1.8, 6.9]], 0.2), 1.7, 'parkerized', { bevel: 0.16 });
  for (const s of [-1, 1]) k.side(round([[2, 6.4], [3.9, 6.4], [3.6, 7.8], [2.3, 7.8]], 0.35), 0.24, 'parkerized', { x: s * 0.62, bevel: 0.08 });
  k.ring(0, 7.3, 2.9, 0.3, 0.12, 'parkerized');
  k.side(round([[44.7, 2.2], [48.4, 2.2], [48.4, 3.9], [46.6, 6.2], [44.7, 6.2]], 0.35), 1.9, 'parkerized', { bevel: 0.34 }).tube(43.4, 46, 5.1, 0.95, 'parkerized');
  k.lathe([[26, 0], [26, 1.05], [44, 0.96], [58, 0.8], [67, 0.78], [67, 0]], BORE, 'parkerized', { seg: 28 });
  k.side(round([[47, 3.6], [50.2, 3.6], [49.6, 7], [47.8, 7]], 0.3), 1.4, 'parkerized', { bevel: 0.22 });
  for (const s of [-1, 1]) k.side(round([[47.7, 6.7], [49.8, 6.7], [49.6, 8.8], [47.9, 8.8]], 0.4), 0.26, 'parkerized', { x: s * 0.66, bevel: 0.08 });
  k.spin([[6.8, 0.18], [8.4, 0.12], [8.45, 0]], 'satin', { f: 48.75, seg: 10 });
  k.lathe([[65.4, 0], [65.4, 0.95], [66, 1.12], [71.5, 1.12], [71.8, 0.98], [71.8, 0.6], [69.5, 0.56]], BORE, 'parkerized', { seg: 28 }).lathe([[69.5, 0.6], [69.5, 0]], BORE, 'void', { seg: 12 });
  k.detail(() => { for (let a = 0; a < 6; a++) k.put(new THREE.BoxGeometry(0.3, 0.06, 3).translate(0, 1.1, 0).rotateZ((a / 6) * Math.PI * 2 + 0.3).translate(0, BORE, -69), 'void'); });
  k.slot = 'slide';
  k.side(round([[13.3, 4.55], [21.5, 4.55], [21.5, 5.5], [13.3, 5.5]], 0.2), 0.3, 'bare', { x: 1.53, bevel: 0.06 });
  // A alavanca do Galil sobe, para armar com a mão esquerda.
  k.strip([[19, 5], [19, 5.8], [19.1, 7.2]], 0.55, 0.45, 'bare', { x: 1.75, steps: 8, bevel: 0.12 }).ball(1.75, 7.2, 19.1, 0.46, 'bare');
  k.slot = 'mag';
  const at = (r0: number, r1: number, a0: number, a1: number, steps = 11) => arcProfile(56, 1.6, r0, r1, a0, a1, steps);
  k.side(at(35.2, 41.7, -0.02, 0.52), 2.3, 'parkerized', { bevel: 0.34 });
  for (const r of [36.4, 38.4, 40.4]) k.side(round(at(r - 0.32, r + 0.32, 0.13, 0.48, 8), 0.22, 2), 2.56, 'parkerized', { bevel: 0.17 });
  k.side(round(at(34.9, 42, 0.5, 0.53, 4), 0.18, 2), 2.7, 'parkerized', { bevel: 0.14 });
  k.slot = 'body';
}
