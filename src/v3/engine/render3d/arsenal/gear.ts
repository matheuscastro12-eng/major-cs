// O que não é arma de fogo: facas, granadas, a C4 e o alicate de desarmar.
import * as THREE from 'three';
import { round } from './kit.ts';
import type { Kit, P2, Section } from './kit.ts';

/** Faca de combate: ponta em clipe, sulco, guarda de aço e cabo de borracha com anéis. */
export function drawKnife(k: Kit): void {
  k.blade([
    [4.6, 1.55, 4.6, -1.35, 0.46], [5.4, 1.6, 5.4, -1.4, 0.46], [6.1, 1.6, 6.1, -1.75, 0.46], [13.6, 1.6, 13.4, -1.8, 0.46], [15.6, 1.28, 15.4, -1.72, 0.42], [17.8, 0.72, 17.4, -1.45, 0.34], [20, 0.12, 19.6, -0.92, 0.22], [21.4, -0.26, 21.2, -0.42, 0.06],
  ], 'bare', { material: 'blade', grind: 0.42 });
  k.detail(() => {
    // Sulco do meio, serrilha perto do cabo e a gravação.
    for (const s of [-1, 1]) k.side(round([[6, 0.72], [13.8, 0.72], [14.4, 0.95], [13.8, 1.18], [6, 1.18]], 0.2), 0.02, 'void', { x: s * 0.226, bevel: 0 });
    for (let f = 6.8; f < 12.8; f += 0.58) k.side([[f, 1.5], [f + 0.54, 1.5], [f + 0.1, 1.84]], 0.3, 'bare', { bevel: 0 }, 'blade');
  });
  k.etch('RTM', -1, 12.2, 0.02, 0.235, 0.46);
  k.side(round([[3.7, 2.1], [4.5, 2.1], [4.7, 1.2], [4.7, -1.5], [4.4, -2.5], [3.7, -2.6]], 0.28), 1.7, 'parkerized', { bevel: 0.2 });
  k.loft([[3.7, 0.05, 1.12, 1.5, 2.5], [1.6, 0.05, 1.22, 1.56, 2.4], [-2.4, -0.05, 1.3, 1.66, 2.3], [-6.4, -0.05, 1.2, 1.52, 2.4], [-8.2, 0, 1.26, 1.66, 2.5]], 'rubber', {
    steps: k.fine ? 13 : 2, cap: 0.1, shape: ({ u }) => (u > 0.06 && u < 0.94 ? -0.055 * Math.max(0, Math.sin(u * 74)) : 0),
  }, 'handle');
  k.side(round([[-8.1, 1.6], [-9.6, 1.4], [-10, 0.6], [-10, -0.7], [-9.6, -1.5], [-8.1, -1.7]], 0.45), 1.9, 'parkerized', { bevel: 0.35, hole: round([[-8.8, 0.35], [-9.4, 0.35], [-9.4, -0.35], [-8.8, -0.35]], 0.28) });
}

/** Karambit: lâmina em garra, cabo com encaixe para três dedos, rebites e argola. */
export function drawKarambit(k: Kit): void {
  k.blade([
    [4.2, 2, 4.4, -1.5, 0.52], [6.2, 2.45, 6, -1.5, 0.52], [8.6, 2.6, 7.8, -1.35, 0.52], [11, 2.2, 9.6, -1.3, 0.5], [13.2, 1.15, 11.4, -1.6, 0.46], [15, -0.6, 13, -2.4, 0.4], [16.4, -2.8, 14.4, -3.8, 0.32], [17.2, -5.2, 15.8, -5.6, 0.22], [17.5, -7.4, 17.1, -7.4, 0.05],
  ], 'bare', { material: 'blade', grind: 0.5 });
  k.detail(() => { for (const s of [-1, 1]) for (const [f, y, r] of [[6.2, 1.3, 0.34], [7.6, 1.45, 0.27], [8.8, 1.35, 0.21]]) k.pin(s * 0.24, s * 0.268, f, y, r, 'void', 14); });
  const scale = round([[-8.8, 1.1], [-5, 1.85], [-0.4, 1.55], [4.6, 1.95], [4.9, 0.4], [4.4, -1.7], [2.7, -1.15], [0.9, -2], [-1.3, -1.1], [-3.3, -1.9], [-5.7, -0.85], [-8.4, -1.4]], 0.9);
  k.side(scale, 0.6, 'bare', { bevel: 0.08 });
  for (const s of [-1, 1]) {
    k.side(scale.map(([f, y]): P2 => [f * 0.985, y * 0.95]), 0.72, 'polymer', { x: s * 0.62, bevel: 0.34 }, 'handle');
    for (const f of [-6.4, -1.8, 2.8]) k.pin(s * 0.7, s * 1.04, f, 0.35, 0.36, 'brass', 16);
  }
  k.put(new THREE.TorusGeometry(1.72, 0.42, k.fine ? 12 : 5, k.fine ? 34 : 10).scale(1, 1, 0.8).rotateY(Math.PI / 2).translate(0, -0.2, 10.4), 'bare', { crease: 1 });
}

