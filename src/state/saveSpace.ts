// Falta de espaço no navegador. O save é a última coisa que pode falhar: antes dele sai o que o jogo refaz sozinho ou nunca lê.

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** Base de times da versão antiga: ela mesma refaz na próxima visita, a não ser que tenha edição que ainda não subiu. */
const OLD_CACHE = ["major-cs-dataset-v3", "major-cs-dataset-remote-sync-v1", "major-cs-dataset-rev"],
  OLD_CACHE_EDITED = "major-cs-dataset-dirty-v1";

/** Do que faz menos falta para o que faz mais. Nenhum save, nem os que a tela de erro guardou, entra na lista. */
export function spare(store: Store): string[] {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i) ?? "");
  return [
    ...keys.filter((k) => k.endsWith(".corrupt")),
    ...(store.getItem(OLD_CACHE_EDITED) === "1" ? [] : OLD_CACHE.filter((k) => keys.includes(k))),
    ...keys.filter((k) => k.endsWith(".bak")),
  ];
}

/**
 * Tenta gravar. Sem espaço, tira uma sobra por vez e tenta de novo. false quando nem assim coube: o que estava gravado
 * continua lá.
 */
export function makeRoom(write: () => boolean, store: Store | null = local()): boolean {
  if (write()) return true;
  if (!store) return false;
  try {
    for (const key of spare(store)) {
      store.removeItem(key);
      if (write()) return true;
    }
  } catch {
    // Armazenamento bloqueado.
  }
  return false;
}

function local(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
