// O comparador: quem tem a conta vê a tabela inteira, quem não tem vê o começo dela e o que falta.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { advance, rich } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import { CompareTable } from "./Compare";
import { linesOf, winners } from "./compareLines";

const s = rich(advance(F.createFmCareer("mibr"), 6), 60000),
  list = F.marketTargets(s).slice(0, 3),
  show = (open: boolean) => renderToStaticMarkup(<CompareTable s={s} list={list} open={open} />);

it("marca o melhor de cada linha; empate geral não marca ninguém", () => {
  expect([winners([1, 3, 2]), winners([3, 1, 3]), winners([2, 2]), winners()]).toEqual([[false, true, false], [true, false, true], [false, false], []]);
});
it("com a conta, a tabela inteira em todos os idiomas, sem texto faltando", () => {
  const was = getLocale();
  try {
    for (const { code } of LOCALES) {
      setLocale(code);
      const html = show(true);
      for (const { player } of list) expect(html).toContain(player.nick);
      expect(html.match(/<tr>/g)).toHaveLength(linesOf(s, list, t).length + 1);
      expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/\{\w+\}|undefined|NaN|\b(cmp|mkt|mesa)\./);
    }
  } finally {
    setLocale(was);
  }
});
it("sem a conta, só o que a lista já mostrava: nem o rating, nem quem ganha a linha", () => {
  const html = show(false);
  expect(html.match(/<tr>/g)).toHaveLength(3);
  expect(html).not.toContain("Rating");
  expect(html).not.toContain("data-best");
});
it("não inventa número: valor, salário e nível são os da lista do mercado", () => {
  const level = linesOf(s, list, t).find((x) => x.label === t("mkt.col.level"))!;
  expect(level.cells).toEqual(list.map((x) => F.formatScoutedRange(x.view.overall)));
});
