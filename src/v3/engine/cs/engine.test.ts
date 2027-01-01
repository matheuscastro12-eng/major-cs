import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { LiveMatchState, MapId, MapMeta, PlayerRole } from '../../types.ts';
import { findPlan, MAP_IDS, MAP_LANES, MAP_UNIT_POSITIONS, STAGE_LANES } from '../../data/maps.ts';
import { playsOf } from '../../data/plays.ts';
import { advanceAhead } from '../lookAhead.ts';
import { createLiveMatchFromLineups, getPlanSite, metresTo, ROUND_SECONDS, siteLandmark, startNextRound, tickLiveMatch } from '../liveMatch.ts';
import { leap, walk } from './body.ts';
import { DemoLog, F_FLAGS, F_HP, F_X, F_Y, F_Z, FRAME, ON_AIR } from './demo.ts';
import { drive } from './feet.ts';
import { Ground } from './ground.ts';
import { eyeHeight, KNIFE_TOP } from './guns.ts';
import { FIRE_R, flyNades, release, repeat, solveThrow } from './nades.ts';
import { SPAWNS } from './spawns.ts';
import { cloneSim, createSim, TICK } from './state.ts';
import type { Report, Stage } from './state.ts';
import { EngineWorld } from './world.ts';
import { trianglesOf, unpackWorld } from './worldFormat.ts';
import type { MapNavData } from '../render3d/navPaths.ts';
import { ctRotationDelay, guardedByCt } from '../tactics/demoPlaybooks.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];
const line = (p: string) => ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
const deaf: Report = { damage: () => {}, kill: () => {}, shot: () => {} };

function stageOf(mapId: MapId): Stage & { record: true } {
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file(`${mapId}_engine.bin`)))), trianglesOf(file(`${mapId}.bin`)));
  return { world, ground: new Ground(world, mapId), record: true };
}
const metaOf = (mapId: MapId, stage?: Stage): MapMeta => ({ ...JSON.parse(readFileSync(`public/maps3d/${mapId}_meta.json`, 'utf8')) as MapMeta, ...(stage && { stage }) });
const start = (mapId: MapId, seed: number) => createLiveMatchFromLineups({ id: `e${seed}`, mapId, seed, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1 });
/** O que importa do estado, sem o registro de quadros. */
const gist = (m: LiveMatchState) => JSON.stringify({ round: m.round, score: [m.scoreTR, m.scoreCT], log: m.roundLog, bots: m.sim?.bots.map((b) => [b.x, b.y, b.z, b.hp, b.yaw, b.mode, b.nades]), seed: m.sim?.seed });

let stage: Stage & { record: true };
let meta: MapMeta;
beforeAll(() => {
  stage = stageOf('de_dust2');
  meta = metaOf('de_dust2', stage);
}, 60_000);

/** Joga até `stop`, no passo da engine. */
function play(m: LiveMatchState, stop: (m: LiveMatchState) => boolean, see?: (m: LiveMatchState) => void, on = meta): LiveMatchState {
  for (let k = 0; k < 20_000 && !stop(m) && !m.finished; k++) {
    m = tickLiveMatch(m, 0.1, on);
    see?.(m);
  }
  return m;
}

