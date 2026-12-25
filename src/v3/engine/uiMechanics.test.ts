// Etapa D1: o que a tela precisou e os blocos A, B e C ainda não tinham. Pick'Em do Major, Seleção da Semana, suíço de treino e grafite manual.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../data/realTeams.ts';
import type { HighlightClip, LiveMatchState, MapMeta } from '../types.ts';
import * as F from './career/fmCareer.ts';
import { addGraffiti, sprayHighlight } from './immersion/graffiti.ts';
import {
  canStillPick, draftBoard, emptyPicks, isBoardFull, lockBoard, majorField, MAX_PICK_POINTS, nextMajor, PICK_BUCKETS, PICK_RULES, saveBoard, scoreBoard,
  settleBoards, simulateMajorSwiss, togglePick,
} from './immersion/pickemBoard.ts';
import type { PickemBoard, PickemWorld } from './immersion/pickemBoard.ts';
import { clutchOffer, closeClutchOffer, createClutchChallenge, MAX_CLUTCH_OFFERS } from './minigames/matchMinigames.ts';
import { bulletsLeft } from './render3d/broadcast.ts';
import * as U from './ut/utEngine.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const mirage = metaFiles['/public/maps3d/de_mirage_meta.json'];

const world = (change: Partial<PickemWorld> = {}): PickemWorld => ({
  season: 1, week: 5, majorSpot: null, majorRun: null, clubs: REAL_CLUBS, userClubId: 'furia', seed: 'teste', playedThisWeek: false, ...change,
});
const fill = (board: PickemBoard): PickemBoard => {
  let next = board;
  let at = 0;
  for (const bucket of PICK_BUCKETS) for (let i = 0; i < PICK_RULES[bucket].size; i++) next = togglePick(next, bucket, board.field[at++]);
  return next;
};

describe("Pick'Em do Major", () => {
  it('a tabela suíça fecha: 8 passam, 8 caem, e a mesma semente repete', () => {
    const field = majorField(REAL_CLUBS, null, false);
    for (const seed of ['a', 'b', 'c', 'd']) {
      const table = simulateMajorSwiss(field, REAL_CLUBS, seed, null);
      expect(table.filter((t) => t.wins === 3)).toHaveLength(8);
      expect(table.filter((t) => t.losses === 3)).toHaveLength(8);
      expect(table.filter((t) => t.wins === 3 && t.losses === 0)).toHaveLength(2);
      expect(table.filter((t) => t.wins === 0)).toHaveLength(2);
      expect(simulateMajorSwiss(field, REAL_CLUBS, seed, null)).toEqual(table);
    }
  });

  it('a tabela nunca contradiz a campanha do usuário', () => {
    const field = majorField(REAL_CLUBS, null, false);
    for (const clubId of [field[0], field[15]]) {
      for (const advanced of [true, false]) {
        const mine = simulateMajorSwiss(field, REAL_CLUBS, 'x', { clubId, advanced }).find((t) => t.clubId === clubId)!;
        expect(mine.wins === 3).toBe(advanced);
      }
    }
  });

  it('um clube por balde, balde cheio recusa e só a cartela completa trava', () => {
    const board = draftBoard([], world())!;
    expect(board).toMatchObject({ cycle: 'austin', locked: false });
    expect(board.field).toHaveLength(16);
    const [a, b, c] = board.field;
    let next = togglePick(togglePick(board, 'INVICTO', a), 'INVICTO', b);
    expect(togglePick(next, 'INVICTO', c)).toBe(next);
    next = togglePick(next, 'ZERADO', a);
    expect(next.picks).toEqual({ ...emptyPicks(), INVICTO: [b], ZERADO: [a] });
    expect(lockBoard(next).locked).toBe(false);
    const full = fill(board);
    expect(isBoardFull(full)).toBe(true);
    const locked = lockBoard(full);
    expect(locked.locked).toBe(true);
    expect(togglePick(locked, 'INVICTO', a)).toBe(locked);
    expect(draftBoard(saveBoard([], locked), world())).toBe(locked);
  });

  it('só resolve depois da fase, uma vez, e pontua o que acertou', () => {
    const boards = saveBoard([], lockBoard(fill(draftBoard([], world())!)));
    expect(settleBoards(boards, world({ week: 8 }))).toBe(boards);
    expect(scoreBoard(boards[0])).toBeNull();
    const [done] = settleBoards(boards, world({ week: 9 }));
    expect(done.standings).toHaveLength(16);
    expect(settleBoards([done], world({ week: 12 }))).toEqual([done]);
    const ids = (keep: (s: { wins: number; losses: number }) => boolean) => done.standings!.filter(keep).map((s) => s.clubId);
    const perfect = { ...done, picks: { INVICTO: ids((s) => s.wins === 3 && !s.losses), AVANCA: ids((s) => s.wins === 3 && s.losses > 0), ZERADO: ids((s) => !s.wins) } };
    expect(scoreBoard(perfect)).toEqual({ points: MAX_PICK_POINTS, hits: 10, medal: 'OURO' });
    expect(scoreBoard({ ...done, picks: { INVICTO: perfect.picks.ZERADO, AVANCA: [], ZERADO: perfect.picks.INVICTO } })).toEqual({ points: 0, hits: 0, medal: null });
  });

  it('fecha depois da própria partida na fase, e não há Major depois do último do ano', () => {
    expect(canStillPick(world({ week: 8 }))).toBe(true);
    expect(canStillPick(world({ week: 8, playedThisWeek: true }))).toBe(false);
    expect(nextMajor(26)).toBeNull();
    expect(draftBoard([], world({ week: 26 }))).toBeNull();
  });

  it('a carreira resolve a cartela na virada da semana', () => {
    let s = F.createFmCareer('furia');
    while (s.week < 8) s = F.advanceCareerWeek(s);
    s = F.setFmPickem(s, saveBoard([], lockBoard(fill(draftBoard([], F.fmPickemWorld(s))!))));
    s = F.advanceCareerWeek(s);
    const [board] = s.immersion.pickem.boards!;
    expect(board.standings).toHaveLength(16);
    if (s.majorRun && board.field.includes('furia')) {
      expect(board.standings!.find((t) => t.clubId === 'furia')!.wins === 3).toBe(s.majorRun.stage !== 'CHALLENGERS');
    }
    expect(s.immersion.pickem.history.length).toBeGreaterThan(0);
  });
});

