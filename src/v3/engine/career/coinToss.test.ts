// A moeda do veto e a faca de cada mapa: nem sempre é o clube que abre a mesa, e nem todo mapa começa de TR.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { getOpponentScore, getUserScore, tickLiveMatch } from '../liveMatch.ts';
import { MAP_IDS } from '../../data/maps.ts';
import type { MapMeta } from '../../types.ts';
import { career } from './depth/testKit.ts';
import * as F from './fmCareer.ts';

const weeks = REAL_CLUBS.slice(0, 40).map((c) => career(c.id)).filter((s) => s.nextOpponentId);

describe('a moeda do veto', () => {
  it('ora o clube abre, ora o rival, e o passo dele já vem feito', () => {
    const theirs = weeks.filter((s) => s.veto.steps.length);
    expect(theirs.length / weeks.length).toBeGreaterThan(0.25);
    expect(theirs.length / weeks.length).toBeLessThan(0.75);
    for (const { veto } of theirs) expect([veto.steps.length, veto.steps[0].by, veto.steps[0].action, veto.nextTurn]).toEqual([1, 'CT', 'BAN', 'USER']);
  });

  it('o veto fecha com cada mapa usado uma vez, quem quer que comece', () => {
    for (const s of weeks) {
      const { veto } = F.completeFmVeto(s);
      expect(veto.completed).toBe(true);
      expect(veto.steps.map((x) => x.mapId).toSorted()).toEqual([...MAP_IDS].toSorted());
      const [us, them] = ['TR', 'CT'].map((by) => veto.steps.filter((x) => x.by === by).length);
      expect(us).toBe(them);
    }
  });

  it('abrir o mesmo save dá a mesma moeda', () => expect(career('furia').veto).toEqual(career('furia').veto));
});

describe('a faca', () => {
  const live = weeks.map((s) => F.startFmCareerMatch(F.completeFmVeto(s)).liveMatch!);

  it('os cinco do clube seguem sendo os primeiros, dos dois lados', () => {
    const ct = live.filter((m) => m.start);
    expect(ct.length / live.length).toBeGreaterThan(0.25);
    expect(ct.length / live.length).toBeLessThan(0.75);
    for (const m of live) {
      expect(m.userSide).toBe(m.start ?? 'TR');
      expect(m.units.map((u) => u.side === m.userSide)).toEqual([...Array(5).fill(true), ...Array(5).fill(false)]);
      expect(m.units.filter((u) => u.hasC4).map((u) => u.side)).toEqual(['TR']);
    }
  });

  it('começando de CT, a partida vai até o fim, vira de lado e fica no registro como foi', () => {
    const s = F.completeFmVeto(weeks.find((x) => F.startFmCareerMatch(F.completeFmVeto(x)).liveMatch!.start)!);
    const opened = F.startFmCareerMatch(s);
    let m = { ...opened.liveMatch!, speed: 4 as const };
    const meta = JSON.parse(readFileSync(`public/maps3d/${m.mapId}_meta.json`, 'utf8')) as MapMeta;
    const sides: string[] = [];
    for (let i = 0; i < 60_000 && !m.finished; i++) {
      sides[m.round - 1] ??= m.userSide;
      m = tickLiveMatch(m, 0.5, meta) as typeof m;
    }
    expect(m.finished).toBe(true);
    const next = F.finishFmCareerMatch({ ...opened, liveMatch: m }, m);
    const map = next.series?.maps[0] ?? { ...next.quickMatch!, scoreUser: next.matchHistory[0].scoreUser, scoreOpponent: next.matchHistory[0].scoreOpponent };
    const rounds = F.quickRounds(map);
    expect(rounds.map((r) => r.userSide)).toEqual(sides);
    expect(rounds.at(-1)).toMatchObject({ scoreUser: getUserScore(m), scoreOpponent: getOpponentScore(m) });
  }, 60_000);
});
