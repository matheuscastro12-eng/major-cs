import { describe, expect, it } from 'vitest';
import type { CoachDecisionKind, LiveMatchState, MapId, MapMeta, TeamStyle } from '../types.ts';
import { COACH_CHOICES, coachPp, counterOf, createCoach, MATCHUP_PP, matchupPp, readLineupStyle, rivalRead, TEAM_STYLES, tiltAfter } from './coach.ts';
import { answerCoachDecision, applyCoachOrder, createLiveMatchFromLineups, estimateRoundWinProbability, tickLiveMatch } from './liveMatch.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (id: MapId) => metaFiles[`/public/maps3d/${id}_meta.json`];
const lineup = (side: string, age = 24) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const)
  .map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82, age }));

function match({ seed = 1, style = 'PADRAO', rival = 'PADRAO', mapId = 'de_mirage', coach = true }: {
  seed?: number; style?: TeamStyle; rival?: TeamStyle; mapId?: MapId; coach?: boolean;
} = {}): LiveMatchState {
  const bench = createCoach('x', { TR: { style, economy: 'EQUILIBRADA' }, CT: { style, economy: 'EQUILIBRADA' } });
  return createLiveMatchFromLineups({
    id: `banco-${seed}`, mapId, seed, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'),
    opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'], ...(coach && { coach: { ...bench, rivalStyle: rival } }),
  });
}

function run(m: LiveMatchState, stop: (m: LiveMatchState) => boolean): LiveMatchState {
  for (let i = 0; i < 20_000 && !stop(m) && !m.finished; i++) m = tickLiveMatch(m, 0.5, metaOf(m.mapId));
  return m;
}
/** Abre uma decisão na mão, no intervalo de um round. */
const asking = (kind: CoachDecisionKind, seed = 1, change: Partial<LiveMatchState> = {}): LiveMatchState => {
  const m = run(match({ seed }), (x) => x.roundPhase === 'ended');
  return { ...m, ...change, coach: { ...m.coach!, due: null, pending: { kind, round: m.round, unitId: 'u2' } } };
};

describe('estilos', () => {
  it('cada estilo com cara própria ganha de um e perde de outro, e o confronto é simétrico', () => {
    for (const a of TEAM_STYLES) {
      const results = TEAM_STYLES.map((b) => matchupPp(a, b));
      expect(results.reduce((x, y) => x + y, 0)).toBe(0);
      expect(results.filter((pp) => pp > 0)).toHaveLength(a === 'PADRAO' ? 0 : 1);
      for (const b of TEAM_STYLES) expect(matchupPp(a, b) + matchupPp(b, a)).toBe(0);
      if (a !== 'PADRAO') expect(matchupPp(counterOf(a), a)).toBeGreaterThan(0);
    }
  });

  it('o estilo decide rounds: o certo ganha bem mais que o errado', () => {
    const rate = (rival: TeamStyle) => {
      let [won, all] = [0, 0];
      for (let seed = 1; seed <= 24; seed++) {
        let m = match({ seed, style: 'AGRESSIVO', rival });
        while (!m.finished && m.round < 13) {
          m = tickLiveMatch(m, 2, metaOf(m.mapId));
          m = { ...m, coach: { ...m.coach!, rivalStyle: rival, due: null, pending: null, boosts: [] } };
        }
        won += m.roundLog.filter((r) => r.winner === 'USER').length;
        all += m.roundLog.length;
      }
      return won / all;
    };
    expect(rate('LENTO') - rate('ANTI_STRAT')).toBeGreaterThan(0.04);
  }, 60_000);

  it('o agressivo executa antes do lento', () => {
    const clock = (style: TeamStyle) => {
      let sum = 0;
      for (let seed = 1; seed <= 40; seed++) sum += match({ seed, style }).executeAtClockSec;
      return sum / 40;
    };
    expect(clock('AGRESSIVO') - clock('LENTO')).toBeGreaterThan(12);
  });

  it('a ordem do banco muda a chance do round na hora', () => {
    const m = match({ rival: 'LENTO' });
    expect(coachPp(applyCoachOrder(m, { style: 'AGRESSIVO' }))).toBe(MATCHUP_PP);
    expect(estimateRoundWinProbability(applyCoachOrder(m, { style: 'AGRESSIVO' }))).toBeGreaterThan(estimateRoundWinProbability(m));
    expect(m.coach!.plans.TR.style).toBe('PADRAO');
  });

  it('o IGL leva dois rounds para ler o rival; de anti-strat, lê na hora', () => {
    const m = match({ rival: 'LENTO' });
    expect(rivalRead(m)).toBeNull();
    expect(rivalRead({ ...m, round: 3 })).toBe('LENTO');
    expect(rivalRead(applyCoachOrder(m, { style: 'ANTI_STRAT' }))).toBe('LENTO');
  });

  it('ordem dada entre os rounds 12 e 13 vale para o lado novo', () => {
    const m = run(match(), (x) => x.round === 12 && x.roundPhase === 'ended');
    if (m.finished) return;
    const next = m.userSide === 'TR' ? 'CT' : 'TR';
    expect(applyCoachOrder(m, { style: 'LENTO' }).coach!.plans[next].style).toBe('LENTO');
    expect(applyCoachOrder(m, { style: 'LENTO' }).coach!.plans[m.userSide].style).toBe('PADRAO');
  });
});

