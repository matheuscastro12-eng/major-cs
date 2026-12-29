// Onda 2: portal HLTV, diretoria, profundidade, imersão, mini-games, radar de olheiros e migração dos saves antigos.
import { describe, expect, it } from 'vitest';
import type { MapMeta, HighlightClip, LiveMatchState, RoundResult } from '../types.ts';
import * as F from './career/fmCareer.ts';
import type { FmCareerState } from './career/fmCareer.ts';
import { createSponsorGoals, recordBoardMatch, advanceBoardWeek, reviewBoardMonth } from './career/board.ts';
import { playWeek } from './career/depth/testKit.ts';
import { clubMetaEdge, createMeta, expireComms, getHiddenVices, leakComms, legacyHireCostK, playerMetaDelta, rollMetaPatch } from './career/depthMechanics.ts';
import { REAL_CLUBS } from '../data/realTeams.ts';
import { getActiveTournamentForWeek } from '../data/tournaments.ts';
import {
  answerInterview, buildWorldRanking, createHltvPortal, expireInterviews, getStatLeaders, openInterview, publishMatch, readMatchDrama, rollRankingWeek,
} from './hltv/hltvEngine.ts';
import type { MatchStory } from './hltv/hltvEngine.ts';
import { advancePhoneWeek, pressureMoraleShift, reactToMatch, shiftPhone } from './immersion/backstagePhone.ts';
import { buildFragmovie, createHallOfFame, createReplayMatch, getNemesisClub, MAX_PLAYS, recordHallMatch } from './immersion/fragmovie.ts';
import type { HallMatch } from './immersion/fragmovie.ts';
import { addGraffiti, detectGraffiti, GRAFFITI_LIMIT, SITE_FLOOR } from './immersion/graffiti.ts';
import { computeMajorPickem, computeMatchPickem, getArenaAccentColor, getArenaChat, recordPickem } from './immersion/pickemArena.ts';
import { createStickerInventory, equipSticker, getEquippedSticker, unlockMajorStickers } from './immersion/stickers.ts';
import { getOpponentScore, tickLiveMatch } from './liveMatch.ts';
import {
  applyMinigameResult, computeClutchHeartbeat, createFlickChallenge, createHoldChallenge, createSprayChallenge, holdBpmAt, pickMinigame, scoreFlick,
  scoreHold, scoreSpray, THUMB_ZONE,
} from './minigames/matchMinigames.ts';
import type { MinigameResult } from './minigames/matchMinigames.ts';
import * as S from './solo/soloCareer.ts';
import type { SoloCareerState } from './solo/soloCareer.ts';
import type { SaveStorage } from './storage.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (m: LiveMatchState) => metaFiles[`/public/maps3d/${m.mapId}_meta.json`];

const memory = () => {
  const data = new Map<string, string>();
  const storage: SaveStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  return { data, storage };
};
const fm = (clubId = 'furia') => F.createFmCareer(clubId);
const without = <T extends object>(value: T, keys: string[]) => Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k)));
const FM_LIVING = ['hltv', 'boardroom', 'demoRoom', 'meta', 'comms', 'legacy', 'immersion'];
const log = (winners: string): RoundResult[] => [...winners].map((w, i) => ({
  round: i + 1, winner: w === 'U' ? 'USER' as const : 'OPPONENT' as const, winnerSide: 'TR' as const, reason: 'ELIMINACAO' as const,
}));
const live = (s = fm()): LiveMatchState => F.startFmCareerMatch(s).liveMatch!;
const clipOf = (m: LiveMatchState, kind: HighlightClip['kind'], extra: Partial<HighlightClip> = {}, unit = 0): HighlightClip => {
  const frame = (t: number, x: number) => ({ t, units: m.units.map((_, i): [number, number, number, number] => [x + i, 2, 5 + i, 100]) });
  return {
    id: `${m.id}-${kind}-${extra.round ?? 3}`, round: 3, mapId: m.mapId, kind, label: `${kind} de ${m.units[unit].nick}`, playerId: m.units[unit].id,
    nick: m.units[unit].nick, side: m.units[unit].side, unitSides: m.units.map((u) => u.side), frames: [frame(0, 0), frame(6, 10), frame(9, 40)],
    kills: [{ t: 6, killerId: m.units[unit].id, victimId: m.units[5].id, assistId: null, weapon: 'AK-47', headshot: true, traded: false }], ...extra,
  };
};
const finish = (m: LiveMatchState, won: boolean, extra: Partial<LiveMatchState> = {}): LiveMatchState => {
  const tr = won === (m.userSide === 'TR');
  return { ...m, scoreTR: tr ? 13 : 7, scoreCT: tr ? 7 : 13, finished: true, winner: won ? 'USER' : 'OPPONENT', ...extra };
};
/** Joga a semana inteira do clube com resultado forçado. */
const playFm = (s: FmCareerState, won = true): FmCareerState => playWeek(s, won);
const storyOf = (extra: Partial<MatchStory> = {}): MatchStory => ({
  matchId: 'm1', season: 1, week: 2, tournamentName: 'Copa', mapId: 'de_mirage', lan: true, major: false, trophy: false,
  user: { clubId: 'furia', name: 'FURIA', rank: 6 }, opponent: { clubId: 'pain', name: 'paiN', rank: 14 }, scoreUser: 13, scoreOpponent: 10, crowdPct: 50, ...extra,
});

