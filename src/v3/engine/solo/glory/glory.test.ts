// O que a carreira guarda: momentos de placar, páginas do ano, passagens, feitos, EVP e as matérias que são só do atleta.
import { describe, expect, it } from 'vitest';
import type { LiveMatchState } from '../../../types.ts';
import { isSoloEvp } from '../race.ts';
import { tellEvp, tellGlory } from '../papers.ts';
import * as S from '../soloCareer.ts';
import type { SoloCareerState, SoloFixture, SoloMatchRecord, SoloMomentKind, SoloMomentResult } from '../types.ts';
import { closeSeasonPage, gloryAfterMatch, isSoloDebut } from './glory.ts';

const born = (seed = 7, startPath?: 'ACADEMIA') => S.createSoloCareer({ nick: 'faísca', age: 17, role: 'ENTRY', archetype: 'AGRO_ENTRY', seed, startPath });
const signed = (clubId = 'furia', s = born()): SoloCareerState => ({ ...s, contract: { clubId, rolePromise: 'ESTRELA', salaryK: 10, monthsLeft: 24 } });
const week = (s: SoloCareerState) => S.advanceSoloWeek(S.suggestSoloRoutine(s).reduce(S.chooseSoloAction, s.offers[0] ? S.respondSoloOffer(s, s.offers[0].id, 'ACEITAR') : s));
const play = (s: SoloCareerState, weeks: number) => { const all = [s]; while (all.length <= weeks) all.push(week(all.at(-1)!)); return all; };
/** O save como o jogo antigo gravava. */
const old = (s: SoloCareerState): SoloCareerState => ({ ...s, glory: undefined, seasons: undefined });

describe('momentos de placar', () => {
  const s = signed();
  const start = S.createSoloMatch(s, 'de_mirage')!;
  const at = (scoreTR: number, scoreCT: number, id = 0): LiveMatchState =>
    ({ ...start, id: `placar-${id}`, round: scoreTR + scoreCT + 1, scoreTR, scoreCT, roundPhase: 'setup', roundElapsedSec: 8 });
  const found = (kind: SoloMomentKind, us: number, them: number) =>
    Array.from({ length: 40 }, (_, i) => at(us, them, i)).map((m) => ({ m, moment: S.generateSoloKeyMoment(m, s.player)! })).find((x) => x.moment?.kind === kind);

  it.each([['PISTOL', 0, 0], ['PISTOL', 7, 5], ['MATCH_POINT', 12, 7], ['MATCH_POINT', 9, 12], ['PRORROGACAO', 12, 12], ['MATCH_POINT', 15, 13]] as const)('%s no %i–%i: três escolhas, e a chance mostrada é a usada', (kind, us, them) => {
    const { m, moment } = found(kind, us, them)!;
    expect(new Set(moment.choices.map((c) => c.risk))).toEqual(new Set(['BAIXO', 'MEDIO', 'ALTO']));
    let games = 0;
    for (const c of moment.choices) {
      const { result, match } = S.resolveSoloKeyMoment(m, s, moment.id, c.id);
      expect(result).toMatchObject({ kind, chance: c.successPct, enemies: 5 });
      expect(result!.success).toBe(result!.roll! < c.successPct);
      expect(match.paused).toBe(false);
      games += Number(S.minigameForChoice(m, moment, c.id) !== null);
    }
    expect(games).toBeGreaterThan(0);
  });

  it('não aparecem fora do placar deles', () => {
    for (const [us, them] of [[3, 2], [8, 4], [11, 9], [12, 13]] as const) expect(found('PRORROGACAO', us, them)).toBeUndefined();
    for (const [us, them] of [[3, 2], [11, 9], [12, 12]] as const) expect(found('MATCH_POINT', us, them)).toBeUndefined();
    for (const [us, them] of [[1, 0], [7, 6]] as const) expect(found('PISTOL', us, them)).toBeUndefined();
  });

  it('a cena diz por que o lance pesa, e jogo comum não diz nada', () => {
    const stake = (fixture: Partial<SoloFixture>, extra = {}) => {
      const m = at(12, 12);
      return S.generateSoloKeyMoment({ ...m, solo: { ...m.solo!, debut: undefined, ...extra, fixture: { ...m.solo!.fixture, kind: 'OFICIAL', phase: 'GRUPOS', tournamentKind: 'LIGA', lan: false, pressure: 'BAIXA', ...fixture } } }, s.player)!.stake;
    };
    expect(stake({})).toBeUndefined();
    expect(stake({ phase: 'FINAL' })).toBe('FINAL');
    expect(stake({ phase: 'FINAL', tournamentKind: 'MAJOR' })).toBe('FINAL_MAJOR');
    expect(stake({ tournamentKind: 'MAJOR' })).toBe('MAJOR');
    expect(stake({ lan: true, pressure: 'MAXIMA' })).toBe('ARENA');
    expect(stake({}, { debut: true })).toBe('ESTREIA');
    expect(stake({}, { rivalId: start.units[7].id })).toBe('RIVAL');
    expect(stake({}, { rivalId: 'ausente' })).toBeUndefined();
  });

  it('a primeira partida oficial é a estreia, e só ela', () => {
    expect(isSoloDebut(s)).toBe(true);
    expect(start.solo!.debut).toBe(true);
    expect(isSoloDebut({ ...s, milestones: ['estreia'] })).toBe(false);
  });
});

