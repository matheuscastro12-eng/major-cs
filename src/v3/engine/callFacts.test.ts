import { describe, expect, it } from 'vitest';
import type { LiveMatchState, LiveUnit, PlayerRole, Side } from '../types.ts';
import { MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { callFact, gunsWorth, retakeSpare } from './callFacts.ts';
import type { CallOption } from './callStory.ts';
import { callOptions } from './callStory.ts';
import { applyLiveQuickCall, createLiveMatchFromLineups } from './liveMatch.ts';
import { readRound } from './roundRead.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const { siteA, siteB } = MAP_UNIT_POSITIONS.de_mirage;
const spot = (site: 'A' | 'B') => (site === 'A' ? siteA : siteB);
const start = (more: Partial<LiveMatchState> = {}): LiveMatchState => ({
  ...createLiveMatchFromLineups({ id: 'fatos', mapId: 'de_mirage', seed: 7, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 }),
  targetSite: 'A', roundClockSec: 90, ...more,
});
/** Põe cada jogador deste lado parado num bomb: 'AABBB'. */
const stand = (m: LiveMatchState, side: Side, where: string, more: Partial<LiveUnit> = {}): LiveMatchState => {
  let i = 0;
  return { ...m, units: m.units.map((u) => {
    if (u.side !== side) return u;
    const at = spot(where[i++] as 'A' | 'B');
    return { ...u, ...more, originLandmark: at, targetLandmark: at, progress: 1, route: [] };
  }) };
};
const said = (m: LiveMatchState, side: Side, call: CallOption['call'], wanted?: 'A' | 'B') => callFact(m, side, { key: '', call, wanted });

describe('de TR', () => {
  it('rodar conta quem defende o outro bomb: vazio é bom, cheio é ruim', () => {
    const at = (where: string) => said(stand(start(), 'CT', where), 'TR', 'ROTACIONAR');
    expect(at('AAAAA')).toMatchObject({ tone: 'good', key: 'live.fact.rotateFree' });
    expect(at('AAAAB')).toMatchObject({ tone: 'good', key: 'live.fact.rotate', params: { count: 1 } });
    expect(at('ABBBB')).toMatchObject({ tone: 'bad', params: { count: 4 } });
  });

  it('sem tempo de chegar e plantar, a tela diz antes do clique', () => {
    const late = start({ roundClockSec: 20 });
    for (const call of ['ROTACIONAR', 'FAKE'] as const) expect(said(late, 'TR', call)).toEqual({ tone: 'bad', key: 'live.fact.noTime' });
    expect(said(start({ roundClockSec: 36 }), 'TR', 'SEGURAR_BOMB')).toEqual({ tone: 'bad', key: 'live.fact.noWait' });
    expect(said(start(), 'TR', 'SEGURAR_BOMB')).toMatchObject({ tone: 'flat', params: { sec: 18 } });
  });

  it('quanto mais gente solta no bomb de verdade, mais fácil alguém cair no fake', () => {
    const pct = (where: string) => Number(said(stand(start(), 'CT', where), 'TR', 'FAKE')!.params?.pct ?? 0);
    expect(said(stand(start(), 'CT', 'AAAAA'), 'TR', 'FAKE')).toMatchObject({ key: 'live.fact.noPull', params: { site: 'B' } });
    expect([pct('AAABB'), pct('AABBB'), pct('ABBBB')]).toEqual([62, 86, 95]);
  });
});

describe('de CT', () => {
  const ct = (more: Partial<LiveMatchState> = {}) => start({ userSide: 'CT', ...more });

  it('reforçar mostra quem está perto, e na falta disso onde eles já foram', () => {
    const seen = stand(stand(ct(), 'TR', 'AAABB'), 'CT', 'ABBBB');
    expect(said(seen, 'CT', 'ROTACIONAR', 'A')).toMatchObject({ tone: 'good', key: 'live.fact.near', params: { theirs: 3, ours: 1 } });
    expect(said(seen, 'CT', 'ROTACIONAR', 'B')).toMatchObject({ tone: 'flat', params: { theirs: 2, ours: 4 } });
    const round = (site: 'A' | 'B') => ({ round: 1, winner: 'USER', winnerSide: 'CT', reason: 'TEMPO', facts: { side: 'CT', site, planted: false, fallen: 0, avenged: 0 } }) as LiveMatchState['roundLog'][number];
    // Todo mundo longe: ainda na base.
    const far = ct({ roundLog: ['B', 'B', 'A', 'B'].map((s) => round(s as 'A' | 'B')) });
    expect(said(far, 'CT', 'ROTACIONAR', 'B')).toMatchObject({ tone: 'good', key: 'live.fact.habit', params: { count: 3, total: 4 } });
    expect(said(far, 'CT', 'ROTACIONAR', 'A')).toMatchObject({ tone: 'flat', params: { count: 1, total: 4 } });
  });

  it('no começo do round, quantos nossos em cada bomb é o mesmo número do alto da tela', () => {
    const m = ct(), { params } = readRound(m).sub!;
    for (const [site, count] of [['A', params!.a], ['B', params!.b]] as const) expect(said(m, 'CT', 'ROTACIONAR', site)).toEqual({ tone: 'flat', key: 'live.fact.ours', params: { ours: count } });
    expect(Number(params!.a) + Number(params!.b)).toBeGreaterThanOrEqual(3);
  });

  /** C4 no A e tantos vivos de cada lado, com o nosso time parado num bomb só. */
  const planted = (c4TimerSec: number, hasKit = true, ours = 5, theirs = 5, from: 'A' | 'B' = 'B') => {
    const m = stand(ct({ c4State: 'planted', c4Site: 'A', roundPhase: 'postplant', c4TimerSec }), 'CT', from.repeat(5), { hasKit, weapon: 'M4A4' }), left = { CT: ours, TR: theirs };
    return { ...m, units: m.units.map((u) => ({ ...u, alive: left[u.side]-- > 0 })) };
  };

  it('com a C4 no chão, conta se dá para chegar e desarmar; se não dá, salvar vira a boa', () => {
    const [early, late] = [planted(38, true, 5, 4), planted(9, false)];
    expect(retakeSpare(early, false)).toBeGreaterThan(retakeSpare(late, false));
    expect(said(early, 'CT', 'ROTACIONAR')).toMatchObject({ tone: 'good', key: 'live.fact.odds', params: { ours: 5, theirs: 4 } });
    expect(said(early, 'CT', 'SAVE')).toBeNull();
    for (const call of ['ROTACIONAR', 'SEGURAR_BOMB', 'FAKE'] as const) expect(said(late, 'CT', call)).toEqual({ tone: 'bad', key: 'live.fact.noDefuse' });
    expect(said(late, 'CT', 'SAVE')).toEqual({ tone: 'good', key: 'live.fact.saveNow' });
    expect(gunsWorth(late, 'CT')).toBeGreaterThan(5 * 2_500);
  });

  it('retomar com gente a menos avisa: empatado só vale de perto, dois a menos é hora de guardar a arma', () => {
    const tone = (ours: number, theirs: number, from: 'A' | 'B') => said(planted(38, true, ours, theirs, from), 'CT', 'ROTACIONAR')!.tone;
    expect([tone(4, 2, 'B'), tone(3, 3, 'A'), tone(2, 3, 'A'), tone(3, 3, 'B'), tone(2, 4, 'A'), tone(1, 3, 'A')]).toEqual(['good', 'edge', 'edge', 'bad', 'bad', 'bad']);
    expect(said(planted(38, true, 3, 3), 'CT', 'SAVE')).toBeNull();
    expect(said(planted(38, true, 2, 4), 'CT', 'SAVE')).toEqual({ tone: 'good', key: 'live.fact.saveNow' });
    // No último da metade ou no match point deles a arma não passa: guardar deixa de ser opção, e a ordem não sai.
    for (const last of [{ round: 12 }, { round: 18, scoreCT: 5, scoreTR: 12 }]) {
      const m = { ...planted(38, true, 2, 4), ...last };
      expect(said(m, 'CT', 'SAVE')).toEqual({ tone: 'bad', key: 'live.fact.allIn' });
      expect(applyLiveQuickCall(m, 'CT', 'SAVE')).toBe(m);
    }
    // Ninguém deles vivo: não há quem enganar.
    expect(said(planted(38, true, 2, 0), 'CT', 'FAKE')).toBeNull();
  });

  it('juntar espera só o segundo na porta, então quem está longe não derruba a conta', () => {
    const m = planted(38), spread = { ...m, units: m.units.map((u) => (u.side === 'CT' && ['u0', 'u1'].includes(u.id) ? { ...u, originLandmark: spot('A'), targetLandmark: spot('A') } : u)) };
    expect(retakeSpare(spread, true)).toBeCloseTo(retakeSpare(spread, false), 5);
    expect(retakeSpare(m, true)).toBeCloseTo(retakeSpare(m, false), 5);
  });
});

it('no online o painel não conta nada do rival que a pessoa não veja', () => {
  const blind = (side: Side) => stand(stand(start({ userSide: side, tape: {} as LiveMatchState['tape'] }), side === 'TR' ? 'CT' : 'TR', 'BBBBB', { unseen: true }), side, 'AAAAA');
  for (const side of ['TR', 'CT'] as const) {
    const m = blind(side);
    const keys = callOptions(m, side).map((o) => callFact(m, side, o)).filter((f) => f !== null).map((f) => f.key);
    expect(keys.filter((k) => !['live.fact.eta', 'live.fact.wait', 'live.fact.ours'].includes(k))).toEqual([]);
  }
});
