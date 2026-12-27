// O soldado fora da cena: passo nas velocidades da engine em oito direções, mira, tranco, recarga e queda.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GUNS } from '../../cs/guns.ts';
import { parseOpenModel } from '../openModels.ts';
import { SoldierBody } from '../players3d.ts';
import type { BodyPose, Surroundings } from '../players3d.ts';
import { Recoil } from '../recoil.ts';
import { EYE_LOW, EYE_STAND, LAID } from './pose.ts';
import type { Hold } from './pose.ts';

const file = readFileSync(new URL('../../../../../public/models/characters/operators.glb', import.meta.url));
const glb = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const length = new DataView(glb).getUint32(12, true);
const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length)));
for (const mesh of doc.meshes) for (const primitive of mesh.primitives) delete primitive.material;
new Uint8Array(glb, 20, length).set(new TextEncoder().encode(JSON.stringify(doc).padEnd(length)));
const gltf = parseOpenModel(glb);

const RIFLE: Hold = { kind: 'rifle', right: [0, -0.05, 0.02], left: [0, 0, -0.3], butt: [0, -0.03, 0.29], mag: [0, -0.12, -0.1] };
const DT = 1 / 60;

async function soldier(vary = 0.5) {
  const material = new THREE.MeshStandardMaterial();
  const pair = [material, material];
  const body = new SoldierBody({ gltf: await gltf, materials: { TR: material, CT: material }, xray: { TR: pair, CT: pair } } as never, vary);
  body.pose.setHold(RIFLE);
  const holder = new THREE.Group().add(body.root);
  const at = (name: string) => {
    holder.updateMatrixWorld(true);
    return body.root.getObjectByName(`mixamorig${name}`)!.getWorldPosition(new THREE.Vector3());
  };
  /** Anda no mundo a `v` m/s, para `move` em relação ao olhar. */
  const walk = (seconds: number, v: number, move: number, pose: Partial<BodyPose> = {}, each?: () => void) => {
    const yaw = holder.rotation.y;
    const [vx, vz] = [Math.sin(yaw + move) * v, Math.cos(yaw + move) * v];
    for (let t = 0; t < seconds; t += DT) {
      holder.position.x += vx * DT;
      holder.position.z += vz * DT;
      body.update(DT, v, 0, true, { crouch: 0, strafe: 0, move, yaw, vx, vz, ...pose });
      each?.();
    }
  };
  return { body, holder, at, walk };
}

describe('gente parada', () => {
  it('parado há segundos ele olha para o lado com a arma na linha, e no tiro o rosto volta na hora', async () => {
    const { body, holder, walk } = await soldier();
    const face = () => {
      holder.updateMatrixWorld(true);
      const q = body.root.getObjectByName('mixamorigHead')!.getWorldQuaternion(new THREE.Quaternion());
      const v = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      return Math.atan2(v.x, v.z);
    };
    walk(1.5, 0, 0);
    const ahead = face();
    const off = () => Math.abs(face() - ahead);
    let most = 0;
    let turned = 0;
    walk(12, 0, 0, {}, () => { most = Math.max(most, off()); turned += off() > 0.2 ? DT : 0; });
    expect(most).toBeGreaterThan(0.3);
    expect(most).toBeLessThan(0.7);
    // É uma olhada: na maior parte do tempo o rosto está na mira.
    expect(turned).toBeLessThan(4);
    for (let t = 0; t < 8 && off() < 0.3; t += DT) walk(DT, 0, 0);
    expect(off()).toBeGreaterThanOrEqual(0.3);
    body.pose.shoot();
    walk(0.2, 0, 0);
    expect(off()).toBeLessThan(0.12);
  });
});

