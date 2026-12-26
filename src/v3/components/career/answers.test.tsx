// As perguntas que o jogador faz, respondidas na tela em que ele as faz.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, career, patch, quiet, starters } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import type { BoardNote } from "../../engine/career/types";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import BoardFinancePanel from "./BoardFinancePanel";
import FmSaleDecision, { SaleTerms } from "./FmSaleDecision";
import { opensText } from "./fmText";
import { moneyK } from "./fmWeek";
import type { SaleDecision } from "./overview";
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

describe("posso vender um titular com o Major na porta?", () => {
  // Segunda-feira depois do corte: o clube está na lista e o mercado, aberto.
  const s0 = quiet(advance(career(), 6)),
    own = starters(s0)[1],
    open = { ...s0, majorInvites: null, diary: { ...F.getDiary(s0), cooldownUntil: {} } },
    [buyer] = F.interestedClubs(open, s0.userClubId, own, 300, 1),
    s = { ...F.openSaleOffer(open, { playerId: own.id, buyerId: buyer.id, priceK: 300 }), majorInvites: s0.majorInvites },
    d = F.pendingSale(s) as SaleDecision;
  it("a proposta espera, e o botão diz quando reabre", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const opens = opensText(s, F.ourMajorLock(s, own.id)!),
        html = renderToStaticMarkup(<FmSaleDecision s={s} set={noop} d={d} />);
      expect([code, /<button[^>]*disabled=""[^>]*>.*<\/button>/.test(html), read(html).includes(opens), read(html).includes(t("fm.reason.major"))]).toEqual([code, true, true, true]);
      expect([code, text(<SaleTerms s={s} d={d} />).includes(t("fm.offer.bodyMajor", { buyer: buyer.name, amount: moneyK(300), nick: own.nick }))]).toEqual([code, true]);
      // Na ficha, "Colocar à venda" fecha pelo mesmo motivo, com o mesmo dia.
      expect([code, text(<PlayerFile s={s0} set={noop} id={own.id} />).includes(opens)]).toEqual([code, true]);
    }
    setLocale("pt-BR");
    expect(opensText(s, F.ourMajorLock(s, own.id)!)).toBe("Reabre segunda da semana 10.");
  });
});

describe("por que a confiança caiu?", () => {
  const facts = { abs: 9, rank: 23, against: 20, wins: 7, series: 16, balanceK: 45 },
    notes: BoardNote[] = [
      { ...facts, kind: "MES", delta: -4, weighed: "POSICAO" },
      { ...facts, kind: "VERMELHO", delta: -8, balanceK: -12 },
      { ...facts, kind: "CORTE", delta: -4, abs: 6 },
      { ...facts, kind: "MES", delta: 0, abs: 5 },
    ],
    s0 = career(),
    s = { ...s0, boardroom: { ...s0.boardroom, notes } },
    page = (x: F.FmCareerState) => text(<BoardFinancePanel s={x} set={noop} />).replaceAll("\u00a0", " ");
  it("a Diretoria dá uma linha por mês, com as três partes e o que pesou, e conta os dois descontos calados", () => {
    const said = page(s);
    for (const line of [
      "Avaliação do mês: confiança −4 Semana 9. #23 no VRS, esperado #20. 7 de 16 séries vencidas. Caixa de US$ 45 mil. O que mais pesou foi a posição.",
      "Caixa no vermelho: confiança −8 Semana 9. O mês fechou com o caixa em −US$ 12 mil.",
      "Fora do Major: confiança −4 Semana 6. O corte fechou em #23, abaixo do #20 do começo do ano.",
      "Mais 1", "Avaliação do mês: confiança igual Semana 5.",
      "A próxima avaliação sai na semana 5.",
    ]) expect(said).toContain(line);
    // Primeiro mês e save antigo: sem linha, a regra e a data continuam lá.
    expect(page(s0)).toContain("A próxima avaliação sai na semana 5.");
    expect(page(s0)).not.toContain("Avaliação do mês");
  });
  it("em qualquer idioma", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const said = page(s);
      for (const line of [t("board.nota.MES", { delta: "−4" }), t("board.nota.VERMELHO", { delta: "−8" }), t("board.nota.CORTE", { delta: "−4" }), t("board.nota.MES", { delta: t("board.nota.igual") }), t("board.nota.pesou.POSICAO")]) expect([code, said.includes(line)]).toEqual([code, true]);
    }
  });
});

describe("e se eu não bater a meta do ano? e se eu bater cedo?", () => {
  const s0 = career(),
    page = (x: F.FmCareerState) => text(<BoardFinancePanel s={x} set={noop} />).replaceAll("\u00a0", " ");
  it("a Diretoria mostra antes o que falta, até quando, e quanto vale cada fim", () => {
    const said = page(s0),
      { rank } = F.yearAsk(s0),
      now = F.getUserClub(s0).vrsRank;
    expect(s0.board.expectation).toBe("Título do Major e top 3 no VRS");
    for (const line of [
      "Pedido até o fim da temporada 1", `Posição Top ${rank}. Hoje, #${now}. Cumprido.`, "Major Levantar a taça de um Major. Ainda falta.",
      `Se vier Confiança +10 e patrocínio de ${moneyK(F.yearTerms(s0, "CUMPRIU").sponsorK)} por mês.`,
      `Se vier em parte Confiança igual e patrocínio de ${moneyK(F.yearTerms(s0, "EM_PARTE").sponsorK)} por mês.`,
      `Se não vier Confiança −12 e patrocínio de ${moneyK(F.yearTerms(s0, "NAO").sponsorK)} por mês.`,
      "Antes da hora 3 semanas seguidas com tudo cumprido, até a semana 20: confiança +6 no dia e um pedido maior.",
    ].map((x) => x.replaceAll("\u00a0", " "))) expect(said).toContain(line);
  });
  it("com o pedido batido, o maior só acrescenta", () => {
    const met = { ...s0, board: { ...s0.board, expectation: "Terminar o ano no topo do VRS" }, boardroom: { ...s0.boardroom, met: { ask: s0.board.expectation, abs: 12 } } },
      said = page(met);
    expect(said).toContain("O pedido do ano veio na semana 12: Título do Major e top 3 no VRS. Este é maior e só acrescenta.");
    expect(said).toContain("Se vier Confiança +10");
    expect(said).toContain("Se não vier Confiança +4");
    expect(said).not.toContain("Antes da hora");
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const x of [s0, met]) expect([code, page(x)]).toEqual([code, expect.not.stringMatching(/board\.|undefined|NaN|\{\w+\}/)]);
    }
  });
});
