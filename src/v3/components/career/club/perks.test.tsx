// Os dois benefícios na tela: quem não tem a conta vê e experimenta, quem tem usa.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { atDesk, career } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { setLocale, t } from "../../../i18n";
import HistoryScreen from "../history/HistoryScreen";
import ClubLook from "./ClubLook";
import { dropDraft, keepDraft, readDraft } from "./draft";

const perk = vi.hoisted(() => ({ open: false }));
vi.mock("../../account/plan", async (real) => ({ ...(await real<object>()), usePerk: () => perk.open }));
vi.mock("../../account/offer", async (real) => ({ ...(await real<object>()), usePriceTag: () => "R$ 30,00", usePromo: () => ({ full: "R$ 35,00", until: "3 de janeiro" }) }));
beforeEach(() => { setLocale("pt-BR"); perk.open = false; });
const chapter = { id: "x", season: 1, week: 3, name: "Copa", venue: "malta" as const, clubId: "mibr", clubName: "MIBR", place: [1, 1] as [number, number], series: [3, 1] as [number, number], maps: [6, 3] as [number, number], five: [{ id: "p", nick: "fulano", maps: 9, rating: 1.31, kills: 170 }] };
const made = F.createFmCareer("custom", { customClub: { name: "Teste", tag: "TST", region: "BR/SA", primaryColor: "#123456", secondaryColor: "#101010" } });
const s = { ...atDesk(career("mibr")), history: [chapter] };

it("sem a conta: o editor inteiro funciona, e o botão diz que é compra, quanto custa e até quando", () => {
  const html = renderToStaticMarkup(<ClubLook s={made} set={() => {}} />);
  expect(html).toContain(t("look.buy"));
  expect(html).toContain('<s class="price-was">R$ 35,00</s> <b>R$ 30,00</b>');
  expect(html).toContain(t("promo.note", { until: "3 de janeiro", price: "R$ 35,00" }));
  expect(html).toContain(t("look.figure"));
  expect(html).not.toContain(t("look.wear"));
});
it("clube que já tem logo fica com ela: a tela só oferece cores", () => {
  const html = renderToStaticMarkup(<ClubLook s={s} set={() => {}} />);
  expect(html).toContain(F.getUserClub(s).logoUrl);
  expect(html).toContain(t("look.colors"));
  expect(html).not.toContain(t("look.shape"));
  expect(html).not.toContain(t("look.figure"));
});
it("com a conta: usa no clube, e nada de preço", () => {
  perk.open = true;
  const html = renderToStaticMarkup(<ClubLook s={made} set={() => {}} />);
  expect(html).toContain(t("look.wear"));
  expect(html).not.toContain("R$");
});
it("história: o resumo é de todos, o time e a imagem são da conta", () => {
  const free = renderToStaticMarkup(<HistoryScreen s={s} />);
  expect(free).toContain("Copa");
  expect(free).toContain(t("stage.champions"));
  expect(free).not.toContain("fulano");
  perk.open = true;
  const whole = renderToStaticMarkup(<HistoryScreen s={s} />);
  expect(whole).toContain("fulano");
  expect(whole).toContain(t("finale.save"));
});
it("o desenho espera a compra, só para o clube dele", () => {
  const box = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k) });
  const dress: F.ClubDress = { primaryColor: "#e04848", secondaryColor: "#101010", accentColor: "#ffffff", crest: { shape: "hexa", part: "liso", figure: null, tone: "cheio" } };
  keepDraft("mibr", dress);
  expect(readDraft("mibr")).toEqual(dress);
  expect(readDraft("furia")).toBeNull();
  dropDraft();
  expect(readDraft("mibr")).toBeNull();
  vi.unstubAllGlobals();
});
