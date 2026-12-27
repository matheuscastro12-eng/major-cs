// Treino e evolução: quem treina o quê sobe mais, e a chance da tela é a que decide.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import type { PlayerRole } from '../../types.ts';
import { ATTR } from '../career.ts';
import { career, quiet } from './depth/testKit.ts';
import type { TrainingBlock, TrainingBlockKind } from './depth/types.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { growPlayer, fileGrowth, KEPT } from './growth.ts';

const base = quiet(career('mibr'));
type Player = ReturnType<typeof F.getUserClub>['players'][number];
/** Um titular novo e longe do teto, em cada função. */
const kid = (role: PlayerRole, over: Partial<Player> = {}): Player => ({ ...F.getUserClub(base).players.find((p) => p.isStarter)!, role, age: 21, overall: 78, potential: 90, ...over });
const days = (...kinds: TrainingBlockKind[]): TrainingBlock[] => kinds.map((kind) => ({ kind }));
const odds = (p: Player, blocks: TrainingBlock[]) => F.growthOdds(base, p, blocks).chance;
const DEFAULT = days('UTILITARIO', 'SCRIM', 'DEMO_REVIEW', 'AIM_DM', 'DESCANSO');
const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];

describe('quem treina sobe', () => {
  it('o assunto puxa quem tem a função, a scrim puxa o time, a folga não puxa ninguém', () => {
    const aim = days('AIM_DM', 'AIM_DM');
    expect(odds(kid('AWP'), aim)).toBeGreaterThan(odds(kid('IGL'), aim) * 1.8);
    expect(odds(kid('ANCHOR'), days('RETAKE', 'RETAKE'))).toBeGreaterThan(odds(kid('AWP'), days('RETAKE', 'RETAKE')) * 1.8);
    const scrim = ROLES.map((r) => odds(kid(r), days('SCRIM', 'SCRIM')));
    expect(new Set(scrim).size).toBe(1);
    expect(scrim[0]).toBeGreaterThan(odds(kid('AWP'), []));
    expect(odds(kid('AWP'), days('DESCANSO', 'MEDIA_DAY'))).toBe(odds(kid('AWP'), []));
    expect(F.growthOdds(base, kid('AWP'), aim)).toMatchObject({ by: 'AIM_DM', capped: false });
    expect(F.growthOdds(base, kid('AWP'), days('DESCANSO')).by).toBeUndefined();
  });

  it('a sessão individual sobe bem mais o escolhido e tira um pouco dos outros', () => {
    const p = kid('ENTRY');
    const solo: TrainingBlock[] = [{ kind: 'AIM_DM', playerId: p.id }, { kind: 'SCRIM' }, { kind: 'AIM_DM', playerId: p.id }, { kind: 'DESCANSO' }];
    const team = solo.map(({ kind }) => ({ kind }));
    expect(odds(p, solo)).toBeGreaterThan(odds(p, team) * 1.8);
    expect(odds(p, solo)).toBeGreaterThan(odds(p, DEFAULT) * 2);
    expect(odds(kid('AWP', { id: 'outro' }), solo)).toBeLessThan(odds(kid('AWP', { id: 'outro' }), team));
    expect(F.growthOdds(base, p, solo)).toMatchObject({ by: 'AIM_DM', solo: true });
    // Fora da função dele, a sessão individual ensina igual.
    expect(odds(kid('IGL', { id: p.id }), solo)).toBeCloseTo(odds(p, solo), 6);
  });

  it('a partir do terceiro dia igual aprende metade; quem chegou no teto não sobe', () => {
    const p = kid('AWP');
    const at = (n: number) => odds(p, days(...Array.from({ length: n }, (): TrainingBlockKind => 'AIM_DM')));
    expect(at(3) - at(2)).toBeCloseTo((at(2) - at(1)) / 2, 6);
    expect(F.growthOdds(base, kid('AWP', { potential: 78 }), DEFAULT)).toEqual({ chance: 0, idle: 0, capped: true });
  });

  it('a semana padrão rende para o elenco o que rendia antes: ninguém ganhou evolução de graça', () => {
    const mean = ROLES.reduce((sum, r) => sum + odds(kid(r), DEFAULT), 0) / ROLES.length;
    expect(mean).toBeGreaterThan(0.095);
    expect(mean).toBeLessThan(0.107);
  });
});

