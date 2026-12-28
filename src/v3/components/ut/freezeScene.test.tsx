// O começo do round do PvP: o duelo no singular, no plural e no empate, e o plano com nome no idioma de quem joga.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAP_IDS, MAP_TACTICAL_PLANS } from "../../data/maps";
import { LOCALES, setLocale } from "../../i18n";
import ptBR from "../../i18n/locales/pt-BR";
import { mount, tinyDom } from "../tinyDom.testkit";
import FreezeScene from "./FreezeScene";

const [you, opponent] = MAP_TACTICAL_PLANS.de_mirage;
const none = () => {};
/** A frase do round passado, com o duelo valendo `pp`. */
async function duelLine(pp: number): Promise<string> {
  const duel = { round: 1, won: true, plan: { you: you.id, opponent: opponent.id, pp: pp - 4 }, style: { you: "LENTO", opponent: "AGRESSIVO", pp: 4 } } as const,
    page = await mount(
      <FreezeScene
        freeze={{ type: "FREEZE_START", round: 2, mapId: "de_mirage", side: "TR", secondsLeft: 10, scoreYou: 1, scoreOpponent: 0, rivalStyle: "AGRESSIVO", duel }}
        sec={10} style="PADRAO" plan="" sent={null} onStyle={none} onPlan={none} onBuy={none}
      />,
    ),
    line = document.body.querySelectorAll(".call-head p")[1].textContent!;
  await page.close();
  return line;
}

beforeEach(() => void tinyDom());
afterEach(async () => {
  vi.unstubAllGlobals();
  await setLocale("pt-BR");
});

describe("começo do round no PvP", () => {
  it("o duelo de planos conta em ponto, pontos ou empate", async () => {
    await setLocale("pt-BR");
    expect(await duelLine(0)).toContain("O duelo de planos ficou empatado.");
    expect(await duelLine(1)).toContain("+1 ponto para vocês.");
    expect(await duelLine(-1)).toContain("−1 ponto para vocês.");
    expect(await duelLine(2)).toContain("+2 pontos para vocês.");
  });

  it.each(LOCALES.map((l) => l.code))("em %s, um ponto só vai no singular onde o idioma tem singular", async (lang) => {
    await setLocale(lang);
    const [lost, even, one, two] = [await duelLine(-1), await duelLine(0), await duelLine(1), await duelLine(2)];
    expect(one.replace("+1", "+2") === two).toBe(["ru", "zh-CN", "ja", "kk", "pl", "tr"].includes(lang));
    expect(lost.replace("−1", "+1")).toBe(one);
    expect(even).not.toMatch(/[\d{}]/);
  });

  it("todo plano tem nome nos dez idiomas", () => {
    const texts = new Set<string>(Object.values(ptBR));
    expect(MAP_IDS.flatMap((map) => MAP_TACTICAL_PLANS[map]).map((p) => p.name).filter((name) => !texts.has(name))).toEqual([]);
  });
});
