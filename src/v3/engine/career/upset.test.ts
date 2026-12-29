// O plano para ganhar de quem é favorito: quanto vale por distância, o que pede da semana e se a partida joga a mesma conta.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { createVetoState } from '../../data/initialState.ts';
import type { PrepCard, UpsetPath } from '../../types.ts';
import { zebraSpoils } from '../planRead.ts';
import { isLive } from '../prep.ts';
import { drawnChance, matchChance } from './chance.ts';
import { career, noDiary, playSeries, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState, FmMapResult, FmMatchRecord, UpsetOffer } from './fmCareer.ts';
import { drawRounds } from './quickMatch.ts';
import { fileReceipts } from './receipts.ts';
import { lineupStrength, mean } from './shared.ts';
import { chaosHit, drawPlan, homeMaps, matchPrep, planCard, starOf, starStands, takeUpsetPath } from './upset.ts';

const rivalOf = (s: FmCareerState) => F.getNextFmOpponent(s)!;
const agenda = (s: FmCareerState) => F.getWeeklySchedule(s).blocks.map((b) => b.kind);
/** Um dia do calendário, sem o que é sorteio. */
const days = (s: FmCareerState, n: number): FmCareerState => Array.from({ length: n }).reduce<FmCareerState>((x) => F.stepCareerDay(x).state, s);

/** Segunda-feira de um jogo de um mapa entre dois clubes com esta diferença de força, o do save contra o outro. O par sai da força, nunca do nome. */
function duels(gap: number, most = 16): FmCareerState[] {
  const pairs = REAL_CLUBS.flatMap((us) => REAL_CLUBS.filter((them) => them !== us && Math.abs(lineupStrength(them) - lineupStrength(us) - gap) <= 0.75).map((them) => [us.id, them.id]));
  const step = Math.max(1, Math.floor(pairs.length / most));
  return pairs.filter((_, i) => i % step === 0).slice(0, most).map(([us, them]) => {
    const s: FmCareerState = { ...quiet(career(us)), nextOpponentId: them, veto: createVetoState('BO1'), series: null, demoReview: null };
    return F.studyRival({ ...s, selectedMapId: F.completeFmVeto(s).veto.pickedMaps[0] });
  });
}
/** Jogo de um mapa na tabela também: só assim ele pode ser jogado até o fim com o veto de `duels`. */
const oneMap = (s: FmCareerState): boolean => (F.openSeries(s)?.bestOf ?? 1) === 1;
/** A primeira semana de verdade em que o clube entra como azarão. */
function underdog(bestOf?: number): FmCareerState {
  for (const { id } of [...REAL_CLUBS].sort((a, b) => b.vrsRank - a.vrsRank)) {
    const s = quiet(career(id));
    if (F.upsetView(s) && (!bestOf || s.veto.format === `BO${bestOf}`)) return s;
  }
  throw new Error('Nenhum clube estreia como azarão.');
}
/** Chance no mapa com a semana jogada, com este caminho ou sem plano. */
function onSaturday(s: FmCareerState, path?: UpsetPath): number {
  const chosen = path ? takeUpsetPath(s, rivalOf(s), path) : s;
  const done = F.runWeeklySchedule(F.completeFmVeto(chosen));
  return matchChance(done, rivalOf(done), done.veto.pickedMaps[0], true).chance;
}
const average = (list: readonly number[]) => mean([...list]) * 100;

