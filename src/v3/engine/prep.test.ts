import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, LiveUnit, MapMeta, PlayerRole, PrepCard, PrepWhen, RivalHabit } from '../types.ts';
import { MAP_TACTICAL_PLANS } from '../data/maps.ts';
import { callFact } from './callFacts.ts';
import { callOptions } from './callStory.ts';
import { habitSite, hasHabit, hitSite, knowsHabit, rehearsed, stackSite } from './habits.ts';
import { applyTacticalTimeout, createLiveMatchFromLineups, pausesLeft, tickLiveMatch } from './liveMatch.ts';
import { averagePp, benchLogit, canHappen, closePrep, isLive, MAX_BENCH_PP, notePrep, prepViews } from './prep.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const meta = JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8')) as MapMeta;
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const card = (when: PrepWhen, pp = 6, more: Partial<PrepCard> = {}): PrepCard => ({ id: `${when}-${pp}`, source: 'STUDY', label: when, when, pp, ...more });
const start = (prep: PrepCard[] = [], habits: [RivalHabit, boolean][] = [], round = 3): LiveMatchState => ({
  ...createLiveMatchFromLineups({ id: 'prep', mapId: 'de_mirage', seed: 7, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 }),
  round, prep, rivalHabits: habits.map(([kind, known]) => ({ kind, known })),
});
const units = (m: LiveMatchState, change: (u: LiveUnit) => Partial<LiveUnit>): LiveMatchState => ({ ...m, units: m.units.map((u) => ({ ...u, ...change(u) })) });
/** O mesmo instante, com o usuário de um lado e a bomba num estado. */
const at = (m: LiveMatchState, more: Partial<LiveMatchState>): LiveMatchState => ({ ...m, ...more });
const planted: Partial<LiveMatchState> = { c4State: 'planted', c4Site: 'A', roundPhase: 'postplant' };

