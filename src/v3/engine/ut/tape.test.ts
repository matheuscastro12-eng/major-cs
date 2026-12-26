import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { LiveMatchState, MapMeta, PlayerRole } from '../../types.ts';
import { DemoLog, F_FLAGS, F_HP, F_X, F_Y, F_YAW, F_Z, FRAME, HIDDEN } from '../cs/demo.ts';
import type { DemoEvent } from '../cs/demo.ts';
import { Ground } from '../cs/ground.ts';
import type { Stage } from '../cs/state.ts';
import { EnginePlayback } from '../cs/playback.ts';
import { EngineWorld } from '../cs/world.ts';
import { trianglesOf, unpackWorld } from '../cs/worldFormat.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { PLAYERS, SAMPLE_TICKS, TapeReader, toBytes } from './tape.ts';
import type { TapePacket } from './tape.ts';
import { RoundTape, SeatTape } from './tapeWriter.ts';

const MAP = 'de_dust2';
const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const start = (seed: number) => createLiveMatchFromLineups({
  id: `t${seed}`, mapId: MAP, seed, opponent: { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'], stageLabel: 't', userMorale: 70,
  user: line('u'), rival: line('r'), startRound: 1,
});

let stage: Stage;
let base: MapMeta;
beforeAll(() => {
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file(`${MAP}_engine.bin`)))), trianglesOf(file(`${MAP}.bin`)));
  stage = { world, ground: new Ground(world, MAP), record: 1 };
  base = JSON.parse(readFileSync(`public/maps3d/${MAP}_meta.json`, 'utf8')) as MapMeta;
}, 60_000);

const at = (log: DemoLog, frame: number, i: number, field: number) => log.data[(frame * PLAYERS + i) * FRAME + field];
const sidesOf = (m: LiveMatchState) => m.units.map((u) => u.side);
const gunsOf = (m: LiveMatchState) => m.units.map((u) => u.weapon);
const flip = <T>(list: T[], seat: number) => (seat ? [...list.slice(5), ...list.slice(0, 5)] : list);

/** A partida como o servidor a roda e, ao lado, a mesma com o registro inteiro, para conferir. */
function* relay(seed: number, rounds: number) {
  const [served, whole] = [{ ...base, stage }, { ...base, stage: { ...stage, record: true } }];
  let [m, truth] = [start(seed), start(seed)];
  const tape = new RoundTape();
  const seats = [new SeatTape(0), new SeatTape(1)];
  while (m.round <= rounds && !m.finished) {
    m = tickLiveMatch(m, 0.4, served);
    truth = tickLiveMatch(truth, 0.4, whole);
    const slice = tape.take(m);
    if (slice) yield { m, truth, slice, seats, packets: seats.map((s) => s.cut(slice, m, stage)) };
  }
}
/** A mesma partida com o leitor de cada lado, que começa vazio. */
function* heard(seed: number, rounds: number) {
  const readers = [new TapeReader(), new TapeReader()];
  for (const step of relay(seed, rounds)) yield { ...step, readers };
}
/** Quem estava à vista, morto ou com o round decidido nos passos que o quadro `n` resume. */
function mayShow(truth: LiveMatchState, n: number, i: number): boolean {
  const log = truth.sim!.log!;
  for (let k = 0; k < SAMPLE_TICKS; k++) {
    const frame = n * SAMPLE_TICKS - 1 - k;
    if (frame >= 0 && (at(log, frame, i, F_HP) <= 0 || at(log, frame, i, F_FLAGS) & 64)) return true;
  }
  return false;
}

