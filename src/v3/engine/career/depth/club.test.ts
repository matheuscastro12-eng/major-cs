import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../../../data/maps.ts';
import { PLAY_ROLES, playById, playSpots, playsOf } from '../../../data/plays.ts';
import { REAL_CLUBS } from '../../../data/realTeams.ts';
import type { MapId, PlayerRole } from '../../../types.ts';
import { ATTR } from '../../career.ts';
import * as F from '../fmCareer.ts';
import { PRIMARY_ATTRIBUTE, rollStaffCandidates } from './staffPool.ts';
import { advance, career, expectHealthy, patch, playSeries, playWeek, quiet, setPlayers, starters } from './testKit.ts';
import type { StaffCandidate } from './types.ts';

const opponentOf = (s: F.FmCareerState) => F.getNextFmOpponent(s)!;

describe('livro de táticas', () => {
  it('existe para os sete mapas, com âncoras titulares', () => {
    const s = career();
    expect(F.getPlaybooks(s).map((b) => b.mapId)).toEqual(MAP_IDS);
    const { ctAnchors } = F.getMapPlaybook(s, 'de_nuke');
    expect(starters(s).map((p) => p.id)).toContain(ctAnchors.A);
    expect(ctAnchors.A).not.toBe(ctAnchors.B);
  });

  it('cada jogada tem o seu domínio, e o do mapa é a média do livro', () => {
    const s = career();
    const book = F.getMapPlaybook(s, 'de_mirage');
    expect([book.plays.TR.length, book.plays.CT.length]).toEqual([F.BOOK_SIZE.TR.usual, F.BOOK_SIZE.CT.usual]);
    const all = [...book.plays.TR, ...book.plays.CT];
    expect(book.familiarity).toBeCloseTo(all.reduce((n, id) => n + F.levelOf(book, id), 0) / all.length, 1);
    // Fora do livro ninguém ensaiou nada.
    const outside = playsOf('de_mirage', 'TR').filter((p) => !all.includes(p.id));
    for (const p of outside) expect(F.levelOf(book, p.id)).toBeLessThan(Math.min(...all.map((id) => F.levelOf(book, id))));
    const more = F.togglePlay(s, outside[0].id);
    expect(F.getMapPlaybook(more, 'de_mirage').plays.TR).toContain(outside[0].id);
    expect(F.getMapPlaybook(more, 'de_mirage').familiarity).toBeLessThan(book.familiarity);
    expect(F.getMapPlaybook(more, 'de_nuke')).toEqual(F.getMapPlaybook(s, 'de_nuke'));
    // O livro não fica vazio nem leva o catálogo inteiro.
    const thin = book.plays.TR.reduce((n, id) => F.togglePlay(n, id), s);
    expect(F.getMapPlaybook(thin, 'de_mirage').plays.TR).toHaveLength(F.BOOK_SIZE.TR.min);
    const fat = playsOf('de_mirage', 'TR').reduce((n, p) => (F.getMapPlaybook(n, 'de_mirage').plays.TR.includes(p.id) ? n : F.togglePlay(n, p.id)), s);
    expect(F.getMapPlaybook(fat, 'de_mirage').plays.TR).toHaveLength(F.BOOK_SIZE.TR.max);
    expect(F.setMapPlaybook(s, 'de_mirage', { ctAnchors: { A: 'ninguem', B: null } })).toBe(s);
  });

  it('trocar homem ou lugar custa domínio só naquela jogada, e o assistente devolve o desenho sem apagar o que o time aprendeu', () => {
    const s = career();
    const [id] = F.getMapPlaybook(s, 'de_mirage').plays.TR;
    const play = playById(id)!;
    const [igl, entry] = [F.playCast(s, play).IGL, F.playCast(s, play).ENTRY];
    const swapped = F.movePlay(s, id, 'IGL', { who: entry });
    expect(F.playCast(swapped, play)).toMatchObject({ IGL: entry, ENTRY: igl });
    const level = (n: F.FmCareerState, of = id) => F.levelOf(F.getMapPlaybook(n, 'de_mirage'), of);
    expect(level(swapped)).toBe(level(s) - F.MOVE_COST);
    expect(level(swapped, F.getMapPlaybook(s, 'de_mirage').plays.TR[1])).toBe(level(s, F.getMapPlaybook(s, 'de_mirage').plays.TR[1]));
    const moved = F.movePlay(swapped, id, 'AWP', { spot: 'Underpass' });
    expect(F.playSpotsNow(play, F.getMapPlaybook(moved, 'de_mirage')).AWP).toBe('Underpass');
    expect(F.movePlay(moved, id, 'AWP', { spot: 'Underpass' })).toBe(moved);
    expect(F.movePlay(moved, id, 'AWP', { spot: 'lugar nenhum' })).toBe(moved);
    expect([F.isUsualBook(s, 'de_mirage'), F.isUsualBook(moved, 'de_mirage')]).toEqual([true, false]);
    const back = F.resetBook(moved, 'de_mirage');
    expect([F.isUsualBook(back, 'de_mirage'), level(back)]).toEqual([true, level(moved)]);
  });

  it('treinar uma jogada ensina muito dela, a scrim ensina um pouco de todas, e livro grande dilui', () => {
    const s = career();
    const { TR } = F.getMapPlaybook(s, 'de_nuke').plays;
    const level = (n: F.FmCareerState, id: string) => F.levelOf(F.getMapPlaybook(n, 'de_nuke'), id);
    const day = (n: F.FmCareerState, block: F.TrainingBlock) => F.runScheduleDay(F.setTrainingBlock(n, 0, block), 0);
    const drilled = day(s, { kind: 'UTILITARIO', playId: TR[1] });
    expect(level(drilled, TR[1]) - level(s, TR[1])).toBeGreaterThan(8);
    expect(level(drilled, TR[2])).toBe(level(s, TR[2]));
    const scrim = day(s, { kind: 'SCRIM', mapId: 'de_nuke' });
    const each = level(scrim, TR[1]) - level(s, TR[1]);
    expect(each).toBeGreaterThan(0);
    expect(each).toBeLessThan((level(drilled, TR[1]) - level(s, TR[1])) / 2);
    const big = playsOf('de_nuke', 'TR').reduce((n, p) => (F.getMapPlaybook(n, 'de_nuke').plays.TR.includes(p.id) ? n : F.togglePlay(n, p.id)), s);
    expect(level(day(big, { kind: 'SCRIM', mapId: 'de_nuke' }), TR[1]) - level(big, TR[1])).toBeLessThan(each);
  });

  it('a partida ensina o que saiu, conta os rounds dela e a semana parada enferruja', () => {
    const s = Array.from({ length: F.MATCH_DAY }).reduce<F.FmCareerState>((n) => F.stepCareerDay(n).state, quiet(career()));
    const played = F.delegateCurrentFixture(s, F.getDayContext(s).fixture!.key);
    const [record] = played.matchHistory;
    const map = record.maps?.[0].mapId ?? record.mapId;
    const book = F.getMapPlaybook(played, map);
    const seen = Object.entries(book.tally ?? {});
    expect(seen.length).toBeGreaterThan(2);
    for (const [id, { total, won, last }] of seen) {
      expect([playById(id)!.mapId, won <= total, last.total <= total]).toEqual([map, true, true]);
      expect(F.levelOf(book, id)).toBeGreaterThan(F.levelOf(F.getMapPlaybook(s, map), id));
    }
    const top = F.learnPlay(s, seen[0][0], 60);
    const level = (n: F.FmCareerState) => F.levelOf(F.getMapPlaybook(n, map), seen[0][0]);
    const idle = F.rustPlays(top);
    expect(level(idle)).toBeLessThan(level(top));
    expect(level(idle)).toBeGreaterThan(level(s));
  });

  it('save com um esquema por lado abre com jogadas, a mesma familiaridade e as posições que o técnico tinha mudado', () => {
    const s = career();
    const book = F.getMapPlaybook(s, 'de_nuke');
    const five = F.orderedStarters(s);
    const usual = MAP_UNIT_POSITIONS.de_nuke.tr;
    const old = {
      ...s,
      depth: { ...F.getDepth(s), playbooks: { de_nuke: { mapId: 'de_nuke', ctSetup: 'RETAKE_HEAVY', trSetup: 'SPLIT_MID', ctAnchors: book.ctAnchors, pistol: { CT: 'STACK_SURPRESA', TR: 'DEFAULT_ESPACADO' }, antiEco: 'AGRESSIVO', familiarity: 71 } } },
      tactics: { byMap: { de_nuke: { TR: { pace: 'AGRESSIVO', assignments: Object.fromEntries(five.map((p, i) => [p.id, i === 1 ? 'Secret' : usual[i]])) } } } },
    } as unknown as F.FmCareerState;
    const now = F.migrateFmCareer(JSON.parse(JSON.stringify(old)) as F.FmCareerState);
    const next = F.getMapPlaybook(now, 'de_nuke');
    expect([next.plays.TR.length, next.plays.CT.length]).toEqual([F.BOOK_SIZE.TR.usual, F.BOOK_SIZE.CT.usual]);
    // O que o time já jogava ele sabe um pouco mais, e o resto fica na média de antes.
    expect(next.familiarity).toBeGreaterThanOrEqual(71);
    expect(next.familiarity).toBeLessThan(74);
    expect(next).toMatchObject({ ctAnchors: book.ctAnchors, pistol: { CT: 'STACK_SURPRESA', TR: 'DEFAULT_ESPACADO' }, antiEco: 'AGRESSIVO' });
    // Os donos de sempre com os bombs trocados voltam para os seus; o que o técnico escolheu fica.
    const owned = (ctAnchors: F.MapPlaybook['ctAnchors']) => {
      const depth = { ...old.depth, playbooks: { de_nuke: { ...old.depth!.playbooks.de_nuke, ctAnchors } } } as F.FmCareerState['depth'];
      return F.getMapPlaybook(F.migrateFmCareer(JSON.parse(JSON.stringify({ ...old, depth })) as F.FmCareerState), 'de_nuke').ctAnchors;
    };
    expect(owned({ A: book.ctAnchors.B, B: book.ctAnchors.A })).toEqual(book.ctAnchors);
    const mine = { A: five[0].id, B: five[1].id };
    expect(owned(mine)).toEqual(mine);
    // A dupla que se repete é a do padrão de antes, mesmo com a função de um deles mudada desde então. Onde o técnico decidiu, fica.
    const maps = ['de_nuke', 'de_mirage', 'de_dust2'] as const;
    const everywhere = { ...old, prepDays: { 'book-de_mirage': 3 }, depth: { ...old.depth, playbooks: Object.fromEntries(maps.map((mapId) => [mapId, { ...old.depth!.playbooks.de_nuke, mapId, ctAnchors: mine }])) } } as unknown as F.FmCareerState;
    const opened = F.migrateFmCareer(JSON.parse(JSON.stringify(everywhere)) as F.FmCareerState);
    expect(maps.map((mapId) => F.getMapPlaybook(opened, mapId).ctAnchors)).toEqual([book.ctAnchors, mine, F.getMapPlaybook(s, 'de_dust2').ctAnchors]);
    expect(F.resolveFmSidePlan(now, 'de_nuke', 'TR')).toEqual({ pace: 'AGRESSIVO' });
    const first = playById(next.plays.TR[0])!;
    const slot = Object.entries(F.playCast(now, first)).find(([, id]) => id === five[1].id)![0] as keyof typeof first.men;
    expect(F.playSpotsNow(first, next)[slot]).toBe('Secret');
    // Abrir de novo não mexe em mais nada, e a semana continua.
    expect(F.migrateFmCareer(now)).toBe(now);
    expectHealthy(playWeek(now, true));
  });

  /** A posição de cada titular na jogada, na ordem das funções. */
  const spotsOf = (s: F.FmCareerState, mapId: MapId, playId = F.getMapPlaybook(s, mapId).plays.CT[0]) => {
    const play = playById(playId)!, men = F.playCast(s, play), at = F.playSpotsNow(play, F.getMapPlaybook(s, mapId));
    return F.orderedStarters(s).map((p) => at[PLAY_ROLES.find((role) => men[role] === p.id)!]);
  };

  it('quem nunca mexeu na prancheta de CT recebe a de hoje, mesmo tendo trocado o ritmo ou vendido alguém; quem mexeu num homem fica com os cinco', () => {
    const s = career(), five = F.orderedStarters(s);
    const before: Record<MapId, string[]> = {
      de_mirage: ['Jungle', 'SnipersNest', 'Stairs', 'CTSpawn', 'BombsiteB'], de_inferno: ['Library', 'Arch', 'Pit', 'Ruins', 'BombsiteB'],
      de_dust2: ['CTSpawn', 'MidDoors', 'ARamp', 'UnderA', 'BombsiteB'], de_ancient: ['CTSpawn', 'TopofMid', 'House', 'Alley', 'BombsiteB'],
      de_anubis: ['Heaven', 'TunnelStairs', 'Tunnel', 'PalaceInterior', 'BombsiteB'], de_nuke: ['Heaven', 'Garage', 'Hell', 'Ramp', 'BombsiteB'],
      de_train: ['CTSpawn', 'Tunnels', 'Connector', 'Entrance', 'BombsiteB'],
    };
    for (const mapId of MAP_IDS) {
      const now = MAP_UNIT_POSITIONS[mapId].ct;
      const open = (spots: (string | null)[]) => F.migrateFmCareer({ ...s, tactics: { byMap: { [mapId]: { CT: {
        pace: 'LENTO', assignments: Object.fromEntries(five.map((p, i) => [p.id, spots[i]]).filter(([, spot]) => spot)),
      } } } } } as unknown as F.FmCareerState);
      for (const usual of [before[mapId], now]) {
        expect(spotsOf(open(usual), mapId)).toEqual(now);
        expect(F.resolveFmSidePlan(open(usual), mapId, 'CT')).toEqual({ pace: 'LENTO' });
        expect(spotsOf(open(usual.map((spot, i) => (i === 3 ? null : spot))), mapId)).toEqual(now);
        const mine = usual.map((spot, i) => (i === 3 ? 'BombsiteB' : spot));
        expect(spotsOf(open(mine), mapId)).toEqual(mine);
      }
    }
  });

  it('é a função que decide o lugar, em qualquer clube; quem entra assume o dela, e função repetida cobre a que ficou sem ninguém', () => {
    for (const { id } of REAL_CLUBS) for (const mapId of MAP_IDS) expect(spotsOf(career(id), mapId), `${id} ${mapId}`).toEqual(MAP_UNIT_POSITIONS[mapId].ct);
    const s = career(), lurker = starters(s).find((p) => p.role === 'LURKER')!, bench = F.getUserClub(s).players.find((p) => !p.isStarter)!;
    const swap = (role: PlayerRole) => setPlayers(s, (p) => (p.id === lurker.id ? { isStarter: false } : p.id === bench.id ? { isStarter: true, role } : {}));
    const hold = playById(F.getMapPlaybook(s, 'de_train').plays.CT[0])!;
    expect(F.playCast(swap('LURKER'), hold)).toEqual({ ...F.playCast(s, hold), LURKER: bench.id });
    const twoAwps = F.playCast(swap('AWP'), hold), was = F.playCast(s, hold);
    expect(new Set(Object.values(twoAwps))).toEqual(new Set(starters(swap('AWP')).map((p) => p.id)));
    expect([twoAwps.IGL, twoAwps.ENTRY, twoAwps.ANCHOR]).toEqual([was.IGL, was.ENTRY, was.ANCHOR]);
  });

  it('o lugar fica onde o técnico pôs, na metade do mapa que é do lado dele', () => {
    const s = career();
    for (const mapId of MAP_IDS) for (const side of ['TR', 'CT'] as const) {
      const [id] = F.getMapPlaybook(s, mapId).plays[side], play = playById(id)!, mine = F.sideSpots(mapId, side);
      // Sempre há mais lugar do que homem, e o TR não espera dentro do bomb.
      expect(mine.length, `${mapId} ${side}`).toBeGreaterThan(PLAY_ROLES.length);
      const { siteA, siteB } = MAP_UNIT_POSITIONS[mapId];
      if (side === 'TR') expect(mine.filter((spot) => spot === siteA || spot === siteB)).toEqual([]);
      // O que uma jogada do lado já usa está sempre na lista.
      for (const p of playsOf(mapId, side)) for (const role of PLAY_ROLES) expect(mine).toContain(p.men[role][0]);
      for (const spot of playSpots(mapId)) {
        if (spot === play.men.LURKER[0]) continue;
        const next = F.movePlay(s, id, 'LURKER', { spot });
        if (mine.includes(spot)) expect(F.playSpotsNow(play, F.getMapPlaybook(next, mapId)).LURKER).toBe(spot);
        else expect(next).toBe(s);
      }
    }
  });

  it('livro mais dominado rende mais em campo, no pistol e contra eco', () => {
    const s = career();
    const known = F.learnBook(F.learnBook(F.learnBook(s, s.selectedMapId, 60), s.selectedMapId, 60), s.selectedMapId, 60);
    const values = (n: F.FmCareerState) => { const v = F.cheapValues(n, opponentOf(n), n.selectedMapId); return [v.pistol.CT, v.pistol.TR, v.antiEco]; };
    values(known).forEach((v, i) => expect(v).toBeGreaterThan(values(s)[i]));
    expect(F.estimateFmWinProbability(known)!).toBeGreaterThan(F.estimateFmWinProbability(s)!);
  });
});

