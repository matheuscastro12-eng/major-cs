// A lista de carreiras: o que cada linha diz, o limite de cada plano e as saídas do save que não abriu.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAccountStore } from "../../../../state/account";
import type { Account } from "../../../../state/account";
import * as C from "../../../engine/career/careerSlots";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import { useOffer } from "../../account/offer";
import { PLANS, planOf } from "../../account/plan";
import { CareerDesk } from "../careerDesk";
import { deskWith, Shelf } from "../careerDesk.testkit";
import ClubPicker from "../pick/ClubPicker";
import { pickHref } from "../fmRoutes";
import SavesScreen from "./SavesScreen";

const locale = getLocale(), 
  // O desenho sem navegador lê o estado inicial de cada loja.
  who = useAccountStore.getInitialState(), offer = useOffer.getInitialState(), was = { who: { ...who }, offer: { ...offer } };
const account = (paid: boolean) => Object.assign(who, { account: { email: "a@b.c", nick: "a", paid } as Account, ready: true, status: "online" });
const selling = (up: boolean) => Object.assign(offer, { up });
beforeEach(() => { setLocale("pt-BR"); selling(true); });
afterEach(() => { Object.assign(who, was.who); Object.assign(offer, was.offer); });
afterAll(() => setLocale(locale));

const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const one = F.openFirstDay(F.createFmCareer(F.clubOffers()[3].club.id, { seed: "lista" }));
const screen = (desk: CareerDesk) => renderToStaticMarkup(<SavesScreen desk={desk} s={desk.read().save.read().state} />);

describe("a lista de carreiras", () => {
  it("cada linha diz clube, temporada, semana, ranking, caixa e o que dá para fazer, nos dez idiomas", () => {
    account(true);
    const desk = deskWith(one);
    desk.create({ ...one, seed: "volta", saveName: "A volta", season: 3, week: 12 }, PLANS.paid.saves);
    for (const { code } of LOCALES) {
      setLocale(code);
      const text = plain(screen(desk));
      for (const part of [F.getUserClub(one).name, "A volta", `#${F.getUserClub(one).vrsRank}`, t("saves.count", { used: 2, limit: 5 }), t("saves.now"), t("saves.rename"), t("saves.delete"), t("saves.new")])
        expect(text, `${code}: ${part}`).toContain(part);
      expect(text).not.toMatch(/\{\w+\}|saves\.\w/);
    }
  });

  it("grátis com uma carreira: o limite, o que a conta dá e o botão de comprar; começar outra leva ao aviso de que apaga", () => {
    account(false);
    const markup = screen(deskWith(one)), text = plain(markup);
    for (const part of [t("saves.count", { used: 1, limit: 1 }), t("saves.planFull"), t("saves.buy")]) expect(text).toContain(part);
    expect([markup.includes(`href="${pickHref(false)}"`), markup.includes('href="#entrar/criar"')]).toEqual([true, true]);
    // Endereço sem conta não oferece o que não vende.
    selling(false);
    expect(plain(screen(deskWith(one)))).not.toContain(t("saves.buy"));
  });

  it("vitalícia com as cinco ocupadas: diz o que fazer, e não oferece compra", () => {
    account(true);
    const desk = deskWith(null);
    for (let i = 0; i < PLANS.paid.saves; i++) desk.create({ ...one, seed: `v${i}` }, PLANS.paid.saves);
    const markup = screen(desk);
    expect(plain(markup)).toContain(t("saves.full", { limit: 5 }));
    expect([markup.includes(`href="${pickHref(false)}"`), markup.includes("#entrar")]).toEqual([false, false]);
  });

  it("o save que não abriu tem três saídas, aqui e na escolha do clube", () => {
    const disk = new Shelf();
    disk.setItem(F.FM_SAVE_KEY, "{quebrado");
    const desk = new CareerDesk({ disk, tab: null });
    expect(C.copyText(1, disk)).toBe("{quebrado");
    for (const markup of [screen(desk), renderToStaticMarkup(<ClubPicker desk={desk} s={null} brazil={false} hash={pickHref(false)} />)])
      for (const part of [t("saves.copyTitle"), t("account.download"), t("saves.copyRestore"), t("saves.copyDiscard")]) expect(plain(markup)).toContain(part);
  });

  it("o plano vem de um lugar só: quem o servidor diz que pagou", () => {
    expect([planOf(null), planOf({ paid: false }), planOf({ paid: true })]).toEqual([PLANS.free, PLANS.free, PLANS.paid]);
  });
});