describe('quanto o plano vale', () => {
  it('quanto melhor eles são, mais a surpresa rende, e mesmo assim menos chance sobra', () => {
    const best = new Map<number, number>();
    for (const [gap, none, to] of [[5, [28, 39], [40, 51]], [8, [17, 28], [33, 43]], [12, [8, 18], [21, 34]]] as const) {
      const list = duels(gap);
      expect(list.length).toBeGreaterThan(0);
      const without = average(list.map((s) => onSaturday(s)));
      const right = average(list.map((s) => Math.max(...F.UPSET_PATHS.map((path) => onSaturday(s, path)))));
      expect([gap, without >= none[0] && without <= none[1]]).toEqual([gap, true]);
      expect([gap, right >= to[0] && right <= to[1]]).toEqual([gap, true]);
      best.set(gap, right);
    }
    expect(best.get(5)!).toBeGreaterThan(best.get(8)!);
    expect(best.get(8)!).toBeGreaterThan(best.get(12)!);
  });

  it('entre iguais não há surpresa, e o favorito que corre joga vantagem fora', () => {
    const plan = (s: FmCareerState, path: UpsetPath) => {
      const done = F.runWeeklySchedule(F.completeFmVeto(takeUpsetPath(s, rivalOf(s), path)));
      const map = done.veto.pickedMaps[0];
      return matchChance(done, rivalOf(done), map, true).chance - matchChance({ ...done, upsetPlan: null }, rivalOf(done), map, true).chance;
    };
    const [even, ahead] = [duels(0), duels(-8)];
    for (const path of ['STAR', 'HOME', 'VICE', 'HIDDEN'] as const) expect([path, Math.abs(average(even.map((s) => plan(s, path)))) < 4]).toEqual([path, true]);
    expect(average(even.map((s) => plan(s, 'CHAOS')))).toBeLessThan(-2);
    expect(average(ahead.map((s) => plan(s, 'CHAOS')))).toBeLessThan(-8);
  });

  it('o caminho errado não ajuda: correr contra quem estudou você, marcar um time sem craque', () => {
    const list = duels(8, 60);
    const waiting = list.filter((s) => F.rivalStyle(rivalOf(s)).style === 'ANTI_STRAT');
    const slow = list.filter((s) => F.rivalStyle(rivalOf(s)).style === 'LENTO');
    if (waiting.length) expect(average(waiting.map((s) => onSaturday(s, 'CHAOS') - onSaturday(s)))).toBeLessThan(1);
    if (slow.length) expect(average(slow.map((s) => onSaturday(s, 'CHAOS') - onSaturday(s)))).toBeGreaterThan(8);
    const sorted = [...list].sort((a, b) => starStands(rivalOf(a)) - starStands(rivalOf(b)));
    const gain = (s: FmCareerState) => onSaturday(s, 'STAR') - onSaturday(s);
    expect(average(sorted.slice(-5).map(gain))).toBeGreaterThan(average(sorted.slice(0, 5).map(gain)) + 5);
  });

  it('decidido na sexta vale menos que na segunda, e só o treino feito depois da escolha conta', () => {
    for (const path of F.UPSET_PATHS) {
      const worth = (s: FmCareerState) => {
        const done = F.runWeeklySchedule(takeUpsetPath(s, rivalOf(s), path));
        return F.explainFmChance(done)!.parts.PLAN;
      };
      const list = duels(8, 8);
      expect([path, average(list.map(worth)) > average(list.map((s) => worth(days(s, 4))))]).toEqual([path, true]);
    }
  });
});

