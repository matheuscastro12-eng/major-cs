// Treino de função: a função muda uma vez só, no fim, e tudo o que a tela mostrou antes é o que acontece.
import { describe, expect, it } from 'vitest';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { pack, unpack } from '../pack.ts';
import { career, patch, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

type Player = ReturnType<typeof F.getUserClub>['players'][number];
const base = quiet(career('furia'));
const edit = (s: FmCareerState, id: string, over: Partial<Player>): FmCareerState =>
  ({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.map((p) => (p.id === id ? { ...p, ...over } : p)) } : c)) });
const squad = F.getUserClub(base).players;
const one = squad.find((p) => p.isStarter && p.role !== 'IGL' && F.roleBlocker(base, p.id, 'LURKER') === null)
  ?? squad.find((p) => p.isStarter && p.role !== 'IGL' && F.roleBlocker(base, p.id, 'ENTRY') === null)!;
const two = squad.find((p) => p.isStarter && p.id !== one.id && p.role !== 'IGL')!;
const to = F.roleBlocker(base, one.id, 'LURKER') === null ? 'LURKER' : 'ENTRY';
const who = (s: FmCareerState, id = one.id) => F.getUserClub(s).players.find((p) => p.id === id)!;
/** O treino com o resultado decidido: chance de 100% ou de 0%. */
const start = (risk = 0, s = base) => {
  const next = F.startRolePlan(s, one.id, to);
  return patch(next, { rolePlans: F.rolePlans(next).map((p) => ({ ...p, risk })) });
};
const run = (s: FmCareerState): [FmCareerState, number] => {
  let weeks = 0;
  while (F.rolePlanOf(s, one.id) && weeks < 20) { s = F.advanceRolePlans(s); weeks++; }
  return [s, weeks];
};
const later = (s: FmCareerState, weeks: number): FmCareerState => ({ ...s, season: s.season + Math.floor((s.week - 1 + weeks) / 52), week: ((s.week - 1 + weeks) % 52) + 1 });

