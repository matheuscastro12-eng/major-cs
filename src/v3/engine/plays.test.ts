import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_LANES, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { MAP_PLAYS, PLAY_ROLES, playById, playsOf } from '../data/plays.ts';
import type { Play, PlayNade } from '../data/plays.ts';
import { PLAY_THROWS } from '../data/playThrows.ts';
import { RADAR_POINTS } from '../data/radarPoints.ts';
import type { LiveMatchState, MapId, MapMeta, PlayerRole, PlayMastery, TeamBoard, UtilityId } from '../types.ts';
import { SMOKE_R } from './cs/combat.ts';
import { Ground } from './cs/ground.ts';
import type { LineUp } from './cs/ground.ts';
import { flyNades, repeat } from './cs/nades.ts';
import { createSim, TICK } from './cs/state.ts';
import type { Stage } from './cs/state.ts';
import { EngineWorld } from './cs/world.ts';
import { trianglesOf, unpackWorld } from './cs/worldFormat.ts';
import { createLiveMatchFromLineups, startNextRound, tickLiveMatch } from './liveMatch.ts';
import { repeatPp } from './playMemory.ts';
import { castPlay, CRAFT, fieldPp, masteryOf, playName, playThrow, playWay } from './plays.ts';

const AWP_POST: Record<MapId, string> = {
  de_mirage: 'SnipersNest', de_inferno: 'Arch', de_dust2: 'MidDoors', de_ancient: 'TopofMid', de_anubis: 'Middle', de_nuke: 'Garage', de_train: 'Tunnels',
};
const catalogs = import.meta.glob<Record<string, string>>('../i18n/locales/*.ts', { eager: true, import: 'default' });
const line = (p: string) => PLAY_ROLES.map((role, i) => ({ id: p + i, nick: p + i, role, skill: 85 }));
const goalOf = ({ mapId, site }: Play) => site && MAP_UNIT_POSITIONS[mapId][site === 'A' ? 'siteA' : 'siteB'];

