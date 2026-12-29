// As páginas da partida, do time e do jogador: só o que o save guardou, e o que elas mostram fecha com o placar.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { advanceCareerWeek, createFmCareer, findPlayer } from '../career/fmCareer.ts';
import type { FmCareerState } from '../career/fmCareer.ts';
import { getFmDesk, getFmMatch } from '../career/pressDesk.ts';
import { getSoloDesk, getSoloMatch, getSoloPlayer, getSoloPressClubs } from '../solo/pressDesk.ts';
import { getSoloFixture, getSoloSquadStatus, SOLO_PLAYER_ID } from '../solo/soloCareer.ts';
import { playerOf, turnOf } from './desk.ts';
import type { PortalMatch } from './desk.ts';
import { fiveOf, halvesOf, playerSheet, teamSheet } from './pages.ts';
import { shortOn } from './shorts.ts';
import { soloAsStarter } from './testKit.ts';

const sum = (list: { score: [number, number] }[]) => list.reduce(([a, b], x) => [a + x.score[0], b + x.score[1]], [0, 0]);
const playsIn = (m: PortalMatch, clubId: string) => m.sides.some((s) => s.clubId === clubId);

describe('metades do mapa', () => {
  it('de doze em doze e, na prorrogação, de três em três, trocando de lado', () => {
    const rounds = 'U'.repeat(7) + 'O'.repeat(5) + 'O'.repeat(7) + 'U'.repeat(5) + 'UUU' + 'OOU';
    const halves = halvesOf(rounds)!;
    expect(halves.map((h) => h.score)).toEqual([[7, 5], [5, 7], [3, 0], [1, 2]]);
    expect(halves.slice(0, 2).map((h) => h.side)).toEqual(['TR', 'CT']);
    expect(halves[2].side).not.toBe(halves[3].side);
    expect(halvesOf(rounds, 'CT')!.map((h) => h.side)).toEqual(halves.map((h) => (h.side === 'TR' ? 'CT' : 'TR')));
    expect(halvesOf('')).toBeNull();
  });
});

