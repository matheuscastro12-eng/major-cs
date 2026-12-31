// O envio só do que mudou (ação push-delta). O banco nunca vê a receita: o save é montado aqui e gravado inteiro, no formato de
// sempre. Quem voltar este servidor para uma versão anterior encontra os saves como ela os deixaria.
import { createHash } from 'node:crypto';
import { applyDelta, insideOf } from '../src/state/cloudDelta.js';
import { decodeCloudSavePayload, MAX_CLOUD_SAVE_BYTES, openSave } from './cloud-save-codec.js';

/** Monta o save novo. null: a receita não serve para o que está gravado, e o jogo precisa mandar o save inteiro. */
export function buildFromDelta(stored: string, body: Record<string, unknown>): string | null {
  try {
    const from = insideOf(openSave(stored));
    if (from === null) return null;
    const ops: unknown = JSON.parse(decodeCloudSavePayload(String(body.delta ?? ''), body.encoding, body.originalBytes));
    const data = applyDelta(from, ops, MAX_CLOUD_SAVE_BYTES);
    if (createHash('sha256').update(data, 'utf8').digest('hex') !== body.hash) return null;
    // Mesma conferência do envio inteiro: JSON que abre, dentro do limite.
    return data && decodeCloudSavePayload(data, undefined, undefined);
  } catch {
    return null;
  }
}

/**
 * As últimas versões gravadas por esta instância, como estão no banco: a base do próximo envio quase sempre está aqui, e o save
 * não precisa sair do Neon. É só um atalho. A gravação continua exigindo que a linha do banco esteja na versão esperada.
 */
export class RecentSaves {
  private readonly saves = new Map<string, { at: number; stored: string }>();
  private size = 0;
  private readonly limit: number;
  constructor(limit = 24_000_000) { this.limit = limit; }

  get(key: string, at: number): string | null {
    const hit = this.saves.get(key);
    return hit?.at === at ? hit.stored : null;
  }
  put(key: string, at: number, stored: string): void {
    this.drop(key);
    if (!stored || stored.length > this.limit) return;
    this.saves.set(key, { at, stored });
    this.size += stored.length;
    for (const oldest of this.saves.keys()) {
      if (this.size <= this.limit) break;
      this.drop(oldest);
    }
  }
  drop(key: string): void {
    this.size -= this.saves.get(key)?.stored.length ?? 0;
    this.saves.delete(key);
  }
}
