// As telas do treino, desenhadas com carreira de verdade nos dez idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAP_IDS } from "../../../data/maps";
import { career, patch, starters } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale } from "../../../i18n";
import { loadScrimText } from "../../../i18n/scrims";
import { boardOf } from "../plays/ways";
import { dotsOf } from "./scrimBoard";
import Scrims from "./Scrims";
import { staffLine } from "./scrimText";

const show = (s: F.FmCareerState, sub = "") => renderToStaticMarkup(<Scrims s={s} set={() => {}} sub={sub} />);
const HOLE = /\{\w+\}|undefined|NaN|\[object|career\.treinos/;

/** Quinta-feira do time com um treino marcado para o dia. */
function onTheDay(): { s: F.FmCareerState; day: number } {
  const start = career();
  let s: F.FmCareerState = patch(start, { scrimRoom: { ...F.getRoom(start), trust: 100 } });
  for (const offer of F.openOffers(s, F.ownTier(s))) {
    const taken = F.takeOffer(s, offer.id, offer.maps![0], { aim: "RETAKE", open: true });
    s = taken.state;
    if (taken.booked) return { s: { ...s, diary: { ...F.getDiary(s), day: offer.on as 0 } }, day: offer.on! };
  }
  throw new Error("ninguém topou");
}
const before = getLocale();
const locales = LOCALES.map((l) => l.code);
beforeAll(async () => void (await Promise.all(locales.map(loadScrimText))));
afterAll(() => setLocale(before));

describe("telas do treino", () => {
  it("o grupo, o treino de hoje e o relatório aparecem inteiros nos dez idiomas", () => {
    const { s, day } = onTheDay(),
      called = F.callScrim(s, day, { after: 6, kind: "STOP" }),
      done = F.trainToday(called),
      [r] = F.getDepth(done).scrims;
    for (const locale of locales) {
      setLocale(locale);
      for (const [name, html] of [["grupo", show(s)], ["ao vivo", show(called, "hoje")], ["relatório", show(done, r.id)]]) {
        expect(html.length, `${locale} ${name}`).toBeGreaterThan(1500);
        expect(html.match(HOLE)?.[0], `${locale} ${name}`).toBeUndefined();
      }
    }
    setLocale("pt-BR");
    const report = show(done, r.id);
    for (const line of r.report!.lines) expect(report).toContain(line.nick);
    expect(report).toContain(`<strong>${r.roundsUser}</strong>`);
    // Quem interveio e voltou retoma do round em que parou.
    expect(show(called, "hoje").match(/data-won/g)).toHaveLength(6);
    expect(show(done, "hoje")).toContain("Voltar ao grupo");
  });

  it("nos sete mapas, os dez pontos ficam dentro do radar e quem caiu some", () => {
    const five = starters(career()),
      them = five.map((p) => ({ ...p, id: `r-${p.id}` })),
      { sim } = { sim: F.simulateScrim({ seed: "radar", us: five, them, setup: { aim: "BOOK", open: true, hour: 20 }, book: { TR: [], CT: [] }, attackA: 0.5 }) };
    for (const map of MAP_IDS) {
      const board = boardOf(map);
      for (const round of sim.rounds) {
        const dots = dotsOf(map, round, five, them);
        expect(dots).toHaveLength(10);
        expect(dots.filter((d) => d.out).length).toBe(round.kills.length);
        for (const p of dots.flatMap((d) => d.at)) expect([map, p.x >= board.x && p.x <= board.x + board.w && p.y >= board.y && p.y <= board.y + board.h]).toEqual([map, true]);
      }
    }
  });

  it("a comissão fala sobre o que aconteceu, sem número sobrando", async () => {
    const x = await loadScrimText("pt-BR"),
      { s, day } = onTheDay(),
      { rounds } = F.scrimOf(s, day)!.sim,
      said = Array.from({ length: 25 }, (_, n) => staffLine(x, rounds.slice(0, n), []).text);
    for (const line of said) expect(line).not.toMatch(HOLE);
    expect(new Set(said).size).toBeGreaterThan(5);
  });
});
