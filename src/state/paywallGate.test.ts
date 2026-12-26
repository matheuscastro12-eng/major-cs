// A chave que o servidor liga: o que vale sem resposta, e o que um endereço pode mudar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const local = new Map<string, string>(), tab = new Map<string, string>();
const shelf = (box: Map<string, string>) => ({ getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) });
beforeEach(() => {
  local.clear();
  tab.clear();
  vi.resetModules();
  vi.stubGlobal("localStorage", shelf(local));
  vi.stubGlobal("sessionStorage", shelf(tab));
  vi.stubGlobal("location", { search: "" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const answer = (reply: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(reply));
const flag = (on: unknown) => () => Promise.resolve(Response.json({ flags: { carreiraPaywallGate: on } }));

describe("a chave da trava", () => {
  it("desligada até o servidor ligar, e a resposta fica para quando não houver rede", async () => {
    const first = await import("./paywallGate");
    expect(first.paywallGateOn()).toBe(false);
    answer(flag(true));
    await first.askGate();
    expect(first.paywallGateOn()).toBe(true);
    vi.resetModules();
    answer(() => Promise.reject(new Error("sem rede")));
    const offline = await import("./paywallGate");
    await offline.askGate();
    expect(offline.paywallGateOn()).toBe(true);
    vi.resetModules();
    answer(flag(false));
    const off = await import("./paywallGate");
    await off.askGate();
    expect([off.paywallGateOn(), local.get("rtm-carreira-pwgate-servidor")]).toEqual([false, "0"]);
  });

  it("servidor com erro ou sem a chave não muda nada", async () => {
    local.set("rtm-carreira-pwgate-servidor", "1");
    for (const reply of [() => Promise.resolve(new Response("", { status: 500 })), flag(undefined)]) {
      vi.resetModules();
      answer(reply);
      const gate = await import("./paywallGate");
      await gate.askGate();
      expect(gate.paywallGateOn()).toBe(true);
    }
  });

  it("a chave do site anterior não liga esta, nem a que este aparelho lembrava dela", async () => {
    local.set("rtm-pwgate-servidor", "1");
    answer(() => Promise.resolve(Response.json({ flags: { paywallGate: true } })));
    const legacy = await import("./paywallGate");
    await legacy.askGate();
    expect(legacy.paywallGateOn()).toBe(false);
    vi.resetModules();
    answer(() => Promise.resolve(Response.json({ flags: { paywallGate: true, carreiraPaywallGate: false } })));
    const both = await import("./paywallGate");
    await both.askGate();
    expect(both.paywallGateOn()).toBe(false);
  });

  it("no ar, o endereço liga a trava para teste e nunca a desliga", async () => {
    vi.stubEnv("DEV", false);
    local.set("rtm-carreira-pwgate-servidor", "1");
    vi.stubGlobal("location", { search: "?pwgate=0" });
    expect((await import("./paywallGate")).paywallGateOn()).toBe(true);
    vi.resetModules();
    local.clear();
    vi.stubGlobal("location", { search: "?pwgate=1" });
    expect((await import("./paywallGate")).paywallGateOn()).toBe(true);
  });
});
