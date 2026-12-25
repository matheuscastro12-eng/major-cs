// O recibo do plano no fim do mapa: o que ele afirma sai dos números que ele mostra, nos dez idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { PlanFacts } from "../engine/planRead";
import { getLocale, LOCALES, setLocale, t } from "../i18n";
import type { MatchOdds } from "../types";
import PlanVerdict from "./PlanVerdict";

const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ").replaceAll(" /", "/");
const chaos: PlanFacts = { path: "CHAOS", label: "Jogo bagunçado", when: "MOVE", rehearsed: { done: 1, of: 3 }, on: { won: 9, total: 21 }, off: { won: 4, total: 8 }, bets: { won: 1, total: 1 } };
const UP: MatchOdds = { chance: 41, without: 27 },
  DOWN: MatchOdds = { chance: 27, without: 41 };
const star = (rating: number): PlanFacts => ({ path: "STAR", label: "Estrela deles marcada", when: "STAR", on: { won: 9, total: 21 }, off: { won: 0, total: 0 }, star: { id: "a", nick: "blameF", usual: 1.05, rating } });
const show = (plan: PlanFacts, odds?: MatchOdds, won = false) => renderToStaticMarkup(<PlanVerdict plan={plan} won={won} odds={odds} />);

const WORKED: PlanFacts = { ...chaos, on: { won: 10, total: 16 }, off: { won: 2, total: 6 } };
const SHORT: PlanFacts = { ...chaos, on: { won: 10, total: 19 }, off: { won: 1, total: 3 } };

describe("o recibo do plano", () => {
  it("subiu a chance e rendeu mais: diz que deu certo, em verde, com as duas taxas", () => {
    expect(show(WORKED, UP, true)).toContain('data-outcome="WORKED"');
    const text = read(show(WORKED, UP, true));
    for (const part of [t("finale.plan.DECIDED"), t("finale.why.CHAOS_WORKED"), "63%", "33%", "27% → 41%"]) expect(text).toContain(part);
    expect(read(show(WORKED, UP))).toContain(t("finale.plan.SHORT"));
  });

  it("baixou a chance: diz quanto, sem verde, mesmo com a aposta pega", () => {
    const html = show(chaos, DOWN),
      text = read(html);
    expect(html).toContain('data-outcome="LOWERED"');
    for (const part of [t("finale.plan.LOWERED"), "−14", "de 41% para 27%", "43%", "50%", "9/21", "4/8"]) expect(text).toContain(part);
    for (const wrong of [t("finale.plan.DECIDED"), t("finale.why.CHAOS_WORKED"), t("finale.why.CHAOS_FAILED")]) expect(text).not.toContain(wrong);
    // Subiu a chance e em campo rendeu menos: as duas taxas dizem isso.
    expect(read(show(chaos, UP))).toContain(`${t("finale.plan.FAILED")} Jogo bagunçado. ${t("finale.plan.rates", { on: 43, off: 50 })}`);
  });

  it("amostra curta: diz que não deu para saber, e por quê", () => {
    const text = read(show(SHORT, UP, true));
    for (const part of [t("finale.plan.UNSURE"), t("finale.plan.few"), "53%", "33%"]) expect(text).toContain(part);
    expect(read(show({ ...chaos, off: { won: 0, total: 0 } }, UP))).toContain(t("finale.plan.always"));
    expect(read(show(WORKED, { chance: 41, without: 41 }))).toContain(t("finale.plan.flat", { chance: 41 }));
  });

  it("o craque só sumiu com queda grande", () => {
    expect(read(show(star(0.97), UP))).toContain("blameF rendeu um pouco menos Estrela deles marcada. O normal é 1,05.");
    expect(read(show(star(0.71), UP))).toContain("blameF sumiu do jogo");
    expect(read(show(star(0.97), DOWN))).toContain("blameF fez 0,97, e o normal é 1,05.");
  });

  it("nos dez idiomas o texto traz os números, sem sobra de chave", async () => {
    const cases: [PlanFacts, MatchOdds, string[]][] = [
      [WORKED, UP, ["63", "33"]], [chaos, DOWN, ["41", "27", "43", "50"]], [SHORT, UP, ["53", "33"]], [{ ...chaos, off: { won: 0, total: 0 } }, UP, ["9/21"]],
      [WORKED, { chance: 41, without: 41 }, ["63", "33", "41"]], [star(0.97), UP, ["blameF"]], [star(0.97), DOWN, ["blameF", "41", "27"]],
      [{ ...chaos, path: "VICE", when: "POSTPLANT", on: { won: 6, total: 10 }, off: { won: 4, total: 12 } }, UP, ["60", "75"]],
    ];
    for (const { code } of LOCALES) {
      await setLocale(code);
      for (const [plan, odds, numbers] of cases) {
        const text = read(show(plan, odds));
        expect([code, text, numbers.filter((n) => !text.includes(n)), /\{\w+\}|undefined|NaN|finale\./.test(text)]).toEqual([code, text, [], false]);
      }
    }
  });
});
