// A tela de compra e a de entrar: a ordem do que se lê, a volta do cartão e as saídas de cada recusa.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountError } from "../../../state/account";
import { takePrice } from "../../../state/price";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import Buy from "./Buy";
import { settleCard, useCard } from "./card";
import EnterPage from "./EnterPage";
import { useOffer } from "./offer";
import Refusal from "./Refusal";
import { refusedWhy, SUPPORT, troubleOf } from "./trouble";

const { gate, went } = vi.hoisted(() => ({ gate: { on: true }, went: [] as string[] }));
vi.mock("../../../state/paywallGate", () => ({ usePaywallGate: () => gate.on }));
vi.mock("../motion/screen", async (real) => ({ ...(await real<object>()), go: (to: string, change?: () => void) => { went.push(to); change?.(); } }));
const offer = useOffer.getInitialState(), card = useCard.getInitialState(), was = { offer: { ...offer }, card: { ...card } }, locale = getLocale();
beforeEach(() => { setLocale("pt-BR"); gate.on = true; went.length = 0; Object.assign(offer, { up: true }); takePrice({ priceCents: 3000 }); });
afterEach(() => { vi.unstubAllGlobals(); Object.assign(offer, was.offer); Object.assign(card, was.card); useCard.setState(was.card); setLocale(locale); });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ");
const buy = () => renderToStaticMarkup(<Buy email="" back="#hub" write={() => undefined} method={() => undefined} settling={null} />);
const enter = (tab: string, playing: unknown = null) => renderToStaticMarkup(<EnterPage tab={tab} back="#hub" cards={[] as never} nick="" career={null} playing={playing as never} />);

it("nos dez idiomas, os dois botões de pagar e o prazo de reembolso vêm antes do texto legal", () => {
  for (const { code } of LOCALES) {
    setLocale(code);
    const html = buy(), at = (key: Parameters<typeof t>[0]) => html.indexOf(`>${t(key)}<`);
    expect([code, at("account.payPix") > 0, at("account.payCard") > 0, at("account.refundDays") > 0]).toEqual([code, true, true, true]);
    expect(Math.max(at("account.payPix"), at("account.payCard"))).toBeLessThan(at("account.refundDays"));
    expect(at("account.refundDays")).toBeLessThan(html.indexOf("enter-law"));
    expect(html).not.toContain("enter-quit");
  }
});

it("voltou do cartão sem pagar: o aviso aparece, o evento sai uma vez, e os botões continuam ali", async () => {
  const sent: { type: string; data: Record<string, unknown> }[] = [], kept = new Map([["rtm-v3-cartao-de", "#carreira/hub"], ["rtm-funnel-src", "v3-menu"], ["rtm-funnel-from", "v3-campeonatos"]]);
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.stubGlobal("window", { innerWidth: 390 });
  vi.stubGlobal("fetch", (_: string, { body }: { body: string }) => { sent.push(JSON.parse(body)); return Promise.resolve(); });
  const here = { href: "https://exemplo.test/jogar?conta=cancelada" };
  vi.stubGlobal("location", here);
  vi.stubGlobal("history", { state: null, replaceState: (_: unknown, __: string, to: string) => void (here.href = `https://exemplo.test${to}`) });
  await settleCard();
  expect(went).toEqual(["#entrar/criar"]);
  expect(here.href).not.toContain("conta");
  expect(useCard.getState()).toMatchObject({ quit: true, state: null });
  // Recarregar não conta de novo.
  await settleCard();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ type: "checkout_cancel", data: { src: "v3-menu", from: "v3-campeonatos", method: "stripe" } });
  for (const { code } of LOCALES) {
    setLocale(code);
    const html = buy();
    expect(text(html)).toContain(t("account.cardBack"));
    expect(html).toContain(t("account.payPix"));
    expect(html).toContain(t("account.payCard"));
  }
});

it("Entrar diz que dá para jogar sem conta, com quantos são grátis; a aba diz que é compra", () => {
  for (const { code } of LOCALES) {
    setLocale(code);
    const html = enter("");
    expect(text(html)).toContain(t("account.noNeed"));
    expect(text(html)).toContain(t("account.firstFree", { n: 5 }));
    expect(html).toContain(`href="#carreira">${t("account.playFree")}</a>`);
    expect(html).toContain(`href="#entrar/criar">${t("saves.buy")}</a>`);
  }
  setLocale("pt-BR");
  expect(text(enter(""))).toContain("Para jogar não precisa de conta. Os 5 primeiros campeonatos são grátis.");
  // Quem já gastou os grátis cairia na trava: o botão não promete o que não há.
  expect(enter("", { season: 2 })).not.toContain("enter-free");
  gate.on = false;
  expect(text(enter("", { season: 2 }))).toContain(t("account.noNeed"));
  expect(text(enter(""))).not.toContain(t("account.firstFree", { n: 5 }));
});

it("cada 409 tem o próprio motivo na medição e a saída certa na tela", () => {
  const no = (data: object, status = 409) => new AccountError("x", status, data as Record<string, unknown>),
    has = no({ login: true, reason: "ja-tem-conta" }), paid = no({ login: true, reason: "ja-pago" }), busy = no({ reason: "pagamento-aberto" });
  expect([has, paid, busy].map(refusedWhy)).toEqual(["ja-tem-conta", "ja-pago", "pagamento-aberto"]);
  // Servidor de antes do campo, motivo desconhecido, e o que não é 409.
  expect([no({ login: true }), no({ reset: true }), no({}), no({ reason: "a@b.c" }), no({}, 502), new Error("x")].map(refusedWhy)).toEqual(["ja-tem-conta", "ja-pago", "pagamento-aberto", "pagamento-aberto", "http 502", "falha"]);
  for (const { code } of LOCALES) {
    setLocale(code);
    const [a, b, c] = [has, paid, busy].map((e) => renderToStaticMarkup(<Refusal trouble={troubleOf("buy", e)} />));
    for (const html of [a, b]) {
      expect(html).toContain(`href="#entrar/senha">${t("account.toReset")}</a>`);
      expect(html).toContain(`href="${SUPPORT}"`);
    }
    expect(text(c)).toContain(t("account.payingElsewhere"));
    expect(c).toContain(t("account.support"));
  }
});
