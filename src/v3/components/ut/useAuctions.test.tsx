// O leilão que fecha sozinho e a conta. A regra: quem só abriu o jogo nunca escolhe entre dois saves, e visitar não vira um save novo.
import { act, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountStore } from "../../../state/account";
import { print, wrap } from "../../../state/cloudWire";
import * as P from "../../engine/profile";
import * as U from "../../engine/ut/utEngine";
import { cloud, useCloud } from "../account/cloud";
import { markOf } from "../account/slots";
import { useSaves } from "../account/useSaves";
import { ManagerSave } from "../career/managerSave";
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
/** O mesmo clube, uma vitória à frente, jogada em outro aparelho. */
const ahead: U.UtState = { ...selling, record: { wins: 1, losses: 0 }, utCoins: selling.utCoins + 1_800 };

const none = () => {};
function Game({ tab }: { tab: string }) {
  const [u, ut] = useState(() => U.loadUtState()),
    [p, profile] = useState(() => P.loadProfile()),
    [save] = useState(() => new ManagerSave({ load: () => null, save: () => true }));
  useSaves({ save, p, s: null, u, profile, solo: none, ut, playing: false });
  return <UT s={u} set={ut} tab={tab} done={null} onDone={none} record={none} muted onToggleMute={none} />;
}

let disk: Map<string, string>, phases: string[], off: () => void;
/** O jogo abre na sexta. `there`: o save da conta; "down": ela não responde; sem ele, ninguém entrou em conta nenhuma. */
async function open(tab: string, here: U.UtState, there?: U.UtState | "down") {
  disk.set(U.UT_SAVE_KEY, text(here));
  if (there) {
    disk.set("rtm-acct-token-v1", "ficha");
    disk.set("rtm-v3-cloud-ut", JSON.stringify({ owner: print(EMAIL), base: { ...markOf("ut", text(here))!, print: print(text(here)), at: 5, up: WEDNESDAY } }));
  }
  useAccountStore.setState({ account: null, status: there ? "checking" : "anon", ready: !there });
  vi.stubGlobal("fetch", async (url: string, { body }: { body: string }) => {
    const { action, slot } = JSON.parse(body) as { action: string; slot?: string };
    if (there === "down") throw new TypeError("sem rede");
    if (url === "/api/account") return Response.json({ email: EMAIL, nick: "Faísca", paid: true });
    if (action === "push") return Response.json({ updatedAt: 10 });
    return Response.json(slot === "v3-ut" ? { updatedAt: 9, data: wrap({ device: "Celular", when: WEDNESDAY }, text(there!)) } : { updatedAt: 0, data: null });
  });
  const page = await mount(<Game tab={tab} />),
    still = () => {
      const { status } = useAccountStore.getState();
      return status === "checking" || useCloud.getState().views.ut.phase === "checking";
    };
  for (let i = 0; i < 100 && (still() || i < 3); i++) await act(() => new Promise((ok) => setTimeout(ok, 10)));
  return page;
}

beforeEach(() => {
  vi.useFakeTimers({ now: FRIDAY, toFake: ["Date"] });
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
    expect((JSON.parse(disk.get(U.UT_SAVE_KEY)!) as U.UtState).market.listings.filter((l) => l.isUserListing)).toEqual([]);
    await page.close();
  });

  it("sem resposta da conta, a Casa deixa o save como estava", async () => {
    const page = await open("hub", selling, "down");
    expect(disk.get(U.UT_SAVE_KEY)).toBe(text(selling));
    await page.close();
  });
});

describe("visitar a Casa", () => {
  it("sem conta, fecha na hora o que venceu e conta o que houve", async () => {
    const page = await open("hub", selling),
      { market, clubCards } = JSON.parse(disk.get(U.UT_SAVE_KEY)!) as U.UtState;
    expect(market.log).toHaveLength(1);
    expect(clubCards.length + Number(market.log![0].kind === "VENDIDA")).toBe(selling.clubCards.length + 1);
    await page.close();
  });

  it("sem leilão da pessoa para fechar, não muda uma letra do save", async () => {
    const still = U.resolveExpiredAuctions(U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 6 }), WEDNESDAY).state,
      page = await open("hub", still);
    expect(disk.get(U.UT_SAVE_KEY)).toBe(text(still));
    expect(disk.get("rtm-v3-ut-visit")).toContain('"club":6');
    await page.close();
  });
});