describe('portal HLTV', () => {
  const portal = () => fm().hltv;

  it('manchete nasce do que aconteceu na partida', () => {
    const kinds = (extra: Partial<MatchStory>) => publishMatch(portal(), storyOf(extra)).articles.filter((a) => a.matchId === 'm1').map((a) => a.kind);
    expect(kinds({ roundLog: log('OOOOOOUUUUUUUOUUUOOUUUO') })).toContain('VIRADA');
    expect(kinds({ crowdPct: 20 })).toContain('ZEBRA');
    expect(kinds({ scoreUser: 9, scoreOpponent: 13, roundLog: log('UUUUUUOOOO') })).toContain('COLAPSO');
    expect(kinds({ trophy: true, major: true })).toContain('TITULO');
    expect(kinds({ clutch: { nick: 'yuurih', against: 3, mine: true }, mvp: { nick: 'yuurih', rating: 1.5, mine: true, kills: 24, deaths: 13, adr: 98.4 } })).toEqual(expect.arrayContaining(['CLUTCH', 'MVP']));
    // Sem o registro dos rounds não existe virada para contar.
    expect(readMatchDrama(storyOf()).comebackFrom).toBe(0);
  });

  it('ranking tem todos os clubes e a seta segue a semana anterior', () => {
    const s = fm();
    const [first, second, ...rest] = s.clubs;
    const swapped = [{ ...second, vrsRank: 1 }, { ...first, vrsRank: 2 }, ...rest];
    const rows = buildWorldRanking(rollRankingWeek({ ...s.hltv, weekRanks: Object.fromEntries(s.clubs.map((c) => [c.id, c.vrsRank])) }, { season: 1, week: 2 }, swapped, 'furia'), swapped, 'furia');
    expect(rows).toHaveLength(REAL_CLUBS.length);
    expect(rows[0]).toMatchObject({ clubId: second.id, move: 1, trend: 'UP' });
    expect(rows[1]).toMatchObject({ clubId: first.id, move: -1, trend: 'DOWN' });
    expect(rows.filter((r) => r.isUser)).toHaveLength(1);
  });

  it('líderes saem em ordem nas cinco métricas', () => {
    const s = F.advanceCareerWeek(fm());
    for (const metric of ['RATING', 'ADR', 'KAST', 'IMPACT', 'CLUTCHES'] as const) {
      const { leaders } = getStatLeaders(s.hltv, s.clubs, metric, s.userClubId);
      expect(leaders.length).toBeGreaterThan(0);
      expect(leaders.map((l) => l.value)).toEqual(leaders.map((l) => l.value).sort((a, b) => b - a));
    }
  });

  it('entrevista vale uma vez, mexe em moral, torcida e diretoria, e expira', () => {
    const open = openInterview(portal(), { season: 1, week: 1, absWeek: 1, topic: 'VIRADA', teamName: 'FURIA', rivalName: 'paiN' });
    const [interview] = open.interviews;
    for (const option of interview.options) {
      const { portal: after, effects } = answerInterview(open, { season: 1, week: 1 }, interview.id, option.id);
      expect(effects).toEqual(option.effects);
      expect(after.fanSupport).toBe(Math.min(100, Math.max(0, open.fanSupport + option.effects.fans)));
      expect(after.articles[0].kind).toBe('ENTREVISTA');
      expect(answerInterview(after, { season: 1, week: 1 }, interview.id, option.id).effects).toBeNull();
    }
    expect(expireInterviews(open, 9).interviews[0].status).toBe('EXPIRADA');

    const s: FmCareerState = { ...fm(), hltv: open };
    const best = [...interview.options].sort((a, b) => Math.abs(b.effects.board) - Math.abs(a.effects.board))[0];
    const next = F.answerFmInterview(s, interview.id, best.id);
    expect(next.board.confidence).toBe(Math.min(100, Math.max(0, s.board.confidence + best.effects.board)));
    expect(F.answerFmInterview(next, interview.id, best.id)).toBe(next);
  });

  it('cobertura mostra o evento do usuário, o placar ao vivo e o resultado', () => {
    const s = fm();
    const before = F.getFmCoverage(s);
    expect(before.events.some((e) => e.isUserEvent && e.field.some((c) => c.isUser))).toBe(true);
    expect(before.userMatch?.status).toBe('EM_BREVE');
    expect(F.getFmCoverage(F.startFmCareerMatch(s)).userMatch?.status).toBe('AO_VIVO');
    const done = playFm(s);
    expect(F.getFmCoverage(done).userMatch).toMatchObject({ status: 'ENCERRADA', scoreUser: done.matchHistory[0].scoreUser });
    expect(F.getFmCoverage(F.advanceCareerWeek(done)).results.length).toBeGreaterThan(5);
  });

  it('semana de Major põe o Major no topo da cobertura', () => {
    let s = fm();
    for (let i = 0; i < 26 && !F.getFmCoverage(s).events.some((e) => e.isMajor); i++) s = F.advanceCareerWeek(s);
    const [top] = F.getFmCoverage(s).events;
    expect(top.isMajor).toBe(true);
    expect(top.field.length).toBeGreaterThanOrEqual(8);
  });
});

