// Saves que foram trocados por outro. Ficam neste navegador, os três últimos de cada modo, para a pessoa poder voltar atrás.

export interface KeptSave {
  id: number;
  slot: string;
  /** De que aparelho era e quando foi gravado. */
  device: string;
  when: number;
  /** Quando saiu do lugar. */
  at: number;
  text: string;
}
const DB = "rtm-v3-guardados",
  STORE = "saves",
  KEEP = 3;

const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));

async function open(mode: IDBTransactionMode): Promise<IDBTransaction> {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
  const db = await ask(r);
  const tx = db.transaction(STORE, mode, { durability: "strict" });
  // Conexão aberta trava uma versão nova do banco em outra aba.
  tx.oncomplete = tx.onabort = () => db.close();
  return tx;
}

/** true só depois de o navegador confirmar a gravação. */
export async function keepSave(save: Omit<KeptSave, "id">): Promise<boolean> {
  try {
    const tx = await open("readwrite"),
      store = tx.objectStore(STORE),
      done = new Promise<boolean>((ok) => {
        tx.addEventListener("complete", () => ok(true));
        tx.addEventListener("abort", () => ok(false));
      }),
      all = (await ask(store.getAll())) as KeptSave[],
      mine = all.filter((k) => k.slot === save.slot).sort((a, b) => b.at - a.at);
    // O mesmo save guardado duas vezes ocuparia o lugar de outro.
    for (const old of [...mine.filter((k) => k.text === save.text), ...mine.filter((k) => k.text !== save.text).slice(KEEP - 1)]) store.delete(old.id);
    store.add(save);
    return await done;
  } catch {
    // Janela anônima, armazenamento bloqueado ou disco cheio.
    return false;
  }
}

/** Mais recente primeiro. */
export async function keptSaves(): Promise<KeptSave[]> {
  try {
    const tx = await open("readonly");
    return ((await ask(tx.objectStore(STORE).getAll())) as KeptSave[]).sort((a, b) => b.at - a.at);
  } catch {
    return [];
  }
}

export async function dropKept(id: number): Promise<void> {
  try {
    (await open("readwrite")).objectStore(STORE).delete(id);
  } catch {
    // Já não estava lá.
  }
}