describe('estilo pela escalação', () => {
  const five = (skills: number[], ages: number[]) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const)
    .map((role, i) => ({ nick: role, role, skill: skills[i], age: ages[i] }));
  it('entry forte em grupo novo corre, lurker forte em grupo rodado espera, IGL forte e experiente estuda', () => {
    expect(readLineupStyle(five([80, 84, 88, 80, 79], [23, 20, 19, 21, 20]))).toMatchObject({ style: 'AGRESSIVO', lead: { nick: 'ENTRY' } });
    expect(readLineupStyle(five([80, 83, 80, 88, 80], [29, 27, 28, 28, 27]))).toMatchObject({ style: 'LENTO', lead: { nick: 'LURKER' } });
    expect(readLineupStyle(five([87, 84, 80, 81, 80], [32, 24, 24, 25, 24]))).toMatchObject({ style: 'ANTI_STRAT', lead: { nick: 'IGL' } });
    expect(readLineupStyle(five([80, 83, 80.7, 80.7, 79], [26, 24, 24, 24, 24]))).toEqual({ style: 'PADRAO', lead: null, age: 24.4 });
  });
  it('o banco do rival abre a partida no estilo do quinteto dele', () => {
    const rival = five([80, 84, 88, 80, 79], [23, 20, 19, 21, 20]);
    for (const id of ['x', 'y', 'z']) expect(createCoach(id, {}, rival).rivalStyle).toBe('AGRESSIVO');
  });
});

describe('compra', () => {
  const spent = (buy: 'FORCE' | 'ECO') => {
    const m = run(applyCoachOrder(run(match({ seed: 5 }), (x) => x.roundPhase === 'ended'), { buy }), (x) => x.round === 2);
    expect(m.coach!.buy).toBeNull();
    return m.units.slice(0, 5).reduce((sum, u) => sum + u.money, 0);
  };
  it('forçar gasta, guardar guarda, e a ordem vale um round só', () => {
    expect(spent('ECO')).toBeGreaterThan(spent('FORCE') + 3000);
  });
});

