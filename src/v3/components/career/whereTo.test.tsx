// Botão grava, link leva: quem muda de página diz para onde, e a resposta de uma decisão fica na tela em que foi dada.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveTournamentForWeek } from "../../data/tournaments";
import { career, playWeek, quiet } from "../../engine/career/depth/testKit";
import { openDecision } from "../../engine/career/diary";
import * as F from "../../engine/career/fmCareer";
import type { TranslationKey } from "../../i18n";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import { ask, flat } from "../motion/over";
import { OVER } from "../motion/order";
import FmCalendarScreen from "./FmCalendarScreen";
import FmDecisionFocus from "./FmDecisionFocus";
import { clubOf } from "./fmText";

const before = getLocale();
beforeEach(() => {
  setLocale("pt-BR");
  vi.stubGlobal("innerWidth", 1440);
});
afterAll(() => {
  setLocale(before);
  vi.unstubAllGlobals();
});
/** O nome que o menu dá à página, até o "e" de "Elenco e química". */
const named = (page: TranslationKey) => t(page).match(/^\p{L}+?(?=\s|と|与|$)/u)![0].toLowerCase();
const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)].map(([, href, text]) => ({ href, text: text.replace(/<[^>]+>/g, "") }));

describe("quem muda de página diz para onde", () => {
  const s = quiet(career()),
    { fixture } = F.getDayContext(s);

  it("sorteio: um botão grava, e o caminho até o veto é link com o nome da página", () => {
    const drawn = openDecision(s, { kind: "DRAW", tournamentId: getActiveTournamentForWeek(s)!.id, opponentId: fixture!.opponentId }),
      stops = F.getAdvanceStops(drawn),
      stop = stops.find((x) => x.kind === "DRAW")!;
    for (const { code } of LOCALES) {
      setLocale(code);
      const html = renderToStaticMarkup(<FmDecisionFocus s={drawn} set={() => undefined} stops={stops} stop={stop} halted />),
        [veto] = links(html);
      expect([code, html.match(/<button/g)?.length]).toEqual([code, F.getDecisionChoices(drawn, stop.id).length]);
      expect(veto.href).toBe(`#carreira/tatica/${s.selectedMapId}/veto`);
      expect([code, veto.text.toLowerCase()]).toEqual([code, expect.stringContaining(named("career.taticaETreino"))]);
    }
  });

  it("o texto que leva a outra página traz o nome que ela tem no menu, nas doze línguas", () => {
    const TO: [page: TranslationKey, texts: TranslationKey[]][] = [
      ["career.taticaETreino", ["fm.choice.veto", "inbox.prepararNaTatica", "inbox.planejarTreino", "fm.overview.prepareMap", "fm.match.finishVeto", "fm.pre.board"]],
      ["career.elenco", ["fm.overview.vacancy"]],
      ["career.mercado", ["roster.buscarReforco"]],
      ["ut.elencoEQuimica", ["ut.rv.complete"]],
      ["ut.door.pass", ["ut.receipt.passUp"]],
      ["hltv.ranking", ["landing.clubes"]],
    ];
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const [page, texts] of TO)
        for (const key of texts) expect([code, key, t(key).toLowerCase()]).toEqual([code, key, expect.stringContaining(named(page))]);
    }
  });

  it("calendário: a casa da rodada de agora leva ao pré-jogo, com volta, e jogada passa a abrir o resultado", () => {
    const at = (x: F.FmCareerState) => links(renderToStaticMarkup(<FmCalendarScreen s={x} set={() => {}} focusWeek={null} />)),
      go = at(s).filter((a) => a.href.includes("/pre-jogo/") || a.href.startsWith("#carreira/tatica"));
    expect(go).toHaveLength(1);
    expect(go[0].text).toContain(clubOf(s, fixture!.opponentId)!.tag);
    expect(ask(OVER, flat("#carreira/calendario"), go[0].href)).toEqual(flat(go[0].href, { to: "#carreira/calendario", steps: 1 }));
    const played = playWeek(s, true);
    expect(at(played).filter((a) => a.href.includes("/pre-jogo/"))).toEqual([]);
    expect(at(played).some((a) => a.href.includes(played.matchHistory[0].id))).toBe(true);
  });
});