describe('a partida na engine', () => {
  it('ninguém atravessa parede, voa, passa da velocidade nem se teleporta, e a vida nunca volta', () => {
    const w = stage.world;
    let [frames, lost, fast] = [0, 0, 0];
    play(start('de_dust2', 11), (m) => m.round > 2, (m) => {
      const s = m.sim;
      if (!s?.log || m.roundPhase === 'ended') return;
      const { data } = s.log;
      const [now, before] = [s.frames - 1, s.frames - 4];
      if (before < 0) return;
      for (let i = 0; i < s.bots.length; i++) {
        const a = (before * s.bots.length + i) * FRAME;
        const b = (now * s.bots.length + i) * FRAME;
        if (!data[b + F_HP]) continue;
        expect(data[b + F_HP]).toBeLessThanOrEqual(data[a + F_HP]);
        frames++;
        const far = Math.hypot(data[b + F_X] - data[a + F_X], data[b + F_Z] - data[a + F_Z]);
        // Três passos: a corrida de faca e a folga de um empurrão entre dois corpos.
        if (far > KNIFE_TOP * TICK * 3 * 1.15) fast++;
        if (!(data[b + F_FLAGS] & ON_AIR) && w.below(data[b + F_X], data[b + F_Z], data[b + F_Y], 0.6) < 0) lost++;
        if (!(data[a + F_FLAGS] & ON_AIR) && !(data[b + F_FLAGS] & ON_AIR) && far > 0.05) {
          expect(w.clear(data[a + F_X], data[a + F_Y] + 1, data[a + F_Z], data[b + F_X], data[b + F_Y] + 1, data[b + F_Z])).toBe(true);
        }
      }
    });
    expect(frames).toBeGreaterThan(5_000);
    expect(lost).toBe(0);
    expect(fast / frames).toBeLessThan(0.002);
  }, 60_000);

  it('a mesma semente dá a mesma partida, também passando por um save no meio do round', () => {
    const middle = play(start('de_dust2', 5), (m) => m.round === 2 && m.roundElapsedSec > 14);
    const saved = JSON.parse(JSON.stringify(middle)) as LiveMatchState;
    const stop = (m: LiveMatchState) => m.round > 3;
    const [straight, resumed] = [play(middle, stop), play(saved, stop)];
    expect(gist(resumed)).toBe(gist(straight));
    expect(gist(play(start('de_dust2', 5), stop))).toBe(gist(straight));
  }, 60_000);

  it('dois futuros da mesma partida não se misturam', () => {
    const m = play(start('de_dust2', 8), (x) => x.roundElapsedSec > 20);
    const before = gist(m);
    const a = tickLiveMatch(m, 6, meta);
    expect(gist(m)).toBe(before);
    expect(gist(tickLiveMatch(m, 6, meta))).toBe(gist(a));
    const copy = cloneSim(m.sim!);
    copy.bots[0].nades.pop();
    copy.book.TR = [];
    expect(gist(m)).toBe(before);
  }, 60_000);

  it('olhar adiante não muda o que vai acontecer', () => {
    const m = play(start('de_dust2', 9), (x) => x.roundElapsedSec > 12);
    const tick = (x: LiveMatchState, dt: number) => tickLiveMatch(x, dt, meta);
    let plain = m;
    for (let k = 0; k < 40; k++) plain = tick(plain, 0.1);
    expect(gist(advanceAhead(m, 40, tick))).toBe(gist(plain));
  }, 60_000);

  it('abate de granada aparece como granada e paga como granada, mesmo com a AWP na mão', () => {
    const m = play(start('de_dust2', 8), (x) => x.roundElapsedSec > 3);
    const sim = cloneSim(m.sim!);
    const target = sim.bots[5];
    target.hp = 1;
    sim.fires = [{ id: 999, by: 0, x: target.x, y: target.y, z: target.z, born: sim.t - 2, ends: sim.t + 3 }];
    const after = tickLiveMatch({ ...m, sim, units: m.units.map((u, i) => (i ? u : { ...u, weapon: 'AWP' as const })) }, 0.3, meta);
    expect(after.killFeed[0]).toMatchObject({ victim: 'r0', weapon: 'AWP', nade: 'molotov', headshot: false, throughSmoke: false });
    expect(after.units[0].money - m.units[0].money).toBe(300);
    expect(after.units[0].stats.awpKills ?? 0).toBe(0);
  }, 60_000);

  it('quem é pego pelo fogo corre para fora, sobrevive e não volta a pisar nele', () => {
    for (const [seed, sec] of [[8, 12], [21, 6], [5, 20]]) {
      const m = play(start('de_dust2', seed), (x) => x.roundElapsedSec > sec);
      for (const i of m.sim!.bots.filter((b) => b.alive && !b.hop).map((b) => b.i)) {
        const sim = cloneSim(m.sim!);
        const b = sim.bots[i];
        b.hp = 100;
        const fire = { id: 999, by: (i + 5) % 10, x: b.x, y: b.y, z: b.z, born: sim.t, ends: sim.t + 7 };
        sim.fires = [fire];
        const inside = (x: LiveMatchState) => Math.hypot(x.sim!.bots[i].x - fire.x, x.sim!.bots[i].z - fire.z) < FIRE_R;
        let x: LiveMatchState = { ...m, sim };
        let [burned, back, out] = [0, 0, false];
        for (let k = 0; k < 60 && x.sim!.bots[i].alive; k++) {
          x = tickLiveMatch(x, 0.1, meta);
          if (inside(x)) [burned, back] = [burned + 0.1, back + (out ? 1 : 0)];
          else out = true;
        }
        const who = `semente ${seed}, ${sec} s, jogador ${i}`;
        expect(out, who).toBe(true);
        expect(burned, who).toBeLessThan(2);
        expect(x.sim!.bots[i].hp, who).toBeGreaterThan(40);
        expect(back, who).toBe(0);
      }
    }
  }, 90_000);

  it('sem o mundo da engine a partida corre na simulação antiga', () => {
    const m = play(start('de_dust2', 3), (x) => x.round > 1, undefined, metaOf('de_dust2'));
    expect(m.sim ?? null).toBeNull();
    expect(m.roundLog.length).toBeGreaterThan(0);
  });
});

