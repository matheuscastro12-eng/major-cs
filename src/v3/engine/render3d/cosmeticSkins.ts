// Acabamento de luvas e faca. A WeaponLibrary pinta clones dos materiais: geometria, shader e dano são os mesmos.

/** Cores em hexadecimal CSS. */
export interface ViewmodelCosmetics {
  glove?: { main: string; pad: string; trim: string };
  knife?: { blade: string; handle: string; metalness: number; roughness: number };
}

/** Texto único por combinação, para o cache do viewmodel. */
export const cosmeticsKey = (c: ViewmodelCosmetics | null | undefined): string =>
  (c ? [...Object.values(c.glove ?? {}), '/', ...Object.values(c.knife ?? {})].join(',') : '');
