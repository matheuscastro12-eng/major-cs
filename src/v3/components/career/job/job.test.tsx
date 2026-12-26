// A demissão na tela: ela toma o lugar do jogo, mostra o que acabou e leva cada convite até a análise do elenco.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { REAL_CLUBS } from "../../../data/realTeams";
import { advanceBoardWeek } from "../../../engine/career/board";
import { advance, career, quiet } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import Manager from "../../CareerFmShell";
import ClubShirt from "../../ClubShirt";
import { shirtInk } from "../../jersey";
import BoardFinancePanel from "../BoardFinancePanel";
import { arrivalHref, fmHref, jobHref, jobStepOf, stopHref } from "../fmRoutes";
import { ManagerSave } from "../managerSave";

vi.stubGlobal("innerWidth", 1280);
const locale = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const set = () => undefined;
const plain = (markup: string) => markup.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const save = new ManagerSave({ load: () => null, save: () => "SAVED", clear: () => undefined } as never);
const at = (s: F.FmCareerState, hash: string) => renderToStaticMarkup(<Manager s={s} set={set} tab={hash.split("/")[1]} hash={hash} save={save} saveStatus="SAVED" />);

const played = advance(quiet(career(REAL_CLUBS.find((c) => c.vrsRank === 60)!.id)), 3),
  now = F.absWeek(played),
  s = advanceBoardWeek({
    ...played, matchHistory: Array.from({ length: 4 }, (_, i) => ({ ...played.matchHistory[0], id: `d${i}`, season: 1, week: played.week, result: "D" as const })),
    boardroom: { ...played.boardroom, ultimatum: { startedAbsWeek: now, deadlineAbsWeek: now - 1, winsNeeded: 2, wins: 1, job: true } },
  }),
  offers = F.jobOffers(s);

describe("a demissão", () => {
  it("toma o lugar de qualquer página do Manager, e a parada leva a ela", () => {
    for (const hash of [fmHref("hub"), fmHref("elenco"), fmHref("mercado"), arrivalHref("clube"), jobHref("fim")]) expect(plain(at(s, hash))).toContain("Eram 2 vitórias no prazo, e vieram 1.");
    expect(stopHref(s, F.getAdvanceStops(s)[0])).toBe(jobHref("fim"));
    expect(at(s, "#carreira/novo")).toContain(t("career.escolhaSeuClube"));
    expect([jobStepOf(jobHref("propostas", "a b")), jobStepOf(fmHref("hub"))]).toEqual([{ step: "propostas", clubId: "a b" }, { step: "fim", clubId: "" }]);
  });

  it("cada convite diz por que veio, e o comando assume o clube marcado", () => {
    const page = at(s, jobHref("propostas", offers[1].club.id)), text = plain(page);
    for (const { club, why, fact } of offers) expect([text.includes(club.name), text.includes(t(`job.why.${why}`, { fact, club: F.getUserClub(s).name }))]).toEqual([true, true]);
    expect(text).toContain(t("pick.take", { club: offers[1].club.name }));
    // Endereço de clube que não ligou cai no primeiro convite.
    expect(plain(at(s, jobHref("propostas", "furia")))).toContain(t("pick.take", { club: offers[0].club.name }));
  });

  it("no clube novo a análise do elenco abre, e a diretoria lista por onde ele passou", () => {
    const next = F.takeJob(s, offers[0].club.id);
    expect(plain(at(next, fmHref("hub")))).toContain(t("chegada.verElenco"));
    expect(plain(renderToStaticMarkup(<BoardFinancePanel s={next} set={set} />))).toContain(t("job.past"));
    expect(renderToStaticMarkup(<BoardFinancePanel s={played} set={set} />)).not.toContain(t("job.past"));
  });

  it("fala os dez idiomas, também nas cartas e nas notícias que o motor escreve", () => {
    const next = F.takeJob(s, offers[0].club.id), told = advanceBoardWeek({ ...played, board: { ...played.board, confidence: 5 } }),
      longer = advanceBoardWeek({ ...told, matchHistory: [], week: told.boardroom.ultimatum!.deadlineAbsWeek + 1 }),
      late = F.takeJob({ ...s, week: 20 }, F.jobOffers({ ...s, week: 20 })[0].club.id),
      said = [told.inbox[0].body, longer.inbox[0].subject, longer.inbox[0].body, late.board.expectation, s.hltv.articles[0].headline, s.hltv.articles[0].lead, next.hltv.articles[0].headline, next.hltv.articles[0].lead,
        `${F.getUserClub(s).name} demitiu o técnico que hoje está em ${offers[0].club.name}.`];
    expect(late.board.expectation).toContain("em duas temporadas");
    for (const { code } of LOCALES) {
      if (code.startsWith("pt")) continue;
      setLocale(code);
      for (const line of said) expect([code, line, td(line) === line]).toEqual([code, line, false]);
      expect([code, plain(at(s, jobHref("fim"))).includes(t("job.headline"))]).toEqual([code, true]);
    }
  });
});

describe("a camisa do clube novo", () => {
  it("leva o nick e aparece sobre a cor de cada clube", () => {
    const [club] = REAL_CLUBS;
    expect(renderToStaticMarkup(<ClubShirt nick="kscerato" club={club} label="camisa" />)).toContain(">kscerato</text>");
    expect([shirtInk("#ffffff"), shirtInk("#000"), shirtInk("#ffd400"), shirtInk("#12151c")]).toEqual(["#0b0e13", "#ffffff", "#0b0e13", "#ffffff"]);
  });
});