describe('a escolha', () => {
  it('a tela só fala em zebra com o time azarão, e põe na frente o que mais rende', () => {
    for (const s of duels(-8, 4)) expect(F.upsetView(s)).toBeNull();
    const s = underdog();
    const view = F.upsetView(s)!;
    expect(view.now).toBeLessThan(0.42);
    expect(view.now).toBeCloseTo(F.estimateFmSeriesProbability(s)!, 6);
    expect(view.offers.map((o) => o.chance)).toEqual(view.offers.map((o) => o.chance).sort((a, b) => b - a));
    for (const o of view.offers) expect(view.now * 100 + o.training + o.plan).toBeCloseTo(o.chance * 100, 6);
    // Na tela os números são inteiros, e a conta tem de fechar à vista.
    for (const o of [null, ...view.offers]) {
      const { now, training, plan, total } = F.upsetSum(view, o);
      expect([now + training + plan, total]).toEqual([total, Math.round((o?.chance ?? view.base) * 100)]);
    }
    expect(F.upsetSum(view, null).plan).toBe(0);
    expect(view.chosen).toBeNull();
  });

  it('o número prometido é o que chega ao sábado', () => {
    const s = underdog();
    const promised = F.upsetView(s)!.offers.find((o) => o.path === 'STAR')!;
    const saturday = days(F.chooseUpset(s, 'STAR'), 5);
    expect(F.getDiary(saturday).day).toBe(F.MATCH_DAY);
    expect(Math.abs(F.estimateFmSeriesProbability(saturday)! - promised.chance) * 100).toBeLessThan(1.5);
    const now = F.upsetView(saturday)!.chosen!;
    expect(now.path).toBe('STAR');
    expect(now.days.map((d) => d.state)).toEqual(now.days.map(() => 'DONE'));
    expect(now.days).toHaveLength(now.need);
  });

  it('trocar de caminho ou desistir devolve a semana, e escolher de novo não mexe em nada', () => {
    const s = underdog();
    const chaos = F.chooseUpset(s, 'CHAOS');
    expect(agenda(chaos)).not.toEqual(agenda(s));
    expect(F.chooseUpset(chaos, 'CHAOS')).toBe(chaos);
    expect(agenda(F.chooseUpset(chaos, 'STAR'))).toEqual(agenda(F.chooseUpset(s, 'STAR')));
    expect(agenda(F.dropUpset(chaos))).toEqual(agenda(s));
    expect(F.dropUpset(chaos).upsetPlan).toBeNull();
    // Na quarta, o que já foi treinado fica; o resto volta. O treino que a pessoa trocou por cima do plano é dela.
    const wednesday = days(chaos, 2);
    expect(agenda(F.dropUpset(wednesday))).toEqual([...agenda(chaos).slice(0, 2), ...agenda(s).slice(2)]);
    const [swap] = chaos.upsetPlan!.swaps;
    const mine = F.setTrainingBlock(chaos, swap.day, { kind: 'RETAKE' });
    expect(agenda(F.dropUpset(mine))[swap.day]).toBe('RETAKE');
  });

  it('o conselho de treino não mexe nos dias do plano', () => {
    for (const s of duels(8, 6)) for (const path of F.UPSET_PATHS) {
      const chosen = F.chooseUpset(s, path);
      const kept = F.upsetView(chosen)!.chosen!.days;
      const after = agenda(F.trainAsked(chosen));
      expect([path, kept.map((d) => after[d.day])]).toEqual([path, kept.map((d) => d.kind)]);
    }
  });

  it('levar para casa leva o veto junto', () => {
    for (const bestOf of [1, 3]) {
      const s = F.chooseUpset(underdog(bestOf), 'HOME');
      const home = homeMaps(s, rivalOf(s));
      const detail = F.upsetView(s)!.chosen!.detail;
      const done = F.completeFmVeto(s);
      expect(done.veto.pickedMaps).toEqual(expect.arrayContaining(home));
      expect(detail).toMatchObject({ path: 'HOME', maps: home, steps: done.veto.steps.slice(s.veto.steps.length) });
      expect(s.selectedMapId).toBe(done.veto.pickedMaps[0]);
    }
  });

  it('punir um costume estuda o time antes, e a resposta sai do plano', () => {
    const s = underdog();
    const chosen = F.chooseUpset(s, 'VICE');
    expect(F.hasStudied(chosen, rivalOf(s).id)).toBe(true);
    expect(F.demoSessionsLeft(chosen)).toBe(F.demoSessionsLeft(s) - 1);
    const prep = matchPrep(chosen, rivalOf(chosen), chosen.selectedMapId);
    expect(prep.filter((c) => c.id === 'answer')).toEqual([]);
    expect(prep[0]).toMatchObject({ source: 'PLAN' });
    expect(F.upsetView(chosen)!.chosen!.detail).toMatchObject({ path: 'VICE', answer: { card: { when: prep[0].when } } });
  });
});

