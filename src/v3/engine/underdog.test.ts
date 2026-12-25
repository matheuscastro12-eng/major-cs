// O plano contra o favorito em campo: a jogada combinada sai, a aposta se mostra, eles sentem o placar e o fim do mapa diz
// no que o plano deu.
import { describe, expect, it } from 'vitest';
import type { LivePlan, LiveMatchState, MapMeta, MatchOdds, NerveEvent, PlanMove, PrepCard, PrepWhen, Side, TeamBuy, TeamStyle } from '../types.ts';
import { createCoach, TELLS_AFTER } from './coach.ts';
import { answerCoachDecision, applyCoachOrder, applyTacticalTimeout, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { nervesAfterRound, nervesPp, rivalMood } from './nerves.ts';
import { livePlanFacts, planOutcome, planVerdict, rateOf } from './planRead.ts';
import type { PlanFacts } from './planRead.ts';
import { benchLogit, isLive, ppNow, prepViews, STALE } from './prep.ts';
import { readOpening } from './roundRead.ts';
import { planMove } from './underdog.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/de_mirage_meta.json', { eager: true, import: 'default' });
const meta = metaFiles['/public/maps3d/de_mirage_meta.json'];
const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 84, age: 24 }));
const card = (when: PrepWhen, pp: number): PrepCard => ({ id: 'plan', source: 'PLAN', label: 'Jogo bagunçado', when, pp, logit: pp * 0.016 });

/** Uma partida com o plano na mão, contra quem entrou favorito. */
function match(plan?: LivePlan, prep: PrepCard[] = [], seed = 1, style: TeamStyle = plan?.path === 'CHAOS' ? 'AGRESSIVO' : 'PADRAO'): LiveMatchState {
  return createLiveMatchFromLineups({
    id: `plano-${seed}`, mapId: 'de_mirage', seed, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'), startRound: 1,
    opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'], plan, prep, underdog: !!plan,
    coach: createCoach('x', { TR: { style, economy: 'AGRESSIVA' }, CT: { style, economy: 'AGRESSIVA' } }),
  });
}
const chaos = (hit: boolean, seed = 1) => match({ path: 'CHAOS', hit, gain: 11 }, [card('MOVE', hit ? 11 : -14)], seed);
function run(m: LiveMatchState, stop: (m: LiveMatchState) => boolean): LiveMatchState {
  for (let i = 0; i < 20_000 && !stop(m) && !m.finished; i++) m = tickLiveMatch(m, 0.5, meta);
  return m;
}
/** A partida no começo de cada round, do primeiro ao último. */
function openings(m: LiveMatchState): LiveMatchState[] {
  const list = [m];
  while (!m.finished) {
    const { round } = m;
    m = run(m, (x) => x.round > round);
    if (!m.finished) list.push(m);
  }
  return list;
}

