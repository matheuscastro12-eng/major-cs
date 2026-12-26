// O que a semana de jogo deixa: taça, queda e provocação, com a conta que volta no reencontro.
import { describe, expect, it } from 'vitest';
import { career, patch, playSeries } from '../depth/testKit.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import type { FmMatchRecord } from '../types.ts';
import { momentOf, tauntBefore } from './aftermath.ts';
import { openAftermath, openStoryWeek, settleDuels } from './story.ts';

const base = playSeries(career('pain'), true);
const last = base.matchHistory[0];
/** A mesma semana, com o último jogo do jeito que o caso pede. */
const ended = (change: Partial<FmMatchRecord>, s: FmCareerState = base): FmCareerState =>
  ({ ...patch(s, { arcs: [], effects: [], clubRivalries: {} }), matchHistory: [{ ...last, maps: undefined, bestOf: undefined, place: undefined, scoreUser: 13, scoreOpponent: 10, ...change }] });
const lost = (change: Partial<FmMatchRecord> = {}) => ended({ result: 'D', scoreUser: 9, scoreOpponent: 13, ...change });
/** Sorte do dia depende do jogo: procura um id em que ela cai do lado pedido. */
const withId = (make: (id: string) => FmCareerState, ok: (s: FmCareerState) => boolean) => {
  for (let i = 0; i < 60; i++) { const s = make(`jogo-${i}`); if (ok(s)) return s; }
  throw new Error('nenhum jogo serviu');
};
const letter = (s: FmCareerState) => s.inbox.find((m) => m.story && !m.answered && m.choices.length && F.fromOutside(m.story.kind))!;
const kindOf = (s: FmCareerState) => momentOf(s)?.kind;
const say = (s: FmCareerState, choice: string) => F.answerInboxMessage(s, letter(s).id, choice);
/** Outro jogo contra o mesmo clube, semanas depois. */
const again = (s: FmCareerState, result: 'V' | 'D', weeks = 6): FmCareerState => {
  const later = { ...s, week: s.week + weeks };
  return settleDuels({ ...later, matchHistory: [{ ...last, id: 'volta', week: later.week, result, scoreUser: result === 'V' ? 13 : 7, scoreOpponent: result === 'V' ? 7 : 13 }, ...later.matchHistory] });
};

describe('o assunto da semana', () => {
  it('a taça vem antes de tudo, e conta quantas já foram', () => {
    expect(momentOf(ended({ place: [1, 1] }))).toMatchObject({ kind: 'TITULO', facts: { v: 'PRIMEIRO', titles: 1, clubId: last.opponentId } });
    const two = ended({ place: [1, 1] });
    expect(momentOf({ ...two, matchHistory: [...two.matchHistory, { ...last, id: 'antiga', week: 1, season: 0, place: [1, 1] }] })).toMatchObject({ facts: { v: 'DE_NOVO1', titles: 2 } });
  });

  it('final perdida, goleada e queda sem vencer abrem a entrevista; derrota comum não', () => {
    expect(momentOf(lost({ place: [2, 2] }))).toMatchObject({ kind: 'QUEDA', facts: { v: 'FINAL' } });
    const crushed = withId((id) => lost({ id, scoreUser: 3 }), (s) => kindOf(s) === 'QUEDA');
    expect(momentOf(crushed)).toMatchObject({ facts: { v: 'HUMILHADO', score: '3–13' } });
    const out = lost();
    expect(momentOf({ ...out, matchHistory: [...out.matchHistory, { ...out.matchHistory[0], id: 'outro' }] })).toMatchObject({ kind: 'QUEDA', facts: { v: 'CEDO' } });
    expect(momentOf(lost())).toBeNull();
  });

  it('quem goleou também pode falar, com nome e rosto de quem joga lá', () => {
    const s = withId((id) => lost({ id, scoreUser: 3 }), (x) => kindOf(x) === 'PROVOCA');
    const { facts } = momentOf(s)!;
    const rival = s.clubs.find((c) => c.id === last.opponentId)!.players.find((p) => p.id === facts.rivalId)!;
    expect(facts).toMatchObject({ v: 'HUMILHOU', rival: rival.nick, club: last.opponentName });
    const told = openAftermath(s);
    expect(letter(told)).toMatchObject({ senderName: rival.nick, from: 'IMPRENSA' });
  });

  it('jogo de outra semana não abre nada, e a mesma semana não abre duas', () => {
    const s = ended({ place: [1, 1] });
    expect(openAftermath({ ...s, week: s.week + 1 })).toEqual({ ...s, week: s.week + 1 });
    const told = openAftermath(s);
    expect(openAftermath(told)).toBe(told);
  });

  it('antes do jogo só fala quem já tem história com a gente', () => {
    const s = ended({});
    expect(tauntBefore({ ...s, nextOpponentId: last.opponentId })).toBeNull();
    const hot = F.shiftRivalry(s, last.opponentId, 40, 'teste');
    expect(tauntBefore({ ...hot, nextOpponentId: last.opponentId })).toMatchObject({ kind: 'PROVOCA', facts: { v: 'ANTES' } });
  });
});

