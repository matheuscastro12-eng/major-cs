/** Armazenamento injetável: localStorage no navegador, memória em testes e em modo privado bloqueado. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

const fallback = createMemoryStorage();

export function resolveStorage(custom?: StorageLike): StorageLike {
  if (custom) return custom;
  try {
    // `window` e não `globalThis`: o Node expõe um localStorage próprio que avisa e falha.
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Navegador com armazenamento bloqueado: o acesso à propriedade já lança.
  }
  return fallback;
}