describe('a jogada combinada', () => {
  it('cada caminho tem as jogadas dele, em três de cada quatro rounds, e o round segue o combinado', () => {
    const seen: Record<Side, Set<PlanMove['kind']>> = { TR: new Set(), CT: new Set() };
    let [rounds, moves] = [0, 0];
    for (let seed = 1; seed <= 4; seed++) for (const m of openings(chaos(true, seed))) {
      const move = m.plan!.move;
      rounds++;
      expect(isLive(m, m.prep![0])).toBe(!!move);
      if (!move) continue;
      moves++;
      seen[m.userSide].add(move.kind);
      expect(readOpening(m).plan!.key).toBe(`read.move.${move.kind}`);
      if (m.userSide === 'TR') expect([m.targetSite, m.trShape]).toEqual([move.site, move.kind === 'RUSH' ? 'grouped' : 'late']);
    }
    expect([[...seen.TR].sort(), [...seen.CT].sort()]).toEqual([['RUSH', 'SLOW'], ['PUSH', 'STACK']]);
    expect(moves / rounds).toBeGreaterThan(0.6);
    expect(moves / rounds).toBeLessThan(0.9);
  });

  it('a correria executa antes e a espera deixa para o fim do relógio', () => {
    const clocks: Record<string, number[]> = { RUSH: [], SLOW: [] };
    for (let seed = 1; seed <= 5; seed++) for (const m of openings(chaos(true, seed))) if (m.userSide === 'TR' && m.plan!.move) clocks[m.plan!.move.kind].push(m.executeAtClockSec);
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    expect(mean(clocks.RUSH)).toBeGreaterThan(mean(clocks.SLOW) + 25);
  });

  it('a jogada da casa mira um bomb, e de CT o time aposta em outro lugar que não o de sempre', () => {
    const m = match({ path: 'HOME' }, [card('MOVE', 8)]);
    const at = (userSide: Side) => Array.from({ length: 60 }, (_, i) => planMove({ ...m, userSide, round: i + 1 })).filter((x) => x !== null);
    expect(at('TR').length).toBeGreaterThan(30);
    expect(at('TR').every((x) => x.kind === 'SET' && !!x.site)).toBe(true);
    expect(at('CT').every((x) => x.kind === 'STACK' && !!x.site)).toBe(true);
  });

  it('a escondida sai só na hora dela', () => {
    const m = match({ path: 'HIDDEN' }, [card('PISTOL', 25)]);
    const when = [1, 2, 12, 13, 14].map((round) => planMove({ ...m, round, plan: { path: 'HIDDEN' } })?.kind ?? null);
    expect(when).toEqual(['HIDDEN', null, null, 'HIDDEN', null]);
  });

  it('quem marca o craque começa o round perto dele, e a tela diz quem marca quem', () => {
    const m = match({ path: 'STAR', starId: 'r2', markerId: 'u4', usual: 1.2 }, [card('STAR', 5)]);
    expect(planMove(m)).toBeNull();
    const calm = openings(m).find((x) => ![1, 12, 13, 24].includes(x.round) && Math.max(x.scoreTR, x.scoreCT) < 12)!;
    expect(readOpening(calm).stake).toEqual({ key: 'read.stake.marked', params: { marker: 'u4', star: 'r2' } });
    const star = calm.units.find((u) => u.id === 'r2')!;
    expect(benchLogit(calm, star)).toBeGreaterThan(benchLogit(calm, calm.units.find((u) => u.id === 'r3')!));
  });

  it('a prancheta passa na frente do combinado, no round que corre e no próximo', () => {
    const rounds = openings(chaos(true));
    const attack = (m?: LiveMatchState) => m?.userSide === 'TR' && !!m.plan!.move;
    const live = rounds.find((m, i) => attack(m) && attack(rounds[i + 1]))!;
    expect(applyTacticalTimeout(live, 'mirage-exec-b').plan!.move).toBeNull();
    const between = applyTacticalTimeout(run(live, (m) => m.roundPhase === 'ended'), 'mirage-exec-b');
    expect(run(between, (m) => m.round > live.round).plan!.move).toBeNull();
  });
});

describe('a aposta', () => {
  const told = (hit: boolean, seed = 1) => run(chaos(hit, seed), (x) => x.plan!.told !== undefined);

  it('a tela não entrega antes da hora, e o time descobre depois de quatro rounds', () => {
    const start = chaos(false);
    expect(prepViews(start)[0]).toMatchObject({ id: 'plan', open: true });
    for (const hit of [true, false]) {
      const m = told(hit);
      expect(m.plan!.told).toBe(TELLS_AFTER);
      expect(prepViews(m)[0].open).toBeUndefined();
      expect(m.liveComms.some((c) => c.text.startsWith(hit ? 'Pegou!' : 'Não pegou.'))).toBe(true);
    }
  });

  it('não pegou: o assistente larga, o prejuízo cai pela metade e o ritmo volta ao normal', () => {
    const asked = run(told(false), (x) => !!x.coach!.pending);
    expect(asked.coach!.pending!.kind).toBe('APOSTA');
    const after = run(asked, (x) => x.round > asked.round);
    expect(after.plan!.dropped).toBe(TELLS_AFTER + 1);
    expect([after.coach!.plans.TR, after.coach!.plans.CT]).toEqual([{ style: 'PADRAO', economy: 'EQUILIBRADA' }, { style: 'PADRAO', economy: 'EQUILIBRADA' }]);
    expect(after.plan!.move ?? null).toBeNull();
    const bare = (m: LiveMatchState) => benchLogit({ ...m, prep: [], nerves: undefined });
    const cost = (m: LiveMatchState) => benchLogit({ ...m, nerves: undefined }) - bare(m);
    expect(cost(after)).toBeCloseTo(-14 * 0.75 * STALE * 0.016, 4);
  });

  it('insistir às vezes pega, e aí a ficha passa a valer o que valeria de cara', () => {
    // O sorteio sai do nome da partida: a mesma decisão em quatrocentas partidas.
    const asked = run(told(false), (x) => !!x.coach!.pending);
    const outcomes = Array.from({ length: 400 }, (_, i) => answerCoachDecision({ ...asked, id: `insiste-${i}` }, 'INSISTIR'));
    const hits = outcomes.filter((m) => m.plan!.hit);
    expect(hits.length / outcomes.length).toBeGreaterThan(0.27);
    expect(hits.length / outcomes.length).toBeLessThan(0.43);
    expect(ppNow(hits[0], hits[0].prep![0])).toBe(11);
    expect(outcomes.every((m) => m.plan!.dropped === undefined)).toBe(true);
  });

  it('mudar o ritmo no meio do jogo larga o plano', () => {
    const live = run(chaos(true), (x) => x.round === 3);
    // No meio do round a ordem vale na hora; no intervalo, a partir do próximo.
    expect(applyCoachOrder(live, { style: 'LENTO' }).plan!.dropped).toBe(3);
    expect(applyCoachOrder(run(live, (x) => x.roundPhase === 'ended'), { style: 'LENTO' }).plan!.dropped).toBe(4);
    expect(applyCoachOrder(live, { style: 'AGRESSIVO' }).plan!.dropped).toBeUndefined();
  });
});

