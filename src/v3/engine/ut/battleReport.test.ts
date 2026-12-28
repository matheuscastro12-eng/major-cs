// O resumo da partida assistida: toda partida que a engine joga passa, e o que as regras não permitem é recusado.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapId, MapMeta } from '../../types.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import { battleReport, reportProblem } from './battleReport.ts';
import type { BattleReport } from './battleReport.ts';
import { reportOf } from './battleReport.testkit.ts';
import { runUtMatch } from './matchFlow.ts';
import { createSquadBattleMatch, createUtState, getActiveSquad } from './utEngine.ts';

const metaOf = (id: MapId) => JSON.parse(readFileSync(new URL(`../../../../public/maps3d/${id}_meta.json`, import.meta.url), 'utf8')) as MapMeta;
const SQUAD = ['a', 'b', 'c', 'd', 'e'];

describe('resumo da partida assistida', () => {
  it('aceita toda partida que a engine joga, nos sete mapas e nas quatro dificuldades', () => {
    let overtime = 0;
    // As sementes 1 e 11 vão à prorrogação: sem elas, a troca de lado depois do 24 ficaria sem prova.
    for (let i = 0; i < 14; i++) {
      const s = createUtState({ clubName: 'Clube', clubTag: 'CLB', seed: i + 1 }), mapId = MAP_IDS[i % MAP_IDS.length];
      const m = runUtMatch(createSquadBattleMatch(s, s.squadBattles[i % 4].id, mapId)!, metaOf(mapId));
      const sent = JSON.parse(JSON.stringify(battleReport(m))) as unknown, ids = getActiveSquad(s).map((c) => c.id);
      expect(reportProblem(sent, getUserScore(m), getOpponentScore(m), ids), `semente ${i + 1}`).toBeNull();
      // O placar trocado de lado não sai do mesmo resumo.
      expect(reportProblem(sent, getOpponentScore(m), getUserScore(m), ids)).not.toBeNull();
      overtime += Number(m.roundLog.length > 24);
    }
    expect(overtime).toBeGreaterThan(0);
  });

  it('recusa o que as regras não permitem', () => {
    const check = (change: (r: BattleReport) => void, us = 13, them = 7) => {
      const r = reportOf(13, 7, SQUAD);
      change(r);
      return reportProblem(r, us, them, SQUAD);
    };
    expect(check(() => {})).toBeNull();
    expect(reportProblem(undefined, 13, 7, SQUAD)).toMatch(/resumo/);
    expect(check((r) => r.rounds.pop())).toMatch(/número de rounds/);
    expect(check(() => {}, 13, 8)).toMatch(/número de rounds/);
    expect(check((r) => { r.rounds[0].won = true; r.rounds[0].fallen = 0; })).toMatch(/já tinha acabado|não somam/);
    expect(check((r) => { r.rounds[12].side = 'TR'; })).toMatch(/Round 13: lado/);
    expect(check((r) => { r.rounds[3].reason = 'BOMBA'; })).toMatch(/Round 4: explosão/);
    expect(check((r) => { r.rounds[9].reason = 'TEMPO'; })).toMatch(/Round 10: tempo/);
    expect(check((r) => { r.rounds[13].reason = 'DEFUSE'; })).toMatch(/Round 14: defuse/);
    expect(check((r) => { r.rounds[2].fallen = 3; })).toMatch(/Round 3: eliminado/);
    expect(check((r) => { r.rounds[12].eco = 'TR'; })).toMatch(/Round 13: eco/);
    expect(check((r) => { r.rounds[4].opened = true; })).toMatch(/primeiros abates/);
    expect(check((r) => { r.lines[0].cardId = 'z'; })).toMatch(/titulares/);
    expect(check((r) => { r.lines[1].cardId = 'a'; })).toMatch(/titulares/);
    expect(check((r) => { r.lines[0].kills = 60; })).toMatch(/abates/);
    expect(check((r) => { r.lines[0].kills = 2; r.lines[0].headshots = 2; })).toMatch(/abates/);
    expect(check((r) => { r.lines[0].headshots = 14; })).toMatch(/maior que os abates/);
    expect(check((r) => { r.lines[0].clutches = 14; })).toMatch(/Clutches/);
    expect(check((r) => { r.lines[0].kills = 1.5; })).toMatch(/possível/);
  });
});
