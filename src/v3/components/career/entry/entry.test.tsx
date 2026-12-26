// A inscrição nas telas: um quadro por campeonato aberto, o que muda em cada um, a grade marcada, a conta no fim e a copa de domingo.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { planFor, VENUE_THEMES } from "../../../data/tournaments";
import type { Tournament } from "../../../data/tournaments";
import { advance, atChoice, atEvent, career, onSunday, playWeek, quiet, ranked } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { formatPercent, getLocale, LOCALES, setLocale, t, td } from "../../../i18n";
import { agree } from "../../../i18n/agree";
import FmCalendarScreen from "../FmCalendarScreen";
import FmDecisionFocus from "../FmDecisionFocus";
import { fmHref } from "../fmRoutes";
import { signed } from "../fmText";
import FmTournamentSummary from "../FmTournamentSummary";
import { fmWeek } from "../fmWeek";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => {
  setLocale(before);
  vi.unstubAllGlobals();
});

const set = () => {};
const html = (page: React.ReactNode) => renderToStaticMarkup(page);
/** Só o texto que se lê: sem marcação nem espaço que não quebra. */
const plain = (page: string) => page.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const calendar = (s: F.FmCareerState, week: number) => html(<FmCalendarScreen s={s} set={set} focusWeek={week} />);
const overview = (s: F.FmCareerState) => html(<FmTournamentSummary s={s} set={set} w={fmWeek(s)} />);
const review = (s: F.FmCareerState) => {
  const stops = F.getAdvanceStops(s);
  return html(<FmDecisionFocus s={s} set={set} stops={stops} stop={stops[0]} halted />);
};
/** Os quadros da escolha, um texto por quadro. */
const frames = (page: string) => page.split('<li class="en-option"').slice(1).map((x) => plain('<li class="en-option"' + x.split("</li></ul></div>")[0]));
const buttons = (page: string) => [...page.matchAll(/<button aria-pressed="(true|false)" aria-describedby="en-[^"]+-faz">([^<]*)<\/button>/g)].map(([, on, name]) => [name.replaceAll("&amp;", "&"), on === "true"]);

const middle = atChoice(),
  week = middle.week + 1,
  options = F.weekEntry(middle, week)!.options,
  names = options.map((o) => (o.event ? o.event.name : "Ficar em casa e treinar")),
  usual = options[0].event!,
  lower = options.find((o) => o.event?.tier === 3 && o.event.kind === "LIGA")!.event!,
  swapped = F.chooseEntry(middle, week, lower.id),
  home = F.chooseEntry(middle, week, null),
  forecast = (event: Tournament) => F.forecastEvent(middle, event, { season: middle.season, week }),
  done = playWeek(quiet(advance(swapped)), true),
  sunday = onSunday(quiet(career(ranked(-1))));
/** Sábado da semana em casa. */
const onlyHome = (() => {
  let s = quiet(advance(home));
  while (F.getDiary(s).day < F.MATCH_DAY) s = F.stepCareerDay(s).state;
  expect(planFor(s, s.week)?.tournamentId).toBeNull();
  return s;
})();
const place = (event: Tournament) => (event.lan ? VENUE_THEMES[event.venue].city : "Online");

describe("a pergunta no calendário", () => {
  it("cada evento aberto vira um quadro, com o padrão marcado e ficar em casa por último", () => {
    const page = calendar(middle, week);
    expect(plain(page)).toContain("Onde vocês jogam?");
    expect(buttons(page)).toEqual(names.map((name, i) => [name, i === 0]));
    // Quem virou quadro sai da lista de baixo; os fechados seguem nela, com o motivo.
    const list = page.slice(page.indexOf('class="fm-events"'));
    for (const o of options) if (o.event) expect(list).not.toContain(`>${o.event.name}<`);
    expect(calendar(middle, middle.week)).not.toContain("en-option");
  });

  it("antes do clique o quadro diz título, queda cedo e até onde, prêmio, pontos por série e cansaço", () => {
    const shown = frames(calendar(middle, week));
    for (const [i, { event }] of options.entries()) if (event) {
      const read = forecast(event);
      for (const text of [
        `Título ${formatPercent(read.title)}`, `Cair cedo ${formatPercent(read.early)} ${t(`entry.exit.${read.exit}`)}`, `Vitória ${signed(read.series.win)}, derrota ${signed(read.series.loss)}`,
        `Pontos no ranking ${signed(Math.round(read.earlyPoints))} a ${signed(Math.round(read.titlePoints))}`, `Cansaço ${signed(Math.round(read.mean.fatigue))}`,
      ]) expect(shown[i]).toContain(text);
      expect(shown[i]).toMatch(/Mais fortes que vocês: \d+\. Mais fracos: \d+\./);
    }
    expect(shown.at(-1)).toMatch(/Sem jogo no sábado: .+ Fica na mesa a média do /);
    // Ainda não há troca: nada para comparar.
    expect(shown.join()).not.toContain("em média Prêmio");
  });

  it("qualificatório diz a vaga que abre", () => {
    const s = quiet(atEvent("Closed Qualifier")),
      ahead = [s.week + 1, s.week + 2, s.week + 3, s.week + 4, s.week + 5].map((w) => F.weekEntry(s, w)).find((e) => e?.options.some((o) => o.event?.kind === "QUALIFICATORIO" && F.qualifierPrize(s, o.event)));
    expect(ahead).toBeDefined();
    const at = ahead!.options.findIndex((o) => o.event?.kind === "QUALIFICATORIO" && F.qualifierPrize(s, o.event)),
      prize = F.qualifierPrize(s, ahead!.options[at].event!)!;
    expect(frames(calendar(s, ahead!.week))[at]).toContain(prize.event.name);
  });

  it("clube sem chance de taça lê para que serve a semana, num quadro só", () => {
    // Do fim do ranking para cima, o primeiro que não passa de um quinto de chance em nada.
    let at: { s: F.FmCareerState; best: number } | undefined;
    for (let i = 1; i <= 30 && !at; i++) {
      const s = quiet(career(ranked(-i))), entry = F.weekEntry(s, 2)!, best = F.bestUse(entry.options.map((o) => (o.event ? F.forecastEvent(s, o.event, { season: 1, week: 2 }) : null)));
      if (best !== null) at = { s, best };
    }
    expect(at).toBeDefined();
    const shown = frames(calendar(at!.s, 2)), says = /é onde a gente mais sobe: \+\d+ pontos em média|jogar esta semana tira ponto da gente/;
    expect(shown.map((x) => says.test(x))).toEqual(shown.map((_, i) => i === at!.best));
    expect(shown[at!.best]).toContain(F.entryVoice(at!.s).name);
  });
});

describe("depois do clique", () => {
  it("a troca fica marcada no quadro, com a diferença contra o padrão, no canto da semana e na grade", () => {
    const page = calendar(swapped, week), at = names.indexOf(lower.name), [big, small] = [forecast(usual), forecast(lower)];
    expect(buttons(page)).toEqual(names.map((name, i) => [name, i === at]));
    const points = Math.round(small.mean.points) - Math.round(big.mean.points), tired = Math.round(small.mean.fatigue) - Math.round(big.mean.fatigue);
    expect(frames(page)[at]).toMatch(new RegExp(`${agree(`No lugar do ${usual.name}, em média`)} Prêmio −US\\$ [\\d,]+ mil Pontos no ranking ${signed(points).replace("+", "\\+")} Cansaço ${signed(tired).replace("+", "\\+")}`));
    expect(plain(page)).toContain(`Semana ${week} ${place(lower)} · futuro`);
    expect(page).toMatch(new RegExp(`data-plan="SWAP"[^>]*><b>${week}</b><small>Troca</small>`));
    expect(calendar(middle, week)).not.toContain("data-plan");
  });

  it("ficar em casa diz o que se ganha, o que fica na mesa e, na segunda vez, o que a diretoria cobra", () => {
    const page = calendar(home, week);
    expect(buttons(page).at(-1)).toEqual(["Ficar em casa e treinar", true]);
    expect(plain(page)).toContain(`Semana ${week} Em casa · futuro`);
    expect(page).toMatch(new RegExp(`data-plan="HOME"[^>]*><b>${week}</b><small>Casa</small>`));
    expect(frames(page).at(-1)).toMatch(/Chance no jogo seguinte \+\d/);
    expect(plain(page)).not.toContain("a confiança da diretoria cai");
    const again = quiet(advance(home)), ahead = again.week + 1;
    expect(plain(calendar(again, ahead))).toContain(`Seria a semana em casa número 2 em ${F.HOME_HABIT.weeks}: a confiança da diretoria cai ${F.HOME_HABIT.loss}.`);
  });

  it("largar a semana de uma vaga ganha avisa que ela fica para trás", () => {
    const won = playWeek(atEvent("Closed Qualifier"), true), [held] = F.heldSpots(won), there = held.spot.week;
    const s = there === won.week + 1 ? won : quiet(advance(won, there - won.week - 1));
    expect(F.weekEntry(s, there)!.options[0].event!.id).toBe(held.event.id);
    expect(plain(calendar(s, there))).not.toContain("para trás");
    expect(plain(calendar(F.chooseEntry(s, there, null), there))).toMatch(new RegExp(`A vaga n[oa] ${held.event.name} e a cota de US\\$ \\d+ mil ficam para trás\\.`));
  });

  it("no fim da campanha, a linha diz o que a escolha rendeu ao lado do padrão, no calendário e na Visão Geral", () => {
    const line = new RegExp(`No lugar d[oa] ${usual.name}: US\\$ \\d[\\d,]* mil e \\+\\d+ pontos\\. O padrão daria US\\$ [\\d,]+ mil e [+−]?\\d+ em média\\.`);
    for (const page of [calendar(done, done.week), overview(done), calendar(advance(done), done.week)]) expect(plain(page)).toMatch(line);
    expect(plain(calendar(playWeek(quiet(advance(middle)), true), week))).not.toContain("O padrão daria");
    // A semana em casa fecha no sábado.
    expect(plain(overview(onlyHome))).toMatch(new RegExp(`Semana em casa no lugar d[oa] ${usual.name}, que daria`));
  });
});

describe("a Visão Geral", () => {
  it("com mais de um evento aberto por perto, mostra o que está marcado e leva até a semana", () => {
    const next = F.nextChoice(middle)!, page = overview(middle);
    expect(page).toContain(`href="${fmHref("calendario", String(next.week))}"`);
    expect(plain(page)).toContain(`Semana ${next.week}: ${next.event!.name}. Dá para escolher entre ${next.count} campeonatos.`);
    expect(plain(overview(home))).toContain(`Semana ${week}: Em casa.`);
  });

  it("no domingo de quem caiu, a copa do dia aparece com os dois times e o que cada um leva", () => {
    const page = overview(sunday), { event, subs } = F.sundayCup(sunday)!, text = plain(page);
    expect(text).toContain(`Ainda dá para jogar hoje: ${event.name}`);
    expect(text).toContain("O segundo dia seguido cansa em dobro.");
    expect([...page.matchAll(/<button class="fm-outline"[^>]*>([^<]*)</g)].map((m) => m[1]).slice(0, 2)).toEqual(["Jogar com os titulares", "Jogar com o banco"]);
    for (const x of subs) expect(text).toContain(`${x.in.nick} no lugar de ${x.out.nick}.`);
    // A análise da semana, que é onde o relógio para, também leva até ela.
    expect(review(sunday)).toContain(`href="${fmHref("visao-geral")}"`);
    // Inscrito, o convite sai e o jogo de hoje entra.
    const playing = F.playSundayCup(sunday);
    expect(plain(overview(playing))).not.toContain("Ainda dá para jogar hoje");
    expect(plain(overview(playing))).toContain(event.name);
    expect(plain(overview(quiet(career(ranked(-1)))))).not.toContain("Ainda dá para jogar hoje");
  });
});

describe("dez idiomas", () => {
  const first = quiet(advance(home)), second = quiet(advance(F.chooseEntry(first, first.week + 1, null))),
    top = middle.clubs.find((c) => c.vrsRank === 1)!,
    shut = advance({ ...swapped, clubs: swapped.clubs.map((c) => (c.id === swapped.userClubId ? { ...c, vrsPoints: top.vrsPoints + 900, tier: 1 as const } : c)) }),
    letters = [...second.inbox.filter((m) => m.subject === "De novo sem jogar"), ...shut.inbox.filter((m) => m.subject.startsWith("A inscrição no"))];

  it.each(LOCALES.map((l) => l.code))("%s: nenhuma tela com buraco, e o nome de cada caso no idioma", (code) => {
    setLocale(code);
    const pages = [calendar(middle, week), calendar(swapped, week), calendar(home, week), calendar(first, first.week + 1), calendar(done, done.week), overview(middle), overview(done), overview(onlyHome), overview(sunday), review(sunday)].map(plain);
    expect(pages.map((page) => /\{\w+\}|undefined|NaN|entry\.\w+/.exec(page)?.[0])).toEqual(pages.map(() => undefined));
    for (const text of [t("entry.ask"), t("entry.home"), t("entry.usual"), t("entry.col.early")]) expect(pages[0]).toContain(text);
    expect(pages[1]).toContain(t("entry.mark.SWAP"));
    expect(pages[2]).toContain(t("entry.mark.HOME"));
    expect(pages[8]).toContain(t("entry.sunday.bench"));
  });

  it.each(LOCALES.filter((l) => l.code !== "pt-BR" && l.code !== "pt-PT").map((l) => l.code))("em %s, as cartas não ficam em português", (code) => {
    expect(letters).toHaveLength(2);
    const said = letters.flatMap((m) => [m.subject, m.body]);
    setLocale(code);
    expect(said.filter((phrase) => td(phrase) === phrase)).toEqual([]);
    expect(said.map((phrase) => td(phrase)).filter((phrase) => /Só entra|semana em casa|confiança da/.test(phrase))).toEqual([]);
  });
});