describe('diretoria', () => {
  const at = (confidence: number, s = fm()): FmCareerState => ({ ...s, board: { ...s.board, confidence } });

  it('risco acompanha a confiança', () => {
    expect([80, 50, 25, 10].map((c) => F.getDismissalRisk(at(c)))).toEqual(['SEGURO', 'ATENCAO', 'PRESSAO', 'ULTIMATO']);
    expect(F.computeOrgPressure(at(10))).toBeGreaterThan(F.computeOrgPressure(at(80)));
  });

  it('metas na medida do clube: ranking, vitórias e rating', () => {
    const goals = createSponsorGoals(fm());
    expect(goals.map((g) => g.kind)).toEqual(['TOP_VRS', 'VITORIAS_LAN', 'RATING_MEDIO']);
    expect(goals[0].target).toBeLessThan(F.getUserClub(fm()).vrsRank);
    const top = fm();
    const best = F.createFmCareer(top.clubs[0].id);
    expect(best.boardroom.goals.find((g) => g.kind === 'RATING_MEDIO')?.target).toBe(1.08);
  });

  it('meta de LAN paga bônus uma vez e sobe a confiança', () => {
    const s = at(50);
    const lan = { ...getActiveTournamentForWeek(s)!, lan: true };
    const record = playFm(s).matchHistory[0];
    let next = s;
    const { target } = s.boardroom.goals.find((g) => g.kind === 'VITORIAS_LAN')!;
    for (let i = 0; i < target + 2; i++) next = recordBoardMatch(next, { ...record, result: 'V' }, lan, 1.1);
    const goal = next.boardroom.goals.find((g) => g.kind === 'VITORIAS_LAN')!;
    expect(goal.status).toBe('CUMPRIDA');
    expect(next.board.confidence).toBeGreaterThan(50);
    expect(next.finances.ledger.filter((l) => l.category === 'META').map((l) => l.amountK)).toEqual([goal.rewardK]);
    expect(next.finances.balanceK).toBe(s.finances.balanceK + goal.rewardK);
  });

  it('ultimato fecha o mercado, e duas vitórias abrem de novo', () => {
    const s = advanceBoardWeek(at(10));
    expect(s.boardroom.ultimatum).toMatchObject({ winsNeeded: 2, wins: 0 });
    expect(F.getBoardReport(s)).toMatchObject({ risk: 'ULTIMATO', marketFrozen: true });
    const free = s.freeAgents[0];
    const signs = (x: FmCareerState) => {
      const cash = { ...x, clubs: x.clubs.map((c) => (c.id === x.userClubId ? { ...c, balanceK: 5000 } : c)) };
      return F.getUserClub(F.signFreeAgent(cash, free.id, free.salaryK * 2, 24)).players.some((p) => p.id === free.id);
    };
    expect([signs(fm()), signs(s)]).toEqual([true, false]);
    const record = playFm(fm()).matchHistory[0];
    const tournament = getActiveTournamentForWeek(s)!;
    const won = [1, 2].reduce((c) => recordBoardMatch(c, { ...record, result: 'V' }, tournament, 1), s);
    expect(won.boardroom.ultimatum).toBeNull();
    expect(F.getDismissalRisk(won)).not.toBe('ULTIMATO');
  });

  /** Prazo aberto antes de ele valer o cargo, como o save antigo guarda. */
  const before = (s: F.FmCareerState): F.FmCareerState => ({ ...s, boardroom: { ...s.boardroom, ultimatum: { ...s.boardroom.ultimatum!, job: undefined } } });

  it('ultimato de save antigo, vencido, custa patrocínio e moral, sem demitir', () => {
    const s = before(advanceBoardWeek(at(10)));
    const late = advanceBoardWeek({ ...s, week: s.week + 6 });
    expect(late.finances.monthlySponsorK).toBeLessThan(s.finances.monthlySponsorK);
    expect(late.boardroom.ultimatum!.startedAbsWeek).toBeGreaterThan(s.boardroom.ultimatum!.startedAbsWeek);
  });

  it('a carta do ultimato e a do prazo novo contam as mesmas semanas da página, e todas dão para jogar', () => {
    const s = before(advanceBoardWeek(at(10)));
    const { weeksLeft } = F.getBoardReport(s).ultimatum!;
    const later = (weeks: number) => ({ ...s, week: s.week + weeks });
    const late = advanceBoardWeek(later(weeksLeft));
    expect(s.inbox[0].body).toContain(`2 vitórias em ${weeksLeft} semanas`);
    expect(advanceBoardWeek(later(weeksLeft - 1)).boardroom.ultimatum).toEqual(s.boardroom.ultimatum);
    expect(late.inbox[0].body).toContain(`2 vitórias em mais ${F.getBoardReport(late).ultimatum!.weeksLeft} semanas`);
  });

  it('o que a carta do ultimato diz que o prazo vencido tira é o que ele tira', () => {
    const s = before(advanceBoardWeek(at(10)));
    const late = advanceBoardWeek({ ...s, week: s.week + F.getBoardReport(s).ultimatum!.weeksLeft });
    const { sponsorPct, morale } = F.ULTIMATUM_COST;
    const morales = (x: FmCareerState) => F.getUserClub(x).players.map((p) => p.morale);
    expect(late.inbox[0].body).toContain(`O patrocínio caiu ${sponsorPct}% e a moral do elenco, ${morale} pontos.`);
    expect(late.finances.monthlySponsorK).toBe(Math.round((s.finances.monthlySponsorK * (100 - sponsorPct)) / 100));
    expect(morales(late)).toEqual(morales(s).map((m) => Math.max(0, m - morale)));
    expect(F.getBoardReport(late)).toMatchObject({ marketFrozen: true, ultimatum: { wins: 0 } });
  });

  it('a confiança volta para o que o trabalho mostra', () => {
    // Mês bom não tira nada de quem está no topo; com o caixa no vermelho, tira.
    const top = at(100);
    expect(reviewBoardMonth(top).board.confidence).toBe(100);
    expect(reviewBoardMonth({ ...top, clubs: top.clubs.map((c) => (c.id === top.userClubId ? { ...c, balanceK: -100 } : c)) }).board.confidence).toBeLessThan(100);
    expect(reviewBoardMonth(at(5)).board.confidence).toBeGreaterThan(5);
  });

  it('finanças fecham a conta e projetam seis meses', () => {
    const s = fm();
    const report = F.buildFinanceReport(s);
    const { sponsorK, fansK, payrollK, staffK, netK } = report.monthly;
    expect(netK).toBe(sponsorK + fansK - payrollK - staffK);
    expect(report.projection).toHaveLength(6);
    expect(report.projection[5].balanceK).toBe(report.balanceK + netK * 6);
    const broke = F.buildFinanceReport({ ...s, finances: { ...s.finances, balanceK: 100, monthlySponsorK: 0, monthlyPayrollK: 90 } });
    expect(broke.runwayMonths).not.toBeNull();
    expect(broke.health).toBe('APERTADA');
  });
});

describe('mecânicas de profundidade', () => {
  it('demo revela vício, e a contra-tática sobe a chance real só no mapa certo', () => {
    const s = fm();
    const seen = F.analyzeDemo(s);
    const [vice] = F.getRevealedVices(seen, 'ADVERSARIO');
    const rival = s.clubs.find((c) => c.id === s.nextOpponentId)!;
    expect(getHiddenVices(rival, 1)).toEqual(getHiddenVices(rival, 1));
    expect(getHiddenVices(rival, 1)).toHaveLength(4);
    expect(F.analyzeDemo(seen)).toBe(seen);
    expect(F.prepareCounter(s, vice.id)).toBe(s);
    const ready = F.prepareCounter(seen, vice.id);
    const map = vice.mapId ?? s.selectedMapId;
    const [cold, hot] = [seen, ready].map((x) => F.estimateFmWinProbability(x, map)!);
    expect(hot).toBeGreaterThan(cold + 0.005);
    if (vice.mapId) {
      const other = s.selectedMapId === vice.mapId ? 'de_train' : s.selectedMapId;
      if (other !== vice.mapId) expect(F.estimateFmWinProbability(ready, other)).toBe(F.estimateFmWinProbability(seen, other));
    }
    const [plain, match] = [seen, ready].map((x) => F.startFmCareerMatch(x, map).liveMatch!.prep!.find((c) => c.source === 'HABIT'));
    expect(plain).toBeUndefined();
    expect(match!.pp).toBeGreaterThan(0);
    expect(F.advanceCareerWeek(ready).demoRoom.activeCounterId).toBeNull();
  });

  it('corrigir vício próprio gasta a sessão e rende no mapa ou nos fundamentos', () => {
    const seen = F.analyzeDemo(fm(), 'PROPRIO');
    const [vice] = F.getRevealedVices(seen, 'PROPRIO');
    expect(F.correctOwnVice(seen, vice.id)).toBe(seen);
    const later: FmCareerState = { ...seen, week: seen.week + 1 };
    const fixed = F.correctOwnVice(later, vice.id);
    const total = (x: FmCareerState) => Object.values(F.getUserClub(x).mapWinrates).reduce((a, b) => a + b, 0)
      + Object.values(x.weeklyPlan.proficiency).reduce((a, b) => a + b, 0);
    expect(total(fixed)).toBeGreaterThan(total(later));
    expect(F.correctOwnVice(fixed, vice.id)).toBe(fixed);
  });

  it('patch neutro no começo; depois muda armas e funções sem repetir', () => {
    let state = createMeta(1, 1);
    const club = F.getUserClub(fm());
    expect(clubMetaEdge(club, state.current)).toBe(0);
    const titles: string[] = [];
    for (let i = 0; i < 12; i++) {
      state = rollMetaPatch(state, 'x', 1 + Math.floor(i / 3), 11);
      expect(titles.slice(-3)).not.toContain(state.current.title);
      titles.push(state.current.title);
      for (const v of Object.values(state.current.weapons)) expect(v >= 40 && v <= 99).toBe(true);
      expect(club.players.some((p) => playerMetaDelta(p, state.current) !== 0)).toBe(true);
    }
  });

  it('o patch chega na virada do split e vira notícia', () => {
    let s = fm();
    while (s.week < 11) s = F.advanceCareerWeek(s);
    expect(s.meta.current.id).toBe('patch-1-11');
    expect(s.hltv.articles.some((a) => a.kind === 'META')).toBe(true);
  });

  it('comms vazadas mexem em moral, química e diretoria uma vez; briga ignorada cobra', () => {
    const base = fm();
    const s: FmCareerState = leakComms({ ...base, comms: [], chemistry: 50, board: { ...base.board, confidence: 50 } }, 'teste', 'TENSAO');
    const [item] = s.comms;
    const nicks = F.getUserClub(s).players.map((p) => p.nick);
    expect(item.lines.every((l) => nicks.includes(l.speaker))).toBe(true);
    const choice = item.choices[0];
    const next = F.answerLeakedComms(s, item.id, choice.id);
    expect(next.chemistry).toBe(50 + choice.chemistry);
    expect(next.board.confidence).toBe(50 + choice.board);
    expect(F.answerLeakedComms(next, item.id, choice.id)).toBe(next);
    const ignored = expireComms({ ...s, week: s.week + 4 });
    expect(ignored.chemistry).toBe(47);
    expect(ignored.comms[0].status).toBe('EXPIRADA');
  });

  it('comissão de ex-jogadores: um por função, com bônus de verdade e salário na folha', () => {
    const base = fm();
    const s: FmCareerState = { ...base, clubs: base.clubs.map((c) => (c.id === 'furia' ? { ...c, balanceK: 5000 } : c)) };
    const [coach, analyst, scout] = (['TECNICO', 'ANALISTA', 'OLHEIRO'] as const).map((r) => s.legacy.pool.find((m) => m.role === r)!);
    const withCoach = F.hireLegacyStaff(s, coach.id);
    expect(F.estimateFmWinProbability(withCoach)!).toBeGreaterThan(F.estimateFmWinProbability(s)!);
    expect(F.getUserClub(withCoach).balanceK).toBe(5000 - legacyHireCostK(coach));
    expect(withCoach.finances.monthlyStaffK).toBe(s.finances.monthlyStaffK + coach.salaryK);
    const spare = withCoach.legacy.pool.find((m) => m.role === 'TECNICO')!;
    expect(F.hireLegacyStaff(withCoach, spare.id)).toBe(withCoach);
    const seen = F.analyzeDemo(s);
    const [vice] = F.getRevealedVices(seen, 'ADVERSARIO');
    const worth = (n: FmCareerState) => F.rivalAnswers(n, F.getNextFmOpponent(n)!, vice.mapId ?? n.selectedMapId).find((a) => a.habit?.id === vice.id)!.card.pp;
    expect(worth(F.hireLegacyStaff(seen, analyst.id))).toBeGreaterThan(worth(seen));
    expect(F.hireLegacyStaff(s, scout.id).legacy.hired).toEqual([scout]);
    const gone = F.dismissLegacyStaff(withCoach, coach.id);
    expect(gone.legacy.hired).toEqual([]);
    expect(gone.finances.monthlyStaffK).toBe(s.finances.monthlyStaffK);
  });
});

