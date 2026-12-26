// O torneio na Visão Geral: a chave está na tela sem clicar, e a semana sem jogo diz o que vem e o que acabou.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEASON_WEEKS } from "../../data/tournaments";
import { advance, career, playWeek, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../i18n";
import { stakeText } from "./bracket";
import FmTournamentScreen from "./FmTournamentScreen";
import FmTournamentSummary from "./FmTournamentSummary";
import { fmHref } from "./fmRoutes";
import { tagOf } from "./fmText";
import { fmWeek, moneyK, saturdayPct } from "./fmWeek";
import { nextEvent } from "./nextEvent";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => {
  setLocale(before);
  vi.unstubAllGlobals();
});
const html = (s: F.FmCareerState) => renderToStaticMarkup(<FmTournamentSummary s={s} set={() => {}} w={fmWeek(s)} />);
/** Só o texto que se lê: sem marcação nem escapes. */
const read = (page: string) => page.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const whole = (page: string) => expect([/\{\w+\}|undefined|NaN/.exec(read(page))?.[0]]).toEqual([undefined]);

describe("torneio da semana", () => {
  it.each(["furia", "mibr", "galorys"])("%s abre o jogo com a chave, o adversário e o que o jogo vale", (id) => {
    const s = quiet(career(id)),
      page = html(s),
      { fixture } = F.getDayContext(s),
      at = F.fixtureStakes(s)!;
    whole(page);
    expect(page).toContain('class="cup-grid"');
    // A faixa do jogo e o cartão dele na chave levam ao pré-jogo.
    expect(page.split(`href="${fmHref("pre-jogo", fixture!.key)}"`).length - 1).toBe(2);
    for (const text of [tagOf(s, fixture!.opponentId), t("cup.ifWin"), stakeText(at.win), t("cup.ifLose"), stakeText(at.lose)]) expect(read(page)).toContain(text);
  });

  it("até a véspera a faixa diz a chance de hoje e a de sábado com o treino marcado; no dia do jogo, só a do jogo", () => {
    const monday = quiet(career("furia")),
      today = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((s) => F.stepCareerDay(s).state, monday),
      then = saturdayPct(monday)!;
    expect(then).toBeGreaterThan(fmWeek(monday).chance!);
    for (const { code } of LOCALES) {
      setLocale(code);
      expect(read(html(monday)), code).toContain(`${fmWeek(monday).chance}% ${t("fm.match.estimateToday")} `);
      expect(read(html(monday)), code).toContain(t("chance.saturday", { pct: then }));
      expect(read(html(today)), code).toContain(`${fmWeek(today).chance}% ${t("fm.match.estimate")} `);
      expect(read(html(today)), code).not.toContain(t("chance.saturday", { pct: fmWeek(today).chance! }));
    }
  });

  it("no dia do jogo o comando da barra é o pré-jogo, e a faixa não repete o caminho", () => {
    const today = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((s) => F.stepCareerDay(s).state, quiet(career("furia"))),
      page = html(today);
    expect(F.getAdvanceStops(today)[0]).toMatchObject({ kind: "FIXTURE" });
    whole(page);
    expect(page).not.toContain("cup-next-go");
    expect(page.split(`href="${fmHref("pre-jogo", F.getDayContext(today).fixture!.key)}"`).length - 1).toBe(1);
    expect(read(page)).toContain(t("fm.overview.today"));
  });

  it("depois do último jogo, cada partida do clube na chave abre o próprio resultado", () => {
    const s = playWeek(quiet(career("mibr")), true),
      page = html(s),
      v = F.getCompetitionView(s, s.matchHistory[0].competitionId!)!;
    whole(page);
    expect(v.status).toBe("CHAMPION");
    expect(read(page)).toContain(t("fm.status.champion"));
    const shown = v.stages.at(-1)!.nodes.filter((n) => n.slots.includes(s.userClubId));
    expect(shown.length).toBeGreaterThan(1);
    for (const n of shown) expect(page).toContain(`href="${fmHref("resultado", n.matchId!)}"`);
  });
});

describe("página do torneio", () => {
  it("na coluna estreita da gaveta a rodada usa o nome curto, e na página inteira o nome todo", () => {
    const s = quiet(career("furia")),
      id = F.currentCompetitionId(s)!,
      page = (width: number) => {
        vi.stubGlobal("innerWidth", width);
        return read(renderToStaticMarkup(<FmTournamentScreen s={s} id={id} />));
      };
    for (const { code } of LOCALES) {
      setLocale(code);
      expect(page(554), code).toContain(`${t("cup.short.ub2")} BO`);
      expect(page(1112), code).toContain(`${t("cup.round.ub2")} BO`);
    }
    vi.stubGlobal("innerWidth", 1280);
  });
});

describe("semana sem torneio", () => {
  const pause = advance(career("mibr"), 9);

  it("mostra o próximo evento, o lugar do clube, a taça e quem deve jogar, e a chave do último", () => {
    expect(F.getDayContext(pause).phase).toBe("PAUSE");
    const next = nextEvent(pause)!,
      last = F.getCompetitionView(pause, pause.matchHistory[0].competitionId!)!;
    for (const { code } of LOCALES) {
      setLocale(code);
      const page = html(pause),
        text = read(page);
      whole(page);
      expect(page).toContain(`href="${fmHref("torneio", next.id)}"`);
      expect(page).toContain(`href="${fmHref("calendario", String(next.week))}"`);
      for (const x of [t("calendar.semana2", { week: next.week }), t("cup.next.field"), moneyK(F.clubPrizeK(next.event, [1, 1]))]) expect([code, text.includes(x)]).toEqual([code, true]);
      for (const id of next.field) expect(text).toContain(tagOf(pause, id));
      expect(page).toContain(`href="${fmHref("torneio", last.id)}"`);
      expect(page).toContain('class="cup-grid"');
    }
  });

  it("o próximo evento é o do calendário, com o clube entre os inscritos, sem mexer no save", () => {
    const kept = JSON.stringify(pause);
    for (const week of [1, 7, 9, 10, 18, 25]) {
      const s = { ...pause, week },
        next = nextEvent(s)!;
      const at = (ahead: number) => ((week + ahead - 1) % SEASON_WEEKS) + 1;
      expect(next.week).toBe(at(next.ahead));
      for (let ahead = 1; ahead < next.ahead; ahead++) expect(F.likelyEvent(s, at(ahead))).toBeNull();
      expect(next.event).toEqual(F.likelyEvent(s, next.week));
      expect(next.field).toContain(s.userClubId);
      expect(new Set(next.field).size).toBe(F.FORMATS[next.event.format!].size);
      const ranks = next.field.map((id) => s.clubs.find((c) => c.id === id)!.vrsRank);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }
    expect(JSON.stringify(pause)).toBe(kept);
  });

  it("na última semana do ano, aponta a primeira do ano que vem", () => {
    const next = nextEvent({ ...pause, week: SEASON_WEEKS })!;
    expect(next).toMatchObject({ season: pause.season + 1, week: 1, ahead: 1 });
    whole(html({ ...pause, week: SEASON_WEEKS, entry: { week: SEASON_WEEKS, tournamentId: null }, nextOpponentId: null }));
  });
});
