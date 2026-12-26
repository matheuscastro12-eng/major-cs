import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAY_ROLES, playById, playsOf } from '../data/plays.ts';
import type { LiveMatchState, MapId, MapMeta, PlayRun, PrepCard } from '../types.ts';
import { benchCalls } from './calls.ts';
import { createCoach } from './coach.ts';
import { advanceReel, climaxAhead } from './highlightReel.ts';
import { applyCoachOrder, applyTacticalTimeout, createLiveMatchFromLineups, startNextRound, tickLiveMatch } from './liveMatch.ts';
import { heldPlay, nextPlays } from './nextPlay.ts';
import { addressOf } from './playMemory.ts';
import { prepViews } from './prep.ts';
import { parseSetup } from './tactics/demoPlaybooks.ts';

const line = (p: string) => PLAY_ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const WEIGHTS = [1, 1.8, 0.7, 1.4, 1.2];
/** Parado no intervalo do round 5, de TR, com cinco jogadas de cada lado no livro e dinheiro para rifle dos dois lados. */
function paused(seed: number, more: Partial<LiveMatchState> = {}, money = 16_000): LiveMatchState {
  const mapId: MapId = 'de_inferno';
  const plays = (['TR', 'CT'] as const).flatMap((side) => playsOf(mapId, side).slice(0, 5).map((p, i) => ({ id: p.id, mastery: 'DRILLED' as const, weight: WEIGHTS[i] })));
  const m = createLiveMatchFromLineups({
    id: `p${seed}`, mapId, seed, stageLabel: '', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1,
    opponent: { id: 'x', name: 'X', tag: 'X' } as never, board: { plays }, coach: createCoach('x'),
    prep: plays.map((p, i): PrepCard => ({ id: `play-${p.id}`, source: 'BOOK', when: 'PLAY', play: p.id, pp: 1 + i % 5, repeat: 0, label: p.id })),
  });
  return {
    ...m, roundPhase: 'ended', round: 5, scoreTR: 3, scoreCT: 2, userSide: 'TR', roundLog: [],
    units: m.units.map((u) => ({ ...u, side: u.id.startsWith('u') ? 'TR' : 'CT', money: u.id.startsWith('u') ? money : 16_000, alive: true, hp: 100 })), ...more,
  };
}
const pick = (m: LiveMatchState, play: string | null) => applyCoachOrder(m, { play });

