import { describe, expect, it } from 'vitest';
import type { LiveMatchState, MapMeta } from '../types.ts';
import { createCoach } from './coach.ts';
import { skipAhead } from './fastForward.ts';
import type { SkipTarget } from './fastForward.ts';
import { advanceReel } from './highlightReel.ts';
import { answerCoachDecision, createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { clutchOffer, closeClutchOffer } from './minigames/matchMinigames.ts';

const metas = import.meta.glob<MapMeta>('/public/maps3d/de_mirage_meta.json', { eager: true, import: 'default' });
const meta = Object.values(metas)[0];
const lineup = (side: string) => (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((role, i) => ({ id: `${side}${i}`, nick: `${side}${i}`, role, skill: 82 }));
const start = (seed: number, coach = true) => createLiveMatchFromLineups({
  id: `pulo-${seed}`, mapId: 'de_mirage', seed, stageLabel: 'teste', userMorale: 70, user: lineup('u'), rival: lineup('r'),
  opponent: { id: 'x', name: 'X', tag: 'X' } as LiveMatchState['opponent'], ...(coach && { coach: createCoach('x') }),
});
const tick = (m: LiveMatchState, sec: number) => tickLiveMatch(m, sec / m.speed, meta);
const assistant = (m: LiveMatchState) => (clutchOffer(m) ? closeClutchOffer(m) : m);
const skip = (m: LiveMatchState, target: SkipTarget, budget = Infinity, settle: (m: LiveMatchState) => LiveMatchState | null = assistant) => {
  const from = m.round;
  let calls = 0;
  for (;;) {
    const r = skipAhead(m, target, from, tick, budget, settle);
    calls++;
    m = r.match;
    if (r.status !== 'MORE') return { ...r, calls };
  }
};

describe('pular', () => {
  it('pular o round para no começo do próximo', () => {
    const { match, status } = skip(start(1), 'ROUND');
    expect(status).toBe('DONE');
    expect(match).toMatchObject({ round: 2, roundPhase: 'setup' });
    expect(match.roundLog).toHaveLength(1);
  });

  it('simular o resto chega ao fim com um vencedor, e aos pedaços dá o mesmo placar', () => {
    const whole = skip(start(2), 'END').match;
    expect(whole.finished).toBe(true);
    const sliced = skip(start(2), 'END', 0);
    expect(sliced.calls).toBeGreaterThan(100);
    expect([sliced.match.scoreTR, sliced.match.scoreCT, sliced.match.rngState]).toEqual([whole.scoreTR, whole.scoreCT, whole.rngState]);
  });

  it('quem pula vê o mesmo resultado de quem assiste aos melhores momentos', () => {
    let watched = start(3, false);
    while (watched.round === 1) watched = advanceReel(watched, 5, tick);
    const { match } = skip(start(3, false), 'ROUND', Infinity, (m) => m);
    expect([match.scoreTR, match.scoreCT, match.units.map((u) => u.kills)]).toEqual([watched.scoreTR, watched.scoreCT, watched.units.map((u) => u.kills)]);
  });

  it('despausa sozinho e respeita a velocidade 4x sem mudar o resultado', () => {
    const base = start(4);
    const fast = skip({ ...base, paused: true, speed: 4 }, 'ROUND').match;
    expect(fast.paused).toBe(false);
    expect(fast.rngState).toBe(skip(base, 'ROUND').match.rngState);
  });

  it('para na decisão que é da pessoa e segue depois da resposta', () => {
    const mine = (m: LiveMatchState) => (m.coach?.pending ? null : assistant(m));
    const asked = skip(start(5), 'END', Infinity, mine);
    expect(asked.status).toBe('ASK');
    expect(asked.match.coach!.pending).not.toBeNull();
    const kind = asked.match.coach!.pending!.kind;
    const answered = answerCoachDecision(asked.match, kind === 'PISTOL_PERDIDO' ? 'GUARDAR' : kind === 'SEQUENCIA' ? 'ESFRIAR' : 'CONTROLE');
    expect(answered.coach!.pending).toBeNull();
    expect(skipAhead(answered, 'ROUND', answered.round, tick, Infinity, assistant).status).toBe('DONE');
  });
});