describe('flash', () => {
  it('cego, a mão esquerda tapa os olhos, a direita segue na arma, e depois as duas voltam', async () => {
    const { at, walk } = await soldier();
    walk(0.5, 0, 0);
    const [left, right] = [at('LeftHand'), at('RightHand')];
    walk(0.4, 0, 0, { blind: true });
    expect(at('LeftHand').distanceTo(at('Head').add(new THREE.Vector3(0, 0.09, 0.1)))).toBeLessThan(0.2);
    expect(at('RightHand').distanceTo(right)).toBeLessThan(0.15);
    walk(1.2, 0, 0);
    expect(at('LeftHand').distanceTo(left)).toBeLessThan(0.04);
  });

  it('correndo de faca o braço sobe e desce sem pular de lado', async () => {
    const { body, holder, at, walk } = await soldier();
    body.pose.setHold({ kind: 'knife', right: [0, 0, 0], left: null, butt: [0, 0, 0.1], mag: [0, 0, 0] });
    walk(1, 6.3, 0);
    let [last, jump] = [holder.worldToLocal(at('LeftHand')), 0];
    const step = () => {
      const now = holder.worldToLocal(at('LeftHand'));
      jump = Math.max(jump, now.distanceTo(last));
      last = now;
    };
    walk(0.5, 6.3, 0, { blind: true }, step);
    walk(1.2, 6.3, 0, {}, step);
    expect(jump).toBeLessThan(0.17);
  });
});

describe('troca de arma', () => {
  const NADE: Hold = { kind: 'grenade', right: [0, 0, 0], left: null, butt: [0, 0, 0.1], mag: [0, 0, 0] };
  const KNIFE: Hold = { kind: 'knife', right: [0, 0, 0], left: null, butt: [0, 0, 0.1], mag: [0, 0, 0] };
  /** O maior salto dos pulsos entre dois quadros, em metros. */
  const watch = (at: (name: string) => THREE.Vector3) => {
    let last: THREE.Vector3[] | null = null;
    const seen = { jump: 0, step: () => {
      const now = ['LeftHand', 'RightHand'].map(at);
      last?.forEach((p, n) => { seen.jump = Math.max(seen.jump, p.distanceTo(now[n])); });
      last = now;
    } };
    return seen;
  };

  // A engine escreve o arremesso e a troca no mesmo instante: no quadro, qualquer um dos dois pode chegar antes.
  for (const lag of [-2, -1, 0, 1, 2]) {
    it(`arremesso: a troca chega ${lag} quadros depois da granada sair, e a arma volta para a mão sem salto`, async () => {
      const { body, at, walk } = await soldier();
      body.pose.setHold(NADE);
      walk(0.6, 0, 0);
      const wrists = watch(at);
      const release = 24;
      body.pose.throwIn(release * DT);
      let [frame, left, early] = [0, 0, 0];
      walk(1.4, 0, 0, {}, () => {
        // O rifle não aparece na mão que ainda está arremessando.
        if (frame >= release + lag && !left && body.pose.armed) early++;
        if (++frame === release + lag) body.pose.setHold(RIFLE);
        if (body.pose.thrown) left ||= frame;
        wrists.step();
      });
      expect(early).toBe(0);
      expect(Math.abs(left - release)).toBeLessThanOrEqual(1);
      expect(body.pose.thrown).toBe(false);
      expect(wrists.jump).toBeLessThan(0.15);
    });
  }

  it('granada recém-tirada e o aviso em cima da hora: o braço arma e solta na hora certa, sem salto', async () => {
    const { body, at, walk } = await soldier();
    walk(0.6, 0, 0);
    const wrists = watch(at);
    wrists.step();
    body.pose.setHold(NADE);
    let [frame, left] = [0, 0];
    const step = () => {
      frame++;
      if (body.pose.thrown) left ||= frame;
      wrists.step();
    };
    walk(20 * DT - 0.001, 0, 0, {}, step);
    body.pose.throwIn(8 * DT);
    walk(0.6, 0, 0, {}, step);
    expect(Math.abs(left - 28)).toBeLessThanOrEqual(1);
    // O chicote do arremesso passa de 10 m/s: mais que isso é salto.
    expect(wrists.jump).toBeLessThan(0.2);
  });

  it('da faca para o rifle os braços chegam aos poucos, com a arma presa à mão direita', async () => {
    const { body, holder, at, walk } = await soldier();
    body.pose.setHold(KNIFE);
    walk(0.6, 0, 0);
    const wrists = watch(at);
    wrists.step();
    body.pose.setHold(RIFLE);
    const reach: number[] = [];
    walk(0.8, 0, 0, {}, () => {
      wrists.step();
      reach.push(holder.worldToLocal(at('RightHand')).distanceTo(body.pose.weaponAt));
    });
    expect(wrists.jump).toBeLessThan(0.1);
    expect(Math.max(...reach) - Math.min(...reach)).toBeLessThan(0.01);
  });
});

