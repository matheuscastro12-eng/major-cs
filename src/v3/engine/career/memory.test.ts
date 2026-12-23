import { describe, expect, it } from 'vitest';
import { getActiveTournamentForWeek } from '../../data/tournaments.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { career, patch, playWeek, setPlayers } from './depth/testKit.ts';

const press = (s: FmCareerState) => F.getDepth(s).press[0];
const provoke = (s: FmCareerState) => F.answerPressConference(s, press(s).id, 'TRASH_TALK');

describe('o que se diz na coletiva volta', () => {
  /** Antes do jogo o técnico provoca o adversário da semana. */
  const said = () => {
    const s = patch(career(), { clubRivalries: {} });
    const opponent = F.getNextFmOpponent(s)!;
    const hot = F.shiftRivalry(s, opponent.id, 60, 'teste');
    return provoke(F.sendPreMatchPress(hot, getActiveTournamentForWeek(hot), opponent));
  };

  it('vencer dá razão à frase; perder cobra, e só uma vez', () => {
    const s = said();
    expect(press(s).answeredTone).toBe('TRASH_TALK');
    const [won, lost] = [playWeek(s, true), playWeek(s, false)];
    expect(press(won).recall).toMatchObject({ kept: true, fans: 3, board: 1 });
    expect(press(lost).recall).toMatchObject({ kept: false, fans: -4, board: -2 });
    expect(press(lost).question).toContain(press(lost).recall!.label);
    expect(F.getDepth(lost).press.filter((p) => p.settled)).toHaveLength(1);
  });

  it('quem não provocou não é cobrado', () => {
    expect(press(playWeek(career(), false)).recall).toBeUndefined();
  });
});

describe('uma resposta ensaiada por vez', () => {
  it('a do mapa de calor e a do vício tomam o lugar uma da outra', () => {
    const s = F.studyRival(career());
    const [vice] = F.getRevealedVices(s, 'ADVERSARIO');
    const option = F.openDemoReview(s).demoReview!.options[0];
    const read = F.selectAntiStrat(F.openDemoReview(s), option.id);
    const countered = F.prepareCounter(read, vice.id);
    expect([countered.demoReview!.selectedAntiStratId, countered.demoRoom.activeCounterId]).toEqual([null, vice.id]);
    const back = F.selectAntiStrat(countered, option.id);
    expect([back.demoReview!.selectedAntiStratId, back.demoRoom.activeCounterId]).toEqual([option.id, null]);
  });
});

describe('a palavra dada a um jogador', () => {
  const calm = () => setPlayers(career(), () => ({ morale: 50 }));
  const player = (s: FmCareerState) => F.getUserClub(s).players[2];
  const tick = (s: FmCareerState, weeks: number) => Array.from({ length: weeks }).reduce<FmCareerState>((x) => {
    const e = F.evaluatePromisesWeekly(x);
    return { ...e, week: e.week + 1 };
  }, s);

  it('ele lembra antes do prazo, uma vez', () => {
    const s = calm();
    const made = F.makePlayerPromise(s, player(s).id, 'TREINO_INDIVIDUAL', 6);
    const letters = (x: FmCareerState) => x.inbox.filter((m) => m.subject === 'Lembra do que combinamos?');
    expect(letters(tick(made, 3))).toHaveLength(0);
    expect(letters(tick(made, 5))).toMatchObject([{ playerId: player(s).id, link: 'AGENDA' }]);
  });

  it('promessa quebrada tira metade da esperança da próxima e encarece a renovação', () => {
    const s = calm();
    const { id } = player(s);
    const broken = tick(F.makePlayerPromise(s, id, 'AUMENTO_SALARIAL', 2), 2);
    expect(F.brokenPromises(broken, id)).toBe(1);
    const lift = (x: FmCareerState) => player(F.makePlayerPromise(x, id, 'TITULAR_FIXO', 4)).morale - player(x).morale;
    const again = setPlayers(broken, () => ({ morale: 50 }));
    expect(lift(again)).toBe(Math.round(lift(s) / 2));
    expect(F.renewalAskK(player(s), 24, 1)).toBeGreaterThan(F.renewalAskK(player(s), 24));
  });
});
