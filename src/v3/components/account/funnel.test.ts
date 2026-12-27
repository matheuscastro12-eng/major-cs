import { describe, expect, it } from "vitest";
import { SEASON_WEEKS } from "../../data/tournaments";
import { careerMark, firstSteps } from "./funnel";

const at = (season: number, week: number) => ({ season, week });

describe("até onde a pessoa joga a Carreira", () => {
  it("conta o marco quando a semana chega nele, e nada entre um e outro", () => {
    expect(careerMark(at(1, 1), at(1, 2))).toBe(2);
    expect(careerMark(at(1, 4), at(1, 5))).toBeNull();
    expect(careerMark(at(1, 9), at(1, 10))).toBe(10);
    expect(careerMark(at(1, 10), at(1, 10))).toBeNull();
  });
  it("calendário que pula semanas não perde o marco do caminho", () => {
    expect(careerMark(at(1, 3), at(1, 9))).toBe(8);
  });
  it("a virada do ano é o marco da temporada nova", () => {
    expect(careerMark(at(1, SEASON_WEEKS), at(2, 1))).toBe(SEASON_WEEKS + 1);
    expect(careerMark(at(2, 1), at(2, 2))).toBe(SEASON_WEEKS + 2);
  });
  it("uma temporada inteira gasta poucos eventos", () => {
    let sent = 0;
    for (let w = 1; w < SEASON_WEEKS; w++) if (careerMark(at(1, w), at(1, w + 1))) sent++;
    expect(sent).toBeLessThanOrEqual(10);
  });
});

describe("os primeiros passos da carreira", () => {
  const live = {} as never,
    save = (week: number, games = 0, playing = false, season = 1) => ({ season, week, liveMatch: playing ? live : null, matchHistory: Array.from({ length: games }, () => ({ result: "V" as const })) }),
    hub = { hub: true, playing: false },
    away = { hub: false, playing: false };
  it("abrir, começar a partida, terminar e virar a semana, cada um na sua hora", () => {
    expect(firstSteps(null, save(1), away)).toEqual([]);
    expect(firstSteps(null, save(1), hub)).toEqual(["career_hub_opened"]);
    expect(firstSteps(save(1), save(1, 0, true), { hub: false, playing: true })).toEqual(["first_match_started"]);
    expect(firstSteps(save(1, 0, true), save(1, 1), away)).toEqual(["first_match_finished"]);
    expect(firstSteps(save(1, 1), save(2, 1), away)).toEqual(["week_2_reached"]);
  });
  it("carreira que já tinha andado não vira nova ao abrir o jogo", () => {
    for (const old of [save(6, 12), save(1, 3), save(1, 40, false, 2)]) expect(firstSteps(null, old, hub)).toEqual([]);
    expect(firstSteps(save(6, 12), save(7, 13), hub)).toEqual([]);
  });
});
