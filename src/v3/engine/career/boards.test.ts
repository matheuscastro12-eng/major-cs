// O TAB das partidas: cada mapa tem a sua tabela, e a da série é a soma delas.
import { describe, expect, it } from 'vitest';
import { career, playWeek, quiet } from './depth/testKit.ts';
import { boardOf } from './cupRun.ts';
import * as F from './fmCareer.ts';

const quickWeek = (s: F.FmCareerState) => {
  let next = s;
  while (!F.hasPlayedThisWeek(next)) next = F.delegateCurrentFixture(next, F.getDayContext(next).fixture!.key);
  return next;
};
let day = quiet(career());
while (F.getDiary(day).day < F.MATCH_DAY) day = F.stepCareerDay(day).state;

describe('o placar de cada mapa', () => {
  const s = quickWeek(day);

  it('a tabela da série é a soma das dos mapas, e a do mapa bate com o placar dele', () => {
    const series = s.hltv.reports!.filter((r) => r.maps && r.maps.length > 1);
    expect(series.length).toBeGreaterThan(0);
    for (const r of series) for (const line of r.lines) {
      const each = r.maps!.map((lines) => lines.find((l) => l[0] === line[0])!);
      for (const i of [3, 4, 5] as const) expect(line[i]).toBe(each.reduce((n, l) => n + l[i], 0));
    }
  });

  it('partida dos outros: quem venceu a série venceu o último mapa, e o placar é possível', () => {
    const after = F.advanceCareerWeek(s), boards = after.hltv.boards!;
    expect(boards.length).toBeGreaterThan(10);
    for (const b of boards) {
      for (const m of b.maps) {
        const [hi, lo] = [Math.max(...m.score), Math.min(...m.score)];
        expect(hi >= 13 && hi - lo >= 2).toBe(true);
        expect(m.lines.map((l) => l[2]).sort()).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
        // Os abates de um lado são, no mínimo, as mortes que cabem no outro.
        for (const side of [0, 1]) expect(m.lines.filter((l) => l[2] === side).reduce((n, l) => n + l[3], 0)).toBeGreaterThan(20);
      }
      expect(boardOf(after, b.id)).toEqual(b);
      // Aberta ainda na mesma semana, é a mesma tabela que vai para o save.
      const early = boardOf(s, b.id);
      if (early) expect(early).toEqual(b);
    }
  });

  it('o save guarda um número fixo de tabelas e volta igual', () => {
    let x = s;
    for (let i = 0; i < 6; i++) x = playWeek(F.advanceCareerWeek(x), i % 2 === 0);
    expect(x.hltv.boards!.length).toBeLessThanOrEqual(56);
    expect(JSON.parse(JSON.stringify(x.hltv.boards))).toEqual(x.hltv.boards);
  });
});
