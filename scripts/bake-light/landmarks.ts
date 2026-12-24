// Volumes grandes do entorno que não são casa: galpão, tanque, silo, chaminé, torre de resfriamento, torre de alta tensão,
// guindaste, refletor, pirâmide e obelisco. Tudo em metros, no lugar do último kit.at. Cada um devolve o raio que ocupa.
import * as THREE from 'three';
import type { Kit, Rand, Vec3 } from '../../src/v3/engine/render3d/dressing/kit.ts';

const span = (rand: Rand, a: number, b: number) => a + (b - a) * rand();
const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length) % list.length];

export interface YardStyle {
  /** Chapa das paredes, chapa do telhado, alvenaria, detalhe pintado e concreto. */
  walls: string[];
  roofs: string[];
  masonry: string[];
  accents: string[];
  concrete: string;
}

/** Barra fina entre dois pontos. */
const bar = (kit: Kit, a: Vec3, b: Vec3, r: number, tone: string, sides = 3) => kit.wire('rust', [a, b], r, tone, { sides, steps: 1 });

/** Face com UV em metros: `u` na horizontal, `v` para cima, para o desenho da chapa ficar em pé. */
function panel(kit: Kit, finish: 'sheet' | 'plaster' | 'concrete' | 'stone', points: Vec3[], uv: readonly (readonly [number, number])[], tone: THREE.ColorRepresentation, shade = 1): void {
  const g = new THREE.BufferGeometry();
  const order = points.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3];
  g.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap((i) => [...points[i]]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(order.flatMap((i) => [...uv[i]]), 2));
  g.computeVertexNormals();
  kit.add(finish, g, tone, [0, 0, 0], { keepUv: true, shade });
}

/** Telhado de duas águas em chapa, com a cumeeira no eixo x, beiral e oitão. */
function shedRoof(kit: Kit, w: number, d: number, y: number, rise: number, tone: string, wall: string, finish: 'sheet' | 'plaster', over = 0.4): void {
  const [a, b, drop] = [w / 2 + over, d / 2 + over, (rise * over) / (d / 2)];
  const long = Math.hypot(b, rise + drop);
  for (const s of [1, -1]) {
    const pts: Vec3[] = [[-a * s, y - drop, b * s], [a * s, y - drop, b * s], [a * s, y + rise, 0], [-a * s, y + rise, 0]];
    panel(kit, 'sheet', pts, [[0, 0], [a * 2, 0], [a * 2, long], [0, long]], tone);
    // Avesso do beiral, que se vê de baixo.
    panel(kit, 'sheet', [...pts].reverse().map(([px, py, pz]) => [px, py - 0.03, pz] as Vec3), [[0, 0], [a * 2, 0], [a * 2, long], [0, long]], tone, 0.55);
    panel(kit, finish, [[(w / 2) * s, y, (d / 2) * s], [(w / 2) * s, y, (-d / 2) * s], [(w / 2) * s, y + rise, 0]], [[0, 0], [d, 0], [d / 2, rise]], wall, 0.97);
  }
  kit.box('sheet', [a * 2, 0.08, 0.5], tone, [0, y + rise + 0.02, 0], { bevel: 0, shade: 0.9 });
}

