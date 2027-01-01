// O caminho da trava ao Pix, do jeito que o servidor recebe.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
let sent: { type: string; data: Record<string, unknown> }[], T: typeof import("./track");
const types = () => sent.map((e) => e.type);
beforeEach(async () => {
  sent = [];
  vi.stubGlobal("localStorage", store());
  vi.stubGlobal("sessionStorage", store());
  vi.stubGlobal("window", { innerWidth: 390 });
  vi.stubGlobal("fetch", (_: string, { body }: { body: string }) => {
    sent.push(JSON.parse(body));
    return Promise.resolve();
  });
  vi.resetModules();
  T = await import("./track");
});
afterEach(() => vi.unstubAllGlobals());

it("todo evento que o cliente deixa sair, o servidor aceita", () => {
  const list = (file: string, name: string) => [...new RegExp(`${name} = new Set\\(\\[([\\s\\S]*?)\\n\\]\\)`).exec(readFileSync(file, "utf8"))![1].replace(/\/\/.*/g, "").matchAll(/'(\w+)'/g)].map((m) => m[1]),
    client = list("src/state/track.ts", "FUNNEL_TYPES"),
    server = list("api/track.ts", "ALLOWED_TYPES");
  expect(client).toEqual(expect.arrayContaining(["paywall_cta_clicked", "pix_charge_created", "career_hub_opened", "week_2_reached"]));
  expect(client.filter((type) => !server.includes(type))).toEqual([]);
});

it("quem viu a oferta no menu e comprou na trava guarda os dois lugares, e o aparelho", () => {
  T.setCheckoutSrc("v3-menu");
  T.trackPaywallCta("v3-campeonatos");
  T.setCheckoutSrc("v3-conta", true);
  T.trackCheckoutView();
  T.trackCheckoutView();
  T.trackPixCharge("codigo-1");
  T.trackPixCharge("codigo-1");
  T.trackPixCharge("codigo-2");
  T.trackPixConfirmed(12.4);
  expect(types()).toEqual(["paywall_cta_clicked", "checkout_view", "pix_charge_created", "pix_charge_created", "pix_confirmed"]);
  for (const { data } of sent) expect(data).toMatchObject({ src: "v3-menu", from: "v3-campeonatos", mobile: true });
  // Nem o código da cobrança sai daqui.
  expect(JSON.stringify(sent)).not.toContain("codigo");
});

it("a tela de compra conta como checkout, e nunca como oferta vista", () => {
  T.trackBuyPage(true);
  T.trackBuyPage(true);
  expect(sent.map(({ type, data }) => [type, data.from])).toEqual([["checkout_view", "v3-conta"]]);
});

it("quem entra pela aba de Entrar leva v3-aba, e a volta de um pagamento não abre outro checkout", () => {
  T.trackBuyPage(false);
  expect(sent).toEqual([]);
  T.setCheckoutSrc("v3-aba");
  T.trackBuyPage(true);
  T.trackCheckoutCancel();
  expect(sent.map(({ type, data }) => [type, data.from])).toEqual([["checkout_view", "v3-aba"], ["checkout_cancel", "v3-aba"]]);
});

it("quem compra pelo botão do topo leva v3-topo, separado de quem passou pela aba", () => {
  T.trackPaywallCta("v3-topo");
  T.trackBuyPage(true);
  expect(sent.map(({ type, data }) => [type, data.from])).toEqual([["paywall_cta_clicked", "v3-topo"], ["checkout_view", "v3-topo"]]);
});

it("o checkout diz como abriu: cada caminho tem o seu nome, e src e from seguem como eram", async () => {
  const open = async (by: () => void) => {
    // Outra aba, com a memória zerada.
    vi.stubGlobal("sessionStorage", store());
    vi.resetModules();
    T = await import("./track");
    sent = [];
    by();
    T.trackBuyPage(true);
    const { src, from, via } = sent.find((e) => e.type === "checkout_view")!.data;
    return [via, src, from];
  };
  expect(await open(() => undefined)).toEqual(["direto", "v3-conta", "v3-conta"]);
  for (const at of ["v3-campeonatos", "v3-solo-semana-4", "v3-online"]) expect(await open(() => T.trackPaywallCta(at))).toEqual(["trava", at, at]);
  for (const at of ["v3-menu", "v3-hub", "v3-campanha", "v3-entre-campeonatos"]) expect(await open(() => T.trackPaywallCta(at))).toEqual(["convite", at, at]);
  expect(await open(() => T.setCheckoutSrc("v3-aba"))).toEqual(["aba", "v3-aba", "v3-aba"]);
  expect(await open(() => T.trackPaywallCta("v3-topo"))).toEqual(["topo", "v3-topo", "v3-topo"]);
  expect((await open(() => T.setCheckoutVia("premium")))[0]).toBe("premium");
  expect((await open(() => T.setCheckoutVia("falta-pagar")))[0]).toBe("falta-pagar");
});