describe('o favorito sente', () => {
  const base = (): LiveMatchState => ({ ...match({ path: 'HOME' }, [card('MOVE', 8)]), userSide: 'TR' });
  /** Fecha rounds na cabeça deles: "W" ganhamos, "E" ganhamos com menos dinheiro, "L" perdemos. */
  function play(script: string, m = base()): { m: LiveMatchState; events: NerveEvent[] } {
    const events: NerveEvent[] = [];
    [...script].forEach((r, i) => {
      const won = r !== 'L';
      const buys: Record<Side, TeamBuy> = { TR: r === 'E' ? 'eco' : 'gun', CT: 'gun' };
      m = { ...m, round: i + 1, roundBuy: buys, scoreTR: m.scoreTR + Number(won), scoreCT: m.scoreCT + Number(!won), opponentLossStreak: won ? m.opponentLossStreak + 1 : 0 };
      const event = nervesAfterRound(m);
      if (event) events.push(event);
    });
    return { m, events };
  }

  it('abrir 4 a 1 pesa neles, e ganhar no eco pesa mais que ganhar armado', () => {
    expect(rivalMood(play('W').m)).toBeNull();
    expect(play('WWLWWW').events.map((e) => e.kind)).toContain('SHAKEN');
    expect(play('E').m.nerves!.level).toBeGreaterThan(play('W').m.nerves!.level + 20);
  });

  it('eles pedem tempo uma vez por metade, e depois brigam', () => {
    const { m, events } = play('EWWWWWWW');
    const kinds = events.map((e) => e.kind);
    expect(kinds.filter((k) => k === 'PAUSE')).toHaveLength(1);
    expect(kinds).toContain('FIGHT');
    expect(kinds.indexOf('FIGHT')).toBeGreaterThan(kinds.indexOf('PAUSE'));
    const fight = events.find((e) => e.kind === 'FIGHT')!;
    expect(fight.ids!.every((id) => m.units.find((u) => u.id === id)!.side === 'CT')).toBe(true);
    expect(nervesPp({ ...m, round: fight.round + 1 })).toBeGreaterThan(nervesPp({ ...m, round: fight.round + 9 }));
  });

  it('com o placar do lado deles eles jogam soltos, e a nossa pausa corta o embalo', () => {
    const { m } = play('LLL');
    expect([rivalMood(m), nervesPp(m) < 0]).toEqual(['LOOSE', true]);
    const back = play('EWLLL');
    expect(back.events.map((e) => e.kind)).toEqual(['SHAKEN', 'CALM']);
    expect(rivalMood(back.m)).toBeNull();
  });

  it('entre iguais ninguém sente nada, e a partida é a mesma toda vez', () => {
    const even = match();
    expect(even.nerves).toBeUndefined();
    expect(run(even, () => false).nerves).toBeUndefined();
    const [a, b] = [run(chaos(true, 3), () => false), run(chaos(true, 3), () => false)];
    expect([a.scoreTR, a.scoreCT, a.nerves, a.plan]).toEqual([b.scoreTR, b.scoreCT, b.nerves, b.plan]);
  });
});

