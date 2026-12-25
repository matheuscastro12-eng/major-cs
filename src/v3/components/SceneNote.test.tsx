import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { getLocale, LOCALES, setLocale, t } from "../i18n";
import { LightNote } from "./SceneNote";
import { noteHeavy, noteTold } from "./viewPrefs";

const show = () => renderToStaticMarkup(<LightNote />);
const was = getLocale();
afterEach(() => setLocale(was));

describe("a partida abriu no leve sozinha", () => {
  it("diz o porquê e onde trocar, com o nome que o menu tem em cada idioma, e só uma vez", async () => {
    expect(show()).toBe("");
    noteHeavy();
    for (const { code } of LOCALES) {
      await setLocale(code);
      const html = show();
      expect(html, code).toContain('role="status"');
      for (const name of [t("live.mais"), t("live.graphics")]) expect(html, code).toContain(name);
      expect(html, code).not.toMatch(/[{}]/);
    }
    noteTold();
    expect(show()).toBe("");
  });
});
