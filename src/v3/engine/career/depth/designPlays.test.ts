// As jogadas do técnico no save: desenhar, copiar, mudar, tirar e trazer de volta, e o que o time sabe de cada uma.
import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../../../data/maps.ts';
import { findPlay, isOwnPlay, PLAY_ROLES, playSpots, playsOf, throwsOfPlay } from '../../../data/plays.ts';
import { NADE_POINTS } from '../../../data/nadePoints.ts';
import type { Play } from '../../../data/plays.ts';
import type { MapId, Side } from '../../../types.ts';
import { makeRng } from '../../../../engine/rng.ts';
import { blankPlay, changeOf, fitPlay, hoursOf, isSoundPlay, NADE_KINDS, nextSpots, OWN_LIMIT, SIDE_KINDS, sideSpots, siteSpot, studyPlay, walks, WAY_LIMIT } from '../../playDesign.ts';
import { swapToday } from './staff.ts';
import { BOUNDS, LOWER_BOUNDS, onFloor } from '../../../components/career/radarFloors.ts';
import * as F from '../fmCareer.ts';
import { career, quiet } from './testKit.ts';

const s = quiet(career('mibr'));
const rival = s.clubs.find((c) => c.id === s.nextOpponentId)!;
const SIDES: Side[] = ['TR', 'CT'];
const bookOf = (state: F.FmCareerState, play: Play) => F.getMapPlaybook(state, play.mapId).plays[play.side];
const own = (state: F.FmCareerState) => F.ownPlays(state)[F.ownPlays(state).length - 1];
const pick = <T>(rng: () => number, list: readonly T[]): T => list[Math.floor(rng() * list.length)];
/** Uma jogada sorteada só com o que o editor oferece: largada do lado, passo a passo, tipo e hora que cabem. */
function drawn(rng: () => number, mapId: MapId, side: Side): Play {
  const kind = pick(rng, SIDE_KINDS[side]), site = pick(rng, ['A', 'B'] as const), star = pick(rng, PLAY_ROLES);
  const base = { ...blankPlay(mapId, side), kind, site, star, name: `Treino ${Math.floor(rng() * 1000)}`, tempo: pick(rng, ['fast', 'mid', 'late'] as const) };
  const men = Object.fromEntries(PLAY_ROLES.map((role) => {
    const way = [pick(rng, sideSpots(mapId, side))];
    if (walks(base, role)) for (let i = Math.floor(rng() * 6); i > 0; i--) way.push(pick(rng, nextSpots(mapId, way[way.length - 1])));
    return [role, way];
  })) as Play['men'];
  const nades = PLAY_ROLES.flatMap((by) => NADE_KINDS.filter(() => rng() < 0.2).map((nade) => ({ by, kind: nade, at: pick(rng, sideSpots(mapId, side)), ...(pick(rng, hoursOf(base)) === 'early' && { early: true as const }) })));
  return fitPlay({ ...base, men, nades: nades.slice(0, 6) });
}

