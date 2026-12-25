// As perguntas que o jogador faz, respondidas na tela em que ele as faz.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, career, patch, quiet, starters } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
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