describe('anti-strat', () => {
  it('lê o rival, vale na série inteira contra ele e é gasto na partida', () => {
    // Série longa só tem mapa certo com o veto fechado.
    const s = F.completeFmVeto(career());
    const map = s.selectedMapId;
    const ready = F.studyRival(s);
    const plan = F.getActiveAntiStrat(ready)!;
    expect(plan).toMatchObject({ opponentId: s.nextOpponentId, mapId: map, status: 'ATIVO' });
    expect(plan.strengths.length).toBeGreaterThan(1);
    expect(plan.tendencies.length).toBeGreaterThan(1);
    expect(F.demoSessionsLeft(ready)).toBe(F.demoSessionsLeft(s) - 1);
    // O que se descobre fica: outra sessão acha outro vício no mesmo plano.
    const seen = (n: F.FmCareerState) => F.getRevealedVices(n, 'ADVERSARIO').length;
    expect(seen(ready)).toBeGreaterThan(seen(s));
    const again = F.studyRival({ ...ready, demoRoom: { ...ready.demoRoom, sessionsUsed: 0 } });
    expect(seen(again)).toBeGreaterThan(seen(ready));
    expect(F.getActiveAntiStrat(again)!.id).toBe(plan.id);

    // Quem estudou já sai com a melhor resposta de cada mapa; contra outro time ela não existe.
    const answer = (n: F.FmCareerState, id = map, rival = opponentOf(n)) => F.chosenAnswer(n, rival, id);
    expect(answer(s)).toBeNull();
    for (const id of MAP_IDS) expect(answer(ready, id)).toEqual(F.rivalAnswers(ready, opponentOf(ready), id)[0]);
    const stranger = s.clubs.find((c) => c.id !== s.userClubId && c.id !== s.nextOpponentId)!;
    expect(answer(ready, map, stranger)).toBeNull();
    expect(F.startFmCareerMatch(ready).liveMatch!.prep).toContainEqual(answer(ready)!.card);
    expect(F.estimateFmWinProbability(ready)!).toBeGreaterThan(F.estimateFmWinProbability(s)!);

    const after = playSeries(ready, true);
    expect(F.getActiveAntiStrat(after)).toBeNull();
    expect(F.getDepth(after).antiStratPlans[0].status).toBe('CONSUMIDO');
  });

  it('plano não usado vence na virada', () => {
    const s = F.studyRival({ ...career(), lastMatchAbsWeek: null });
    const skipped = F.openDepthWeek({ ...s, week: s.week + 1 }, false);
    expect(F.getDepth(skipped).antiStratPlans[0].status).toBe('EXPIRADO');
  });
});