describe('imersão', () => {
  const ctx = (m: LiveMatchState) => ({ season: 1, week: 9, majorName: 'Major', playoffs: true, color: '#fff', playerIds: m.units.slice(0, 5).map((u) => u.id) });

  it('grafite só em playoff de Major, no ponto do último abate', () => {
    const m = live();
    const ace = { ...m, highlights: [clipOf(m, 'ACE', {}, 1)] };
    expect(detectGraffiti(ace, ctx(m))).toMatchObject([{ feat: 'ACE', x: 11, y: 2, z: 6, playerNick: m.units[1].nick, mapId: m.mapId, normalX: 0, normalZ: 0 }]);
    expect(detectGraffiti(ace, { ...ctx(m), playoffs: false })).toEqual([]);
    expect(detectGraffiti({ ...m, highlights: [clipOf(m, 'ACE', {}, 6)] }, ctx(m))).toEqual([]);
    const clutch = (n: number) => detectGraffiti({ ...m, highlights: [clipOf(m, 'CLUTCH', { label: `Clutch 1v${n}` })] }, ctx(m));
    expect(clutch(2)).toEqual([]);
    expect(clutch(3)[0].title).toBe('CLUTCH 1V3');
    const wall = Array.from({ length: 30 }, (_, i) => ({ ...clutch(3)[0], id: `g${i}` }));
    expect(addGraffiti([], wall)).toHaveLength(GRAFFITI_LIMIT);
    expect(addGraffiti(wall, [wall[0]])).toBe(wall);
  });

  it('defuse ninja só vira tinta em round decisivo; noscope, sempre', () => {
    const m = live();
    const hero = { playerId: m.units[0].id, nick: m.units[0].nick };
    const defuse = (rounds: string) => detectGraffiti({ ...m, roundLog: log(rounds), feats: [{ ...hero, round: rounds.length + 1, kind: 'DEFUSE_NINJA', site: 'A' }] }, ctx(m));
    expect(defuse('UO')).toEqual([]);
    const [g] = defuse('U'.repeat(12) + 'O'.repeat(11));
    expect([g.x, g.y, g.z]).toEqual(SITE_FLOOR[m.mapId].A);
    const shot = detectGraffiti({ ...m, feats: [{ ...hero, round: 2, kind: 'NOSCOPE', at: [1, 2, 3] }] }, ctx(m));
    expect(shot).toMatchObject([{ feat: 'NOSCOPE', iconKind: 'AWP', x: 1, y: 2, z: 3 }]);
  });

  it('stickers: um já colado, três versões na vaga, e a M4 vale para as duas', () => {
    const start = createStickerInventory('yuurih', '#000');
    expect(getEquippedSticker(start, 'AK-47')).toMatchObject({ nick: 'yuurih', tier: 'PAPER' });
    const drop = { season: 1, majorLabel: 'Major', clubColor: '#000' };
    const got = unlockMajorStickers(start, drop, ['yuurih', 'molodoy'], 'CHALLENGERS');
    expect(new Set(got.owned.map((o) => o.tier))).toEqual(new Set(['PAPER', 'HOLO', 'GOLD']));
    expect(unlockMajorStickers(got, drop, ['yuurih', 'molodoy'], 'CHALLENGERS')).toBe(got);
    expect(unlockMajorStickers(got, drop, ['yuurih', 'molodoy'], 'CHAMPIONS').owned.filter((o) => o.tier === 'GOLD')).toHaveLength(2);
    const gold = got.owned.find((o) => o.tier === 'GOLD')!;
    const m4 = equipSticker(got, 'M4', gold.id);
    expect(getEquippedSticker(m4, 'M4A4')).toEqual(getEquippedSticker(m4, 'M4A1-S'));
    expect(getEquippedSticker(equipSticker(m4, 'M4', null), 'M4A4')).toBeNull();
    expect(equipSticker(got, 'AWP', 'não-existe')).toBe(got);
  });

  it('celular responde uma vez e mexe em moral, pressão e hype', () => {
    const base = fm();
    const { phone } = base.immersion;
    expect(phone.messages.length).toBeGreaterThanOrEqual(2);
    expect(phone.posts.length).toBeGreaterThanOrEqual(2);
    const message = phone.messages.find((m) => m.replies.length)!;
    const reply = message.replies[0];
    const next = F.answerFmPhone(base, message.id, reply.id);
    expect(next.immersion.phone.pressure).toBe(phone.pressure + reply.effects.pressure);
    expect(next.immersion.phone.hype).toBe(phone.hype + reply.effects.hype);
    expect(F.answerFmPhone(next, message.id, reply.id)).toBe(next);
  });

  it('pressão neutra não pesa; alta tira moral e volta ao normal com o tempo', () => {
    const { phone } = fm().immersion;
    expect(pressureMoraleShift(phone)).toBe(0);
    let hot = shiftPhone(phone, 60, 0);
    expect(pressureMoraleShift(hot)).toBeLessThan(-4);
    for (let i = 0; i < 12; i++) hot = advancePhoneWeek(hot, { season: 1, week: i + 2, protagonist: 'FURIA', rival: null, facts: [], seed: 'x' });
    expect(Math.abs(pressureMoraleShift(hot))).toBeLessThanOrEqual(1);
    const upset = { season: 1, week: 2, protagonist: 'FURIA', opponentName: 'paiN', won: false, upset: true, comeback: false, major: true, score: '9–13' };
    expect(reactToMatch(phone, upset, 'x').pressure).toBeGreaterThan(phone.pressure);
  });

  it("Pick'Em soma 100 e reconhece a zebra", () => {
    const p = computeMatchPickem(0.2, 'x');
    expect(p.userPct + p.opponentPct).toBe(100);
    expect(p.underdog).toBe('USER');
    expect(computeMatchPickem(0.5, 'x').underdog).toBeNull();
    const major = computeMajorPickem(fm().clubs, 'furia');
    expect(major.reduce((s, r) => s + r.titlePct, 0)).toBe(100);
    expect(major.filter((r) => r.isUser)).toHaveLength(1);
    const record = { matchId: 'a', season: 1, week: 1, opponentName: 'x', userPct: 20, won: true };
    const history = recordPickem({ history: [] }, record);
    expect(history.history[0].upset).toBe(true);
    expect(recordPickem(history, record)).toBe(history);
  });

  it('azarão com o jogo na mão acende a arena com a cor da organização', () => {
    const base = live();
    const m: LiveMatchState = { ...base, roundLog: log('UUUUUUOO'), scoreTR: base.userSide === 'TR' ? 6 : 2, scoreCT: base.userSide === 'TR' ? 2 : 6 };
    const pickem = computeMatchPickem(0.15, 'x');
    const colors = { user: '#0f0', opponent: '#f00' };
    expect(getArenaAccentColor(m, colors, pickem)).toBe('#0f0');
    expect(getArenaAccentColor(base, colors, pickem)).toBeNull();
    const [loud, calm] = [getArenaChat(m, pickem), getArenaChat(base, pickem)];
    expect(loud.intensity).toBeGreaterThan(calm.intensity);
    expect(loud.lines.length).toBeGreaterThan(calm.lines.length);
    expect(getArenaChat(m, pickem)).toEqual(loud);
  });

  it('Hall da Fama: camisas, carrasco e os cinco maiores lances prontos para o replay 3D', () => {
    const m = live();
    const club = F.getUserClub(fm());
    const match = (i: number, won: boolean, kind: HighlightClip['kind']): HallMatch => ({
      season: 1, week: i, tournamentName: 'Copa', major: false, trophy: i === 7, won, rating: 1.2, club, playerIds: [m.units[0].id],
      scoreUser: won ? 13 : 5, scoreOpponent: won ? 7 : 13, opponent: { id: won ? 'pain' : 'vitality', name: won ? 'paiN' : 'Vitality' },
      match: { ...m, highlights: [clipOf(m, kind, { id: `lance-${i}`, round: i }), clipOf(m, 'ACE', { id: `rival-${i}` }, 7)] },
    });
    const kinds: HighlightClip['kind'][] = ['3K', '3K', '4K', 'ACE', '3K', 'CLUTCH', '4K'];
    const hall = kinds.reduce((h, kind, i) => recordHallMatch(h, match(i + 1, i % 2 === 0, kind)), createHallOfFame());
    expect(hall.jerseys).toMatchObject([{ clubId: 'furia', maps: 7, wins: 4, trophies: ['Copa T1'] }]);
    expect(getNemesisClub(hall)).toMatchObject({ clubId: 'vitality', lost: 3, worst: '5–13' });
    expect(hall.plays).toHaveLength(MAX_PLAYS);
    expect(hall.plays[0].clip.kind).toBe('ACE');
    expect(hall.plays.some((p) => p.id.startsWith('rival'))).toBe(false);
    const movie = buildFragmovie(hall, 'FURIA');
    expect(movie.playlist).toHaveLength(MAX_PLAYS);
    expect(movie.playlist[4].clip.kind).toBe('ACE');
    expect(movie.totalSec).toBe(movie.chapters.reduce((s, c) => s + c.durationSec, 0));
    const stage = createReplayMatch(hall.plays[0]);
    expect(stage.units.map((u) => u.id)).toEqual(m.units.map((u) => u.id));
    expect(stage.units.map((u) => u.side)).toEqual(hall.plays[0].clip.unitSides);
    expect(buildFragmovie(createHallOfFame(), 'novato').chapters.map((c) => c.kind)).toEqual(['ABERTURA', 'FECHAMENTO']);
  });
});