/** Galpão: chapa ou tijolo sobre embasamento, portões, faixa de janela, exaustor e calha. */
export function warehouse(kit: Kit, rand: Rand, style: YardStyle, near: boolean, top = Infinity): number {
  const brick = rand() < 0.35;
  const [w, d] = [span(rand, 13, 26), span(rand, 10, 17)];
  const rise = d * span(rand, 0.12, 0.2);
  const h = Math.max(3.5, Math.min(span(rand, 5.4, 8.6), top - rise));
  const [wall, roof, accent] = [pick(rand, brick ? style.masonry : style.walls), pick(rand, style.roofs), pick(rand, style.accents)];
  const finish = brick ? 'plaster' : 'sheet';
  kit.box(finish, [w, h - 0.9, d], wall, [0, 0.9 + (h - 0.9) / 2, 0], { bevel: 0, hide: '-y +y', grain: 1, cuts: near ? [4, 3, 3] : [2, 2, 2], shift: rand() * 3 });
  kit.box('concrete', [w + 0.14, 3.9, d + 0.14], style.concrete, [0, 0.9 - 1.95, 0], { bevel: 0, hide: '-y', cuts: [2, 1, 2] });
  shedRoof(kit, w, d, h, rise, roof, wall, finish);
  for (let q = 0; q < 4; q++) {
    const [wide, deep] = q % 2 ? [d, w] : [w, d];
    kit.group([0, 0, 0], (q * Math.PI) / 2, () => {
      // Portões de correr: folha com travessa, num trilho.
      const doors = q % 2 ? (rand() < 0.7 ? 1 : 0) : 1 + Math.floor(rand() * 2);
      const taken: [number, number][] = [];
      for (let i = 0; i < doors; i++) {
        const [dw, dh] = [span(rand, 3, 4.2), Math.min(h - 1.6, span(rand, 3.4, 4.4))];
        const x = ((i + 0.5) / doors - 0.5) * wide * 0.7 + span(rand, -0.6, 0.6);
        taken.push([x - dw / 2 - 0.5, x + dw / 2 + 0.5]);
        kit.box('sheet', [dw, dh, 0.07], accent, [x, dh / 2, deep / 2 + 0.1], { bevel: 0, hide: '-z -y', grain: 1, shade: span(rand, 0.8, 1.05) });
        kit.box('rust', [dw * (near ? 1.9 : 1.2), 0.12, 0.12], '#4c4a47', [x + dw * 0.3, dh + 0.12, deep / 2 + 0.1], { bevel: 0, hide: '-z' });
        if (near) {
          for (const m of [-1, 1]) kit.box('rust', [0.1, dh, 0.05], '#55504a', [x + m * (dw / 2 - 0.05), dh / 2, deep / 2 + 0.15], { bevel: 0, hide: '-z -y' });
          kit.box('rust', [dw, 0.1, 0.05], '#55504a', [x, dh * 0.5, deep / 2 + 0.15], { bevel: 0, hide: '-z' });
        }
      }
      // Faixa de vidro no alto, com montante.
      const y = h - 1.35;
      const n = Math.floor(wide / 2.6);
      if (y > 4 || !doors) for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n - 0.5) * (wide - 1);
        if (rand() < 0.12) continue;
        kit.box('glass', [1.9, 0.95, 0.03], '#2a3135', [x, y, deep / 2 + 0.02], { bevel: 0, hide: '-z -x +x -y +y', clean: true });
        if (!near) continue;
        kit.box('paint', [2.02, 0.08, 0.07], '#8d9290', [x, y - 0.5, deep / 2 + 0.03], { bevel: 0, hide: '-z' });
        kit.box('paint', [2.02, 0.08, 0.07], '#8d9290', [x, y + 0.5, deep / 2 + 0.03], { bevel: 0, hide: '-z' });
        for (const m of [-0.97, -0.32, 0.32, 0.97]) kit.box('paint', [0.05, 0.95, 0.06], '#8d9290', [x + m, y, deep / 2 + 0.03], { bevel: 0, hide: '-z -y +y' });
      }
      if (!near) return;
      // Pilares e calha.
      for (let i = 0; i <= Math.floor(wide / 5); i++) {
        const x = (i / Math.floor(wide / 5) - 0.5) * (wide - 0.3);
        if (!taken.some(([a, b]) => x > a && x < b)) kit.box('steel', [0.2, h, 0.16], '#6f7674', [x, h / 2, deep / 2 + 0.06], { bevel: 0, hide: '-z -y' });
      }
      if (q % 2 === 0) {
        kit.box('paint', [wide + 0.7, 0.16, 0.18], '#7b807e', [0, h - 0.16, deep / 2 + 0.44], { bevel: 0 });
        for (const m of [-1, 1]) kit.tube('paint', 0.06, 0.06, h - 0.2, '#7b807e', [m * (wide / 2 - 0.35), h / 2 - 0.1, deep / 2 + 0.22], { sides: 6, open: true });
      }
    });
  }
  // Exaustores na cumeeira.
  const vents = near ? 2 + Math.floor(rand() * 3) : 1;
  for (let i = 0; i < vents; i++) {
    const x = ((i + 0.5) / vents - 0.5) * w * 0.8;
    kit.tube('steel', 0.34, 0.34, 0.7, '#8b9291', [x, h + rise + 0.3, 0], { sides: 8 });
    kit.lathe('steel', [[0.36, 0], [0.55, 0.16], [0.5, 0.44], [0.02, 0.6]], '#9aa09f', [x, h + rise + 0.6, 0], { sides: 8 });
  }
  return Math.max(w, d) * 0.6;
}

