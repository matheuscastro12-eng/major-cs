// A mesa do portal: o que ela mostra tem de bater com o save, em qualquer semana, nos dois modos e em arquivo antigo.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { pass } from '../career/depth/testKit.ts';
import { createFmCareer, getFmWorldRanking, getUserClub } from '../career/fmCareer.ts';
import type { FmCareerState } from '../career/fmCareer.ts';
import { getFmDesk } from '../career/pressDesk.ts';
import { getSoloDesk, previewDesk } from '../solo/pressDesk.ts';
import { advanceSoloWeek, createSoloCareer, getSoloFixture, respondSoloOffer, simulateSoloMatch } from '../solo/soloCareer.ts';
import { absOf, byEvent, factOf, findMatch, frontPage, lastRound, looseResults, nextOf, rankingBoard, seasonWeekOf, starOf, topMatches, upsetGap } from './desk.ts';
import type { PortalDesk, PortalMatch } from './desk.ts';
import { createHltvPortal } from './hltvEngine.ts';

const pairOf = (m: PortalMatch) => m.sides.map((s) => s.clubId).sort().join('x');
/** Toda partida tem endereço próprio, dois lados diferentes e um placar que diz quem ganhou. */
function sane(desk: PortalDesk, clubId: string | null) {
  const all = [...desk.agenda, ...desk.results];
  expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
  for (const m of all) {
    expect(m.sides[0].clubId).not.toBe(m.sides[1].clubId);
    expect(m.mine).toBe(m.sides[0].clubId === clubId);
    expect(m.sides[1].clubId).not.toBe(clubId);
  }
  for (const m of desk.agenda) expect([m.absWeek >= desk.absWeek, m.won]).toEqual([true, null]);
  for (const m of desk.results) {
    expect(m.absWeek).toBeLessThanOrEqual(desk.absWeek);
    if (m.score) expect(m.score[m.won!]).toBeGreaterThan(m.score[1 - m.won!]);
  }
  // O mesmo par não aparece duas vezes na mesma rodada do mesmo evento.
  const rounds = all.map((m) => `${m.absWeek} ${m.event.name} ${m.stage ? `${m.stage.key} ${m.stage.round}` : m.id} ${pairOf(m)}`);
  expect(rounds.filter((r, i) => rounds.indexOf(r) !== i)).toEqual([]);
}

