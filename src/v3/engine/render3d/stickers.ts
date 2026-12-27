// Sticker autografado: textura procedural em canvas e material por raridade.
import * as THREE from 'three';
import { createPatternTexture, seeded, tryCanvas } from './textures.ts';

export type StickerTier = 'PAPER' | 'HOLO' | 'GOLD';

export interface WeaponSticker {
  nick: string;
  tier: StickerTier;
  /** Cor do clube em hexadecimal CSS. */
  clubColor: string;
  majorLabel: string;
}

const WIDTH = 768;
const HEIGHT = 448;

export function stickerKey(s: WeaponSticker): string {
  return [s.nick, s.tier, s.clubColor, s.majorLabel].join('|');
}

/** Contorno de escudo largo, com folga para a borda branca de corte. */
function outline(ctx: CanvasRenderingContext2D, inset: number): void {
  const [l, r, t, b] = [inset, WIDTH - inset, inset, HEIGHT - inset];
  ctx.beginPath();
  ctx.moveTo(l + 46, t);
  ctx.lineTo(r - 46, t);
  ctx.lineTo(r, t + 70);
  ctx.lineTo(r - 26, b - 92);
  ctx.lineTo(WIDTH / 2 + 86, b - 26);
  ctx.lineTo(WIDTH / 2, b);
  ctx.lineTo(WIDTH / 2 - 86, b - 26);
  ctx.lineTo(l + 26, b - 92);
  ctx.lineTo(l, t + 70);
  ctx.closePath();
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, px: number, max: number): void {
  let size = px;
  ctx.font = font(size);
  while (size > 24 && ctx.measureText(text).width > max) {
    size -= 6;
    ctx.font = font(size);
  }
}

export function createStickerTexture(sticker: WeaponSticker): THREE.Texture {
  const surface = tryCanvas(WIDTH, HEIGHT);
  if (!surface) {
    const texture = createPatternTexture(sticker.tier === 'GOLD' ? 0xd9a93a : sticker.clubColor);
    texture.name = stickerKey(sticker);
    return texture;
  }
  const { canvas, ctx } = surface;
  const gold = sticker.tier === 'GOLD';
  const rand = seeded([...stickerKey(sticker)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261));

  // Borda de corte.
  outline(ctx, 6);
  ctx.fillStyle = gold ? '#fff0bd' : '#f7f5ef';
  ctx.fill();
  outline(ctx, 24);
  ctx.save();
  ctx.clip();
  const fill = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  if (gold) {
    [[0, '#7a4d0c'], [0.3, '#e9bd4c'], [0.48, '#fff2ae'], [0.62, '#d29a2b'], [1, '#80520f']].forEach(([at, c]) => fill.addColorStop(at as number, c as string));
  } else {
    const base = new THREE.Color(sticker.clubColor);
    const shade = (k: number) => `#${base.clone().multiplyScalar(k).getHexString()}`;
    fill.addColorStop(0, shade(0.3));
    fill.addColorStop(0.55, shade(1));
    fill.addColorStop(1, shade(0.42));
  }
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Fundo: lascas diagonais, mais fortes no holográfico.
  for (let i = 0; i < 26; i++) {
    const x = rand() * WIDTH * 1.2 - 80;
    const w = 14 + rand() * 60;
    ctx.fillStyle = `rgba(255,255,255,${(sticker.tier === 'HOLO' ? 0.1 : 0.04) + rand() * 0.06})`;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + w, 0);
    ctx.lineTo(x + w - 190, HEIGHT);
    ctx.lineTo(x - 190, HEIGHT);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(8,10,15,.72)';
  ctx.fillRect(0, 46, WIDTH, 58);
  ctx.fillStyle = gold ? '#ffe9a6' : '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = sticker.majorLabel.toUpperCase();
  fitFont(ctx, label, (px) => `${px}px "Bebas Neue", Impact, sans-serif`, 50, WIDTH - 190);
  ctx.fillText(label, WIDTH / 2, 78);

  // Autógrafo: traço escuro largo, traço claro por cima e a rubrica.
  ctx.save();
  ctx.translate(WIDTH / 2, 218);
  ctx.rotate(-0.075);
  fitFont(ctx, sticker.nick, (px) => `italic 700 ${px}px "Segoe Script", "Brush Script MT", "Snell Roundhand", "URW Chancery L", cursive`, 176, WIDTH - 170);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = gold ? '#3d2503' : 'rgba(6,8,12,.9)';
  ctx.lineWidth = 20;
  ctx.strokeText(sticker.nick, 0, 0);
  ctx.fillStyle = gold ? '#fff6cf' : '#ffffff';
  ctx.fillText(sticker.nick, 0, 0);
  const reach = Math.min(290, ctx.measureText(sticker.nick).width / 2 + 30);
  for (const [width, color] of [[17, gold ? '#3d2503' : 'rgba(6,8,12,.9)'], [7, gold ? '#fff6cf' : '#ffffff']] as const) {
    ctx.beginPath();
    ctx.moveTo(-reach, 84);
    ctx.bezierCurveTo(-reach * 0.3, 52, reach * 0.3, 116, reach, 62);
    ctx.bezierCurveTo(reach * 0.5, 82, reach * 0.1, 92, -reach * 0.2, 104);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(8,10,15,.78)';
  ctx.fillRect(WIDTH / 2 - 92, 344, 184, 42);
  ctx.fillStyle = gold ? '#ffe9a6' : sticker.tier === 'HOLO' ? '#c9f3ff' : '#ffffff';
  ctx.font = '34px "Bebas Neue", Impact, sans-serif';
  ctx.fillText({ PAPER: 'AUTÓGRAFO', HOLO: 'HOLO', GOLD: 'OURO' }[sticker.tier], WIDTH / 2, 367);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.name = stickerKey(sticker);
  return texture;
}

export function createStickerMaterial(sticker: WeaponSticker): THREE.MeshStandardMaterial {
  const { tier } = sticker;
  const material = new THREE.MeshStandardMaterial({
    map: createStickerTexture(sticker),
    transparent: true,
    alphaTest: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    metalness: { PAPER: 0, HOLO: 0.55, GOLD: 0.95 }[tier],
    roughness: { PAPER: 0.62, HOLO: 0.2, GOLD: 0.24 }[tier],
    envMapIntensity: { PAPER: 0.6, HOLO: 1.3, GOLD: 1.8 }[tier],
  });
  material.name = `sticker-${tier}`;
  if (tier === 'PAPER') return material;
  // O brilho corre pela folha conforme a arma balança: depende do ângulo de visão, não do tempo.
  const shine = tier === 'HOLO'
    ? 'vec3 foil = 0.5 + 0.5 * cos(6.2831 * (facing * 3.0 + vMapUv.x * 1.6 - vMapUv.y * 0.8 + vec3(0.0, 0.33, 0.67)));\n totalEmissiveRadiance += foil * (0.12 + diffuseColor.rgb * 0.45);'
    : 'float sweep = smoothstep(0.93, 1.0, sin((facing * 7.0 + vMapUv.x * 2.4 + vMapUv.y) * 3.1416));\n totalEmissiveRadiance += vec3(1.0, 0.82, 0.42) * (sweep * 0.5) + diffuseColor.rgb * 0.12;';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n{ float facing = dot(normalize(vViewPosition), normal); ${shine} }`,
    );
  };
  material.customProgramCacheKey = () => `sticker-${tier}`;
  return material;
}