describe('o que veio das demos', () => {
  it('os arremessos reais abrem perto de onde abriram na partida de verdade', () => {
    const list = (['TR', 'CT'] as const).flatMap((side) => stage.ground.throws(side));
    expect(list.length).toBeGreaterThan(500);
    const miss: number[] = [];
    for (let k = 0; k < list.length; k += 9) {
      const p = list[k];
      const s = createSim(stage.world, 1, [{ side: 'TR', skill: 85, gun: 'AK-47', armor: 'none', nades: [p.kind], cell: p.cell }], new DemoLog(['TR'], ['AK-47'], 1));
      const popped = () => s.log!.events.find((e) => e.k === 'pop');
      repeat(s, s.bots[0], p);
      for (let t = 0; t < 400 && !popped(); t++) {
        s.t += TICK;
        flyNades(stage, s, TICK, deaf);
      }
      expect(s.bots[0].nades).toEqual([]);
      const pop = popped();
      expect(pop).toBeDefined();
      if (pop?.k === 'pop') miss.push(Math.hypot(pop.x - p.px, pop.z - p.pz));
    }
    miss.sort((a, b) => a - b);
    expect(miss[Math.floor(miss.length / 2)]).toBeLessThan(1);
    expect(miss[Math.floor(miss.length * 0.9)]).toBeLessThan(3);
  }, 60_000);

  it('em jogo, a saída do round já tem granada, e a C4 vai para onde os profissionais plantam', () => {
    const early: number[] = [];
    const plants: number[] = [];
    const { siteA, siteB } = MAP_UNIT_POSITIONS.de_dust2;
    const real = [...stage.ground.plants(siteA), ...stage.ground.plants(siteB)];
    let done = 0;
    play(start('de_dust2', 21), (m) => m.round > 6, (m) => {
      if (m.roundPhase !== 'ended' || done === m.round || !m.sim?.log) return;
      done = m.round;
      early.push(m.sim.log.events.filter((e) => e.k === 'throw' && e.t < 12).length);
      const c4 = m.sim.bomb;
      if (c4?.planted) plants.push(Math.min(...real.map((c) => Math.hypot(stage.world.cellX(c) - c4.x, stage.world.cellZ(c) - c4.z))));
    });
    expect(early.reduce((a, b) => a + b, 0) / early.length).toBeGreaterThan(1.5);
    expect(Math.max(0, ...plants)).toBeLessThan(2);
  }, 90_000);

  it.each(MAP_IDS)('%s: a granada improvisada abre onde foi mirada, com os quiques, e não sai do mapa', (id) => {
    const st = id === 'de_dust2' ? stage : stageOf(id);
    const w = st.world;
    const miss: number[] = [];
    for (const side of ['TR', 'CT'] as const) for (const door of st.ground.doors(side)) {
      const under = w.below(door.x, door.z, door.y, 1.5);
      const from: number[] = [];
      if (under >= 0) w.around(under, 28, (node, metres) => { if (metres > 12 && node % 131 === 0) from.push(w.nodeCell[node]); return from.length > 4; });
      for (const cell of from) for (const kind of ['smoke', 'molotov', 'he'] as const) {
        const s = createSim(w, 1, [{ side, skill: 85, gun: 'AK-47', armor: 'none', nades: [kind], cell }], new DemoLog([side], ['AK-47'], 1));
        const [b] = s.bots;
        const arc = solveThrow(st, b.x, b.y + eyeHeight(b.low), b.z, { ...door, kind });
        if (!arc) continue;
        release(s, b, { ...door, ...arc, kind, by: 9, at: 0 });
        for (let t = 0; t < 400 && s.nades.length; t++) {
          s.t += TICK;
          flyNades(st, s, TICK, deaf);
        }
        const pop = s.log!.events.find((e) => e.k === 'pop');
        miss.push(pop?.k === 'pop' ? Math.hypot(pop.x - door.x, pop.z - door.z) : 99);
      }
    }
    expect(miss.length).toBeGreaterThan(20);
    expect(Math.max(...miss)).toBeLessThan(3.2);
  }, 60_000);

  it.each<[MapId, string[], string[]]>([
    ['de_anubis', ['Middle', 'Heaven', 'TunnelStairs', 'Bricks', 'Alley'], ['MidDoors', 'Main', 'TStairs', 'OutsideLong']],
    ['de_nuke', ['Cross', 'Rafters', 'Admin', 'Garage'], ['Outside', 'Hut', 'Squeaky', 'Tunnels']],
    ['de_train', ['Connector', 'Tunnels', 'Ivy', 'CTSpawn'], ['Ivy', 'Alley']],
  ])('%s: sem demo, as portas da fumaça são estas, e trocar a granada de uma jogada não mexe nelas', (id, TR, CT) => {
    const { world, ground } = stageOf(id);
    for (const [side, names] of [['TR', TR], ['CT', CT]] as const) expect(ground.doors(side), side).toEqual(names.map((at) => ({ ...world.at(world.anchor(at)), weight: 1, from: 0, until: Infinity })));
  });

  it('a fumaça improvisada cai onde os profissionais põem a deles, e ninguém atravessa o mapa com a granada na mão', () => {
    const smokes = new Set<string>();
    const lost = new Set<string>();
    let long = 0;
    play(start('de_dust2', 31), (m) => m.round > 7, (m) => {
      const s = m.sim;
      if (!s || m.roundPhase === 'ended') return;
      for (const b of s.bots) {
        if (!b.alive || !b.toss) continue;
        const { kind, x, z, pro } = b.toss;
        // Treze metros é o mais cedo que a mão puxa a dela.
        if (pro) long += Number(b.hand === kind && Math.hypot(pro.x - b.x, pro.z - b.z) > 13);
        else if (kind === 'smoke') {
          const at = `${m.round} ${b.i} ${x.toFixed(1)} ${z.toFixed(1)}`;
          smokes.add(at);
          // A porta que as demos fecham, ou o lugar exato em que uma smoke delas abriu.
          const known = stage.ground.landings(b.side).filter((p) => p.kind === 'smoke');
          if (![...stage.ground.doors(b.side), ...known, ...(s.bomb ? [s.bomb] : [])].some((d) => Math.hypot(d.x - x, d.z - z) < 0.1)) lost.add(at);
        }
      }
    });
    expect(smokes.size).toBeGreaterThan(3);
    expect([...lost]).toEqual([]);
    expect(long).toBe(0);
  }, 90_000);
});