describe('a mesa do portal na carreira', () => {
  const weeks: FmCareerState[] = [createFmCareer('pain')];
  for (let i = 1; i < 12; i++) weeks.push(pass(weeks[i - 1]));

  it('na primeira semana há jogos marcados, com o nosso na frente, e nenhum resultado inventado', () => {
    const desk = getFmDesk(weeks[0]);
    sane(desk, 'pain');
    expect(desk.results).toEqual([]);
    expect(desk.agenda.length).toBeGreaterThanOrEqual(5);
    expect(nextOf(desk)!.sides[1].clubId).toBe(weeks[0].nextOpponentId);
    expect(desk.agenda[0].mine).toBe(true);
    expect(desk.events.filter((e) => e.status === 'AGORA' && e.mine)).toHaveLength(1);
  });

  it('toda partida do histórico aparece uma vez, com o placar dela, e quem venceu a final é o campeão do evento', () => {
    for (const s of weeks) {
      const desk = getFmDesk(s);
      sane(desk, 'pain');
      expect(getFmDesk(s)).toBe(desk);
      for (const m of s.matchHistory) {
        const found = findMatch(desk, m.id)!;
        expect([found.absWeek, found.score, found.won]).toEqual([absOf(m), [m.scoreUser, m.scoreOpponent], m.result === 'V' ? 0 : 1]);
        if (m.nodeId) expect(findMatch(desk, m.nodeId)).toBe(found);
      }
      for (const f of desk.results.filter((m) => m.stage?.round === 'F')) {
        expect(desk.events.find((e) => e.id === f.event.competitionId)?.champion?.clubId).toBe(f.sides[f.won!].clubId);
      }
    }
    const last = getFmDesk(weeks.at(-1)!);
    expect(last.results.some((m) => m.stage?.round === 'F')).toBe(true);
    // O circuito fora das chaves também conta, e não repete o que já veio delas.
    expect(last.results.some((m) => m.loose)).toBe(true);
  });

  it('as últimas partidas guardam a tabela, com as dez linhas e o melhor em campo entre elas', () => {
    const s = weeks.at(-1)!;
    const reports = s.hltv.reports!;
    expect(reports.length).toBe(Math.min(12, s.matchHistory.length));
    expect(reports.map((r) => r.matchId)).toEqual(s.matchHistory.slice(0, reports.length).map((m) => m.id));
    for (const r of reports) {
      expect(r.lines.map((l) => l[2]).sort()).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
      expect(r.lines.some((l) => l[0] === r.mvpId)).toBe(true);
    }
    expect(JSON.stringify(reports).length).toBeLessThan(12 * 1200);
  });

  it('a capa não conta o mesmo assunto duas vezes, em semana nenhuma', () => {
    for (const s of weeks) {
      const desk = getFmDesk(s);
      const { lead, medium, briefs } = frontPage(s.hltv.articles, desk.absWeek, 'pain');
      const shown = [lead!, ...medium, ...briefs];
      expect(new Set(shown.map((a) => a.id)).size).toBe(shown.length);
      const matches = shown.flatMap((a) => a.matchId ?? []);
      expect(new Set(matches).size).toBe(matches.length);
      const deals = shown.flatMap((a) => (a.fact?.kind === 'NEGOCIO' ? [a.fact.playerId] : []));
      expect(new Set(deals).size).toBe(deals.length);
      expect(shown.filter((a) => a.kind === 'CIRCUITO' && a.clubIds.includes('pain'))).toEqual([]);
      if (s.week > 2) expect(medium).toHaveLength(3);
    }
  });

  it('todo resultado e todo negócio publicados sabem o placar, o preço e de quem é a foto', () => {
    const s = weeks.at(-1)!;
    const desk = getFmDesk(s);
    for (const a of s.hltv.articles.filter((x) => x.matchId || x.kind === 'MERCADO' || x.kind === 'CIRCUITO')) {
      expect(factOf(a, desk)).not.toBeNull();
      expect(starOf(a, s.clubs, desk)).not.toBeNull();
    }
    const lead = s.hltv.articles.find((a) => a.matchId)!;
    const first = starOf(lead, s.clubs, desk)!;
    expect(starOf({ ...lead, headline: 'Sem nome', star: undefined }, s.clubs, desk, new Set([first.nick]))?.nick).not.toBe(first.nick);
  });

  it('save de antes das chaves, dos fatos e das tabelas abre com o que tem', () => {
    const s = weeks.at(-1)!;
    const old = JSON.parse(JSON.stringify({
      ...s, competitions: undefined, honours: undefined, depth: undefined,
      hltv: { ...s.hltv, reports: undefined, closedWeek: undefined, articles: s.hltv.articles.map((a) => ({ ...a, fact: undefined, star: undefined, day: undefined })) },
    })) as FmCareerState;
    const desk = getFmDesk(old);
    sane(desk, 'pain');
    expect(desk.results.filter((m) => m.mine)).toHaveLength(s.matchHistory.length);
    expect(nextOf(desk)?.sides[1].clubId ?? null).toBe(old.nextOpponentId);
    const told = old.hltv.articles.find((a) => a.matchId)!;
    expect(factOf(told, desk)?.kind).toBe('PLACAR');
  });

  it('o ranking mostra o topo e o clube da pessoa com quem está em volta dele', () => {
    const rows = getFmWorldRanking(weeks[0]);
    const seen = (rank: number) => rankingBoard(rows.map((r) => ({ ...r, isUser: r.rank === rank })));
    expect(seen(5).near).toEqual([]);
    expect(seen(10).near).toEqual([]);
    expect(seen(11).near.map((r) => r.rank)).toEqual([11, 12, 13]);
    expect(seen(16).near.map((r) => r.rank)).toEqual([15, 16, 17]);
    expect(seen(40).near.map((r) => r.rank)).toEqual([38, 39, 40]);
    expect(seen(1).next).toBeNull();
    const board = rankingBoard(rows);
    expect(board.mine!.clubId).toBe(getUserClub(weeks[0]).id);
    expect(board.next!.gap).toBeGreaterThan(0);
  });
});

