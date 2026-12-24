// A vaga do qualificatório nas telas e nas cartas, em dez idiomas.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getActiveTournamentForWeek } from "../../data/tournaments";
import { advance, career, playSeries, playWeek, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, td } from "../../i18n";

const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

/** Segunda-feira da primeira semana em que o clube joga aquele qualificatório. */
function atQualifier(id: string, name: string): F.FmCareerState {
  let s = quiet(career(id));
  for (let i = 0; i < 26 && getActiveTournamentForWeek(s)?.name !== name; i++) s = quiet(advance(s));
  return s;
}
/** Vence até a final e perde lá. */
function runnerUp(s: F.FmCareerState): F.FmCareerState {
  while (F.currentFixtureNode(s)!.node.round !== "F") s = playSeries(s, true);
  return playSeries(s, false);
}

const closed = atQualifier("ence", "Closed Qualifier"),
  open = atQualifier("redcanids", "Open Qualifier"),
  won = playWeek(closed, true),
  second = runnerUp(open),
  missed = advance(playWeek(closed, false)),
  [held] = F.heldSpots(won),
  arrived = advance(won, F.absWeek(held.spot) - F.absWeek(won)),
  late = advance(playWeek(quiet(advance(career("ence"), 25)), true));

describe("as cartas da vaga", () => {
  const letters = [
    ...[won, second, late].flatMap((s) => s.inbox.filter((m) => m.subject.startsWith("Vaga garantida"))),
    ...missed.inbox.filter((m) => m.subject.startsWith("A vaga no")),
    ...[arrived, late].flatMap((s) => s.inbox.filter((m) => m.subject.startsWith("Chegou a semana do"))),
  ];

  it("cobrem o título, o vice, a derrota e a chegada", () => {
    expect(letters.length).toBeGreaterThanOrEqual(6);
  });

  it.each(LOCALES.filter((l) => l.code !== "pt-BR" && l.code !== "pt-PT").map((l) => l.code))("em %s, nenhuma frase fica em português", (code) => {
    const said = letters.flatMap((m) => [m.subject, ...m.body.split(/(?<=\.) (?=[A-ZÀ-Ú])/)]);
    setLocale(code);
    expect(said.filter((phrase) => td(phrase) === phrase)).toEqual([]);
    // Nem o pedaço de dentro: "na semana 6" e o valor também mudam.
    expect(said.map(td).filter((phrase) => /na semana|nesta semana|temporada \d|US\$ \d+ mil/.test(phrase) && code !== "es")).toEqual([]);
  });
});