/** Guarda-corpo em volta de um círculo. */
function railing(kit: Kit, r: number, y: number, tone: string, posts = 14): void {
  for (const up of [0.55, 1.05]) kit.add('rust', new THREE.TorusGeometry(r, 0.025, 3, posts * 2), tone, [0, y + up, 0], { turn: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < posts; i++) { const a = (i / posts) * Math.PI * 2; kit.box('rust', [0.045, 1.05, 0.045], tone, [Math.cos(a) * r, y + 0.52, Math.sin(a) * r], { bevel: 0, hide: '-y +y' }); }
}

/** Tanque de armazenagem: costado com emendas, teto em cone baixo, escada que sobe em volta e guarda-corpo. */
export function tank(kit: Kit, rand: Rand, style: YardStyle, near: boolean, top = Infinity): number {
  const r = span(rand, 3.6, 7);
  const h = Math.min(top - 1.5, span(rand, 6, 10));
  const tone = pick(rand, ['#c5c8c3', '#b4bab8', ...style.walls]);
  const wash = (at: THREE.Vector3, _: THREE.Vector3, c: THREE.Color) => {
    const a = Math.atan2(at.z, at.x);
    // Ferrugem que escorre da borda e barra suja no pé.
    const run = Math.max(0, Math.sin(a * 9 + Math.sin(a * 23) * 2)) ** 6 * Math.max(0, at.y / h - 0.3);
    c.lerp(new THREE.Color('#7a5a45'), Math.min(0.45, run * 0.7));
    c.multiplyScalar(0.9 + 0.1 * Math.min(1, at.y / h + 0.3));
  };
  const rings = near ? 5 : 2;
  const sides = near ? 40 : 18;
  kit.add('paint', new THREE.CylinderGeometry(r, r, h + 3, sides, rings, true), tone, [0, h / 2 - 1.5, 0], { grain: 1, paint: wash });
  kit.lathe('paint', [[r + 0.08, h - 0.1], [r + 0.08, h], [r * 0.5, h + r * 0.09], [0.02, h + r * 0.14]], tone, [0, 0, 0], { sides, shade: 0.94 });
  if (near) {
    for (let i = 1; i < rings; i++) kit.add('paint', new THREE.TorusGeometry(r + 0.015, 0.03, 3, sides), tone, [0, (h * i) / rings, 0], { turn: [Math.PI / 2, 0, 0], shade: 0.82 });
    railing(kit, r - 0.1, h, '#a8924a');
    const steps = Math.floor(h / 0.3);
    const from = rand() * 6;
    for (let i = 0; i < steps; i++) {
      const a = from + (i * 0.36) / r;
      kit.group([Math.cos(a) * (r + 0.42), 0.3 * (i + 1), Math.sin(a) * (r + 0.42)], -a, () => {
        kit.box('rust', [0.75, 0.04, 0.3], '#6f6a5c', [0, 0, 0], { bevel: 0 });
        if (i % 3 === 0) kit.box('rust', [0.035, 1, 0.035], '#a8924a', [0.36, 0.5, 0], { bevel: 0, hide: '-y +y' });
      });
    }
  }
  return r + 1;
}

/** Bateria de silos altos com passarela em cima. */
export function silos(kit: Kit, rand: Rand, style: YardStyle, near: boolean): number {
  const n = 2 + Math.floor(rand() * 3);
  const [r, h] = [span(rand, 1.9, 2.8), span(rand, 13, 19)];
  const tone = pick(rand, ['#b9bcb6', style.concrete, ...style.walls]);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * r * 2.12;
    kit.add('sheet', new THREE.CylinderGeometry(r, r, h, near ? 22 : 12, near ? 4 : 2, true), tone, [x, h / 2 + 2.6, 0], { grain: 1, shade: span(rand, 0.9, 1.06) });
    kit.lathe('paint', [[r + 0.06, h + 2.6], [r * 0.2, h + 2.6 + r * 0.55], [0.02, h + 2.6 + r * 0.6]], tone, [x, 0, 0], { sides: near ? 22 : 12 });
    kit.tube('paint', 0.3, r, 2.1, tone, [x, 1.6, 0], { sides: near ? 16 : 10, open: true, shade: 0.8 });
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; kit.box('rust', [0.2, 6, 0.2], '#5d5c58', [x + Math.cos(a) * r * 0.94, 0, Math.sin(a) * r * 0.94], { bevel: 0, hide: '-y +y' }); }
  }
  const [wide, y] = [n * r * 2.12, h + 2.6 + r * 0.7];
  kit.box('steel', [wide + 2, 0.12, 1.2], '#7a7f7c', [0, y, 0], { bevel: 0 });
  for (const z of [-0.58, 0.58]) for (const up of [0.55, 1.05]) kit.box('rust', [wide + 2, 0.045, 0.045], '#a8924a', [0, y + up, z], { bevel: 0 });
  kit.box('sheet', [2, 2.2, 1.8], tone, [wide / 2 - 0.4, y + 1.1, 0], { bevel: 0, hide: '-y', shade: 0.85 });
  // Esteira inclinada que alimenta os silos.
  bar(kit, [wide / 2 + 0.5, y + 1, 0], [wide / 2 + h * 0.95, 1, 0], 0.55, '#7a7f7c', 4);
  return wide / 2 + r;
}

