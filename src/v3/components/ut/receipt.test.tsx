// O recibo do Ultimate: toda partida contra a casa conta o que rendeu, em todos os idiomas, e volta para a tela certa.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as U from "../../engine/ut/utEngine";
import { getLocale, LOCALES, setLocale, td } from "../../i18n";
import type { LiveMatchState, MapId } from "../../types";
import UT from "../UltimateTeamShell";
import { openedAt, utHome } from "./adapters";
import UtReceipt from "./UtReceipt";

const NOW = Date.UTC(2026, 11, 22, 15);
const club = U.createUtState({ clubName: "Brasa", clubTag: "BRS", seed: 5 });
const ended = (m: LiveMatchState, won: boolean): LiveMatchState => ({
  ...m, finished: true, winner: won ? "USER" : "OPPONENT", scoreTR: won ? 13 : 7, scoreCT: won ? 7 : 13, userSide: "TR",
});
const bans: MapId[] = [];
while (!U.arenaVeto(club, bans).mapId) bans.push(U.arenaVeto(club, bans).available[0]);
const qualified: U.UtState = {
  ...club, practiceSwiss: {
    week: "treino", wins: 3, losses: 0, status: "CLASSIFICADO", campaign: 1,
    rounds: [0, 1, 2].map((i) => ({ matchId: `s${i}`, record: `${i}-0`, opponentId: U.communityOpponents()[i].id, opponentName: U.communityOpponents()[i].clubName, won: true, scoreYou: 13, scoreOpponent: 5 })),
  },
};
const live = (s: U.UtState, liveMatch: LiveMatchState | null): U.UtState => ({ ...s, liveMatch });
const OPEN: Record<string, U.UtState> = {
  suico: live(club, U.createPracticeSwissMatch(club, "de_mirage", NOW)),
  playoff: live(qualified, U.createMajorPlayoffMatch(qualified, "TREINO", NOW)),
  treino: live(club, U.createTrainingMatch(club, "casa-4", "de_dust2", 3, NOW)),
  mesa: U.openArenaTable(club, "MESA", bans, NOW).state,
  "high stakes": U.openArenaTable(club, "HIGH_STAKES", bans, NOW).state,
  rivals: live(club, U.createRivalsMatch(club, NOW)),
};
const text = (before: U.UtState, won: boolean) =>
  renderToStaticMarkup(<UtReceipt before={before} result={U.finishUtMatch(before, ended(before.liveMatch!, won), NOW)} close={() => {}} />).replace(/<[^>]+>/g, " ");

/** Nas línguas ibéricas a frase traduzida pode sair igual à do motor. */
const IBERIAN = ["pt-BR", "pt-PT", "es"];

describe("recibo do Ultimate", () => {
  it.each(LOCALES.map((l) => l.code))("todo modo da casa tem frase, palco e entrosamento em %s", async (lang) => {
    const previous = getLocale();
    try {
      await setLocale(lang);
      for (const [mode, before] of Object.entries(OPEN)) {
        for (const won of [true, false]) {
          expect(text(before, won), mode).not.toMatch(/\{\w+\}|undefined|NaN|\but\./);
          const { message } = U.finishUtMatch(before, ended(before.liveMatch!, won), NOW);
          if (!IBERIAN.includes(lang) && mode !== "rivals") expect(td(message), message).not.toBe(message);
        }
        if (!IBERIAN.includes(lang) && mode !== "high stakes") expect(td(before.liveMatch!.stageLabel), mode).not.toBe(before.liveMatch!.stageLabel);
      }
    } finally {
      await setLocale(previous);
    }
  });

  it.each(LOCALES.map((l) => l.code))("em %s, conta o lance que mais pesou, com a foto de quem fez", async (lang) => {
    const previous = getLocale();
    await setLocale(lang);
    const before = OPEN.rivals,
      result = U.finishUtMatch(before, ended(before.liveMatch!, true), NOW),
      [star] = U.getActiveSquad(before);
    for (const kind of ["ACE", "CLUTCH", "MULTI", "OPEN"] as const) {
      const moment: U.UtMoment = { cardId: star.id, nick: star.nick, round: 17, kind, n: 3, score: [9, 8] },
        page = renderToStaticMarkup(<UtReceipt before={before} result={{ ...result, moment }} close={() => {}} />),
        said = page.split('class="ut-did"')[1].split("</p>")[0];
      for (const part of [star.nick, "17", "9–8", "8–9"]) expect(said, kind).toContain(part);
      expect(said).not.toMatch(/\{\w+\}|undefined|\but\./);
      expect(page, kind).toContain(`aria-label="${star.nick}"`);
    }
    await setLocale(previous);
    // Partida sem lance para contar ainda diz o placar e o que entrou no clube.
    expect(renderToStaticMarkup(<UtReceipt before={before} result={{ ...result, moment: null }} close={() => {}} />)).not.toContain("ut-did");
  });

  it("partida recusada volta com o motivo, sem recibo", async () => {
    const previous = getLocale();
    await setLocale("pt-BR");
    const { suico } = OPEN,
      late = ended(suico.liveMatch!, true),
      before = { ...U.finishUtMatch(suico, late, NOW).state, liveMatch: suico.liveMatch },
      result = U.finishUtMatch(before, late, NOW);
    expect(result.record).toBeNull();
    const page = renderToStaticMarkup(
      <UT s={result.state} set={() => {}} tab="major" sub="treino" done={{ before, result }} onDone={() => {}} record={() => {}} muted onToggleMute={() => {}} />,
    );
    await setLocale(previous);
    expect(page).toContain(`<output>${result.message}</output>`);
    expect(page).not.toContain("ut-receipt");
  });

  it("a conta da mesa parte do que havia antes da aposta", async () => {
    const previous = getLocale();
    await setLocale("pt-BR");
    expect(text(OPEN.mesa, true)).toContain("+2.000");
    expect(text(OPEN.mesa, false)).toContain("−2.500");
    expect(text(OPEN.treino, true)).not.toContain("Moedas");
    await setLocale("en");
    expect(td("Derrota na Mesa 2.500, 7 a 13: -2.500 moedas.")).toBe("Loss at the 2,500 table, 7–13: -2,500 coins.");
    await setLocale(previous);
  });

  it("cada partida devolve à tela do modo dela", () => {
    expect(Object.fromEntries(Object.entries(OPEN).map(([mode, s]) => [mode, utHome(s.liveMatch!.id)]))).toEqual({
      suico: "#ut/major/treino", playoff: "#ut/major/treino", treino: "#ut/arena", mesa: "#ut/arena/mesas", "high stakes": "#ut/arena/mesas", rivals: "#ut/online",
    });
  });

  it("partida aberta pela Casa ou pelo Jogar volta para lá, e só ela", () => {
    const [mine, other] = [OPEN.rivals.liveMatch!.id, OPEN.mesa.liveMatch!.id];
    for (const [hash, back] of [["#ut", "#ut/hub"], ["#ut/hub", "#ut/hub"], ["#ut/jogar", "#ut/jogar"], ["#ut/competitivo", "#ut/jogar"]]) {
      openedAt(mine, hash);
      expect([utHome(mine), utHome(other)], hash).toEqual([back, "#ut/arena/mesas"]);
    }
    openedAt(mine, "#ut/online");
    expect(utHome(mine)).toBe("#ut/online");
  });
});
