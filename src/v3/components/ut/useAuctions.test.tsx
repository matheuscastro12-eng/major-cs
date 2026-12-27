// O leilão que anda sozinho e a conta. A regra: quem só abriu o jogo nunca escolhe entre dois saves, e o relógio não vira save novo.
import { act, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountStore } from "../../../state/account";
import { print, wrap } from "../../../state/cloudWire";
import * as P from "../../engine/profile";
import * as U from "../../engine/ut/utEngine";
import { cloud, confirmAccount, useCloud } from "../account/cloud";
import { markOf } from "../account/slots";
import { useSaves } from "../account/useSaves";
import { deskWith } from "../career/careerDesk.testkit";
import { mount, tinyDom } from "../tinyDom.testkit";
import UT from "../UltimateTeamShell";

const WEDNESDAY = Date.UTC(2026, 11, 23, 16), FRIDAY = WEDNESDAY + 2 * 86_400_000;
const EMAIL = "quem@joga.gg";
const text = (s: U.UtState) => JSON.stringify(s);
const wins = (save: string | undefined) => (JSON.parse(save!) as U.UtState).record.wins;

/** O clube na quarta, com uma reserva à venda: na sexta esse leilão já fechou. */
const selling = (() => {
  const s = U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 5 }),
    spare = s.clubCards.find((c) => !Object.values(s.activeSquad).includes(c.id))!,
    // As cartas da criação não vão a leilão.
    own = { ...s, clubCards: s.clubCards.map((c) => (c === spare ? { ...c, untradeable: undefined } : c)) },
    { min, max } = U.auctionPriceRange(spare);
  return U.resolveExpiredAuctions(U.listCardForAuction(own, spare.id, min, max).state, WEDNESDAY).state;
})();
/** Um clube sem nada no leilão. */
const still = U.resolveExpiredAuctions(U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 6 }), WEDNESDAY).state;
/** O mesmo clube, uma vitória à frente, jogada em outro aparelho. */
const ahead: U.UtState = { ...selling, record: { wins: 1, losses: 0 }, utCoins: selling.utCoins + 1_800 };

const none = () => {};
function Game({ tab }: { tab: string }) {
  const [u, ut] = useState(() => U.loadUtState()),
    [p, profile] = useState(() => P.loadProfile()),
    [desk] = useState(() => deskWith(null));
  useSaves({ desk, p, s: null, u, profile, solo: none, ut, playing: false });
  return <UT s={u} set={ut} tab={tab} done={null} onDone={none} record={none} muted onToggleMute={none} />;
}

let disk: Map<string, string>, phases: string[], off: () => void,
  /** O save da conta e a versão dele; "down": ela não responde; sem ele, ninguém entrou em conta nenhuma. */
  there: U.UtState | "down" | undefined, version: number;
/** O jogo abre na sexta. */
async function open(tab: string, here: U.UtState, account?: U.UtState | "down") {
  [there, version] = [account, 9];
  disk.set(U.UT_SAVE_KEY, text(here));
  if (there) {
    disk.set("rtm-acct-token-v1", "ficha");
    disk.set("rtm-v3-cloud-ut", JSON.stringify({ owner: print(EMAIL), base: { ...markOf("ut", text(here))!, print: print(text(here)), at: 5, up: WEDNESDAY } }));
  }
  useAccountStore.setState({ account: null, status: there ? "checking" : "anon", ready: !there });
  vi.stubGlobal("fetch", async (url: string, { body }: { body: string }) => {
    const { action, slot, saves } = JSON.parse(body) as { action: string; slot?: string; saves?: { slot: string }[] };
    if (there === "down") throw new TypeError("sem rede");
    if (url === "/api/account") return Response.json({ email: EMAIL, nick: "Faísca", paid: true });
    if (action === "push") return Response.json({ updatedAt: 10 });
    const one = (id?: string) => (id === "v3-ut" ? { updatedAt: version, data: wrap({ device: "Celular", when: WEDNESDAY }, text(there as U.UtState)) } : { updatedAt: 0, data: null });
    return Response.json(saves ? { saves: saves.map((x) => ({ slot: x.slot, ...one(x.slot) })) } : one(slot));
  });
  const page = await mount(<Game tab={tab} />),
    asking = () => {
      const { status } = useAccountStore.getState();
      return status === "checking" || useCloud.getState().views.ut.phase === "checking";
    };
  for (let i = 0; i < 100 && (asking() || i < 3); i++) await answer();
  const saves = vi.spyOn(disk, "set");
  return {
    ...page,
    /** Quantas vezes o clube foi gravado desde que a tela abriu. */
    writes: () => saves.mock.calls.filter(([key]) => key === U.UT_SAVE_KEY).length,
    clocks: () => page.box.querySelectorAll(".utv2-countdown").map((n) => n.textContent),
  };
}
/** O tempo de a conta responder: os pedidos da mesma conferência se juntam por 20 ms (cloudWire). */
const answer = () => act(() => new Promise((ok) => setTimeout(ok, 40)));
/** A tela aberta, um segundo de cada vez. */
async function pass(seconds: number) {
  for (let i = 0; i < seconds; i++) await act(() => vi.advanceTimersByTimeAsync(1_000));
}
const saved = () => JSON.parse(disk.get(U.UT_SAVE_KEY)!) as U.UtState;