describe('na partida', () => {
  it('a aposta sorteada é a mesma no 3D e com o assistente, e a chance da tela é a média das duas partidas', () => {
    const s = F.completeFmVeto(F.chooseUpset(F.studyRival(underdog()), 'CHAOS'));
    const rival = rivalOf(s);
    const m = F.startFmCareerMatch(s).liveMatch!;
    expect(m.plan).toMatchObject({ path: 'CHAOS', rehearsed: { done: 0, of: 3 }, hit: drawPlan(s, rival, m.id), gain: planCard(s, rival, m.mapId, true)!.pp });
    expect([m.odds!.chance, !!m.nerves]).toEqual([Math.round(matchChance(s, rival, m.mapId).chance * 100), true]);
    expect(m.prep).toEqual(matchPrep(s, rival, m.mapId, m.plan!.hit));
    expect([m.coach!.plans.TR, m.coach!.plans.CT]).toEqual([{ style: 'AGRESSIVO', economy: 'AGRESSIVA' }, { style: 'AGRESSIVO', economy: 'AGRESSIVA' }]);
    const hit = chaosHit(s, rival, s.upsetPlan!, true);
    const mixed = hit * drawnChance(s, rival, m.mapId, true) + (1 - hit) * drawnChance(s, rival, m.mapId, false);
    expect(matchChance(s, rival, m.mapId, true).chance).toBeCloseTo(mixed, 9);
    expect(drawnChance(s, rival, m.mapId, true)).toBeGreaterThan(drawnChance(s, rival, m.mapId, false) + 0.15);
  });

  it('cada caminho acende na hora dele, com o plano na frente das fichas', () => {
    const s = F.completeFmVeto(F.studyRival(underdog()));
    const live = (path: UpsetPath, moment?: F.HiddenMoment) => F.startFmCareerMatch(F.chooseUpset(s, path, moment)).liveMatch!;
    const star = live('STAR');
    const marked = star.units.find((u) => u.id === star.plan!.starId)!;
    expect(marked.side).not.toBe(star.userSide);
    expect(star.units.find((u) => u.id === star.plan!.markerId)!.side).toBe(star.userSide);
    expect(isLive(star, star.prep![0])).toBe(true);
    expect(isLive({ ...star, units: star.units.map((u) => (u === marked ? { ...u, alive: false } : u)) }, star.prep![0])).toBe(false);
    const at = (moment: F.HiddenMoment, round: number, scoreTR = 0, scoreCT = 0) => {
      const m = live('HIDDEN', moment);
      return isLive({ ...m, round, scoreTR, scoreCT }, m.prep![0]);
    };
    expect([at('PISTOL', 1), at('PISTOL', 13), at('PISTOL', 5)]).toEqual([true, true, false]);
    expect([at('LAST', 12, 5, 6), at('LAST', 24, 12, 11), at('LAST', 13, 6, 6)]).toEqual([true, true, false]);
    expect([at('POINT', 20, 12, 7), at('POINT', 20, 7, 12), at('POINT', 20, 10, 9)]).toEqual([true, true, false]);
    for (const path of F.UPSET_PATHS) expect(live(path).prep![0].source).toBe('PLAN');
  });

  it('o plano é deste jogo: some com ele e devolve a agenda, e save antigo ou recarregado abre igual', () => {
    const start = underdog();
    const s = days(F.chooseUpset(start, 'CHAOS'), 5);
    expect(agenda(s)).not.toEqual(agenda(start));
    const saved: FmCareerState = JSON.parse(JSON.stringify(s));
    expect(saved).toEqual(s);
    expect(planCard(saved, rivalOf(saved), saved.selectedMapId)).toEqual(planCard(s, rivalOf(s), s.selectedMapId));
    const after = F.delegateCurrentFixture(s, F.getDayContext(s).fixture!.key);
    expect(after.matchHistory.length).toBeGreaterThan(s.matchHistory.length);
    expect([after.upsetPlan, agenda(after)]).toEqual([null, agenda(start)]);
    const old = noDiary(underdog());
    delete old.upsetPlan;
    expect(F.migrateFmCareer(old).upsetPlan ?? null).toBeNull();
    expect(F.estimateFmSeriesProbability(old)).toBeGreaterThan(0);
  });
});