describe('jogadas do técnico no save', () => {
  it('a granada guarda o ponto exato, e o desenho com ponto estragado não entra', () => {
    for (const mapId of MAP_IDS) {
      const names = playSpots(mapId), points = NADE_POINTS[mapId];
      expect(points.length).toBeGreaterThan(80);
      expect(new Set(points.map((p) => p.spot.join())).size).toBe(points.length);
      for (const { at, spot } of points) {
        expect(names).toContain(at);
        const [l, t, r, b] = onFloor(mapId, at, 'upper') ? BOUNDS[mapId] : LOWER_BOUNDS[mapId]!;
        expect(spot.every(Number.isFinite) && spot[3] >= l && spot[3] <= r && spot[4] >= t && spot[4] <= b, `${mapId} ${at}`).toBe(true);
      }
    }
    const play = playsOf('de_mirage', 'TR')[1], [{ at, spot }] = NADE_POINTS.de_mirage;
    const draft = fitPlay({ ...F.drawnNow(s, play), name: 'Ponto exato', nades: [{ by: 'ENTRY', kind: 'smoke', at, spot }, { by: 'AWP', kind: 'flash', at }] });
    const mine = own(F.saveDesign(s, draft, { edit: play.id }));
    expect(mine.nades[0].spot).toEqual(spot);
    expect(isSoundPlay(mine)).toBe(true);
    expect(isSoundPlay({ ...mine, nades: [{ ...mine.nades[0], spot: [1, 2, null] }] })).toBe(false);
  });
  it('o dia que ensaia uma jogada segue com a versão nova dela; apagada, volta à mais crua do livro', () => {
    const play = playsOf('de_mirage', 'TR').find((p) => bookOf(s, p).includes(p.id) && p.id !== F.weakestPlay(s, 'de_mirage'))!, day = F.openDays(s)[1];
    const booked = F.bookPlay(s, play.id, day), lesson = (state: F.FmCareerState) => F.playLessons(state).find((l) => l.day === day)!.playId;
    expect(lesson(booked)).toBe(play.id);
    const edited = F.saveDesign(booked, { ...F.drawnNow(booked, play), name: 'Outra hora', tempo: play.tempo === 'fast' ? 'late' : 'fast' }, { edit: play.id }), mine = own(edited);
    expect(lesson(edited)).toBe(mine.id);
    expect(lesson(F.backToOriginal(edited, mine.id))).toBe(play.id);
    const gone = F.dropPlay(booked, play.id);
    expect(F.getWeeklySchedule(gone).blocks[day].playId).toBeUndefined();
    // A agenda inteira continua aceita: um dia com jogada apagada recusava a semana toda.
    expect(F.setWeeklySchedule(gone, [...F.getWeeklySchedule(gone).blocks])).not.toBe(gone);
  });
  it('a jogada mudada na semana da folga também vale no treino que volta na segunda', () => {
    const play = playsOf('de_mirage', 'TR').find((p) => bookOf(s, p).includes(p.id) && p.id !== F.weakestPlay(s, 'de_mirage'))!, day = F.openDays(s)[1];
    const resting = swapToday(F.bookPlay(s, play.id, day), day, { ...F.getWeeklySchedule(s).blocks[day], kind: 'DESCANSO', scrim: undefined, opponentId: undefined, playId: undefined });
    const back = (state: F.FmCareerState) => F.getWeeklySchedule(state).back!.find((b) => b.day === day)!.block.playId;
    expect(back(resting)).toBe(play.id);
    const edited = F.saveDesign(resting, { ...F.drawnNow(resting, play), name: 'Outra hora', tempo: play.tempo === 'fast' ? 'late' : 'fast' }, { edit: play.id });
    expect(back(edited)).toBe(own(edited).id);
    expect(back(F.dropPlay(resting, play.id))).toBeUndefined();
  });
  it('mudar uma da casa põe a cópia no lugar dela, custa domínio, e a original volta', () => {
    const play = playsOf('de_mirage', 'TR')[1], book = F.getMapPlaybook(s, 'de_mirage');
    const draft = fitPlay({ ...F.drawnNow(s, play), name: 'Palace com pressa', tempo: 'fast', nades: play.nades.slice(0, 4) });
    const n = F.saveDesign(s, draft, { edit: play.id }), mine = own(n);
    expect(mine).toMatchObject({ from: play.id, name: 'Palace com pressa' });
    expect(bookOf(n, play)).toEqual(bookOf(s, play).map((id) => (id === play.id ? mine.id : id)));
    const [was, now] = [F.levelOf(book, play.id), F.levelOf(F.getMapPlaybook(n, 'de_mirage'), mine.id)];
    expect(now).toBeLessThan(was);
    expect(now).toBeGreaterThan(F.DESIGN_LEVEL);
    expect(F.playsAgainst(n, rival, 'de_mirage').map((p) => p.play.id)).not.toContain(play.id);
    expect(F.isUsualBook(n, 'de_mirage')).toBe(true);
    const back = F.backToOriginal(n, mine.id);
    expect(bookOf(back, play)).toEqual(bookOf(s, play));
    expect(F.levelOf(F.getMapPlaybook(back, 'de_mirage'), play.id)).toBe(was);
  });

  it('do zero chega crua, aprende no treino e em campo, e a partida a leva junto', () => {
    const draft = { ...F.drawnNow(s, playsOf('de_nuke', 'TR')[1]), name: 'Minha' };
    const n = F.saveDesign(s, draft), mine = own(n);
    const level = (state: F.FmCareerState) => F.levelOf(F.getMapPlaybook(state, 'de_nuke'), mine.id);
    expect([level(n), F.playsAgainst(n, rival, 'de_nuke').find((p) => p.play.id === mine.id)!.mastery]).toEqual([F.DESIGN_LEVEL, 'RAW']);
    expect(level(F.learnPlay(n, mine.id, 9))).toBeGreaterThan(level(n) + 5);
    expect(level(F.creditPlays(n, 'de_nuke', [{ id: mine.id, total: 4, won: 2 }]))).toBeGreaterThan(level(n) + 3);
    const board = F.resolveTeamBoard(n, 'de_nuke', rival);
    expect(board.own).toEqual([mine]);
    expect(board.plays!.map((p) => p.id)).toContain(mine.id);
    expect(F.resolveTeamBoard(n, 'de_mirage', rival).own).toBeUndefined();
    const booked = F.bookPlay(n, mine.id);
    expect(F.playLessons(booked).map((l) => l.playId)).toContain(mine.id);
    // O dia marcado para uma jogada apagada vira o ensaio da mais crua do livro.
    const lessons = F.playLessons(F.dropPlay(booked, mine.id));
    expect(lessons.length).toBeGreaterThan(0);
    expect(lessons.map((l) => l.playId)).not.toContain(mine.id);
  });

  it('o limite por mapa e lado vale, e o livro nunca fica abaixo do mínimo', () => {
    const play = playsOf('de_train', 'TR')[1];
    let n = s;
    for (let i = 0; i < OWN_LIMIT; i++) n = F.saveDesign(n, { ...F.drawnNow(n, play), name: `Cópia ${i}` }, { copy: play.id });
    expect(F.designsLeft(n, 'de_train', 'TR')).toBe(0);
    expect(F.saveDesign(n, { ...play, name: 'Mais uma' }, { copy: play.id })).toBe(n);
    expect(F.designsLeft(n, 'de_train', 'CT')).toBe(OWN_LIMIT);
    for (const id of bookOf(n, play)) n = F.dropPlay(n, id);
    expect(bookOf(n, play).length).toBe(F.BOOK_SIZE.TR.min);
    expect(F.isLastPlay(n, bookOf(n, play)[0])).toBe(true);
  });

  it('desenho impossível não entra; aviso não impede', () => {
    const play = F.drawnNow(s, playsOf('de_dust2', 'TR')[1]);
    expect(F.saveDesign(s, { ...play, name: '' })).toBe(s);
    expect(F.saveDesign(s, { ...play, name: 'Sem lugar', men: { ...play.men, IGL: [] } })).toBe(s);
    expect(F.saveDesign(s, { ...play, name: 'Voo', men: { ...play.men, IGL: ['TSpawn', siteSpot('de_dust2', 'A')] } })).toBe(s);
    const bare = { ...play, name: 'Sem granada', nades: [] };
    expect(studyPlay(bare)).toMatchObject({ blocked: false, pp: expect.any(Number) });
    expect(studyPlay(bare).pp).toBeLessThan(0);
    expect(F.saveDesign(s, bare)).not.toBe(s);
  });

  it('copiar uma jogada batida não a deixa nova', () => {
    const play = playsOf('de_mirage', 'TR')[1];
    const known = F.creditPlays(s, 'de_mirage', [{ id: play.id, total: 6, won: 3 }]);
    const n = F.saveDesign(known, { ...F.drawnNow(known, play), name: 'Igualzinha' }, { copy: play.id });
    const fresh = (state: F.FmCareerState, id: string) => F.playsAgainst(state, rival, 'de_mirage').find((p) => p.play.id === id)!.reasons.find((r) => r.of === 'FRESH')!.pp;
    expect(fresh(n, own(n).id)).toBe(fresh(known, play.id));
  });

  it('propriedade: jogada desenhada ou mudada sai sempre andável, vai e volta do save, e apagar se desfaz', () => {
    const rng = makeRng(20261226);
    let saved = 0;
    for (let turn = 0; turn < 280; turn++) {
      const mapId = MAP_IDS[turn % MAP_IDS.length], side = SIDES[turn % 2];
      const base = pick(rng, playsOf(mapId, side));
      const draft = turn % 3 ? drawn(rng, mapId, side) : fitPlay({ ...F.drawnNow(s, base), name: 'Mexida', kind: pick(rng, SIDE_KINDS[side]), site: pick(rng, ['A', 'B'] as const) });
      for (const role of PLAY_ROLES) draft.men[role].forEach((at, i, way) => { if (i) expect(nextSpots(mapId, way[i - 1])).toContain(at); });
      expect(fitPlay(draft)).toEqual(draft);
      expect(changeOf(draft, draft)).toBe(0);
      const n = F.saveDesign(s, draft, turn % 3 ? {} : { edit: base.id });
      if (studyPlay(draft).blocked) { expect(n).toBe(s); continue; }
      saved++;
      const mine = own(n);
      expect(isSoundPlay(mine)).toBe(true);
      expect(Math.max(...PLAY_ROLES.map((r) => mine.men[r].length))).toBeLessThanOrEqual(WAY_LIMIT);
      expect(F.hydrateDepth(n)).toBe(n);
      const read = JSON.parse(JSON.stringify(n)) as F.FmCareerState;
      expect(F.hydrateDepth(read)).toEqual(n);
      const gone = F.dropPlay(n, mine.id);
      expect(F.livePlay(gone, mine.id)).toBeUndefined();
      expect(F.playOf(gone, mine.id)).toEqual(mine);
      const back = F.restorePlay(gone, mine.id), again = bookOf(n, mine).includes(mine.id) ? F.togglePlay(back, mine.id) : back;
      const [was, now] = [n, again].map((x) => F.getMapPlaybook(x, mapId));
      expect([[...now.plays[side]].sort(), now.mastery, now.moves, F.livePlay(again, mine.id)]).toEqual([[...was.plays[side]].sort(), was.mastery, was.moves, mine]);
    }
    expect(saved).toBeGreaterThan(60);
  });

  it('save com jogada quebrada abre sem ela, e save antigo abre igual', () => {
    expect(F.hydrateDepth(s)).toBe(s);
    const n = F.saveDesign(s, { ...F.drawnNow(s, playsOf('de_mirage', 'TR')[1]), name: 'Boa' }, { edit: playsOf('de_mirage', 'TR')[1].id }), mine = own(n);
    const torn = { ...n, depth: { ...n.depth!, ownPlays: [{ ...mine, men: { ...mine.men, AWP: ['LugarNenhum'] } }], droppedPlays: [...n.depth!.droppedPlays!, 'own-x-1'] } };
    const open = F.hydrateDepth(torn);
    expect(F.ownPlays(open)).toEqual([]);
    expect(bookOf(open, mine).some(isOwnPlay)).toBe(false);
    expect(bookOf(open, mine).length).toBeGreaterThanOrEqual(F.BOOK_SIZE.TR.min);
    expect(F.playsAgainst(open, rival, 'de_mirage').length).toBeGreaterThan(0);
  });

  it('a da casa é a régua: passa sem impedimento nem desconto, e só a dela é achada sem a lista', () => {
    for (const mapId of MAP_IDS) for (const side of SIDES) for (const play of playsOf(mapId, side)) {
      const study = studyPlay(fitPlay(play));
      expect([play.id, study.blocked, study.pp]).toEqual([play.id, false, 0]);
      expect(throwsOfPlay(play).length).toBe(play.nades.length);
    }
    expect(findPlay('own-mirage-1')).toBeUndefined();
  });
});