describe('no que o plano deu', () => {
  const facts = (over: Partial<PlanFacts>): PlanFacts => ({ path: 'HOME', label: 'Mapa ensaiado', when: 'MOVE', on: { won: 6, total: 12 }, off: { won: 4, total: 8 }, ...over });

  const UP: MatchOdds = { chance: 41, without: 27 };
  const DOWN: MatchOdds = { chance: 27, without: 41 };
  const FLAT: MatchOdds = { chance: 41, without: 41 };

  it('deu certo é chance maior antes do jogo e mais rounds com ele do que sem ele', () => {
    const more = facts({ on: { won: 7, total: 15 }, off: { won: 2, total: 6 } });
    const less = facts({ on: { won: 9, total: 21 }, off: { won: 4, total: 8 } });
    expect([planOutcome(more, UP), planOutcome(less, UP)]).toEqual(['WORKED', 'FAILED']);
    // Quem baixou a chance não deu certo, ganhe ou perca os rounds dele.
    expect([planOutcome(more, DOWN), planOutcome(less, DOWN)]).toEqual(['LOWERED', 'LOWERED']);
    // Sem mexer na chance, ou sem saber quanto ela era, rounds a mais não provam nada.
    expect([planOutcome(more, FLAT), planOutcome(more)]).toEqual(['UNSURE', 'UNSURE']);
  });

  it('com menos de quatro rounds de um dos lados não dá para saber', () => {
    expect(planOutcome(facts({ path: 'HIDDEN', when: 'PISTOL', on: { won: 2, total: 2 }, off: { won: 8, total: 19 } }), UP)).toBe('UNSURE');
    expect(planOutcome(facts({ on: { won: 10, total: 18 }, off: { won: 0, total: 3 } }), UP)).toBe('UNSURE');
    expect(planOutcome(facts({ on: { won: 4, total: 4 }, off: { won: 1, total: 4 } }), UP)).toBe('WORKED');
    expect(planOutcome(facts({ path: 'HIDDEN', when: 'POINT', on: { won: 0, total: 0 } }), UP)).toBe('NEVER');
  });

  it('em nenhum placar possível a tela diz que deu certo sem os dois números provarem', () => {
    const tallies = Array.from({ length: 13 }, (_, total) => Array.from({ length: total + 1 }, (_, won) => ({ won, total }))).flat();
    for (const on of tallies) for (const off of tallies) for (const odds of [UP, DOWN, FLAT]) {
      const proven = odds === UP && on.total >= 4 && off.total >= 4 && rateOf(on) > rateOf(off);
      expect([on, off, odds, planOutcome(facts({ on, off }), odds) === 'WORKED']).toEqual([on, off, odds, proven]);
    }
  });

  it('depois do plant o round já é de quem plantou: a régua é o normal da hora', () => {
    const plant = (won: number) => facts({ path: 'VICE', when: 'POSTPLANT', on: { won, total: 10 }, off: { won: 4, total: 12 } });
    expect([planOutcome(plant(6), UP), planOutcome(plant(9), UP)]).toEqual(['FAILED', 'WORKED']);
  });

  it('o craque marcado se mede pelo normal dele, e só sumiu com queda grande', () => {
    const night = (rating: number) => facts({ path: 'STAR', when: 'STAR', on: { won: 9, total: 21 }, off: { won: 0, total: 0 }, star: { id: 'r2', nick: 'r2', usual: 1.05, rating } });
    expect([0.7, 0.85, 0.97, 1.05, 1.31].map((r) => planVerdict(night(r), true, UP))).toEqual(['STAR_OUT', 'STAR_OUT', 'STAR_LESS', 'STAR_LOOSE', 'STAR_LOOSE']);
    expect([0.7, 0.97, 1.05].map((r) => planOutcome(night(r), UP))).toEqual(['WORKED', 'UNSURE', 'FAILED']);
    expect(planVerdict(night(0.7), true, DOWN)).toBe('LOWERED');
  });

  it('o veredito separa o plano do placar', () => {
    const [good, bad, idle] = [facts({ on: { won: 8, total: 12 } }), facts({ on: { won: 2, total: 12 } }), facts({ path: 'HIDDEN', when: 'POINT', on: { won: 0, total: 0 } })];
    expect([planVerdict(good, true, UP), planVerdict(good, false, UP), planVerdict(bad, true, UP), planVerdict(bad, false, UP), planVerdict(idle, true, UP)])
      .toEqual(['DECIDED', 'SHORT', 'DESPITE', 'FAILED', 'NEVER']);
    expect([planVerdict(good, true, DOWN), planVerdict(good, false, FLAT)]).toEqual(['LOWERED', 'UNSURE']);
  });

  it('o fim da partida conta os rounds da jogada e os outros, e a conta fecha com o placar', () => {
    const m = run(chaos(true, 2), () => false);
    const read = livePlanFacts(m, [])!;
    expect(read.on.total + read.off.total).toBe(m.roundLog.length);
    expect(read.on.won + read.off.won).toBe(m.roundLog.filter((r) => r.winner === 'USER').length);
    expect(read.bets).toEqual({ won: 1, total: 1 });
    expect(livePlanFacts(run(match(), () => false), [])).toBeNull();
  });
});
