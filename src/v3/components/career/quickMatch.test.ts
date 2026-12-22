import { describe, expect, it } from "vitest";
import * as F from "../../engine/career/fmCareer";
import { quiet } from "../../engine/career/depth/testKit";
import { fmWeek } from "./fmWeek";
import { confirmQuickMatch, ManagerSave } from "./managerSave";

function saturday(team = "furia") {
  let s = quiet(F.createFmCareer(team));
  for (let i = 0; i < F.MATCH_DAY; i++) s = F.stepCareerDay(s).state;
  return s;
}
const keyOf = (s: F.FmCareerState) => F.getDayContext(s).fixture!.key;

describe("simulação rápida do Manager", () => {
  // Placar, prêmios e linhas da delegação anterior ao relatório de rounds.
  it.each([
    ["furia", 13, 6, 34, 73],
    ["spirit", 8, 13, 9, -92],
    ["navi", 10, 13, 9, -96],
  ] as const)("preserva a delegação de %s e fecha exatamente no último round", (team, scoreUser, scoreOpponent, prizeK, vrsDelta) => {
    const s = saturday(team);
    const next = F.delegateCurrentFixture(s, keyOf(s));
    expect(next.matchHistory[0]).toMatchObject({ scoreUser, scoreOpponent, prizeK, vrsDelta });
    const report = next.quickMatch!;
    const winners = report.lines.filter(p => p.mine === (scoreUser > scoreOpponent));
    expect(report.lines.find(p => p.playerId === report.mvpId)?.rating).toEqual(Math.max(...winners.map(p => p.rating)));
    expect(report.moraleDelta).toBe(Math.round(fmWeek(next).morale) - Math.round(fmWeek(s).morale));
    expect(report).toEqual(F.delegateCurrentFixture(s, keyOf(s)).quickMatch);
    expect(report.lines.filter((p) => p.mine)).toHaveLength(5);
    expect(report.lines.filter((p) => !p.mine)).toHaveLength(5);
    for (const p of report.lines)
      expect(next.hltv.tallies[p.playerId]).toEqual([1, ...[p.rating, p.adr, p.kast, p.impact].map(x => Math.round(x * 100) / 100), p.clutches]);
    if (team === "furia") {
      expect(next.hltv.tallies["furia-fallen"]).toEqual([1, 1.02, 70.84, 70.36, 1, 1]);
      expect(next.hltv.tallies["mongolz-blitz"]).toEqual([2, 1.93, 132.95, 136.85, 1.95, 0]);
    }
    const rounds = F.quickRounds(report);
    expect(rounds.filter((r) => r.mine)).toHaveLength(scoreUser);
    expect(rounds.filter((r) => !r.mine)).toHaveLength(scoreOpponent);
    expect(rounds.at(-1)).toMatchObject({ scoreUser, scoreOpponent });
    expect(rounds.slice(0, -1).every(r => Math.max(r.scoreUser, r.scoreOpponent) < 13)).toBe(true);
    expect(rounds.map(r => r.userSide)).toEqual(rounds.map((_, i) => i < 12 ? "TR" : "CT"));
    expect(rounds.filter(r => r.pistol).map(r => r.round)).toEqual([1, 13]);
  });

  it("grava antes do primeiro round, recarrega no meio e bloqueia outra confirmação", () => {
    const shown = saturday();
    let disk = JSON.stringify(shown), writes = 0;
    const storage = { getItem: () => disk, setItem: (_: string, json: string) => { writes++; disk = json; } };
    const io = { load: () => F.loadFmCareer(storage), save: (s: F.FmCareerState) => F.saveFmCareer(s, storage) };
    const save = new ManagerSave(io), before = save.read().state!, key = keyOf(before);
    const id = confirmQuickMatch(save, before, key);
    const after = save.read().state!;
    expect(id).toBe(after.matchHistory[0].id);
    expect(confirmQuickMatch(save, before, key)).toBeNull();
    const midway = F.quickRounds(after.quickMatch!).slice(0, 6);
    const reload = new ManagerSave(io), restored = reload.read().state!;
    expect(restored.quickMatch).toEqual(after.quickMatch);
    expect(F.quickRounds(restored.quickMatch!).slice(0, 6)).toEqual(midway);
    expect(confirmQuickMatch(reload, restored, key)).toBeNull();
    expect(writes).toBe(1);
    expect(restored.matchHistory).toHaveLength(1);
    expect(restored.finances).toEqual(after.finances);
    expect(restored.hltv.tallies).toEqual(after.hltv.tallies);
    expect(JSON.stringify(restored.quickMatch).length).toBeLessThan(3000);
  });

  it("veto pela metade mantém a previsão e não joga antes da confirmação", () => {
    const s = F.stepFmVeto(saturday(), "de_mirage");
    const w = fmWeek(s);
    expect(w.vetoPending).toBe(true);
    expect(w.mapConfirmed).toBe(false);
    expect(s.matchHistory).toHaveLength(0);
    const save = new ManagerSave({ load: () => s, save: () => true });
    expect(confirmQuickMatch(save, s, keyOf(s))).toBeTruthy();
    expect(save.read().state!.matchHistory[0].mapId).toBe(w.mapId);
  });

  it("quem aceitou jogar sem gravar também assiste à simulação", () => {
    const s = saturday();
    const save = new ManagerSave({ load: () => s, save: () => false });
    save.keepSession();
    expect(confirmQuickMatch(save, s, keyOf(s))).toBe(save.read().state!.matchHistory[0].id);
  });

  it("falha de gravação impede animação e a nova tentativa escreve o mesmo resultado", () => {
    const s = saturday();
    const save = new ManagerSave({ load: () => s, save: () => false });
    expect(confirmQuickMatch(save, s, keyOf(s))).toBeNull();
    const after = save.read().state!;
    expect(after.matchHistory).toHaveLength(1);
    expect(save.retry()).toBe(false);
    expect(save.read().state).toBe(after);
  });
});
