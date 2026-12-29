// Dinheiro e efeito saem no formato do idioma, e o texto guardado num save antigo continua traduzido.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { advance, career, rich } from "../../engine/career/depth/testKit";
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

  it("as cartas, as notícias e o caixa das primeiras semanas saem inteiros nos outros idiomas", () => {
    const weeks = [1, 2, 3, 4].reduce((all) => [...all, advance(all.at(-1)!)], [career()]);
    const told = [...new Set(weeks.flatMap((s) => [
      ...s.inbox.flatMap((m) => [m.subject, m.body]), ...s.news.flatMap((n) => [n.title, n.body]), ...s.finances.ledger.map((l) => l.label),
    ]))].filter((x) => /\p{Ll}{3,} \p{Ll}{2,}/u.test(x));
    const abroad = LOCALES.filter((l) => !l.code.startsWith("pt")).map((l) => {
      setLocale(l.code);
      return told.map((x) => td(x));
    });
    // Frase que nenhum catálogo conhece volta igual em todos eles.
    expect(told.filter((x, i) => abroad.every((lang) => lang[i] === x))).toEqual([]);
    // E uma palavra só nossa no meio de outro idioma é frase traduzida pela metade. "Na" também é preposição do polonês.
    const heard = LOCALES.filter((l) => !l.code.startsWith("pt")).flatMap((l, i) => (l.code === "pl" ? abroad[i].map((x) => x.replace(/(?<!\p{L})na(?!\p{L})/gu, "")) : abroad[i]));
    expect(heard.filter((x) => /(?<!\p{L})(?:não|uma|nosso|nossa|são|seu|sua|com|sem|em|na|clube|jogador|treino|quem|ainda)(?!\p{L})/u.test(x))).toEqual([]);
  });
});
