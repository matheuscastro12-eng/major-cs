// A chave que cria a senha depois de pagar: uma por e-mail, e a do formato antigo continua valendo.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let kept: Map<string, string>, sent: Record<string, unknown>[], A: typeof import("./account");
const OLD = "rtm-setup-key-v1", oldKey = "a".repeat(64);
beforeEach(async () => {
  kept = new Map();
  sent = [];
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  vi.stubGlobal("localStorage", store);
  vi.stubGlobal("sessionStorage", store);
  vi.stubGlobal("window", { location: { origin: "https://exemplo.test" }, innerWidth: 390, addEventListener: () => undefined });
  vi.stubGlobal("fetch", (_: string, { body }: { body: string }) => {
    const asked = JSON.parse(body) as Record<string, unknown>;
    sent.push(asked);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ token: "t", email: asked.email ?? "a@b.c", nick: "", paid: false, url: "https://pagar.test" }) });
  });
  vi.resetModules();
  A = await import("./account");
});
afterEach(() => vi.unstubAllGlobals());
const keys = () => sent.filter((x) => x.action === "emailSignup").map((x) => x.setupKey);

it("trocar de e-mail e voltar manda a mesma chave de antes, também depois de recarregar", async () => {
  await A.emailSignup("um@b.c");
  await A.emailSignup("dois@b.c");
  await A.emailSignup("  UM@b.c ");
  vi.resetModules();
  A = await import("./account");
  await A.emailSignup("um@b.c");
  const [one, two, back, reloaded] = keys();
  expect(one).toMatch(/^[a-f0-9]{64}$/);
  expect(two).not.toBe(one);
  expect([back, reloaded]).toEqual([one, one]);
  expect([A.hasSetupKey(" Um@B.c"), A.hasSetupKey("dois@b.c"), A.hasSetupKey("tres@b.c")]).toEqual([true, true, false]);
});

it("a chave no formato antigo é lida, e outro e-mail não a apaga", async () => {
  kept.set(OLD, JSON.stringify({ email: "velho@b.c", key: oldKey }));
  expect(A.hasSetupKey("Velho@b.c")).toBe(true);
  await A.emailSignup("novo@b.c");
  await A.emailSignup("velho@b.c");
  expect(keys()[1]).toBe(oldKey);
  expect(kept.get(OLD)).toContain("velho@b.c");
});

it("criar a senha usa a chave do e-mail da conta e só apaga a dele", async () => {
  kept.set(OLD, JSON.stringify({ email: "velho@b.c", key: oldKey }));
  await A.emailSignup("velho@b.c");
  await A.emailSignup("outro@b.c");
  await A.setInitialPassword("Velho@b.c", "segredo", "nick");
  expect(sent.find((x) => x.action === "setPassword")!.setupKey).toBe(oldKey);
  expect([A.hasSetupKey("velho@b.c"), A.hasSetupKey("outro@b.c"), kept.has(OLD)]).toEqual([false, true, false]);
  await expect(A.setInitialPassword("velho@b.c", "segredo", "nick")).rejects.toMatchObject({ status: 403 });
});

it("registro estragado ou armazenamento bloqueado não impedem a compra, e a chave não muda na mesma visita", async () => {
  kept.set(OLD, "{quebrado");
  kept.set("rtm-setup-keys-v2", "[1,");
  await A.emailSignup("um@b.c");
  const no = () => { throw new Error("bloqueado"); };
  vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
  await A.emailSignup("dois@b.c");
  await A.emailSignup("dois@b.c");
  expect(keys()[2]).toBe(keys()[1]);
});

it("o cartão leva o idioma escolhido no jogo e, depois dele, os do navegador", async () => {
  vi.stubGlobal("navigator", { languages: ["cs-CZ", "en"], language: "cs-CZ" });
  await A.emailSignup("um@b.c");
  await A.beginCheckout();
  kept.set("rtm-locale-v3", "de");
  await A.beginCheckout();
  expect(sent.filter((x) => x.action === "checkout").map((x) => x.locale)).toEqual([["cs-CZ", "en"], ["de", "cs-CZ", "en"]]);
});

it("o código do e-mail traz a compra para este navegador: guarda a sessão e esquece a chave que não vale mais", async () => {
  await A.emailSignup("um@b.c");
  let answer: object = { ok: true, pending: true, token: "novo", email: "um@b.c", nick: "", paid: false };
  vi.stubGlobal("fetch", () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(answer) }));
  expect(await A.confirmPasswordReset("Um@b.c", "123456", "segredo")).toBe(true);
  expect([A.getToken(), A.hasSetupKey("um@b.c"), A.useAccountStore.getState().account?.paid]).toEqual(["novo", false, false]);
  // Conta que já existe: nada muda aqui, e quem entra é o login.
  answer = { ok: true };
  expect(await A.confirmPasswordReset("um@b.c", "123456", "segredo")).toBe(false);
  expect(A.getToken()).toBe("novo");
});
