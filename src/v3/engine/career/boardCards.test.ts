import { describe, expect, it } from 'vitest';
import { MAP_UNIT_POSITIONS } from '../../data/maps';
import type { MapId, Side } from '../../types';
import { averagePp } from '../prep';
import { career, quiet } from './depth/testKit';
import * as F from './fmCareer';
import { leanCards } from './boardCards';
import type { FmCareerState, FmSidePlan } from './types';

const MAP: MapId = 'de_dust2';
const other = (site: 'A' | 'B') => (site === 'A' ? 'B' : 'A');
const s0 = quiet(career('galorys'));
const rivalOf = (s: FmCareerState) => s.clubs.find((c) => c.id === s.nextOpponentId)!;
const ids = F.orderedStarters(s0).map((p) => p.id);
/** O plano padrão com alguns homens em outro lugar. */
const plan = (side: Side, moves: Record<number, string>): FmSidePlan => {
  const now = F.resolveFmSidePlan(s0, MAP, side);
  return { ...now, assignments: { ...now.assignments, ...Object.fromEntries(Object.entries(moves).map(([i, spot]) => [ids[Number(i)], spot])) } };
};
const chance = (s: FmCareerState) => F.explainFmChance(s, MAP)!.chance * 100;
/** Rival que leva muito mais ataque ao A do que o normal, e o contrário. */
const lean = (s: FmCareerState, id: string) => F.boardWorth({ ...s, nextOpponentId: id }, MAP, 'CT', plan('CT', { 4: 'ARamp' }))!;
const byLean = s0.clubs.filter((c) => c.id !== s0.userClubId).map((c) => ({ id: c.id, gap: lean(s0, c.id).habit.theirs - lean(s0, c.id).habit.usual })).sort((a, b) => b.gap - a.gap);
const loves = { ...s0, nextOpponentId: byLean[0].id }, hates = { ...s0, nextOpponentId: byLean.at(-1)!.id };
// O quinto homem, que fica no B, passa para o A.
const moreA = plan('CT', { 4: 'ARamp' });

describe('posições da prancheta', () => {
  it('sem plano salvo não pesa, e o padrão salvo de CT também não', () => {
    expect(F.careerPrep(s0, rivalOf(s0), MAP).filter((c) => c.source === 'BOARD')).toEqual([]);
    const kept = F.setFmSidePlan(s0, MAP, 'CT', plan('CT', {}));
    expect(F.careerPrep(kept, rivalOf(s0), MAP).filter((c) => c.source === 'BOARD')).toEqual([]);
    expect(chance(kept)).toBeCloseTo(chance(s0));
  });

  it('reforçar um bomb abre o outro: contra quem ataca ali ganha, contra quem não vai perde', () => {
    const right = F.setFmSidePlan(loves, MAP, 'CT', moreA), wrong = F.setFmSidePlan(hates, MAP, 'CT', moreA);
    expect(chance(right) - chance(loves)).toBeGreaterThan(2);
    expect(chance(wrong) - chance(hates)).toBeLessThan(-2);
    const cards = F.careerPrep(right, rivalOf(right), MAP).filter((c) => c.source === 'BOARD');
    expect(cards.map((c) => [c.when, Math.sign(c.pp)])).toEqual([['SITE_A', 1], ['SITE_B', -1]]);
  });

  it('contra um time que joga como o normal do mapa a troca de um homem empata, e a de dois custa', () => {
    const usual = byLean.reduce((a, b) => (Math.abs(b.gap) < Math.abs(a.gap) ? b : a));
    const rival = s0.clubs.find((c) => c.id === usual.id)!;
    const sum = (men: number) => leanCards(s0, rival, MAP, 'CT', { site: 'A', men, count: { A: 0, MID: 0, B: 0 } }).reduce((n, c) => n + averagePp(c), 0);
    expect(Math.abs(sum(1))).toBeLessThan(0.4);
    expect(sum(2)).toBeLessThan(sum(1) - 0.8);
  });

  it('três na entrada rendem onde eles deixam menos gente, e custam onde sobra', () => {
    const at = (s: FmCareerState, site: 'A' | 'B') => leanCards(s, rivalOf(s), MAP, 'TR', { site, men: 1, count: { A: 0, MID: 0, B: 0 } })[0];
    for (const c of s0.clubs.filter((x) => x.id !== s0.userClubId).slice(0, 12)) {
      const s = { ...s0, nextOpponentId: c.id };
      for (const site of ['A', 'B'] as const) {
        const { theirs, usual } = F.boardWorth(s, MAP, 'TR', plan('TR', site === 'A' ? { 1: 'LongA', 2: 'LongA' } : { 1: 'UpperTunnel', 2: 'UpperTunnel', 0: 'UpperTunnel' }))!.habit;
        expect(Math.sign(at(s, site).pp) || 0).toBe(Math.sign(usual - theirs) || 0);
        expect(at(s, site).when).toBe(`HIT_${site}`);
      }
      expect(at(s, 'A').when).not.toBe(at(s, other('A')).when);
    }
  });

  it('o número antes de salvar é o que a chance muda, com a familiaridade paga dentro', () => {
    const worth = F.boardWorth(loves, MAP, 'CT', moreA)!;
    const after = F.setFmSidePlan(loves, MAP, 'CT', moreA);
    expect(worth.points).toBeCloseTo(chance(after) - chance(loves), 5);
    expect([worth.moved, worth.familiarity]).toEqual([1, 4]);
    expect(F.getMapPlaybook(after, MAP).familiarity).toBe(F.getMapPlaybook(loves, MAP).familiarity - 4);
    // Salvar de novo o mesmo plano não cobra nada.
    expect(F.getMapPlaybook(F.setFmSidePlan(after, MAP, 'CT', moreA), MAP).familiarity).toBe(F.getMapPlaybook(after, MAP).familiarity);
    expect(F.boardWorth(loves, MAP, 'CT')!.hint).toMatchObject({ site: 'A' });
  });

  it('vale nas duas partidas: a ficha entra na partida ao vivo e no jogo do assistente, com o dia da decisão', () => {
    const s = F.setFmSidePlan({ ...loves, selectedMapId: MAP }, MAP, 'CT', moreA);
    const [full] = F.careerPrep(s, rivalOf(s), MAP).filter((c) => c.source === 'BOARD');
    expect(full).toMatchObject({ label: 'Prancheta cheia no A', day: F.absDay(s) });
    expect(F.startFmCareerMatch(s).liveMatch!.prep!.some((c) => c.id === full.id && c.pp === full.pp)).toBe(F.startFmCareerMatch(s).liveMatch!.mapId === MAP);
  });
});

it('save com postura econômica na prancheta abre, e a partida começa equilibrada', () => {
  const old: FmCareerState = JSON.parse(JSON.stringify({
    ...s0, tactics: { byMap: { [s0.selectedMapId]: { CT: { assignments: Object.fromEntries(ids.map((id, i) => [id, MAP_UNIT_POSITIONS[s0.selectedMapId].ct[i]])), pace: 'LENTO', economy: 'CONSERVADORA' } } } },
  }));
  const live = F.startFmCareerMatch(old).liveMatch!;
  expect(live.coach!.plans.CT).toEqual({ style: 'LENTO', economy: 'EQUILIBRADA' });
});