describe('passo nas velocidades da engine', () => {
  // Faca, AK, AK no shift e AK agachado.
  for (const [name, v, crouch] of [['faca', 6.35, 0], ['AK', 5.46, 0], ['shift', 2.84, 0], ['agachado', 1.86, 1]] as const) {
    it(`${name}: em oito direções o pé de apoio fica no lugar`, async () => {
      for (let k = 0; k < 8; k++) {
        const { holder, at, walk } = await soldier();
        holder.rotation.y = 0.6;
        const move = (k * Math.PI) / 4;
        walk(1.5, v, move, { crouch });
        // Apoio: o meio da sola a menos de 1,5 cm do ponto mais baixo dela, como em players3d.feet.test.ts.
        const soles: THREE.Vector3[][] = [[], []];
        walk(1.6, v, move, { crouch }, () => ['Left', 'Right'].forEach((side, n) => soles[n].push(at(`${side}Foot`).add(at(`${side}ToeBase`)).multiplyScalar(0.5))));
        let [slip, still] = [0, 0];
        for (const sole of soles) {
          const low = Math.min(...sole.map((p) => p.y)) + 0.015;
          for (let i = 1; i < sole.length; i++) {
            if (sole[i].y > low || sole[i - 1].y > low) continue;
            slip += Math.hypot(sole[i].x - sole[i - 1].x, sole[i].z - sole[i - 1].z) / DT;
            still++;
          }
          // Nem no voo o pé salta: o mais rápido que ele anda é perto do dobro do corpo.
          const jump = Math.max(...sole.slice(1).map((p, i) => p.distanceTo(sole[i]) / DT));
          expect.soft(jump, `${name} ${k * 45}° salto`).toBeLessThan(v * 2.6 + 3);
        }
        expect(still, `${name} ${k * 45}°`).toBeGreaterThan(8);
        expect(slip / still, `${name} ${k * 45}°`).toBeLessThan(0.35);
      }
    });
  }
});

/** Anda como a engine: velocidade, mira e agachar mudam aos poucos, com `v` m/s para `dir` radianos no mundo. */
function rider({ body, holder }: Awaited<ReturnType<typeof soldier>>) {
  let [vx, vz, low] = [0, 0, 0];
  const ride = (seconds: number, v: number, dir: number, pose: Partial<BodyPose> & { yaw?: number } = {}, each?: () => void) => {
    const yaw = pose.yaw ?? holder.rotation.y;
    for (let t = DT / 2; t < seconds; t += DT) {
      const [ax, az] = [Math.sin(dir) * v - vx, Math.cos(dir) * v - vz];
      const k = Math.min(1, (30 * DT) / Math.max(1e-6, Math.hypot(ax, az)));
      vx += ax * k;
      vz += az * k;
      low += Math.max(-DT / 0.2, Math.min(DT / 0.2, (pose.crouch ?? 0) - low));
      holder.position.x += vx * DT;
      holder.position.z += vz * DT;
      holder.rotation.y += Math.atan2(Math.sin(yaw - holder.rotation.y), Math.cos(yaw - holder.rotation.y)) * 0.16;
      body.update(DT, Math.hypot(vx, vz), 0, true, { strafe: 0, move: Math.atan2(vx, vz) - holder.rotation.y, vx, vz, ...pose, crouch: low, yaw: holder.rotation.y });
      each?.();
    }
  };
  return { ride, pace: () => Math.hypot(vx, vz) };
}

