// Suíço de treino, playoffs, treino da Arena e mesas jogados na tela: a partida abre, fecha no lugar certo e o quinteto se entrosa.
import { describe, expect, it } from 'vitest';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import * as U from './utEngine.ts';
import type { SwissRun, UtCard, UtState } from './utEngine.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (mapId: string) => metaFiles[`/public/maps3d/${mapId}_meta.json`];

const NOW = Date.UTC(2026, 11, 22, 15);
const club = (seed = 5): UtState => U.createUtState({ clubName: 'Brasa', clubTag: 'brs', seed });
const seat = (s: UtState, liveMatch: LiveMatchState | null): UtState => ({ ...s, liveMatch });
const ended = (match: LiveMatchState, won: boolean): LiveMatchState =>
  ({ ...match, finished: true, winner: won ? 'USER' : 'OPPONENT', scoreTR: won ? 13 : 7, scoreCT: won ? 7 : 13, userSide: 'TR' });
/** O que o treino não pode mexer. */
const purse = (s: UtState) => ({ coins: s.utCoins, points: s.rivalsPoints, elo: s.elo, pass: s.seasonPass, evolutions: s.evolutions });
const bans = (s: UtState): MapId[] => {
  const list: MapId[] = [];
  while (!U.arenaVeto(s, list).mapId) list.push(U.arenaVeto(s, list).available[0]);
  return list;
};

