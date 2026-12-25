// O coice que se vê: a rajada sobe, puxa para o lado e volta, sem brigar com a mira da engine.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HANDS_85, steer, trigger } from '../cs/combat.ts';
import type { Shot } from '../cs/combat.ts';
import { climbAt, GUNS } from '../cs/guns.ts';
import { createSim, TICK } from '../cs/state.ts';
import { HAND, Recoil, spraySide } from './recoil.ts';
import { ViewmodelRig, WeaponLibrary } from './weapons3d.ts';
import type { WeaponModelId } from './weapons3d.ts';

const DT = 1 / 60;
const DEG = 180 / Math.PI;
type GunId = keyof typeof GUNS;

/** Dois bots parados a 12 m, só com a mão e o gatilho da engine: a mira de quem atira, bala a bala, contra a linha em que ela assentou antes de atirar. */
function duel(gun: GunId, shots: number): { aim: number; lift: number }[] {
  const flat = { cellX: () => 0, cellY: () => 0, cellZ: (cell: number) => cell * 12 };
  const sim = createSim(flat as never, 7, ([['TR', 0], ['CT', 1]] as const).map(([side, cell]) => ({ side, cell, skill: 85, gun, armor: 'none' as never, yaw: cell * Math.PI })));
  const [b] = sim.bots;
  Object.assign(b, { foe: 1, burst: shots, pull: HANDS_85.pull, high: false, scoped: true, mode: 'fight' });
  b.vis[1] = 3;
  const aim = () => {
    sim.t += TICK;
    b.foeSeen = sim.t;
    // Sem o tremor da mão: aqui só interessa o coice.
    b.errYaw = b.errPitch = 0;
    steer(sim, b, TICK);
    return b.pitch;
  };
  // Primeiro a mira chega no peito do alvo com o dedo fora do gatilho, senão a descida dela até lá contaria como coice.
  let line = 0;
  for (let n = 0; n < 60; n++) { const pitch = aim(); if (n >= 30) line += pitch / 30; }
  const recoil = new Recoil();
  recoil.load(gun);
  const out: Shot[] = [];
  const seen: { aim: number; lift: number }[] = [];
  for (let n = 0; n < 300 && out.length < shots; n++) {
    const pitch = aim() - line;
    recoil.step(TICK / 2);
    recoil.step(TICK / 2);
    const before = out.length;
    trigger(sim, b, TICK, out);
    for (let k = before; k < out.length; k++) {
      seen.push({ aim: pitch, lift: recoil.lift });
      recoil.fire();
    }
  }
  return seen;
}

describe('a rajada', () => {
  it('a mão é a da engine', () => {
    expect(HAND).toEqual({ pull: HANDS_85.pull, snap: HANDS_85.snap });
  });

  it.each(['AK-47', 'M4A4', 'M4A1-S', 'Galil', 'FAMAS', 'MP9'] as GunId[])('%s: a engine baixa a mira para segurar o spray, e o desenho fica na linha da bala', (gun) => {
    const seen = duel(gun, 10);
    expect(seen).toHaveLength(10);
    const low = Math.min(...seen.map((s) => s.aim)) * DEG;
    // A mira da engine desce de verdade: sem isto o teste não prova nada.
    expect(low).toBeLessThan(-climbAt(GUNS[gun], 9) * HAND.pull * DEG * 0.7);
    for (const s of seen) expect(Math.abs(s.aim + s.lift) * DEG).toBeLessThan(0.4);
  });

  /** Solta `shots` balas na cadência da arma e devolve subida e lado, em graus, na hora de cada uma. */
  const spray = (id: GunId, shots: number) => {
    const recoil = new Recoil();
    recoil.load(id);
    const path: { rise: number; drift: number; force: number }[] = [];
    let next = 0;
    let t = 0;
    for (; path.length < shots; t += DT) {
      if (t >= next) {
        next += GUNS[id].cycle;
        const force = recoil.fire();
        path.push({ rise: recoil.rise * DEG, drift: recoil.drift * DEG, force });
      }
      recoil.step(DT);
    }
    return { recoil, path };
  };

  it('a primeira bala bate mais, as seguintes sobem, e nenhuma é cópia da anterior', () => {
    const { path } = spray('AK-47', 8);
    expect(path[0].force).toBeGreaterThan(Math.max(...path.slice(1).map((p) => p.force)));
    for (let n = 1; n < path.length; n++) expect(Math.abs(path[n].force - path[n - 1].force)).toBeGreaterThan(0.01);
    expect(path[0].rise).toBe(0);
    expect(path[3].rise).toBeGreaterThan(1.5);
    expect(path[7].rise).toBeGreaterThan(path[3].rise);
  });

  it('puxa para o lado no desenho da arma: a AK sobe reta, foge para a direita e volta longe para a esquerda', () => {
    const { path } = spray('AK-47', 24);
    expect(Math.abs(path[2].drift)).toBeLessThan(0.5);
    expect(path[15].drift).toBeLessThan(-1.5);
    expect(path[23].drift).toBeGreaterThan(1);
    expect(spraySide('Desert Eagle', 5)).toBe(0);
  });

  it('volta quando o dedo solta, e o replay repete o mesmo coice', () => {
    const [a, b] = [spray('AK-47', 12), spray('AK-47', 12)];
    expect(a.path).toEqual(b.path);
    expect(a.recoil.firing).toBe(true);
    for (let t = 0; t < 0.6; t += DT) a.recoil.step(DT);
    expect(a.recoil.firing).toBe(false);
    expect(a.recoil.shots).toBe(0);
    for (const left of [a.recoil.rise, a.recoil.drift, a.recoil.lift]) expect(Math.abs(left) * DEG).toBeLessThan(0.35);
  });

  it('arma pesada sobe mais que a leve, e trocar de arma começa outra rajada', () => {
    const top = (id: GunId) => Math.max(...spray(id, 10).path.map((p) => p.rise));
    expect(top('AK-47')).toBeGreaterThan(top('M4A4'));
    expect(top('M4A4')).toBeGreaterThan(top('MP9'));
    const { recoil } = spray('AK-47', 6);
    recoil.load('USP-S');
    expect(recoil.shots).toBe(0);
  });
});