describe('qualquer lance', () => {
  it('sorteado: nenhuma junta dá salto, o apoio não sai do lugar, parado sempre há um pé no chão, e nada vira NaN', async () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let [frames, still, floating, off, held, moved] = [0, 0, 0, 0, 0, 0];
    let worst = { angle: 0, where: '' };
    let broken = '';
    for (let play = 0; play < 8; play++) {
      const one = await soldier(rnd());
      const { body } = one;
      const { ride, pace } = rider(one);
      const bones: THREE.Object3D[] = [];
      body.root.traverse((o) => { if (o instanceof THREE.Bone && !/Hand(Thumb|Index|Middle|Ring|Pinky)|_End|Eye/i.test(o.name)) bones.push(o); });
      const last = bones.map(() => new THREE.Quaternion(NaN));
      const { gait } = body.pose;
      const feet = (['Left', 'Right'] as const).map((side) => ({ f: side === 'Left' ? gait.left : gait.right, ankle: body.root.getObjectByName(`mixamorig${side}Foot`)!, spot: null as number[] | null }));
      const p = new THREE.Vector3();
      const look = () => {
        frames++;
        bones.forEach((bone, n) => {
          if (!Number.isFinite(bone.quaternion.x + bone.quaternion.w)) broken ||= bone.name;
          const angle = bone.quaternion.angleTo(last[n]) * THREE.MathUtils.RAD2DEG;
          if (angle > worst.angle) worst = { angle, where: `${bone.name} no lance ${play}` };
          last[n].copy(bone.quaternion);
        });
        if (pace() < 1) {
          still++;
          if (!gait.left.planted && !gait.right.planted) floating++;
        }
        for (const foot of feet) {
          const { f, ankle } = foot;
          if (!f.planted) { foot.spot = null; continue; }
          ankle.getWorldPosition(p);
          off += Math.hypot(p.x - f.x, p.y - f.y, p.z - f.z);
          held++;
          // A bola do pé: é nela que ele gira.
          const [x, z] = [f.fx + Math.sin(f.fyaw) * 0.146, f.fz + Math.cos(f.fyaw) * 0.146];
          foot.spot ??= [x, z];
          moved = Math.max(moved, Math.hypot(x - foot.spot[0], z - foot.spot[1]));
        }
      };
      ride(0.5, 0, 0);
      let [yaw, crouch] = [0, 0];
      for (let t = 0; t < 9;) {
        const what = rnd();
        const beat = 0.12 + rnd() * rnd() * 1.3;
        if (what > 0.62 && what < 0.76) yaw += (rnd() - 0.5) * 4;
        if (what > 0.9) crouch = 1 - crouch;
        ride(beat, what < 0.4 ? 5.46 * (crouch ? 0.34 : rnd() < 0.3 ? 0.52 : 1) : 0, Math.floor(rnd() * 8) * (Math.PI / 4), { yaw, crouch }, look);
        t += beat;
      }
    }
    expect(frames).toBeGreaterThan(4000);
    expect(broken).toBe('');
    expect(worst.angle, worst.where).toBeLessThan(45);
    expect(off / held).toBeLessThan(0.002);
    expect(moved).toBeLessThan(0.001);
    expect(floating / still).toBeLessThan(0.01);
  });

  it('depois de três minutos o corpo custa o mesmo que no primeiro segundo', async () => {
    const [old, fresh] = [await soldier(), await soldier()];
    const [rideOld, rideFresh] = [rider(old).ride, rider(fresh).ride];
    for (let n = 0; n < 90; n++) rideOld(2, n % 3 ? 5.46 : 0, n);
    const spent: number[][] = [[], []];
    // Lado a lado, quadro a quadro: a carga da máquina pesa igual nos dois.
    for (let n = 0; n < 1600; n++) [rideOld, rideFresh].forEach((ride, k) => {
      const t0 = performance.now();
      ride(DT, 5.46, Math.floor(n / 90));
      spent[k].push(performance.now() - t0);
    });
    const middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
    expect(middle(spent[0]) / middle(spent[1])).toBeLessThan(1.7);
  });

  it('freando de lado ele para de pernas abertas, nunca cruzadas', async () => {
    for (const side of [1, -1]) for (let n = 0; n < 8; n++) {
      const one = await soldier();
      const { ride } = rider(one);
      ride(0.5, 0, 0);
      ride(0.25 + n * 0.05, 5.2, (side * Math.PI) / 2);
      ride(0.45, 0, 0);
      const apart = one.at('LeftFoot').x - one.at('RightFoot').x;
      expect(apart, `${side > 0 ? 'esquerda' : 'direita'}, ${(0.25 + n * 0.05).toFixed(2)} s`).toBeGreaterThan(0.05);
    }
  });
});