describe('Major de treino na tela', () => {
  const round = (s: UtState, won: boolean) => {
    const match = U.createPracticeSwissMatch(s, 'de_mirage', NOW)!;
    return U.finishUtMatch(seat(s, match), ended(match, won), NOW);
  };

  it('a rodada jogada entra na campanha contra quem a tela anunciou, sem pagar nada', () => {
    const s = club();
    const rival = U.practiceRival(s)!;
    const match = U.createPracticeSwissMatch(s, 'de_nuke', NOW)!;
    expect(match).toMatchObject({ mapId: 'de_nuke', stageLabel: 'MAJOR DE TREINO • 0-0', opponent: { id: rival.id, name: rival.name } });
    // Uma partida de verdade, do primeiro ao último round.
    const played = U.runUtMatch(match, metaOf('de_nuke'));
    const done = U.finishUtMatch(seat(s, match), played, NOW);
    expect(done).toMatchObject({ ok: true, practice: true });
    expect(done.state.liveMatch).toBeNull();
    expect(done.state.practiceSwiss!.rounds).toEqual([{
      matchId: match.id, record: '0-0', opponentId: rival.id, opponentName: rival.name, won: played.winner === 'USER',
      scoreYou: getUserScore(played), scoreOpponent: getOpponentScore(played),
    }]);
    expect(purse(done.state)).toEqual(purse(s));
    // O lance do recibo é de um dos cinco, num round nosso, e o placar dele fecha com a história da partida.
    const { moment } = done;
    expect(U.getActiveSquad(s).map((c) => c.id)).toContain(moment!.cardId);
    const until = played.roundLog.slice(0, moment!.round);
    expect(until.at(-1)!.winner).toBe('USER');
    expect(moment!.score).toEqual(['USER', 'OPPONENT'].map((who) => until.filter((r) => r.winner === who).length));
    expect(U.finishUtMatch(done.state, played, NOW).ok).toBe(false);
  });

  it('três vitórias levam à chave, e a chave jogada termina em campeão', () => {
    let s = club();
    for (let i = 0; i < 3; i++) s = round(s, true).state;
    expect(s.practiceSwiss).toMatchObject({ status: 'CLASSIFICADO', wins: 3 });
    expect(s.majorHistory![0]).toMatchObject({ kind: 'TREINO', record: '3-0', placement: 'QUARTAS' });
    for (const stage of ['QUARTAS', 'SEMIFINAL', 'FINAL']) {
      const { bracket, playoffMap } = U.getMajorView(s, 'TREINO');
      const match = U.createMajorPlayoffMatch(s, 'TREINO', NOW)!;
      expect(match).toMatchObject({ mapId: playoffMap, stageLabel: `PLAYOFFS • ${stage}`, opponent: { id: bracket!.opponent!.id } });
      const done = U.finishUtMatch(seat(s, match), ended(match, true), NOW);
      expect(done.practice).toBe(true);
      s = done.state;
    }
    expect(s.majorPlayoffs!.TREINO!.status).toBe('CAMPEAO');
    expect(s.majorHistory).toHaveLength(1);
    expect(s.majorHistory![0].placement).toBe('CAMPEAO');
    expect(U.createMajorPlayoffMatch(s, 'TREINO', NOW)).toBeNull();
    // Campeão do treino começa outra campanha, com a mesa limpa.
    expect(round(s, false).state.practiceSwiss).toMatchObject({ campaign: 2, wins: 0, losses: 1 });
    expect(purse(s)).toEqual(purse(club()));
  });

  it('os playoffs do fim de semana pagam jogados como pagam simulados', () => {
    const rounds = [0, 1, 2].map((i) => ({ matchId: `s${i}`, record: `${i}-0`, opponentId: U.communityOpponents()[i].id, opponentName: U.communityOpponents()[i].clubName, won: true, scoreYou: 13, scoreOpponent: 5 }));
    const swiss: SwissRun = { week: '2026-12-18', wins: 3, losses: 0, status: 'CLASSIFICADO', rounds };
    const s: UtState = { ...club(), swiss };
    const match = U.createMajorPlayoffMatch(s, 'ONLINE', NOW)!;
    const out = U.finishUtMatch(seat(s, match), ended(match, false), NOW);
    expect(out.message).toMatch(/^Quartas: derrota por 7 a 13 contra .+\.$/);
    expect(out.state.majorPlayoffs!.ONLINE).toMatchObject({ status: 'ELIMINADO', runId: '2026-12-18' });
    // Vale prêmio: conta para o perfil.
    expect(out.practice).toBe(false);

    let run = s;
    for (let i = 0; i < 3; i++) {
      const next = U.createMajorPlayoffMatch(run, 'ONLINE', NOW)!;
      const done = U.finishUtMatch(seat(run, next), ended(next, true), NOW);
      if (i === 2) expect(done.message).toContain('Você é campeão. Prêmio: ');
      run = done.state;
    }
    const prize = U.MAJOR_PRIZES.find((p) => p.placement === 'CAMPEAO')!.reward!;
    expect(run.utCoins - s.utCoins).toBe(prize.coins);
    expect(run.trophies![0].label).toContain('Campeão dos Playoffs');
  });

  it('uma partida de outra campanha sai do save sem contar', () => {
    const s = club();
    const match = U.createPracticeSwissMatch(s, 'de_mirage', NOW)!;
    const moved = round(s, true).state;
    const stale = U.finishUtMatch(seat(moved, match), ended(match, true), NOW);
    expect(stale.ok).toBe(false);
    expect(stale.state).toEqual({ ...moved, liveMatch: null });
  });
});