describe('o que a tela promete é o que acontece', () => {
  it('em quarenta clubes, as subidas batem com a soma das chances mostradas, e cada uma cita o treino', () => {
    let [hoped, ups, cited] = [0, 0, 0];
    let spread = 0;
    for (const { id } of REAL_CLUBS) for (const salt of ['a', 'b']) {
      const s = quiet(F.createFmCareer(id, { matchSalt: salt }));
      const p = F.getUserClub(s).players.find((x) => x.isStarter && x.overall < x.potential);
      const plan = F.setWeeklySchedule(s, [{ kind: 'AIM_DM', ...(p && { playerId: p.id }) }, { kind: 'SCRIM' }, { kind: 'RETAKE' }, { kind: 'UTILITARIO' }, { kind: 'DESCANSO' }]);
      const before = F.getUserClub(plan).players;
      const blocks = F.getWeeklySchedule(plan).blocks;
      for (const x of before) { const { chance } = F.growthOdds(plan, x, blocks); hoped += chance; spread += chance * (1 - chance); }
      const next = F.advanceCareerWeek(plan);
      const now = F.getUserClub(next).players;
      const grew = now.filter((x) => x.overall > (before.find((b) => b.id === x.id)?.overall ?? 99));
      expect((next.grown ?? []).map((g) => [g.playerId, g.overall]).sort()).toEqual(grew.map((x) => [x.id, x.overall]).sort());
      ups += grew.length;
      cited += (next.grown ?? []).filter((g) => g.by).length;
    }
    expect(Math.abs(ups - hoped)).toBeLessThan(3 * Math.sqrt(spread));
    expect(ups).toBeGreaterThan(10);
    expect(cited).toBe(ups);
  });

  it('o ponto vem com os atributos do treino que puxou', () => {
    const p = kid('AWP');
    const week = { ...base, diary: { ...F.getDiary(base), weekTraining: { weekAbs: F.absWeek(base), doneMask: 3, applied: days('AIM_DM', 'AIM_DM') } } };
    const { player, growth } = growPlayer(week, p, () => 0);
    expect(player.overall).toBe(79);
    expect(growth).toMatchObject({ playerId: p.id, overall: 79, by: 'AIM_DM' });
    expect(player.attributes.flatMap((v, i) => (v > p.attributes[i] ? [i] : []))).toEqual([ATTR.AIM, ATTR.REFLEXO, ATTR.CONSISTENCIA]);
  });

  it('save que treinou antes de o diário existir fecha a semana com a chance comum, e sem citar treino', () => {
    const p = kid('AWP');
    const old: FmCareerState = { ...base, diary: undefined, weeklyPlan: { ...base.weeklyPlan, focus: 'UTILITARIO', lastTrainedAbsWeek: F.absWeek(base) } };
    delete old.diary;
    const at = (roll: number) => growPlayer(old, p, () => roll);
    expect(at(0.099).growth).toEqual({ weekAbs: F.absWeek(base), playerId: p.id, overall: 79 });
    expect(at(0.101).growth).toBeUndefined();
  });

  it('a lista de quem subiu não engorda o save', () => {
    let s = quiet(career('mibr'));
    for (let i = 0; i < 40; i++) s = F.advanceCareerWeek(s);
    expect(s.grown!.length).toBeGreaterThan(4);
    expect(s.grown!.length).toBeLessThanOrEqual(KEPT);
    expect(fileGrowth(s, Array.from({ length: 100 }, () => s.grown![0])).grown).toHaveLength(KEPT);
    expect(s.grown![0].weekAbs).toBeGreaterThanOrEqual(s.grown!.at(-1)!.weekAbs);
  });
});