describe('acerto no lugar', () => {
  /** Muda de velocidade a cada quadro, como quem se ajeita atrás de uma quina: maior altura do tornozelo e maior passo do pé em relação ao corpo. */
  const fidget = async (speeds: (frame: number) => [v: number, move: number]) => {
    const { holder, at, walk } = await soldier();
    walk(0.5, 0, 0);
    let [high, jump] = [0, 0];
    let last: THREE.Vector3[] | null = null;
    for (let frame = 0; frame < 360; frame++) {
      const [v, move] = speeds(frame);
      walk(DT / 2, v, move);
      const now = ['LeftFoot', 'RightFoot'].map((name) => holder.worldToLocal(at(name)));
      for (const [n, p] of now.entries()) {
        high = Math.max(high, p.y);
        if (last) jump = Math.max(jump, p.distanceTo(last[n]));
      }
      last = now;
    }
    return { high, jump };
  };

  it('tremendo entre 0,1 e 0,7 m/s a perna não sobe', async () => {
    const { high, jump } = await fidget((n) => [[0.6, 0.1, 0.5, 0.7, 0.6, 0.1, 0.3][n % 7], n % 40 < 20 ? 0 : 2.4]);
    expect(high).toBeLessThan(0.32);
    expect(jump).toBeLessThan(0.14);
  });

  it('freia e arranca no meio do passo sem o pé pular', async () => {
    const { high, jump } = await fidget((n) => [n % 11 < 6 ? 1.4 : 0, n % 44 < 22 ? 0 : -1.6]);
    expect(high).toBeLessThan(0.36);
    expect(jump).toBeLessThan(0.15);
  });
});

describe('mira', () => {
  it('o olho fica na altura de onde a engine atira, em pé e agachado', async () => {
    for (const [crouch, height] of [[0, EYE_STAND], [1, EYE_LOW]]) {
      const { body, holder, walk } = await soldier();
      walk(1.5, 0, 0, { crouch });
      holder.updateMatrixWorld(true);
      const head = body.root.getObjectByName('mixamorigHead')!.getWorldPosition(new THREE.Vector3());
      // A junta da cabeça fica uns 9 cm abaixo do olho.
      expect(head.y).toBeGreaterThan(height - 0.16);
      expect(head.y).toBeLessThan(height - 0.03);
    }
  });

  it('andando de lado o quadril vira para o passo e o peito continua na mira', async () => {
    const { at, walk } = await soldier();
    walk(1.5, 5.2, Math.PI / 2);
    const hips = at('LeftUpLeg').sub(at('RightUpLeg'));
    const yaw = Math.atan2(-hips.z, hips.x);
    expect(yaw).toBeGreaterThan(0.5);
    const head = at('Head').sub(at('Neck'));
    expect(Math.abs(head.x)).toBeLessThan(0.08);
  });
});

