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
    T.trackCheckoutFormAbandon(3, true);
    T.trackPixCharge(null);
    T.trackCareerMilestone("week_2_reached", "a");
  }).not.toThrow();
});
