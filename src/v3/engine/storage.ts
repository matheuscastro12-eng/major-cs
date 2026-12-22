// Leitura e gravação dos saves. Sem localStorage (servidor, teste, modo privado) vira um no-op seguro.
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): SaveStorage | null {
  try {
    return (globalThis as { localStorage?: SaveStorage }).localStorage ?? null;
  } catch {
    // Navegador com armazenamento bloqueado.
    return null;
  }
}

/** Save ausente, corrompido ou de outro formato devolve null. */
export function readSave<T>(key: string, isValid: (value: Partial<T>) => boolean, storage = browserStorage()): T | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(key) ?? 'null');
    return value && typeof value === 'object' && isValid(value as Partial<T>) ? (value as T) : null;
  } catch {
    return null;
  }
}

/** false quando não deu para gravar (cota cheia ou modo privado). */
export function writeSave(key: string, value: unknown, storage = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
