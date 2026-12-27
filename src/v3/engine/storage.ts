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

/** Onde fica o save que não abriu. A tela de erro usa o mesmo nome. */
export const asideKey = (key: string) => `${key}-guardado`;

/** Há texto gravado que o jogo não conseguiu abrir: fica uma cópia ao lado, antes que uma carreira nova grave por cima. */
export function keepUnread(key: string, storage = browserStorage()): void {
  try {
    const text = storage?.getItem(key);
    if (text && text !== 'null' && storage!.getItem(asideKey(key)) !== text) storage!.setItem(asideKey(key), text);
  } catch {
    // Sem espaço para os dois: o original continua lá até a próxima gravação.
  }
}

/** O save desta chave está gravado, e é o mesmo que não abriu. */
export function isUnread(key: string, storage = browserStorage()): boolean {
  try {
    const text = storage?.getItem(key);
    return !!text && storage!.getItem(asideKey(key)) === text;
  } catch {
    return false;
  }
}
