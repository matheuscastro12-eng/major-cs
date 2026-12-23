// O mapa viaja como BSP em gzip, com a luz guardada em diferenças: vizinho quase igual comprime pela metade.
// Quem grava é scripts/gotv-engine/build-map.ts.

/** Onde o cabeçalho do BSP2 guarda início e tamanho da luz (bloco 8). */
const LIGHT = 4 + 8 * 8;
/** Degrau da luz. Três em 255 some embaixo da textura. */
const STEP = 3;

function lightOf(file: Uint8Array): Uint8Array {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  return file.subarray(view.getInt32(LIGHT, true), view.getInt32(LIGHT, true) + view.getInt32(LIGHT + 4, true));
}

export function packLight(bsp: Uint8Array): Uint8Array {
  const file = bsp.slice();
  const light = lightOf(file);
  for (let i = 0; i < light.length; i++) light[i] = Math.min(255, Math.round(light[i] / STEP) * STEP);
  for (let i = light.length - 1; i >= 3; i--) light[i] -= light[i - 3];
  return file;
}

/** Desfaz `packLight` no próprio vetor. */
export function unpackLight(file: Uint8Array): Uint8Array {
  const light = lightOf(file);
  for (let i = 3; i < light.length; i++) light[i] += light[i - 3];
  return file;
}

export async function loadMapFile(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  // Arquivo que não existe volta como index.html, não como 404.
  if (!response.ok || !response.body || response.headers.get('content-type')?.includes('text/html')) throw new Error(`engine: mapa não convertido (${url})`);
  const open = response.body.pipeThrough(new DecompressionStream('gzip'));
  return unpackLight(new Uint8Array(await new Response(open).arrayBuffer()));
}
