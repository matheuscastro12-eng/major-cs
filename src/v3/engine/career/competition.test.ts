import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek, getCalendarWeek, SEASON_CALENDAR } from '../../data/tournaments.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { advance, career, expectHealthy, playSeries, playWeek } from './depth/testKit.ts';

const ID = F.majorIdOf(1, 'austin');
const setRank = (s: FmCareerState, points: number): FmCareerState => ({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, vrsPoints: points } : c)) });
/** Semana 8, fase suíça do Major Austin, com o clube convidado. */
const atMajor = () => advance(career('vitality'), 7);

describe('evento da semana', () => {
  it('abre com o campo do formato, o clube inscrito uma vez e o primeiro adversário saído da chave', () => {
    const s = career('furia');
    const t = getActiveTournamentForWeek(s)!;
    const v = F.getCompetitionView(s, F.competitionIdOf(1, t))!;
    expect(v.status).toBe('UPCOMING');
    expect(v.field).toHaveLength(F.FORMATS[t.format!].size);
    expect(new Set(v.field.map((f) => f.clubId)).size).toBe(v.field.length);
    const fixture = F.currentFixtureNode(s)!;
    expect(fixture.node.slots).toContain(s.userClubId);
    expect(s.nextOpponentId).toBe(fixture.opponentId);
    expect(s.veto.format).toBe(`BO${fixture.bestOf}`);
    expect(F.getDayContext(s).fixture).toMatchObject({ key: fixture.node.id, bestOf: fixture.bestOf });
  });

  it('vencer tudo leva à taça, com colocação, prêmio e história; o próximo adversário sempre sai da chave', () => {
    let s = career('furia');
    const id = F.currentCompetitionId(s)!;
    const seen: string[] = [];
    while (!F.hasPlayedThisWeek(s)) {
      const fixture = F.currentFixtureNode(s)!;
      expect(s.nextOpponentId).toBe(fixture.opponentId);
      expect(s.veto.format).toBe(`BO${fixture.bestOf}`);
      expect(seen).not.toContain(fixture.node.id);
      seen.push(fixture.node.id);
      s = playSeries(s, true);
      expect(seen.length).toBeLessThan(12);
    }
    const v = F.getCompetitionView(s, id)!;
    expect(v).toMatchObject({ status: 'CHAMPION', phase: 'CLOSED', championId: 'furia', place: [1, 1] });
    expect(v.matches.map((m) => m.nodeId)).toEqual(seen);
    expect(s.matchHistory[0].place).toEqual([1, 1]);
    expect(s.matchHistory[0].prizeK).toBeGreaterThan(0);
    expect(s.matchHistory.slice(1).every((m) => m.prizeK === 0)).toBe(true);
    expect(s.honours!.filter((h) => h.id === id)).toHaveLength(1);
    expect(s.news.some((n) => n.title.startsWith('FURIA é campeão'))).toBe(true);
    expectHealthy(s);
  });

  it('perder tudo acaba a semana antes da taça e o evento segue até o campeão', () => {
    const s = playWeek(career('furia'), false);
    const id = s.matchHistory[0].competitionId!;
    expect(F.getCompetitionView(s, id)!.status).toBe('ELIMINATED');
    expect(F.startFmCareerMatch(s)).toBe(s);
    const next = advance(s);
    expect(F.getCompetitionView(next, id)!.championId).toBeTruthy();
    expect(F.getCompetitionView(next, id)!.championId).not.toBe('furia');
  });

  it('todo mapa da série entra no registro, e a série só fecha com a maioria deles', () => {
    let s = career('furia');
    while (F.currentFixtureNode(s)!.bestOf === 1) s = playSeries(s, true);
    const before = s.matchHistory.length;
    s = F.finishFmCareerMatch(...map(s, true));
    expect(s.matchHistory).toHaveLength(before);
    expect(F.openSeries(s)).toMatchObject({ user: 1, opponent: 0 });
    expect(F.hasPlayedThisWeek(s)).toBe(false);
    s = F.finishFmCareerMatch(...map(s, false));
    expect(F.openSeries(s)).toMatchObject({ user: 1, opponent: 1 });
    const live = F.startFmCareerMatch(s).liveMatch!;
    expect(live.venueContext!.series).toMatchObject({ bestOf: 3, map: 3, user: 1, opponent: 1 });
    expect(live.mapId).toBe(s.veto.pickedMaps[2]);
    s = F.finishFmCareerMatch(...map(s, true));
    expect(s.matchHistory[0]).toMatchObject({ bestOf: 3, scoreUser: 2, scoreOpponent: 1, result: 'V' });
    expect(s.matchHistory[0].maps).toHaveLength(3);
    expect(new Set(s.matchHistory[0].maps!.map((m) => m.mapId)).size).toBe(3);
  });

  it('evento de duas semanas: quem segue vivo volta aos playoffs, quem caiu vai para outro evento', () => {
    const start = advance(career('vitality'), 1);
    expect(getActiveTournamentForWeek(start)!.name).toBe('IEM Katowice');
    const id = F.currentCompetitionId(start)!;
    const through = playWeek(start, true);
    expect(F.getCompetitionView(through, id)!.status).toBe('QUALIFIED');
    const second = advance(through);
    expect(getActiveTournamentForWeek(second)).toMatchObject({ name: 'IEM Katowice', opensAt: getActiveTournamentForWeek(start)!.id });
    expect(F.currentCompetitionId(second)).toBe(id);
    expect(F.getCompetitionView(playWeek(second, true), id)!.status).toBe('CHAMPION');
    const out = advance(playWeek(start, false));
    expect(getActiveTournamentForWeek(out)?.name).not.toBe('IEM Katowice');
  });

  it('quem muda de posição no meio do evento continua inscrito nele', () => {
    const s = career('furia');
    const t = getActiveTournamentForWeek(s)!;
    const sunk = { ...s, clubs: s.clubs.map((c) => (c.id === 'furia' ? { ...c, vrsRank: 40, tier: 3 as const } : c)) };
    expect(getActiveTournamentForWeek(sunk)!.id).toBe(t.id);
  });
});

