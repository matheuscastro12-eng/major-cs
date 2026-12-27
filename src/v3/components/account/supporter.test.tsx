// O apoio mensal na tela: quem vê o convite, o que ele promete e o que quem apoia encontra.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountStore } from "../../../state/account";
import type { Account, Supporter } from "../../../state/account";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import PlanPanel from "../career/saves/PlanPanel";
import HubNotes from "./HubNotes";
import { sealName } from "./names";
import { useOffer } from "./offer";
import { inviteSeen, inviteSupport, isSupporter } from "./support";
import SupporterSection from "./SupporterSection";

const locale = getLocale(),
  who = useAccountStore.getInitialState(), offer = useOffer.getInitialState(), was = { who: { ...who }, offer: { ...offer } },
  LATER = Date.UTC(2027, 0, 27, 15);
const person = (over: Partial<Account> = {}): Account => ({ email: "a@b.c", nick: "a", paid: true, founder: true, founderNo: 12, admin: false, supporterOffer: 990, ...over });
const helps = (state: Supporter["state"]): Partial<Account> => ({ supporter: { state, since: 0, until: LATER, cents: 990 } });
const see = (account: Account | null) => Object.assign(who, { account, ready: true, status: account ? "online" : "anon" });
const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const says = (text: string) => plain(text).trim();

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  setLocale("pt-BR");
  Object.assign(offer, { up: true });
});
afterEach(() => { vi.unstubAllGlobals(); Object.assign(who, was.who); Object.assign(offer, was.offer); setLocale(locale); });

const hub = () => plain(renderToStaticMarkup(<HubNotes has />)), saves = () => plain(renderToStaticMarkup(<PlanPanel used={1} />)),
  door = (a: Account) => plain(renderToStaticMarkup(<SupporterSection account={a} />));

describe("o apoio mensal", () => {
  it("convida só quem já é vitalício, e nunca se mistura com a venda da conta", () => {
    for (const nobody of [null, person({ paid: false, founder: false, founderNo: null })]) {
      see(nobody);
      expect(inviteSupport(nobody)).toBe(0);
      for (const text of [hub(), saves()]) expect(text).not.toMatch(/9,90|Apoia/);
      expect(saves()).toContain(t("saves.buy"));
    }
    see(person());
    expect(hub()).toMatch(/R\$\s?9,90 por mês/);
    expect(saves()).toContain(t("supporter.title"));
    for (const text of [hub(), saves()]) expect(text).not.toContain(t("saves.buy"));
  });
  it("com o servidor sem aceitar apoio, nada aparece", () => {
    const off = person({ supporterOffer: undefined });
    see(off);
    expect([hub().trim(), saves().trim(), door(off)]).toEqual(["", "", ""]);
  });
  it("a resposta no Hub vale para sempre neste aparelho", () => {
    see(person());
    expect(hub()).toContain(t("supporter.hide"));
    inviteSeen();
    expect(hub().trim()).toBe("");
  });
  it("diz que a vitalícia continua garantida, o preço por mês e que dá para cancelar, nos dez idiomas", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const text = door(person());
      for (const key of ["supporter.text", "supporter.terms", "supporter.go"] as const) expect(text, code).toContain(says(t(key)));
      expect(text, code).toMatch(/9[.,]90/);
      expect(text, code).not.toMatch(/\{\w+\}|supporter\.\w/);
    }
  });
  it("quem apoia vê o selo, até quando vale e como cancelar", () => {
    const text = (state: Supporter["state"]) => door(person(helps(state)));
    expect(text("active")).toContain("27 de janeiro de 2027");
    expect(text("active")).toContain(t("supporter.cancel"));
    expect(text("ending")).toContain(t("supporter.resume"));
    expect(text("ending")).not.toContain(t("supporter.cancel"));
    for (const part of ["supporter.late", "supporter.pay", "supporter.cancel"] as const) expect(text("late")).toContain(t(part));
    expect((["active", "ending", "late"] as const).map((s) => isSupporter(person(helps(s))))).toEqual([true, true, false]);
    expect(sealName(person(helps("active")), t)).toBe("Fundador nº 12, Apoiador");
    see(person(helps("active")));
    expect(hub().trim()).toBe("");
  });
  it("cancelar funciona mesmo com o convite desligado", () => {
    expect(door(person({ ...helps("active"), supporterOffer: undefined }))).toContain(t("supporter.cancel"));
  });
});
