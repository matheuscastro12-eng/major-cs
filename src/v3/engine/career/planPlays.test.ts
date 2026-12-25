// O plano contra o favorito e as jogadas no mesmo jogo: cada ficha conta uma vez, cada round joga uma coisa, e o dia que o
// plano reservou é dele. No fim, o save que tinha uma partida aberta antes de existir jogada.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { playById } from '../../data/plays.ts';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, MapMeta, PrepCard } from '../../types.ts';
import { tickLiveMatch } from '../liveMatch.ts';
import { playName } from '../plays.ts';
import { readOpening } from '../roundRead.ts';
import { strengthParts } from './chance.ts';
import { career, quiet } from './depth/testKit.ts';
import * as F from './fmCareer.ts';
import { bookShare } from './prepCards.ts';
import { matchPrep } from './upset.ts';

/** A primeira semana em que um clube entra como azarão, com o adversário estudado. O clube sai da força, nunca do nome. */
const base = ((): F.FmCareerState => {
  for (const { id } of [...REAL_CLUBS].sort((a, b) => b.vrsRank - a.vrsRank)) {
    const s = quiet(career(id));
    if (F.upsetView(s)) return F.studyRival(s);
  }
  throw new Error('Nenhum clube estreia como azarão.');
})();
const map = base.selectedMapId;
const rival = F.getNextFmOpponent(base)!;
const book = F.getMapPlaybook(base, map).plays;
const blocks = (s: F.FmCareerState) => F.getWeeklySchedule(s).blocks;
const kickOff = (s: F.FmCareerState): LiveMatchState => F.startFmCareerMatch(s).liveMatch!;

function finish(m: LiveMatchState, each: (m: LiveMatchState) => void = () => {}): LiveMatchState {
  const meta = JSON.parse(readFileSync(`public/maps3d/${m.mapId}_meta.json`, 'utf8')) as MapMeta;
  for (let i = 0; i < 20_000 && !m.finished; i++) {
    each(m);
    m = tickLiveMatch(m, 0.5, meta);
  }
  return m;
}
/** A partida no começo de cada round. */
function openings(m: LiveMatchState): LiveMatchState[] {
  const list: LiveMatchState[] = [];
  finish(m, (x) => { if (x.round !== list.at(-1)?.round) list.push(x); });
  return list;
}

describe('na conta', () => {
  it.each(F.UPSET_PATHS)('%s: o plano entra uma vez, cada jogada entra uma vez, e a partida joga as mesmas fichas', (path) => {
    const s = F.completeFmVeto(F.chooseUpset(base, path)), free = { ...s, upsetPlan: null };
    const m = kickOff(s);
    expect(m.prep).toEqual(matchPrep(s, rival, m.mapId, m.plan!.hit));
    expect(new Set(m.prep!.map((c) => c.id)).size).toBe(m.prep!.length);
    expect(m.prep!.filter((c) => c.source === 'PLAN')).toHaveLength(1);
    expect(m.prep!.flatMap((c) => c.play ?? [])).toEqual(m.board!.plays!.map((p) => p.id));

    const [planned, usual] = [strengthParts(s, rival, m.mapId, true), strengthParts(free, rival, m.mapId, true)];
    expect(planned.PLAN).not.toBe(0);
    expect(usual.PLAN).toBe(0);
    // Marcar o craque e levar para casa não mexem em nenhuma outra ficha.
    if (path === 'STAR' || path === 'HOME') expect(planned.PREP).toBeCloseTo(usual.PREP, 6);
    // Onde o plano troca o que o time chama, as jogadas saem em menos rounds.
    const calls = (x: F.FmCareerState) => F.playsAgainst(x, rival, m.mapId).reduce((sum, p) => sum + p.calls, 0);
    expect(calls(s)).toBeCloseTo(calls(free) * bookShare(s, rival.id), 6);
    expect(bookShare(s, rival.id)).toBe(path === 'CHAOS' ? 0.25 : 1);
  });
});