/** Espoleta com a alça de segurança e o pino com argola, em peças soltas para o arremesso. */
function fuze(k: Kit, top: number, reach: number, drop: number): void {
  k.spin([[top - 0.3, 1.25], [top, 1.3], [top + 0.5, 1.3], [top + 0.55, 1.05], [top + 1.9, 1], [top + 2.2, 0.85], [top + 2.2, 0]], 'satin', { seg: 22 });
  k.side(round([[-0.9, top + 1.2], [0.9, top + 1.2], [1.1, top + 2.9], [0.5, top + 3.15], [-0.9, top + 3.1]], 0.25), 1.3, 'satin', { bevel: 0.14 });
  k.slot = 'lever';
  k.strip([[-1.1, top + 3.3], [0.4, top + 3.45], [1.5, top + 3.05], [reach - 0.1, top + 1.2], [reach + 0.35, top - 0.8], [reach + 0.3, drop + 1], [reach + 0.55, drop]], 0.16, 1.35, 'canSteel', { steps: 26, bevel: 0.05 });
  k.slot = 'pin';
  k.pin(-1.35, 1.1, 0.1, top + 2.45, 0.16, 'satin', 10);
  k.ring(-1.7, top + 1.35, 0.35, 1.15, 0.11, 'satin', [0.25, 0.9]);
  k.slot = 'body';
}