/** O mapa aberto já encerrado, com o vencedor pedido. */
function map(s: FmCareerState, won: boolean): Parameters<typeof F.finishFmCareerMatch> {
  const open = F.startFmCareerMatch(s);
  const m = open.liveMatch!;
  const tr = m.userSide === 'TR';
  return [open, { ...m, scoreTR: won === tr ? 13 : 7, scoreCT: won === tr ? 7 : 13, finished: true, winner: won ? 'USER' : 'OPPONENT' }];
}

describe('Major', () => {
  it('convida os 32 do corte do ranking e guarda a lista', () => {
    const s = advance(career('vitality'), 6);
    expect(getCalendarWeek(6).cutFor).toBe('austin');
    expect(s.majorInvites).toMatchObject({ cycle: 'austin' });
    expect(s.majorInvites!.clubIds).toHaveLength(32);
    expect(s.majorSpot).toBe('austin');
    const major = advance(s);
    expect(F.getCompetitionView(major, ID)!.field.map((f) => f.clubId).sort()).toEqual([...s.majorInvites!.clubIds].sort());
  });

  it('fora do top 32 no corte, não joga; e o Major acontece sem o clube', () => {
    let s = advance(career('vitality'), 5);
    s = advance(setRank(s, 60));
    expect(s.majorSpot).toBeNull();
    s = advance(s);
    expect(getActiveTournamentForWeek(s)?.kind).not.toBe('MAJOR');
    expect(F.getCompetitionView(s, ID)).toMatchObject({ status: 'ABSENT', phase: 'SWISS' });
    s = advance(s, 2);
    expect(F.getCompetitionView(s, ID)).toMatchObject({ phase: 'CLOSED', status: 'ABSENT' });
    expect(s.honours!.find((h) => h.id === ID)!.place).toBeUndefined();
  });

  it('o seed decide a fase de entrada, e a campanha perfeita vai do suíço à taça', () => {
    let s = atMajor();
    const seed = F.getCompetitionView(s, ID)!.field.findIndex((f) => f.clubId === 'vitality');
    expect(F.currentFixtureNode(s)!.node.stage).toBe(seed < 8 ? 2 : seed < 16 ? 1 : 0);
    s = playWeek(s, true);
    expect(s.majorRun).toMatchObject({ stage: 'LEGENDS', eliminated: false });
    s = advance(s);
    expect(F.currentFixtureNode(s)).toMatchObject({ bestOf: 3, node: { round: 'QF' } });
    s = playSeries(playSeries(s, true), true);
    expect(F.currentFixtureNode(s)).toMatchObject({ bestOf: 5, node: { round: 'F' } });
    expect(s.veto.format).toBe('BO5');
    expect(F.startFmCareerMatch(s).liveMatch!.venueContext).toMatchObject({ stakes: 'FINAL', major: true });
    s = playSeries(s, true);
    expect(s.matchHistory[0]).toMatchObject({ bestOf: 5, scoreUser: 3, place: [1, 1], prizeK: 500 });
    expect(s.majorRun!.stage).toBe('CHAMPIONS');
    expect(s.majorStickers.totalK).toBe(1200);
  });

  it('quem cai no suíço não joga a semana dos playoffs', () => {
    const s = advance(playWeek(atMajor(), false));
    expect(getActiveTournamentForWeek(s)?.kind).not.toBe('MAJOR');
    expect(F.getCompetitionView(s, ID)!.status).toBe('ELIMINATED');
  });
});