describe('no round', () => {
  it.each(F.UPSET_PATHS)('%s: com compra o time joga uma coisa só, e a abertura diz qual', (path) => {
    let [plays, moves] = [0, 0];
    for (const m of openings(kickOff(F.completeFmVeto(F.chooseUpset(base, path))))) {
      const move = m.plan!.move ?? null, play = m.play ? playById(m.play.id)! : null, buy = m.roundBuy![m.userSide];
      const apart = path === 'CHAOS' || path === 'HIDDEN';
      expect([m.round, !!play]).toEqual([m.round, buy !== 'pistol' && buy !== 'eco' && !(apart && move)]);
      // A jogada da casa é a do livro. A que pune um costume só aparece quando vai para o bomb dele.
      if (play && move) expect([m.round, move.site ?? null]).toEqual([m.round, play.site]);
      if (play) expect(new Set(Object.values(m.play!.men)).size).toBe(5);
      if (play || move) expect(readOpening(m).plan!.key).toBe(play ? playName(play.id) : `read.move.${move!.kind}`);
      plays += Number(!!play);
      moves += Number(!!move);
    }
    expect(plays).toBeGreaterThan(0);
    if (path !== 'STAR' && path !== 'VICE') expect(moves).toBeGreaterThan(0);
  });
});

describe('na semana', () => {
  const weeks = [base, F.setTrainingFocus(base, 'RETAKE')];

  it.each(F.UPSET_PATHS)('%s: semana pronta, assistente e jogada marcada não tiram nenhum ensaio do plano', (path) => {
    for (const start of weeks) {
      const s = F.chooseUpset(start, path), { need } = F.planWeek(s)!;
      const planned = (n: F.FmCareerState) => F.planWeek(n)!.days.length;
      expect(planned(s)).toBe(need);
      for (const focus of ['MAPA', 'UTILITARIO', 'RETAKE', 'MIRA', 'ANTI_ECO', 'DESCANSO'] as const) {
        const next = F.setTrainingFocus(s, focus);
        expect([focus, planned(next), F.trainingFocus(next)]).toEqual([focus, need, focus]);
        expect(blocks(F.setTrainingFocus(next, focus))).toEqual(blocks(next));
        // Desistir do plano entrega a semana pronta inteira.
        expect(blocks(F.dropUpset(next))).toEqual(blocks(F.setTrainingFocus(start, focus)));
      }
      const auto = F.withAssistant(s, map);
      expect([planned(auto), F.isWithAssistant(auto, map)]).toEqual([need, true]);
      let full = s;
      for (const id of book.TR) for (let to = F.bestDay(full, id); to; to = F.bestDay(full, id)) full = to.next;
      expect(planned(full)).toBe(need);
      expect(blocks(full).some((b) => b.playId)).toBe(true);
    }
  });

  it('a jogada no utilitário do plano ensaia os dois; em outro dia dele custa um ensaio, e tirar a jogada devolve', () => {
    for (const start of weeks) for (const path of ['CHAOS', 'HOME'] as const) {
      const s = F.chooseUpset(start, path);
      const { days, need } = F.planWeek(s)!;
      for (const { day, kind } of days) for (const id of book.TR) {
        const next = F.bookPlay(s, id, day as F.FmWorkday);
        expect(F.playDays(next, id)).toContain(day);
        expect([path, kind, F.planWeek(next)!.days.length]).toEqual([path, kind, kind === 'UTILITARIO' ? need : need - 1]);
        const back = F.unbookPlay(next, id);
        expect(F.playDays(back, id)).toEqual([]);
        expect(F.planWeek(back)!.days).toEqual(days);
      }
    }
  });

  it('a jogada marcada antes do plano fica no dia dela, a de outro mapa dá lugar ao mapa da casa, e desistir devolve a agenda', () => {
    const away: MapId = map === 'de_nuke' ? 'de_mirage' : 'de_nuke';
    for (const start of weeks) for (const id of [book.TR[0], F.getMapPlaybook(start, away).plays.TR[0]]) {
      const mine = F.bookPlay(start, id, blocks(start).findIndex((b) => b.kind === 'UTILITARIO') as F.FmWorkday), booked = F.playDays(mine, id);
      expect(booked.length).toBeGreaterThan(0);
      for (const path of F.UPSET_PATHS) {
        const s = F.chooseUpset(mine, path), { mapId = map } = F.planWeek(s)!;
        expect([path, F.planWeek(s)!.days.length]).toEqual([path, F.planWeek(s)!.need]);
        expect([path, F.playDays(s, id)]).toEqual([path, path === 'HOME' && playById(id)!.mapId !== mapId ? [] : booked]);
        expect([path, blocks(F.dropUpset(s))]).toEqual([path, blocks(mine)]);
      }
    }
  });
});

