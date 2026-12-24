// A organização própria: o cartão mostrado enquanto se preenche é o clube com que a carreira começa.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { createFmCareer } from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import OwnOrg, { ClubCard } from "./OwnOrg";
import { createCustomClub } from "../../data/realTeams";

const before = getLocale();
afterAll(() => setLocale(before));
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");

describe("organização própria", () => {
  it.each([true, false])("começa com o que o cartão mostrou (jornada no Brasil: %s)", (brazil) => {
    const shown = createCustomClub("Capivara Games", "CAP", "BR/SA", { primary: "#35b06f", secondary: "#12151c" }, brazil);
    const s = createFmCareer("", {
      careerMode: brazil ? "BRASIL_MAJOR" : "GLOBAL",
      customClub: { name: "Capivara Games", tag: "CAP", region: "BR/SA", primaryColor: "#35b06f", secondaryColor: "#12151c" },
    });
    const club = s.clubs.find((c) => c.id === s.userClubId)!;
    const lineup = (c: typeof club) => c.players.filter((p) => p.isStarter).map((p) => p.nick);
    expect(lineup(club)).toEqual(lineup(shown));
    expect(club).toMatchObject({ name: shown.name, tag: shown.tag, vrsRank: shown.vrsRank, balanceK: shown.balanceK, boardExpectation: shown.boardExpectation });
    setLocale("pt-BR");
    const card = read(renderToStaticMarkup(<ClubCard club={club} />));
    expect(card).toBe(read(renderToStaticMarkup(<ClubCard club={shown} />)));
    for (const nick of lineup(club)) expect(card).toContain(nick);
  });

  it("nos dez idiomas o formulário pede nome, sigla e cor", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const html = renderToStaticMarkup(<OwnOrg brazil onCreate={() => {}} />);
      const text = read(html);
      for (const key of ["career.org.name", "career.org.tag", "career.org.color", "career.org.start", "career.criarOrg"] as const) expect(text, `${code} ${key}`).toContain(t(key));
      expect(html.match(/name="swatch"/g)).toHaveLength(8);
    }
  });
});
