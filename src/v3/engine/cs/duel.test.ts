import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { LiveMatchState, MapMeta, PlayerRole } from '../../types.ts';
import { createLiveMatchFromLineups, tickLiveMatch } from '../liveMatch.ts';
import { think } from './brain.ts';
import { hurry, hurt } from './combat.ts';
import { Ground } from './ground.ts';
import { cloneSim } from './state.ts';
import type { Bot, Sim, Stage } from './state.ts';
import { EngineWorld } from './world.ts';
import { trianglesOf, unpackWorld } from './worldFormat.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };

let stage: Stage;
let opening: Sim;
let s: Sim;
let me: Bot;
let mate: Bot;
let foe: Bot;

beforeAll(() => {
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file('de_dust2_engine.bin')))), trianglesOf(file('de_dust2.bin')));
  stage = { world, ground: new Ground(world, 'de_dust2') };
  const meta: MapMeta = { ...JSON.parse(readFileSync('public/maps3d/de_dust2_meta.json', 'utf8')) as MapMeta, stage };
  opening = tickLiveMatch(createLiveMatchFromLineups({ id: 'd', mapId: 'de_dust2', seed: 5, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 }), 0.1, meta).sim!;
}, 60_000);

beforeEach(() => {
  s = cloneSim(opening);
  s.t = 60;
  const tr = s.bots.filter((b) => b.side === 'TR');
  [me, mate] = tr;
  foe = s.bots.find((b) => b.side === 'CT')!;
  for (const b of s.bots) b.alive = b === me || b === mate || b === foe;
  for (const b of [me, mate]) Object.assign(b, { gun: 'AK-47', ammo: 30, hand: 'gun', ready: 0, reloading: false, mode: 'hold', task: 'hold', toss: null, nades: [], hurtAt: -9, hurtBy: -1, peek: null, rush: false, still: false, wait: false, blind: 0, nextShot: 0, until: 0, shots: 0, burst: 0 });
});

const put = (b: Bot, cell: number) => Object.assign(b, stage.world.at(cell), { cell, goal: cell, arrived: true });
/** `b` já reconheceu o inimigo e o vê inteiro. */
function sees(b: Bot, since = s.t): void {
  Object.assign(b, { foe: foe.i, foeSeen: s.t });
  b.vis[foe.i] = 3;
  b.notice[foe.i] = 1;
  b.since[foe.i] = since;
  s.know[b.side][foe.i] = { x: foe.x, y: foe.y, z: foe.z, cell: foe.cell, t: s.t, seen: true };
}

describe('o duelo', () => {
  it('quem está recarregando com bala no pente corta a recarga quando alguém aparece', () => {
    Object.assign(me, { ammo: 14, reloading: true, ready: s.t + 2 });
    sees(me);
    think(stage, s, me);
    expect(me.reloading).toBe(false);
    expect(me.ammo).toBe(14);
    expect(me.ready).toBeLessThanOrEqual(s.t + 0.4);
  });

  it('com o pente no fim ele termina a recarga', () => {
    Object.assign(me, { ammo: 2, reloading: true, ready: s.t + 2 });
    sees(me);
    think(stage, s, me);
    expect(me.reloading).toBe(true);
    expect(me.ready).toBe(s.t + 2);
  });

  it('a pressa só começa depois da paciência, cresce com o tempo e some quando o alvo some', () => {
    sees(me, s.t - 0.2);
    expect(hurry(s, me)).toBe(0);
    me.since[foe.i] = s.t - 0.6;
    const early = hurry(s, me);
    expect(early).toBeGreaterThan(0);
    me.since[foe.i] = s.t - 1;
    expect(hurry(s, me)).toBeGreaterThan(early);
    me.vis[foe.i] = 0;
    expect(hurry(s, me)).toBe(0);
  });

  it('encurralado na corrida para o abrigo, ele para de correr e briga', () => {
    put(foe, me.cell);
    foe.x += 6;
    sees(me, s.t - 2);
    Object.assign(me, { mode: 'cover', until: s.t + 5, fled: s.t - 1 });
    me.refuge = stage.world.nodeCell[0];
    think(stage, s, me);
    expect(me.mode).toBe('fight');
  });
});

describe('jogar junto', () => {
  /** Um lugar de onde `me` não vê o inimigo, mas anda poucos metros e vê, com o companheiro já trocando tiro. */
  function scene(): void {
    const w = stage.world;
    for (let n = 0; n < w.nodeCell.length; n += 37) {
      const enemy = w.nodeCell[n];
      const near: number[] = [];
      w.around(enemy, 14, (node, metres) => { if (metres > 9) near.push(w.nodeCell[node]); });
      const front = near.find((c) => w.data.room[c] >= 42 && w.maySee(c, enemy));
      if (front === undefined) continue;
      let hidden = -1;
      w.around(front, 7, (node, metres) => { const c = w.nodeCell[node]; if (metres < 3 || w.maySee(c, enemy)) return false; hidden = c; return true; });
      if (hidden < 0) continue;
      put(foe, enemy);
      put(mate, front);
      put(me, hidden);
      return;
    }
    throw new Error('sem cena');
  }

  it('companheiro em briga: quem está livre vai abrir o mesmo inimigo por outro lado', () => {
    scene();
    me.help = 1;
    me.arrived = false;
    sees(mate);
    think(stage, s, me);
    expect(me.mode).toBe('pace');
    expect(stage.world.maySee(me.refuge, foe.cell)).toBe(true);
    expect(me.aid).toBeGreaterThan(s.t);
  });

  it('sem comunicação ele fica, mas vira a mira para a briga', () => {
    scene();
    me.help = 0;
    me.arrived = false;
    sees(mate);
    think(stage, s, me);
    expect(me.mode).not.toBe('pace');
    expect(me.aid).toBe(s.t);
  });

  it('quem cai também deixa a hora e o autor para o time responder', () => {
    hurt(s, mate, foe, 400, 1, 0, 1, { damage: () => {}, kill: () => {}, shot: () => {} });
    expect(mate.hp).toBeLessThanOrEqual(0);
    expect(mate).toMatchObject({ hurtAt: s.t, hurtBy: foe.i });
  });
});