describe('treino de função', () => {
  it('entrega o jogador que mostrou, no prazo que mostrou, e a função só muda no fim', () => {
    const offer = F.roleOffer(base, one, to);
    const s = start(0);
    expect(F.rolePlanOf(F.startRolePlan(base, one.id, to), one.id)).toMatchObject({ from: one.role, to, weeks: offer.weeks, dip: offer.dip, risk: offer.risk, done: 0 });
    expect(who(s).role).toBe(one.role);
    expect(who(F.advanceRolePlans(s)).role).toBe(one.role);
    const [end, weeks] = run(s);
    expect(weeks).toBe(Math.ceil(offer.weeks));
    const { role, attributes, overall, potential } = offer.result;
    expect(who(end)).toMatchObject({ role, attributes, overall, potential });
    expect(who(end, two.id).attributes).toEqual(two.attributes);
    expect(F.getDiary(end).log[0]).toMatchObject({ code: `ROLE_DONE_${to}`, refId: one.id });
    expect(F.lastRoleMove(end, one.id)).toMatchObject({ from: one.role, to, ok: true });
    expect(end.chemistry).toBeLessThan(s.chemistry);
  });

  it('se não dá certo, ele segue na função de antes, com os mesmos atributos e a moral mais baixa', () => {
    const s = start(100), [end] = run(s);
    expect(who(end)).toMatchObject({ role: one.role, attributes: one.attributes, overall: one.overall });
    expect(who(end).morale).toBeLessThan(who(s).morale);
    expect(F.getDiary(end).log[0].code).toBe(`ROLE_FAILED_${to}`);
    // Recarregar e jogar de novo dá no mesmo.
    const real = F.startRolePlan(base, one.id, to);
    expect(run(real)[0]).toEqual(run(JSON.parse(JSON.stringify(real)))[0]);
  });

  it('em campo ele rende menos enquanto treina, e a queda diminui com as semanas', () => {
    const s = start(), full = F.roleOffer(base, one, to).dip;
    expect(F.roleDip(base, one.id)).toBe(0);
    expect(F.roleDip(s, one.id)).toBe(full);
    expect(F.userSkillDelta(s, who(s), false)).toBeCloseTo(F.userSkillDelta(patch(s, { rolePlans: [] }), who(s), false) - full, 6);
    const next = F.advanceRolePlans(s);
    expect(F.roleDip(next, one.id)).toBeLessThan(full);
    expect(F.roleDip(run(s)[0], one.id)).toBe(0);
  });

  it('a agenda adianta: sessão só dele e dia que ensina a função', () => {
    const pace = (blocks: F.TrainingBlock[]) => F.rolePace(base, one.id, to, blocks), plain = pace([]);
    expect(pace([{ kind: 'AIM_DM', playerId: one.id }])).toBeCloseTo(plain + F.GROW_SESSION, 6);
    expect(pace([{ kind: 'AIM_DM', playerId: two.id }])).toBe(plain);
  });

  it('diz o que impede, e com algo no caminho nada muda', () => {
    const s = start();
    expect(F.roleBlocker(s, one.id, to)).toBe('RUNNING');
    expect(F.startRolePlan(s, one.id, to)).toBe(s);
    expect(F.growBlocker(s, one.id, 'MIRA')).toBe('ROLE');
    expect(F.roleBlocker(base, one.id, one.role)).toBe('SAME');
    expect(F.roleBlocker(base, 'ninguém', to)).toBe('GONE');
    expect(F.roleBlocker(edit(base, one.id, { loan: { ownerClubId: 'mibr', weeksLeft: 4 } as Player['loan'] }), one.id, to)).toBe('LOANED');
    expect(F.roleBlocker(F.startGrowPlan(base, one.id, 'MIRA'), one.id, to)).toBe('GROWING');
    // Uma vaga só, dividida com o plano de evolução.
    if (F.growSlots(base) === 1) {
      expect(F.growBlocker(s, two.id, 'MIRA')).toBe('BUSY');
      expect(F.roleBlocker(F.startGrowPlan(base, two.id, 'MIRA'), one.id, to)).toBe('BUSY');
    }
    const [end] = run(s), back = one.role;
    expect(F.roleBlocker(end, one.id, back)).toBe('REST');
    expect(F.roleWait(end, one.id)).toBe(F.ROLE_REST);
    expect(F.roleWait(later(end, F.ROLE_REST), one.id)).toBe(0);
  });

  it('a relação pesa na resposta: rompida ele recusa, e quem recusa não começa', () => {
    const igl = squad.find((p) => p.role === 'IGL')!;
    const mood = (bond: number) => F.roleStance(F.shiftBonds(base, { [igl.id]: bond }, { code: 'FUNCAO' }), igl, 'AWP').stance;
    const order: F.RoleStance[] = ['TOPA', 'ACEITA', 'CONTRARIADO', 'RECUSA'];
    expect(order.indexOf(mood(-100))).toBeGreaterThanOrEqual(order.indexOf(mood(100)));
    const cold = F.shiftBonds(base, { [igl.id]: -100 }, { code: 'FUNCAO' });
    expect(F.roleBlocker(cold, igl.id, 'AWP')).toBe('REFUSES');
    expect(F.startRolePlan(cold, igl.id, 'AWP')).toBe(cold);
  });

  it('o motivo dito empurra para o mesmo lado da resposta, ou não é dito', () => {
    const good: F.RoleWhy[] = ['RELACAO_BOA', 'PERFIL_BOM', 'VAGA', 'CALL', 'EVOLUIR'];
    for (const p of squad) for (const role of PLAYER_ROLES.filter((r) => r !== p.role)) {
      const { stance, why } = F.roleStance(base, p, role);
      if (why) expect([p.nick, role, good.includes(why)]).toEqual([p.nick, role, stance === 'TOPA']);
      else expect(stance).toBe('ACEITA');
    }
  });

  it('no meio do caminho ele pede ajuda uma vez, e a promessa feita vale', () => {
    const s = start(), seen = new Set(base.inbox.map((m) => m.id));
    const [end] = run(s), asked = end.inbox.filter((m) => !seen.has(m.id) && m.choices.some((c) => c.id === 'SEGUE'));
    expect(asked).toHaveLength(1);
    const next = F.answerInboxMessage(end, asked[0].id, 'PROMETE');
    expect(F.activePromises(next, one.id).map((p) => p.kind)).toContain('TREINO_INDIVIDUAL');
  });

  it('parar solta a vaga e perde o que foi treinado; quem sai do clube leva o dele', () => {
    const s = F.advanceRolePlans(start()), stopped = F.stopRolePlan(s, one.id);
    expect(F.rolePlans(stopped)).toEqual([]);
    expect(who(stopped)).toMatchObject({ role: one.role, attributes: one.attributes });
    expect(F.roleBlocker(stopped, one.id, to)).not.toBe('RUNNING');
    const gone = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.id !== one.id) } : c)) };
    expect(F.rolePlans(F.advanceRolePlans(gone))).toEqual([]);
  });

  it('save antigo, sem os campos, segue igual; save novo volta inteiro, compactado ou não', () => {
    expect(F.getDepth(base).rolePlans).toBeUndefined();
    expect(F.advanceRolePlans(base)).toBe(base);
    const s = F.advanceRolePlans(start()), text = JSON.stringify(s);
    expect(unpack(pack(text))).toBe(text);
    expect(F.rolePlans(JSON.parse(unpack(pack(text))))).toEqual(F.rolePlans(s));
    expect(F.rolePlanOf(F.advanceCareerWeek(s), one.id)?.done).toBeGreaterThan(F.rolePlanOf(s, one.id)!.done);
  });
});
