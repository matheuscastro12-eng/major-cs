import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { refreshAccount, useAccountStore } from "../../../state/account";
import type { Account } from "../../../state/account";
import { tinyDom } from "../tinyDom.testkit";
import { cloud, connect } from "./cloud";

const ME: Account = { email: "ana@exemplo.test", nick: "Ana", paid: true, founder: false, founderNo: null, admin: false };
let calls: string[], down: boolean, off: () => void;
const rest = (ms = 80) => new Promise((ok) => setTimeout(ok, ms));
const nothing = { career() {}, profile() {}, solo() {}, ut() {}, opened: () => 1 as const, loose: () => null };

beforeEach(() => {
  tinyDom().disk.set("rtm-acct-token-v1", "ficha");
  calls = [];
  down = false;
  vi.stubGlobal("fetch", async (url: string, { body }: { body: string }) => {
    const { action, saves } = JSON.parse(body) as { action: string; saves?: { slot: string }[] };
    calls.push(action);
    if (url === "/api/account") return Response.json(ME);
    if (down) throw new TypeError("sem rede");
    return Response.json({ saves: saves?.map(({ slot }) => ({ slot, data: null, updatedAt: 0 })) });
  });
});
afterEach(() => {
  off();
  cloud.stop();
  vi.unstubAllGlobals();
});

it("abrir o jogo com a conta lembrada: um pedido pela conta e um pelos oito saves", async () => {
  useAccountStore.setState({ account: ME, status: "checking", ready: false });
  off = connect(nothing);
  await rest();
  expect(calls.sort()).toEqual(["me", "pull-many"]);
  // Conferir a conta de novo, sem nada diferente, não refaz a conferência dos saves.
  await refreshAccount();
  await rest();
  expect(calls.sort()).toEqual(["me", "me", "pull-many"]);
});

it("a conferência que tropeçou é refeita assim que a conta responde", async () => {
  useAccountStore.setState({ account: ME, status: "checking", ready: false });
  down = true;
  off = connect(nothing);
  await rest();
  expect(cloud.read().ut.phase).toBe("offline");
  down = false;
  await refreshAccount();
  await rest();
  expect(cloud.read().ut.phase).toBe("none");
});

it("a rede voltou, ou entrou outra conta: confere tudo", async () => {
  useAccountStore.setState({ account: ME, status: "offline", ready: true });
  off = connect(nothing);
  await rest();
  calls = [];
  useAccountStore.setState({ account: { ...ME, email: "outra@exemplo.test" }, status: "online" });
  await rest();
  expect(calls).toEqual(["pull-many"]);
});
