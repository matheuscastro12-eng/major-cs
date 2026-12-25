// As ordens da base: o número antes do clique, o andamento no mercado e nenhuma frase em português fora do português.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { advance, career, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, td } from "../../i18n";
import { moneyK } from "./fmWeek";
import { Academy } from "./market/Market";
import MarketPanel from "./MarketPanel";
import { orderText } from "./scoutText";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

const letterOf = (s: F.FmCareerState) => s.inbox.find((m) => m.from === "OLHEIRO" && !m.answered && m.choices.length)!;
const answer = (s: F.FmCareerState, id: string) => F.answerInboxMessage(s, letterOf(s).id, id);
const sent = F.launchScoutingMission(quiet(career("galorys")), "BR/SA"),
  report = advance(sent, F.missionPlan(sent).weeks),
  [focusOrder, watchOrder, keepOrder] = letterOf(report).choices.map((c) => c.scout!),
  kid = report.academy.find((p) => p.id === (focusOrder as { prospectId: string }).prospectId)!,
  focused = answer(report, "priorizar"),
  watched = answer(report, "observar"),
  again = advance(quiet(watched), F.watchPlan(report).weeks),
  done = advance(quiet(focused), F.FOCUS_WEEKS),
  loaned = F.loanAcademyProspect(report, kid.id, F.loanDestinations(report, kid.id)[0].id, 4),
  back = advance(quiet(loaned), 4),
  up = F.promoteAcademyProspect(report, kid.id);

it("cada resposta mostra a conta antes do clique", () => {
  expect(orderText(report, focusOrder)).toBe(`Overall ${kid.overall} → ${kid.overall + F.focusGain(kid)} em 8 semanas de trabalho individual, por ${moneyK(F.focusCostK(report))}.`);
  expect(orderText(report, watchOrder)).toContain(`até ${F.missionPlan(report).names + 1} nomes`);
  expect(orderText(report, keepOrder)).toContain("Sem custo");
  expect(orderText(focused, focusOrder)).toBe(`A comissão já trabalha com ${kid.nick}. Faltam 8 sem.`);
});

it("o mercado mostra o andamento e, sem trabalho em curso, a oferta de cada nome", () => {
  // O bloco da base fica dobrado no fim do Mercado e só é montado para quem abre.
  expect(renderToStaticMarkup(<MarketPanel s={report} set={() => {}} focusId="" />)).toContain('<details class="mkt-more">');
  const page = (s: F.FmCareerState) => renderToStaticMarkup(<Academy s={s} set={() => {}} />);
  expect(page(report)).toContain(orderText(report, focusOrder, true));
  const half = page(advance(quiet(focused), 4));
  expect(half).toContain(`Trabalho individual: overall ${kid.overall + F.focusDone(F.focusGain(kid), 4)} de ${kid.overall + F.focusGain(kid)}, faltam 4 sem.`);
  expect(half).not.toContain(">Priorizar<");
});

it.each(LOCALES.filter((l) => l.code !== "pt-BR" && l.code !== "pt-PT").map((l) => l.code))("em %s, nenhuma frase da base fica em português", (code) => {
  const said = [report, focused, watched, again, done, loaned, back, up].flatMap((s) => [
    ...s.inbox.filter((m) => m.from === "OLHEIRO").flatMap((m) => [m.subject, ...m.body.split(/(?<=\.) (?=[A-ZÀ-Ú])/), m.answerSummary ?? "", ...m.choices.map((c) => c.label)]),
    ...s.news.filter((n) => n.category === "Olheiro" || n.title.includes(kid.nick)).flatMap((n) => [n.title, ...n.body.split(/(?<=\.) (?=[A-ZÀ-Ú])/)]),
    ...s.finances.ledger.filter((l) => l.category === "OLHEIRO").map((l) => l.label),
  ]).filter(Boolean);
  expect(new Set(said).size).toBeGreaterThan(20);
  setLocale(code);
  expect([...new Set(said.filter((phrase) => td(phrase) === phrase))]).toEqual(code === "es" ? ["Seguir observando", "Contrato de 24 meses."] : []);
});
