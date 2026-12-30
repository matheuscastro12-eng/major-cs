// O Ultimate sob o dedo: o que um toque duplo pega, quando as cinco cartas do DME saem de verdade e o que troca o palco da Casa.
import { act, useState } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as H from "../../engine/ut/home";
import * as U from "../../engine/ut/utEngine";
import { t } from "../../i18n";
import { mount, tinyDom, type El } from "../tinyDom.testkit";
import type { Run } from "./adapters";
import Casa from "./Casa";
import { Draft } from "./CompetitivePanel";
import { lastVisit, noteVisit, readVisit } from "./lastVisit";
import Modes from "./Modes";
import PacksPanel from "./PacksPanel";

/** Quarta-feira, com o Weekend Major fechado. */
const WEDNESDAY = Date.UTC(2026, 11, 23, 16);
const club = (seed = 5): U.UtState => ({ ...U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed }), unopenedPacks: {} });

let disk: Map<string, string>;
beforeEach(() => {
  vi.useFakeTimers({ now: WEDNESDAY, toFake: ["Date", "performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  ({ disk } = tinyDom());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A tela com um clube de verdade atrás dela. */
async function open(start: U.UtState, view: (club: { s: U.UtState; run: Run }) => ReactNode = (club) => <Casa {...club} />) {
  let s = start;
  function Club() {
    const [now, set] = useState(start);
    return view({
      s: now,
      run: (r) => {
        s = r.state;
        set(s);
      },
    });
  }
  const page = await mount(<Club />),
    button = () => page.box.querySelector(".uth-act .action")!;
  return {
    ...page, button, state: () => s,
    wait: (ms: number) => act(() => void vi.advanceTimersByTime(ms)),
    tap: (el: El = button()) => page.fire(el, "click"),
    /** O passo no palco, e quantos esperam na fila. */
    stage: () => page.box.querySelector(".uth-stage")!.attributes["data-kind"],
    line: () => page.box.querySelectorAll(".uth-next button"),
  };
}
/** Tempo de ler o passo antes de tocar. */
const READ = 500;

describe("toque duplo", () => {
  it("pega um prêmio só, e quem leu o passo novo pega o seguinte", async () => {
    const s = club(),
      page = await open({ ...s, rivalsWeek: { ...U.getRivalsWeek(s), wins: 3 }, arenaTables: { ...U.getArenaTables(s), wins: 6 } }),
      due = () => H.dueRewards(page.state()).length,
      all = due();
    expect(all).toBeGreaterThan(1);
    page.wait(READ);
    page.tap();
    page.tap();
    expect(due()).toBe(all - 1);
    page.wait(READ);
    page.tap();
    expect(due()).toBe(all - 2);
  });

  it("não começa a segunda evolução nem abre a partida no lugar do botão da primeira", async () => {
    const s = club(),
      history: U.UtMatchRecord[] = [{ id: "m1", mode: "RIVALS", result: "D", opponentName: "Sem Kit", scoreUser: 9, scoreOpponent: 13, mapId: "de_mirage", eloDelta: -8, points: -6, coins: 500, forfeit: false }],
      page = await open({ ...s, history, utCoins: 90_000 }),
      climbing = () => page.state().clubCards.filter((c) => c.evo).length;
    expect(page.stage()).toBe("EVO");
    page.wait(READ);
    page.tap();
    expect(climbing()).toBe(1);
    // O passo novo é jogar, ainda que haja outra carta para evoluir. O segundo toque morre antes de abrir o veto.
    expect(page.stage()).toBe("RIVALS");
    page.tap();
    expect([climbing(), page.stage(), document.body.childNodes.length]).toEqual([1, "RIVALS", 0]);
  });

  it("na fila, escolhe o passo tocado, e não o que toma o lugar dele", async () => {
    const s = club(),
      page = await open({ ...s, rivalsWeek: { ...U.getRivalsWeek(s), wins: 3 }, unopenedPacks: { BRONZE: 1 } });
    page.wait(READ);
    expect(page.stage()).toBe("DUE");
    page.tap(page.line()[0]);
    page.tap(page.line()[0]);
    expect(page.stage()).toBe("PACK");
  });
});

describe("o pack de boas-vindas", () => {
  it("diz que uma carta entra no quinteto, na Casa e na loja, e o Bronze seguinte volta a dizer a chance", async () => {
    const s = U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 5 }),
      promise = t("ut.casa.pack.sure"),
      casa = await open(s),
      stock = async (club: U.UtState) => {
        const shop = await open(club, (at) => <PacksPanel {...at} start="" />);
        shop.tap(shop.box.querySelectorAll(".utv2-tabs button")[3]);
        return shop.box.querySelector(".utv2-pack")!.textContent;
      };
    expect(casa.stage()).toBe("PACK");
    expect(casa.box.querySelector(".uth-stage")!.textContent).toContain(promise);
    expect(await stock(s)).toContain(promise);
    casa.wait(READ);
    casa.tap();
    const next: U.UtState = { ...casa.state(), unopenedPacks: { BRONZE: 1 } },
      again = await open(next);
    expect(again.stage()).toBe("PACK");
    expect(again.box.querySelector(".uth-stage")!.textContent).not.toContain(promise);
    expect(await stock(next)).not.toContain(promise);
  });
});

describe("o prêmio do Draft e a inscrição seguinte ficam no mesmo lugar", () => {
  const s = { ...club(), utCoins: 50_000 },
    { state } = U.startUtDraft(s),
    over: U.UtState = { ...state, draft: { ...state.draft!, status: "ENCERRADO", wins: 2 } },
    prize = U.DRAFT_REWARDS[2].coins ?? 0;
  it.each([
    ["Jogar", ".utm-act .action", 3, (club: { s: U.UtState; run: Run }) => <Modes {...club} />],
    ["a página do Draft", "section .action", 0, (club: { s: U.UtState; run: Run }) => <Draft {...club} record={() => {}} />],
  ])("em %s, um toque duplo pega um e não paga a outra", async (_, where, i, view) => {
    const page = await open(over, view),
      tap = () => page.tap(page.box.querySelectorAll(where)[i]);
    page.wait(READ);
    tap();
    tap();
    expect([page.state().utCoins, page.state().draft!.claimed]).toEqual([over.utCoins + prize, true]);
    page.wait(READ);
    tap();
    expect(page.state().utCoins).toBe(over.utCoins + prize - U.DRAFT_ENTRY_COINS);
  });
});

describe("DME na Casa", () => {
  /** Com banco: dez packs abertos. */
  const deep = () => Array.from({ length: 10 }).reduce<U.UtState>((s, _, i) => U.openStorePack({ ...s, utCoins: 99_999, packPace: undefined }, "OURO_RMR", WEDNESDAY, 40 + i).state, club());
  const built = (s: U.UtState) => ({ ...s, activeSquad: U.autoBuildSquad(s).state.activeSquad });

  it("a busca que termina depois põe o DME na fila, e não no lugar do botão que a pessoa ia apertar", async () => {
    const page = await open(built(deep())),
      [stage, line] = [page.stage(), page.line().length];
    page.wait(5_000);
    expect([page.stage(), page.line().length]).toEqual([stage, line + 1]);
  });

  it("as cinco só saem no segundo toque, e o primeiro se desfaz sozinho", async () => {
    const page = await open(built(deep())),
      [go, sure] = [t("ut.casa.dme.go"), t("ut.casa.dme.sure")],
      done = () => Object.keys(page.state().completedSbcs).length;
    page.wait(5_000);
    page.wait(READ);
    page.tap(page.line()[0]);
    page.wait(READ);
    expect(page.button().textContent).toBe(go);

    page.tap();
    page.tap();
    expect([page.button().textContent, done()]).toEqual([sure, 0]);
    // Esperou, tirou o mouse ou foi para outro botão: volta ao começo.
    for (const leave of [() => page.wait(6_500), () => page.fire(page.button(), "pointerout", { pointerType: "mouse" }), () => page.fire(page.button(), "focusout")]) {
      if (page.button().textContent === go) page.tap();
      expect(page.button().textContent).toBe(sure);
      leave();
      expect([page.button().textContent, done()]).toEqual([go, 0]);
    }

    page.tap();
    // O dedo sai do botão entre um toque e outro.
    page.fire(page.button(), "pointerout", { pointerType: "touch" });
    page.wait(READ);
    page.tap();
    expect(done()).toBe(1);
  });
});

describe("a lenda na Casa", () => {
  /** O primeiro clube, a partir daquele número, que fecha uma que também paga moedas: dez packs abertos e os melhores em campo. */
  const rich = (from: number): U.UtState => {
    for (let seed = from; ; seed++) {
      let s = club(seed);
      for (let i = 0; i < 10; i++) s = U.openStorePack({ ...s, utCoins: 99_999, packPace: undefined }, "OURO_RMR", WEDNESDAY, seed * 100 + i).state;
      s = U.autoBuildSquad(s).state;
      if (H.starDme(s)?.reward.coins) return s;
    }
  };

  it("abre o palco uma vez; quem segue em frente a encontra como a próxima da fila", async () => {
    const s = rich(200),
      first = await open(s);
    expect(first.stage()).toBe("STAR");
    const title = first.box.querySelector("h2")!.textContent;
    first.wait(READ);
    first.tap(first.line()[0]);
    expect(first.stage()).not.toBe("STAR");
    await first.close();
    const back = await open(s);
    expect([back.stage() === "STAR", back.line()[0].textContent.includes(title)]).toEqual([false, true]);
    // E continua a um toque.
    back.wait(READ);
    back.tap(back.line()[0]);
    expect(back.stage()).toBe("STAR");
  });

  it("as cinco só saem no segundo toque, e quem chega é um dos que o palco mostrou", async () => {
    const s = rich(300),
      { challengeId, ids, cards } = H.starDme(s)!,
      page = await open(s),
      left = () => page.state().clubCards.filter((c) => ids.includes(c.id)).length;
    page.wait(READ);
    page.tap();
    expect(left()).toBe(5);
    page.wait(READ);
    page.tap();
    expect([left(), page.state().completedSbcs[challengeId]]).toEqual([0, 1]);
    expect(page.stage()).not.toBe("STAR");
    expect(cards.map((c) => c.card.templateId)).toContain(page.state().clubCards.at(-1)!.templateId);
  });

  it("o desafio que está no palco não volta na fila como DME de moedas", async () => {
    const rare = rich(400),
      { challengeId, ids } = H.starDme(rare)!,
      others = U.listSbcs(rare).filter((e) => e.challenge.id !== challengeId),
      // Presas ao clube, as cinco não valem nada no leilão: o mesmo desafio também sairia no lucro. E é o único em aberto.
      s: U.UtState = {
        ...rare, clubCards: rare.clubCards.map((c) => (ids.includes(c.id) ? { ...c, untradeable: true } : c)),
        completedSbcs: Object.fromEntries(others.map((e) => [e.challenge.id, e.challenge.maxCompletions])),
      };
    expect(H.readyDme(s, challengeId)).not.toBeNull();
    const page = await open(s),
      waiting = page.line().length;
    page.wait(5_000);
    expect([page.stage(), page.line().length]).toEqual(["STAR", waiting]);
  });
});

describe("a última visita", () => {
  it("fica neste aparelho, por clube, e um registro torto não derruba a tela", async () => {
    const s = club(71),
      seen = H.lookAround(s);
    noteVisit(s.seed, seen);
    expect(readVisit(s.seed)).toMatchObject(seen);
    expect(readVisit(72)).toBeNull();
    for (const broken of ["", "{", "7", '"ontem"', "[]", '{"club":71}', '{"club":71,"at":1,"week":"2026-W52","fire":"todos"}', JSON.stringify({ ...seen, club: 71, auction: 3 })]) {
      disk.set("rtm-v3-ut-visit", broken);
      expect(readVisit(71), broken).toBeNull();
    }
  });

  it("sair e voltar mostra as mesmas novidades, e a visita de hoje já está anotada", async () => {
    const s = club(73),
      event: U.UtAuctionEvent = { kind: "VENDIDA", listingId: "a", nick: "Zé do Rush", coins: 900 };
    noteVisit(s.seed, H.lookAround(s));
    const later = { ...s, market: { ...s.market, log: [event] } };
    for (let i = 0; i < 2; i++) {
      const page = await open(later);
      expect(page.box.querySelector(".uth-news")!.textContent).toContain("Zé do Rush");
      await page.close();
    }
    expect(readVisit(s.seed)).toMatchObject({ auction: "VENDIDA:a" });
    expect(lastVisit(s.seed)).not.toHaveProperty("auction");
  });
});