it("só ver a trava não é abrir por ela", () => {
  T.setCheckoutSrc("v3-campeonatos", true);
  T.trackBuyPage(true);
  expect(sent[0].data).toMatchObject({ src: "v3-campeonatos", from: "v3-campeonatos", via: "direto" });
});

it("a volta do cartão conta como outra abertura, uma vez, e o clique seguinte volta a valer", async () => {
  T.trackPaywallCta("v3-campeonatos");
  T.trackBuyPage(true);
  // O Stripe recarrega o jogo.
  vi.resetModules();
  T = await import("./track");
  T.trackCheckoutCancel();
  T.trackBuyPage(true);
  T.trackBuyPage(true);
  T.trackPaywallCta("v3-hub");
  T.trackBuyPage(true);
  expect(sent.filter((e) => e.type === "checkout_view").map(({ data }) => [data.from, data.via])).toEqual([["v3-campeonatos", "trava"], ["v3-campeonatos", "volta"], ["v3-hub", "convite"]]);
});

it("a saída do checkout diz o ponto mais longe, e nunca o que foi escrito", () => {
  const leave = (does: (v: ReturnType<typeof T.checkoutVisit>) => void) => {
    const visit = T.checkoutVisit();
    does(visit);
    sent = [];
    visit.leave(4.4);
    expect(sent.map((e) => e.type)).toEqual(["checkout_form_abandon"]);
    expect(JSON.stringify(sent)).not.toContain("teste");
    const { step, typed, secondsOpen } = sent[0].data;
    expect(secondsOpen).toBe(4);
    return [step, typed];
  };
  expect(leave(() => undefined)).toEqual(["abriu", false]);
  expect(leave((v) => v.field.onClick())).toEqual(["focou", false]);
  expect(leave((v) => v.field.onKeyUp({ key: "Tab" }))).toEqual(["focou", false]);
  // O Enter do botão da trava solta a tecla já dentro do campo, que a tela focou sozinha.
  expect(leave((v) => v.field.onKeyUp({ key: "Enter" }))).toEqual(["abriu", false]);
  expect(leave((v) => v.wrote("eu@teste.com"))).toEqual(["digitou", true]);
  // Apagou depois: chegou a escrever do mesmo jeito. Só espaço não é escrever.
  expect(leave((v) => { v.wrote("eu@teste.com"); v.wrote(""); })).toEqual(["digitou", true]);
  expect(leave((v) => v.wrote(" "))).toEqual(["abriu", false]);
  // O e-mail veio de Entrar: pagou sem escrever nada aqui.
  expect(leave((v) => v.reach("pagar"))).toEqual(["pagar", false]);
  expect(leave((v) => { v.wrote("eu@teste.com"); v.reach("pagar"); v.reach("erro"); v.field.onClick(); v.wrote("eu2@teste.com"); })).toEqual(["erro", true]);
});

it("o erro do pagamento leva kind, e o reason continua", () => {
  T.trackCheckoutError("pix", "ja-tem-conta");
  T.trackCheckoutError("stripe", "http 502");
  expect(sent.map(({ type, data }) => [type, data.method, data.reason, data.kind])).toEqual([["checkout_error", "pix", "ja-tem-conta", "ja-tem-conta"], ["checkout_error", "stripe", "http 502", "http 502"]]);
});

it("o ref de um card é lido na visita e segue até a venda", async () => {
  for (const ref of ["card-campeao", "card-historia", "card-partida"]) {
    vi.stubGlobal("sessionStorage", store());
    vi.stubGlobal("window", { innerWidth: 390, location: { search: `?ref=${ref}`, pathname: "/" } });
    vi.stubGlobal("document", { referrer: "" });
    vi.resetModules();
    T = await import("./track");
    sent = [];
    T.trackVisit();
    T.trackCheckoutOpen("stripe");
    expect(sent.map(({ type, data }) => [type, data.ref])).toEqual([["visit", ref], ["checkout_open", ref]]);
  }
});

it("cada passo da carreira conta uma vez, mesmo depois de recarregar, e outra carreira conta de novo", async () => {
  T.trackCareerMilestone("career_hub_opened", "a");
  T.trackCareerMilestone("career_hub_opened", "a");
  vi.resetModules();
  T = await import("./track");
  T.trackCareerMilestone("career_hub_opened", "a");
  T.trackCareerMilestone("career_hub_opened", "b");
  expect(sent).toHaveLength(2);
});

it("armazenamento bloqueado e rede fora não chegam ao jogo", () => {
  const no = () => {
    throw new Error("bloqueado");
  };
  vi.stubGlobal("localStorage", { getItem: no, setItem: no });
  vi.stubGlobal("sessionStorage", { getItem: no, setItem: no });
  vi.stubGlobal("fetch", no);
  expect(() => {
    T.trackPaywallCta("v3-campeonatos");
    T.trackCheckoutFormAbandon(3, true, "digitou");
    T.trackBuyPage(true);
    T.trackPixCharge(null);
    T.trackCareerMilestone("week_2_reached", "a");
  }).not.toThrow();
});