describe('fichas da semana', () => {
  it('cada ficha vale só no momento dela', () => {
    const tr = at(start(), { userSide: 'TR' });
    const ct = at(start(), { userSide: 'CT' });
    const live = (m: LiveMatchState, when: PrepWhen) => isLive(m, { when });
    expect([live(tr, 'TR'), live(tr, 'CT'), live(ct, 'CT')]).toEqual([true, false, true]);
    expect([live(at(ct, planted), 'RETAKE'), live(ct, 'RETAKE'), live(at(tr, planted), 'RETAKE')]).toEqual([true, false, false]);
    expect([live(at(tr, planted), 'POSTPLANT'), live(at(ct, planted), 'POSTPLANT')]).toEqual([true, false]);
    expect([live(at(ct, { roundPhase: 'execute', targetSite: 'B' }), 'SITE_B'), live(at(ct, { roundPhase: 'execute', targetSite: 'A' }), 'SITE_B')]).toEqual([true, false]);
    expect([live(at(tr, { round: 1 }), 'PISTOL'), live(at(tr, { round: 13 }), 'PISTOL'), live(at(tr, { round: 2 }), 'PISTOL')]).toEqual([true, true, false]);
    expect(live(at(tr, { roundPhase: 'ended' }), 'ALWAYS')).toBe(false);
    const awp = units(tr, (u) => (u.side === 'CT' && u.role === 'AWP' ? { weapon: 'AWP' } : { weapon: 'AK-47' }));
    expect([live(awp, 'AWP'), live(units(awp, (u) => (u.weapon === 'AWP' ? { alive: false } : {})), 'AWP')]).toEqual([true, false]);
  });

  it('o bônus só existe na hora certa, e a soma do banco tem teto', () => {
    const base = at(start(), { userSide: 'CT' });
    const bonus = (prep: PrepCard[], more: Partial<LiveMatchState> = {}) => benchLogit(at(base, { prep, ...more })) - benchLogit(at(base, { prep: [], ...more }));
    expect(bonus([card('RETAKE')])).toBe(0);
    expect(bonus([card('RETAKE')], planted)).toBeGreaterThan(0);
    expect(bonus([card('CT', -4)])).toBeLessThan(0);
    const [one, ten] = [bonus([card('CT', MAX_BENCH_PP)]), bonus(Array.from({ length: 10 }, (_, i) => card('CT', MAX_BENCH_PP, { id: `c${i}` })))];
    expect(ten).toBeCloseTo(one, 5);
  });

  it('a resposta à AWP pesa contra ela e não contra o resto do time', () => {
    const m = units(at(start([card('AWP', 8)]), { userSide: 'TR' }), (u) => ({ weapon: u.side === 'CT' && u.role === 'AWP' ? 'AWP' : 'AK-47' }));
    const foe = (role: PlayerRole) => m.units.find((u) => u.side === 'CT' && u.role === role)!;
    expect(benchLogit(m, foe('AWP'))).toBeGreaterThan(benchLogit(m, foe('ENTRY')));
    expect(benchLogit(m, foe('ENTRY'))).toBeCloseTo(benchLogit(at(m, { prep: [] }), foe('ENTRY')), 6);
  });

  it('conta em quantos rounds a ficha apareceu e quantos ela viu ganhos, uma vez por round', () => {
    const m = at(start([card('CT'), card('RETAKE')]), { userSide: 'CT' });
    notePrep(m);
    notePrep(m);
    expect(m.prepSeen).toEqual(['CT-6']);
    closePrep(m, true);
    expect(m.prep!.map((c) => [c.rounds ?? [], c.won ?? 0])).toEqual([[[3], 1], [[], 0]]);
    const [ct] = prepViews(m).filter((v) => v.id === 'CT-6');
    expect(ct).toMatchObject({ total: 1, won: 1 });
  });

  it('numa partida inteira as contas fecham: nenhuma ficha aparece em mais rounds do que houve', () => {
    let m = start([card('ALWAYS', 2), card('TR', 3), card('CT', 3), card('POSTPLANT', 4), card('PISTOL', 3)], [], 1);
    for (let k = 0; k < 9_000 && !m.finished; k++) m = tickLiveMatch(m, 0.5, meta);
    expect(m.finished).toBe(true);
    const [always, tr, ct, post, pistol] = m.prep!.map((c) => c.rounds?.length ?? 0);
    const total = m.roundLog.length;
    expect(always).toBe(total);
    expect(tr + ct).toBe(total);
    expect(post).toBeLessThanOrEqual(tr);
    expect(pistol).toBe(2);
    for (const c of m.prep!) expect(c.won ?? 0).toBeLessThanOrEqual(c.rounds?.length ?? 0);
  });

  it('a troca deles vale logo depois do nosso abate, e a nossa depois do deles', () => {
    const m = at(start(), { userSide: 'TR', roundElapsedSec: 30 });
    const kill = (side: 'TR' | 'CT', t: number) => {
      const [killer, victim] = [m.units.find((u) => u.side === side)!, m.units.find((u) => u.side !== side)!];
      return at(m, { roundKills: [{ killerId: killer.id, victimId: victim.id, t }] as LiveMatchState['roundKills'] });
    };
    const live = (state: LiveMatchState) => (['TRADED', 'TRADES'] as const).map((when) => isLive(state, { when }));
    expect(live(m)).toEqual([false, false]);
    expect(live(kill('TR', 28))).toEqual([true, false]);
    expect(live(kill('CT', 28))).toEqual([false, true]);
    expect(live(kill('TR', 20))).toEqual([false, false]);
  });

  it('o que ninguém estudou só entra na lista quando acontece', () => {
    const m = at(start([card('RETAKE', -9, { source: 'RIVAL', secret: true }), card('CT', 2)]), { userSide: 'CT' });
    const ids = (state: LiveMatchState) => prepViews(state).map((v) => v.id);
    expect(ids(m)).toEqual(['CT-2']);
    const now = at(m, planted);
    expect(ids(now)).toEqual(['RETAKE--9', 'CT-2']);
    notePrep(now);
    closePrep(now, false);
    expect(ids(at(now, { c4State: 'carried', roundPhase: 'setup', round: 4, prepSeen: [] }))).toEqual(['RETAKE--9', 'CT-2']);
  });

  it('a média da partida desconta o que quase nunca acontece', () => {
    expect(averagePp(card('ALWAYS', 6))).toBe(6);
    expect(averagePp(card('PISTOL', 6))).toBeLessThan(1);
    expect(averagePp(card('ALWAYS', 6, { side: 'TR' }))).toBe(3);
  });

  it('a tela não promete num lado o que só existe no outro', () => {
    const ct = at(start(), { userSide: 'CT' });
    expect([canHappen(ct, { when: 'RETAKE' }), canHappen(ct, { when: 'FAKE' }), canHappen(ct, { when: 'PISTOL' })]).toEqual([true, false, false]);
  });
});

