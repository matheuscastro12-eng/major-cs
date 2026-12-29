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
  it.each(["furia", "spirit", "navi", "galorys"])("o relatório de %s conta a mesma série do registro, até o último round de cada mapa", (team) => {
    const s = saturday(team);
    const next = F.delegateCurrentFixture(s, keyOf(s));
    const record = next.matchHistory[0], report = next.quickMatch!;
    const { scoreUser, scoreOpponent, bestOf = 1 } = record;
    expect(next.matchHistory).toHaveLength(1);
    expect(report.matchId).toBe(record.id);
    expect(report).toEqual(F.delegateCurrentFixture(s, keyOf(s)).quickMatch);
    const winners = report.lines.filter(p => p.mine === (scoreUser > scoreOpponent));
    expect(report.lines.find(p => p.playerId === report.mvpId)?.rating).toEqual(Math.max(...winners.map(p => p.rating)));
    expect(report.moraleDelta).toBe(Math.round(fmWeek(next).morale) - Math.round(fmWeek(s).morale));
    expect(report.lines.filter((p) => p.mine)).toHaveLength(5);
    expect(report.lines.filter((p) => !p.mine)).toHaveLength(5);
    const maps = record.maps ?? [record], played = report.maps ?? [{ mapId: record.mapId, rounds: report.rounds, start: report.start }];
    expect(played.map(m => m.mapId)).toEqual(maps.map(m => m.mapId));
    if (bestOf > 1) expect(Math.max(scoreUser, scoreOpponent)).toBe(F.winsNeeded(bestOf));
    // A média da série vezes os mapas é o que cada jogador soma na temporada.
    for (const p of report.lines) {
      const [games, rating] = next.hltv.tallies[p.playerId];
      expect(games).toBe(maps.length);
      expect(rating).toBeCloseTo(p.rating * maps.length, 1);
    }
    for (const [i, map] of played.entries()) {
      const rounds = F.quickRounds(map);
      expect(rounds.at(-1)).toMatchObject({ scoreUser: maps[i].scoreUser, scoreOpponent: maps[i].scoreOpponent });
      expect(rounds.slice(0, -1).every(r => Math.max(r.scoreUser, r.scoreOpponent) < 13)).toBe(true);
      expect(rounds.map(r => r.userSide)).toEqual(rounds.map((_, n) => (n < 12) === !map.start ? "TR" : "CT"));
      expect(rounds.filter(r => r.pistol).map(r => r.round)).toEqual([1, 13]);
    }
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
    expect(JSON.stringify(restored.quickMatch).length).toBeLessThan(9000);
  });

  it("veto pela metade mantém a previsão e não joga antes da confirmação", () => {
    const open = saturday(), mine = open.veto.available[0], s = F.stepFmVeto(open, mine);
    const w = fmWeek(s);
    expect(w.vetoPending).toBe(true);
    expect(w.mapConfirmed).toBe(false);
    expect(s.matchHistory).toHaveLength(0);
    const save = new ManagerSave({ load: () => s, save: () => true });
    expect(confirmQuickMatch(save, s, keyOf(s))).toBeTruthy();
    // O assistente termina o veto: o banimento feito continua valendo e os mapas saem do que restou.
    const m = save.read().state!.matchHistory[0],
      maps = (m.maps ?? [m]).map((x) => x.mapId);
    expect(maps).not.toContain(mine);
    expect(new Set(maps).size).toBe(maps.length);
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
