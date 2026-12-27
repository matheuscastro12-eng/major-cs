// A pergunta do round: quem não responde joga a mesma partida, e quem responde só recebe saída que vale.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, MapMeta, PlayerRole } from '../types.ts';
import { DRILL_KEYS } from './callBook.ts';
import { heedOf } from './callObey.ts';
import { openCall } from './calls.ts';
import { Ground } from './cs/ground.ts';
import type { Stage } from './cs/state.ts';
import { EngineWorld } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import { skipAhead } from './fastForward.ts';
import { advanceReel, skippedSeconds } from './highlightReel.ts';
import { advanceAhead } from './lookAhead.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from './liveMatch.ts';
import { answerMoment, askOpen, MAX_MOMENTS, MOMENT_SECONDS, momentOf, momentResults, openMoment, optionReady, readOption } from './roundDecision.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const start = (seed: number, level = 55): LiveMatchState =>
  createLiveMatchFromLineups({ id: `d${seed}`, mapId: 'de_mirage', seed, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1, board: { drills: Object.fromEntries(DRILL_KEYS.map((k) => [k, level])) } } as never);
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file('de_mirage_engine.bin')))), trianglesOf(file('de_mirage.bin')));
const meta: MapMeta = { ...(JSON.parse(readFileSync('public/maps3d/de_mirage_meta.json', 'utf8')) as MapMeta), stage: { world, ground: new Ground(world, 'de_mirage') } as Stage };
const tick = (m: LiveMatchState, sec: number) => tickLiveMatch(m, sec / m.speed, meta);
const stop = (m: LiveMatchState) => !!momentOf(m);
const ROUNDS = 5;
/** Tudo o que decide a partida, sem a pergunta. */
const bare = (m: LiveMatchState) => JSON.stringify({ ...m, asks: undefined });

/** Joga até o começo do round seguinte ao pedido, e guarda cada instante em que o jogo perguntou. */
function watch(step: (m: LiveMatchState) => LiveMatchState): { end: LiveMatchState; open: LiveMatchState[] } {
  let m = start(3);
  const open: LiveMatchState[] = [];
  for (let k = 0; m.round <= ROUNDS; k++) {
    if (k > 20_000) throw new Error('a partida travou');
    m = step(m);
    if (askOpen(m) && open.at(-1)?.round !== m.round) open.push(m);
  }
  return { end: m, open };
}
const plain = watch((m) => tick(m, 0.1));
const reel = watch((m) => openMoment(advanceReel(m, 1, tick, stop)));

describe('sem resposta, a partida é a mesma', () => {
  it('nos melhores momentos', () => {
    expect(reel.open.length).toBeGreaterThan(0);
    expect(plain.end.asks).toBeUndefined();
    expect(bare(reel.end)).toBe(bare(plain.end));
  });
  it('no mapa inteiro, e deixando com o IGL', () => {
    const whole = watch((m) => { const next = openMoment(advanceAhead(m, 1, tick, stop)); return askOpen(next) ? answerMoment(next, null) : next; });
    expect(whole.end.asks!.every((a) => a.pick === null)).toBe(true);
    expect(bare(whole.end)).toBe(bare(plain.end));
  });
  it('pulando os rounds, sem parar para perguntar', () => {
    let m = start(3);
    for (let round = 1; round <= ROUNDS; round++) {
      const r = skipAhead(m, 'ROUND', round, tick, Infinity, (x) => x);
      expect(r.status).toBe('DONE');
      m = r.match;
    }
    expect(m.asks).toBeUndefined();
    expect(bare(m)).toBe(bare(plain.end));
  });
});

describe('a pergunta', () => {
  it('vem no máximo uma por round, nunca em rounds seguidos, com saídas que o painel aceitaria', () => {
    const { asks } = reel.end;
    for (const [i, a] of asks!.entries()) if (i) expect(a.round - asks![i - 1].round).toBeGreaterThan(1);
    for (const m of reel.open) {
      const { options } = askOpen(m)!;
      expect(options).toHaveLength(2);
      for (const [i, o] of options.entries()) {
        const next = answerMoment(m, i), call = openCall(next, next.userSide)!;
        expect(optionReady(m, o)).toBe(true);
        expect([call.call, next.asks!.at(-1)!.callId, next.asks!.at(-1)!.pick]).toEqual([o.call, call.id, i]);
        expect(askOpen(next)).toBeNull();
        expect(readOption(m, o).sec).toBeGreaterThanOrEqual(0);
      }
    }
  });
  it('fica na tela sem pular nada, e fecha sozinha', () => {
    const [m] = reel.open;
    let now = m, jumped = 0;
    for (let k = 0; k < 200 && askOpen(now); k++) { const next = advanceReel(now, 1, tick, stop); jumped = Math.max(jumped, skippedSeconds(now, next)); now = next; }
    expect(askOpen(now)).toBeNull();
    expect(jumped).toBeLessThan(0.2);
    expect(now.roundPhase === 'ended' || now.roundElapsedSec - m.roundElapsedSec >= MOMENT_SECONDS - 0.2).toBe(true);
    expect(answerMoment(now, 0)).toBe(now);
  });
  it('a mesma entrada abre sempre o mesmo objeto, e não pergunta de novo', () => {
    let m = start(3);
    while (!momentOf(m)) m = tick(m, 0.1);
    expect(openMoment(m)).toBe(openMoment(m));
    expect(momentOf(openMoment(m))).toBeNull();
    // Contra gente, na carreira de jogador, e com o mapa já cheio de perguntas, ela não vem.
    expect(momentOf({ ...m, tape: {} as never })).toBeNull();
    expect(momentOf({ ...m, solo: {} as never })).toBeNull();
    expect(momentOf({ ...m, round: 24, asks: Array.from({ length: MAX_MOMENTS }, (_, i) => ({ round: i + 1, at: 0, until: 1, kind: 'SEEN' as const, options: [], us: 5, them: 5 })) })).toBeNull();
  });
  it('a escolha fecha com o resultado do round, para a linha e para o relatório', () => {
    let m = answerMoment(reel.open[0], 0);
    expect(momentResults(m)).toEqual([]);
    while (m.roundPhase !== 'ended') m = tick(m, 0.1);
    const [r] = momentResults(m), log = m.roundLog.at(-1)!;
    expect(r.won).toBe(log.winner === 'USER');
    expect(r.option).toEqual(r.ask.options[0]);
  });
});

it('quem não treinou a chamada demora mais e deixa mais gente em dúvida, e a tela sabe antes', () => {
  const [raw, ready] = [start(1, 0), start(1, 100)].map((m) => heedOf(m, m.userSide, 'EXECUTAR'));
  expect(raw.sec).toBeGreaterThan(ready.sec);
  expect(raw.doubt.length).toBeGreaterThan(ready.doubt.length);
});