describe('compatibilidade', () => {
  it('save sem chave joga a semana como um jogo só e volta ao formato novo na semana seguinte', () => {
    const now = career('furia');
    const old: FmCareerState = { ...now, competitions: undefined, honours: undefined, entry: undefined, aliveIn: undefined, series: undefined };
    const played = playSeries(old, true);
    expect(F.hasPlayedThisWeek(played)).toBe(true);
    expect(played.matchHistory[0].nodeId).toBeUndefined();
    const next = advance(played);
    expect(F.currentFixtureNode(next)).not.toBeNull();
  });

  it('save que chegou aos playoffs do Major sem a chave ganha uma em que o clube passou', () => {
    const s = advance(playWeek(atMajor(), true));
    const old: FmCareerState = { ...advance(playWeek(atMajor(), true), 0), competitions: [{ id: ID, season: 1, eventIds: [], field: [], nodes: [], phase: 'SWISS' }] };
    const next = advance(old);
    expect(getActiveTournamentForWeek(next)?.majorStage).toBe('LEGENDS');
    expect(F.currentFixtureNode(next)!.node.round).toBe(F.currentFixtureNode(s)!.node.round);
  });

  it('id de rota inválido, pausa e temporada futura não abrem nada', () => {
    const s = career('furia');
    for (const id of ['x', 't2-major-austin', 't1-major-paris', 't1-w10-player-break']) expect(F.getCompetitionView(s, id)).toBeNull();
    for (const { tournaments } of SEASON_CALENDAR) for (const t of tournaments) {
      if (t.kind !== 'PAUSA') expect(F.getCompetitionView(s, F.competitionIdOf(1, t))!.stages.length).toBeGreaterThan(0);
    }
  });

  it('uma temporada inteira em lote termina com um campeão por evento e o save cabe no limite', () => {
    const s = advance(career('furia'), 26);
    expectHealthy(s);
    const ids = s.honours!.map((h) => h.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['t1-major-austin', 't1-major-shanghai', 't1-major-budapest']));
    expect(s.competitions!.length).toBeLessThanOrEqual(12);
    expect(JSON.stringify(s).length).toBeLessThan(1_800_000);
  });
});
