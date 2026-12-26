// O balanço na tela: a semana, o corte do Major, o ano, a porta dos eventos e a parte do clube no prêmio.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getCalendarWeek, SEASON_CALENDAR } from "../../data/tournaments";
import { advance, career, pass, playWeek, quiet } from "../../engine/career/depth/testKit";
import { signed } from "./fmText";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../i18n";
import FmCalendarScreen from "./FmCalendarScreen";
import FmDecisionFocus from "./FmDecisionFocus";
import FmTournamentScreen from "./FmTournamentScreen";
import { stopHref } from "./fmRoutes";
import { moneyK } from "./fmWeek";

const noop = () => {};
/** Só o texto que se lê: sem marcação nem escapes. */
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const before = getLocale();
beforeEach(() => {
  setLocale("pt-BR");
  vi.stubGlobal("innerWidth", 1280);
});
afterAll(() => {
  setLocale(before);
  vi.unstubAllGlobals();
});

const until = (s: F.FmCareerState, done: (x: F.FmCareerState) => boolean) => {
  let next = s;
  for (let i = 0; i < 40 && !done(next); i++) next = pass(next);
  return next;
};
const page = (s: F.FmCareerState, kind: string) => {
  const stops = F.getAdvanceStops(s),
    stop = stops.find((x) => x.kind === kind);
  return { stop, text: read(renderToStaticMarkup(<FmDecisionFocus s={s} set={noop} stops={stops} stop={stop} halted />)) };
};

describe("balanço", () => {
  it("semana com taça: o título abre a página, com a campanha e o caixa", () => {
    const played = playWeek(quiet(career()), true),
      s = F.stepCareerDay({ ...played, matchHistory: played.matchHistory.map((m) => ({ ...m, tallies: {} })), diary: { ...F.getDiary(played), day: 5, events: [] } }).state,
      [cup] = F.weekCampaigns(s),
      { stop, text } = page(s, "WEEK");
    expect(stopHref(s, stop!)).toBe(`#carreira/resultado/${s.matchHistory[0].id}`);
    expect(text).toContain(t("week.champion", { name: cup.name }));
    expect(text).toContain(t("week.campaign", { won: cup.wins, total: cup.series }));
    expect(text).toContain(t("week.money"));
    expect(text).toContain(moneyK(cup.prizeK));
    expect(text).toContain(t("fm.choice.seen"));
  });

  it("ano: de onde saiu, onde chegou, o que a diretoria achou e o que ela quer agora", () => {
    const s = until(quiet(advance(career("galorys"), 25)), (x) => x.season === 2),
      r = s.seasonReview!,
      { stop, text } = page(s, "SEASON");
    expect(stopHref(s, stop!)).toBe("#carreira/diretoria/temporada");
    expect(text).toContain(t("season.title", { season: 1, from: r.fromRank, to: r.toRank }));
    expect(text).toContain(t("season.ask", { ask: r.ask!, to: r.toRank }));
    expect(text).toContain(t(`season.verdict.${r.verdict!}`, { trust: r.trust![1] === r.trust![0] ? t("board.nota.igual") : signed(r.trust![1] - r.trust![0]), money: moneyK(r.sponsorK[1]) }));
    // Balanço gravado antes desta conta só sabe da posição.
    const bare = { ...r, ask: undefined, verdict: undefined, trust: undefined };
    expect(page({ ...s, seasonReview: bare }, "SEASON").text).toContain(t(r.toRank <= r.askedRank ? "season.met" : "season.missed", { asked: r.askedRank, to: r.toRank }));
    expect(text).toContain(t("season.next", { season: 2, next: r.nextRank }));
    expect(text).toContain(`${r.wins}/${r.series}`);
    expect(text).toContain(t("season.start", { season: 2 }));
    for (const l of LOCALES) {
      setLocale(l.code);
      expect(page(s, "SEASON").text).not.toMatch(/season\.|week\.|undefined|NaN|\{\w+\}/);
    }
  });

  it("corte: quem ficou fora lê a posição e os pontos que faltaram", () => {
    const week = SEASON_CALENDAR.find((w) => w.cutFor)!.week,
      s = until(quiet(advance(career("bountyhunters"), week - 1)), (x) => x.week === week + 1),
      cut = F.cutLine(s, week)!,
      { stop, text } = page(s, "CUT");
    expect(stopHref(s, stop!)).toBe(`#carreira/torneio/${cut.id}`);
    expect(text).toContain(t("cut.out", { name: cut.name }));
    expect(text).toContain(t("cut.outDetail", { rank: cut.rank, points: cut.points, last: 32 }));
  });
});

describe("calendário e prêmio", () => {
  it("cada evento futuro diz por que abre ou não, com os pontos que faltam", () => {
    const s = career("galorys"),
      door = F.nextDoor(s)!,
      seen = SEASON_CALENDAR.slice(1).map((w) => read(renderToStaticMarkup(<FmCalendarScreen s={s} set={noop} focusWeek={w.week} />))),
      all = seen.join(" ");
    expect(seen[0]).toContain(t("entry.door", { rank: door.rank, points: door.points, events: "" }).split(" .")[0].trim());
    expect(all).toContain(t("sede.hintGo", { regions: t("ut.region.na") }));
    // O evento em que o clube entra sozinho vem marcado no quadro da semana.
    expect(all).toContain(`${t("fm.overview.seeTournament")} ${t("entry.usual")}`);
    const w = SEASON_CALENDAR.find((x) => x.week > 1 && x.tournaments.some((e) => F.entryBar(s, e)?.why === "RANK"))!,
      bar = w.tournaments.map((e) => F.entryBar(s, e)).find((b) => b?.why === "RANK") as { rank: number; points: number };
    expect(seen[w.week - 2]).toContain(t("entry.rank", { rank: bar.rank, points: bar.points }));
  });

  it("a cidade da semana é a do circuito: fica com os torneios, e não ao lado da semana do clube", () => {
    const s = career("galorys");
    for (const { week, label, tournaments } of SEASON_CALENDAR) {
      const html = renderToStaticMarkup(<FmCalendarScreen set={() => {}} s={s} focusWeek={week} />),
        [head] = /<h2>.*?<\/h2>/.exec(html.slice(html.indexOf("fm-week-detail")))!;
      expect(head).toContain(t(week === s.week ? "calendar.atual" : "calendar.futuro"));
      expect(head).not.toContain(td(label));
      expect(html.includes(`${t("calendar.events")} <small>${td(label)}</small>`)).toBe(tournaments.every((e) => e.kind !== "PAUSA"));
    }
  });

  it("a tabela de prêmios mostra o que entra no caixa do clube", () => {
    const s = playWeek(quiet(career()), true),
      [last] = s.matchHistory,
      event = getCalendarWeek(last.week).tournaments.find((e) => e.name === last.tournamentName)!,
      text = read(renderToStaticMarkup(<FmTournamentScreen s={s} id={last.competitionId!} />));
    expect(text).toContain(t("cup.clubShare", { pct: 60 }));
    expect(text).toContain(`1º ${moneyK(F.clubPrizeK(event, [1, 1]))}`);
    expect(F.weekCampaigns(s)[0].prizeK).toBe(F.clubPrizeK(event, [1, 1]));
  });
});
