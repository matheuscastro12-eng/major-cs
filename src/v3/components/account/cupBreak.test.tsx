// A janela entre os campeonatos grátis: quando abre, o que diz em cada idioma e quem nunca a vê.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAccountStore } from "../../../state/account";
import type { Account } from "../../../state/account";
import { useInvite } from "../../../state/invite";
import { takePrice } from "../../../state/price";
import { atEvent, advance, playWeek, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import { deskWith } from "../career/careerDesk.testkit";
import { ManagerSave } from "../career/managerSave";
import Manager from "../CareerFmShell";
import { answer, answered, cupBreak, leftKey } from "./cupBreak";
import CupBreakDialog from "./CupBreakDialog";
import { CHOSEN, stopsAt } from "./gate";
import { useOffer } from "./offer";
import { PLANS } from "./plan";

const gate = vi.hoisted(() => ({ on: true }));
vi.mock("../../../state/paywallGate", () => ({ usePaywallGate: () => gate.on }));
vi.stubGlobal("innerWidth", 1280);

const who = useAccountStore.getInitialState(), offer = useOffer.getInitialState(), invite = useInvite.getInitialState(),
  was = { who: { ...who }, offer: { ...offer }, invite: { ...invite } }, locale = getLocale();
const signed = (paid: boolean) => Object.assign(who, { account: paid ? ({ email: "a@b.c", nick: "a", paid } as Account) : null, ready: true });
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.useFakeTimers({ now: Date.parse("2026-12-28T12:00:00Z"), toFake: ["Date"] });
  setLocale("pt-BR");
  gate.on = true;
  signed(false);
  Object.assign(offer, { up: true });
  takePrice({ priceCents: 3000, promo: { fullCents: 3500, endsAt: "2027-01-04T02:59:59.000Z" } });
});
afterEach(() => { vi.useRealTimers(); Object.assign(who, was.who); Object.assign(offer, was.offer); Object.assign(invite, was.invite); setLocale(locale); });

type Runs = NonNullable<F.FmCareerState["cupRuns"]>;
/** O mais novo vem primeiro, como no save. */
const runs = (n: number, side = 0): Runs => Array.from({ length: n + side }, (_, i) => ({ id: `t1-w${n + side - i}-copa`, season: 1, rows: {}, best: {}, done: true, seen: true, ...(i < side && { side: true }) }) as Runs[number]);

// Uma carreira de verdade, com o balanço do campeonato já lido.
let base = atEvent("ESL Pro League");
const id = F.currentCompetitionId(base)!;
for (let i = 0; i < 8 && !F.cupRunOf(base, id)?.done; i++) base = F.getDayContext(base).fixture && !F.hasPlayedThisWeek(base) ? playWeek(base, false) : quiet(advance(base));
const unread = { ...base, cupRuns: base.cupRuns!.filter((r) => r.id === id) }, read = F.seeCup(unread, id);
let salt = 0;
/** Cada uma é outra carreira: o que foi dispensado numa não vale para a outra. */
const career = (n: number, from = read): F.FmCareerState => ({ ...from, matchSalt: `teste-${salt++}`, cupRuns: [...from.cupRuns!.slice(0, 1), ...runs(12).slice(0, n - 1)] }) as F.FmCareerState;
const save = new ManagerSave({ load: () => null, save: () => "SAVED", clear: () => undefined } as never), desk = deskWith(null);
const hub = (s: F.FmCareerState) => renderToStaticMarkup(<Manager desk={desk} s={s} set={() => undefined} tab="hub" hash="#carreira/hub" save={save} saveStatus="SAVED" />);
const opens = (s: F.FmCareerState) => hub(s).includes("cup-break-acts");

