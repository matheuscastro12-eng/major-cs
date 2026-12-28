// Escolher o clube: o que a busca acha, o que a lista compara e a ficha, que é a carreira que vai começar.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import { nextMatch } from "../arrival/arrivalText";
import { deskWith } from "../careerDesk.testkit";
import { OWN_CLUB, pickedClub, pickHref } from "../fmRoutes";
import { moneyK } from "../fmWeek";
import { ROLE } from "../roles";
import ClubPicker from "./ClubPicker";
import ClubSheet from "./ClubSheet";
import { blankOrg, DIFFICULTY, findClubs, fold, orgInput, REGION, REGIONS, startsOf } from "./pickText";

const locale = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const html = (page: React.ReactNode) => renderToStaticMarkup(page);
const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const offers = F.clubOffers(),
  home = offers.filter((x) => x.club.region === "BR/SA"),
  middle = offers[Math.floor(offers.length / 2)].club;
const page = (hash = pickHref(false), s: F.FmCareerState | null = null, brazil = hash.startsWith("#carreira/brasil")) => html(<ClubPicker desk={deskWith(s)} s={s} brazil={brazil} hash={hash} />);
const rows = (markup: string) => markup.split('class="pick-row"').slice(1).map((x) => plain(x.split("</label>")[0]).trim());

describe("a busca", () => {
  it("acha o clube pelo nome, pela sigla ou por quem joga nele, sem ligar para acento, caixa e número no lugar de letra", () => {
    expect(["s1mple", "KSCERATO", "Virtus.pro", "São", "1win"].map(fold)).toEqual(["simple", "kscerato", "virtuspro", "sao", "iwin"]);
    for (const { club } of offers) {
      expect(findClubs(offers, club.name.toLowerCase())[0].offer.club.id, club.name).toBe(club.id);
      expect(findClubs(offers, club.tag).map((x) => x.offer.club.id), club.tag).toContain(club.id);
      const [player] = club.players;
      expect(findClubs(offers, fold(player.nick)).filter((x) => x.nick === player.nick || fold(x.offer.club.name).includes(fold(player.nick))).map((x) => x.offer.club.id), player.nick).toContain(club.id);
    }
  });

  it("começa pelo que tem o texto no começo, o clube antes do jogador, e texto que não existe não acha ninguém", () => {
    const text = fold(middle.name).slice(0, 2),
      order = findClubs(offers, text).map(({ offer, nick }) => ((nick ? [nick] : [offer.club.name, offer.club.tag]).some((x) => fold(x).startsWith(text)) ? 0 : 2) + (nick ? 1 : 0));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(findClubs(offers, "zzqx")).toEqual([]);
    expect(findClubs(offers, " . ")).toHaveLength(offers.length);
  });
});

describe("a lista", () => {
  it("em português abre nos clubes daqui, com a região na frente; nos outros idiomas, no circuito todo", () => {
    expect(rows(page())).toHaveLength(home.length);
    expect(plain(page())).toMatch(new RegExp(`${t(REGION["BR/SA"])} ${home.length} .*${t("pick.all")} ${offers.length}`));
    setLocale("en");
    expect(rows(page())).toHaveLength(offers.length);
    expect(new Set(offers.map((x) => x.club.region))).toEqual(new Set(REGIONS));
  });

  it("cada linha compara posição, dificuldade, caixa e meta, e a Jornada Brasil mostra só quem pode fazê-la", () => {
    const shown = rows(page());
    for (const [i, { club, difficulty, goal }] of home.entries()) {
      for (const part of [String(club.vrsRank), club.name, t(DIFFICULTY[difficulty]), moneyK(club.balanceK), t("pick.top", { goal })]) expect(shown[i], part).toContain(part);
    }
    const journey = rows(page(pickHref(true)));
    expect(journey).toHaveLength(home.filter((x) => F.canJourney(x.club)).length);
    for (const { club } of home) expect(journey.some((x) => x.includes(club.name)), club.name).toBe(F.canJourney(club));
  });

  it("o clube do endereço vem marcado e abre a ficha; endereço que não existe só abre a lista", () => {
    expect([pickedClub(pickHref(false, "a/b")), pickedClub(pickHref(true)), pickedClub("#carreira")]).toEqual(["a/b", "", ""]);
    const open = page(pickHref(false, middle.id));
    expect(open).toContain(`data-open="${middle.id}"`);
    expect(open).toContain(`data-travel="escudo-${middle.id}"`);
    const lost = page(pickHref(false, "nao-existe"));
    expect([lost.includes("data-open"), lost.includes(`data-travel="escudo-${home[0].club.id}"`)]).toEqual([false, true]);
  });

  it("a lista já abre com um clube marcado e o comando de começar com o nome dele, sem abrir a ficha no celular", () => {
    for (const hash of [pickHref(false), pickHref(true)]) {
      const markup = page(hash), first = rows(markup)[0], [{ club }] = hash === pickHref(false) ? home : home.filter((x) => F.canJourney(x.club));
      expect(first).toContain(club.name);
      expect(markup.split('class="pick-row"')[1]).toContain('checked=""');
      expect(markup.match(/name="clube" checked=""/g)).toHaveLength(1);
      expect(markup).not.toContain("data-open");
      expect(plain(markup.split('class="arr-foot"')[1])).toContain(t("pick.take", { club: club.name }));
    }
  });

  it("quem não sabe escolher tem três começos: o mais forte da lista, o de meta mais folgada e o clube próprio", () => {
    const starts = (markup: string) => plain(markup.split('class="pick-starts"')[1].split("</div>")[0]);
    for (const list of [offers, home, home.filter((x) => F.canJourney(x.club))]) {
      const [win, learn] = startsOf(list);
      expect(win.offer).toBe(list[0]);
      expect(learn.offer.club.id).not.toBe(win.offer.club.id);
      for (const x of list.slice(1)) expect(learn.offer.room, x.club.name).toBeGreaterThanOrEqual(x.room);
    }
    expect(startsOf(offers)[1].offer.difficulty).toBe("FACIL");
    expect([startsOf([]).length, startsOf(offers.slice(0, 1)).length]).toEqual([0, 1]);
    const [win, learn] = startsOf(home), shown = starts(page());
    for (const part of [t("pick.win"), win.offer.club.name, t("pick.learn"), learn.offer.club.name, t("pick.zero"), t("pick.own")]) expect(shown, part).toContain(part);
  });

  it("quem já tem carreira vê o caminho de volta para ela", () => {
    const s = F.createFmCareer(middle.id);
    expect(plain(page(pickHref(false), s))).toContain(t("pick.keep", { club: middle.name, week: 1 }));
    expect(page()).not.toContain(t("pick.keep", { club: middle.name, week: 1 }));
  });
});

