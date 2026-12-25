import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { LiveMatchState, ReplayFrame, RoundKill } from '../../types.ts';
import * as audio from '../../audio/soundEngine.ts';
import type { CasterCue } from '../../audio/soundEngine.ts';
import { canWatch, clutchIntensity, killsBetween, newTracers, nextPov, povIndexFromKey, sampleReplay, stepPov } from './broadcast.ts';
import { clipFileName, clipSupport } from './clipRecorder.ts';
import { CombatEffects, flashExposure, GraffitiWall, LensOverlay, MAP_THEMES } from './cs2Effects.ts';
import type { MapGraffiti } from './cs2Effects.ts';
import { createLightUniforms } from './environment.ts';
import { createStickerMaterial } from './stickers.ts';
import { createStandaloneWeapon, STICKER_WEAPONS, ViewmodelRig, WEAPON_MODEL_IDS, WeaponLibrary } from './weapons3d.ts';
import type { WeaponSticker } from './weapons3d.ts';

const STICKER: WeaponSticker = { nick: 'vulko', tier: 'HOLO', clubColor: '#ff6a1a', majorLabel: 'Major Austin' };
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const list: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh) list.push(o); });
  return list;
}

describe('armas 3D', () => {
  it.each(WEAPON_MODEL_IDS)('%s: tem malha válida e libera tudo no dispose', (id) => {
    const weapon = createStandaloneWeapon(id, { hands: 'TR', sticker: STICKER });
    const meshes = meshesOf(weapon.group);
    expect(meshes.length).toBeGreaterThan(0);
    const size = new THREE.Box3().setFromObject(weapon.group).getSize(new THREE.Vector3());
    // Medida real: nem milímetros nem dezenas de metros.
    expect(Math.max(...size.toArray())).toBeGreaterThan(0.05);
    expect(Math.max(...size.toArray())).toBeLessThan(2.5);
    expect(weapon.sticker !== null).toBe(STICKER_WEAPONS.includes(id));

    const geometries = new Set(meshes.map((m) => m.geometry));
    const materials = new Set(meshes.flatMap((m) => [m.material].flat()));
    const freed = new Set<unknown>();
    for (const resource of [...geometries, ...materials]) {
      (resource as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', () => freed.add(resource));
    }
    weapon.dispose();
    expect(freed.size).toBe(geometries.size + materials.size);
    expect(weapon.group.children).toHaveLength(0);
  });

  it('a biblioteca reaproveita a geometria entre duas armas iguais', () => {
    const library = new WeaponLibrary();
    const [a, b] = [library.create('AK-47'), library.create('AK-47')];
    expect(meshesOf(a.group).map((m) => m.geometry)).toEqual(meshesOf(b.group).map((m) => m.geometry));
    library.dispose();
  });

  it('atirar dá coice, acende o clarão e volta ao repouso', () => {
    const library = new WeaponLibrary();
    const rig = new ViewmodelRig(library);
    const still = { speed: 0, yawRate: 0, pitchRate: 0 };
    rig.equip('AK-47', 'TR', STICKER);
    for (let i = 0; i < 60; i++) rig.update(1 / 60, still);
    expect(rig.busy).toBe(false);
    const flash = rig.weapon!.muzzle.children[0];
    rig.fire();
    rig.update(1 / 60, still);
    expect(rig.punch.pitch).toBeGreaterThan(0);
    expect(flash.visible).toBe(true);
    for (let i = 0; i < 180; i++) rig.update(1 / 60, still);
    expect(rig.punch.pitch).toBeCloseTo(0, 4);
    expect(flash.visible).toBe(false);
    rig.dispose();
    library.dispose();
  });
});

describe('stickers e grafites', () => {
  it('cada raridade tem material próprio', () => {
    const [paper, holo, gold] = (['PAPER', 'HOLO', 'GOLD'] as const).map((tier) => createStickerMaterial({ ...STICKER, tier }));
    expect(paper.metalness).toBeLessThan(holo.metalness);
    expect(holo.metalness).toBeLessThan(gold.metalness);
    for (const m of [paper, holo, gold]) {
      expect(m.map).toBeInstanceOf(THREE.Texture);
      m.map!.dispose();
      m.dispose();
    }
  });

  const graffiti = (id: string, extra: Partial<MapGraffiti> = {}): MapGraffiti => ({
    id, mapId: 'de_mirage', x: 1, y: 2, z: 3, normalX: 0, normalZ: 1, title: 'ACE', playerNick: 'vulko',
    majorName: 'Austin', iconKind: 'ACE', color: '#ff6a1a', ...extra,
  });

  it('a parede mostra só o mapa atual, atualiza e remove', () => {
    const light = createLightUniforms(null, MAP_THEMES.de_mirage);
    const wall = new GraffitiWall('de_mirage', light);
    wall.sync([graffiti('a'), graffiti('a'), graffiti('chao', { normalZ: 0 }), graffiti('nuke', { mapId: 'de_nuke' })]);
    expect(wall.count).toBe(2);
    const before = wall.group.getObjectByName('graffiti-a');
    const floor = wall.group.getObjectByName('graffiti-chao')!;
    expect(floor.rotation.x).toBeCloseTo(-Math.PI / 2);
    wall.sync([graffiti('a'), graffiti('chao', { normalZ: 0 })]);
    expect(wall.group.getObjectByName('graffiti-a')).toBe(before);
    wall.sync([graffiti('a', { title: 'CLUTCH', iconKind: 'icone-do-futuro' })]);
    expect(wall.count).toBe(1);
    expect(wall.group.getObjectByName('graffiti-a')).not.toBe(before);
    wall.dispose();
    expect(wall.group.children).toHaveLength(0);
    light.uLightTex.value.dispose();
  });
});

describe('efeitos', () => {
  const eye = v(0, 1, 0);

  it('smoke abre, a HE fura e ela some quando a simulação a retira', () => {
    const fx = new CombatEffects({ quality: 'low' });
    fx.setSmokes([{ id: 'Jungle', at: v(0, 0, 0) }]);
    for (let i = 0; i < 90; i++) fx.update(1 / 60, eye);
    const dense = fx.smokeAt(v(0, 0.5, 0));
    expect(dense).toBeGreaterThan(0.9);
    expect(fx.smokeAt(v(50, 0, 0))).toBe(0);
    expect(fx.explode(v(0.5, 0, 0))).toBe(1);
    for (let i = 0; i < 20; i++) fx.update(1 / 60, eye);
    expect(fx.smokeAt(v(0, 0.5, 0))).toBeLessThan(dense);
    fx.setSmokes([]);
    for (let i = 0; i < 180; i++) fx.update(1 / 60, eye);
    expect(fx.smokeCount).toBe(0);
    fx.dispose();
  });

  it('o véu da fumaça vai até onde os tufos tapam a tela', () => {
    const fx = new CombatEffects({ quality: 'high', metre: 1 });
    fx.setSmokes([{ id: 'Jungle', at: v(0, 0, 0) }]);
    for (let i = 0; i < 90; i++) fx.update(1 / 60, eye);
    // Medido nos tufos desenhados (raio 3,6 m), olhando de lado na altura do peito: a 3,6 m do centro a vista fica 97% tapada, a 4 m, 80%; a 5 m, 4%.
    expect(fx.veilAt(v(0, 1.2, 3.6))).toBeGreaterThan(0.35);
    expect(fx.veilAt(v(0, 1.2, 4))).toBeGreaterThan(0.35);
    expect(fx.veilAt(v(0, 1.2, 5))).toBeLessThan(0.35);
    // Quem está a 3,6 m do centro não está dentro dela: o véu é para a lente, não para o jogador.
    expect(fx.smokeAt(v(0, 1.2, 3.6))).toBeLessThan(0.1);
    fx.dispose();
  });

  it('o molotov acende o chão em volta e não tinge a rua de laranja', () => {
    for (const metre of [0.77, 1.3]) {
      const fx = new CombatEffects({ quality: 'low', metre });
      fx.setFire(v(0, 0, 0));
      for (let i = 0; i < 60; i++) fx.update(1 / 60, eye);
      const light = (fx as unknown as { fireLight: THREE.PointLight }).fireLight;
      // A conta de luz pontual do three.js: intensidade / d^decay, com a janela que zera no alcance.
      const at = (m: number) => {
        const d = m * metre;
        const window = light.distance > 0 ? Math.max(0, 1 - (d / light.distance) ** 4) ** 2 : 1;
        return (light.intensity / d ** light.decay) * window;
      };
      // O céu na sombra é ~1,5 em todos os mapas: a 2 m o fogo ainda aparece, a 7 m já não manda na cor da parede.
      expect(at(2)).toBeGreaterThan(2.5);
      expect(at(7)).toBeLessThan(0.5);
      fx.dispose();
    }
  });

  it('tiro, molotov e arremesso começam e terminam', () => {
    const fx = new CombatEffects({ quality: 'low' });
    const land = vi.fn();
    fx.shoot(v(0, 1, 0), v(10, 1, 0), { hit: true });
    fx.setFire(v(4, 0, 4));
    fx.toss(v(0, 1, 0), v(5, 0, 0), land, 0.5);
    fx.update(1 / 60, eye);
    expect(fx.liveTracers).toBe(1);
    expect(fx.burning).toBe(true);
    expect(fx.spriteCount).toBeGreaterThan(0);
    fx.setFire(null);
    for (let i = 0; i < 180; i++) fx.update(1 / 60, eye);
    expect(fx.liveTracers).toBe(0);
    expect(fx.burning).toBe(false);
    expect(land).toHaveBeenCalledTimes(1);
    fx.dispose();
    expect(fx.group.children).toHaveLength(0);
  });

  it('a flash cega de frente, quase nada de costas e nada de longe', () => {
    const forward = v(0, 0, -1);
    const front = flashExposure(eye, forward, v(0, 1, -3));
    expect(front).toBeGreaterThan(0.9);
    expect(flashExposure(eye, forward, v(0, 1, 3))).toBeLessThan(0.2);
    expect(flashExposure(eye, forward, v(0, 1, -90))).toBe(0);
  });

  it('a lente recebe o batimento do clutch', () => {
    const lens = new LensOverlay();
    lens.set({ heartbeat: 0.7, scope: 1 });
    expect(lens.material.uniforms.heartbeat.value).toBe(0.7);
    expect(lens.material.uniforms.scope.value).toBe(1);
    lens.dispose();
  });
});

describe('transmissão', () => {
  const unit = (id: string, side: 'TR' | 'CT', alive = true, kills = 0) => ({ id, side, alive, kills, hp: alive ? 100 : 0 });
  const match = (extra: object) => ({ units: [], roundKills: [], roundPhase: 'execute', ...extra }) as unknown as LiveMatchState;

  it('teclas 1 a 0 cobrem os dez jogadores', () => {
    expect([...'1234567890'].map(povIndexFromKey)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(povIndexFromKey('a')).toBeNull();
  });

  it('na morte a câmera vai ao companheiro com mais abates, e os botões pulam os mortos', () => {
    const units = [unit('a', 'TR', false), unit('b', 'TR', true, 1), unit('c', 'TR', true, 3), unit('d', 'CT', false), unit('e', 'CT')];
    expect(nextPov(match({ units }), 'a')).toBe('c');
    expect(stepPov(units, 'c', 1)).toBe('e');
    expect(stepPov(units, 'b', -1)).toBe('e');
  });

  it('contra gente a câmera não entra nos olhos do rival, até o time inteiro cair', () => {
    const five = (side: 'TR' | 'CT', alive: boolean[], extra = {}) => alive.map((up, i) => ({ ...unit(side + i, side, up, i), ...extra }));
    const all = [true, true, true, true, true];
    const online = (own: boolean[], rival = {}) => match({ units: [...five('TR', own), ...five('CT', all, rival)], tape: {}, roundKills: [{ killerId: 'CT2', victimId: 'TR0' }] });
    const some = online([false, true, false, false, false]);
    expect(some.units.map((_, i) => canWatch(some, i))).toEqual([false, true, false, false, false, false, false, false, false, false]);
    expect(nextPov(some, 'TR0')).toBe('TR1');
    const none = all.map(() => false);
    // O servidor ainda não abriu a visão: melhor ficar no corpo do que nos olhos de quem não se vê.
    expect(nextPov(online(none, { unseen: true }), 'TR0')).toBeNull();
    expect(nextPov(online(none), 'TR0')).toBe('CT2');
    // Fora do online nada muda.
    expect(canWatch({ ...some, tape: undefined }, 7)).toBe(true);
  });

  it('o coração só bate para quem está no clutch', () => {
    const m = match({ units: [unit('a', 'TR'), unit('b', 'CT')], clutch: { unitId: 'a', against: 3 }, roundClockSec: 20, c4State: 'carried' });
    expect(clutchIntensity(m, 'a')).toBeGreaterThan(0.4);
    expect(clutchIntensity(m, 'b')).toBe(0);
  });

  it('o replay interpola a posição, mas só mata no quadro do abate', () => {
    const frames: ReplayFrame[] = [{ t: 1, units: [[0, 0, 0, 100]] }, { t: 2, units: [[10, 0, 4, 0]] }];
    expect(sampleReplay(frames, 1.5).units[0]).toEqual([5, 0, 2, 100]);
    expect(sampleReplay(frames, 9).units[0][3]).toBe(0);
    const kills = [{ t: 1.2 }, { t: 1.8 }] as RoundKill[];
    expect(killsBetween(kills, 1.2, 1.8)).toEqual([kills[1]]);
  });

  it('cada disparo é contado uma vez, mesmo com a lista cheia ou recriada', () => {
    const [a, b, c, d]: [number, number][] = [[0, 5], [6, 1], [2, 7], [0, 5]];
    expect(newTracers([], [a])).toEqual([a]);
    expect(newTracers([a, b], [[0, 5], [6, 1]])).toEqual([]);
    expect(newTracers([a, b, c, d], [b, c, d, a])).toEqual([a]);
    expect(newTracers([a, b], [])).toEqual([]);
  });

  it('sem captureStream o clipe vira foto, e o nome do arquivo sai limpo', () => {
    expect(clipSupport(null)).toBe('photo');
    expect(clipSupport({} as HTMLCanvasElement)).toBe('photo');
    expect(clipFileName(['RTM', 'Round 7', 'Ação'], 'webm')).toBe('rtm-round-7-acao.webm');
  });
});

describe('soundEngine', () => {
  afterEach(() => {
    audio.stopBroadcastAudio();
    vi.unstubAllGlobals();
  });

  it('sem AudioContext, tiros, arena e caster são silenciosos', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(() => {
      (Object.keys(audio.SHOT_VOICES) as audio.ShotSoundId[]).forEach((id) => audio.playWeaponShot(id, 0.4));
      audio.startArenaAmbience('rio', 15000);
      audio.setArenaTension(1);
      audio.reactArena('ACE', 15000);
      audio.playHeartbeat(0.8);
      audio.playFlashbang(1);
      audio.playCasterCue({ id: 'x', text: 'fala', hype: 'HIGH', at: 0 });
    }).not.toThrow();
    expect(audio.currentArenaTheme()?.id).toBe('rio');
  });

  it('cada cidade tem o seu som, e a paixão da sede pesa na reação', () => {
    expect(audio.resolveArenaTheme({ venueId: 'bootcamp', arenaLabel: 'Accor Arena', city: 'Paris' }).id).toBe('paris');
    expect(audio.resolveArenaTheme({ venueId: 'cologne', arenaLabel: '', city: '' }).id).toBe('cologne');
    expect(audio.resolveArenaTheme(null).id).toBe('bootcamp');
    const { rio, malta } = audio.ARENA_THEMES;
    expect(audio.arenaReaction('ACE', rio, 15000)).toBeGreaterThan(audio.arenaReaction('ACE', malta, 15000));
    expect(audio.arenaReaction('ACE', rio, 0)).toBe(0);
  });

  it('o coração acelera com a tensão', () => {
    expect(audio.heartbeatIntervalSec(1)).toBeLessThan(audio.heartbeatIntervalSec(0));
  });

  it('a fila do caster prioriza, corta na fala lendária e descarta fala velha', () => {
    const cue = (id: string, hype: CasterCue['hype'], at = 0): CasterCue => ({ id, text: id, hype, at });
    const queue = new audio.CasterQueue();
    expect(queue.push(cue('baixa', 'LOW'))).toBe(true);
    expect(queue.push(cue('baixa', 'LOW'))).toBe(false);
    queue.push(cue('alta', 'HIGH'));
    expect(queue.tick(0)).toMatchObject({ cue: { id: 'alta' }, started: true });
    expect(queue.tick(100)).toMatchObject({ cue: { id: 'alta' }, started: false });
    queue.push(cue('ace', 'LEGENDARY', 200));
    expect(queue.tick(200)).toMatchObject({ cue: { id: 'ace' }, started: true });
    // A baixa venceu enquanto as outras estavam no ar.
    expect(queue.tick(6000)).toEqual({ cue: null, started: false });
  });
});
