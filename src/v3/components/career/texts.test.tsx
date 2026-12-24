// Dinheiro e efeito saem no formato do idioma, e o texto guardado num save antigo continua traduzido.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { career, rich } from "../../engine/career/depth/testKit";
import { getLocale, LOCALES, setLocale, t, td } from "../../i18n";
import BoardFinancePanel from "./BoardFinancePanel";
import { Effects } from "./Effects";
import { moneyK } from "./fmWeek";

describe("números e textos da carreira", () => {
  const before = getLocale();
  beforeEach(() => setLocale("pt-BR"));
  afterAll(() => setLocale(before));

  it("a diretoria mostra dinheiro como a barra lateral", () => {
    const page = renderToStaticMarkup(<BoardFinancePanel s={rich(career(), 4683)} set={() => undefined} />);
    expect(page).toContain(moneyK(4683));
    expect(page).not.toMatch(/\$\s?[\d.,]+k\b/);
  });

  it("o efeito usa a vírgula ou o ponto do idioma", () => {
    const page = () => renderToStaticMarkup(<Effects rows={[["Moral", 1.5], ["Diretoria", -4]]} />);
    expect(page()).toContain("+1,5");
    setLocale("en");
    expect(page()).toContain("+1.5");
  });

  it("o estudo escrito antes de a frase citar o normal do mapa segue traduzido", () => {
    const said = { a: 10, b: "B", c: 40 };
    for (const key of ["data.demo.soDaDefesaFicaAntigo", "data.demo.soDaDefesaFicaNoDefault", "data.depth.soDaDefesaFicaAntigo", "data.depth.soDaDefesaFicaNoMostrar"] as const) {
      setLocale("pt-BR");
      const stored = t(key, said);
      for (const { code } of LOCALES) {
        setLocale(code);
        expect([code, td(stored)]).toEqual([code, t(key, said)]);
      }
    }
  });
});