describe('Seleção da Semana', () => {
  const week = '2026-W52';
  const base = () => U.createUtState({ clubName: 'Teste', clubTag: 'TST', seed: 7 });

  it('contrata uma vez, cobra o preço e a carta não vira moeda', () => {
    const [star] = U.teamOfTheWeek(week);
    const rich = { ...base(), utCoins: 5_000_000, clubCards: base().clubCards.filter((c) => c.playerId !== star.playerId) };
    const bought = U.signTotwPlayer(rich, star.playerId, week);
    expect(bought.ok).toBe(true);
    expect(rich.utCoins - bought.state.utCoins).toBe(U.totwPrice(star));
    expect(bought.card).toMatchObject({ untradeable: true, quickSellCoins: 0, playerId: star.playerId });
    expect(U.signTotwPlayer(bought.state, star.playerId, week).ok).toBe(false);
    expect(U.signTotwPlayer({ ...rich, utCoins: 0 }, star.playerId, week).ok).toBe(false);
    expect(U.signTotwPlayer(rich, 'ninguem', week).ok).toBe(false);
  });

  it('o desafio paga uma vez por semana e não mexe nos Squad Battles', () => {
    const s = base();
    const { id } = U.totwBattle(week);
    const match = U.createSquadBattleMatch(s, id, 'de_mirage')!;
    const done: LiveMatchState = { ...match, finished: true, winner: 'USER' };
    const paid = U.finishSquadBattle({ ...s, liveMatch: match }, done);
    expect(paid.ok).toBe(true);
    expect(paid.state.utCoins - s.utCoins).toBe(9_000);
    expect(paid.state.squadBattles).toEqual(s.squadBattles);
    expect(U.finishSquadBattle(paid.state, done).ok).toBe(false);
    expect(U.createSquadBattleMatch(paid.state, id)).toBeNull();
  });
});