describe('o catálogo de jogadas', () => {
  it.each(MAP_IDS)('%s: todo callout existe no mapa, a C4 e mais dois chegam ao bomb certo e ninguém joga duas iguais', (mapId) => {
    const nodes = new Set<string>(MAP_LANES[mapId].flat());
    expect(playsOf(mapId, 'TR').length).toBeGreaterThanOrEqual(6);
    expect(playsOf(mapId, 'CT').length).toBeGreaterThanOrEqual(4);
    // O livro do assistente abre o mapa e sabe entrar nos dois bombs.
    expect(new Set(playsOf(mapId, 'TR').slice(0, 4).map((p) => p.site))).toEqual(new Set([null, 'A', 'B']));
    for (const play of MAP_PLAYS[mapId]) {
      const ways = PLAY_ROLES.map((role) => play.men[role]);
      for (const at of [...ways.flat(), ...play.nades.map((n) => n.at)]) expect(nodes.has(at), `${play.id}: ${at}`).toBe(true);
      expect(new Set(play.nades.map((n) => `${n.by} ${n.kind}`)).size, play.id).toBe(play.nades.length);
      expect(play.nades.length, play.id).toBeGreaterThan(1);
      // Fogo no caminho segura quem joga. O da largada do ataque apaga antes de eles saírem.
      for (const { kind, at, early } of play.nades) if (kind === 'molotov' && !(play.side === 'TR' && early)) expect(ways.flatMap((way) => way.slice(play.side === 'TR' ? 1 : 0)), `${play.id}: fogo`).not.toContain(at);
      if (play.side === 'CT' || play.kind === 'DEFAULT') continue;
      expect(play.men.ANCHOR.at(-1), play.id).toBe(goalOf(play));
      expect(ways.filter((way) => way.at(-1) === goalOf(play)).length, play.id).toBeGreaterThan(2);
    }
  });

  it.each(MAP_IDS)('%s: nenhum CT espera na base, cada bomb tem quem o segure e a jogada padrão põe a AWP no lugar dela', (mapId) => {
    const far = (a: string, b: string) => Math.hypot(RADAR_POINTS[mapId][a][0] - RADAR_POINTS[mapId][b][0], RADAR_POINTS[mapId][a][1] - RADAR_POINTS[mapId][b][1]);
    const { siteA, siteB, ct } = MAP_UNIT_POSITIONS[mapId];
    for (const { id, kind, site, men } of playsOf(mapId, 'CT')) {
      const spots = PLAY_ROLES.map((role) => men[role][0]);
      for (const spot of spots) expect(far(spot, 'CTSpawn'), `${id}: ${spot}`).toBeGreaterThanOrEqual(0.1);
      // A retomada cede o bomb dela de propósito.
      for (const [bomb, at] of [['A', siteA], ['B', siteB]]) if (kind !== 'RETAKE' || site !== bomb) expect(Math.min(...spots.map((spot) => far(spot, at))), `${id}: ${bomb}`).toBeLessThanOrEqual(0.12);
    }
    const [hold] = playsOf(mapId, 'CT');
    expect([hold.kind, new Set(ct).size, PLAY_ROLES.map((role) => hold.men[role][0])]).toEqual(['HOLD', 5, ct]);
    expect(hold.men.AWP).toEqual([AWP_POST[mapId]]);
  });

  it('cada jogada tem nome nos doze idiomas, e no mesmo mapa nenhum se repete', () => {
    expect(Object.keys(catalogs)).toHaveLength(12);
    for (const [file, texts] of Object.entries(catalogs)) {
      for (const mapId of MAP_IDS) {
        const names = MAP_PLAYS[mapId].map((p) => texts[playName(p.id)]);
        expect(names.every(Boolean), `${file} ${mapId}`).toBe(true);
        expect(new Set(names).size, `${file} ${mapId}`).toBe(names.length);
      }
    }
    for (const play of Object.values(MAP_PLAYS).flat()) expect(catalogs['../i18n/locales/pt-BR.ts'][playName(play.id)]).toBe(play.name);
  });

  it('a escolha do técnico passa na frente da função, e ninguém fica sem posição nem com duas', () => {
    const play = playById('mirage-a-palace')!;
    const team = line('u');
    expect(castPlay(play, team)).toEqual({ u0: 'IGL', u1: 'AWP', u2: 'ENTRY', u3: 'LURKER', u4: 'ANCHOR' });
    expect(castPlay(play, team, { ENTRY: 'u4' })).toEqual({ u4: 'ENTRY', u0: 'IGL', u1: 'AWP', u3: 'LURKER', u2: 'ANCHOR' });
    // Dois da mesma função, um id que já saiu do time: sobra uma posição para cada um.
    const odd = team.map((p) => (p.id === 'u3' ? { ...p, role: 'AWP' as const } : p));
    expect(new Set(Object.values(castPlay(play, odd, { IGL: 'saiu' }))).size).toBe(5);
    expect(playWay(play, 'LURKER', { LURKER: 'Underpass' })).toEqual(['Underpass', ...play.men.LURKER.slice(1)]);
  });

  it('o domínio decide o tempo, e repetir a mesma jogada vale cada vez menos', () => {
    expect([10, 40, 74, 75].map(masteryOf)).toEqual(['RAW', 'DRILLED', 'DRILLED', 'SHARP']);
    const { RAW, DRILLED, SHARP } = CRAFT;
    expect(RAW.late).toBeGreaterThan(DRILLED.late);
    for (const key of ['start', 'read'] as const) expect([RAW[key] > DRILLED[key], DRILLED[key] > SHARP[key]]).toEqual([true, true]);
    for (const key of ['pack', 'trade'] as const) expect([RAW[key] < DRILLED[key], DRILLED[key] < SHARP[key]]).toEqual([true, true]);
    expect([0, 1, 2, 3].map((seen) => Number(repeatPp(seen).toFixed(1)))).toEqual([0.4, -0.6, -1.6, -2.6]);
  });
});

// ─── No 3D ───────────────────────────────────────────────────────────────────