describe('decisões', () => {
  it('toda decisão tem três saídas, a do assistente é uma delas e nenhuma repete', () => {
    for (const { assistant, options } of Object.values(COACH_CHOICES)) {
      expect(options).toHaveLength(3);
      expect(new Set(options.map(([id]) => id)).size).toBe(3);
      expect(options.map(([id]) => id)).toContain(assistant);
    }
  });

  it('aparece com o round já encerrado e, sem resposta, o assistente resolve', () => {
    const m = run(match({ seed: 3 }), (x) => !!x.coach!.pending);
    expect(m.roundPhase).toBe('ended');
    expect(m.intermissionSec).toBeLessThanOrEqual(2);
    const later = run(m, (x) => x.round > m.round);
    expect(later.coach!.pending).toBeNull();
    expect(later.coach!.log.at(-1)).toMatchObject({ kind: m.coach!.pending!.kind, by: 'ASSISTENTE' });
  });

  it('aplica o que promete: pontos só pelos rounds combinados, moral e estilo', () => {
    const m = asking('INTERVALO');
    const next = answerCoachDecision(m, 'DETALHE');
    const [boost] = next.coach!.boosts;
    expect(boost).toEqual({ choice: 'DETALHE', pp: 7, from: m.round + 1, until: m.round + 3 });
    expect(coachPp({ ...next, round: boost.until, roundPhase: 'setup' })).toBe(7);
    expect(coachPp({ ...next, round: boost.until + 1, roundPhase: 'setup' })).toBe(0);
    expect(answerCoachDecision(m, 'GRUPO').userMorale).toBe(m.userMorale + 10);
    const lento = asking('SEQUENCIA');
    lento.coach!.rivalStyle = 'LENTO';
    const answered = answerCoachDecision(lento, 'VIRAR_CHAVE');
    expect(answered.coach!.plans[answered.userSide].style).toBe('AGRESSIVO');
  });

  it('a escolha arriscada às vezes sai pela culatra, e sempre do mesmo jeito', () => {
    const played = Array.from({ length: 60 }, (_, i) => answerCoachDecision(asking('POINT_CONTRA', i + 1), 'SURPRESA').coach!.log[0]);
    const failed = played.filter((d) => d.failed).length;
    expect(failed).toBeGreaterThan(10);
    expect(failed).toBeLessThan(40);
    expect(answerCoachDecision(asking('POINT_CONTRA', 9), 'SURPRESA').coach!.log[0]).toEqual(played[8]);
  });

  it('escolha de outra decisão, ou sem decisão aberta, não muda nada', () => {
    const m = asking('INTERVALO');
    expect(answerCoachDecision(m, 'FORCAR')).toBe(m);
    const free = match();
    expect(answerCoachDecision(free, 'FORCAR')).toBe(free);
  });

  it('não enche a partida: até oito decisões por mapa', () => {
    for (let seed = 1; seed <= 6; seed++) expect(run(match({ seed }), () => false).coach!.log.length).toBeLessThanOrEqual(8);
  });
});

it('o rival apanhando muda de jogo', () => {
  let changed = 0;
  for (let seed = 1; seed <= 12; seed++) {
    let m = match({ seed, style: 'AGRESSIVO', rival: 'LENTO' });
    m = { ...m, units: m.units.map((u, i) => (i < 5 ? { ...u, skill: 97 } : u)) };
    changed += Number(run(m, () => false).coach!.rivalSince > 1);
  }
  expect(changed).toBeGreaterThan(6);
});

it('sem técnico (PvP, solo, partida antiga) nada muda', () => {
  const m = match({ coach: false });
  expect(applyCoachOrder(m, { style: 'LENTO' })).toBe(m);
  expect(coachPp(m)).toBe(0);
  expect(run(m, () => false).coach).toBeUndefined();
});

describe('humor antes e depois', () => {
  it('o depois que a tela mostra é o que a decisão aplica', () => {
    for (const kind of Object.keys(COACH_CHOICES) as CoachDecisionKind[]) for (const [choice, effect] of COACH_CHOICES[kind].options) {
      const m = match();
      [-70, -20, 0, 35, 95].forEach((tilt, i) => { m.units[i].tilt = tilt; });
      m.units[4].age = 19;
      m.coach!.pending = { kind, round: m.round, unitId: 'u0' };
      const after = answerCoachDecision(m, choice, 'TECNICO');
      m.units.slice(0, 5).forEach((u, i) => expect(after.units[i].tilt, `${kind}/${choice}/${i}`).toBeCloseTo(tiltAfter(u, effect, 'u0'), 0));
    }
  });
});
