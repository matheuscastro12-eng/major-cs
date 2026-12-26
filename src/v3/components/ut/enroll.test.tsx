// A entrada do Ultimate: o clube que nasce é o do trio tocado, com o primeiro jogo e a chance que a tela mostrou, em todos os idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as rng from "../../../engine/rng";
import * as U from "../../engine/ut/utEngine";
import { formatPercent, getLocale, LOCALES, setLocale, t } from "../../i18n";
import { mount, tinyDom } from "../tinyDom.testkit";
import Enroll from "./Enroll";

/** O sorteio da entrada: a mesma semente dá os mesmos três trios e o mesmo nome. */
const drawing = (seed: number) => void vi.spyOn(rng, "randomSeed").mockReturnValue(seed);

describe("com quem você começa", () => {
  beforeEach(() => void tinyDom());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([5, 77, 4_021])("cada trio leva ao clube dele, com a chance que estava escrita, e nome e sigla já vêm prontos (%i)", async (seed) => {
    drawing(seed);
    const made = [];
    for (const at of [0, 1, 2]) {
      const create = vi.fn<(club: U.UtState) => void>(),
        page = await mount(<Enroll create={create} />),
        picked = page.box.querySelectorAll(".ute-core")[at];
      if (at) page.fire(picked.querySelector("input")!, "click");
      page.fire(page.box.querySelector("form")!, "submit");
      expect(create).toHaveBeenCalledTimes(1);
      const [[club]] = create.mock.calls,
        { rival } = U.rivalsFixture(club),
        text = picked.textContent;
      expect(text).toContain(formatPercent(U.utChance(U.clubFixture(club, rival))!));
      expect(text).toContain(U.findCoach(club.coachId)!.nick);
      expect(U.getActiveSquad(club).filter((c) => text.includes(c.nick)).length).toBeGreaterThanOrEqual(3);
      expect(page.box.querySelector(".ute-head")!.textContent).toContain(rival.name);
      expect(club.clubName).not.toBe("");
      expect(club.clubTag).toMatch(/^\S{2,}$/);
      made.push(club);
      await page.close();
    }
    expect(new Set(made.map((c) => U.findCoach(c.coachId)!.style)).size).toBe(3);
  });

  it.each(LOCALES.map((l) => l.code))("em %s, tudo tem texto", async (lang) => {
    const previous = getLocale();
    await setLocale(lang);
    const names = t("ut.enroll.names").split("|"),
      seen = new Set<string>();
    for (const seed of names.keys()) {
      drawing(seed);
      const html = renderToStaticMarkup(<Enroll create={() => {}} />);
      expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/\{\w+\}|undefined|NaN|\but\./);
      // Todo nome pronto cabe no campo, com a sigla dele.
      for (const [, max, value] of html.matchAll(/maxLength="(\d+)"[^>]* value="([^"]*)"/gi)) {
        const typed = value.replaceAll("&amp;", "&").replaceAll("&#x27;", "'");
        seen.add(typed);
        expect([...typed].length, typed).toBeLessThanOrEqual(Number(max));
      }
    }
    expect([...seen]).toEqual(expect.arrayContaining(names));
    await setLocale(previous);
  });
});