describe('o corpo e o terreno', () => {
  it('o pulo sai do chão, não ganha velocidade e volta ao piso', () => {
    const { world, ground } = stage;
    const s = createSim(world, 1, [{ side: 'TR', skill: 85, gun: 'AK-47', armor: 'none', cell: ground.spawns('TR')[0] }]);
    const [b] = s.bots;
    const floor = b.y;
    expect(leap(world, b)).toBe(true);
    let [top, seconds] = [0, 0];
    for (; b.hop && seconds < 3; seconds += TICK) {
      walk(world, b, 0, 0, false, TICK);
      top = Math.max(top, b.y - floor);
      expect(Math.hypot(b.vx, b.vz)).toBeLessThanOrEqual(KNIFE_TOP + 0.01);
    }
    expect(top).toBeGreaterThan(0.8);
    expect(top).toBeLessThan(1.8);
    expect(seconds).toBeLessThan(1.2);
    expect(Math.abs(b.y - floor)).toBeLessThan(0.3);
  });

  /** Um corpo sozinho, sem inimigo, com ordem de ir até o callout. */
  const walker = (on: Stage, from: number, to: string) => {
    const s = createSim(on.world, 3, [{ side: 'TR', skill: 85, gun: 'AK-47', armor: 'none', cell: from }]);
    const mark = on.world.anchor(to);
    Object.assign(s.bots[0], { mode: 'go', arrived: false, mark, goal: mark });
    const tick = () => { s.t += TICK; drive(on, s, s.bots[0], TICK); };
    return { b: s.bots[0], tick };
  };

  it('quem trava numa quina volta para o caminho em menos de um segundo, e chega', () => {
    const { world, ground } = stage;
    const { b, tick } = walker(stage, ground.spawns('TR')[0], 'BombsiteA');
    for (let t = 0; t < 2; t += TICK) tick();
    // Um vidro em volta dele: a colisão não o deixa sair do palmo em que está.
    const [x, z] = [b.x, b.z];
    const free = world.walkTo.bind(world);
    const glass = vi.spyOn(world, 'walkTo').mockImplementation((from, tx, tz) => (
      Math.hypot(world.cellX(from) - x, world.cellZ(from) - z) < 0.4 && Math.hypot(tx - x, tz - z) > 0.2 ? -1 : free(from, tx, tz)));
    let held = 0;
    try {
      for (; held < 5 && !b.hop && Math.hypot(b.x - x, b.z - z) < 0.4; held += TICK) tick();
      expect(held).toBeLessThan(1);
      for (let t = 0; t < 40 && !b.arrived; t += TICK) tick();
    } finally {
      glass.mockRestore();
    }
    expect(b.arrived).toBe(true);
  });

  it('nos sete mapas cada um nasce num ponto do jogo: tem chão, tem folga e ninguém nasce dentro do outro', () => {
    for (const id of MAP_IDS) for (const side of ['TR', 'CT'] as const) {
      const { world, ground } = id === 'de_dust2' ? stage : stageOf(id);
      const cells = ground.spawns(side);
      const why = `${id}: ${side}`;
      expect(cells.length, why).toBe(SPAWNS[id][side].length);
      expect(cells.length, why).toBeGreaterThanOrEqual(5);
      cells.forEach((c, i) => {
        const [x, y, z] = SPAWNS[id][side][i];
        expect(Math.hypot(world.cellX(c) - x, world.cellZ(c) - z), why).toBeLessThan(0.3);
        expect(Math.abs(world.cellY(c) - y), why).toBeLessThan(0.9);
        expect(world.data.room[c], why).toBeGreaterThanOrEqual(60);
        for (const o of cells.slice(0, i)) expect(world.gap(o, c), why).toBeGreaterThan(1.3);
      });
    }
  }, 60_000);

  it('nos sete mapas, de cada base se chega a pé em todo callout, sem parar no caminho', () => {
    for (const id of MAP_IDS) {
      const on = id === 'de_dust2' ? stage : stageOf(id);
      for (const side of ['TR', 'CT'] as const) for (const name of on.world.data.names) {
        const { b, tick } = walker(on, on.ground.spawns(side)[0], name);
        let [t, still] = [0, 0];
        for (; t < 60 && !b.arrived; t += TICK) { tick(); still = Math.max(still, b.stuck); }
        expect(b.arrived, `${id}: ${side} até ${name}`).toBe(true);
        expect(still, `${id}: ${side} até ${name}, parado`).toBeLessThan(0.5);
      }
    }
  }, 120_000);

  it('a tática e o painel leem o lugar do corpo, também de quem cortou caminho', () => {
    const on = stageOf('de_anubis');
    const { world: w, ground } = on;
    const sites = [MAP_UNIT_POSITIONS.de_anubis.siteA, MAP_UNIT_POSITIONS.de_anubis.siteB];
    const walk = (name: string, cell: number) => w.distance(w.field(w.anchor(name)), cell);
    let [seen, away, wrong] = [0, 0, 0];
    // Quem corta caminho varia muito de uma partida para a outra: a conta é de seis.
    for (let seed = 5; seed < 11; seed++) play(start('de_anubis', seed), (m) => m.round > 3, (m) => {
      if (!m.sim || m.roundPhase !== 'execute') return;
      m.units.forEach((u, i) => {
        if (!u.alive) return;
        const { cell } = m.sim!.bots[i];
        for (const site of sites) wrong = Math.max(wrong, Math.abs(metresTo(m, u, site) - walk(site, cell)));
        // Quantos metros a mais ele andaria para passar por onde está, indo de uma ponta à outra do corredor que a partida lê.
        const { originLandmark: from, targetLandmark: to } = u;
        const off = u.progress >= 1 ? walk(to, cell) : walk(from, cell) + walk(to, cell) - ground.metres(from, to);
        seen++;
        if (off > 15) away++;
      });
    }, metaOf('de_anubis', on));
    expect(seen).toBeGreaterThan(1_000);
    // Antes, na mesma partida: um em cada cinco fora do corredor, e o bomb lido a até 158 m de onde o corpo estava.
    expect(wrong).toBeLessThan(0.5);
    expect(away / seen).toBeLessThan(0.12);
  }, 60_000);

  /** Um round de compra cheia com os dez no mapa, cada TR com a rota de largada que recebeu. */
  const opened = (id: MapId, seed: number, on: MapMeta) => {
    const { units, ...open } = start(id, seed);
    return tickLiveMatch(startNextRound({ ...open, units: units.map((u) => ({ ...u, money: 16_000 })), roundPhase: 'ended', round: 3 }), 0.1, on);
  };
  const wayOut = (u: LiveMatchState['units'][number]) => [u.targetLandmark, ...u.route];

  it('nos sete mapas, a volta que a rota do TR dá por fora de um ponto do CT o corpo também dá', () => {
    for (const id of MAP_IDS) {
      const on = id === 'de_dust2' ? stage : stageOf(id);
      const { world: w } = on;
      const real = metaOf(id, on);
      const guarded = guardedByCt(id);
      // O que se pisa indo de parada em parada: o corredor que raspa num ponto do CT raspa para quem anda certo.
      const trodden = (way: string[]) => new Set(way.flatMap((name, i) => {
        const field = w.field(w.anchor(name));
        const names = [name];
        for (let node = w.nodeOf[w.anchor(i ? way[i - 1] : 'TSpawn')]; field[node] > 0; names.push(w.landmarkOf(w.nodeCell[node]))) node = w.onward(field, node);
        return names;
      }));
      const cut: string[] = [];
      let men = 0;
      for (let seed = 1; seed <= 6; seed++) {
        let m = opened(id, seed, real);
        const going = new Map(m.units.flatMap((u, i) => (u.side === 'TR' ? [[i, { way: wayOut(u), free: trodden(wayOut(u)) }] as const] : [])));
        men += going.size;
        while (m.roundPhase === 'setup' && m.roundElapsedSec < 30 && going.size) {
          m = tickLiveMatch(m, 0.1, real);
          for (const [i, { way, free }] of going) {
            const [u, b] = [m.units[i], m.sim!.bots[i]];
            const at = w.landmarkOf(b.cell);
            // Quem chegou, brigou ou recebeu outra ordem já não deve nada a esta rota.
            if (!u.alive || b.foe >= 0 || b.hp < 100 || at === way.at(-1) || wayOut(u).at(-1) !== way.at(-1)) going.delete(i);
            else if (guarded.has(at) && !free.has(at)) { cut.push(`${way.join('>')} por ${at}`); going.delete(i); }
          }
        }
      }
      expect(men, id).toBe(30);
      // Sem a regra, 10 dos 30 da Train cortam caminho por dentro do bomb A, pelo ElectricalBox.
      expect(cut, id).toEqual([]);
    }
  }, 120_000);

  it('a ligação que só o mapa de verdade tem entra na largada com a engine, e sem ela ninguém a usa', () => {
    for (const [id, lanes] of Object.entries(STAGE_LANES) as [MapId, Record<string, number>][]) {
      const on = stageOf(id);
      const { lanes: drawn } = JSON.parse(readFileSync(`public/maps3d/${id}_nav.json`, 'utf8')) as MapNavData;
      const both = (list: string[][]) => new Set(list.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
      const [known, extra] = [both(MAP_LANES[id]), both(Object.keys(lanes).map((lane) => lane.split('|')))];
      for (const [lane, metres] of Object.entries(lanes)) {
        const [a, b] = lane.split('|');
        expect(known.has(lane), lane).toBe(false);
        expect(Math.abs(on.ground.metres(a, b) - metres), lane).toBeLessThan(1);
        expect(drawn[lane].length, lane).toBeGreaterThan(1);
      }
      const [real, plain] = [metaOf(id, on), metaOf(id)];
      const steps = (meta: MapMeta) => [1, 2, 3, 4, 5, 6].flatMap((seed) => opened(id, seed, meta).units.filter((u) => u.side === 'TR').flatMap((u) => {
        const way = [u.originLandmark, ...wayOut(u)];
        return way.slice(1).map((to, i) => `${way[i]}|${to}`);
      }));
      const taken = steps(real);
      expect(taken.filter((step) => !known.has(step) && !extra.has(step)), id).toEqual([]);
      for (const lane of Object.keys(lanes)) expect(taken, id).toContain(lane);
      expect(steps(plain).filter((step) => !known.has(step)), id).toEqual([]);
      // Save aberto sem o mundo carregado, com gente no meio da ligação: o simulador de corredor termina a caminhada dela.
      const onLane = (m: LiveMatchState) => m.units.filter((u) => u.alive && u.progress < 1 && extra.has(`${u.originLandmark}|${u.targetLandmark}`));
      const middle = play(opened(id, 5, real), (m) => onLane(m).length > 0, undefined, real);
      const goals = new Map(onLane(middle).map((u) => [u.id, u.targetLandmark]));
      const landed = new Set<string>();
      const after = play(JSON.parse(JSON.stringify(middle)) as LiveMatchState, (m) => m.round > middle.round, (m) => {
        for (const u of m.units) if (goals.get(u.id) === u.originLandmark) landed.add(u.id);
      }, plain);
      expect(landed.size, id).toBeGreaterThan(0);
      expect(after.round, id).toBe(middle.round + 1);
    }
  }, 60_000);

  it.each(MAP_IDS)('%s: o default do livro abre o mapa e, na hora de entrar, fecha junto no bomb', (id) => {
    const on = metaOf(id, stageOf(id));
    let [rounds, attackers, closing, short] = [0, 0, 0, 0];
    for (let seed = 1; rounds < 6; seed++) {
      const { units, ...open } = start(id, seed);
      const rich = units.map((u) => ({ ...u, money: 16_000 }));
      // Uma seed com a jogada do livro, a outra com o default que o time joga sem livro nenhum.
      const book = seed % 2 ? { plays: [{ id: playsOf(id, 'TR').find((p) => p.kind === 'DEFAULT')!.id, mastery: 'DRILLED' as const }] } : undefined;
      let m = startNextRound({ ...open, units: rich, roundPhase: 'ended', round: 3, userSide: 'TR', board: book });
      if (m.trShape !== 'default') continue;
      expect(!!m.play).toBe(!!book);
      while (m.roundPhase === 'setup') m = tickLiveMatch(m, 0.5, on);
      // Um em cada cinquenta rounds se decide na abertura, antes da hora de entrar: esse não diz nada da entrada.
      if (m.roundPhase === 'ended') {
        expect(++short).toBeLessThan(2);
        continue;
      }
      rounds++;
      expect(m.roundPhase).toBe('execute');
      expect(getPlanSite(findPlan(id, m.roundPlanId)!)).toBe(m.targetSite);
      for (const u of m.units.filter((x) => x.alive && x.side === 'TR' && x.role !== 'LURKER')) {
        attackers++;
        if ((u.route.at(-1) ?? u.targetLandmark) === siteLandmark(id, m.targetSite)) closing++;
      }
    }
    // Antes eram de nenhum a três em cada dez, conforme o mapa: os outros iam primeiro ganhar espaço, até na porta do outro bomb.
    expect(closing / attackers).toBeGreaterThan(0.5);
  }, 60_000);

  it('o CT não adivinha o ataque: só roda depois de ver, ouvir ou levar as granadas', () => {
    // A entrada é marcada com o TR ainda na base, longe de todo mundo.
    const opening = start('de_dust2', 11);
    const delay = ctRotationDelay('de_dust2', opening.targetSite);
    let [blind, early] = [0, 0];
    const m = play({ ...opening, executeAtClockSec: ROUND_SECONDS }, (x) => x.ctRotated || x.roundPhase === 'ended', (x) => {
      if ((x.noticedClockSec ?? null) !== null) return;
      blind += 0.1;
      if (x.ctRotated) early++;
    });
    expect(blind).toBeGreaterThan(delay);
    expect(early).toBe(0);
    expect(m.ctRotated).toBe(true);
    expect(m.noticedClockSec! - m.roundClockSec).toBeGreaterThan(delay * 0.7);
  });

  it('no começo do round nada é exposto; com o tempo, o meio do mapa passa a ser', () => {
    const { ground, world } = stage;
    for (const side of ['TR', 'CT'] as const) {
      const at = ground.exposedAt(side);
      const [home, away] = [ground.spawns(side), ground.spawns(side === 'TR' ? 'CT' : 'TR')];
      for (const cell of home) expect(at[world.data.visOf[cell]]).toBeGreaterThan(6);
      expect(at.filter((t) => t < 20).length).toBeGreaterThan(50);
      const seconds = ground.arrival(side);
      for (const cell of home) expect(seconds[world.nodeOf[cell]]).toBe(0);
      for (const cell of away) expect(seconds[world.nodeOf[cell]]).toBeGreaterThan(8);
    }
  });
});