const file = (name: string) => { const f = readFileSync(`public/maps3d/${name}`); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };
function stageOf(mapId: MapId): { meta: MapMeta; world: EngineWorld } {
  const world = new EngineWorld(unpackWorld(gunzipSync(new Uint8Array(file(`${mapId}_engine.bin`)))), trianglesOf(file(`${mapId}.bin`)));
  const stage: Stage = { world, ground: new Ground(world, mapId) };
  return { world, meta: { ...JSON.parse(readFileSync(`public/maps3d/${mapId}_meta.json`, 'utf8')) as MapMeta, stage } };
}
/** Um round de compra cheia dos dois lados, com esta jogada e nada mais. */
function buyRound(play: Play, seed: number, mastery: PlayMastery = 'DRILLED', spots?: Partial<Record<PlayerRole, string>>, board: TeamBoard = { plays: [{ id: play.id, mastery, spots }] }): LiveMatchState {
  const m = createLiveMatchFromLineups({
    id: `j${seed}`, mapId: play.mapId, seed, stageLabel: '', userMorale: 70, user: line('u'), rival: line('r'), startRound: 1,
    opponent: { id: 'x', name: 'X', tag: 'X' } as never, board,
  });
  return startNextRound({
    ...m, roundPhase: 'ended', round: 5, scoreTR: 3, scoreCT: 2, userSide: play.side, roundLog: [],
    units: m.units.map((u) => ({ ...u, side: u.id.startsWith('u') === (play.side === 'TR') ? 'TR' : 'CT', money: 16_000, alive: true, hp: 100 })),
  });
}

it('o boneco sai para onde a prancheta mostra, com o lugar que o técnico trocou', () => {
  for (const mapId of MAP_IDS) for (const side of ['TR', 'CT'] as const) {
    const [play] = playsOf(mapId, side);
    const spots = { LURKER: playsOf(mapId, side)[1].men.ENTRY[0] };
    const m = buyRound(play, 3, 'DRILLED', spots);
    for (const u of m.units.filter((x) => x.side === side)) expect(u.route.at(-1) ?? u.targetLandmark, `${play.id} ${u.role}`).toBe(playWay(play, m.play!.men[u.id], spots)[0]);
  }
});

/** Onde a granada abre, com os quiques, saindo da mão de quem repete o arremesso. */
function landing(st: Stage, line: LineUp): { x: number; y: number; z: number } | undefined {
  const s = createSim(st.world, 1, [{ side: 'TR', skill: 80, gun: 'AK-47', armor: 'none', cell: line.cell, nades: [line.kind] }]);
  repeat(s, s.bots[0], line);
  let last: { x: number; y: number; z: number } | undefined;
  for (let k = 0; k < 15 / TICK && s.nades.length; k++) {
    last = { ...s.nades[0] };
    s.t = ++s.tick * TICK;
    flyNades(st, s, TICK, { damage: () => {}, kill: () => {}, shot: () => {} });
  }
  return line.kind === 'smoke' ? s.smokes[0] : line.kind === 'molotov' ? s.fires[0] : last;
}