describe('mini-games', () => {
  const setup = (seed = 'a', pointer: 'touch' | 'mouse' = 'touch') => ({ seed, pointer, skill: 80 });
  const seeds = Array.from({ length: 60 }, (_, i) => `s${i}`);

  it('todo desafio dura de 3 a 6 segundos e cabe no alcance do polegar', () => {
    for (const seed of seeds) {
      const flick = createFlickChallenge(setup(seed));
      const spray = createSprayChallenge(setup(seed));
      const holds = (['POP_FLASH', 'DEFUSE_NINJA'] as const).map((k) => createHoldChallenge(setup(seed), k));
      for (const c of [flick, spray, ...holds]) expect(c.durationMs >= 3000 && c.durationMs <= 6000).toBe(true);
      expect(flick.target.x >= THUMB_ZONE.minX && flick.target.x <= THUMB_ZONE.maxX && flick.target.y >= THUMB_ZONE.minY && flick.target.y <= THUMB_ZONE.maxY).toBe(true);
      for (const p of spray.guide) expect(p.x >= 0.1 && p.x <= 0.9 && p.y >= 0.1 && p.y <= 0.9).toBe(true);
      for (const h of holds) expect(h.holdMs + h.goodMs).toBeLessThan(h.durationMs);
      expect(createFlickChallenge(setup(seed))).toEqual(flick);
    }
  });

  it('flick: precisão e tempo, em qualquer proporção de tela', () => {
    const c = createFlickChallenge(setup(), 'AWP', true);
    const tap = { ...c.target, atMs: c.ringMs };
    for (const aspect of [0.46, 1, 2.1]) expect(scoreFlick(c, tap, aspect)).toMatchObject({ grade: 'HEADSHOT_PERFEITO', quality: 1, feat: 'NOSCOPE' });
    expect(scoreFlick(c, { ...tap, atMs: c.ringMs + c.goodMs * 3 }).success).toBe(false);
    expect(scoreFlick(c, null)).toMatchObject({ grade: 'ERRO', quality: 0 });
    expect(scoreFlick(c, { ...tap, x: NaN }).grade).toBe('ERRO');
    expect(createFlickChallenge(setup('a', 'touch')).headRadius).toBeGreaterThan(createFlickChallenge(setup('a', 'mouse')).headRadius);
  });

  it('spray: seguir o guia é laser, dedo parado perde, soltar cedo custa', () => {
    const c = createSprayChallenge(setup());
    expect(scoreSpray(c, c.guide)).toMatchObject({ grade: 'LASER', adherencePct: 100, kills: 2 });
    expect(scoreSpray(c, c.guide.map((p) => ({ ...p, x: p.x + 0.1 }))).grade).toBe('LASER');
    const still = scoreSpray(c, [{ ...c.guide[0], atMs: 0 }, { ...c.guide[0], atMs: c.durationMs }]);
    expect(still.success).toBe(false);
    expect(scoreSpray(c, c.guide.slice(0, 12)).adherencePct).toBeLessThan(60);
    expect(scoreSpray(c, []).grade).toBe('PERDIDO');
    // Quem decorou o desenho de um não repete a nota máxima no próximo, mesmo quando ele cai do mesmo lado.
    const known = createSprayChallenge(setup('a', 'mouse')).guide;
    const others = seeds.map((s) => scoreSpray(createSprayChallenge(setup(s, 'mouse')), known).adherencePct);
    expect(others.filter((x) => x >= 85).length / seeds.length).toBeLessThan(0.4);
  });

  it('segurar e soltar: a janela, o cedo, o tarde e o pulso que acelera', () => {
    const c = createHoldChallenge(setup(), 'DEFUSE_NINJA');
    expect(scoreHold(c, 100, 100 + c.holdMs)).toMatchObject({ grade: 'PERFEITO', feat: 'DEFUSE_NINJA' });
    expect(scoreHold(c, 0, c.holdMs - c.goodMs - 50).grade).toBe('CEDO');
    expect(scoreHold(c, 0, null).grade).toBe('TARDE');
    expect(scoreHold(createHoldChallenge(setup(), 'POP_FLASH'), 0, 1).feat).toBeNull();
    expect(holdBpmAt(c, c.holdMs)).toBeGreaterThan(holdBpmAt(c, 0));
  });

  it('batimento sobe com inimigos, ferimento e relógio da C4', () => {
    const calm = computeClutchHeartbeat(1, 100, null);
    for (const worse of [computeClutchHeartbeat(4, 100, null), computeClutchHeartbeat(1, 15, null), computeClutchHeartbeat(1, 100, 6)]) {
      expect(worse.bpm).toBeGreaterThan(calm.bpm);
      expect(worse.intensity).toBeGreaterThan(calm.intensity);
    }
    expect(computeClutchHeartbeat(5, 1, 0)).toEqual({ bpm: 182, intensity: 1 });
    expect(computeClutchHeartbeat(0, 100, null)).toEqual({ bpm: 72, intensity: 0 });
  });

  it('o resultado entra na partida ao vivo', () => {
    const base = live();
    const m: LiveMatchState = { ...base, roundPhase: 'execute' };
    const hero = m.units[0];
    const spray = createSprayChallenge(setup());
    const good = applyMinigameResult(m, hero.id, scoreSpray(spray, spray.guide));
    expect(good.units[0].kills).toBe(hero.kills + 2);
    expect(good.units.filter((u) => !u.alive)).toHaveLength(2);
    const bad = applyMinigameResult(m, hero.id, scoreFlick(createFlickChallenge(setup()), null));
    expect(bad.units[0].alive).toBe(false);
    expect(applyMinigameResult(bad, hero.id, scoreSpray(spray, spray.guide))).toBe(bad);
    const flash = createHoldChallenge(setup(), 'POP_FLASH');
    expect(applyMinigameResult(m, hero.id, scoreHold(flash, 0, flash.holdMs)).roundBonus).toBeGreaterThan(m.roundBonus ?? 0);
    const ninja = scoreHold(createHoldChallenge(setup(), 'DEFUSE_NINJA'), 0, createHoldChallenge(setup(), 'DEFUSE_NINJA').holdMs);
    expect(applyMinigameResult(m, hero.id, ninja)).toBe(m);
    const ct: LiveMatchState = {
      ...m, userSide: 'CT', c4State: 'planted', c4Site: 'B', c4TimerSec: 9, roundPhase: 'postplant', clutch: { unitId: hero.id, against: 1 },
      units: m.units.map((u, i) => ({ ...u, side: i < 5 ? 'CT' as const : 'TR' as const })),
    };
    expect(pickMinigame(ct, hero.id)).toBe('DEFUSE_NINJA');
    const saved = applyMinigameResult(ct, hero.id, ninja);
    expect(saved).toMatchObject({ c4State: 'defused', feats: [{ kind: 'DEFUSE_NINJA', site: 'B' }] });
    expect(tickLiveMatch(saved, 0.2, metaOf(saved)).roundLog[0]).toMatchObject({ winner: 'USER', reason: 'DEFUSE' });
  });
});