it('o suíço de treino termina em 3 vitórias ou 3 derrotas e não paga nada', () => {
  let s = U.createUtState({ clubName: 'Teste', clubTag: 'TST', seed: 7 });
  const { utCoins } = s;
  for (let i = 0; i < 5 && s.practiceSwiss?.status !== 'CLASSIFICADO' && s.practiceSwiss?.status !== 'ELIMINADO'; i++) s = U.playPracticeSwiss(s, mirage, 100 + i).state;
  expect(Math.max(s.practiceSwiss!.wins, s.practiceSwiss!.losses)).toBe(3);
  expect(new Set(s.practiceSwiss!.rounds.map((r) => r.opponentId)).size).toBe(s.practiceSwiss!.rounds.length);
  expect(s).toMatchObject({ utCoins });
  expect(s.trophies).toBeUndefined();
});

describe('grafite manual e munição', () => {
  it('pinta onde o lance aconteceu, uma vez só, e recusa 3K', () => {
    const match = F.startFmCareerMatch(F.createFmCareer('furia')).liveMatch!;
    const [hero] = match.units;
    const clip: HighlightClip = {
      id: 'c1', round: 3, mapId: match.mapId, kind: '4K', label: `4K de ${hero.nick}`, playerId: hero.id, nick: hero.nick, side: hero.side,
      unitSides: match.units.map((u) => u.side), kills: [], frames: [{ t: 0, units: match.units.map(() => [1, 2, 3, 100]) }, { t: 1, units: match.units.map(() => [4, 5, 6, 100]) }],
    };
    const ctx = { season: 1, week: 1, majorName: 'IEM Rio', color: '#fff' };
    const paint = sprayHighlight(match, clip, ctx)!;
    expect(paint).toMatchObject({ x: 4, y: 5, z: 6, title: '4K', playerNick: hero.nick });
    expect(sprayHighlight(match, { ...clip, kind: '3K' }, ctx)).toBeNull();
    const wall = addGraffiti([], [paint]);
    expect(addGraffiti(wall, [paint])).toBe(wall);
  });

  it('o pente nunca fica negativo', () => {
    expect(bulletsLeft('AWP', 0)).toBe(5);
    expect(bulletsLeft('AK-47', 4)).toBe(26);
    expect(bulletsLeft('AWP', 9)).toBe(0);
  });
});

describe('mini-game de clutch', () => {
  const alone = (index: number): LiveMatchState => {
    const match = F.startFmCareerMatch(F.createFmCareer('furia')).liveMatch!;
    const { side } = match.units[index];
    return {
      ...match, roundPhase: 'execute', c4State: 'carried',
      units: match.units.map((u, i) => (u.side === side && i !== index ? { ...u, alive: false, hp: 0 } : i === index ? { ...u, weapon: 'AK-47' } : u)),
      clutch: { ...match.clutch, unitId: match.units[index].id } as LiveMatchState['clutch'],
    };
  };

  it('oferece uma vez por round, só para o seu time, e para no limite da partida', () => {
    const match = alone(2);
    const offer = clutchOffer(match)!;
    expect(offer).toEqual({ unitId: match.units[2].id, kind: 'SPRAY' });
    const closed = closeClutchOffer(match);
    expect(clutchOffer(closed)).toBeNull();
    expect(clutchOffer({ ...closed, round: match.round + 1 })).toEqual(offer);
    expect(clutchOffer({ ...match, round: 99, minigameRounds: Array.from({ length: MAX_CLUTCH_OFFERS }, (_, i) => i + 1) })).toBeNull();
    expect(clutchOffer(alone(7))).toBeNull();
    expect(clutchOffer({ ...match, clutch: null })).toBeNull();
  });

  it('o desafio repete com a mesma partida e não existe sem o jogador', () => {
    const match = alone(2);
    const offer = clutchOffer(match)!;
    expect(createClutchChallenge(match, offer, 'mouse')).toEqual(createClutchChallenge(match, offer, 'mouse'));
    expect(createClutchChallenge(match, { ...offer, unitId: 'ninguem' }, 'mouse')).toBeNull();
  });
});
