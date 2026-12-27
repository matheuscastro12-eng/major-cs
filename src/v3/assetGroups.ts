/**
 * Arquivos de public/ que só fazem sentido juntos: a luz, os vãos e a malha de um mapa são gerados de uma vez, e o código que
 * os lê muda com eles. Cada grupo tem uma versão só, e mexer num mapa não faz ninguém baixar os outros de novo.
 */
export const ASSET_ROOTS = ['maps3d', 'models', 'textures', 'audio'] as const;

/** O que o site baixa do R2, e não da Vercel. O bucket guarda os mesmos arquivos de public/, com o mesmo caminho. */
export const REMOTE_ROOTS = ['maps3d', 'models', 'textures', 'audio'] as const;

/** path sem barra na frente: "maps3d/de_mirage_nav.json" → "maps3d/de_mirage". */
export const assetGroup = (path: string): string => /^maps3d\/de_[a-z0-9]+/.exec(path)?.[0] ?? path.split('/')[0];