describe('a arma na mão, atirando', () => {
  const library = new WeaponLibrary();
  const still = { speed: 0, yawRate: 0, pitchRate: 0 };

  /** Rajada em primeira pessoa com a mão da engine por baixo: câmera em graus (com a mira junto) e quanto a boca do cano saiu, em metros, de onde estaria sem atirar. */
  function fire(id: WeaponModelId, shots: number, speed = 0) {
    const input = { ...still, speed };
    // Duas mãos iguais, no mesmo balanço de quem respira e anda: só uma atira.
    const [rig, calm] = [0, 1].map(() => {
      const hands = new ViewmodelRig(library);
      hands.equip(id, 'TR');
      hands.settle();
      for (let n = 0; n < 90; n++) hands.update(DT, input);
      return hands;
    });
    const muzzle = (hands: ViewmodelRig) => { hands.group.updateMatrixWorld(true); return hands.weapon!.muzzle.getWorldPosition(new THREE.Vector3()); };
    const gun = GUNS[id as GunId];
    const recoil = new Recoil();
    recoil.load(id);
    const frames: { camera: number; aim: number; off: number; up: number }[] = [];
    let [left, next] = [shots, 0];
    for (let t = 0; t < gun.cycle * shots + 1.2; t += DT) {
      if (left && t >= next) {
        left--;
        next += gun.cycle;
        rig.fire();
        recoil.fire();
      }
      recoil.step(DT);
      rig.update(DT, input);
      calm.update(DT, input);
      const [now, rest] = [muzzle(rig), muzzle(calm)];
      frames.push({ aim: -recoil.lift * DEG, camera: (-recoil.lift + rig.lift + rig.punch.pitch) * DEG, off: now.distanceTo(rest), up: now.y - rest.y });
    }
    rig.dispose();
    calm.dispose();
    return frames;
  }

  it('no spray a câmera segura a vista: não afunda com a mira da engine', () => {
    const frames = fire('AK-47', 10);
    const lowest = Math.min(...frames.map((f) => f.aim));
    expect(lowest).toBeLessThan(-6);
    // Desce só a metade: o resto é a arma subindo na tela.
    expect(Math.min(...frames.map((f) => f.camera))).toBeGreaterThan(lowest * 0.55);
  });

  it('a arma sobe na tela com a rajada e volta ao lugar', () => {
    const [tap, burst] = [fire('AK-47', 1), fire('AK-47', 10)];
    const top = (frames: { up: number }[]) => Math.max(...frames.map((f) => f.up));
    expect(top(tap)).toBeGreaterThan(0.01);
    expect(top(burst)).toBeGreaterThan(top(tap) * 1.3);
    for (const frames of [tap, burst]) expect(frames[frames.length - 1].off).toBeLessThan(0.004);
  });

  it('a AWP bate mais forte e demora mais a descer que a AK; correndo, a mesma arma pula mais', () => {
    const [ak, awp, running] = [fire('AK-47', 1), fire('AWP', 1), fire('AK-47', 1, 1)];
    const top = (frames: { up: number }[]) => Math.max(...frames.map((f) => f.up));
    const above = (frames: { up: number }[]) => frames.filter((f) => f.up > top(frames) / 2).length * DT;
    expect(top(awp)).toBeGreaterThan(top(ak) * 1.4);
    expect(above(awp)).toBeGreaterThan(above(ak) * 1.4);
    expect(top(running)).toBeGreaterThan(top(ak) * 1.1);
  });
});