describe('as páginas na carreira', () => {
  const start = createFmCareer('pain');
  let last: FmCareerState = start;
  for (let i = 1; i < 11; i++) last = advanceCareerWeek(last);
  const s = last;
  const desk = getFmDesk(s);
  const world = { clubs: s.clubs, desk, portal: s.hltv };

  it('a partida nossa tem os mapas, a tabela, o melhor em campo e o que ela valeu, e tudo fecha com o placar', () => {
    for (const r of s.hltv.reports!) {
      const sheet = getFmMatch(s, r.matchId)!, m = sheet.match, record = s.matchHistory.find((x) => x.id === r.matchId)!;
      expect(sheet.lines).toHaveLength(10);
      expect(sheet.lines.some((l) => l[0] === sheet.mvpId)).toBe(true);
      expect([sheet.prizeK, sheet.vrsDelta]).toEqual([record.prizeK, record.vrsDelta]);
      if (m.bestOf === 1) expect(sheet.maps.map((x) => x.score)).toEqual([m.score]);
      else expect([0, 1].map((i) => sheet.maps.filter((x) => x.score[i] > x.score[1 - i]).length)).toEqual(m.score);
      for (const map of sheet.maps) if (map.halves) expect(sum(map.halves)).toEqual(map.score);
    }
    expect(s.hltv.reports!.some((r) => getFmMatch(s, r.matchId)!.maps.every((x) => x.halves))).toBe(true);
  });

  it('passadas doze partidas, ficam os mapas, sem tabela inventada; a dos outros abre com o TAB de cada mapa', () => {
    const old = getFmMatch(s, s.matchHistory.at(-1)!.id)!;
    expect(s.matchHistory.length).toBeGreaterThan(12);
    expect([old.lines, old.mvpId, old.maps.length > 0]).toEqual([[], null, true]);
    for (const m of desk.results.filter((x) => !x.mine && !x.loose).slice(0, 20)) {
      const theirs = getFmMatch(s, m.id)!;
      expect(theirs.lines).toHaveLength(10);
      expect(theirs.lines.some((l) => l[0] === theirs.mvpId)).toBe(true);
      expect(theirs.prizeK).toBeUndefined();
      // Os mapas somados dão a série, e quem venceu a partida venceu mais mapas.
      const won = theirs.maps.filter((x) => x.score![0] > x.score![1]).length;
      expect(won > theirs.maps.length / 2).toBe(m.won === 0);
      for (const map of theirs.maps) expect(map.lines).toHaveLength(10);
      expect(theirs.lines[0][3]).toBe(theirs.maps.reduce((n, map) => n + map.lines!.find((l) => l[0] === theirs.lines[0][0])![3], 0));
    }
    expect(getFmMatch(s, 'nunca-existiu')).toBeNull();
  });

  it('o caminho até a partida só tem o que veio antes dela, com o time na frente', () => {
    for (const m of desk.results.filter((x) => x.stage).slice(0, 120)) {
      const { path, meetings, others } = getFmMatch(s, m.id)!;
      path.forEach((list, i) => {
        for (const x of list) {
          expect([x.sides[0].clubId, x.event.name]).toEqual([m.sides[i].clubId, m.event.name]);
          expect(x.absWeek < m.absWeek || turnOf(x) < turnOf(m)).toBe(true);
        }
      });
      for (const x of meetings) expect([x.id === m.id, x.sides[0].clubId, playsIn(x, m.sides[1].clubId), x.absWeek <= m.absWeek]).toEqual([false, m.sides[0].clubId, true, true]);
      for (const x of others) expect([x.event.name, x.stage?.round]).toEqual([m.event.name, m.stage!.round]);
    }
    // Antes de jogar vale o que cada um fez em qualquer campeonato.
    const soon = desk.agenda.find((m) => m.mine)!;
    // Num circuito de 160 clubes o adversário pode não ter jogado ainda: só aí a lista fica vazia.
    getFmMatch(s, soon.id)!.path.forEach((list, i) => {
      const { clubId } = soon.sides[i];
      expect([clubId, list.length > 0]).toEqual([clubId, desk.results.some((m) => playsIn(m, clubId))]);
    });
    expect(getFmMatch(s, soon.id)!.path[0].length).toBeGreaterThan(0);
  });

  it('o time mostra os cinco, o retrospecto do que está listado e as notícias dele', () => {
    for (const club of s.clubs) {
      const sheet = teamSheet(club.id, world)!;
      expect(sheet.starters).toHaveLength(5);
      const ratings = sheet.starters.map((x) => x.numbers.rating);
      expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
      expect(sheet.record[0] + sheet.record[1]).toBe(sheet.results.length);
      expect(sheet.results.every((m) => m.sides[0].clubId === club.id && (m.won === 0) === (!m.score || m.score[0] > m.score[1]))).toBe(true);
      expect(sheet.news.every((a) => a.clubIds.includes(club.id) || !!shortOn(a, club.id))).toBe(true);
    }
    expect(teamSheet('nunca-existiu', world)).toBeNull();
  });

  it('o jogador tem a média da temporada, as linhas que a tabela guardou e nenhuma notícia repetida', () => {
    const mine = findPlayer(s, s.hltv.reports![0].lines.find((l) => l[2] === 1)![0])!;
    const sheet = playerSheet(mine, world)!;
    expect(sheet.numbers).toMatchObject({ basis: 'TEMPORADA', maps: s.hltv.tallies[mine.player.id][0] });
    expect(sheet.numbers.rating).toBeCloseTo(s.hltv.tallies[mine.player.id][1] / sheet.numbers.maps);
    expect(sheet.games[0]).toMatchObject({ kills: s.hltv.reports![0].lines.find((l) => l[0] === mine.player.id)![3] });
    expect(sheet.games.every((g) => g.match.sides[0].clubId === 'pain')).toBe(true);
    expect([sheet.results, sheet.mates.some((x) => x.player.id === mine.player.id)]).toEqual([[], false]);
    expect(new Set(sheet.news.map((a) => a.id)).size).toBe(sheet.news.length);
    // De quem não jogou contra nós, os jogos do clube.
    const met = new Set(s.hltv.reports!.flatMap((r) => r.lines.map((l) => l[0])));
    const far = s.clubs.find((c) => c.players.every((p) => !met.has(p.id)))!;
    const other = playerSheet({ player: far.players[0], club: far }, world)!;
    expect(other.games.length + other.results.length).toBeGreaterThan(0);
    expect(other.games.every((g) => !g.match.mine)).toBe(true);
  });

  it('sem mapa na temporada, os números são os de carreira e dizem isso; sem clube, a página abre', () => {
    const first = { clubs: start.clubs, desk: getFmDesk(start), portal: start.hltv };
    const { player } = playerSheet(findPlayer(start, start.clubs[0].players[0].id), first)!;
    expect(playerSheet(findPlayer(start, player.id), first)!.numbers).toMatchObject({ basis: 'CARREIRA', maps: 0, rating: player.stats.rating, clutches: null });
    expect(playerSheet({ player, club: null }, first)).toMatchObject({ club: null, mates: [], results: [] });
    expect(playerSheet(null, first)).toBeNull();
    expect(playerOf(player.nick, [null], start.clubs)?.id).toBe(player.id);
  });

  it('save sem tabelas e sem rounds abre a mesma partida com o placar', () => {
    const old = JSON.parse(JSON.stringify({ ...s, quickMatch: undefined, hltv: { ...s.hltv, reports: undefined } })) as FmCareerState;
    old.matchHistory = old.matchHistory.map((m) => ({ ...m, maps: undefined }));
    const { id } = old.matchHistory[0], sheet = getFmMatch(old, id)!;
    expect([sheet.lines, sheet.maps.length, sheet.maps[0].halves]).toEqual([[], 1, null]);
  });
});

