import { assetGroup, REMOTE_ROOTS } from './assetGroups.ts';

declare const __RTM_ASSETS__: Record<string, string> | undefined;
/** Versão de cada grupo, pelo conteúdo. Quem preenche é o build do site (scripts/heavy-assets.ts); fora dele não há versão. */
const VERSIONS: Record<string, string> = typeof __RTM_ASSETS__ === 'undefined' ? {} : __RTM_ASSETS__;

declare const __RTM_REMOTE__: { host: string; sizes: Record<string, number> } | undefined;
/** De onde vêm os mapas, os modelos, as texturas e os sons, e o tamanho de cada um. Também é do build do site: em desenvolvimento, nos testes e no launcher eles são locais. */
const REMOTE = typeof __RTM_REMOTE__ === 'undefined' ? { host: '', sizes: {} } : __RTM_REMOTE__;

/**
 * Endereço de um arquivo pesado de public/ (mapas, modelos, texturas, sons). Com a versão nele, o navegador guarda para sempre
 * (vercel.json) e nunca mistura arquivo velho com código novo. Quem adianta e quem usa precisam pedir o mesmo endereço.
 */
export function assetUrl(path: string, versions = VERSIONS, host = REMOTE.host): string {
  const v = versions[assetGroup(path)];
  const base = host && REMOTE_ROOTS.some((root) => path.startsWith(`${root}/`)) ? `${host}/` : (import.meta.env?.BASE_URL ?? '/');
  return `${base}${path}${v ? `?v=${v}` : ''}`;
}

/** Bytes de um arquivo do R2, pelo endereço. O navegador não conta o tamanho do que vem de outro site sem Timing-Allow-Origin, e o bucket não manda. */
export function remoteSize(url: string, { host, sizes }: { host: string; sizes: Record<string, number> } = REMOTE): number {
  return host && url.startsWith(`${host}/`) ? (sizes[url.slice(host.length + 1).split('?')[0]] ?? 0) : 0;
}

/** O conteúdo de um arquivo que o build pode ter comprimido: em desenvolvimento ele vem aberto, e o cru que ficou guardado no navegador de alguém também abre. */
export async function assetBytes(res: Response): Promise<ArrayBuffer> {
  const file = await res.arrayBuffer();
  const [a, b] = new Uint8Array(file, 0, Math.min(2, file.byteLength));
  return a === 0x1f && b === 0x8b ? new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : file;
}