describe('o registro do round pela rede', () => {
  it('chega igual ao que a engine viveu, e só com quem o time vê', () => {
    const [errors, turns]: number[][] = [[], []];
    let [bytes, seconds, hidden, seen] = [0, 0, 0, 0];
    // O pior 1% de uma partida só vai de 2,6 a 3,6 cm conforme a semente: quem decide são três partidas juntas.
    for (const seed of [7, 8, 9]) for (const { m, truth, slice, packets, readers } of heard(seed, 3)) {
      const real = truth.sim!.log!;
      packets.forEach((packet, seat) => {
        const reader = readers[seat];
        bytes += JSON.stringify(packet).length;
        expect(reader.read(JSON.parse(JSON.stringify(packet)) as TapePacket, flip(sidesOf(m), seat), flip(gunsOf(m), seat))).toBe(true);
        const log = reader.log!;
        expect(reader.t).toBeCloseTo(m.sim!.t, 3);
        for (let f = Math.max(0, log.frames - 12); f < log.frames; f++) {
          const tick = Math.round(log.times[f] * 30);
          for (let p = 0; p < PLAYERS; p++) {
            const i = (p + seat * 5) % PLAYERS;
            const gone = (at(log, f, p, F_FLAGS) & HIDDEN) !== 0;
            if (p < 5) expect(gone).toBe(false);
            else if (gone) hidden++;
            else seen++;
            if (gone || (p >= 5 && !slice.over && !mayShow(truth, Math.ceil(tick / SAMPLE_TICKS), i))) continue;
            errors.push(Math.hypot(...[F_X, F_Y, F_Z].map((k) => at(log, f, p, k) - at(real, tick - 1, i, k))));
            const turn = Math.abs(at(log, f, p, F_YAW) - at(real, tick - 1, i, F_YAW));
            turns.push(Math.min(turn, 2 * Math.PI - turn));
          }
        }
      });
      seconds += 0.4;
    }
    const p = (list: number[], q: number) => list.sort((a, b) => a - b)[Math.floor(list.length * q)];
    expect(p(errors, 0.99)).toBeLessThan(0.035);
    expect(p(turns, 0.99)).toBeLessThan(0.16);
    // Escondido na maior parte do tempo, e mesmo assim aparece.
    expect(hidden).toBeGreaterThan(seen);
    expect(seen).toBeGreaterThan(500);
    // Um jogador recebe bem menos do que a transmissão de dez corpos pediria.
    expect(bytes / 2 / seconds).toBeLessThan(1800);
  }, 60_000);

  it('rival escondido não deixa rastro: nem no quadro, nem no tiro, nem na granada', () => {
    let [frames, shots, secret, wiped] = [0, 0, 0, 0];
    // Um time inteiro no chão com a C4 ainda contando é raro: uma partida só pode não ter nenhum.
    for (const seed of [3, 4, 5, 6, 7]) for (const { m, truth, slice, packets } of relay(seed, 8)) {
      if (slice.over) continue;
      const real = truth.sim!;
      packets.forEach((packet, seat) => {
        // Time inteiro no chão: quem assiste já não tem o que decidir, e vê o resto do round.
        if (!m.units.slice(seat * 5, seat * 5 + 5).some((u) => u.alive)) {
          expect(new DataView(toBytes(packet.data).buffer).getUint16(0, true)).toBe(0b1111111111);
          wiped++;
          return;
        }
        const bytes = toBytes(packet.data);
        const view = new DataView(bytes.buffer);
        for (let o = 0, n = packet.at; o < bytes.length; n++) {
          const [here, moved] = [view.getUint16(o, true), view.getUint16(o + 2, true)];
          o += 4;
          for (let p = 0; p < PLAYERS; p++) if ((moved >> p) & 1) o += 17;
          for (let p = 5; p < PLAYERS; p++) {
            frames++;
            if (((here | moved) >> p) & 1) expect(mayShow(truth, n, (p + seat * 5) % PLAYERS)).toBe(true);
          }
        }
        const events = (packet.events ?? []).map(([k, t, ...rest]) => ({ k, t, rest }));
        const own = (i: number) => i >= 0 && i < 5;
        for (const { k, t, rest } of events) {
          if (k !== 'shot') continue;
          const [by, , x, y, z, , , , , to] = rest as number[];
          if (own(by)) continue;
          shots++;
          // Dois podem atirar no mesmo passo: de quem ninguém vê, o tiro se acha por quem o levou.
          const shooter = real.log!.events.find((e): e is Extract<DemoEvent, { k: 'shot' }> => e.k === 'shot' && Math.abs(e.t - t) < 0.001 && (by < 0 ? e.to === (to + seat * 5) % PLAYERS : e.by === (by + seat * 5) % PLAYERS));
          const from = Math.hypot(shooter!.x - x, shooter!.y - y, shooter!.z - z);
          // De quem ninguém vê, o risco nasce perto de quem levou, e não na arma.
          if (by < 0) {
            expect(from).toBeCloseTo(Math.max(0, shooter!.d - 4), 1);
            secret++;
          } else expect(from).toBeLessThan(0.01);
        }
        // Granada do rival no ar, só depois de alguém do time a ver sair ou passar.
        const flying = new Set(events.filter((e) => e.k === 'arc').map((e) => e.rest[0]));
        for (const nade of real.nades) if (nade.by >= 0 && !own((nade.by - seat * 5 + PLAYERS) % PLAYERS) && !flying.has(nade.id)) secret++;
      });
      expect(m.sim!.t).toBeCloseTo(real.t, 3);
    }
    expect([frames > 5000, shots > 20, secret > 20, wiped > 0]).toEqual([true, true, true, true]);
  }, 60_000);

  it('na tela, o rival que some fica marcado onde foi visto, e a marca se apaga', () => {
    const reader = new TapeReader();
    const play = new EnginePlayback(PLAYERS, stage.world.metre);
    const lost = new Map<number, { x: number; z: number; seen: number; for: number; moved: number }>();
    let [fades, gone] = [0, 0];
    for (const { m, slice, packets } of relay(7, 2)) {
      expect(reader.read(packets[0], sidesOf(m), gunsOf(m))).toBe(true);
      if (slice.at < 2) lost.clear();
      for (let k = 1; k <= 12; k++) {
        play.follow({ t: reader.t - 0.4 + k / 30, log: reader.log }, 0, 1 / 30);
        for (let i = 0; i < PLAYERS; i++) {
          const [{ x, z, hidden }, seen, before] = [play.actors[i], play.seen(i), lost.get(i)];
          if (i < 5 || !hidden) {
            expect(seen).toBe(1);
            lost.delete(i);
          } else {
            if (before && before.seen > 0) {
              // Passado o último passo antes da quina, a marca não anda e só perde força. No quadro em que ele volta ela vai até ele.
              expect(seen).toBeLessThan(before.seen);
              if (before.for > 12) expect(before.moved).toBeLessThan(1e-3);
              fades++;
            } else if (before) expect(seen).toBe(0);
            if (!seen) gone++;
            lost.set(i, { x, z, seen, for: (before?.for ?? 0) + 1, moved: before ? Math.hypot(x - before.x, z - before.z) : 0 });
          }
        }
      }
    }
    expect([fades > 200, gone > 200]).toEqual([true, true]);
  }, 60_000);

  it('quem volta de uma queda recomeça do último quadro e segue junto', () => {
    const [steady, back] = [new TapeReader(), new TapeReader()];
    let step = 0;
    for (const { m, seats, packets } of relay(3, 1)) {
      const [sides, guns] = [sidesOf(m), gunsOf(m)];
      expect(steady.read(packets[0], sides, guns)).toBe(true);
      step++;
      if (step < 60) continue;
      if (step === 60) {
        // Um pacote que não emenda no que ele tem é recusado, e é assim que o cliente sabe pedir tudo de novo.
        expect(back.read(packets[0], sides, guns)).toBe(false);
        expect(back.read(seats[0].still(stage, m.sim!.t)!, sides, guns)).toBe(true);
        // O que o servidor acha que ele já tem recomeça junto.
        expect(back.t).toBeCloseTo(steady.t, 3);
      } else expect(back.read(packets[0], sides, guns)).toBe(true);
      for (let i = 0; i < PLAYERS; i++) expect(back.place(i, back.t)).toEqual(steady.place(i, steady.t));
    }
    expect(step).toBeGreaterThan(80);
  }, 60_000);
});