describe('páginas do ano', () => {
  const run = play(born(7, 'ACADEMIA'), 60);
  const now = run.at(-1)!;

  it('cada virada fecha uma página com os números do motor, e a atual segue aberta', () => {
    expect(now.season).toBe(3);
    expect(now.seasons!.map((p) => p.season)).toEqual([1, 2]);
    const pages = S.getSoloSeasons(now);
    expect(pages.map((p) => [p.season, p.live, p.partial])).toEqual([[3, true, false], [2, false, false], [1, false, false]]);
    const sum = (of: (p: (typeof pages)[number]) => number) => pages.reduce((n, p) => n + of(p), 0);
    expect([sum((p) => p.maps), sum((p) => p.wins), sum((p) => p.kills)]).toEqual([now.careerStats.maps, now.careerStats.wins, now.careerStats.kills]);
    expect(sum((p) => p.ratingSum)).toBeCloseTo(now.careerStats.ratingSum, 6);
    expect(sum((p) => p.trophies.length)).toBe(now.awards.filter((a) => a.kind === 'TROFEU').length);
    // Fechar duas vezes não cria página repetida.
    expect(closeSeasonPage(closeSeasonPage(now)).seasons!.map((p) => p.season)).toEqual([1, 2, 3]);
  });

  it('save antigo remonta os anos do histórico e avisa que a conta é parcial', () => {
    const before = old(now);
    const pages = S.getSoloSeasons(before);
    expect(pages.map((p) => [p.season, p.partial])).toEqual([[3, false], [2, true], [1, true]]);
    // Com o histórico inteiro, os números batem com os do motor.
    expect(pages[2]).toMatchObject({ maps: now.seasons![0].maps, wins: now.seasons![0].wins, best: now.seasons![0].best });
    const lost = { ...before, history: before.history.slice(0, 3) };
    expect(S.getSoloSeasons(lost)).toHaveLength(3);
    expect(S.getSoloSeasons(lost)[2].maps).toBe(0);
    expect(S.getSoloSpells(lost).reduce((n, x) => n + x.maps, 0)).toBeGreaterThan(3);
    // E a carreira segue daí.
    const next = play(lost, 30).at(-1)!;
    expect(next.seasons!.map((p) => p.season)).toEqual([1, 2, 3]);
    expect(next.glory!.partial).toBe(true);
  });

  it('as passagens somam a carreira, e o save antigo com o histórico inteiro conta o mesmo', () => {
    const spells = S.getSoloSpells(now);
    expect(spells.reduce((n, x) => n + x.maps, 0)).toBe(now.careerStats.maps);
    expect(spells[0].clubId).toBe(now.contract?.clubId ?? null);
    expect(S.getSoloSpells(old(now))).toEqual(spells);
    expect(S.getSoloFeats(old(now))).toEqual(S.getSoloFeats(now));
  });

  it('save novo, sem jogo nenhum, abre tudo', () => {
    for (const s of [born(), born(7, 'ACADEMIA')]) {
      expect(S.getSoloSeasons(s)).toMatchObject([{ season: 1, maps: 0, live: true, best: null }]);
      expect(S.getSoloSpells(s)).toHaveLength(1);
      expect([S.getSoloFeats(s), S.getSoloRivalries(s)]).toEqual([[], []]);
    }
  });

  it('rivalidades: os clubes mais enfrentados na frente, com o placar', () => {
    const hall = { ...now.immersion.hall, rivalries: [{ clubId: 'navi', name: 'NAVI', played: 2, lost: 2, worst: '3–13' }, { clubId: 'g2', name: 'G2', played: 5, lost: 1, worst: '9–13' }] };
    expect(S.getSoloRivalries({ ...now, immersion: { ...now.immersion, hall } })).toMatchObject([{ clubId: 'g2', won: 4, lost: 1 }, { clubId: 'navi', won: 0, lost: 2 }]);
  });
});

