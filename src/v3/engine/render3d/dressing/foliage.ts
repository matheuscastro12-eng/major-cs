// Folhagem recortada: uma imagem com quatro desenhos (folha larga, folha miúda, capim e ramo fino). Cada carta da malha
// mostra um deles, e o que não é folha some no shader. Desenhada aqui: não há foto para baixar.
import * as THREE from 'three';
import { seeded, tryCanvas } from '../textures.ts';
import { UV_SPAN } from './format.ts';

/** Onde fica cada desenho: a UV da carta vai de `[x, y]` a `[x + 1, y + 1]`. O pé da planta é o lado de baixo. */
export const SPRAYS = { broad: [0, 0], small: [1, 0], grass: [0, 1], needle: [1, 1] } as const;
export type Spray = keyof typeof SPRAYS;

const TILE = 512;
/** Claridade média gravada no vermelho: o shader divide por ela. */
export const SPRAY_TONE = 0.62;

type Rand = () => number;

/** Folha em ponta: da base `(x, y)` na direção `angle`. Vermelho = claridade, verde = máscara. */
function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, long: number, wide: number, tone: number, curl = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const shade = (k: number) => `rgb(${Math.round(255 * Math.min(1, Math.max(0, k)))},255,0)`;
  const side = (s: number) => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(long * 0.22, s * wide * 0.72, long * 0.66, s * wide * 0.6 + curl * long, long, curl * long);
    ctx.quadraticCurveTo(long * 0.5, curl * long * 0.4, 0, 0);
    ctx.fill();
  };
  // Metade clara, metade na sombra: a nervura aparece sem precisar de linha.
  ctx.fillStyle = shade(tone);
  side(1);
  ctx.fillStyle = shade(tone * 0.78);
  side(-1);
  ctx.restore();
}

function draw(ctx: CanvasRenderingContext2D, rand: Rand): void {
  const span = (a: number, b: number) => a + (b - a) * rand();
  const tile = (name: Spray, work: () => void) => {
    const [x, y] = SPRAYS[name];
    ctx.save();
    ctx.beginPath();
    // Linha de baixo da imagem = v 0: o canvas é virado na subida para a GPU.
    ctx.rect(x * TILE, (1 - y) * TILE, TILE, TILE);
    ctx.clip();
    ctx.translate(x * TILE, (1 - y) * TILE);
    work();
    ctx.restore();
  };
  ctx.fillStyle = `rgb(${Math.round(SPRAY_TONE * 255)},0,0)`;
  ctx.fillRect(0, 0, TILE * 2, TILE * 2);
  const c = TILE / 2;
  tile('broad', () => {
    // Galhos que saem do meio, com folhas largas dos dois lados; as de trás escuras, as da frente claras.
    for (let layer = 0; layer < 4; layer++) for (let b = 0; b < 13; b++) {
      const a = (b / 13) * Math.PI * 2 + layer * 0.37 + span(-0.2, 0.2);
      const reach = TILE * span(0.22, 0.42);
      for (let k = 0; k < 7; k++) {
        const r = (0.12 + k * 0.145) * reach;
        const [x, y] = [c + Math.cos(a) * r, c + Math.sin(a) * r];
        for (const s of [-1, 1]) leaf(ctx, x, y, a + s * span(0.5, 1.2), TILE * span(0.055, 0.095), TILE * span(0.026, 0.04), 0.36 + layer * 0.13 + span(-0.09, 0.13), span(-0.12, 0.12));
      }
      leaf(ctx, c + Math.cos(a) * reach, c + Math.sin(a) * reach, a, TILE * 0.075, TILE * 0.034, 0.42 + layer * 0.13);
    }
  });
  tile('small', () => {
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 230; i++) {
      const [a, r] = [rand() * Math.PI * 2, Math.sqrt(rand()) * TILE * 0.42 * span(0.82, 1.06)];
      leaf(ctx, c + Math.cos(a) * r, c + Math.sin(a) * r, a + span(-1.4, 1.4), TILE * span(0.045, 0.075), TILE * span(0.018, 0.03), 0.4 + layer * 0.17 + span(-0.1, 0.14));
    }
  });
  tile('grass', () => {
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 26; i++) {
      const x = TILE * span(0.1, 0.9);
      const high = TILE * span(0.4, 0.96) * (1 - Math.abs(x / TILE - 0.5) * 0.55);
      const lean = (x / TILE - 0.5) * TILE * 0.34 + TILE * span(-0.12, 0.12);
      const wide = TILE * span(0.008, 0.016);
      const tone = 0.36 + layer * 0.18 + span(-0.06, 0.14);
      const g = ctx.createLinearGradient(0, TILE, 0, TILE - high);
      g.addColorStop(0, `rgb(${Math.round(255 * tone * 0.55)},255,0)`);
      g.addColorStop(1, `rgb(${Math.round(255 * Math.min(1, tone * 1.2))},255,0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x - wide, TILE);
      ctx.quadraticCurveTo(x - wide * 0.6, TILE - high * 0.6, x + lean, TILE - high);
      ctx.quadraticCurveTo(x + wide * 1.4, TILE - high * 0.5, x + wide, TILE);
      ctx.fill();
    }
  });
  tile('needle', () => {
    // Ramo de pinheiro ou cipreste: haste no meio e raminhos que sobem dos lados.
    for (let layer = 0; layer < 2; layer++) for (let i = 0; i < 46; i++) {
      const k = i / 46;
      const y = TILE * (0.97 - k * 0.92);
      const reach = TILE * 0.42 * Math.sin(Math.PI * Math.min(1, 0.16 + k * 0.86)) ** 0.8;
      for (const s of [-1, 1]) {
        const a = -Math.PI / 2 + s * span(0.75, 1.1);
        const long = reach * span(0.72, 1.05);
        const tone = 0.42 + layer * 0.24 + span(-0.08, 0.12);
        for (let q = 0; q < 7; q++) {
          const [bx, by] = [c + Math.cos(a) * long * (q / 7), y + Math.sin(a) * long * (q / 7)];
          for (const e of [-1, 1]) leaf(ctx, bx, by, a + e * 0.5, TILE * 0.052, TILE * 0.011, tone);
        }
      }
    }
  });
}

/** Imagem da folhagem: verde = recorte, vermelho = claridade. A UV vem da malha em unidades de carta. */
export function createSprayTexture(): THREE.Texture {
  const surface = tryCanvas(TILE * 2, TILE * 2);
  let texture: THREE.Texture;
  if (surface) {
    draw(surface.ctx, seeded(4127));
    texture = new THREE.CanvasTexture(surface.canvas);
  } else {
    texture = new THREE.DataTexture(new Uint8Array([158, 255, 0, 255]), 1, 1);
    texture.needsUpdate = true;
  }
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(UV_SPAN / 2);
  texture.anisotropy = 4;
  texture.name = 'folhagem';
  return texture;
}

/** Encaixe no shader da peça: o recorte que não some de longe. `sprayTexel` é lido em FITTED_BODY (scene.ts). */
export const SPRAY_CUT = /* glsl */ `
{
  // A média da redução come a folha: de longe o recorte aceita menos.
  vec2 dx = dFdx(vAlphaMapUv) * ${(TILE * 2).toFixed(1)}, dy = dFdy(vAlphaMapUv) * ${(TILE * 2).toFixed(1)};
  float level = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  diffuseColor.a *= sprayTexel.g * (1.0 + level * 0.3);
}
`;