describe('Arena na tela', () => {
  it('o treino é no mapa escolhido, contra o clube escolhido, e só rende entrosamento', () => {
    const s = club();
    const rival = U.communityOpponents()[4];
    const match = U.createTrainingMatch(s, rival.id, 'de_dust2', 9, NOW)!;
    expect(match).toMatchObject({ mapId: 'de_dust2', opponent: { id: rival.id, name: rival.clubName } });
    expect(U.finishUtMatch(seat(s, match), match, NOW).ok).toBe(false);
    const done = U.finishUtMatch(seat(s, match), ended(match, true), NOW);
    expect(done).toMatchObject({ message: `Vitória por 13 a 7 contra ${rival.clubName}.`, practice: true });
    expect(done.state.history[0]).toMatchObject({ mode: 'ARENA', result: 'V', coins: 0, points: 0 });
    expect(purse(done.state)).toEqual(purse(s));
    expect(Object.values(done.state.pairGames!)).toEqual(Array(10).fill(1));
    expect(U.createTrainingMatch(s, 'ninguem', 'de_dust2', 9, NOW)).toBeNull();
  });

  it('a aposta sai do caixa ao sentar e a conta fecha igual à da mesa simulada', () => {
    const s = club();
    const list = bans(s);
    const { mapId } = U.arenaVeto(s, list);
    const quick = U.playArenaTable(s, 'MESA', list, metaOf(mapId!), NOW);
    const open = U.openArenaTable(s, 'MESA', list, NOW);
    expect(open.ok).toBe(true);
    expect(open.state.utCoins).toBe(s.utCoins - 2_500);
    // Com a partida aberta ninguém senta em outra mesa.
    expect(U.openArenaTable(open.state, 'HIGH_STAKES', list, NOW).ok).toBe(false);
    const played = U.finishUtMatch(open.state, U.runUtMatch(open.state.liveMatch!, metaOf(mapId!)), NOW);
    expect(played.state).toEqual(quick.state);
    expect(played.message).toBe(quick.message);
  });

  it('vitória paga o pote e derrota leva só a aposta, mesmo se a temporada virar no meio', () => {
    const s = club();
    const open = U.openArenaTable(s, 'HIGH_STAKES', bans(s), NOW).state;
    const later = NOW + 60 * 86_400_000;
    for (const now of [NOW, later]) {
      const [won, lost] = [true, false].map((w) => U.finishUtMatch(open, ended(open.liveMatch!, w), now).state);
      expect(won.utCoins).toBe(s.utCoins + 8_500);
      expect(lost.utCoins).toBe(s.utCoins - 10_000);
      expect([won.arenaTables!.net, lost.arenaTables!.net]).toEqual([8_500, -10_000]);
    }
    expect(U.openArenaTable({ ...s, utCoins: 9_999 }, 'HIGH_STAKES', bans(s), NOW).ok).toBe(false);
  });
});

describe('entrosamento', () => {
  it('cresce em toda partida do clube contra a casa, e não no Draft', () => {
    const s = club();
    const match = U.createRivalsMatch(s, NOW)!;
    const { state } = U.finishUtMatch(seat(s, match), ended(match, false), NOW);
    expect(Object.values(state.pairGames!)).toEqual(Array(10).fill(1));

    // O quinteto do Draft é emprestado.
    let draft = U.startUtDraft(s, NOW).state;
    const { offers, coachOffers, mapOffers } = draft.draft!;
    for (const [role, list] of Object.entries(offers)) draft = U.pickDraftSlot(draft, role as UtCard['role'], list[0].id).state;
    draft = U.pickDraftSlot(U.pickDraftSlot(draft, 'COACH', coachOffers[0]).state, 'MAPA', mapOffers[0]).state;
    const game = U.createDraftMatch(draft, NOW)!;
    const after = U.finishUtMatch(seat(draft, game), ended(game, true), NOW);
    expect(after.ok).toBe(true);
    expect(after.state.pairGames).toEqual(s.pairGames);
  });

  it('a conta de quantas partidas faltam bate com jogar as partidas', () => {
    let s = club(8);
    for (let step = 0; step < 2; step++) {
      const next = U.getNextSynergy(s)!;
      const was = U.getSquadChemistry(s).synergyScore;
      for (let i = 1; i <= next.games; i++) {
        expect(U.getSquadChemistry(s).synergyScore).toBe(was);
        const walked = U.getBondProgress(s);
        const match = U.createTrainingMatch(s, 'casa-3', 'de_mirage', i, NOW)!;
        s = U.finishUtMatch(seat(s, match), ended(match, true), NOW).state;
        // A barra anda em toda partida, mesmo quando a nota ainda não subiu.
        expect(U.getBondProgress(s)).toBeGreaterThan(walked);
      }
      expect(U.getSquadChemistry(s).synergyScore).toBe(next.score);
    }
    expect(U.getSquadChemistry(s).synergyScore).toBe(10);
    expect(U.getNextSynergy(s)).toBeNull();
    expect(U.getBondProgress(s)).toBe(1);
  });
});
