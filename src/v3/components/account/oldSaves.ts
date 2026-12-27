// Saves da versão anterior do jogo. Esta não abre nenhum deles, e também não apaga.
const OLD = /^rtm-(career|rtp|ultimate)-v1(__s\d)?$/;

const found = (): [string, string][] => {
  try {
    return Object.keys(localStorage)
      .filter((key) => OLD.test(key))
      .map((key): [string, string] => [key, localStorage.getItem(key) ?? ""])
      .filter(([, text]) => text.length > 20);
  } catch {
    return [];
  }
};
/** Há algum neste navegador? */
export const oldSavesHere = (): boolean => found().length > 0;
/** Todos num arquivo, do jeito que a versão anterior gravou. */
export const oldSavesFile = (): Blob => new Blob([JSON.stringify(Object.fromEntries(found()))], { type: "application/json" });
/** Os lugares da conta que esta versão usa começam com v3-. */
export const isOldSlot = (slot: string) => !slot.startsWith("v3-");
