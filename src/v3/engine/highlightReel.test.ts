// Melhores momentos: mesmo resultado da partida inteira, com menos tempo de tela.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, MapMeta, PlayerRole } from '../types.ts';
import { advanceReel, nextRecording, prepareReel, REEL_STEP, skippedSeconds } from './highlightReel.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const meta: MapMeta = JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8'));
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 82 }));
const match = (seed: number): LiveMatchState => ({
  ...createLiveMatchFromLineups({
    id: 'u', mapId: 'de_mirage', seed, opponent: { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'],
    stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'),
  }),
  paused: false,
});
const sim = (m: LiveMatchState, sec: number) => tickLiveMatch(m, sec / m.speed, meta);

/** Vê a partida pelo rolo, `ticks` passos por quadro. */
function watch(seed: number, ticks: number) {
  let m = match(seed);
  let frames = 0;
  let skipped = 0;
  const kills: string[] = [];
  while (!m.finished && frames < 60_000) {
    const next = advanceReel(m, ticks, sim);
    expect(next).not.toBe(m);
    skipped += skippedSeconds(m, next) > 1 ? 1 : 0;
    if (next.round === m.round && next.roundKills.length > m.roundKills.length) kills.push(`${next.round}:${next.roundKills.length}`);
    m = next;
    frames++;
  }
  return { m, skipped, kills, seconds: frames * ticks * REEL_STEP };
}

describe('melhores momentos', () => {
  it('chega ao mesmo placar e às mesmas estatísticas da partida inteira, em menos da metade do tempo', () => {
    let full = match(4242);
    let steps = 0;
    while (!full.finished && steps < 60_000) { full = sim(full, REEL_STEP); steps++; }
    const reel = watch(4242, 1);
    expect([reel.m.scoreTR, reel.m.scoreCT, reel.m.round]).toEqual([full.scoreTR, full.scoreCT, full.round]);
    expect(reel.m.units.map((u) => [u.nick, u.kills, u.deaths])).toEqual(full.units.map((u) => [u.nick, u.kills, u.deaths]));
    expect(reel.m.rngState).toBe(full.rngState);
    expect(reel.seconds).toBeLessThan(steps * REEL_STEP * 0.5);
    expect(reel.skipped).toBeGreaterThan(full.round / 2);
    // Todo round deixa pelo menos um abate na tela.
    expect(new Set(reel.kills.map((k) => k.split(':')[0])).size).toBeGreaterThanOrEqual(full.round - 2);
  }, 60_000);

  it('o tamanho do quadro não muda o resultado', () => {
    const [a, b] = [watch(77, 1).m, watch(77, 4).m];
    expect([b.scoreTR, b.scoreCT, b.rngState]).toEqual([a.scoreTR, a.scoreCT, a.rngState]);
  }, 60_000);

  it('é pura: o mesmo estado de partida dá o mesmo próximo estado', () => {
    const m = match(5);
    expect(advanceReel(m, 3, sim)).toBe(advanceReel(m, 3, sim));
  });

  it('não passa do instante que espera o usuário', () => {
    const stop = (m: LiveMatchState) => m.roundElapsedSec >= 12;
    let m = match(9);
    for (let i = 0; i < 2000; i++) m = advanceReel(m, 5, sim, stop);
    expect(m.round).toBe(1);
    expect(m.roundElapsedSec).toBeGreaterThanOrEqual(12);
    expect(m.roundElapsedSec).toBeLessThan(12.5);
    expect(advanceReel(m, 5, sim, stop)).toBe(m);
  });

  it('gravado aos poucos, o rolo dá a mesma partida, estado por estado', () => {
    let [whole, sliced] = [match(31), match(31)];
    for (let frame = 0; frame < 6000 && !whole.finished; frame++) {
      // Um pedaço minúsculo por quadro: a gravação atravessa muitos quadros e às vezes não acaba antes da virada.
      prepareReel(nextRecording(sliced), sim, 0.05);
      [whole, sliced] = [advanceReel(whole, 2, sim), advanceReel(sliced, 2, sim)];
      expect([sliced.round, sliced.roundElapsedSec, sliced.rngState]).toEqual([whole.round, whole.roundElapsedSec, whole.rngState]);
    }
    expect(whole.finished).toBe(true);
    expect(sliced.units.map((u) => [u.kills, u.deaths])).toEqual(whole.units.map((u) => [u.kills, u.deaths]));
  }, 60_000);

  it('com o próximo rolo pronto, a virada de round não simula nada na hora', () => {
    let calls = 0;
    const counted = (m: LiveMatchState, sec: number) => { calls++; return sim(m, sec); };
    let m = match(12);
    const round = m.round;
    while (m.round === round) {
      // Termina de gravar o próximo round antes de chegar nele.
      while (!prepareReel(nextRecording(m), counted, 1));
      calls = 0;
      m = advanceReel(m, 1, counted);
      expect(calls).toBe(0);
    }
    expect(m.round).toBe(round + 1);
  }, 60_000);

  it('pausada ou encerrada, fica onde está', () => {
    const m = { ...match(1), paused: true };
    expect(advanceReel(m, 10, sim)).toBe(m);
  });
});