// ─── Carreira solo ───────────────────────────────────────────────────────────

const rookie = (extra: Partial<S.CreateSoloInput> = {}) =>
  S.createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed: 7, ...extra });
const signed = (clubId: string): SoloCareerState => ({
  ...rookie(), coachTrust: 80, contract: { clubId, rolePromise: 'ESTRELA', salaryK: 10, monthsLeft: 24 },
});

describe('radar de olheiros', () => {
  it('novato vê clubes da casa e o Tier 2, com interesse e o que falta', () => {
    const s = rookie();
    expect(s.offers).toEqual([]);
    const radar = S.getScoutRadar(s);
    expect(radar.length).toBeGreaterThanOrEqual(5);
    expect(radar.some((r) => r.region === 'BR/SA')).toBe(true);
    expect(radar.some((r) => r.tier === 2)).toBe(true);
    for (const r of radar) {
      expect(r.interestPct > 0 && r.interestPct <= 100).toBe(true);
      expect(r.missing).toMatch(r.tier === 3 ? new RegExp(`${S.SCOUTED_MAPS[3]} partidas`) : /oficiais que faltam/);
      expect(r.status).not.toBe('PRONTO');
    }
    expect(radar.map((r) => r.interestPct)).toEqual(radar.map((r) => r.interestPct).sort((a, b) => b - a));
  });

  it('nunca vem vazio em duas temporadas, e a proposta sai de clube que o radar dava como pronto', () => {
    let s = rookie();
    let checked = 0;
    for (let i = 0; i < 52; i++) {
      expect(S.getScoutRadar(s).length).toBeGreaterThan(0);
      if (s.offers.length && !s.contract) s = S.respondSoloOffer(s, s.offers[0].id, 'ACEITAR');
      s = S.runSoloWeek(s, ['DM_AIM', 'DESCANSO_MENTAL']);
      if (S.getSoloFixture(s)) s = S.simulateSoloMatch(s);
      const known = new Set(s.offers.map((o) => o.id));
      s = S.advanceSoloWeek(s);
      for (const o of s.offers.filter((x) => !known.has(x.id) && x.kind !== 'RENOVACAO')) {
        const row = S.getScoutRadar(s).find((r) => r.clubId === o.clubId);
        expect(row).toMatchObject({ status: 'PROPOSTA', missing: null });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('contrato novo aparece como espera', () => {
    const s: SoloCareerState = { ...signed('pain'), signedAbsWeek: 1, careerStats: { ...rookie().careerStats, maps: 20 } };
    expect(S.getScoutRadar(s).every((r) => r.requirements.some((q) => q.id === 'ESPERA' && !q.done))).toBe(true);
  });
});

describe('mini-game no momento-chave da solo', () => {
  const clutchMatch = (s: SoloCareerState, round = 1): LiveMatchState => {
    const m = S.createSoloMatch(s, 'de_mirage')!;
    return {
      ...m, round, roundPhase: 'execute', clutch: { unitId: S.SOLO_PLAYER_ID, against: 2 },
      units: m.units.map((u, i) => {
        const alive = u.id === S.SOLO_PLAYER_ID || (i >= 5 && i < 7);
        return { ...u, alive, hp: alive ? 100 : 0, hasC4: u.id === S.SOLO_PLAYER_ID };
      }),
    };
  };
  const result = (kind: MinigameResult['kind'], quality: number, feat: MinigameResult['feat'] = null): MinigameResult =>
    ({ kind, grade: 'ACERTO', quality, kills: 0, success: quality > 0.5, feat });

  it('mão boa vence mais, mão ruim vence menos, e o neutro não muda nada', () => {
    const s = signed('furia');
    const wins = { boa: 0, ruim: 0 };
    for (let round = 1; round <= 80; round++) {
      const m = clutchMatch(s, round);
      const moment = S.generateSoloKeyMoment(m, s.player)!;
      const kind = S.minigameForChoice(m, moment, 'isolar')!;
      const play = (r?: MinigameResult) => S.resolveSoloKeyMoment(m, s, moment.id, 'isolar', r);
      wins.boa += Number(play(result(kind, 1)).result!.success);
      wins.ruim += Number(play(result(kind, 0)).result!.success);
      expect(play(result(kind, 0.5)).result).toEqual(play().result);
      // Nota de outro mini-game não conta.
      expect(play(result('POP_FLASH', 1)).result).toEqual(play().result);
    }
    expect(wins.boa).toBeGreaterThan(wins.ruim + 25);
  });

  it('decisão sem gesto não abre mini-game; o resto devolve um desafio pronto', () => {
    const s = signed('furia');
    const m = clutchMatch(s);
    const moment = S.generateSoloKeyMoment(m, s.player)!;
    for (const c of moment.choices) {
      const kind = S.minigameForChoice(m, moment, c.id);
      expect(S.createMomentMinigame(m, s.player, moment, c.id, 'touch')?.kind ?? null).toBe(kind);
    }
    expect(S.minigameForChoice(m, moment, 'isolar')).not.toBeNull();
    expect(S.minigameForChoice(m, moment, 'inexistente')).toBeNull();
  });

  it('o que a tela desenha é o que decidiu: marca dentro da coluna, prêmio e queda iguais aos da regra', () => {
    const s = signed('furia');
    const seen = new Set<boolean>();
    for (let round = 1; round <= 40; round++) {
      const m = clutchMatch(s, round);
      const moment = S.generateSoloKeyMoment(m, s.player)!;
      const { successPct } = moment.choices.find((c) => c.id === 'isolar')!;
      const kind = S.minigameForChoice(m, moment, 'isolar')!;
      const fx = S.momentOutcomes(m, moment, 'isolar')!;
      const r = S.resolveSoloKeyMoment(m, s, moment.id, 'isolar', result(kind, 0.8)).result!;
      expect(r.chance).toBe(S.gestureChance(successPct, 0.8));
      expect(r.roll! < r.chance!).toBe(r.success);
      const real = r.success ? fx.win : fx.lose;
      expect([r.kills, r.died, r.coachTrustDelta, r.hypeDelta]).toEqual([real.kills ?? 0, !!real.dies, real.trust, real.hype]);
      seen.add(r.success);
    }
    expect(seen.size).toBe(2);
  });

  it('ninja com a mão certa registra o lance', () => {
    const s = signed('furia');
    for (let round = 1; round < 40; round++) {
      const base = clutchMatch(s, round);
      const m: LiveMatchState = {
        ...base, userSide: 'CT', roundPhase: 'postplant', c4State: 'planted', c4Site: 'A', c4TimerSec: 12,
        units: base.units.map((u) => ({ ...u, hasC4: false, side: u.side === 'TR' ? 'CT' : 'TR' })),
      };
      const done = S.resolveSoloKeyMoment(m, s, S.generateSoloKeyMoment(m, s.player)!.id, 'ninja', result('DEFUSE_NINJA', 1, 'DEFUSE_NINJA'));
      if (!done.result!.success) {
        expect(done.match.feats ?? []).toEqual([]);
        continue;
      }
      expect(done.match.feats).toMatchObject([{ kind: 'DEFUSE_NINJA', playerId: S.SOLO_PLAYER_ID, site: 'A' }]);
      return;
    }
    throw new Error('nenhum defuse');
  });
});

describe('mundo vivo na solo', () => {
  it('partida espalha notícia, entrevista, camisa e rivalidade; respostas valem uma vez', () => {
    const s = signed('furia');
    const m = S.createSoloMatch(s, 'de_mirage')!;
    const next = S.finishSoloMatch({ ...s, liveMatch: m }, finish(m, true, { highlights: [clipOf(m, 'ACE', {}, m.units.findIndex((u) => u.id === S.SOLO_PLAYER_ID))] }));
    expect(next.history).toHaveLength(1);
    expect(next.hltv.articles.some((a) => a.kind === 'ACE' && a.headline?.includes('faísca'))).toBe(true);
    expect(next.immersion.hall.plays).toHaveLength(1);
    expect(next.immersion.hall.jerseys).toMatchObject([{ clubId: 'furia', maps: 1, wins: 1 }]);
    const interview = next.hltv.interviews.find((i) => i.status === 'ABERTA')!;
    const answered = S.answerSoloInterview(next, interview.id, interview.options[0].id);
    expect(answered).not.toBe(next);
    expect(S.answerSoloInterview(answered, interview.id, interview.options[0].id)).toBe(answered);
    const message = next.immersion.phone.messages.find((x) => x.replies.length)!;
    const replied = S.answerSoloPhone(next, message.id, message.replies[0].id);
    expect(S.answerSoloPhone(replied, message.id, message.replies[0].id)).toBe(replied);
  });

  it('ranking, líderes e cobertura funcionam com e sem clube', () => {
    for (const s of [rookie(), signed('furia')]) {
      const next = S.advanceSoloWeek(S.simulateSoloMatch(s));
      expect(S.getSoloWorldRanking(next)).toHaveLength(REAL_CLUBS.length);
      expect(S.getSoloStatLeaders(next, 'RATING').leaders.length).toBeGreaterThan(0);
      expect(S.getSoloCoverage(next, S.getSoloFixture(next)).events.length).toBeGreaterThan(0);
    }
  });
});

// ─── Saves ───────────────────────────────────────────────────────────────────

describe('migração de saves antigos', () => {
  it('técnico: ganha tudo com conteúdo, sem perder nada, e só uma vez', () => {
    let played = fm();
    for (let i = 0; i < 6; i++) played = F.advanceCareerWeek(played);
    const old = without(played, FM_LIVING);
    const { data, storage } = memory();
    data.set(F.FM_SAVE_KEY, JSON.stringify(old));
    const s = F.loadFmCareer(storage)!;
    expect(JSON.parse(JSON.stringify(without(s, [...FM_LIVING, 'nextSerial'])))).toEqual(JSON.parse(JSON.stringify(without(played, [...FM_LIVING, 'nextSerial']))));
    expect(s.hltv.articles.length).toBeGreaterThan(0);
    expect(s.boardroom.goals).toHaveLength(3);
    expect(s.comms).toHaveLength(1);
    expect(s.immersion.phone.messages.length).toBeGreaterThan(0);
    expect(s.immersion.stickers.owned.length).toBeGreaterThan(0);
    expect(s.immersion.hall.jerseys[0].maps).toBe(played.matchHistory.length);
    expect(F.migrateFmCareer(s)).toBe(s);
    F.saveFmCareer(s, storage);
    expect(F.loadFmCareer(storage)).toEqual(JSON.parse(JSON.stringify(s)));
    expect(F.advanceCareerWeek(s).week).toBe(s.week + 1);
  });

  it('solo: ganha portal e imersão, com as camisas do histórico', () => {
    let played = signed('furia');
    for (let i = 0; i < 4; i++) played = S.advanceSoloWeek(S.getSoloFixture(played) ? S.simulateSoloMatch(played) : played);
    const { data, storage } = memory();
    data.set(S.SOLO_SAVE_KEY, JSON.stringify(without(played, ['hltv', 'immersion'])));
    const s = S.loadSoloCareer(storage)!;
    expect(without(s, ['hltv', 'immersion'])).toEqual(JSON.parse(JSON.stringify(without(played, ['hltv', 'immersion']))));
    expect(s.hltv.articles.length).toBeGreaterThan(0);
    expect(s.immersion.phone.messages.length).toBeGreaterThan(0);
    expect(s.immersion.stickers.equipped['AK-47']).toBeDefined();
    expect(s.immersion.hall.jerseys.reduce((n, j) => n + j.maps, 0)).toBe(played.history.length);
    S.saveSoloCareer(s, storage);
    expect(S.loadSoloCareer(storage)).toEqual(s);
  });

  it('carreira nova já abre cheia nos dois modos', () => {
    for (const s of [fm(), F.createFmCareer('legacy'), rookie(), rookie({ startPath: 'ACADEMIA' })]) {
      expect(s.hltv.articles.length).toBeGreaterThan(0);
      // O técnico fala nas coletivas; só o jogador solo dá entrevista ao portal.
      expect(s.hltv.interviews.some((i) => i.status === 'ABERTA')).toBe(!('board' in s));
      expect(s.immersion.phone.messages.length).toBeGreaterThan(0);
      expect(s.immersion.stickers.owned.length).toBeGreaterThan(0);
    }
    expect(createHltvPortal({ season: 1, week: 1, absWeek: 1, clubs: fm().clubs, userClubId: null, protagonist: 'x' }).articles.length).toBeGreaterThan(0);
  });
});

describe('três temporadas seguidas', () => {
  it('técnico: valores na faixa, listas com teto e save que cabe no navegador', () => {
    for (const id of ['furia', fm().clubs[34].id]) {
      let s = fm(id);
      for (let i = 0; i < 78; i++) {
        s = F.advanceCareerWeek(s);
        for (const v of [s.hltv.fanSupport, s.board.confidence, s.chemistry, s.immersion.phone.hype, s.immersion.phone.pressure]) expect(v >= 0 && v <= 100).toBe(true);
      }
      expect(s.season).toBe(4);
      expect(s.clubs).toHaveLength(REAL_CLUBS.length);
      for (const c of s.clubs) expect(c.players.filter((p) => p.isStarter)).toHaveLength(5);
      const ids = [...s.clubs.flatMap((c) => c.players), ...s.freeAgents, ...s.academy].map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(s.boardroom.goals.filter((g) => g.status === 'ATIVA').length).toBeGreaterThanOrEqual(3);
      expect(s.legacy.pool.length + s.legacy.hired.length).toBeGreaterThan(0);
      expect(JSON.stringify(s).length).toBeLessThan(1_500_000);
      expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    }
  });

  it('partida ao vivo inteira alimenta o mundo', () => {
    let s = fm();
    let lost = 0;
    // O confronto inteiro, mapa a mapa.
    while (!s.matchHistory.length) {
      s = F.startFmCareerMatch(s);
      let m = s.liveMatch!;
      for (let i = 0; i < 60_000 && !m.finished; i++) m = tickLiveMatch(m, 0.5, metaOf(m));
      expect(m.finished).toBe(true);
      s = F.finishFmCareerMatch(s, m);
      lost += Number(m.winner === 'OPPONENT');
      expect((s.series?.maps ?? s.matchHistory[0].maps)!.at(-1)).toMatchObject({ mapId: m.mapId, scoreOpponent: getOpponentScore(m), playedLive: true });
    }
    expect(s.matchHistory[0].scoreOpponent).toBe(lost);
    // A notícia e o palpite da semana saem quando o clube termina o último jogo dela.
    while (!F.hasPlayedThisWeek(s)) s = F.delegateRestOfWeek(s);
    expect(s.hltv.articles.some((a) => a.matchId === s.matchHistory[0].id)).toBe(true);
    expect(s.immersion.pickem.history).toHaveLength(s.matchHistory.length);
    for (const p of s.immersion.hall.plays) expect(createReplayMatch(p).units).toHaveLength(10);
  });
});