describe("quando ela abre", () => {
  it("depois do 1º, 2º, 3º e 4º campeonato, com quantos restam; no 5º quem fala é a trava", () => {
    const left = [0, 1, 2, 3, 4, 5, 6].map((n) => cupBreak({ season: 1, cupRuns: runs(n) })?.left ?? null);
    expect(left).toEqual([null, 4, 3, 2, 1, null, null]);
    const stops = [1, 2, 3, 4, 5].map((n) => stopsAt(CHOSEN, { mode: "carreira", tab: "hub", manager: { season: 1, cupRuns: runs(n) }, solo: null }));
    expect(stops).toEqual([false, false, false, false, true]);
  });
  it("a copa de domingo não conta, e a segunda temporada já é da trava", () => {
    expect(cupBreak({ season: 1, cupRuns: runs(1, 2) })).toMatchObject({ played: 1, left: 4 });
    expect(cupBreak({ season: 2, cupRuns: runs(2) })).toBeNull();
    expect(cupBreak({ season: 1 })).toBeNull();
  });
  it("na carreira, em cada um dos quatro, com a oferta e a saída; o balanço que ninguém leu vem antes", () => {
    for (const n of [1, 2, 3, 4]) {
      const html = hub(career(n));
      expect(html).toContain(t(n === 4 ? "offer.leftOne" : "offer.leftOther", { n: PLANS.free.cups - n }));
      expect(html).toContain(t("offer.keepFree"));
      expect(html).toMatch(/cup-break[\s\S]*price-was[\s\S]*R\$\s30,00/);
    }
    const waiting = hub(career(1, unread));
    expect(waiting).toContain("arr-body");
    expect(waiting).not.toContain("cup-break-acts");
  });
  it("dispensada, não volta para o mesmo campeonato; o próximo abre de novo, e outra carreira também", () => {
    const s = career(1), next = { ...s, cupRuns: [{ ...s.cupRuns![0], id: "t1-w9-outra" }, ...s.cupRuns!] };
    expect(opens(s)).toBe(true);
    answer(cupBreak(s)!.key);
    expect([opens(s), opens(next), opens({ ...s, matchSalt: "outra" } as F.FmCareerState)]).toEqual([false, true, true]);
    expect(JSON.parse(localStorage.getItem("rtm-v3-entre-campeonatos")!)).toEqual([cupBreak(s)!.key]);
  });
  it("armazenamento bloqueado: dispensar ainda vale nesta visita", () => {
    const no = () => { throw new Error("bloqueado"); };
    vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
    answer("sem-storage");
    expect(answered("sem-storage")).toBe(true);
  });
  it("conta paga, trava desligada, endereço que não vende e temporada ganha de amigo não a veem", () => {
    const s = career(2);
    signed(true);
    expect(opens(s)).toBe(false);
    signed(false);
    gate.on = false;
    expect(opens(s)).toBe(false);
    gate.on = true;
    Object.assign(offer, { up: false });
    expect(opens(s)).toBe(false);
    Object.assign(offer, { up: true });
    Object.assign(invite, { mine: { secret: "x", extraSeasons: 1 } });
    expect(opens(s)).toBe(false);
    Object.assign(invite, was.invite);
    expect(opens(s)).toBe(true);
  });
});

it("o plural de cada idioma, sem chave crua nem lacuna", () => {
  expect([1, 2, 4, 5, 21].map((n) => leftKey("ru", n))).toEqual(["offer.leftOne", "offer.leftFew", "offer.leftFew", "offer.leftOther", "offer.leftOne"]);
  expect([1, 2, 4, 5, 12, 22].map((n) => leftKey("pl", n))).toEqual(["offer.leftOne", "offer.leftFew", "offer.leftFew", "offer.leftOther", "offer.leftOther", "offer.leftFew"]);
  expect([1, 5].map((n) => leftKey("tr", n))).toEqual(["offer.leftOne", "offer.leftOther"]);
  expect([1, 2].map((n) => leftKey("pt-BR", n))).toEqual(["offer.leftOne", "offer.leftOther"]);
  for (const { code } of LOCALES) {
    setLocale(code);
    for (const left of [1, 4]) {
      const html = renderToStaticMarkup(<CupBreakDialog at={{ key: "a", played: PLANS.free.cups - left, left }} club="MIBR" done={() => undefined} />);
      expect([code, html.match(/offer\.\w+|gate\.\w+|account\.\w+|\{\w+\}/)?.[0]]).toEqual([code, undefined]);
      expect(html).toContain(t(leftKey(code, left), { n: left }));
      expect(html).toContain('href="#entrar/criar"');
    }
  }
});
