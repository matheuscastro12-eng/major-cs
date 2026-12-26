// A tela da sede: o preço e a consequência antes do clique, o motivo quando não dá, e o caminho até ela.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, atDesk, career, rich } from "../../../engine/career/depth/testKit";
import { getCalendarWeek, SEASON_CALENDAR } from "../../../data/tournaments";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import { deedGroups, letterText } from "../story/storyText";
import { storyText } from "../../portal/tale";
import FmCalendarScreen from "../FmCalendarScreen";
import Bootcamp from "../plays/Bootcamp";
import BaseScreen from "./BaseScreen";
import { baseHref, money } from "./baseText";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => { setLocale(before); vi.unstubAllGlobals(); });

const set = () => {};
const plain = (page: React.ReactNode) => renderToStaticMarkup(page).replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const start = atDesk(career("mibr")),
  signed = F.requestMove(start, "cologne"),
  there = (() => { let s = signed; while (F.baseOf(s).move) s = advance(s); return s; })();
const page = (s: F.FmCareerState, place = "cologne") => plain(<BaseScreen s={s} set={set} place={place} />);
const said = (text: string) => text.replace(/\s+/g, " ");

describe("antes de assinar", () => {
  const plan = F.movePlan(start, "cologne");
  let text = "";
  beforeEach(() => { text = page(start); });
  it("mostra o preço, a chegada e a vida de lá com os números do motor", () => {
    for (const x of [money(plan.costK), money(plan.there.rentK), money(plan.there.netK[0]), money(plan.there.netK[1]), t("sede.wait", { weeks: plan.weeks })]) expect(text).toContain(said(x));
    for (const x of [...plan.gains, ...plan.losses]) expect(text).toContain(x.name);
    for (const m of plan.movers) expect(text).toContain(m.nick);
    expect(text).toContain(t("sede.refuses"));
  });
  it("responde se dá para voltar, quanto custa, a vaga, quem não quer ir, a base e o bootcamp", () => {
    for (const key of ["back", "spot", "refuse", "base", "camp"] as const) expect(text).toContain(t(`sede.ask.${key}`));
    expect(text).toContain(said(money(F.moveCostK(start, "HOME"))));
  });
  it("sem dinheiro, diz quanto falta; em viagem, quando chega", () => {
    const poor = rich(start, 10);
    expect(page(poor)).toContain(said(t("sede.block.CAIXA", { k: money(plan.costK - 10) })));
    expect(page(signed, "malta")).toContain(t("sede.block.VIAGEM", { week: F.baseOf(signed).move!.arrives }));
  });
  it("morando fora, a primeira opção é voltar", () => {
    expect(F.placesFor(there)[0]).toBe("HOME");
    expect(page(there, "")).toContain(t("sede.why.HOME"));
    expect(plain(<Bootcamp s={there} set={set} />)).toContain(t("tactics.bootcampMorando"));
  });
});

it("no calendário, o evento de outra região diz para quem é e leva à mudança", () => {
  const { week } = SEASON_CALENDAR.find((w) => w.week > start.week && getCalendarWeek(w.week).tournaments.some((e) => e.regions.includes("EU") && !e.regions.includes("BR/SA")))!;
  const html = renderToStaticMarkup(<FmCalendarScreen s={start} set={set} focusWeek={week} />);
  expect(html).toContain("Europa");
  expect(html).toContain(`href="${baseHref("budapest")}"`);
});

describe("nos dez idiomas", () => {
  it.each(LOCALES.map((l) => l.code))("%s não deixa buraco nem português", async (code) => {
    const pt = page(start);
    await setLocale(code);
    const texts = [page(start), page(signed), page(there), page(there, "austin")];
    for (const x of texts) expect(x).not.toMatch(/[{}]|undefined|NaN|sede\./);
    if (!code.startsWith("pt")) {
      expect(texts[0]).not.toBe(pt);
      const mails = [...there.inbox, ...signed.inbox].filter((m) => /Chegamos|sinto em casa/.test(m.subject));
      expect(mails.length).toBeGreaterThan(0);
      for (const m of mails) for (const x of [m.subject, m.body]) expect(td(x), x).not.toBe(x);
      for (const l of there.finances.ledger.filter((x) => x.category === "SEDE")) expect(td(l.label), l.label).not.toBe(l.label);
      const post = signed.immersion.phone.posts[0].body;
      expect(td(post)).not.toBe(post);
    }
    const letter = signed.inbox.find((m) => m.story?.kind === "MUDANCA")!;
    const [option] = F.storyOptions(signed, letter);
    for (const x of [letterText(letter.story!), ...deedGroups(option.choice.deeds, { SELF: "Zé" }).flatMap((g) => g.lines), ...there.hltv.articles.filter((a) => a.tale?.code.startsWith("SEDE")).flatMap((a) => Object.values(storyText(a)).flat())])
      expect(x).toMatch(/^[^{}]+$/);
  });
});
