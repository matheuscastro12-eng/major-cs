// A cerimônia do pack: o que ela promete de cada carta, em pontos, é o que a troca faz com a chance do próximo jogo.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createUtCard } from "../../engine/ut/cards";
import * as U from "../../engine/ut/utEngine";
import { formatPercent, t } from "../../i18n";
import { signed } from "./adapters";
import { RevealStage } from "./UtParts";

const WEDNESDAY = Date.UTC(2026, 11, 23, 16);
beforeEach(() => void vi.useFakeTimers({ now: WEDNESDAY, toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const show = (s: U.UtState, cards: U.UtCard[]) => text(renderToStaticMarkup(<RevealStage title="Pack Bronze" cards={cards} s={s} run={() => {}} onClose={() => {}} />));
const born = (seed: number) => U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed });

it("cada carta diz o que soma, e escalar leva a chance do cabeçalho junto", () => {
  let better = 0,
    benched = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { state: s, cards } = U.openUtPack(born(seed), "BRONZE"),
      { rival } = U.rivalsFixture(s),
      chance = (state: U.UtState) => U.utChance(U.clubFixture(state, rival))!,
      before = show(s, cards);
    expect(before, `clube ${seed}`).toContain(t("ut.stage.chance", { rival: rival.name }));
    expect(before).toContain(formatPercent(Math.round(chance(s) * 100) / 100));
    for (const c of cards) {
      const next = U.setSquadCard(s, c.role, c.id),
        worth = next.ok && U.cardPoints(s, c);
      if (!worth) continue;
      const points = Math.round(worth.points * 10) / 10,
        plays = (x: U.UtCard) => U.weekOverall(x, U.weekOf(WEDNESDAY)),
        out = `${worth.out!.nick} (${plays(worth.out!)})`;
      if (points <= 0) {
        benched++;
        expect(before).toContain(t(points < 0 && plays(c) > plays(worth.out!) ? "ut.stage.chem" : "ut.stage.bench", { points: signed(points), nick: out }));
        continue;
      }
      better++;
      expect(before).toContain(t("ut.card.swap", { points: signed(points), nick: out }));
      expect(chance(next.state)).toBeGreaterThan(chance(s));
      expect(show(next.state, cards)).toContain(formatPercent(Math.round(chance(next.state) * 100) / 100));
    }
  }
  // Os dois lados aparecem na amostra.
  expect(Math.min(better, benched)).toBeGreaterThan(3);
});

it("quem saiu do pack Em Chamas mostra o bônus que os pontos dele contam", () => {
  const club = born(5),
    { playerId } = U.teamOfTheWeek(U.weekOf(WEDNESDAY))[0],
    hot = createUtCard(U.getUtTemplate(`base-${playerId}`)!, 1, "quente"),
    s = { ...club, clubCards: [...club.clubCards, hot] },
    flame = t("ut.emChamas", { fireBoost: U.FIRE_BOOST });
  expect(show(s, [hot])).toContain(flame);
  expect(show(s, [hot])).toContain(String(hot.overall + U.FIRE_BOOST));
  vi.setSystemTime(WEDNESDAY + 7 * 86_400_000);
  expect(show(s, [hot])).not.toContain(flame);
});
