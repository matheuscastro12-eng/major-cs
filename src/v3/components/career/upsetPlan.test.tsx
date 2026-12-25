// Jogo de zebra na tela: por onde ganhar, quanto cada caminho vale e o que ele pede, em dez idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { REAL_CLUBS } from "../../data/realTeams";
import { career, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import FmPreMatchScreen from "./FmPreMatchScreen";
import PrepMoves from "./PrepMoves";
import UpsetPlan from "./UpsetPlan";
import { fmWeek } from "./fmWeek";
import { suggestionFor } from "./overview";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

const noop = () => {};
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
/** O pior colocado que tem um favorito pela frente na primeira semana. */
const underdog = [...REAL_CLUBS].sort((a, b) => b.vrsRank - a.vrsRank).map(({ id }) => quiet(career(id))).find((s) => F.upsetView(s))!;
const show = (s: F.FmCareerState) => renderToStaticMarkup(<UpsetPlan s={s} set={noop} view={F.upsetView(s)!} onVeto={noop} />);

describe("como dá para ganhar", () => {
  it("cada caminho tem o seu número, e o escolhido abre o que falta decidir", () => {
    const view = F.upsetView(underdog)!;
    expect(show(underdog)).not.toContain("<li data-on");
    for (const offer of view.offers) {
      const s = F.chooseUpset(underdog, offer.path),
        now = F.upsetView(s)!,
        html = show(s);
      expect(html.match(/<li data-on/g), offer.path).toHaveLength(1);
      expect(read(html), offer.path).toContain(`${F.upsetSum(now, now.chosen).total} %`);
      expect(html.includes("upset-detail"), offer.path).toBe(true);
    }
  });

  it("nenhum texto fica sem tradução nem sem valor", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const s of [underdog, ...F.UPSET_PATHS.map((path) => F.chooseUpset(underdog, path))]) {
        const html = read(show(s));
        expect([code, s.upsetPlan?.path, html.includes(t("upset.title")), /\{\w+\}|undefined|NaN/.test(html)]).toEqual([code, s.upsetPlan?.path, true, false]);
      }
    }
  });

  it("o porquê da chance de hoje não conta um plano que ninguém ensaiou, e no dia do jogo conta", () => {
    const screen = (s: F.FmCareerState) => {
      const w = fmWeek(s);
      return read(renderToStaticMarkup(<FmPreMatchScreen s={s} set={noop} w={w} fixtureKey={w.context.fixture!.key} onAsk={noop} onVeto={noop} />));
    };
    const monday = F.chooseUpset(underdog, "STAR"),
      ready = F.runWeeklySchedule(F.completeFmVeto(monday));
    expect(screen(monday)).toContain(t("upset.title"));
    expect(screen(monday)).not.toContain(t("chance.PLAN"));
    expect(screen({ ...ready, diary: { ...F.getDiary(ready), day: F.MATCH_DAY } })).toContain(t("chance.PLAN"));
  });

  it("o início do Manager manda montar o plano, e a lista de baixo não repete o que ele já pede", () => {
    const home = F.chooseUpset(underdog, "HOME");
    expect(suggestionFor(underdog, 0)).toBe("UPSET");
    expect(suggestionFor(home, 0)).not.toBe("UPSET");
    const moves = (s: F.FmCareerState) => read(renderToStaticMarkup(<PrepMoves s={s} set={noop} w={fmWeek(s)} onVeto={noop} />));
    expect(moves(underdog)).toContain(t("prep.move.veto"));
    expect(moves(home)).not.toContain(t("prep.move.veto"));
    expect(moves(underdog)).not.toContain(t("prep.move.studyWhy"));
  });
});