describe('a jogada na engine', () => {
  it.each(MAP_IDS)('%s: cada granada prometida tem um lugar de onde ela cai no callout, a do stack sai do posto e a fumaça não apaga o nosso fogo', (mapId) => {
    const { meta, world } = stageOf(mapId);
    for (const { id, kind, men, nades } of MAP_PLAYS[mapId]) {
      expect(PLAY_THROWS[id], id).toHaveLength(nades.length);
      const ends = nades.map((nade, k) => {
        const line = playThrow(world, nade, PLAY_THROWS[id][k]);
        const end = landing(meta.stage!, line), at = world.at(world.anchor(nade.at));
        expect(Math.hypot(world.cellX(line.cell) - line.x, world.cellZ(line.cell) - line.z), `${id}: ${nade.by} ${nade.kind}`).toBeLessThan(0.4);
        expect(end && Math.hypot(end.x - at.x, end.z - at.z), `${id}: ${nade.by} ${nade.kind} ${nade.at}`).toBeLessThan(8);
        if (kind === 'STACK') expect(world.reach(line.cell)[world.nodeOf[world.anchor(men[nade.by][0])]], `${id}: ${nade.by} longe do posto`).toBeLessThan(12);
        return { ...nade, ...end! };
      });
      for (const fire of ends) for (const smoke of ends) if (fire.kind === 'molotov' && smoke.kind === 'smoke' && fire.early === smoke.early) expect(Math.hypot(fire.x - smoke.x, fire.z - smoke.z), `${id}: fogo na fumaça`).toBeGreaterThan(SMOKE_R);
    }
  });

  it.each<MapId>(['de_mirage', 'de_nuke'])('%s: as granadas que ela promete saem da mão certa e caem no lugar, e o plant é no bomb dela', (mapId) => {
    const { meta, world } = stageOf(mapId);
    let [asked, thrown, own, plants, right] = [0, 0, 0, 0, 0];
    // Um round por jogada dá umas vinte granadas, e ali uma só já muda o resultado.
    for (const seed of [11, 12, 13, 14]) for (const play of MAP_PLAYS[mapId]) {
      let m = buyRound(play, seed);
      const seen = new Map<number, { kind: UtilityId; by: number; x: number; z: number }>();
      // Só conta a granada cuja hora chegou com o dono vivo.
      const due = new Map<string, Set<string>>();
      while (m.roundPhase !== 'ended') {
        m = tickLiveMatch(m, 0.2, meta);
        for (const n of m.sim?.nades ?? []) seen.set(n.id, n);
        for (const step of Object.keys(m.play!.done ?? {})) if (!due.has(step)) due.set(step, new Set(m.units.filter((u) => u.alive).map((u) => m.play!.men[u.id])));
      }
      const owed = play.nades.filter((nade, k) => {
        // No stack cada porta tem a sua hora, e na retomada a fumaça sai antes da flash.
        const hour = `DOOR${k}`;
        return due.get(nade.early ? 'EARLY' : play.kind === 'STACK' || due.has(hour) ? hour : 'DOOR')?.has(nade.by);
      });
      // Uma granada no ar cumpre uma promessa só: primeiro a de quem prometeu, depois a de quem jogou por outro.
      const air = new Set(seen.values());
      const kept = (nade: PlayNade, mine: boolean): boolean => {
        const at = world.at(world.anchor(nade.at));
        const off = (n: { x: number; z: number }) => Math.hypot(n.x - at.x, n.z - at.z);
        const [hit] = [...air].filter((n) => n.kind === nade.kind && off(n) < 9 && (!mine || m.play!.men[m.units[n.by].id] === nade.by)).sort((a, b) => off(a) - off(b));
        return !!hit && air.delete(hit);
      };
      const rest = owed.filter((nade) => !kept(nade, true));
      asked += owed.length;
      own += owed.length - rest.length;
      thrown += owed.length - rest.filter((nade) => !kept(nade, false)).length;
      if (play.side === 'CT' || !play.site || !m.c4Site) continue;
      plants++;
      right += Number(m.c4Site === play.site);
    }
    expect(asked).toBeGreaterThan(60);
    expect(thrown / asked).toBeGreaterThan(0.88);
    expect(own / asked).toBeGreaterThan(0.84);
    expect(plants).toBeGreaterThan(8);
    expect(right).toBe(plants);
  }, 120_000);

  it('a partida conta como a jogada saiu: crua perde granada e atrasa, afiada leva quase todas e sai junto', () => {
    const { meta } = stageOf('de_mirage');
    const sum = (mastery: PlayMastery) => {
      const all = { asked: 0, out: 0, late: 0 };
      for (const seed of [21, 22, 23, 24, 25]) for (const play of playsOf('de_mirage', 'TR')) {
        let m = buyRound(play, seed, mastery);
        while (m.roundPhase !== 'ended') m = tickLiveMatch(m, 0.2, meta);
        const { run } = m.roundLog[0].facts!;
        expect(run!.out).toBeLessThanOrEqual(run!.asked);
        expect(run!.asked).toBeLessThanOrEqual(play.nades.length);
        all.asked += run!.asked; all.out += run!.out; all.late = Math.max(all.late, run!.late ?? 0);
      }
      return all;
    };
    const [raw, sharp] = [sum('RAW'), sum('SHARP')];
    expect(raw.out / raw.asked).toBeLessThan(0.65);
    expect(sharp.out / sharp.asked).toBeGreaterThan(0.75);
    expect([raw.late >= 3, sharp.late]).toEqual([true, 0]);
  }, 120_000);

  it('o que organizar os cinco já rende sai da força do nosso duelo, igual da jogada crua à afiada, e a do rival não muda', () => {
    const { meta } = stageOf('de_nuke');
    for (const side of ['TR', 'CT'] as const) {
      const [play] = playsOf('de_nuke', side);
      const skills = (plays: TeamBoard['plays']) => {
        let m = buyRound(play, 6, undefined, undefined, { plays });
        while (m.roundElapsedSec < 3) m = tickLiveMatch(m, 0.2, meta);
        return m.units.map((u, i) => ({ ours: u.side === side, skill: m.sim!.bots[i].skill }));
      };
      const loose = skills([]);
      const cut = (['RAW', 'DRILLED', 'SHARP'] as const).map((mastery) => skills([{ id: play.id, mastery }]).map(({ ours, skill }, i) => ({ ours, by: loose[i].skill - skill })));
      for (const { ours, by } of cut.flat()) expect(by, side).toBeCloseTo(ours ? cut[0].find((c) => c.ours)!.by : 0, 6);
      expect(Math.sign(cut[0].find((c) => c.ours)!.by), side).toBe(Math.sign(fieldPp(play)));
    }
  });

  it('na Dust2, quem segura a escada do varandão chega por trás dela, e não pelo meio atrás de uma granada', () => {
    const { meta, world } = stageOf('de_dust2');
    const middle: string[] = [];
    let arrived = 0;
    for (const id of ['dust2-ct-long', 'dust2-ct-retake']) for (let seed = 1; seed <= 8; seed++) {
      let m = buyRound(playById(id)!, seed);
      const i = m.units.findIndex((u) => m.play!.men[u.id] === 'IGL');
      for (let at = ''; at !== 'ShortStairs' && at !== 'Middle' && m.roundPhase === 'setup' && m.units[i].alive;) {
        m = tickLiveMatch(m, 0.2, meta);
        at = world.landmarkOf(m.sim!.bots[i].cell);
        if (at === 'Middle') middle.push(`${id} ${seed}`);
        arrived += Number(at === 'ShortStairs');
      }
    }
    expect(middle).toEqual([]);
    expect(arrived).toBe(16);
  });

  it('a isca ainda engana agora que o CT só roda quando percebe, e ele só percebe depois que o time saiu', () => {
    const { meta } = stageOf('de_mirage');
    const play = playsOf('de_mirage', 'TR').find((p) => p.kind === 'FAKE')!;
    let [tested, fooled] = [0, 0];
    const lag: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      let m = buyRound(play, seed);
      while (m.roundPhase !== 'ended') {
        m = tickLiveMatch(m, 0.2, meta);
        // Enquanto ninguém percebeu, a defesa não roda para o bomb de verdade.
        if ((m.noticedClockSec ?? null) === null) expect(m.ctRotated ?? false).toBe(false);
      }
      const call = m.calls?.[0];
      if (!call) continue;
      expect(call).toMatchObject({ call: 'FAKE', rehearsed: true, site: play.site });
      if (call.testedAt !== null) tested++;
      fooled += call.fooled.length;
      if (call.noticedAt === null) continue;
      lag.push(call.noticedAt - call.at);
    }
    // Quem já está vendo o time perceber na hora faz parte; no comum, ele leva uns segundos.
    expect(Math.min(...lag)).toBeGreaterThanOrEqual(0);
    expect(lag.sort((a, b) => a - b)[Math.floor(lag.length / 2)]).toBeGreaterThan(1);
    expect(tested).toBeGreaterThan(1);
    expect(fooled).toBeGreaterThan(0);
    expect(lag.length).toBeGreaterThan(5);
  }, 60_000);

  it('save de antes das jogadas, gravado no meio de um round, abre e segue sem jogada nenhuma', () => {
    const { meta } = stageOf('de_mirage');
    const [play] = playsOf('de_mirage', 'TR');
    const spots = (list: readonly string[]) => Object.fromEntries(list.map((spot, i) => [`u${i}`, spot]));
    const board = { spots: { TR: spots(MAP_UNIT_POSITIONS.de_mirage.tr), CT: spots(MAP_UNIT_POSITIONS.de_mirage.ct) }, ctSetup: 'RETAKE_HEAVY', trSetup: 'FAST_EXEC', anchors: { A: 'u3', B: 'u4' } } as TeamBoard;
    let m = buyRound(play, 4, undefined, undefined, board);
    while (m.roundElapsedSec < 30) m = tickLiveMatch(m, 0.2, meta);
    // O pedido de granada só dizia o quê e onde, e o boneco não guardava onde travou.
    const { bots } = m.sim!;
    m = JSON.parse(JSON.stringify({ ...m, sim: { ...m.sim, asks: [{ side: 'TR', kind: 'smoke', landmark: play.nades[0].at }], bots: bots.map((b) => ({ ...b, stuckX: undefined, stuckZ: undefined })) } })) as LiveMatchState;
    const { round } = m;
    // A engine abre no primeiro passo do round, e o passo que fecha o anterior pode parar bem na virada.
    while (m.round < round + 2 || !m.sim) {
      m = tickLiveMatch(m, 0.2, meta);
      expect(m.play ?? null).toBeNull();
    }
    expect(m.roundLog.length).toBe(2);
    expect(m.sim!.asks.every((ask) => ask.side)).toBe(true);
  }, 60_000);
});
