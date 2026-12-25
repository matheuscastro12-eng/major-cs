// O plano contra o favorito em campo: a jogada combinada sai, a aposta se mostra, eles sentem o placar e o fim do mapa diz
// no que o plano deu.
import { describe, expect, it } from 'vitest';
import type { LivePlan, LiveMatchState, MapMeta, NerveEvent, PlanMove, PrepCard, PrepWhen, Side, TeamBuy, TeamStyle } from '../types.ts';
import { createCoach, TELLS_AFTER } from './coach.ts';
import { answerCoachDecision, applyCoachOrder, applyTacticalTimeout, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { nervesAfterRound, nervesPp, rivalMood } from './nerves.ts';
import { livePlanFacts, planOutcome, planVerdict } from './planRead.ts';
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

  it('a jogada funciona com metade dos rounds, ou quando rende mais que o resto do jogo', () => {
    expect(planOutcome(facts({}))).toBe('WORKED');
    expect(planOutcome(facts({ on: { won: 5, total: 12 }, off: { won: 2, total: 9 } }))).toBe('WORKED');
    expect(planOutcome(facts({ on: { won: 5, total: 12 }, off: { won: 5, total: 9 } }))).toBe('FAILED');
    expect(planOutcome(facts({ on: { won: 2, total: 11 }, off: { won: 0, total: 5 } }))).toBe('FAILED');
  });

  it('cada caminho se mede pelo que ele prometeu', () => {
    const star = { id: 'r2', nick: 'r2', usual: 1.2 };
    expect(planOutcome(facts({ path: 'STAR', when: 'STAR', star: { ...star, rating: 1.02 } }))).toBe('WORKED');
    expect(planOutcome(facts({ path: 'STAR', when: 'STAR', on: { won: 13, total: 20 }, star: { ...star, rating: 1.31 } }))).toBe('FAILED');
    expect(planOutcome(facts({ path: 'CHAOS', bets: { won: 1, total: 1 }, on: { won: 3, total: 10 } }))).toBe('WORKED');
    expect(planOutcome(facts({ path: 'CHAOS', bets: { won: 0, total: 1 }, on: { won: 4, total: 4 } }))).toBe('FAILED');
    expect(planOutcome(facts({ path: 'HIDDEN', when: 'POINT', on: { won: 0, total: 0 } }))).toBe('NEVER');
    expect(planOutcome(facts({ path: 'VICE', when: 'RETAKE', on: { won: 2, total: 6 } }))).toBe('WORKED');
  });

  it('o veredito separa o plano do placar', () => {
    const [good, bad, idle] = [facts({}), facts({ on: { won: 2, total: 12 } }), facts({ path: 'HIDDEN', when: 'POINT', on: { won: 0, total: 0 } })];
    expect([planVerdict(good, true), planVerdict(good, false), planVerdict(bad, true), planVerdict(bad, false), planVerdict(idle, true)])
      .toEqual(['DECIDED', 'SHORT', 'DESPITE', 'FAILED', 'NEVER']);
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
