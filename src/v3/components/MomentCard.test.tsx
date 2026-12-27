import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, expect, it } from "vitest";
import { createLiveMatchFromLineups } from "../engine/liveMatch";
import { getLocale, LOCALES, setLocale } from "../i18n";
import type { CallRecord, LiveAsk, LiveMatchState, PlayerRole } from "../types";
import { MomentCard, MomentRecord } from "./MomentCard";

const before = getLocale();
afterAll(() => setLocale(before));
const ROLES: PlayerRole[] = ["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"];
const five = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 80 }));
const m = createLiveMatchFromLineups({ id: "cartao", mapId: "de_mirage", seed: 4, opponent: { id: "x", name: "X", tag: "X" } as LiveMatchState["opponent"], stageLabel: "", userMorale: 70, user: five("u"), rival: five("r"), startRound: 1, board: { drills: { CONTATO: 0 } } } as never);
const ask: LiveAsk = { round: 1, at: 0, until: 2.6, kind: "BEHIND", options: [{ call: "CONTATO", site: "A" }, { call: "CONTATO", site: "B" }], us: 4, them: 5 };

it("o cartão diz a situação, as saídas, quem está lá e quem pode não obedecer, nas dez línguas", () => {
  for (const { code } of LOCALES) {
    setLocale(code);
    const html = renderToStaticMarkup(<MomentCard m={m} ask={ask} onPick={() => {}} />);
    expect([code, html.match(/<button/g)!.length, html.includes("{"), html.includes("moment.")]).toEqual([code, 3, false, false]);
    expect(html).toMatch(/aria-keyshortcuts="1".*aria-keyshortcuts="2".*aria-keyshortcuts="Escape"/);
    expect(html).toContain("u1");
  }
});

it("o relatório lista só o que a pessoa escolheu, com o round fechado", () => {
  setLocale("pt-BR");
  const call = { id: "1-0", round: 1, at: 1, side: "TR", call: "CONTATO", site: "B", decoy: null, planted: false, orders: [], fooled: [], won: true, swing: { kills: 4, deaths: 1 }, saved: null } as unknown as CallRecord;
  const show = (asks: LiveAsk[]) => renderToStaticMarkup(<MomentRecord m={{ ...m, calls: [call], asks }} />);
  expect(show([ask, { ...ask, pick: null }])).toBe("");
  expect(show([{ ...ask, pick: 1, callId: "1-0" }]).replace(/<[^>]+>/g, " ")).toMatch(/1 de 1.*Contato B.*Round ganho.*4 contra 5.*4–\u20601/);
});
