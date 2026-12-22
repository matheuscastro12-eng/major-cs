// Acabamento de luvas e faca. Troca só a cor e o brilho de materiais clonados: geometria, shader e dano são os mesmos.
import * as THREE from 'three';
import type { MaterialKey } from './weapons3d.ts';

/** Cores em hexadecimal CSS. */
export interface ViewmodelCosmetics {
  glove?: { main: string; pad: string; trim: string };
  knife?: { blade: string; handle: string; metalness: number; roughness: number };
}

export interface SkinPaint {
  color: string;
  metalness?: number;
  roughness?: number;
}

const GLOVE_SLOT: Partial<Record<MaterialKey, 'main' | 'pad' | 'trim'>> = {
  gloveTR: 'main', gloveCT: 'main', padTR: 'pad', padCT: 'pad', trimTR: 'trim', trimCT: 'trim',
};

/** A tinta de um material, ou null quando o cosmético não mexe nele. knife diz se a peça é da faca. */
export function skinOf(material: MaterialKey, cosmetics: ViewmodelCosmetics | null | undefined, knife: boolean): SkinPaint | null {
  const part = GLOVE_SLOT[material];
  if (part) return cosmetics?.glove ? { color: cosmetics.glove[part] } : null;
  if (!knife || !cosmetics?.knife) return null;
  const { blade, handle, metalness, roughness } = cosmetics.knife;
  if (material === 'blade') return { color: blade, metalness, roughness };
  return material === 'polymer' ? { color: handle } : null;
}

/** Texto único por combinação, para o cache do viewmodel. */
export const cosmeticsKey = (c: ViewmodelCosmetics | null | undefined): string =>
  (c ? [...Object.values(c.glove ?? {}), '/', ...Object.values(c.knife ?? {})].join(',') : '');

/** Clone pintado do material da biblioteca. As texturas continuam compartilhadas. */
export function paintMaterial(base: THREE.MeshStandardMaterial, { color, metalness, roughness }: SkinPaint): THREE.MeshStandardMaterial {
  const material = base.clone();
  material.color.set(color);
  if (metalness !== undefined) material.metalness = metalness;
  if (roughness !== undefined) material.roughness = roughness;
  return material;
}