export function drawGrenade(k: Kit, kind: 'HE' | 'FLASH' | 'SMOKE' | 'MOLOTOV'): void {
  if (kind === 'MOLOTOV') {
    // Garrafa com combustível até o ombro, rótulo gasto e o pano enfiado no gargalo.
    k.spin([[-9, 0], [-9, 2.9], [-8.75, 3.25], [-8.3, 3.42], [1.6, 3.42], [3, 3.1], [4.4, 2.2], [5.6, 1.45], [7, 1.26], [9.2, 1.2], [9.3, 1.42], [10.1, 1.42], [10.2, 1.2], [10.2, 0.9]], 'fuel', { seg: 36 }, 'bottle');
    k.spin([[-8.7, 0], [-8.7, 2.9], [-8.4, 3.12], [0.4, 3.12], [0.42, 0]], 'fuel', { seg: 30 });
    k.spin([[-6.2, 3.44], [-6.18, 3.47], [-0.9, 3.47], [-0.88, 3.44]], 'cloth', { seg: 36 });
    k.detail(() => {
      const around = (from: number, y: number, r: number) => (right: number, up: number): [number, number, number] => [Math.sin(from + right / r) * r, y + up, Math.cos(from + right / r) * r];
      k.letters('RTM', 1.7, around(-1.25, -3.4, 3.53), 'red', { weight: 0.6 }).letters('ROAD TO MAJOR', 0.55, around(-1.42, -4.6, 3.5), 'void').letters('40 VOL', 0.5, around(-1.1, -5.6, 3.5), 'void');
    });
    const fold = (n: number, amount: number) => ({ u, angle }: { u: number; angle: number }) => amount * Math.sin(angle * n + u * 9) * (0.4 + u);
    k.put(clothPlug(k.fine), 'cloth', { crease: 1.2 });
    k.loft([[0.2, 10.6, 0.9, 0.75, 2], [-1.6, 11.6, 1.5, 0.62, 2], [-3.2, 9.6, 1.75, 0.5, 2], [-3.9, 6.4, 1.6, 0.42, 2], [-4.2, 3.6, 1.1, 0.3, 2]], 'cloth', { seg: 26, steps: 5, cap: 0.3, shape: fold(5, 0.16) });
    return;
  }
  if (kind === 'HE') {
    // Corpo redondo de aço com a solda no equador e a gola.
    const ball: P2[] = Array.from({ length: 17 }, (_, i): P2 => { const a = (i / 16) * 2.72; return [-Math.cos(a) * 3.35 - 0.3, Math.sin(a) * 3.35]; });
    k.spin(ball, 'canGreen', { seg: 36, crease: 1 });
    k.spin([[-0.55, 3.34], [-0.5, 3.46], [-0.1, 3.46], [-0.05, 3.34]], 'canGreen', { seg: 36 });
    k.spin([[2.5, 1.7], [2.9, 1.5], [3.5, 1.35], [3.5, 0]], 'canGreen', { seg: 26 });
    k.detail(() => {
      const at = (from: number, y: number) => (right: number, up: number): [number, number, number] => {
        const h = y + up + 0.3;
        const r = Math.sqrt(Math.max(0.1, 3.37 ** 2 - h ** 2));
        const a = from + right / 3;
        return [Math.sin(a) * r, y + up, Math.cos(a) * r];
      };
      k.letters('GRENADE', 0.62, at(-1.5, 0.75), 'yellow', { weight: 0.5 }).letters('FRAG M67', 0.52, at(-1.45, -1.35), 'yellow', { weight: 0.5 }).letters('COMP B', 0.46, at(-1.3, -2.15), 'yellow', { weight: 0.5 });
    });
    fuze(k, 3.6, 2.9, -2.4);
    return;
  }
  const flash = kind === 'FLASH';
  const r = flash ? 2.35 : 3.05;
  const around = (from: number, y: number) => (right: number, up: number): [number, number, number] => [Math.sin(from + right / r) * (r + 0.07), y + up, Math.cos(from + right / r) * (r + 0.07)];
  if (flash) {
    // Tubo perfurado de aço com tampas sextavadas.
    k.spin([[-5.4, r - 0.15], [-5.3, r], [4.2, r], [4.3, r - 0.15]], 'canSteel', { seg: 36 });
    for (const [y0, y1] of [[-6.8, -5.1], [4, 5.2]]) k.put(new THREE.ExtrudeGeometry(hexagon(r * 1.16), { depth: y1 - y0 - 0.3, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelOffset: -0.15, bevelSegments: 1 }).rotateX(-Math.PI / 2).translate(0, y0 + 0.15, 0), 'parkerized');
    for (const y of [-3.9, 2.7]) for (let a = 0; a < 6; a++) k.put(new THREE.CylinderGeometry(0.62, 0.62, 0.1, k.fine ? 18 : 6).rotateX(Math.PI / 2).translate(0, y, r - 0.01).rotateY((a / 6) * Math.PI * 2), 'void');
    k.detail(() => { for (const y of [-3.9, 2.7]) for (let a = 0; a < 6; a++) k.put(new THREE.TorusGeometry(0.66, 0.06, 6, 20).translate(0, y, r).rotateY((a / 6) * Math.PI * 2), 'canSteel', { crease: 1 }); });
    k.spin([[-2.3, r + 0.01], [-2.28, r + 0.05], [1.1, r + 0.05], [1.12, r + 0.01]], 'blue', { seg: 36 });
    k.detail(() => k.letters('STUN', 0.95, around(-1.35, -0.4), 'white', { weight: 0.5 }).letters('M84 RTM', 0.5, around(-1.3, -1.6), 'white', { weight: 0.5 }));
  } else {
    // Lata com friso nas duas bordas, faixa e texto pintados.
    k.spin([[-6.8, 0], [-6.75, r * 0.8], [-6.5, r * 0.86], [-6.9, r * 0.92], [-6.8, r * 1.03], [-6.3, r * 1.05], [-6.1, r], [4.3, r], [4.5, r * 1.05], [5, r * 1.03], [5.1, r * 0.92], [4.7, r * 0.86], [4.7, 0]], 'canGrey', { seg: 40 });
    k.spin([[1.9, r + 0.01], [1.92, r + 0.05], [3.3, r + 0.05], [3.32, r + 0.01]], 'canGreen', { seg: 40 }).spin([[-5.3, r + 0.01], [-5.28, r + 0.05], [-4.8, r + 0.05], [-4.78, r + 0.01]], 'canGreen', { seg: 40 });
    k.detail(() => {
      k.letters('SMOKE', 1.2, around(-1.5, -0.3), 'white', { weight: 0.5 }).letters('M18 GREY', 0.62, around(-1.45, -1.7), 'white', { weight: 0.5 }).letters('LOT 07-355', 0.42, around(-1.4, -2.7), 'white', { weight: 0.5 });
      for (let a = 0; a < 4; a++) k.pin(0, 0.02, 0, 0, 0.01, 'void', 6).put(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 14).translate(1.9, 4.74, 0).rotateY((a / 4) * Math.PI * 2 + 0.6), 'void');
    });
  }
  fuze(k, flash ? 5 : 4.9, r + 0.25, flash ? -2.2 : -1.6);
}