describe('a próxima jogada, escolhida do banco', () => {
  it('mostra o livro inteiro, com o domínio de cada uma, e a média do IGL é a do sorteio dele', () => {
    const tr = playsOf('de_inferno', 'TR');
    const view = nextPlays(paused(1))!;
    expect(view).toMatchObject({ side: 'TR', shut: false, picked: null, record: [0, 0], last: null });
    expect(view.rows.map((r) => [r.id, r.mastery])).toEqual(tr.slice(0, 5).map((p) => [p.id, 'DRILLED']));
    const drawn = Array.from({ length: 400 }, (_, seed) => { const m = startNextRound(paused(seed)); return prepViews(m).find((v) => v.play === m.play!.id)!.pp; });
    expect(Math.abs(drawn.reduce((a, b) => a + b, 0) / drawn.length - view.igl)).toBeLessThan(0.25);
  });

  it('a escolhida sai no round seguinte, uma vez só, e conta como chamada do banco; voltar ao IGL devolve o sorteio dele', () => {
    const m = paused(2), [, , { id }] = nextPlays(m)!.rows, asked = pick(m, id);
    expect(nextPlays(asked)!.picked).toBe(id);
    const live = startNextRound(asked);
    expect(live.play).toMatchObject({ id, picked: true });
    expect(live.coach!.play).toBeNull();
    expect([benchCalls(asked), benchCalls(live)]).toEqual([0, 1]);
    const [back, same] = [startNextRound(pick(asked, null)), startNextRound(m)];
    expect([back.play, back.rngState, benchCalls(back)]).toEqual([same.play, same.rngState, 0]);
  });

  it('na eco a escolha espera o round de armas, no pistol não há o que escolher, e na troca de lado ela some', () => {
    const [{ id }] = nextPlays(paused(3))!.rows;
    const eco = startNextRound(pick(paused(3, {}, 900), id));
    expect([eco.roundBuy!.TR, eco.play, eco.coach!.play]).toEqual(['eco', null, id]);
    expect([heldPlay(eco), heldPlay(startNextRound(pick(paused(3), id)))]).toEqual([id, null]);
    const half = pick(paused(3, { round: 12, scoreTR: 7, scoreCT: 5 }), id);
    expect(nextPlays(half)).toMatchObject({ side: 'CT', shut: true, picked: null });
    expect(startNextRound(half).coach!.play).toBeNull();
  });

  it('com o plano de uma pausa valendo, a escolhida entra no lugar dele num round só; plano pedido depois dela vence', () => {
    const m = applyTacticalTimeout(paused(7), 'inferno-exec-b'), [{ id }] = nextPlays(m)!.rows;
    expect(nextPlays(m)).toMatchObject({ board: m.activeCalloutLabel, igl: m.tacticalBonus });
    const board = (x: LiveMatchState) => prepViews(x).some((v) => v.id === 'board');
    const live = startNextRound(pick(m, id));
    expect([live.play?.id, live.play?.picked, board(live)]).toEqual([id, true, false]);
    const after = startNextRound({ ...live, roundPhase: 'ended', units: live.units.map((u) => ({ ...u, money: 16_000 })) });
    expect([after.play, after.roundPlanId, board(after)]).toEqual([null, 'inferno-exec-b', true]);
    expect(applyTacticalTimeout(pick(paused(7), id), 'inferno-exec-b').coach!.play).toBeNull();
  });

  it('o bloco conta o costume que mudou, e na troca de lado ele não vale mais', () => {
    const { id } = playsOf('de_inferno', 'TR').find((p) => addressOf(p) === 'A')!;
    const roundLog = [4, 5].map((round) => ({ round, winner: 'USER', winnerSide: 'TR', reason: 'ELIMINACAO', facts: { side: 'TR', site: 'A', planted: false, fallen: 0, avenged: 0, play: id } })) as LiveMatchState['roundLog'];
    expect(nextPlays(paused(3))!.news).toBeNull();
    expect(nextPlays(paused(3, { roundLog }))!.news).toEqual({ key: 'live.nextPlay.news.next', params: { site: 'A' } });
    expect(nextPlays(paused(3, { round: 12, scoreTR: 7, scoreCT: 5, roundLog }))!.news).toBeNull();
  });

  it('os pontos do bloco são os que entram no round, com a ficha do bomb que a jogada acende', () => {
    const m = paused(4);
    for (const { id, pp } of nextPlays(m)!.rows) expect(prepViews(startNextRound(pick(m, id))).find((v) => v.play === id)!.pp, id).toBe(pp);
    const answer: PrepCard = { id: 'answer', source: 'STUDY', when: 'HIT_A', pp: 4.5, label: 'x' };
    const lit = nextPlays({ ...m, prep: [...m.prep!, answer] })!.rows;
    nextPlays(m)!.rows.forEach(({ id, pp }, i) => {
      const { site, kind } = playById(id)!;
      expect(lit[i].pp - pp, id).toBeCloseTo(site === 'A' && kind !== 'DEFAULT' ? 4.5 : 0, 5);
    });
  });

  it('a chance de eles encherem o bomb é a do sorteio da defesa, e só quem estudou o rival a vê', () => {
    const rivalLean = { attackA: 0.5, light: 'A' as const, force: 0, rush: 0 };
    const facts = (more: Partial<LiveMatchState>) => nextPlays(paused(5, { rivalLean, ...more }))!.rows.map((r) => r.fact);
    expect(facts({}).some((f) => f.key === 'live.nextPlay.men')).toBe(false);
    const told = facts({ antiStratBonus: 1 }).filter((f) => f.key === 'live.nextPlay.men');
    expect(told.length).toBeGreaterThan(0);
    const setups = Array.from({ length: 600 }, (_, seed) => parseSetup(startNextRound(paused(seed, { rivalLean })).ctSetupLabel!));
    for (const { params } of told) {
      const { men, site, pct } = params as { men: number; site: 'A' | 'B'; pct: number };
      expect(Math.abs((100 * setups.filter((c) => c[site] >= men).length) / setups.length - pct), site).toBeLessThan(6);
    }
  });

  it('escolher no intervalo não apaga o lance do round que acabou: o replay dele ainda vem', () => {
    const meta: MapMeta = JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8'));
    let m: LiveMatchState = {
      ...createLiveMatchFromLineups({ id: 'u', mapId: 'de_mirage', seed: 4242, stageLabel: '', userMorale: 70, user: line('u'), rival: line('r'), opponent: { id: 'x', name: 'X', tag: 'X' } as never }), paused: false,
    };
    let seen = null;
    for (let n = 0; n < 20_000 && !m.finished && !seen; n++) {
      m = advanceReel(m, 1, (x, sec) => tickLiveMatch(x, sec / x.speed, meta));
      seen = m.roundPhase === 'ended' ? climaxAhead(m) : null;
    }
    expect(seen).not.toBeNull();
    expect(climaxAhead(pick({ ...m, coach: createCoach('x') }, null))).toEqual(seen);
  }, 60_000);

  it('o motivo contra este rival vem da semana, até a jogada se repetir', () => {
    const m = paused(8), [{ id }] = nextPlays(m)!.rows;
    const known = { ...m, prep: m.prep!.map((c) => (c.play === id ? { ...c, edge: { of: 'HABIT' as const, habit: 'ROTACIONA_CEDO' as const, pp: 3 } } : c)) };
    const factIn = (x: LiveMatchState) => nextPlays(x)!.rows[0].fact;
    expect(factIn(known)).toEqual({ tone: 'good', key: 'plays.vs.habit.ROTACIONA_CEDO' });
    const round = (n: number) => ({ round: n, winner: 'USER', winnerSide: 'TR', reason: 'ELIMINACAO', facts: { side: 'TR', site: 'A', planted: false, fallen: 0, avenged: 0, play: id } }) as LiveMatchState['roundLog'][number];
    expect(factIn({ ...known, roundLog: [round(1), round(2)] }).key).not.toBe('plays.vs.habit.ROTACIONA_CEDO');
  });

  it('de CT, só o reforço tem bomb para eles evitarem: as outras não dizem isso sem ninguém ter visto nada', () => {
    const rows = nextPlays(paused(3, { round: 13, userSide: 'CT' }))!.rows;
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.map((r) => r.fact.key)).not.toContain('live.nextPlay.avoided');
  });

  it('o fim do round diz se a jogada funcionou e o motivo', () => {
    const { id } = playsOf('de_inferno', 'TR')[1];
    const last = (winner: 'USER' | 'OPPONENT', run?: PlayRun, more = {}) => nextPlays(paused(9, { roundLog: [{ round: 5, winner, winnerSide: 'TR', reason: 'ELIMINACAO', facts: { side: 'TR', site: 'A', planted: false, fallen: 0, avenged: 0, play: id, picked: true, ...(run && { run }), ...more } }] as LiveMatchState['roundLog'] }))!.last!;
    const raw: PlayRun = { mastery: 'RAW', asked: 4, out: 1, late: 5 }, sharp: PlayRun = { mastery: 'SHARP', asked: 4, out: 4, late: 0 };
    expect(last('OPPONENT', raw)).toMatchObject({ id, picked: true, won: false, tone: 'bad', head: { key: 'live.run.failed' }, lines: [{ key: 'live.run.nades', params: { out: 1, asked: 4 } }, { key: 'live.run.late', params: { sec: 5 } }] });
    expect(last('USER', raw).head.key).toBe('live.run.rough');
    expect(last('USER', sharp)).toMatchObject({ tone: 'good', head: { key: 'live.run.worked' }, lines: [{ key: 'live.run.nades' }, { key: 'live.run.together' }] });
    expect(last('OPPONENT', sharp).head.key).toBe('live.run.clean');
    expect(last('OPPONENT', sharp, { waited: { site: 'A', men: 3 } }).lines[0]).toEqual({ key: 'live.run.waited', params: { site: 'A', men: 3 } });
    // Gente a mais no outro bomb não explica nada.
    expect(last('OPPONENT', sharp, { waited: { site: 'B', men: 3 } }).lines[0].key).toBe('live.run.nades');
    expect(last('USER', { mastery: 'RAW', asked: 0, out: 0 }).head.key).toBe('live.run.none');
    expect(last('USER', { mastery: 'RAW', asked: 0, out: 0, dropped: true }).head.key).toBe('live.run.dropped');
  });

  it('sem técnico, no meio do round ou na correria o bloco não aparece', () => {
    const m = paused(6);
    expect(nextPlays({ ...m, coach: undefined })).toBeNull();
    expect(nextPlays(startNextRound(m))).toBeNull();
    expect(nextPlays({ ...m, plan: { path: 'CHAOS' } as never })).toBeNull();
  });
});
