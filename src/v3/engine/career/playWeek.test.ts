// A semana que ensaia o livro, a ficha de cada jogada e o botão que devolve tudo ao assistente.
import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../../data/maps.ts';
import { playById, playsOf } from '../../data/plays.ts';
import { career, patch, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';

const open = quiet(F.completeFmVeto(career()));
const map = open.selectedMapId;
const book = (s: F.FmCareerState) => F.getMapPlaybook(s, map);
const level = (s: F.FmCareerState, id: string) => Math.round(F.levelOf(book(s), id));

describe('treinar uma jogada', () => {
  it('cai num dia livre, enche a semana e não passa por cima do que a pessoa marcou', () => {
    const [first, second] = book(open).plays.TR;
    const rest = F.setTrainingBlock(F.setTrainingBlock(open, 0, { kind: 'DESCANSO' }), 1, { kind: 'AIM_DM', playerId: F.orderedStarters(open)[0].id });
    let s = rest;
    for (let day = F.dayFor(s, first); day !== null; day = F.dayFor(s, first)) {
      const next = F.bookPlay(s, first);
      expect(F.playDays(next, first)).toContain(day);
      expect(F.playDays(next, first).length).toBeGreaterThan(F.playDays(s, first).length);
      s = next;
    }
    expect(F.playDays(s, first).length).toBeGreaterThan(1);
    expect(F.getWeeklySchedule(s).blocks.slice(0, 2)).toEqual(F.getWeeklySchedule(rest).blocks.slice(0, 2));
    // Semana cheia: outra jogada não entra no lugar desta.
    expect(F.playDays(F.bookPlay(s, second), first)).toEqual(F.playDays(s, first));
  });

  it('um dia a mais soma, mesmo quando o assistente já dava um a ela, e tirar da semana devolve o que ele daria', () => {
    for (const focus of ['MAPA', 'UTILITARIO', 'RETAKE'] as const) {
      const base = F.setTrainingFocus(open, focus, map);
      const given = F.playLessons(base)[0];
      const first = F.bookPlay(base, given.playId);
      const mine = F.playLessons(first).filter((l) => l.playId === given.playId);
      expect([focus, mine.length]).toEqual([focus, 2]);
      expect(mine[1].to).toBeGreaterThan(given.to);
      expect(F.getWeeklySchedule(F.unbookPlay(first, given.playId)).blocks).toEqual(F.getWeeklySchedule(base).blocks);
    }
  });

  it('a tela promete o domínio que o time tem no fim da semana, um dia depois do outro', () => {
    const [id] = book(open).plays.TR;
    const s = F.bookPlay(F.bookPlay(open, id), id);
    const mine = F.playLessons(s).filter((l) => l.playId === id);
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(mine[0].from).toBe(level(s, id));
    for (const [i, l] of mine.entries()) {
      expect(l.to).toBeGreaterThan(l.from);
      if (i) expect(l.from).toBeGreaterThanOrEqual(mine[i - 1].to);
    }
    expect(level(F.runWeeklySchedule(s), id)).toBe(mine.at(-1)!.to);
  });

  it('com a semana fechada marca para a próxima, e a promessa continua de pé', () => {
    const [id] = book(open).plays.CT;
    const done = F.runWeeklySchedule(open);
    expect(F.isWeekClosed(done)).toBe(true);
    const s = F.bookPlay(done, id);
    const last = F.playLessons(s).filter((l) => l.playId === id).at(-1)!;
    expect(last.to).toBeGreaterThan(last.from);
  });
});

describe('o dia que o botão escolhe', () => {
  /** O total da agenda como a tela o escreve, em décimos. */
  const total = (s: F.FmCareerState) => Math.round(F.weekWorth(s)!.points * 10);
  /** A jogada com que a tela abre, e a mais forte da defesa. */
  const suggested = (s: F.FmCareerState) => (['TR', 'CT'] as const).map((side) =>
    F.playsAgainst(s, F.getNextFmOpponent(s)!, s.selectedMapId).filter((p) => p.inBook && p.play.side === side).reduce((a, b) => (a.pp >= b.pp ? a : b)).play.id);
  const kinds = (s: F.FmCareerState) => F.getWeeklySchedule(s).blocks.map((b) => b.kind);

  it.each(['legacy', 'furia', 'm80', 'mibr'])('%s: é o treino cuja troca deixa a semana valendo mais, e o número é o total depois menos o de antes', (club) => {
    const monday = quiet(career(club));
    for (const s of [monday, F.studyRival(F.completeFmVeto(monday))]) for (const id of suggested(s)) {
      const { day, next, change } = F.bestDay(s, id)!;
      expect(F.playDays(next, id)).toContain(day);
      expect([id, Math.round(change! * 10)]).toEqual([id, total(next) - total(s)]);
      expect(change).toBeGreaterThan(0);
      for (const d of F.openDays(s)) if (kinds(s)[d] !== 'DESCANSO') expect(F.weekWorth(F.bookPlay(s, id, d))!.points).toBeLessThanOrEqual(F.weekWorth(next)!.points);
      // A folga não sai para dar lugar: a agenda se repete, e a semana seguinte começaria cansada.
      expect(kinds(next).filter((k) => k === 'DESCANSO')).toHaveLength(1);
    }
  });

  it('quando só dá para tirar o treino que o jogo pede, o número avisa que a semana cai, e a troca segue permitida', () => {
    const studied = F.studyRival(F.completeFmVeto(quiet(career('legacy'))));
    const kind = F.TOPIC_BLOCK[F.rivalAsk(studied, F.getNextFmOpponent(studied)!)];
    const solo = F.orderedStarters(studied).slice(0, 3).map(({ id }) => ({ kind: 'AIM_DM' as const, playerId: id }));
    const s = F.setWeeklySchedule(studied, [{ kind }, { kind }, ...solo]);
    for (const id of suggested(s)) {
      const { day, next, change } = F.bestDay(s, id)!;
      expect(change).toBeLessThan(0);
      expect(Math.round(change! * 10)).toBe(total(next) - total(s));
      expect(F.getWeeklySchedule(s).blocks[day].kind).toBe(kind);
      expect(F.playDays(F.bookPlay(s, id), id)).toEqual([day]);
    }
  });

  it('na semana de descanso saem as folgas que passam de duas, e nunca a prometida', () => {
    const left = (start: F.FmCareerState) => {
      let s = F.setTrainingFocus(start, 'DESCANSO');
      for (const id of [...book(s).plays.TR, ...book(s).plays.CT]) s = F.bookPlay(s, id);
      return kinds(s).filter((k) => k === 'DESCANSO').length;
    };
    expect(left(open)).toBe(2);
    const { id: playerId, nick: playerNick } = F.orderedStarters(open)[0], now = F.absWeek(open);
    const word: F.PlayerPromise = {
      id: 'folga', playerId, playerNick, kind: 'FOLGA', madeAbsWeek: now - 1, weeks: 3, deadlineAbsWeek: now + 2, target: 4, progress: 0, evaluatedWeeks: 0,
      baselineSpot: null, status: 'ATIVA', closedAbsWeek: null,
    };
    expect(left(patch(open, { promises: [word] }))).toBe(4);
  });

  it('com a semana fechada ou sem jogo marcado há dia para escolher, e nenhum número', () => {
    for (const s of [F.runWeeklySchedule(open), { ...open, nextOpponentId: null as unknown as string }]) expect(F.bestDay(s, book(open).plays.TR[0])).toMatchObject({ change: null });
  });
});

describe('o assistente', () => {
  it('monta o mapa e a semana, e só diz que está tudo com ele quando está', () => {
    const base = F.withAssistant(open, map);
    expect(F.isWithAssistant(base, map)).toBe(true);
    expect(F.withAssistant(base, map)).toEqual(base);
    const [id] = book(base).plays.TR;
    const extra = playsOf(map, 'TR').find((p) => !book(base).plays.TR.includes(p.id))!.id;
    const touched: F.FmCareerState[] = [
      F.togglePlay(base, extra), F.setFmSidePlan(base, map, 'CT', { pace: 'LENTO' }), F.setMapPlaybook(base, map, { antiEco: 'AGRESSIVO' }),
      F.setTrainingBlock(base, 1, { kind: 'DESCANSO' }), F.movePlay(base, id, 'LURKER', { spot: F.sideSpots(map, 'TR').find((x) => x !== playById(id)!.men.LURKER[0])! }),
    ];
    for (const s of touched) {
      expect(F.isWithAssistant(s, map)).toBe(false);
      const back = F.withAssistant(s, map);
      expect(F.isWithAssistant(back, map)).toBe(true);
      // Devolver não apaga o que o time aprendeu, nem o que perdeu mexendo.
      expect(book(back).mastery).toEqual(book(s).mastery);
    }
  });
});

describe('contra quem a jogada serve', () => {
  it('toda jogada do catálogo diz contra o que é boa e o que a quebra', () => {
    for (const mapId of MAP_IDS) for (const side of ['TR', 'CT'] as const) for (const play of playsOf(mapId, side)) {
      const { good, bad } = F.playEdges(play);
      expect([play.id, good.length > 0, bad.length > 0]).toEqual([play.id, true, true]);
      for (const e of good) expect(e.pp).toBeGreaterThan(0);
      for (const e of bad) expect(e.pp).toBeLessThan(0);
    }
  });

  it('nunca vista vale mais, a que sai todo jogo vale menos, e a de um livro comum empata', () => {
    const rival = F.getNextFmOpponent(open)!;
    const fresh = (seen: number) => {
      const [id] = book(open).plays.TR;
      const s = { ...open, depth: { ...F.getDepth(open), playbooks: { [map]: { ...book(open), seen: { [id]: seen } } } } };
      return F.playsAgainst(s, rival, map).find((p) => p.play.id === id)!.reasons.find((r) => r.of === 'FRESH')!.pp;
    };
    expect(fresh(0)).toBeGreaterThan(1);
    expect(Math.abs(fresh(0.7))).toBeLessThan(0.1);
    expect(fresh(9)).toBeLessThan(-1);
  });
});