describe('atirar', () => {
  const AK: Hold = { ...RIFLE, id: 'AK-47' };
  const AWP: Hold = { ...RIFLE, kind: 'sniper', id: 'AWP' };
  const DEG = 180 / Math.PI;

  /** Uma rajada na cadência da arma, com a engine puxando a mira para baixo: quanto cano, rosto, peito e ombro saem do repouso, quadro a quadro. */
  const burst = async (hold: Hold, shots: number, { v = 0, crouch = 0 } = {}) => {
    const { body, holder, at } = await soldier();
    const gun = GUNS[hold.id as 'AK-47'];
    const hand = new Recoil();
    body.pose.setHold(hold);
    hand.load(hold.id!);
    const step = () => {
      hand.step(DT);
      holder.position.z += v * DT;
      body.update(DT, v, -hand.lift, true, { crouch, strafe: 0, move: 0, yaw: 0, vx: 0, vz: v });
    };
    for (let t = 0; t < 1.5; t += DT) step();
    const { bones, weaponTurn } = body.pose;
    const read = () => {
      const barrel = new THREE.Vector3(0, 0, -1).applyQuaternion(weaponTurn);
      const face = new THREE.Vector3(0, 0, 1).applyQuaternion(bones.turn[5]);
      const chest = new THREE.Vector3(1, 0, 0).applyQuaternion(bones.turn[3]);
      return {
        up: Math.asin(barrel.y) * DEG, side: Math.atan2(barrel.x, barrel.z) * DEG, look: Math.asin(face.y) * DEG, twist: Math.atan2(-chest.z, chest.x) * DEG,
        head: at('Head').z - holder.position.z, shoulder: at('RightArm').z - holder.position.z,
      };
    };
    type Read = ReturnType<typeof read>;
    const rest = read();
    const frames: Read[] = [];
    let [left, next, aim] = [shots, 0, 0];
    for (let t = 0; t < gun.cycle * shots + 0.8; t += DT) {
      if (left && t >= next) {
        left--;
        next += gun.cycle;
        body.pose.shoot(1);
        hand.fire();
      }
      step();
      aim = Math.min(aim, -hand.lift * DEG);
      const now = read();
      frames.push(Object.fromEntries(Object.entries(now).map(([k, x]) => [k, x - rest[k as keyof Read]])) as Read);
    }
    const top = (key: keyof Read) => Math.max(...frames.map((f) => f[key]));
    const low = (key: keyof Read) => Math.min(...frames.map((f) => f[key]));
    return { frames, top, low, aim };
  };

  it('no spray a mira da engine desce, e o cano sobe acima da linha da bala em vez de afundar', async () => {
    const { aim, top, low, frames } = await burst(AK, 10);
    expect(aim).toBeLessThan(-6);
    expect(low('up')).toBeGreaterThan(-1.2);
    expect(top('up')).toBeGreaterThan(4);
    expect(top('up')).toBeLessThan(12);
    // Soltou o dedo, voltou.
    const { up, side } = frames[frames.length - 1];
    expect(Math.abs(up)).toBeLessThan(0.6);
    expect(Math.abs(side)).toBeLessThan(0.6);
  });

  it('quem leva o coice é o ombro: o rosto fica na mira', async () => {
    const tap = await burst(AK, 1);
    expect(tap.low('shoulder')).toBeLessThan(-0.018);
    expect(tap.low('head')).toBeGreaterThan(-0.008);
    const { top, low } = await burst(AK, 10);
    expect(Math.max(top('look'), -low('look'))).toBeLessThan(1);
    expect(Math.max(top('head'), -low('head'))).toBeLessThan(0.02);
  });

  it('agachado a arma quase não sai do lugar, em pé sobe, andando pula', async () => {
    const [low, stand, walking] = await Promise.all([burst(AK, 10, { crouch: 1 }), burst(AK, 10), burst(AK, 10, { v: 2.5 })]);
    expect(stand.top('up')).toBeGreaterThan(low.top('up') * 1.3);
    expect(walking.top('up')).toBeGreaterThan(stand.top('up') * 1.2);
  });

  it('o pente inteiro não vira o corpo nem o cano além do teto', async () => {
    const { top, low } = await burst(AK, 30);
    expect(Math.max(top('twist'), -low('twist'))).toBeLessThan(9);
    expect(Math.max(top('side'), -low('side'))).toBeLessThan(9);
    expect(top('up')).toBeLessThan(13);
  });

  it('a AWP joga o cano e o ombro bem mais que uma bala da AK', async () => {
    const [ak, awp] = await Promise.all([burst(AK, 1), burst(AWP, 1)]);
    expect(awp.top('up')).toBeGreaterThan(ak.top('up') * 2);
    expect(-awp.low('shoulder')).toBeGreaterThan(-ak.low('shoulder') * 2);
  });
});

