// Os convites da carreira: quem os vê, o que dizem e quem nunca os vê.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAccountStore } from "../../../state/account";
import type { Account } from "../../../state/account";
import { takePrice } from "../../../state/price";
import { advance } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import { bigWin } from "../invite/bigWin";
import { milestone } from "./milestone";
import { useOffer } from "./offer";
import OfferCard, { CloudLink, OfferPlate } from "./OfferCard";
import Price from "./Price";
import SlotOffer from "./SlotOffer";

const gate = vi.hoisted(() => ({ on: true }));
vi.mock("../../../state/paywallGate", () => ({ usePaywallGate: () => gate.on }));
const who = useAccountStore.getInitialState(), offer = useOffer.getInitialState(), was = { who: { ...who }, offer: { ...offer } }, locale = getLocale(),
  endsAt = "2027-01-04T02:59:59.000Z";
const signed = (paid: boolean) => Object.assign(who, { account: paid ? ({ email: "a@b.c", nick: "a", paid } as Account) : null, ready: true });
beforeEach(() => { vi.useFakeTimers({ now: Date.parse(endsAt) - 1e8, toFake: ["Date"] }); setLocale("pt-BR"); gate.on = true; signed(false); Object.assign(offer, { up: true }); takePrice({ priceCents: 3000, promo: { fullCents: 3500, endsAt } }); });
afterEach(() => { vi.useRealTimers(); Object.assign(who, was.who); Object.assign(offer, was.offer); setLocale(locale); });

/** Uma semana qualquer, já com jogo feito: sem balanço esperando e sem vitória grande no dia, que têm a própria tela. */
let s = advance(F.createFmCareer("mibr"));
while (!s.matchHistory.length || F.cupWaits(s) || bigWin(s)) s = F.cupWaits(s) ? F.seeCup(s, F.cupWaits(s)!) : advance(s);
const all = () => [<OfferPlate s={s} />, <OfferPlate s={s} chip />, <OfferCard s={s} src="v3-visao" />, <CloudLink />].map((x) => renderToStaticMarkup(x)),
  text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ");

it("grátis: a conta dos campeonatos, o preço cheio riscado ao lado do de hoje, e a data em que volta", () => {
  const [plate, chip, card, cloud] = all();
  expect(text(plate)).toContain("/5 campeonatos grátis");
  // A placa do rodapé lembra o maior benefício; o chip do celular não tem espaço para isso.
  expect(plate).toContain(t("perk.cups"));
  expect(chip).not.toContain(t("perk.cups"));
  // O selo também diz quanto custa.
  expect(text(chip)).toMatch(/R\$\s?30,00/);
  expect(chip).toContain(t("offer.open"));
  expect(card).toMatch(/<s class="price-was">R\$\s35,00<\/s> <b>R\$\s30,00<\/b>/);
  expect(text(card)).toContain("até 3 de janeiro. Depois volta para R$ 35,00.");
  expect(card).toContain(t("account.later"));
  expect(cloud).toContain("#entrar/criar");
});
it("quem já pagou, e endereço que não vende a conta, não veem convite nenhum", () => {
  signed(true);
  expect(all()).toEqual(["", "", "", ""]);
  signed(false);
  Object.assign(offer, { up: false });
  expect([...all(), renderToStaticMarkup(<SlotOffer />)]).toEqual(["", "", "", "", ""]);
});
it("sem a trava ligada, ninguém promete um limite que não existe", () => {
  gate.on = false;
  expect(all().slice(0, 3)).toEqual(["", "", ""]);
});
it("carreira que ainda não jogou não recebe card", () => {
  expect(renderToStaticMarkup(<OfferCard s={F.createFmCareer("mibr")} src="v3-visao" />)).toBe("");
});
it("a promoção passou: só o preço cheio, sem risco e sem data, nos dez idiomas", () => {
  for (const { code } of LOCALES) {
    setLocale(code);
    vi.setSystemTime(Date.parse(endsAt) - 1e8);
    const during = renderToStaticMarkup(<Price />);
    expect(during).toContain("price-was");
    expect(text(during)).not.toMatch(/\{\w+\}|promo\./);
    vi.setSystemTime(Date.parse(endsAt));
    const after = renderToStaticMarkup(<Price />);
    expect(after).not.toMatch(/price-was|promo-note/);
    expect(after).toMatch(/35[.,]00/);
  }
});
it("a primeira vitória é marco uma vez só; derrota não é", () => {
  const m = s.matchHistory[0], as = (...results: ("V" | "D")[]) => ({ ...s, matchHistory: results.map((result, i) => ({ ...m, id: `m${i}`, result, nodeId: undefined })) });
  expect([milestone(as("V")), milestone(as("V", "D")), milestone(as("V", "V")), milestone(as("D", "V"))]).toEqual(["vitoria", "vitoria", null, null]);
});
