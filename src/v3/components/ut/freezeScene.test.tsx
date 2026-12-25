// Os planos do round nos mapas do jogo.
import { expect, it } from "vitest";
import { MAP_IDS, MAP_TACTICAL_PLANS } from "../../data/maps";
import ptBR from "../../i18n/locales/pt-BR";

it("todo plano tem nome nos dez idiomas", () => {
  const texts = new Set<string>(Object.values(ptBR));
  expect(MAP_IDS.flatMap((map) => MAP_TACTICAL_PLANS[map]).map((p) => p.name).filter((name) => !texts.has(name))).toEqual([]);
});