describe('a conta volta', () => {
  const champion = openAftermath(ended({ place: [1, 1] }));
  const taunted = openAftermath(withId((id) => lost({ id, scoreUser: 3 }), (s) => kindOf(s) === 'PROVOCA'));

  it('cutucar com a taça na mão esquenta a rivalidade, e o reencontro cobra a frase', () => {
    const said = say(champion, 'CUTUCA');
    expect(F.rivalryHeat(said, last.opponentId)).toBe(F.rivalryHeat(champion, last.opponentId) + 16);
    const [good, bad] = [again(said, 'V'), again(said, 'D')];
    expect(good.inbox[0].story).toMatchObject({ scene: 'CALOU', end: 'BOM', params: { score: '13–7' }, recall: { choice: 'CUTUCA', outcome: 'CUMPRIU' } });
    expect(bad.inbox[0].story).toMatchObject({ scene: 'PAGOU', end: 'RUIM', recall: { outcome: 'QUEBROU' } });
    expect(good.hltv.fanSupport).toBeGreaterThan(bad.hltv.fanSupport);
    // Cobrou uma vez: o jogo seguinte não cobra de novo.
    expect(again(good, 'D').inbox[0].id).toBe(good.inbox[0].id);
  });

  it('a frase na parede só pesa contra quem falou, e sai de lá depois do reencontro', () => {
    const said = say(taunted, 'MURAL');
    const versus = (id: string) => F.storyPp({ ...said, nextOpponentId: id });
    const other = said.clubs.find((c) => c.id !== last.opponentId && c.id !== said.userClubId)!;
    expect(versus(last.opponentId) - versus(other.id)).toBe(2);
    const done = again(said, 'V');
    expect(done.inbox[0].story).toMatchObject({ scene: 'VINGOU', end: 'BOM' });
    expect(F.getDepth(done).effects.some((e) => 'code' in e && e.code === 'REVANCHE')).toBe(false);
  });

  it('sem reencontro no prazo, o assunto esfria sem carta', () => {
    const said = say(taunted, 'RESPONDE');
    const cold = openStoryWeek({ ...said, week: said.week + 20 });
    expect(F.getDepth(cold).arcs.find((a) => a.kind === 'PROVOCA')).toMatchObject({ status: 'FIM', ending: 'ESFRIOU' });
    expect(cold.inbox.filter((m) => m.story?.kind === 'PROVOCA')).toHaveLength(1);
  });

  it('a volta por cima: cinco vitórias trazem a mesma sala de volta; sem elas, a cobrança', () => {
    const said = say(openAftermath(lost({ place: [2, 2] })), 'PACTO');
    const goal = said.boardroom.goals.find((g) => g.arcId)!;
    expect(goal).toMatchObject({ kind: 'VITORIAS', target: 5, status: 'ATIVA' });
    const at = (status: 'CUMPRIDA' | 'FALHOU') => openStoryWeek({ ...said, week: said.week + 3, boardroom: { ...said.boardroom, goals: said.boardroom.goals.map((g) => (g.id === goal.id ? { ...g, status } : g)) } });
    expect(F.getDepth(at('CUMPRIDA')).arcs.find((a) => a.kind === 'QUEDA')).toMatchObject({ status: 'ATIVA', scene: 'VOLTA' });
    expect(at('FALHOU').inbox.find((m) => m.story?.kind === 'QUEDA')!.story).toMatchObject({ scene: 'NAO_VOLTOU', end: 'RUIM' });
  });

  it('o conselho não cobra o silêncio de uma entrevista, só a resposta que ela virou', () => {
    const quiet = F.answerInboxMessage(champion, letter(champion).id, 'PROXIMA');
    expect(quiet.board.confidence).toBe(Math.min(100, champion.board.confidence + 3));
  });
});