/** Chaminé de concreto com faixas vermelhas e brancas no alto. */
export function chimney(kit: Kit, rand: Rand, style: YardStyle, h = span(rand, 34, 52)): number {
  const [low, high] = [h * 0.047, h * 0.029];
  const bands = 26;
  kit.add('concrete', new THREE.CylinderGeometry(high, low, h + 3, 20, bands, true), style.concrete, [0, h / 2 - 1.5, 0], {
    grain: 1,
    paint: (at, _, c) => { const k = at.y / h; if (k > 0.62) c.set(Math.floor((k - 0.62) / 0.076) % 2 ? '#cfcac0' : '#a4443a'); c.multiplyScalar(0.86 + 0.14 * Math.sin(Math.atan2(at.z, at.x) * 5 + at.y * 0.05)); if (k > 0.985) c.multiplyScalar(0.35); },
  });
  kit.tube('cloth', high * 0.86, high * 0.86, 0.05, '#141312', [0, h - 0.15, 0], { sides: 14, clean: true });
  for (const k of [0.4, 0.7, 0.97]) kit.add('rust', new THREE.TorusGeometry(low + (high - low) * k + 0.35, 0.08, 3, 18), '#5f5d58', [0, h * k, 0], { turn: [Math.PI / 2, 0, 0] });
  return low + 0.5;
}