describe('a mesa do portal fora da carreira de técnico', () => {
  it('na solo mostra o jogo do atleta, o que ele já jogou e a rodada do circuito', () => {
    let s = createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed: 5 });
    let played = 0;
    for (let i = 0; i < 20; i++) {
      const desk = getSoloDesk(s, getSoloFixture(s));
      sane(desk, s.contract?.clubId ?? null);
      const official = s.history.filter((r) => r.fixture.kind === 'OFICIAL' && r.clubId === s.contract?.clubId);
      for (const r of official) expect(findMatch(desk, r.id)!.score).toEqual([r.scoreUser, r.scoreOpponent]);
      played = official.length;
      if (s.offers.length) s = respondSoloOffer(s, s.offers[0].id, 'ACEITAR');
      s = advanceSoloWeek(simulateSoloMatch(s));
    }
    expect(played).toBeGreaterThan(0);
    expect(lastRound(getSoloDesk(s, getSoloFixture(s)))).toBeGreaterThan(1);
  });

  it('sem carreira, só o calendário', () => {
    const desk = previewDesk(REAL_CLUBS);
    expect([desk.agenda, desk.results, desk.deals, lastRound(desk), nextOf(desk)]).toEqual([[], [], [], null, null]);
    expect(desk.events.filter((e) => e.status === 'AGORA').length).toBeGreaterThan(1);
    const { lead, medium } = frontPage(createHltvPortal({ season: 1, week: 1, absWeek: 1, clubs: REAL_CLUBS, userClubId: null, protagonist: 'x' }).articles, 1);
    expect([lead, ...medium].every(Boolean)).toBe(true);
  });
});

describe('ordem e peso das partidas', () => {
  const side = (clubId: string, rank: number) => ({ clubId, name: clubId, tag: clubId, rank });
  const match = (id: string, tier: 1 | 2 | 3, ranks: [number, number], won: 0 | 1 | null, mine = false): PortalMatch => ({
    id, absWeek: 3, status: won === null ? 'AGENDA' : 'FIM', event: { name: `T${tier}`, tier, major: false, competitionId: null }, stage: null, bestOf: 3,
    sides: [side(`${id}a`, ranks[0]), side(`${id}b`, ranks[1])], score: won === null ? null : won ? [1, 2] : [2, 1], won, mine,
  });
  it('o nosso evento abre a lista, depois o de maior nível; o que vem sai do maior jogo para o menor, e o que acabou, na ordem em que chega', () => {
    const list = [match('x', 1, [3, 9], 0), match('y', 1, [2, 20], 1), match('z', 3, [31, 33], 0, true)];
    const ids = (matches: PortalMatch[]) => byEvent(matches).map((g) => [g.event.name, g.matches.map((m) => m.id)]);
    expect(ids(list)).toEqual([['T3', ['z']], ['T1', ['x', 'y']]]);
    expect(ids([match('x', 1, [9, 20], null), match('y', 1, [1, 2], null)])).toEqual([['T1', ['y', 'x']]]);
    expect(topMatches(list, 2).flatMap((g) => g.matches.map((m) => m.id))).toEqual(['z', 'y']);
    expect(upsetGap(list[1])).toBe(18);
    expect(upsetGap(list[0])).toBe(0);
  });
  it('resultado solto só entra se a chave não contou o mesmo par na semana', () => {
    const portal = {
      ...createHltvPortal({ season: 1, week: 1, absWeek: 1, clubs: REAL_CLUBS, userClubId: null, protagonist: 'x' }), closedWeek: 3,
      lastResults: [{ aId: 'xb', bId: 'xa', scoreA: 13, scoreB: 4, eventName: 'T1' }, { aId: 'k', bId: 'w', scoreA: 5, scoreB: 13, eventName: 'CBCS' }],
    };
    const loose = looseResults(portal, (id) => side(id, 1), [match('x', 1, [3, 9], 0)]);
    expect(loose.map((m) => [m.sides[0].clubId, m.won, m.loose])).toEqual([['k', 1, true]]);
  });
  it('a semana absoluta volta para temporada e semana', () => {
    for (const when of [{ season: 1, week: 1 }, { season: 1, week: 26 }, { season: 3, week: 7 }]) expect(seasonWeekOf(absOf(when))).toEqual(when);
  });
});
