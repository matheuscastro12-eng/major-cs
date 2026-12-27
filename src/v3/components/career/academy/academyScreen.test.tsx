// A aba do academy nos dez idiomas, o endereço dela e os textos que o motor manda.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, expect, it, vi } from "vitest";
import { advance, atDesk, career, quiet, ranked } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import { itemMissing, parseFmHash } from "../fmRoutes";
import { pageName } from "../pageName";
import RosterScreen from "../../RosterScreen";
import AcademyScreen from "./AcademyScreen";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
afterAll(() => setLocale(before));
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

/** Um ano mexendo em tudo: propostas, compra, promoção e pedidos. */
let s = quiet(career(ranked(30)));
const said = new Set<string>();
for (let i = 0; i < 52 && !s.fired; i++) {
  for (const p of F.atAcademy(s)) if (!F.academyDesk(s).listed.includes(p.id)) s = F.toggleListed(s, p.id);
  s = quiet(advance(s));
  for (const n of s.news) if (/academ|revelação/i.test(n.title + n.body)) [n.title, n.body].forEach((x) => said.add(x));
  for (const m of s.inbox) if (m.link === "ACADEMY") [m.subject, ...m.body.split(/(?<=\.) (?=[A-ZÀ-Ú])/), ...m.choices.map((c) => c.label), m.answerSummary ?? ""].filter(Boolean).forEach((x) => said.add(x));
  const [offer] = F.academyDesk(s).offers;
  if (offer && !F.offerBlocker(s, offer.id) && i > 20) s = F.acceptKidOffer(s, offer.id);
  for (const l of s.finances.ledger) if (/academy/i.test(l.label)) said.add(l.label);
}

it("a aba tem endereço, nome e menu", () => {
  const route = parseFmHash("#carreira/academy");
  expect([route.page, route.broken, itemMissing(s, route)]).toEqual(["academy", false, false]);
  setLocale("pt-BR");
  expect(pageName(s, "#carreira/academy")).toBe("Academy");
});

it("o elenco leva ao academy em vez de repetir os garotos", () => {
  setLocale("pt-BR");
  const page = renderToStaticMarkup(<RosterScreen s={s} set={() => {}} />);
  expect(page).toContain('href="#carreira/academy"');
  for (const p of s.academy) expect(page).not.toContain(`data-row="${p.id}"`);
});

it.each(LOCALES.map((l) => l.code))("em %s, a tela sai inteira", (code) => {
  setLocale(code);
  for (const state of [atDesk(career(ranked(30))), s]) {
    const page = read(renderToStaticMarkup(<AcademyScreen s={state} set={() => {}} />));
    expect(page).toContain(t("academy.invest"));
    expect(page).toContain(t("academy.hunt"));
    expect(page).not.toMatch(/\{\w+\}|undefined|NaN|academy\.\w+\.|\bacademy\.[a-z]/);
  }
});

it.each(LOCALES.filter((l) => !l.code.startsWith("pt")).map((l) => l.code))("em %s, nada do que o academy conta fica em português", (code) => {
  expect(said.size).toBeGreaterThan(15);
  setLocale(code);
  const same = code === "es" ? [/^Vender$/, /^Academy: /] : [/^Academy: /];
  expect([...said].filter((x) => td(x) === x && !same.some((r) => r.test(x)))).toEqual([]);
});
