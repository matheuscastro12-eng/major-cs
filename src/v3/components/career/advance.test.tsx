// O adiantamento do conselho na tela: o que entra, o que se promete e os dois finais, antes do clique e em qualquer idioma.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { advance, career, quiet, rich } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, td } from "../../i18n";
import BoardFinancePanel from "./BoardFinancePanel";
import { moneyK } from "./fmWeek";

const read = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/[\s\u00a0]+/g, " ");
const page = (s: F.FmCareerState) => read(renderToStaticMarkup(<BoardFinancePanel s={s} set={() => undefined} />));
const trust = (s: F.FmCareerState, confidence: number) => ({ ...s, board: { ...s.board, confidence } });

describe("o adiantamento na diretoria", () => {
  const before = getLocale();
  beforeEach(() => setLocale("pt-BR"));
  afterAll(() => setLocale(before));
  const s = trust(rich(quiet(advance(career("liquid"), 3)), 400), 80), offer = F.boardAdvance(s),
    // No idioma de cada teste, não no de quando o arquivo carrega.
    amount = () => moneyK(offer.amountK).replaceAll("\u00a0", " ");

  it("diz o valor, a troca e os dois finais antes do clique", () => {
    const said = page(s), money = amount();
    for (const text of [
      `Pedir ${money}`, `Cada ponto acima de ${F.ADVANCE.floor}`, `a confiança cai ${F.ADVANCE.cost}`, `Vencer ${offer.wins} séries até a semana 10. No ritmo atual seriam ${offer.pace}.`,
      `a confiança volta ${F.ADVANCE.cost}`, `${money} saem do caixa e a confiança cai mais ${F.ADVANCE.penalty}`,
    ]) expect(said).toContain(text);
  });

  it("depois do pedido, a meta conta os dois finais; sem pedido possível, a tela diz por quê", () => {
    const asked = page(F.askAdvance(s));
    expect(asked).toContain(`Com elas, os ${amount()} ficam`);
    expect(asked).toContain("O próximo pedido abre na semana 11.");
    expect(asked).not.toContain("Pedir US$");
    expect(page(trust(s, F.ADVANCE.from - 7))).toContain("Faltam 7.");
    expect(page({ ...s, boardroom: { ...s.boardroom, ultimatum: { startedAbsWeek: 4, deadlineAbsWeek: 8, winsNeeded: 2, wins: 0 } } })).toContain("Em ultimato o conselho não adianta dinheiro.");
  });

  it("o ultimato conta as semanas que faltam, e a última sai por extenso", () => {
    const due = (deadlineAbsWeek: number) => page({ ...s, boardroom: { ...s.boardroom, ultimatum: { startedAbsWeek: 4, deadlineAbsWeek, winsNeeded: 2, wins: 0 } } });
    expect(due(F.absWeek(s) + 1)).toContain("Vença 2 em 2 semanas");
    expect(due(F.absWeek(s))).toContain("Vença 2 ainda nesta semana");
    expect(due(F.absWeek(s))).toContain(`o patrocínio cai ${F.ULTIMATUM_COST.sponsorPct}%, a moral do elenco cai ${F.ULTIMATUM_COST.morale} pontos e começa outro prazo`);
    // Prazo novo vale o cargo, e a página diz isso.
    expect(page({ ...s, boardroom: { ...s.boardroom, ultimatum: { startedAbsWeek: 4, deadlineAbsWeek: F.absWeek(s), winsNeeded: 2, wins: 0, job: true } } })).toContain("o conselho troca de técnico");
  });

  it("a carta que cobra sai no idioma de quem lê", () => {
    const asked = F.askAdvance(s),
      due = advance({ ...asked, boardroom: { ...asked.boardroom, goals: asked.boardroom.goals.map((g) => (g.advance ? { ...g, target: 99 } : g)) } }, 7),
      letter = due.inbox.find((m) => m.subject === "O conselho cobra o adiantamento")!;
    expect(page(due)).toContain("voltaram ao conselho");
    for (const { code } of LOCALES.filter((x) => !x.code.startsWith("pt"))) {
      setLocale(code);
      expect(td(letter.subject)).not.toBe(letter.subject);
      expect(td(letter.body)).not.toMatch(/adiantados|prometeu|saem do caixa/);
      expect(td(letter.body)).toContain("99");
    }
  });
});