describe('comissão', () => {
  it('candidato entra com atributos, ocupa a vaga e pode ser demitido', () => {
    const s = career();
    const { candidates } = F.getStaffMarket(s);
    expect(new Set(candidates.map((c) => c.role)).size).toBe(4);
    const [first, second] = candidates.filter((c) => c.role === 'ANALISTA_DEMO');
    const hired = F.hireStaffCandidate(s, second.id);
    expect(F.staffLevel(hired, 'ANALISTA_DEMO')).toBe(second.level);
    expect(F.getStaffAttributes(hired).analise).toBe(second.attributes.analise);
    expect(hired.finances.monthlyStaffK).toBe(second.salaryK);
    expect(F.getUserClub(hired).balanceK).toBe(50000 - second.signingFeeK);
    expect(F.hireStaffCandidate(hired, first.id)).toBe(hired);
    // Subir de nível não troca a pessoa.
    const up = F.hireOrUpgradeStaff(hired, 'ANALISTA_DEMO').staff[0];
    expect(up).toMatchObject({ name: second.name, level: second.level + 1, salaryK: second.salaryK + 2 });
    expect(up.attributes!.analise).toBeGreaterThan(second.attributes.analise);
    const fired = F.fireStaffMember(hired, 'ANALISTA_DEMO');
    expect(fired.staff).toEqual([]);
    expect(F.getUserClub(hired).balanceK - F.getUserClub(fired).balanceK).toBe(second.salaryK * 2);
    expect(F.fireStaffMember(fired, 'ANALISTA_DEMO')).toBe(fired);
  });

  it('o preço sobe com o que o cargo faz, e número sem efeito não entra na ficha', () => {
    const all = Array.from({ length: 40 }, (_, i) => rollStaffCandidates('teste', i)).flat();
    const own = (c: StaffCandidate) => c.attributes[PRIMARY_ATTRIBUTE[c.role]];
    for (const a of all) {
      expect(Object.keys(a.attributes)).toEqual(['tatica', 'analise', 'psicologia', 'scouting']);
      for (const b of all) {
        if (a.role !== b.role || a.level !== b.level || own(a) <= own(b)) continue;
        expect(a.salaryK).toBeGreaterThanOrEqual(b.salaryK);
        expect(a.signingFeeK).toBeGreaterThanOrEqual(b.signingFeeK);
      }
    }
  });

  it('o mercado de comissão renova a cada quatro semanas', () => {
    const s = career();
    const ids = (n: F.FmCareerState) => F.getStaffMarket(n).candidates.map((c) => c.id);
    expect(ids(advance(s, 3))).toEqual(ids(s));
    expect(ids(advance(s, 4))).not.toEqual(ids(s));
  });
});

