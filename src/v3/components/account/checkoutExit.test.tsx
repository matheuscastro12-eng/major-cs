// Até onde a pessoa foi na tela de compra antes de sair, com a tela montada de verdade.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mount, tinyDom } from "../tinyDom.testkit";
import type { El } from "../tinyDom.testkit";

type Ui = Awaited<ReturnType<typeof mount>>;
let sent: { type: string; data: Record<string, unknown> }[], answer: () => Response;
beforeEach(() => {
  // Sem isto o React acha que o navegador não avisa quando se escreve num campo.
  Object.assign(tinyDom().doc, { oninput: null });
  sent = [];
  answer = () => new Response("{}", { status: 502 });
  const kept = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.stubGlobal("fetch", async (to: string, init?: { body: string }) => {
    if (to !== "/api/track") return answer();
    sent.push(JSON.parse(init!.body));
    return new Response("{}");
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.resetModules();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function screen() {
  const [{ default: EnterPage }, { useOffer }] = await Promise.all([import("./EnterPage"), import("./offer")]);
  useOffer.setState({ up: true });
  return (tab: string) => <EnterPage tab={tab} back="#hub" cards={[] as never} nick="" career={null} playing={null} />;
}
/** O e-mail é o primeiro campo, em Entrar e na compra. */
const field = (ui: Ui) => ui.box.querySelectorAll("input")[0],
  write = (ui: Ui, value: string) => {
    // O React só ouve o que se escreve num campo que diga o tipo.
    const input = Object.assign(field(ui), { type: "email", value });
    ui.fire(input, "input");
  },
  pay = (ui: Ui) => ui.fire(ui.box.querySelectorAll(".enter-acts button.second")[0], "click"),
  settle = () => new Promise((r) => setTimeout(r, 20));
/** Abre a compra, faz o que a pessoa fez e sai: o que o servidor recebe. */
async function leave(does: (ui: Ui) => unknown) {
  const at = await screen(), ui = await mount(at("criar"));
  await does(ui);
  vi.setSystemTime(Date.now() + 5_000);
  await ui.close();
  const out = sent.filter((e) => e.type === "checkout_form_abandon");
  expect(out).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toMatch(/teste|@/);
  return [out[0].data.step, out[0].data.typed];
}

it("abriu e saiu, mesmo com o foco que a tela dá sozinha", async () => {
  expect(await leave((ui) => { ui.fire(field(ui), "focusin"); ui.fire(field(ui), "keyup", { key: "Enter" }); })).toEqual(["abriu", false]);
});
it("focou: clicou no campo", async () => expect(await leave((ui) => ui.fire(field(ui), "click"))).toEqual(["focou", false]));
it("focou: chegou pelo Tab", async () => expect(await leave((ui) => ui.fire(field(ui), "keyup", { key: "Tab" }))).toEqual(["focou", false]));
it("digitou: escreveu e não pagou", async () => expect(await leave((ui) => write(ui, "eu@teste.com"))).toEqual(["digitou", true]));
it("pagar: clicou sem um e-mail que valha, e nenhuma cobrança foi pedida", async () => {
  expect(await leave((ui) => pay(ui))).toEqual(["pagar", false]);
  expect(sent.map((e) => e.type)).not.toContain("checkout_error");
});
it("erro: o pagamento foi recusado, e o motivo sai em kind e em reason", async () => {
  expect(await leave(async (ui) => { write(ui, "eu@teste.com"); pay(ui); await settle(); })).toEqual(["erro", true]);
  expect(sent.find((e) => e.type === "checkout_error")!.data).toMatchObject({ kind: "http 502", reason: "http 502" });
});

it("o e-mail escrito em Entrar chega na compra, e não conta como digitado nela", async () => {
  const at = await screen(), ui = await mount(at(""));
  write(ui, "eu@teste.com");
  await ui.show(at("criar"));
  expect((field(ui) as El & { value: string }).value).toBe("eu@teste.com");
  vi.setSystemTime(Date.now() + 5_000);
  await ui.close();
  expect(sent.find((e) => e.type === "checkout_form_abandon")!.data).toMatchObject({ step: "abriu", typed: false });
});

it("da aba Comprar, em Entrar, a compra abre como aba", async () => {
  const at = await screen(), ui = await mount(at("")), tab = ui.box.querySelectorAll(".enter-ways a")[1];
  ui.fire(tab, "click");
  await ui.show(at("criar"));
  await ui.close();
  expect(sent.find((e) => e.type === "checkout_view")!.data).toMatchObject({ from: "v3-aba", via: "aba" });
});
