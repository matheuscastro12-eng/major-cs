// Como o rival joga, com o motivo à vista: antes do estudo a tela só mostra a estatística pública; depois, o estilo e o número que o explica.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { career, quiet } from "../../engine/career/depth/testKit";
import { HABIT_OF, HABITS, TEAM_STYLES } from "../../engine/coach";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import { habitText, STYLE_LABEL, styleWhy } from "../coachText";
import FmGamePlan from "./FmGamePlan";
import { fmWeek } from "./fmWeek";
import RivalStudy from "./RivalStudy";

const noop = () => {};
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

const base = quiet(career("mibr"));
const w = fmWeek(base);
const against = (rival: F.FmCareerState["clubs"][number]) => ({ s: { ...base, nextOpponentId: rival.id } as F.FmCareerState, w: { ...w, opponent: rival }, rival, ...F.rivalStyle(rival) });
type Case = ReturnType<typeof against>;
const all = base.clubs.filter((c) => c.id !== base.userClubId).map(against);
/** Um rival de cada estilo com estatística pública, e um de cada estilo sem. */
const withStats = TEAM_STYLES.map((style) => all.find((x) => x.style === style && x.numbers)!);
const onSheet = TEAM_STYLES.map((style) => all.find((x) => x.style === style && !x.numbers)!);
/** O painel sem os botões: o que ele conta sobre eles. */
const panel = ({ s, w: week }: Case, state = s) => renderToStaticMarkup(<FmGamePlan s={state} set={noop} w={week} />);
const about = (html: string) => read(html.slice(0, html.indexOf("<fieldset")));
const studied = ({ s }: Case) => F.studyRival(s);

describe("o ritmo antes da partida", () => {
  it("sem estudo mostra os três números ao lado do normal, e não diz o estilo nem quanto cada ritmo rende", () => {
    for (const x of withStats) {
      const html = panel(x), text = about(html);
      expect(text).toContain(t("fm.pre.rivalPublic"));
      for (const h of HABITS) expect(text, `${x.rival.id} ${h}`).toContain(`${habitText(h, x.numbers![h].value)} ${t("coach.habit.usual", { n: habitText(h, x.numbers![h].usual) })}`);
      expect(text).not.toContain(t("fm.pre.rivalStyle", { tag: x.rival.tag, style: t(STYLE_LABEL[x.style]) }));
      expect(html).not.toMatch(/data-tells|data-edge/);
    }
  });

  it("com estudo diz o estilo e marca o número que o explica; contra o padrão não marca nenhum", () => {
    for (const x of withStats) {
      const html = panel(x, studied(x)), marked = html.match(/data-tells="true"><dt>[^<]+/g) ?? [], habit = HABIT_OF[x.style];
      expect(about(html)).toContain(t("fm.pre.rivalStyle", { tag: x.rival.tag, style: t(STYLE_LABEL[x.style]) }));
      expect(marked.map((m) => m.split("<dt>")[1])).toEqual(habit ? [t(`coach.habit.${habit}`)] : []);
      expect(/data-edge="good"/.test(html)).toBe(x.style !== "PADRAO");
    }
  });

  it("time sem estatística que baste não ganha número: o motivo sai em palavras", () => {
    for (const x of onSheet) {
      for (const html of [panel(x), panel(x, studied(x))]) {
        expect(html).not.toContain("rival-habits");
        expect(about(html)).toContain(styleWhy(x));
        expect(styleWhy(x)).not.toMatch(/\d/);
      }
    }
  });

  it("a sala de demos dá o mesmo motivo que o painel do jogo", () => {
    for (const x of [...withStats, ...onSheet]) expect(read(renderToStaticMarkup(<RivalStudy s={studied(x)} set={noop} />)), x.rival.id).toContain(styleWhy(x));
  });

  it("em dez idiomas nada fica por preencher", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const x of [...withStats, ...onSheet]) for (const s of [x.s, studied(x)]) expect(read(panel(x, s)), `${code} ${x.rival.id}`).not.toMatch(/\{\w+\}|undefined|NaN/);
    }
  });
});