describe('save de antes das jogadas, com a partida aberta', () => {
  it('abre, joga até o fim sem jogada nenhuma e fecha o resultado', () => {
    const live = F.startFmCareerMatch(F.completeFmVeto(base)), m = live.liveMatch!;
    const five = F.orderedStarters(live).map((p) => p.id), { ct, tr } = MAP_UNIT_POSITIONS[m.mapId];
    const spots = { CT: Object.fromEntries(five.map((id, i) => [id, ct[i]])), TR: Object.fromEntries(five.map((id, i) => [id, tr[i]])) };
    const { ctAnchors, pistol, antiEco } = F.getMapPlaybook(live, m.mapId);
    // O preparo de antes: uma ficha por lado no lugar de uma por jogada.
    const sides = (['TR', 'CT'] as const).map((side): PrepCard => ({ id: `book-${side.toLowerCase()}`, source: 'BOOK', when: side, pp: 1.5, label: side === 'TR' ? 'Execução ensaiada' : 'Retomada ensaiada' }));
    const old = JSON.parse(JSON.stringify({
      ...live,
      tactics: { byMap: { [m.mapId]: { CT: { pace: 'PADRAO', assignments: spots.CT } } } },
      depth: { ...F.getDepth(live), playbooks: { [m.mapId]: { mapId: m.mapId, ctSetup: 'RETAKE_HEAVY', trSetup: 'FAST_EXEC', ctAnchors, pistol, antiEco, familiarity: 64 } } },
      // O que não existia some ao passar por JSON.
      liveMatch: { ...m, play: undefined, plan: undefined, nerves: undefined, odds: undefined, underdog: undefined, prep: [...m.prep!.filter((c) => !c.play), ...sides], board: { spots, ctSetup: 'RETAKE_HEAVY', trSetup: 'FAST_EXEC', anchors: ctAnchors } },
    })) as F.FmCareerState;

    const now = F.migrateFmCareer(old);
    expect(now.liveMatch).toEqual(old.liveMatch);
    // O livro já é o novo, e vale do próximo mapa em diante.
    expect(F.getMapPlaybook(now, m.mapId).plays.TR.length).toBeGreaterThan(0);
    let rounds = 0;
    const end = finish(now.liveMatch!, (x) => {
      expect(x.play ?? null).toBeNull();
      rounds = x.round;
    });
    expect(end.finished).toBe(true);
    expect(rounds).toBeGreaterThan(12);
    const done = F.finishFmCareerMatch(now, end);
    expect(done.liveMatch).toBeNull();
    const { scoreUser, scoreOpponent, prep } = done.matchHistory[0] ?? done.series!.maps[0];
    expect(scoreUser + scoreOpponent).toBe(end.roundLog.length);
    // As fichas de antes valeram nos rounds do lado delas.
    expect(prep!.filter((c) => c.id.startsWith('book-')).reduce((sum, c) => sum + c.total, 0)).toBe(end.roundLog.length);
  });
});