describe('depois do jogo', () => {
  const saturday = (s: FmCareerState, path?: UpsetPath) => days(path ? F.chooseUpset(s, path) : s, 5);
  /** O jogo da semana com o assistente. */
  const played = (s: FmCareerState): FmMatchRecord => F.delegateCurrentFixture(s, F.getDayContext(s).fixture!.key).matchHistory[0];

  it('o resultado guarda a chance com o plano e sem ele, e o que ele fez em campo', () => {
    const start = F.studyRival(underdog(1));
    for (const path of F.UPSET_PATHS) {
      const s = saturday(start, path);
      const record = played(s);
      const { plan, ...odds } = record.upset!;
      expect(odds).toEqual({ chance: Math.round(F.estimateFmSeriesProbability(s)! * 100), without: Math.round(F.estimateFmSeriesProbability({ ...s, upsetPlan: null })! * 100) });
      expect(plan).toMatchObject({ path, rehearsed: { done: F.upsetView(s)!.chosen!.need, of: F.upsetView(s)!.chosen!.need } });
      expect([plan!.on.won + plan!.off.won, plan!.on.total + plan!.off.total]).toEqual([record.scoreUser, record.scoreUser + record.scoreOpponent]);
      expect(F.listedReceipts(record)!.filter((r) => r.source === 'PLAN')).toEqual([]);
      if (path === 'CHAOS') expect(plan!.bets!.total).toBe(1);
      if (path === 'STAR') expect(plan!.star).toMatchObject({ id: starOf(rivalOf(s)).id, usual: starOf(rivalOf(s)).stats.rating });
      // Em 3D o registro sai igual, com o que a partida contou.
      expect(playSeries(s, true).matchHistory[0].upset).toMatchObject({ ...odds, plan: { path } });
    }
  });

  it('em série o plano conta os mapas em que valeu, e a chance é a de antes do primeiro', () => {
    const s = saturday(F.studyRival(underdog(3)), 'STAR');
    const before = Math.round(F.estimateFmSeriesProbability(s)! * 100);
    const record = played(s);
    const rounds = record.maps!.reduce((n, m) => n + m.scoreUser + m.scoreOpponent, 0);
    expect(record.upset!.chance).toBe(before);
    expect(record.upset!.plan!.on.total + record.upset!.plan!.off.total).toBe(rounds);
  });

  it('sem plano o azarão guarda só a chance, e o favorito nem isso', () => {
    const { upset } = played(saturday(underdog(1)));
    expect(upset).toEqual({ chance: upset!.without, without: upset!.without });
    const favourite = [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank).map(({ id }) => quiet(career(id))).find((s) => F.estimateFmSeriesProbability(s)! > 0.6)!;
    expect(played(saturday(favourite)).upset).toBeUndefined();
  });

  it('o jogo antigo guarda a chance e esquece os detalhes', () => {
    const s = saturday(F.studyRival(underdog(1)), 'STAR');
    const record = played(s);
    const { matchHistory } = fileReceipts({ ...s, matchHistory: Array.from({ length: 40 }, (_, i) => ({ ...record, id: `r${i}` })) }, [{ prep: record.prep } as FmMapResult]);
    expect(matchHistory[1].upset).toEqual(record.upset);
    expect(matchHistory[39].upset).toEqual({ chance: record.upset!.chance, without: record.upset!.without });
  });

  it('com o assistente o craque marcado joga abaixo do que costuma', () => {
    const list = duels(8, 60).filter(oneMap).filter((s) => starStands(rivalOf(s)) > 5).slice(0, 10);
    const drop = list.map((s) => played(saturday(s, 'STAR')).upset!.plan!.star!).map(({ rating, usual }) => usual - rating);
    expect(list.length).toBeGreaterThan(3);
    expect(mean(drop)).toBeGreaterThan(0.05);
  });

  it('com o assistente a jogada escondida pesa no pistol, sem mexer no placar', () => {
    const pistols = (play?: Pick<PrepCard, 'when' | 'pp'>) => mean(Array.from({ length: 2000 }, (_, seed) => {
      const rounds = drawRounds(makeRng(seed), 9, 13, play);
      expect([rounds.length, rounds.replaceAll('O', '').length]).toEqual([22, 9]);
      return Number(rounds[0] === 'U') + Number(rounds[12] === 'U');
    }));
    expect(pistols({ when: 'PISTOL', pp: 25 }) - pistols()).toBeGreaterThan(0.35);
  });

  it('quanto menor era a chance, mais a zebra rende, e a derrota não rende nada', () => {
    const at = (without: number, won = true) => zebraSpoils({ chance: without, without }, won);
    for (const key of ['morale', 'board', 'fans', 'will'] as const) {
      const list = [12, 20, 28, 35].map((pct) => at(pct)[key]);
      expect(list).toEqual([...list].sort((a, b) => b - a));
      expect(list[3]).toBeGreaterThan(0);
      expect([at(36)[key], at(5, false)[key], zebraSpoils(undefined, true)[key]]).toEqual([0, 0, 0]);
    }
    // O plano ajuda a ganhar. Quem era o favorito não muda por causa dele.
    expect(zebraSpoils({ chance: 48, without: 20 }, true)).toEqual(at(20));
  });

  it('a zebra pesa no vestiário, na diretoria, na torcida e em quem o mercado quer, que esquece em seis semanas', () => {
    const [eve, after] = duels(8, 60).filter(oneMap).map((s) => saturday(s)).map((s) => [s, F.delegateCurrentFixture(s, F.getDayContext(s).fixture!.key)] as const)
      .find(([, x]) => x.matchHistory[0].result === 'V' && x.matchHistory[0].upset!.without <= 35)!;
    const [record] = after.matchHistory;
    const zebra = zebraSpoils(record.upset, true);
    const { moraleDelta, spoils } = after.quickMatch!;
    expect(moraleDelta).toBeGreaterThan(zebra.morale);
    expect(spoils!.board).toBeGreaterThan(zebra.board);
    expect(spoils!.fans).toBeGreaterThan(zebra.fans);
    expect(spoils!.will).toBe(zebra.will);
    expect(after.hltv.fanSupport).toBe(eve.hltv.fanSupport + spoils!.fans);
    // Uma meta de patrocinador que fecha no mesmo jogo soma por fora.
    expect(after.board.confidence).toBeGreaterThanOrEqual(eve.board.confidence + spoils!.board);

    const [player] = rivalOf(eve).players;
    const pull = (s: FmCareerState) => F.getPlayerWill(s, player).reasons.find((r) => r.code === 'ZEBRA');
    const later = (weeks: number): FmCareerState => ({ ...after, week: after.week + weeks });
    expect(pull(after)).toEqual({ code: 'ZEBRA', delta: zebra.will, data: { club: record.opponentName } });
    expect(pull(later(3))!.delta).toBe(Math.round(zebra.will / 2));
    expect(pull(later(6))).toBeUndefined();
    // Jogo de save antigo não guardava a chance.
    expect(pull({ ...after, matchHistory: [{ ...record, upset: undefined }] })).toBeUndefined();
  });
});

const offered = (s: FmCareerState, path: UpsetPath): UpsetOffer => F.upsetView(s)!.offers.find((o) => o.path === path)!;
describe('o que cada caminho mostra', () => {
  it('a correria não conta antes do estudo como eles jogam, e a jogada escondida diz o valor de cada hora', () => {
    const s = underdog();
    expect(offered(s, 'CHAOS').detail).toMatchObject({ path: 'CHAOS', style: null });
    const studied = F.studyRival(s);
    expect(offered(studied, 'CHAOS').detail).toMatchObject({ path: 'CHAOS', style: F.rivalStyle(rivalOf(s)).style });
    const hidden = offered(studied, 'HIDDEN').detail;
    expect(hidden.path === 'HIDDEN' && hidden.points.PISTOL > 0 && hidden.points.LAST > 0 && hidden.points.POINT > 0).toBe(true);
    const later = F.chooseUpset(F.chooseUpset(studied, 'HIDDEN'), 'HIDDEN', 'POINT');
    expect(later.upsetPlan).toMatchObject({ path: 'HIDDEN', moment: 'POINT' });
    expect(agenda(later)).toEqual(agenda(F.chooseUpset(studied, 'HIDDEN')));
  });
});