describe('reação', () => {
  it('a bala da direita joga a cabeça para a esquerda e ela volta', async () => {
    const { body, at, walk } = await soldier();
    walk(1, 0, 0);
    const rest = at('Head').x;
    // Olhando para +Z, a esquerda dele é +X.
    body.flinch(1, 0, 1, 1);
    let far = 0;
    walk(0.3, 0, 0, {}, () => { far = Math.max(far, at('Head').x - rest); });
    expect(far).toBeGreaterThan(0.03);
    walk(1.2, 0, 0);
    expect(Math.abs(at('Head').x - rest)).toBeLessThan(0.03);
  });

  it('na recarga a mão esquerda sai do guarda-mão, vai ao colete e volta', async () => {
    const { body, at, walk } = await soldier();
    walk(1, 0, 0);
    const rest = at('LeftHand');
    body.pose.reload(2.4);
    let far = 0;
    walk(2.3, 0, 0, {}, () => { far = Math.max(far, at('LeftHand').distanceTo(rest)); });
    expect(far).toBeGreaterThan(0.2);
    walk(0.8, 0, 0);
    expect(at('LeftHand').distanceTo(rest)).toBeLessThan(0.04);
  });
});

describe('mãos', () => {
  for (const swap of ['rock', 'drop', 'smg', 'pistol', 'bolt'] as const) {
    it(`recarga (${swap}): o carregador sai da arma, some na bolsa ou cai, e volta para o lugar`, async () => {
      const { body, walk } = await soldier();
      body.pose.setHold({ ...RIFLE, kind: swap === 'pistol' ? 'pistol' : swap === 'smg' ? 'smg' : swap === 'bolt' ? 'sniper' : 'rifle', swap });
      walk(1, 0, 0);
      const home = () => body.pose.magOffset.length();
      expect(home()).toBeLessThan(1e-6);
      body.pose.reload(2.4);
      let [far, first] = [0, 0];
      walk(2.3, 0, 0, {}, () => {
        far = Math.max(far, body.pose.magGone ? 9 : home());
        first ||= far;
      });
      expect(far).toBeGreaterThan(0.25);
      // Começa a sair de dentro da arma, e não de um lugar antigo.
      expect(first).toBeLessThan(0.08);
      walk(0.4, 0, 0);
      expect(home()).toBeLessThan(1e-6);
      expect(body.pose.magGone).toBe(false);
    });
  }

  it('trocando de arma, a que sai vai na mão até o quadril', async () => {
    const { body, walk } = await soldier();
    walk(0.6, 0, 0);
    body.pose.setHold({ kind: 'knife', right: [0, 0, 0], left: null, butt: [0, 0, 0.1], mag: [0, 0, 0] });
    const palm = new THREE.Vector3();
    let frames = 0;
    walk(0.5, 0, 0, {}, () => {
      if (!body.pose.stowing) return;
      frames++;
      body.palm(palm);
    });
    expect(frames).toBeGreaterThan(4);
    expect(palm.y).toBeLessThan(1.15);
    expect(body.pose.armed).toBe(true);
  });

  it('a C4 vai do cinto ao chão na mão, sem salto', async () => {
    const { body, holder, walk } = await soldier();
    const pose: BodyPose = { crouch: 0, strafe: 0, hands: true, c4: true };
    walk(0.6, 0, 0, { c4: true });
    const charge = new THREE.Object3D();
    body.wear(charge);
    const last = charge.position.clone();
    let jump = 0;
    for (let t = 0; t < 0.9; t += DT) {
      body.update(DT, 0, 0, true, { ...pose, yaw: holder.rotation.y }, true);
      body.lay(charge);
      jump = Math.max(jump, charge.position.distanceTo(last));
      last.copy(charge.position);
    }
    expect(jump).toBeLessThan(0.14);
    expect(charge.position.distanceTo(new THREE.Vector3(0, 0, LAID))).toBeLessThan(0.02);
  });
});

