// A semana que ensaia o livro, a ficha de cada jogada e o botão que devolve tudo ao assistente.
import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../../data/maps.ts';
import { playById, playsOf } from '../../data/plays.ts';
import { career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';

const open = quiet(F.completeFmVeto(career()));
const map = open.selectedMapId;
const book = (s: F.FmCareerState) => F.getMapPlaybook(s, map);
const level = (s: F.FmCareerState, id: string) => Math.round(F.levelOf(book(s), id));

describe('treinar uma jogada', () => {
  it('cai no próximo dia livre, enche a semana e não passa por cima do que a pessoa marcou', () => {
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