describe('as páginas na solo', () => {
  const saves = soloAsStarter(24), s = saves[saves.length - 1];

  it('titular, o atleta joga na vaga da função dele; fora disso, os cinco do clube não mudam', () => {
    for (const save of saves) {
      const status = getSoloSquadStatus(save), clubs = getSoloPressClubs(save), club = clubs.find((c) => c.id === save.contract?.clubId);
      if (club) {
        const five = fiveOf(clubs, club.id, save.hltv).map((x) => x.player);
        expect(five).toHaveLength(5);
        expect(five.filter((p) => p.id === SOLO_PLAYER_ID)).toHaveLength(status === 'TITULAR' || status === 'ESTRELA' ? 1 : 0);
        expect(new Set(five.map((p) => p.role)).size).toBe(new Set(REAL_CLUBS.find((c) => c.id === club.id)!.players.filter((p) => p.isStarter).map((p) => p.role)).size);
      }
    }
  });

  it('a página dele traz os jogos do registro; a partida, o mapa e a linha dele', () => {
    const fixture = getSoloFixture(s), desk = getSoloDesk(s, fixture);
    const me = getSoloPlayer(s, fixture, SOLO_PLAYER_ID)!;
    const official = s.history.filter((r) => desk.results.some((m) => m.id === r.id));
    expect(me.games!.map((g) => [g.kills, g.assists, g.deaths])).toEqual(official.slice(0, 12).map((r) => [r.kills, null, r.deaths]));
    const [r] = official, sheet = getSoloMatch(s, fixture, r.id)!;
    expect(sheet.maps).toEqual([{ mapId: r.mapId, score: [r.scoreUser, r.scoreOpponent], halves: null }]);
    expect([sheet.lines, sheet.athlete]).toEqual([[], { nick: 'faísca', kills: r.kills, deaths: r.deaths, adr: r.adr, kast: r.kast, rating: r.rating, mvp: r.mvp }]);
    // Rodada do circuito é só placar: não tem página.
    expect(getSoloMatch(s, fixture, desk.results.find((m) => m.loose)!.id)).toBeNull();
    expect(getSoloPlayer(s, fixture, REAL_CLUBS[0].players[0].id)?.club?.id).toBe(REAL_CLUBS[0].id);
    expect(getSoloPlayer(s, fixture, 'nunca-existiu')).toBeNull();
  });
});
