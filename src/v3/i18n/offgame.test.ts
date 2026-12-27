// Os textos dos minigames chegam em arquivo próprio: as mesmas chaves e os mesmos marcadores nos dez idiomas, seja de quem for o jogo.
import { expect, it } from "vitest";
import { addTexts, translate } from "./core";
import type { TextPack } from "./core";
import { LOCALES } from "./types";
import type { TranslationKey } from "./types";

const files = import.meta.glob<{ default: TextPack }>("./offgame/*.ts", { eager: true });
// Repetir o nome na frase é escolha de cada língua: conta quais aparecem.
const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join();
it.each(Object.entries(files))("%s", (path, { default: pack }) => {
  const id = path.split("/").at(-1)!.replace(".ts", ""), base = pack["pt-BR"];
  expect(Object.keys(pack).sort()).toEqual(LOCALES.map((l) => l.code).sort());
  for (const { code } of LOCALES) {
    expect(Object.keys(pack[code]).sort()).toEqual(Object.keys(base).sort());
    for (const [key, text] of Object.entries(pack[code])) {
      expect(key.startsWith(`offgame.${id}.`)).toBe(true);
      expect([key, text.trim().length > 0, holes(text)]).toEqual([key, true, holes(base[key])]);
      expect(text).not.toMatch(/[—–]/);
    }
  }
  addTexts(pack);
  const [key] = Object.keys(base);
  expect(translate("ja", key as TranslationKey)).toBe(pack.ja[key]);
});