describe('agenda, scrim, burnout e jetlag', () => {
  const week = (...kinds: F.TrainingBlockKind[]): F.TrainingBlock[] => kinds.map((kind) => ({ kind }));

  it('scrim contra time real: valida o rival, registra o placar e ensina o mapa', () => {
    const s = career();
    const rival = s.clubs.find((c) => F.canScrimAgainst(s, c.id).ok)!;
    expect(F.canScrimAgainst(s, s.nextOpponentId!).ok).toBe(false);
    expect(F.scheduleScrim(s, 1, s.nextOpponentId!, 'de_nuke')).toBe(s);
    expect(F.scheduleScrim(s, 7, rival.id, 'de_nuke')).toBe(s);
    const ran = F.runWeeklySchedule(F.scheduleScrim(s, 1, rival.id, 'de_nuke'));
    const [scrim] = F.getDepth(ran).scrims;
    expect(scrim).toMatchObject({ opponentId: rival.id, mapId: 'de_nuke' });
    expect(scrim.roundsUser + scrim.roundsOpponent).toBe(24);
    expect(F.getMapPlaybook(ran, 'de_nuke').familiarity).toBeGreaterThan(F.getMapPlaybook(s, 'de_nuke').familiarity);
    expect(F.getStarterPairs(ran)[0].affinity).toBeGreaterThanOrEqual(F.getStarterPairs(s)[0].affinity);
  });

  it('roda uma vez por semana, e já nasce ligada', () => {
    const s = career();
    expect(F.getDepth(F.runWeeklySchedule(s)).schedule.lastRunAbsWeek).toBe(1);
    const ran = F.runWeeklySchedule(F.setWeeklySchedule(s, week('UTILITARIO', 'UTILITARIO', 'DEMO_REVIEW', 'BOOTCAMP', 'MEDIA_DAY')));
    expect(F.runWeeklySchedule(ran)).toBe(ran);
    expect(F.canRunSchedule(ran)).toBe(false);
    expect(ran.weeklyPlan.proficiency.utility).toBeGreaterThan(s.weeklyPlan.proficiency.utility);
    expect(ran.hltv.fanSupport).toBeGreaterThan(s.hltv.fanSupport);
    const auto = F.setWeeklySchedule(s, week('SCRIM', 'SCRIM', 'SCRIM', 'SCRIM', 'SCRIM'));
    expect(F.getDepth(advance(auto)).schedule.lastRunAbsWeek).toBe(1);
    expect(F.setWeeklySchedule(s, week('SCRIM'))).toBe(s);
  });

  it('burnout tira mira e consistência na partida e avisa uma vez; descanso alivia', () => {
    const s = setPlayers(career(), () => ({ fatigue: 95 }));
    const id = starters(s)[0].id;
    const burn = (risk: number) => patch(s, { condition: Object.fromEntries(F.getUserClub(s).players.map((p) => [p.id, { burnoutRisk: risk, jetlag: 0 }])) });
    const player = starters(s)[0];
    const worn = burn(90);
    const [fresh, tired] = [burn(10), worn].map((n) => F.getEffectiveAttributes(n, player));
    expect(tired[ATTR.AIM]).toBeLessThan(fresh[ATTR.AIM]);
    expect(tired[ATTR.CONSISTENCIA]).toBeLessThan(fresh[ATTR.CONSISTENCIA]);
    expect(tired[ATTR.UTILITARIO]).toBe(fresh[ATTR.UTILITARIO]);
    const skill = (n: F.FmCareerState) => F.startFmCareerMatch(n).liveMatch!.units.find((u) => u.id === id)!.skill;
    expect(skill(worn)).toBeLessThan(skill(burn(10)));
    expect(F.estimateFmWinProbability(worn)!).toBeLessThan(F.estimateFmWinProbability(burn(10))!);

    const alerts = (n: F.FmCareerState) => n.inbox.filter((m) => m.subject.startsWith('Risco de burnout')).length;
    const crossed = F.advanceCondition(burn(69));
    expect(alerts(crossed)).toBe(1);
    expect(alerts(F.advanceCondition(crossed))).toBe(1);
    const rested = F.runWeeklySchedule(F.setWeeklySchedule(worn, week('DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO')));
    expect(F.getPlayerCondition(rested, player).burnoutRisk).toBeLessThan(75);
  });

  it('LAN em outro fuso dá jetlag; em casa, não; psicólogo acelera a volta', () => {
    const s = career();
    const player = starters(s)[0];
    const jetlag = (n: F.FmCareerState) => F.getPlayerCondition(n, player).jetlag;
    const abroad = Array.from({ length: 26 }, (_, i) => ({ ...s, week: i + 1 })).find((n) => F.timezoneOfWeek(n) !== -3)!;
    const flown = F.applyTravel(abroad);
    expect(jetlag(flown)).toBeGreaterThan(20);
    expect(F.applyTravel(flown)).toBe(flown);
    const rio = { ...s, week: 12 };
    expect(F.timezoneOfWeek(rio)).toBe(-3);
    expect(F.applyTravel(rio)).toBe(rio);
    const alone = jetlag(F.advanceCondition(flown));
    expect(alone).toBeLessThan(jetlag(flown));
    const doctor = F.hireOrUpgradeStaff(flown, 'PSICOLOGO');
    expect(jetlag(F.advanceCondition(doctor))).toBeLessThanOrEqual(alone);
  });

  it('duas temporadas com agenda ligada mantêm o save saudável', () => {
    const s = F.setWeeklySchedule(career('pain'), week('SCRIM', 'UTILITARIO', 'AIM_DM', 'DEMO_REVIEW', 'DESCANSO'));
    const end = advance(s, 52);
    expectHealthy(end);
    expect(end.season).toBe(3);
  });
});
