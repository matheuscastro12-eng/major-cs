// A carta com história: a frente, o verso e o recibo da partida contam a mesma coisa em todo idioma.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as U from "../../engine/ut/utEngine";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import MarketPanel from "./MarketCosmeticsPanel";
import OwnCard, { CardBack } from "./OwnCard";
import SquadPanel from "./SquadPanel";
import UtReceipt from "./UtReceipt";

const s = U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 5 });
const [star, mate] = U.getActiveSquad(s);
const target = (id: U.UtSealId) => U.UT_SEALS.find((x) => x.id === id)!.target;
const log: U.UtCardLog = {
  games: target("VETERAN") + 3, kills: 1287, clutches: 2, mvps: 1, last: { games: 1, kills: 21, clutches: 1, mvps: 0 },
  best: { kills: 31, rival: "Sem Kit", mapId: "de_mirage", score: [13, 7] }, mates: { [mate.playerId]: 12 },
};
const own = { ...star, log };
const html = (node: ReactNode) => renderToStaticMarkup(node).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
const text = (node: ReactNode) => html(node).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("carta com história", () => {
  it("a frente mostra o selo, o gasto e os abates; carta que não jogou é só a carta", () => {
    const front = html(<OwnCard c={own} />);
    expect(front).toContain(`aria-label="${t("ut.log.seals", { list: t("ut.log.VETERAN") })}"`);
    expect(front).toContain("ut-wear");
    expect(front).toContain("1,287");
    expect(front).toContain(`aria-label="${t("ut.log.turn", { nick: star.nick })}"`);
    const fresh = html(<OwnCard c={{ ...star, log: { ...log, games: 3 } }} />);
    expect(fresh).not.toContain("ut-wear");
    expect(fresh).not.toContain("ut-seals");
    expect(html(<OwnCard c={star} />)).not.toContain("<button");
  });

  it.each(LOCALES.map((l) => l.code))("em %s, o verso diz o que falta para cada selo, o recorde e a parceria", async (lang) => {
    const previous = getLocale();
    await setLocale(lang);
    const back = text(<CardBack c={own} log={log} />);
    await setLocale(previous);
    for (const part of [star.nick, `2/${target("CLUTCH")}`, `1/${target("MVP")}`, "31", "Mirage", "13–7 Sem Kit", mate.nick]) expect(back).toContain(part);
    // Selo ganho mostra o total, sem alvo.
    expect(back).not.toContain(`/${target("VETERAN")}`);
    expect(back).not.toMatch(/\{\w+\}|undefined|NaN|\but\./);
  });

  it("no elenco viram a titular e a reserva que já jogaram; no mercado, a carta de outro clube também", () => {
    const [bench] = s.clubCards.filter((c) => s.activeSquad[c.role] !== c.id);
    const club = { ...s, clubCards: s.clubCards.map((c) => (c === star || c === bench ? { ...c, log } : c)) };
    expect(html(<SquadPanel s={club} run={() => {}} />).split("ut-turn")).toHaveLength(3);
    const known = s.market.listings.filter((l) => l.card.log).length;
    expect(known).toBeGreaterThan(0);
    expect(html(<MarketPanel s={s} run={() => {}} />).split("ut-turn")).toHaveLength(known + 1);
  });
});

describe("o recibo da partida", () => {
  /** A partida que deu à estrela mais uma partida, 24 abates e um clutch. */
  const receipt = (was: Partial<U.UtCardLog>) => {
    const old: U.UtCardLog = { ...log, games: 3, clutches: 0, mvps: 0, ...was };
    const now: U.UtCardLog = { ...old, games: old.games + 1, kills: old.kills + 24, clutches: old.clutches + 1, best: { ...old.best!, kills: Math.max(24, old.best!.kills) } };
    const having = (x: U.UtCardLog): U.UtState => ({ ...s, clubCards: s.clubCards.map((c) => (c === star ? { ...c, log: x } : c)) });
    const record: U.UtMatchRecord = {
      id: "rv-1", mode: "RIVALS", result: "V", opponentName: "Sem Kit", scoreUser: 13, scoreOpponent: 7, mapId: "de_mirage", coins: 0, points: 0, eloDelta: 0, forfeit: false,
    };
    return text(<UtReceipt before={having(old)} result={{ state: having(now), ok: true, message: "", record, upgrades: [], moment: null }} close={() => {}} />);
  };

  it.each(LOCALES.map((l) => l.code))("em %s, conta o selo que saiu; sem ele, o recorde; sem recorde, o selo mais perto", async (lang) => {
    const previous = getLocale();
    await setLocale(lang);
    const said = [receipt({ clutches: target("CLUTCH") - 1 }), receipt({ games: 8, best: { ...log.best!, kills: 19 } }), receipt({ clutches: target("CLUTCH") - 2 })];
    const heads = [t("ut.log.new"), t("ut.log.record"), t("ut.log.next")];
    const points = t("ut.casa.star.adds", { points: "" }).trim();
    await setLocale(previous);
    said.forEach((page, i) => {
      expect(heads.map((h) => page.includes(h))).toEqual(heads.map((_, k) => k === i));
      expect(page).toContain(star.nick);
      expect(page).not.toMatch(/\{\w+\}|undefined|NaN|\but\./);
    });
    expect(said[0]).toContain(points);
    expect(said[1]).toContain("+5");
    expect(said[2]).toContain(`${target("CLUTCH") - 1}/${target("CLUTCH")}`);
  });
});