beforeEach(() => {
  vi.useFakeTimers({ now: FRIDAY, toFake: ["Date", "setInterval", "clearInterval"] });
  ({ disk } = tinyDom());
  phases = [];
  off = useCloud.subscribe(({ views }) => void phases.push(views.ut.phase));
});
afterEach(() => {
  off();
  cloud.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("save parado aqui, conta à frente, leilão vencido", () => {
  it.each(["hub", "mercado"])("abrir em #ut/%s traz o da conta sem perguntar", async (tab) => {
    const page = await open(tab, selling, ahead);
    expect(phases).toContain("saved");
    expect(phases).not.toContain("ask");
    expect(wins(disk.get(U.UT_SAVE_KEY))).toBe(1);
    // Com o save certo na mão, o leilão fecha.
    expect(U.inAuction(saved())).toBe(false);
    await page.close();
  });

  it("sem resposta da conta, a Casa deixa o save como estava", async () => {
    const page = await open("hub", selling, "down");
    expect(disk.get(U.UT_SAVE_KEY)).toBe(text(selling));
    await page.close();
  });

  it("sem resposta da conta, o Mercado mostra o que fechou e só grava quando ela volta", async () => {
    const page = await open("mercado", selling, "down"),
      { utCoins } = U.resolveExpiredAuctions(selling, FRIDAY).state;
    expect(utCoins).toBeGreaterThan(selling.utCoins);
    expect(page.box.textContent).toContain(utCoins.toLocaleString("en"));
    expect(disk.get(U.UT_SAVE_KEY)).toBe(text(selling));
    there = selling;
    await act(() => confirmAccount());
    for (let i = 0; i < 100 && !page.writes(); i++) await answer();
    expect(page.writes()).toBe(1);
    expect(saved().utCoins).toBe(utCoins);
    expect(phases).not.toContain("ask");
    await page.close();
  });
});

describe("Mercado aberto", () => {
  it.each([["sem conta", undefined], ["com conta", still]])("cinco minutos parado, %s: o relógio anda, nada é gravado e nada sobe", async (_, account) => {
    const page = await open("mercado", still, account),
      before = page.clocks();
    await pass(300);
    expect(page.clocks()).not.toEqual(before);
    expect(page.writes()).toBe(0);
    expect(disk.get(U.UT_SAVE_KEY)).toBe(text(still));
    expect(phases).not.toContain("waiting");
    await page.close();
  });

  it("o que aconteceu com a pessoa é gravado uma vez, e sobe uma vez", async () => {
    // Faltam dois minutos para a venda dela fechar.
    vi.setSystemTime(WEDNESDAY + 3_480_000);
    const page = await open("mercado", selling, selling);
    expect(page.writes()).toBe(0);
    await pass(300);
    expect(page.writes()).toBe(1);
    expect(U.inAuction(saved())).toBe(false);
    expect(saved().market.log).toHaveLength(1);
    expect(phases.filter((phase, i) => phase === "waiting" && phases[i - 1] !== phase)).toHaveLength(1);
    await page.close();
  });

  it("a compra vale para o mercado que está na tela, não para o do save", async () => {
    const page = await open("mercado", { ...still, utCoins: 10_000_000 });
    await pass(120);
    const [card] = U.getMarketListings(U.resolveExpiredAuctions(still, FRIDAY + 120_000).state);
    page.fire(page.box.querySelector(".challenges button.action")!, "click");
    expect(page.writes()).toBe(1);
    expect(saved().market.syncedAt).toBe(FRIDAY + 120_000);
    expect(saved().clubCards.map((c) => c.templateId)).toContain(card.card.templateId);
    await page.close();
  });

  it("a rede cai com a tela aberta: o que fechou aparece, e só é gravado depois de a conta responder", async () => {
    vi.setSystemTime(WEDNESDAY + 3_480_000);
    const page = await open("mercado", selling, selling),
      { utCoins } = U.resolveExpiredAuctions(selling, WEDNESDAY + 3_780_000).state;
    expect(utCoins).toBeGreaterThan(selling.utCoins);
    there = "down";
    await pass(300);
    expect(page.box.textContent).toContain(utCoins.toLocaleString("en"));
    expect(page.writes()).toBe(0);
    // Enquanto isso, outro aparelho jogou.
    [there, version] = [ahead, 11];
    await act(() => cloud.check());
    for (let i = 0; i < 100 && U.inAuction(saved()); i++) await answer();
    expect(phases).not.toContain("ask");
    expect(saved().record.wins).toBe(1);
    expect(U.inAuction(saved())).toBe(false);
    await page.close();
  });

  it("outro aparelho jogou enquanto este ficou aberto: o leilão que fecha aqui não faz pergunta", async () => {
    vi.setSystemTime(WEDNESDAY + 60_000);
    const page = await open("mercado", selling, selling);
    Object.assign(document, { hidden: true });
    vi.setSystemTime(FRIDAY);
    await pass(5);
    expect(page.writes()).toBe(0);
    [there, version] = [ahead, 11];
    Object.assign(document, { hidden: false });
    await pass(1);
    for (let i = 0; i < 100 && U.inAuction(saved()); i++) await answer();
    expect(phases).not.toContain("ask");
    expect(saved().record.wins).toBe(1);
    expect(U.inAuction(saved())).toBe(false);
    await page.close();
  });
});

describe("visitar a Casa", () => {
  it("sem conta, fecha na hora o que venceu e conta o que houve", async () => {
    const page = await open("hub", selling),
      { market, clubCards } = saved();
    expect(market.log).toHaveLength(1);
    expect(clubCards.length + Number(market.log![0].kind === "VENDIDA")).toBe(selling.clubCards.length + 1);
    await page.close();
  });

  it("sem leilão da pessoa para fechar, não muda uma letra do save", async () => {
    const page = await open("hub", still);
    expect(disk.get(U.UT_SAVE_KEY)).toBe(text(still));
    expect(disk.get("rtm-v3-ut-visit")).toContain('"club":6');
    await page.close();
  });
});