function hexagon(r: number): THREE.Shape {
  return new THREE.Shape(Array.from({ length: 6 }, (_, i) => new THREE.Vector2(Math.cos((i / 6) * Math.PI * 2 + 0.52) * r, Math.sin((i / 6) * Math.PI * 2 + 0.52) * r)));
}

/** Bola de pano que tapa o gargalo, toda amassada. */
function clothPlug(fine: boolean): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1.45, fine ? 26 : 8, fine ? 16 : 5).scale(1.1, 0.85, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const s = 1 + 0.1 * Math.sin(x * 4.1 + y * 2.3) + 0.09 * Math.sin(z * 5.3 - y * 3.1) + 0.05 * Math.sin(x * 9 + z * 7);
    p.setXYZ(i, x * s, y * s, z * s);
  }
  return g.translate(0, 10.8, 0);
}

/** Triângulos acumulados do visor a cada algarismo digitado: o gesto de plantar revela o código por aqui. */
export const C4_CODE = '7355608';
export const C4_DIGIT_INDICES = [...C4_CODE].reduce<number[]>((sum, d) => [...sum, sum[sum.length - 1] + ({ 7: 3, 3: 5, 5: 5, 6: 6, 0: 6, 8: 7 } as Record<string, number>)[d] * 6], [0]);