describe('costumes do rival', () => {
  it('existem em campo sem estudo, mas a dica só aparece para quem estudou', () => {
    const blind = at(start([], [['ROTACIONA_CEDO', false]]), { userSide: 'TR' });
    const read = at(start([], [['ROTACIONA_CEDO', true]]), { userSide: 'TR' });
    expect([hasHabit(blind, 'ROTACIONA_CEDO', 'CT'), hasHabit(blind, 'ROTACIONA_CEDO', 'TR')]).toEqual([true, false]);
    expect([knowsHabit(blind, 'ROTACIONA_CEDO'), knowsHabit(read, 'ROTACIONA_CEDO')]).toEqual([false, true]);
    const said = (m: LiveMatchState, call: 'FAKE' | 'SAVE') => callFact(m, 'TR', { key: '', call })?.key ?? null;
    expect([said(blind, 'FAKE'), said(read, 'FAKE'), said(read, 'SAVE')]).toEqual(['live.fact.bite', 'live.fact.biteEarly', null]);
  });

  it('de CT, a dica aponta o bomb que eles repetem, e só ele', () => {
    const m = at(start([], [['EXECUCAO_REPETIDA', true]]), { userSide: 'CT' });
    const hinted = callOptions(m, 'CT').filter((o) => callFact(m, 'CT', o)?.key === 'live.hintRepeat');
    expect(hinted.map((o) => o.wanted)).toEqual([habitSite(m)]);
  });

  it('o que se ensaiou decide o bomb que se ataca e o que se reforça', () => {
    expect([hitSite(start([card('HIT_B')])), hitSite(start())]).toEqual(['B', null]);
    expect([stackSite(start([card('SITE_A')])), stackSite(start([card('DEFEND')]))]).toEqual(['A', null]);
    const read = start([card('DEFEND')], [['EXECUCAO_REPETIDA', true]]);
    expect(stackSite(read)).toBe(habitSite(read));
    expect([rehearsed(start([card('SPLIT', 5)]), 'SPLIT'), rehearsed(start([card('SPLIT', -5)]), 'SPLIT')]).toEqual([true, false]);
  });
});

describe('pausas', () => {
  const plan = MAP_TACTICAL_PLANS.de_mirage[0].id;

  it('a pausa do round se gasta uma vez só, e quem não tem mais nenhuma não ganha outra', () => {
    const m = at(start(), { userSide: 'TR', round: 5 });
    const left = pausesLeft(m);
    expect(left).toBeGreaterThan(0);
    const once = applyTacticalTimeout(m, plan);
    expect([once.pauses, once.pauseRound]).toEqual([1, 5]);
    expect(applyTacticalTimeout(once, plan).pauses).toBe(1);
    expect(pausesLeft(at(once, { round: 6 }))).toBe(left - 1);
    const dry = at(once, { round: 7, pauses: left, pauseRound: 5 });
    expect(pausesLeft(dry)).toBe(0);
    expect(applyTacticalTimeout(dry, plan).pauseRound).toBe(5);
  });

  it('o rival que volta da pausa com pressa sai antes', () => {
    const m = at(start([], [['PAUSA_PREVISIVEL', false]]), { userSide: 'CT', roundPhase: 'setup', roundClockSec: 100, executeAtClockSec: 30 });
    expect(applyTacticalTimeout(m, plan).executeAtClockSec).toBe(98);
    expect(applyTacticalTimeout(at(m, { rivalHabits: [] }), plan).executeAtClockSec).toBe(30);
  });
});
