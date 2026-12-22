import { describe, expect, it } from 'vitest';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { getCalendarWeek } from '../../data/tournaments.ts';
import { draftBoard } from '../immersion/pickemBoard.ts';
import type { PickemBoard } from '../immersion/pickemBoard.ts';
import { career, playWeek } from './depth/testKit.ts';

const at = (week: number, id = 'furia', extra: Partial<FmCareerState> = {}) => F.advanceCareerWeek({ ...career(id), week: week - 1, lastMatchAbsWeek: week - 1, ...extra });
/** Sem mexer no diário: a semana 8 da T1 abre na segunda. */
const austin = (extra: Partial<FmCareerState> = {}) => at(8, 'furia', extra);
const ID = 't1-major-austin';
const edition = (s: FmCareerState) => s.competitions!.find((c) => c.id === ID)!;
const day = (s: FmCareerState, plus = 0) => F.absDay(s) + plus;

describe('Major com quadro próprio', () => {
  it('campo de 16 com o clube e o rival, R1 pronta e nada revelado', () => {
    const s = austin();
    const e = edition(s);
    expect(new Set(e.field.map((f) => f.clubId)).size).toBe(16);
    expect(e.nodes.length).toBe(8);
    expect(e.nodes[0].slots).toEqual(['furia', s.nextOpponentId]);
    expect(e.nodes.some((n) => n.winnerId)).toBe(false);
    expect(F.getCompetitionView(s, ID)).toMatchObject({ phase: 'ENTRY', status: 'UPCOMING', standings: null });
  });

  it('vaga do RMR entra mesmo fora do top 16', () => {
    const s = at(8, 'redcanids', { majorSpot: 'austin' });
    expect(edition(s).field.some((f) => f.clubId === 'redcanids')).toBe(true);
  });

  for (const won of [true, false]) {
    it(`suíço fecha em 33 pares e respeita ${won ? 'a vaga' : 'a queda'}`, () => {
      const s = playWeek(austin(), won);
      const e = edition(s);
      const count = (r: string) => e.nodes.filter((n) => n.round === r).length;
      expect(F.SWISS_ROUNDS.map(count)).toEqual([8, 8, 8, 6, 3]);
      expect(new Set(e.nodes.map((n) => n.id)).size).toBe(e.nodes.length);
      for (const t of e.standings!) expect([t.wins, t.losses]).toContain(3);
      expect(e.standings!.filter((t) => t.wins === 3).length).toBe(8);
      expect(e.standings!.find((t) => t.clubId === 'furia')![won ? 'wins' : 'losses']).toBe(3);
      for (const r of F.SWISS_ROUNDS) {
        const ids = e.nodes.filter((n) => n.round === r).flatMap((n) => n.slots);
        expect(new Set(ids).size).toBe(ids.length);
      }
      expect(e.nodes[0]).toMatchObject({ origin: 'CAREER', matchId: s.matchHistory[0].id });
      expect(F.getCompetitionView(s, ID)!.status).toBe(won ? 'QUALIFIED' : 'ELIMINATED');
    });
  }

  it('em Legends o rival da final é o adversário da semana, da demo e do pré-jogo', () => {
    const s = F.advanceCareerWeek(playWeek(austin(), true));
    const e = edition(s);
    const final = e.nodes.at(-1)!;
    expect([s.week, final.round, final.winnerId]).toEqual([9, 'F', undefined]);
    expect(final.slots).toContain('furia');
    expect(final.slots).toContain(s.nextOpponentId);
    expect(s.demoReview!.opponentId).toBe(s.nextOpponentId);
    expect([4, 2, 1]).toEqual(['QF', 'SF', 'F'].map((r) => e.nodes.filter((n) => n.round === r).length));
    for (const n of e.nodes.filter((x) => x.from)) n.from!.forEach((id, i) => expect(n.slots[i]).toBe(e.nodes.find((x) => x.id === id)!.winnerId));
    const champion = playWeek(s, true);
    expect(edition(champion)).toMatchObject({ phase: 'CLOSED' });
    expect(F.getCompetitionView(champion, ID)).toMatchObject({ status: 'CHAMPION', phase: 'CLOSED' });
    expect(champion.majorStickers.totalK).toBe(1200);
    expect(F.getCompetitionView(playWeek(s, false), ID)!.status).toBe('RUNNER_UP');
  });

  it('sem o clube, a edição corre sozinha e só aparece na hora', () => {
    const s = at(8, 'redcanids');
    expect(edition(s).field.some((f) => f.clubId === 'redcanids')).toBe(false);
    const hidden = F.getCompetitionView(s, ID)!;
    expect([hidden.phase, hidden.nodes.length, hidden.nodes.some((n) => n.winnerId), hidden.standings]).toEqual(['ENTRY', 8, false, null]);
    expect(F.getCompetitionView(s, ID, day(s, 5))!.standings!.length).toBe(16);
    const legends = F.advanceCareerWeek(s);
    const monday = F.getCompetitionView(legends, ID)!;
    expect([monday.nodes.at(-1)!.slots.every(Boolean), monday.nodes.at(-1)!.winnerId]).toEqual([true, undefined]);
    expect(F.getCompetitionView(legends, ID, day(legends, 5))!.nodes.at(-1)!.winnerId).toBeDefined();
    expect(edition(F.advanceCareerWeek(legends)).phase).toBe('CLOSED');
  });

  it('save sem o quadro segue com chave parcial e o rival de sempre', () => {
    const won = playWeek(austin(), true);
    const old = { ...won };
    delete old.competitions;
    const s = F.advanceCareerWeek(old);
    expect(edition(s)).toMatchObject({ format: 'LEGACY', nodes: [] });
    expect(s.nextOpponentId).not.toBeNull();
    expect(F.getCompetitionView(s, ID)!.matches.length).toBe(1);
  });

  it('cartela com os mesmos 16 lê a tabela do torneio; com outra lista, simula a sua', () => {
    const s = austin();
    const base = draftBoard([], F.fmPickemWorld(s))!;
    const lock = (field: string[]): PickemBoard => ({ ...base, field, locked: true });
    const settle = (field: string[]) => F.advanceCareerWeek(playWeek(F.setFmPickem(s, [lock(field)]), true));
    const same = settle(edition(s).field.map((f) => f.clubId));
    expect(same.immersion.pickem.boards![0].standings).toEqual(edition(same).standings);
    const outsider = s.clubs.find((c) => !edition(s).field.some((f) => f.clubId === c.id))!.id;
    const other = settle([...edition(s).field.slice(0, 15).map((f) => f.clubId), outsider]);
    expect(other.immersion.pickem.boards![0].standings!.some((t) => t.clubId === outsider)).toBe(true);
  });

  it('o quadro não soma partida, coletiva nem número', () => {
    const s = austin();
    const won = playWeek(s, true);
    expect(won.matchHistory.length - s.matchHistory.length).toBe(1);
    expect(F.getDepth(won).press.length - F.getDepth(s).press.length).toBe(1);
  });

  it('id de rota inválido ou de outra temporada devolve null', () => {
    const s = austin();
    for (const id of ['x', 't2-major-austin', 't1-major-paris', 't1-w10-player-break']) expect(F.getCompetitionView(s, id)).toBeNull();
    expect(F.getCompetitionView(s, F.competitionIdOf(1, getCalendarWeek(6).tournaments[0]))).toMatchObject({ format: 'WEEK' });
  });

  it('guarda no máximo sete edições', () => {
    let s = career('vitality');
    for (let i = 0; i < 26 * 3; i++) s = F.advanceCareerWeek(s);
    expect(s.competitions!.length).toBe(7);
    expect(s.competitions!.filter((c) => c.phase !== 'CLOSED').length).toBeLessThanOrEqual(1);
  }, 30000);
});
