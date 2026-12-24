// A tela do mercado: todo nome tem motivo com texto, a mesa aberta tem prazo e o circuito conta o que fez.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { advance, rich } from "../../../engine/career/depth/testKit";
import MarketPanel from "../MarketPanel";
import { feedText, needText, whyText } from "./marketText";

const s0 = rich(advance(F.createFmCareer("mibr"), 6), 60000);
const html = (s: F.FmCareerState, focusId = "") => renderToStaticMarkup(<MarketPanel s={s} set={() => {}} focusId={focusId} />);
const broken = /\{\w+\}|undefined|NaN|\bmkt\.|\bmesa\./;

describe("a tela do mercado", () => {
  it.each(LOCALES.map((l) => l.code))("motivos, faltas e notícias têm texto em %s", (lang) => {
    const previous = getLocale();
    try {
      setLocale(lang);
      const said = [
        ...F.marketTargets(s0).flatMap((x) => x.interests.map(whyText)),
        ...F.squadNeeds(s0).map(needText),
        ...F.marketFeed(s0, F.absWeek(s0)).map(feedText),
      ];
      expect(said.length).toBeGreaterThan(10);
      expect(said.filter((x) => broken.test(x))).toEqual([]);
    } finally {
      setLocale(previous);
    }
  });

  it("a lista abre em cada fase da temporada, sem texto faltando", () => {
    for (const s of [F.createFmCareer("mibr"), s0, advance(s0, 3)]) expect(html(s).replace(/<[^>]+>/g, " ")).not.toMatch(broken);
  });

  it("com a partida rolando a lista continua na tela e diz o que resolver antes", () => {
    const previous = getLocale();
    try {
      setLocale("pt-BR");
      const busy = { ...s0, liveMatch: {} as F.FmCareerState["liveMatch"] },
        page = html(busy);
      expect(F.marketTargets(busy).every((x) => x.blocker === "PARTIDA")).toBe(true);
      expect(page).toContain(t("mesa.block.PARTIDA"));
      expect(page.match(/data-cell="act"/g)).toHaveLength(12);
      expect(page.match(/<button[^>]*disabled=""[^>]*>Sentar/g)).toHaveLength(12);
      expect(html(s0)).not.toContain(t("mesa.block.PARTIDA"));
    } finally {
      setLocale(previous);
    }
  });

  it("conversa aberta aparece no alto, com o caminho de volta para a mesa", () => {
    const target = F.marketTargets(s0).find((x) => !x.blocker)!,
      s = F.openTable(s0, target.player.id),
      table = F.openTables(s)[0];
    expect(html(s)).toContain(`#carreira/mercado/${table.id}`);
  });

  it("o nome abre frente a frente com quem perderia a vaga, e o time próprio não vira alvo", () => {
    const { player } = F.marketTargets(s0)[0],
      slot = F.slotFor(s0, player),
      page = html(s0, player.id);
    expect(page).toContain(player.nick);
    if (slot) expect(page).toContain(slot.nick);
    expect(page.replace(/<[^>]+>/g, " ")).not.toMatch(broken);
    expect(html(s0, F.getUserClub(s0).players[0].id)).toContain("mkt-table");
  });
});