describe("a ficha", () => {
  it("mostra a posição, a meta, o nível, a caixa, a estreia e os cinco da carreira que vai começar", () => {
    for (const { club, goal, difficulty } of [offers[0], offers[Math.floor(offers.length / 2)], offers.at(-1)!]) {
      const s = F.openFirstDay(F.createFmCareer(club.id, { matchSalt: "3" })),
        text = plain(html(<ClubSheet s={s} />)),
        chance = nextMatch(s)!.odds.rivals.find((x) => x.next)!.chance;
      // O que a lista prometeu é o que a carreira pede.
      expect([F.goalRank(s), F.buildFinanceReport(s).balanceK]).toEqual([goal, club.balanceK]);
      for (const part of [club.name, t("pick.place", { rank: club.vrsRank }), t("pick.top", { goal }), t(DIFFICULTY[difficulty]), moneyK(club.balanceK), `${Math.round(chance * 100)}%`, ...club.players.filter((p) => p.isStarter).map((p) => p.nick)]) {
        expect(text, part).toContain(part);
      }
    }
  });

  it("quem já foi embora do clube aparece marcado antes de começar", () => {
    const [player] = middle.players,
      sheet = (reason?: "SAINDO") => plain(html(<ClubSheet s={F.createFmCareer(middle.id, { marketNow: reason ? [{ playerId: player.id, since: "2026-12-09", reason }] : [] })} />));
    expect([sheet().includes(t("chegada.jaSaiu")), sheet("SAINDO").includes(`${player.nick} ${td(ROLE[player.role])} ${player.overall} ${t("chegada.jaSaiu")}`)]).toEqual([false, true]);
  });

  it("a organização da pessoa começa com o que ela preencheu, e a sigla sai do nome", () => {
    const org = { ...blankOrg, name: "Capivara Games", color: "#35b06f" };
    expect(orgInput(org, "x")).toMatchObject({ name: "Capivara Games", tag: "CG", primaryColor: "#35b06f" });
    expect([orgInput({ ...org, tag: "CAP" }, "x").tag, orgInput({ ...org, name: "Capivara" }, "x").tag, orgInput(blankOrg, "Nome").name]).toEqual(["CAP", "CAP", "Nome"]);
    const s = F.createFmCareer("", { customClub: orgInput(org, "x"), careerMode: "BRASIL_MAJOR" }),
      text = plain(html(<ClubSheet s={s} />));
    for (const part of ["Capivara Games", t("pick.place", { rank: F.getUserClub(s).vrsRank }), td(s.brazilMilestones[0].label)]) expect(text).toContain(part);
  });
});

it("nos dez idiomas a lista, a ficha e o formulário saem completos", () => {
  for (const { code } of LOCALES) {
    setLocale(code);
    for (const hash of [pickHref(false), pickHref(true, OWN_CLUB)]) {
      const markup = page(hash), text = plain(markup);
      expect(text, code).not.toMatch(/pick\.|career\.|chegada\.|\{\w+\}|undefined|NaN/);
      expect(text, code).toContain(t("career.escolhaSeuClube"));
      expect(markup.match(/name="swatch"/g)?.length ?? 0, code).toBe(hash.endsWith(OWN_CLUB) ? 8 : 0);
    }
  }
});