const fixture = S.getSoloFixture(signed())!;
const record = (change: Partial<SoloMatchRecord> = {}, f: Partial<SoloFixture> = {}): SoloMatchRecord => ({
  id: `m-${JSON.stringify([change, f]).length}`, season: 1, week: 3, clubId: 'furia', mapId: 'de_mirage', scoreUser: 13, scoreOpponent: 8, result: 'V', kills: 18, deaths: 14, adr: 80, kast: 72, impact: 1.1, rating: 1.1,
  mvp: false, trophy: false, moments: [], playedLive: true, fixture: { ...fixture, kind: 'OFICIAL', tier: 1, phase: 'SEMIFINAL', tournamentKind: 'LIGA', opponentId: 'navi', opponentName: 'NAVI', ...f }, ...change,
});
const clutch = (enemies: number | undefined, change: Partial<SoloMomentResult> = {}) => ({ kind: 'CLUTCH', choiceId: 'isolar', success: true, kills: 2, enemies, ...change }) as SoloMomentResult;

describe('feitos', () => {
  const after = (s: SoloCareerState, r: SoloMatchRecord) => gloryAfterMatch(s, { ...s, history: [r, ...s.history], careerStats: { ...s.careerStats, maps: s.careerStats.maps + 1, bestRating: Math.max(s.careerStats.bestRating, r.rating) } }, r);

  it('clutch lembra quantos estavam vivos; guardar a arma não conta', () => {
    const s = after(signed(), record({ moments: [clutch(4)] }));
    expect(S.getSoloFeats(s).find((f) => f.id === 'CLUTCH')).toMatchObject({ value: 4, night: { opponentName: 'NAVI' } });
    const saved = after(signed(), record({ moments: [clutch(4, { choiceId: 'guardar', kills: 0 }), clutch(3, { success: false })] }));
    expect(S.getSoloFeats(saved).some((f) => f.id === 'CLUTCH')).toBe(false);
    // Lance gravado antes do campo: valem os abates.
    expect(after(signed(), record({ moments: [clutch(undefined)] })).glory!.clutch!.enemies).toBe(2);
  });

  it('a maior sequência fica mesmo depois da derrota', () => {
    let s = signed();
    for (const won of [true, true, true, false, true]) s = after(s, record({ result: won ? 'V' : 'D', scoreUser: won ? 13 : 5, scoreOpponent: won ? 8 : 13 }));
    expect(s.glory).toMatchObject({ streak: 1, bestStreak: { n: 3 } });
  });

  it('a melhor noite que o histórico esqueceu fica só com o número', () => {
    const s = { ...signed(), careerStats: { ...born().careerStats, maps: 200, bestRating: 1.9 }, history: [record({ rating: 1.2 })] };
    expect(S.getSoloFeats(s).find((f) => f.id === 'RATING')).toEqual({ id: 'RATING', value: 1.9 });
  });

  describe('matérias', () => {
    const codeOf = (r: SoloMatchRecord, change: Partial<Parameters<typeof tellGlory>[2]> = {}, s = signed()) => {
      const told = tellGlory(s, r, { debut: false, clutch: 0, streak: 1, revenge: false, ...change });
      return told === s ? null : told.hltv.articles[0].tale!.code;
    };
    it('cada noite tem a sua, e jogo comum não tem nenhuma', () => {
      const maps = (n: number) => ({ ...signed(), careerStats: { ...born().careerStats, maps: n, wins: 20 } });
      expect(codeOf(record())).toBeNull();
      expect(codeOf(record(), { debut: true })).toBe('S_ESTREIA');
      expect(codeOf(record({ rating: 1.8 }))).toBe('S_HISTORICA');
      expect(codeOf(record(), { clutch: 3 })).toBe('S_CLUTCH');
      expect(codeOf(record(), { clutch: 2 })).toBeNull();
      expect(codeOf(record({ scoreOpponent: 11 }), { clutch: 2 })).toBe('S_CLUTCH');
      expect(codeOf(record(), { revenge: true })).toBe('S_VINGANCA');
      expect([50, 100, 150, 200].map((n) => codeOf(record(), {}, maps(n)))).toEqual(['S_MAPAS', 'S_MAPAS', null, 'S_MAPAS']);
      expect(codeOf(record(), { streak: 5 })).toBe('S_SEQUENCIA');
      expect(codeOf(record({ rating: 0.5, result: 'D', scoreUser: 4, scoreOpponent: 13 }))).toBe('S_APAGADO');
      // Fila com rating alto já virou notícia pela porta de sempre.
      expect(codeOf(record({ rating: 1.8 }, { kind: 'MIX' }))).toBeNull();
    });
    it('a mesma manchete não sai duas vezes', () => {
      const s = tellEvp(signed(), record());
      expect(tellEvp(s, record())).toBe(s);
    });
    it('vencer o ex-clube é notícia de reencontro', () => {
      const s = after({ ...signed('navi') }, record({ clubId: 'navi' }, { opponentId: 'g2', opponentName: 'G2' }));
      const back = after({ ...s, contract: { ...s.contract!, clubId: 'furia' } }, record({ week: 4, id: 'volta' }));
      expect(back.hltv.articles[0].tale!.code).toBe('S_VINGANCA');
    });
  });
});