/** C4: dois blocos de explosivo presos com fita, teclado, visor, placa à mostra, detonadores e fios. A face fica para cima (y). */
export function drawC4(k: Kit): void {
  for (const x of [-4.1, 4.1]) {
    k.side(round([[-10, -2.4], [10, -2.4], [10, 2.1], [-10, 2.1]], 0.7), 7.9, 'plastique', { x, bevel: 0.6 });
    k.detail(() => {
      // Papel do bloco, com a gravação do lote.
      k.block(-9, 9, 2.06, 2.12, 6.2, 'tan', { x, bevel: 0 });
      k.letters('M112 C-4', 0.62, (right, up) => [x - 2.6 + right, 2.135, -(-8.6 + up)], 'void').letters('HIGH EXPLOSIVE', 0.42, (right, up) => [x - 2.6 + right, 2.135, -(-7.5 + up) + 1.9], 'void');
    });
  }
  // Fita preta dando a volta nos dois blocos.
  const wrap: Section = round([[-8.25, -2.6], [8.25, -2.6], [8.25, 2.3], [-8.25, 2.3]], 0.75) as Section;
  for (const f of [-6.4, 6.8]) k.bar(f - 1.15, f + 1.15, wrap, 'tape', { bevel: 0.08 });
  k.detail(() => k.bar(5.2, 5.9, wrap.map(([x, y]): [number, number] => [x * 1.006, y * 1.02]), 'tape', { bevel: 0.05 }));
  // Caixa do detonador: tampa chanfrada, visor afundado, teclado e parafusos.
  k.bar(-7.2, 7.4, round([[-4.9, 2], [4.9, 2], [4.9, 3.9], [-4.9, 3.9]], 0.4) as Section, 'polymer', { bevel: 0.35 });
  k.bar(2.6, 6.7, round([[-4.3, 3.6], [4.3, 3.6], [4.1, 4.3], [-4.1, 4.3]], 0.2) as Section, 'polymer', { bevel: 0.2 });
  k.block(3.25, 6.05, 4.2, 4.33, 7.2, 'void', { bevel: 0.02 });
  k.letters(C4_CODE, 1.26, (right, up) => [-3.3 + right + up * 0.08, 4.345, -(4.02 + up)], 'red', { segments: true, weight: 0.46, material: 'screen' });
  k.detail(() => {
    // Teclas com número gravado, três por quatro.
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'X', '0', 'A'];
    keys.forEach((key, i) => {
      const [x, f] = [-2.55 + (i % 3) * 1.75, 1.3 - Math.floor(i / 3) * 1.75];
      k.side(round([[f - 0.66, 3.8], [f + 0.66, 3.8], [f + 0.66, 4.36], [f - 0.66, 4.36]], 0.12), 1.36, i === 9 ? 'red' : i === 11 ? 'canGreen' : 'grey', { x, bevel: 0.13 });
      k.letters(key, 0.62, (right, up) => [x - 0.16 + right, 4.372, -(f - 0.31 + up)], 'white', { weight: 0.5 });
    });
    for (const x of [-4.4, 4.4]) for (const f of [-6.7, 1.9]) k.spin([[3.9, 0.3], [4, 0.27], [4.02, 0]], 'satin', { x, f, seg: 12 });
  });
  if (!k.fine) k.block(-5, 2, 3.8, 4.3, 5, 'grey', { x: -0.8, bevel: 0 });
  // Placa de circuito à direita, com componentes, e o led.
  k.block(-6.2, 1.6, 3.86, 4.02, 1.9, 'board', { x: 3.4, bevel: 0.02 });
  k.detail(() => {
    k.block(-3.4, -1.4, 4, 4.36, 1.2, 'void', { x: 3.4, bevel: 0.05 }).block(-5.7, -4.7, 4, 4.4, 1.1, 'tape', { x: 3.4, bevel: 0.05 });
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.block(-3.3 + i * 0.34, -3.18 + i * 0.34, 4, 4.14, 0.3, 'satin', { x: 3.4 + s * 0.7, bevel: 0 });
    for (const [x, f] of [[2.9, 0.6], [3.7, 0.7]]) k.spin([[4, 0.3], [4.9, 0.3], [4.95, 0.24], [4.95, 0]], 'blue', { x, f, seg: 14 });
    k.spin([[4.2, 0.26], [4.5, 0.26], [4.66, 0.14], [4.68, 0]], 'red', { x: 3.1, f: 2.1, seg: 14 });
  });
  // Antena, detonadores e a fiação.
  k.wire([[4.6, 3.4, 6.9], [5, 4.2, 8.4], [5.3, 4.9, 12.4], [5.4, 5.1, 14.6]], 0.13, 'rubber', { steps: 14, seg: 8 }).ball(5.4, 5.12, 14.7, 0.24, 'rubber');
  for (const [x, f] of [[-6.4, 1.2], [6.6, -1]]) k.spin([[1.6, 0.42], [3.4, 0.42], [3.5, 0.34], [3.5, 0]], 'copper', { x, f, seg: 14 });
  k.wire([[-6.4, 3.4, 1.2], [-6.5, 4.6, 1], [-5.8, 5, -0.6], [-4.9, 4.3, -2.4], [-4.3, 3.9, -3]], 0.17, 'red', { steps: 18, seg: 8 });
  k.wire([[-6.2, 3.4, 1.3], [-6.1, 4.3, 2], [-5.5, 4.9, 2.9], [-4.7, 4.4, 3], [-4.2, 3.9, 2.6]], 0.17, 'yellow', { steps: 18, seg: 8 });
  k.wire([[6.6, 3.4, -1], [6.8, 4.7, -1.2], [6, 5.4, -2.4], [4.8, 4.8, -3.6], [4, 4.3, -5]], 0.17, 'blue', { steps: 18, seg: 8 });
  k.wire([[6.5, 3.4, -0.9], [6.9, 4.4, 0.4], [6.2, 5.2, 1.4], [4.9, 4.7, 1], [3.8, 4.1, 0]], 0.17, 'red', { steps: 18, seg: 8 });
}

/** Alicate de corte do kit de desarme, com o fio que a outra mão estica. */
export function drawPliers(k: Kit): void {
  for (const s of [-1, 1]) {
    k.side(round([[0.6, 0], [3.4, s * 0.25], [6, s * 0.06], [6.1, s * 0.5], [3.6, s * 1.35], [1, s * 1.2], [-0.8, s * -0.7], [-0.6, s * -1]], 0.3), 0.75, 'satin', { x: s * 0.16, bevel: 0.14 });
    k.strip([[-0.5, s * -0.85], [-3, s * -1.7], [-7, s * -1.9], [-11.4, s * -1.2]], 0.95, 0.95, 'red', { steps: 22, bevel: 0.3 });
  }
  k.pin(-0.62, 0.62, 0.7, 0, 0.55, 'parkerized', 18);
  k.wire([[-9, -11, 3], [-6.6, -5, 5], [-3.4, -0.6, 6.2], [0, 0.1, 5.4], [3, -1.4, 5.6], [6, -7, 5], [7, -13, 4]], 0.17, 'red', { steps: 30, seg: 8 });
  k.wire([[-8, -12, 4.4], [-5, -6, 7], [-1, -3.4, 8.4], [3, -4.6, 8], [5.4, -9, 7], [6, -14, 6]], 0.17, 'blue', { steps: 26, seg: 8 });
}
