import { assetGroup } from './assetGroups.ts';

declare const __RTM_ASSETS__: Record<string, string> | undefined;
/** Versão de cada grupo, pelo conteúdo. Quem preenche é o build do site (scripts/heavy-assets.ts); fora dele não há versão. */
const VERSIONS: Record<string, string> = typeof __RTM_ASSETS__ === 'undefined' ? {} : __RTM_ASSETS__;

/**
 * Endereço de um arquivo pesado de public/ (mapas, modelos, texturas, sons). Com a versão nele, o navegador guarda para sempre
 * (vercel.json) e nunca mistura arquivo velho com código novo. Quem adianta e quem usa precisam pedir o mesmo endereço.
 */
export function assetUrl(path: string, versions = VERSIONS): string {
  const v = versions[assetGroup(path)];
  return `${import.meta.env?.BASE_URL ?? '/'}${path}${v ? `?v=${v}` : ''}`;
}

/** O conteúdo de um arquivo que o build pode ter comprimido: em desenvolvimento ele vem aberto, e o cru que ficou guardado no navegador de alguém também abre. */
export async function assetBytes(res: Response): Promise<ArrayBuffer> {
  const file = await res.arrayBuffer();
  const [a, b] = new Uint8Array(file, 0, Math.min(2, file.byteLength));
  return a === 0x1f && b === 0x8b ? new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : file;
}
