import { gunzipSync, gzipSync } from 'node:zlib';

export const MAX_CLOUD_SAVE_BYTES = 2_000_000;
const MAX_ENCODED_BYTES = 2_000_000;

export class CloudSavePayloadError extends Error {}

function assertJson(data: string): void {
  if (!data) return; // tombstone
  try {
    JSON.parse(data);
  } catch {
    throw new CloudSavePayloadError('save inválido');
  }
}

// Aceita o protocolo antigo (JSON puro) e o novo transporte gzip+base64.
// O retorno é sempre o JSON original. Como ele fica no banco: packSave, no fim do arquivo.
export function decodeCloudSavePayload(
  wireData: string,
  encoding: unknown,
  originalBytes: unknown,
): string {
  if (encoding == null || encoding === '') {
    if (Buffer.byteLength(wireData, 'utf8') > MAX_CLOUD_SAVE_BYTES) {
      throw new CloudSavePayloadError('save grande demais');
    }
    assertJson(wireData);
    return wireData;
  }

  if (encoding !== 'gzip-base64') {
    throw new CloudSavePayloadError('codificação inválida');
  }

  const expectedBytes = Number(originalBytes);
  if (!Number.isInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > MAX_CLOUD_SAVE_BYTES) {
    throw new CloudSavePayloadError('tamanho original inválido');
  }
  if (
    wireData.length > MAX_ENCODED_BYTES
    || wireData.length % 4 !== 0
    || !/^[A-Za-z0-9+/]*={0,2}$/.test(wireData)
  ) {
    throw new CloudSavePayloadError('payload comprimido inválido');
  }

  try {
    const compressed = Buffer.from(wireData, 'base64');
    const restored = gunzipSync(compressed, { maxOutputLength: MAX_CLOUD_SAVE_BYTES + 1 });
    if (restored.byteLength !== expectedBytes || restored.byteLength > MAX_CLOUD_SAVE_BYTES) {
      throw new CloudSavePayloadError('tamanho descompactado inválido');
    }
    const data = restored.toString('utf8');
    if (!Buffer.from(data, 'utf8').equals(restored)) {
      throw new CloudSavePayloadError('save não está em UTF-8');
    }
    assertJson(data);
    return data;
  } catch (error) {
    if (error instanceof CloudSavePayloadError) throw error;
    throw new CloudSavePayloadError('não foi possível descompactar o save');
  }
}

// ── Como o save fica no banco ────────────────────────────────────────────────
// `gz1:<bytes do JSON>:<gzip em base64>`. O Postgres já comprime texto grande no disco, mas o devolve aberto: era o JSON
// inteiro que saía do Neon a cada leitura. Save em JSON nunca começa assim, então o antigo, gravado aberto, segue legível.

const STORED = 'gz1:';
const MIN_PACK_BYTES = 1024;

/** O save como a resposta o leva: aberto, ou do jeito que já estava comprimido. */
export interface SaveOnWire { data: string; encoding?: 'gzip-base64'; originalBytes?: number }

/**
 * Só os slots do jogo novo: o site anterior usa a mesma tabela com código próprio, que não abre este formato.
 * A prévia grava aberto, porque pode dividir o banco com uma produção mais velha que ela. CLOUD_SAVE_GZIP=0 desliga.
 */
export const packsSlot = (slot: string, env: Record<string, string | undefined> = process.env): boolean =>
  slot.startsWith('v3-') && env.VERCEL_ENV !== 'preview' && env.CLOUD_SAVE_GZIP?.trim() !== '0';

/** wire: o que o navegador mandou, já conferido por decodeCloudSavePayload. Se veio comprimido, é ele que fica. */
export function packSave(data: string, wire?: SaveOnWire): string {
  const bytes = Buffer.byteLength(data, 'utf8');
  if (bytes < MIN_PACK_BYTES) return data;
  const packed = `${STORED}${bytes}:${wire?.encoding === 'gzip-base64' ? wire.data : gzipSync(data).toString('base64')}`;
  return packed.length < bytes ? packed : data;
}

function split(stored: string): { bytes: number; body: string } | null {
  if (!stored.startsWith(STORED)) return null;
  const cut = stored.indexOf(':', STORED.length);
  return { bytes: Number(stored.slice(STORED.length, cut)), body: stored.slice(cut + 1) };
}

/** O JSON original, venha a linha aberta ou comprimida. */
export function openSave(stored: string): string {
  const packed = split(stored);
  return packed ? gunzipSync(Buffer.from(packed.body, 'base64'), { maxOutputLength: MAX_CLOUD_SAVE_BYTES + 1 }).toString('utf8') : stored;
}

/** gzip: o navegador disse que sabe abrir. Linha antiga, ainda aberta, também viaja comprimida para ele. */
export function sendSave(stored: string, gzip: boolean): SaveOnWire {
  if (!gzip) return { data: openSave(stored) };
  const packed = split(stored) ?? split(packSave(stored));
  return packed ? { data: packed.body, encoding: 'gzip-base64', originalBytes: packed.bytes } : { data: stored };
}
