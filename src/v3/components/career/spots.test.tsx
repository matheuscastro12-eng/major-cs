// A vaga do qualificatório nas telas e nas cartas, em dez idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveTournamentForWeek, SEASON_CALENDAR } from "../../data/tournaments";
import type { Tournament } from "../../data/tournaments";
import { advance, atEvent, playSeries, playWeek } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t, td } from "../../i18n";
import { agree } from "../../i18n/agree";
import { WeekBalance } from "./Balance";
import FmCalendarScreen from "./FmCalendarScreen";
import FmTournamentScreen from "./FmTournamentScreen";
import { spotLines } from "./spotText";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

/** Vence até a final e perde lá. */
function runnerUp(s: F.FmCareerState): F.FmCareerState {
  while (F.currentFixtureNode(s)!.node.round !== "F") s = playSeries(s, true);
  return playSeries(s, false);
}

/** Segunda-feira da semana em que a vaga vale. */
const atSpot = (s: F.FmCareerState) => advance(s, F.absWeek(F.heldSpots(s)[0].spot) - F.absWeek(s));

const closed = atEvent("Closed Qualifier"),
  open = atEvent("Open Qualifier"),
  won = playWeek(closed, true),
  second = runnerUp(open),
  out = playWeek(closed, false),
  missed = advance(out),
  [held] = F.heldSpots(won),
  arrived = atSpot(won),
  // Ganha na última semana, a vaga atravessa a temporada.
  last = playWeek(atEvent("Closed Qualifier", SEASON_CALENDAR.length), true),
  late = atSpot(last);

describe("as cartas da vaga", () => {
  // Só a carta desta semana: no circuito de 160 clubes o time já chega aqui com vagas ganhas antes.
  const fresh = (start: string) => (s: F.FmCareerState) => s.inbox.filter((m) => m.subject.startsWith(start) && m.season === s.season && m.week === s.week);
  const letters = [...[won, second, last].flatMap(fresh("Vaga garantida")), ...fresh("A vaga no")(missed), ...[arrived, late].flatMap(fresh("Chegou a semana do"))];

  it("cobrem o título, o vice, a derrota e a chegada", () => {
    expect(letters.map((m) => m.subject.split(" ").slice(0, 2).join(" "))).toEqual(["Vaga garantida:", "Vaga garantida:", "Vaga garantida:", "A vaga", "Chegou a", "Chegou a"]);
  });

  it.each(LOCALES.filter((l) => l.code !== "pt-BR" && l.code !== "pt-PT").map((l) => l.code))("em %s, nenhuma frase fica em português", (code) => {
    const said = letters.flatMap((m) => [m.subject, ...m.body.split(/(?<=\.) (?=[A-ZÀ-Ú])/)]);
    setLocale(code);
    expect(said.filter((phrase) => td(phrase) === phrase)).toEqual([]);
    // Nem o pedaço de dentro: "na semana 6" e o valor também mudam.
    expect(said.map((phrase) => td(phrase)).filter((phrase) => /na semana|nesta semana|temporada \d|US\$ \d+ mil/.test(phrase) && code !== "es")).toEqual([]);
  });
});

/** Só o texto que se lê: sem marcação nem espaço que não quebra. */
const read = (page: React.ReactNode) => renderToStaticMarkup(page).replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const calendar = (s: F.FmCareerState, week: number) => <FmCalendarScreen s={s} set={() => {}} focusWeek={week} />;
const cup = (s: F.FmCareerState, event: Tournament) => <FmTournamentScreen s={s} id={F.competitionIdOf(s.season, event)} />;

describe("a vaga na tela", () => {
  // Na tela, a preposição acompanha o nome do evento: "a vaga na ESL Pro League", "no Closed Qualifier".
  const { prize } = F.weekQualifier(closed)!,
    { name } = prize.event,
    from = getActiveTournamentForWeek(closed)!.name;

  it("antes do jogo: o evento, a semana, a cota e a taça, no calendário e nas duas páginas de torneio", () => {
    const [line] = spotLines(closed);
    expect(line.text).toBe(agree(`O título vale a vaga no ${name}, semana ${prize.week}: US$\u00a0${prize.feeK}\u00a0mil de cota e a chance de uma taça de US$\u00a0${prize.titleK}\u00a0mil.`));
    expect(line.href).toContain(encodeURIComponent(prize.event.id));
    const said = line.text.replaceAll("\u00a0", " ");
    expect(read(calendar(closed, closed.week))).toContain(said);
    expect(read(cup(closed, getActiveTournamentForWeek(closed)!))).toContain(said);
    // A página do evento que ainda não é do clube diz o que falta e o atalho.
    const page = read(cup(closed, prize.event));
    expect(page).toMatch(/Abre no top \d+: vocês estão a \d+ pts/);
    expect(page).toContain(`Também abre com o título do ${from} desta semana`);
  });

  it("ganha: a semana fica marcada na grade, a linha do evento diz de onde veio, e o domingo conta", () => {
    const grid = renderToStaticMarkup(calendar(won, held.spot.week));
    expect(grid.match(/data-spot="true"[^>]*><b>(\d+)<\/b><small>Vaga<\/small>/)?.[1]).toBe(String(held.spot.week));
    expect(read(calendar(won, held.spot.week))).toContain(`Vaga do ${from}, ganha na semana ${closed.week}`);
    expect(read(<WeekBalance s={won} />)).toContain(`Vaga na mão: ${name}, semana ${prize.week}`);
    expect(renderToStaticMarkup(calendar(closed, 1))).not.toContain("data-spot");
  });

  it("perdida: o domingo diz o que ficou para trás, e na segunda o calendário diz com quem", () => {
    expect(read(<WeekBalance s={out} />)).toContain(agree(`A vaga no ${name}, semana ${prize.week}, ficou pelo caminho: eram US$ ${prize.feeK} mil de cota.`));
    // Quem ainda entra pelo ranking lê isso na mesma linha; quem não entra, não.
    const at = (vrsRank: number) => spotLines({ ...out, clubs: out.clubs.map((c) => (c.id === out.userClubId ? { ...c, vrsRank } : c)) })[0].text.includes(t("data.spot.still"));
    expect([at(prize.event.maxVrsRank), at(prize.event.maxVrsRank + 1)]).toEqual([true, false]);
    const winner = missed.clubs.find((c) => c.id === F.lostSpot(missed, prize.event.id)!.spot.clubId)!;
    expect(read(calendar(missed, prize.week))).toContain(`A vaga do ${from} ficou com ${winner.name}`);
  });

  it("o vice do aberto lê a vaga no fechado, sem valor inventado", () => {
    expect(spotLines(second)[0].text).toMatch(/^Vaga na mão: Closed Qualifier \d, semana \d+\. O título dele abre outro evento\.$/);
    expect(spotLines(open)[1].text).toMatch(/^O vice entra no Closed Qualifier \d, semana \d+\.$/);
  });

  it("dez idiomas, sem buraco nem português fora do lugar", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const s of [open, closed, won, second, out, arrived, last, late]) {
        const lines = spotLines(s);
        expect([code, lines.length > 0]).toEqual([code, true]);
        for (const { text } of lines) expect([code, text, /\{\w+\}|undefined|NaN/.test(text)]).toEqual([code, text, false]);
      }
      const pages = [calendar(won, held.spot.week), calendar(missed, prize.week), cup(closed, prize.event), <WeekBalance key="w" s={won} />].map(read);
      expect([code, pages.filter((page) => /\{\w+\}|undefined|NaN/.test(page))]).toEqual([code, []]);
      expect([code, pages[0].includes(t("spot.mark"))]).toEqual([code, true]);
    }
  });
});