describe('EVP', () => {
  const s = signed();
  it('mata-mata de Tier 1 ou 2 com rating alto, sem ser o MVP, uma vez por campeonato', () => {
    const great = record({ rating: 1.4 });
    expect(isSoloEvp(s, great, 'outro')).toBe(true);
    expect(isSoloEvp(s, great, S.SOLO_PLAYER_ID)).toBe(false);
    expect(isSoloEvp(s, record({ rating: 1.2 }), null)).toBe(false);
    expect(isSoloEvp(s, record({ rating: 1.4 }, { phase: 'GRUPOS' }), null)).toBe(false);
    expect(isSoloEvp(s, record({ rating: 1.4 }, { tier: 3 }), null)).toBe(false);
    expect(isSoloEvp(s, record({ rating: 1.4 }, { kind: 'ACADEMIA' }), null)).toBe(false);
    const award = { season: 1, week: 2, kind: 'EVP_EVENTO' as const, label: great.fixture.tournamentName };
    expect(isSoloEvp({ ...s, awards: [award] }, great, null)).toBe(false);
    expect(isSoloEvp({ ...s, season: 2, awards: [award] }, great, null)).toBe(true);
  });

  it('na carreira jogada, entra na estante e na página do ano sem mexer em hype nem XP', () => {
    let seen = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const strong = signed('vitality', born(seed));
      const star = { ...strong, player: { ...strong.player, attributes: strong.player.attributes.map(() => 97) as typeof strong.player.attributes, overall: 97, potential: 99 } };
      for (const s of play(star, 25)) seen = Math.max(seen, S.getSoloSeasons(s)[0].evps);
    }
    expect(seen).toBeGreaterThan(0);
    // Quem ganha a taça e o EVP todo fim de semana não existe.
    expect(seen).toBeLessThan(12);
  });
});