describe('queda', () => {
  const slope = 0.3;
  const ramp: Surroundings = { floor: (_x, _y, z) => -slope * z, room: (_x, _y, _z, _dx, _dz, far) => far };
  const PARTS = ['Hips', 'Spine2', 'Head', 'LeftFoot', 'RightFoot', 'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg'];
  const fall = async (dx: number, dz: number, headshot: boolean, vary: number, ground?: Surroundings) => {
    const it = await soldier(vary);
    if (ground) it.body.surroundings = ground;
    it.walk(0.5, 0, 0);
    it.body.die(dx, dz, headshot, 1);
    for (let t = 0; t < 4.5; t += DT) it.body.update(DT, 0, 0, false);
    return it;
  };

  it('cai para onde a bala ia', async () => {
    for (const [dx, dz] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) {
      const { at } = await fall(dx, dz, false, 0.3);
      const head = at('Head');
      expect(head.x * dx + head.z * dz, `bala ${dx},${dz}`).toBeGreaterThan(0.4);
      expect(head.y).toBeLessThan(0.4);
    }
  });

  it('no tiro na cabeça o corpo está no chão em menos de um segundo', async () => {
    const { body, at, walk } = await soldier();
    walk(0.5, 0, 0);
    body.die(0, -1, true, 1);
    for (let t = 0; t < 0.9; t += DT) body.update(DT, 0, 0, false);
    expect(at('Hips').y).toBeLessThan(0.35);
    expect(at('Head').y).toBeLessThan(0.45);
  });

  it('assenta na rampa: nada entra no piso nem fica no ar, e os ossos não esticam', async () => {
    for (const vary of [0.1, 0.45, 0.9]) {
      const { at } = await fall(0, -1, false, vary, ramp);
      for (const part of PARTS) {
        const p = at(part);
        const above = p.y + slope * p.z;
        expect(above, `${part} vary=${vary}`).toBeGreaterThan(-0.02);
        expect(above, `${part} vary=${vary}`).toBeLessThan(0.5);
      }
      expect(at('LeftUpLeg').distanceTo(at('LeftLeg'))).toBeCloseTo(at('RightUpLeg').distanceTo(at('RightLeg')), 1);
    }
  });

  it('de qualquer lado que a bala venha ninguém dá cambalhota nem morre sentado', async () => {
    for (const crouch of [0, 1]) for (const headshot of [true, false]) for (let k = 0; k < 8; k++) {
      const vary = (0.13 + k * 0.618) % 1;
      const { body, at, walk } = await soldier(vary);
      walk(0.5, k % 2 ? 5.4 : 0, 0, { crouch });
      const dir = (k * Math.PI) / 4;
      body.die(Math.sin(dir), Math.cos(dir), headshot, 1.5);
      let high = 0;
      for (let t = 0; t < 4; t += DT) {
        body.update(DT, 0, 0, false);
        if (t > 0.2) high = Math.max(high, at('LeftFoot').y, at('RightFoot').y);
      }
      const name = `bala a ${k * 45}°, ${headshot ? 'cabeça' : 'corpo'}, ${crouch ? 'agachado' : 'em pé'}`;
      expect(high, name).toBeLessThan(0.85);
      expect(at('Hips').y, name).toBeLessThan(0.4);
      expect(at('Head').y, name).toBeLessThan(0.45);
    }
  });

  it('quem corria leva o embalo', async () => {
    const { body, holder, at, walk } = await soldier();
    walk(1.2, 5.46, 0);
    const from = holder.position.z;
    body.die(0, 0, true, 1);
    for (let t = 0; t < 2; t += DT) body.update(DT, 0, 0, false);
    expect(at('Hips').z - from).toBeGreaterThan(0.25);
  });

  it('quem entra em cena já morto aparece deitado', async () => {
    const { body, at } = await soldier();
    body.die(0, -1, false, 1);
    body.settle();
    expect(at('Head').y).toBeLessThan(0.4);
  });
});
