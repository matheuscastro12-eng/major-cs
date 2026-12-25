// As perguntas que o jogador faz, respondidas na tela em que ele as faz.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { career, patch, starters } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import { moneyK } from "./fmWeek";
import PlayerFile from "./PlayerFile";

const noop = () => {};
vi.stubGlobal("innerWidth", 1280);
/** Só o texto que se lê: sem marcação nem escapes. */
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const text = (page: React.ReactNode) => read(renderToStaticMarkup(page));
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

describe("quanto custa tirar ele daqui?", () => {
  const s0 = career(),
    [one] = starters(s0);
  it("a ficha separa o valor de mercado da multa, e diz quando não há multa", () => {
    const tied = patch(s0, { clauses: { [one.id]: { ...F.NO_CLAUSES, releaseClauseK: 777 } } });
    for (const { code } of LOCALES) {
      setLocale(code);
      const value = `${t("roster.valorDeMercado")} ${moneyK(one.buyoutK)}`,
        [free, bound] = [s0, tied].map((s) => text(<PlayerFile s={s} set={noop} id={one.id} />));
      expect([code, free.includes(value), free.includes(`${t("mesa.lever.releaseClauseK")} ${t("roster.semMulta")}`)]).toEqual([code, true, true]);
      expect([code, bound.includes(value), bound.includes(`${t("mesa.lever.releaseClauseK")} ${moneyK(777)}`)]).toEqual([code, true, true]);
    }
  });
});