/** Torre de resfriamento: casca hiperbólica sobre pilares em V. */
export function coolingTower(kit: Kit, rand: Rand, style: YardStyle, h = span(rand, 62, 78)): number {
  const [base, throat, at] = [h * 0.39, h * 0.235, h * 0.74];
  const bend = at / Math.sqrt((base / throat) ** 2 - 1);
  const r = (y: number) => throat * Math.sqrt(1 + ((y - at) / bend) ** 2);
  const [low, rows, sides] = [h * 0.075, 16, 48];
  const profile = Array.from({ length: rows + 1 }, (_, i) => { const y = low + ((h - low) * i) / rows; return new THREE.Vector2(r(y), y); });
  kit.add('concrete', new THREE.LatheGeometry(profile, sides), style.concrete, [0, 0, 0], {
    grain: 1,
    // Chuva que escorre da borda, anéis de concretagem e pé mais escuro.
    paint: (p, _, c) => { const a = Math.atan2(p.z, p.x); const run = 0.5 + 0.5 * Math.sin(a * 24 + Math.sin(a * 7) * 3); c.multiplyScalar((0.88 + 0.12 * run) * (0.8 + 0.2 * Math.min(1, p.y / h + 0.25)) * (1 - 0.18 * run * Math.max(0, p.y / h - 0.55))); },
  });
  // Por dentro, só o que se vê da borda.
  kit.add('concrete', new THREE.LatheGeometry([new THREE.Vector2(r(h) - 0.5, h), new THREE.Vector2(r(h * 0.86) - 0.6, h * 0.86)], sides), '#5d5d59', [0, 0, 0], { grain: 1 });
  kit.add('concrete', new THREE.TorusGeometry(r(h) - 0.2, 0.45, 5, sides), style.concrete, [0, h, 0], { turn: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < sides / 2; i++) for (const m of [-1, 1]) {
    const [a, b] = [((i + 0.5) / (sides / 2)) * Math.PI * 2, ((i + 0.5 + m * 0.42) / (sides / 2)) * Math.PI * 2];
    bar(kit, [Math.cos(a) * base * 1.02, -1, Math.sin(a) * base * 1.02], [Math.cos(b) * r(low), low + 0.3, Math.sin(b) * r(low)], 0.42, style.concrete, 4);
  }
  // Fundo escuro atrás dos pilares.
  kit.tube('cloth', base * 0.93, r(low) * 0.96, low + 1, '#2a2b2b', [0, low / 2, 0], { sides: 24, open: true, clean: true });
  return base + 3;
}

/** Caixa d'água elevada, de chapa, em quatro pernas travadas. */
export function waterTower(kit: Kit, rand: Rand, style: YardStyle): number {
  const [h, r, tall] = [span(rand, 13, 18), span(rand, 2.4, 3.3), span(rand, 3.6, 4.6)];
  const tone = pick(rand, style.walls);
  kit.add('sheet', new THREE.CylinderGeometry(r, r, tall, 22, 3, true), tone, [0, h + tall / 2, 0], { grain: 1, paint: (at, _, c) => c.lerp(new THREE.Color('#6f4a36'), 0.5 * Math.max(0, Math.sin(Math.atan2(at.z, at.x) * 7)) ** 4 * (1 - (at.y - h) / tall)) });
  kit.lathe('sheet', [[r + 0.15, h + tall], [0.1, h + tall + r * 0.62], [0.02, h + tall + r * 0.66]], tone, [0, 0, 0], { sides: 22, shade: 0.85 });
  kit.lathe('sheet', [[0.2, h - r * 0.42], [r * 0.7, h - r * 0.24], [r, h]], tone, [0, 0, 0], { sides: 22, shade: 0.7 });
  railing(kit, r + 0.5, h - 0.05, '#6d6a63', 12);
  kit.tube('steel', r + 0.55, r + 0.55, 0.06, '#6d6a63', [0, h - 0.05, 0], { sides: 20 });
  kit.tube('paint', 0.18, 0.18, h, '#8b8f8c', [0, h / 2, 0], { sides: 7, open: true });
  const leg = (q: number, y: number): Vec3 => { const a = Math.PI / 4 + (q * Math.PI) / 2; const k = r * (1.28 - (0.38 * y) / h); return [Math.cos(a) * k, y, Math.sin(a) * k]; };
  for (let q = 0; q < 4; q++) {
    bar(kit, leg(q, -2), leg(q, h), 0.14, '#5f5e5a', 5);
    for (let i = 0; i < 3; i++) {
      const [a, b] = [(h * i) / 3, (h * (i + 1)) / 3];
      bar(kit, leg(q, a), leg(q + 1, b), 0.035, '#5f5e5a');
      bar(kit, leg(q + 1, a), leg(q, b), 0.035, '#5f5e5a');
      bar(kit, leg(q, b), leg(q + 1, b), 0.06, '#5f5e5a');
    }
  }
  return r + 1.5;
}

/** Torre de alta tensão em treliça. Devolve os pontos dos fios no espaço da peça. */
export function pylon(kit: Kit, h: number, tone = '#8a908e'): Vec3[] {
  const half = (y: number) => (y < h * 0.62 ? 2.5 - (1.75 * y) / (h * 0.62) : 0.75);
  const corner = (q: number, y: number): Vec3 => { const a = Math.PI / 4 + (q * Math.PI) / 2; const k = half(y) * Math.SQRT2; return [Math.cos(a) * k, y, Math.sin(a) * k]; };
  const levels = [-1, h * 0.16, h * 0.3, h * 0.42, h * 0.53, h * 0.62, h * 0.72, h * 0.82, h * 0.92];
  for (let q = 0; q < 4; q++) for (let i = 1; i < levels.length; i++) {
    const [a, b] = [levels[i - 1], levels[i]];
    bar(kit, corner(q, a), corner(q, b), 0.075, tone);
    bar(kit, corner(q, a), corner(q + 1, b), 0.035, tone);
    bar(kit, corner(q + 1, a), corner(q, b), 0.035, tone);
  }
  for (let q = 0; q < 4; q++) bar(kit, corner(q, h * 0.92), [0, h, 0], 0.06, tone);
  const wires: Vec3[] = [];
  for (const [y, long] of [[h * 0.66, 5.4], [h * 0.78, 4.4], [h * 0.9, 3.4]]) for (const s of [-1, 1]) {
    const tip: Vec3 = [s * long, y + 0.25, 0];
    for (const z of [-0.7, 0.7]) { bar(kit, [s * 0.7, y, z], tip, 0.05, tone); bar(kit, [s * 0.7, y + 0.95, z], tip, 0.04, tone); }
    kit.tube('glass', 0.09, 0.09, 1, '#6a5148', [tip[0], tip[1] - 0.55, 0], { sides: 6, clean: true });
    wires.push([tip[0], tip[1] - 1.05, 0]);
  }
  return wires;
}

/** Poste alto com refletores de pátio. */
export function floodlight(kit: Kit, rand: Rand, h = span(rand, 15, 20)): number {
  kit.tube('steel', 0.26, 0.13, h, '#8c9290', [0, h / 2, 0], { sides: 8, open: true });
  kit.add('rust', new THREE.TorusGeometry(0.75, 0.06, 4, 14), '#5f625f', [0, h, 0], { turn: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 6; i++) kit.group([0, h, 0], (i / 6) * Math.PI * 2, () => {
    kit.box('paint', [0.46, 0.36, 0.22], '#4c504e', [0, 0.05, 0.85], { bevel: 0, turn: [0.6, 0, 0] });
    kit.box('glass', [0.4, 0.3, 0.02], '#c9cdc6', [0, -0.02, 0.965], { bevel: 0, turn: [0.6, 0, 0], hide: '-z -x +x -y +y', clean: true });
  });
  return 1;
}

/** Pórtico de carga: duas pernas em A, viga em treliça, cabine e gancho. */
export function gantry(kit: Kit, rand: Rand, tone = '#b88a35'): number {
  const [w, h] = [span(rand, 16, 22), span(rand, 10, 13)];
  for (const s of [-1, 1]) {
    for (const z of [-2.6, 2.6]) bar(kit, [(s * w) / 2, 0, z], [(s * w) / 2, h, z * 0.25], 0.22, tone, 4);
    kit.box('paint', [0.5, 0.6, 6.2], tone, [(s * w) / 2, 0.5, 0], { bevel: 0 });
    bar(kit, [(s * w) / 2, h * 0.5, -1.7], [(s * w) / 2, h * 0.5, 1.7], 0.14, tone, 4);
  }
  for (const z of [-0.7, 0.7]) for (const y of [h, h + 1.3]) kit.box('paint', [w + 6, 0.22, 0.2], tone, [0, y, z], { bevel: 0 });
  const n = Math.floor((w + 6) / 1.5);
  for (let i = 0; i < n; i++) for (const z of [-0.7, 0.7]) { const x = -(w + 6) / 2 + i * 1.5; bar(kit, [x, i % 2 ? h : h + 1.3, z], [x + 1.5, i % 2 ? h + 1.3 : h, z], 0.05, tone); }
  const x = span(rand, -0.25, 0.25) * w;
  kit.box('paint', [2, 0.9, 1.9], '#54585a', [x, h - 0.5, 0], { bevel: 0 });
  kit.box('paint', [1.6, 1.9, 1.6], tone, [w * 0.36, h - 1.2, 0], { bevel: 0, shade: 0.9 });
  kit.box('glass', [1.3, 0.8, 0.02], '#263036', [w * 0.36, h - 0.95, 0.82], { bevel: 0, hide: '-z -x +x -y +y', clean: true });
  for (const z of [-0.4, 0.4]) bar(kit, [x, h - 0.9, z], [x, h * 0.45, z * 0.4], 0.03, '#2a2a29');
  kit.box('rust', [0.7, 0.5, 0.6], '#4a4744', [x, h * 0.45, 0], { bevel: 0.05 });
  return w / 2 + 3;
}

/** Pirâmide em degraus com escadaria e templo no alto, tomada por musgo. */
export function steppedPyramid(kit: Kit, rand: Rand, tone: string, moss: string, wide = 34, steps = 8): number {
  const high = 2.4;
  const green = new THREE.Color(moss);
  const paint = (seed: number) => (at: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => {
    const spot = 0.5 + 0.5 * Math.sin(at.x * 0.9 + seed) * Math.sin(at.z * 1.1 + at.y * 1.7 + seed * 2);
    c.lerp(green, Math.min(0.85, (n.y > 0.5 ? 0.7 : 0.25) * (0.5 + spot)));
    c.multiplyScalar(0.82 + 0.3 * spot);
  };
  for (let i = 0; i < steps; i++) {
    const w = wide * (1 - i / (steps + 1.6));
    const y = i * high;
    kit.box('stone', [w, high * 0.74 + (i ? 0 : 4), w], tone, [0, y + (high * 0.74) / 2 - (i ? 0 : 2), 0], { bevel: 0, hide: '-y', cuts: [6, 1, 6], paint: paint(i * 1.3), shade: span(rand, 0.9, 1.05) });
    // Cornija saltada em cada degrau: é ela que faz a sombra.
    kit.box('stone', [w + 0.7, high * 0.26, w + 0.7], tone, [0, y + high * 0.87, 0], { bevel: 0, cuts: [6, 1, 6], paint: paint(i * 2.1 + 5), shade: 1.05 });
  }
  const top = steps * high;
  const run = wide * 0.5 + 1.5;
  for (let q = 0; q < 4; q += 1) kit.group([0, 0, 0], (q * Math.PI) / 2, () => {
    const n = 26;
    const inner = wide * (1 - (steps - 1) / (steps + 1.6)) * 0.5;
    for (let i = 0; i < n; i++) { const k = i / n; kit.box('stone', [5, top / n, (run - inner) / n + 0.5], tone, [0, (i + 0.5) * (top / n), run - (run - inner) * k], { bevel: 0, hide: '-y -z', paint: paint(i + q * 7) }); }
    for (const m of [-1, 1]) {
      const long = Math.hypot(run - inner, top);
      kit.box('stone', [0.9, 0.9, long], tone, [m * 2.9, top / 2 + 0.25, (run + inner) / 2], { bevel: 0, turn: [Math.atan2(top, run - inner), 0, 0], cuts: [1, 1, 8], paint: paint(q * 3 + m) });
    }
  });
  const room = wide * 0.2;
  for (let q = 0; q < 4; q++) kit.group([0, 0, 0], (q * Math.PI) / 2, () => { for (const m of [-1, 1]) kit.box('stone', [room * 0.62, 3.4, 0.9], tone, [m * room * 0.66, top + 1.7, room * 0.95], { bevel: 0, hide: '-y', paint: paint(q + 9) }); });
  kit.box('stone', [room * 2.3, 0.8, room * 2.3], tone, [0, top + 3.8, 0], { bevel: 0, cuts: [2, 1, 2], paint: paint(4) });
  kit.box('stone', [room * 1.6, 2.2, room * 0.5], tone, [0, top + 5.2, 0], { bevel: 0, hide: '-y', paint: paint(8) });
  return wide * 0.62;
}

/** Pirâmide lisa ao longe: fiadas de pedra marcadas na cor e ponta gasta. */
export function pyramid(kit: Kit, rand: Rand, tone: string, half = 58, high = 74): number {
  const rows = 26;
  const seed = rand() * 9;
  for (let i = 0; i < rows; i++) {
    const [a, b] = [1 - i / rows, 1 - (i + 1) / rows];
    const lip = 0.985;
    for (let q = 0; q < 4; q++) kit.group([0, 0, 0], (q * Math.PI) / 2, () => {
      const cols = 6;
      for (let k = 0; k < cols; k++) {
        const at = (s: number, t: number): Vec3 => [(s * 2 - 1) * half * t, 0, half * t];
        const [l0, l1, h0, h1] = [at(k / cols, a), at((k + 1) / cols, a), at((k + 1) / cols, b * lip), at(k / cols, b * lip)];
        const [y0, y1] = [(high * i) / rows, (high * (i + 1)) / rows];
        panel(kit, 'stone', [[l0[0], y0, l0[2]], [l1[0], y0, l1[2]], [h0[0], y1, h0[2]], [h1[0], y1, h1[2]]], [[0, 0], [half / 3, 0], [half / 3, 3], [0, 3]], tone, 0.9 + 0.16 * Math.sin(i * 2.4 + k * 1.7 + q + seed) * (0.4 + 0.6 * (i % 2)));
      }
    });
  }
  return half * 1.1;
}

/** Obelisco com ponta dourada e base em degraus; a gravura é só sugestão de sombra na cor. */
export function obelisk(kit: Kit, rand: Rand, tone: string, h = span(rand, 13, 19)): number {
  const w = h * 0.085;
  for (let i = 0; i < 3; i++) kit.box('stone', [w * (3.2 - i * 0.7), 0.5 + (i ? 0 : 3), w * (3.2 - i * 0.7)], tone, [0, 0.25 + i * 0.5 - (i ? 0 : 1.5), 0], { bevel: 0.03, hide: '-y', shade: 0.95 });
  const g = new THREE.CylinderGeometry(w * 0.66 * Math.SQRT1_2 * 1.4, w * Math.SQRT1_2 * 1.4, h, 4, 18, true).rotateY(Math.PI / 4);
  kit.add('carved', g.toNonIndexed(), tone, [0, 1.5 + h / 2, 0], { grain: 1, paint: (at, _, c) => c.multiplyScalar(0.94 + 0.08 * Math.sin(at.y * 5.3) * Math.sin(at.y * 1.9)) });
  kit.tube('steel', w * 0.66 * Math.SQRT1_2 * 1.4, 0.01, w * 1.1, '#c39a4a', [0, 1.5 + h + w * 0.55, 0], { sides: 4, turn: [0, Math.PI / 4, 0] });
  return w * 2;
}
