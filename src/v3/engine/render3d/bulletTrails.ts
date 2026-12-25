// O que a bala desenha: risco de luz, fio de ar deslocado, clarão em estrela no cano e furo na parede.
import * as THREE from 'three';
import { seeded, tryCanvas } from './textures.ts';

interface Ribbon {
  ax: number; ay: number; az: number; bx: number; by: number; bz: number;
  /** Meia largura, em unidades de cena. */
  width: number;
  alpha: number;
  r: number; g: number; b: number;
  /** 1 soma luz, 0 cobre como fumaça. */
  glow: number;
  /** 1 a ponta b é quente e a cauda some, 0 o fio é igual de ponta a ponta. */
  taper: number;
}

/** Fitas viradas para a câmera, todas num draw call. */
class RibbonBatch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly capacity: number;
  private count = 0;
  private readonly tail: THREE.InstancedBufferAttribute;
  private readonly head: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;

  constructor(capacity: number, metre: number) {
    this.capacity = capacity;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const attribute = (name: string, size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.tail = attribute('tail', 4);
    this.head = attribute('head', 4);
    this.tint = attribute('tint', 3);
    this.look = attribute('look', 2);
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
      uniforms: { metre: { value: metre } },
      vertexShader: /* glsl */ `
        attribute vec4 tail; attribute vec4 head; attribute vec3 tint; attribute vec2 look;
        uniform float metre;
        varying vec2 vUv; varying vec3 vTint; varying vec3 vLook; varying vec3 vNear;
        void main() {
          vec3 a = (modelViewMatrix * vec4(tail.xyz, 1.0)).xyz;
          vec3 b = (modelViewMatrix * vec4(head.xyz, 1.0)).xyz;
          // A ponta atrás da lente é trazida para a frente dela, senão a fita vira do avesso.
          float z0 = -0.08;
          if (a.z > z0 && b.z < z0) a = mix(b, a, (b.z - z0) / (b.z - a.z));
          if (b.z > z0 && a.z < z0) b = mix(a, b, (a.z - z0) / (a.z - b.z));
          vec2 along = b.xy / max(0.05, -b.z) - a.xy / max(0.05, -a.z);
          float seen = length(along);
          vec2 dir = seen > 1e-5 ? along / seen : vec2(1.0, 0.0);
          vec3 p = mix(a, b, position.y);
          // De longe o miolo quente nunca fica mais fino que um pixel.
          float w = max(tail.w, -p.z * 0.0024);
          p.xy += vec2(-dir.y, dir.x) * position.x * w + dir * (position.y * 2.0 - 1.0) * w * 0.6;
          vUv = position.xy; vTint = tint; vLook = vec3(head.w, look);
          // Perto da lente some: bala que passa rente não vira uma barra na tela. A que vem na direção dela some mais cedo.
          vNear = vec3(smoothstep(0.7 * metre, 3.2 * metre, -p.z), -p.z / metre, step(a.z, b.z));
          gl_Position = projectionMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vTint; varying vec3 vLook; varying vec3 vNear;
        void main() {
          float x2 = vUv.x * vUv.x;
          float body = mix(1.0, pow(max(vUv.y, 0.0), 1.7) * (1.0 - smoothstep(0.97, 1.0, vUv.y)), vLook.z);
          float core = exp(-x2 * 26.0) * mix(1.0, smoothstep(0.35, 0.95, vUv.y), vLook.z);
          float halo = exp(-x2 * 4.5) * (1.0 - x2);
          float a = vLook.x * mix(vNear.x, smoothstep(1.0, 8.0, vNear.y), vNear.z) * body;
          vec3 c = vTint * halo * 0.75 + vec3(1.0, 0.96, 0.86) * core * vLook.y;
          float cover = halo * a;
          gl_FragColor = vec4(mix(vTint * cover, c * a, vLook.y), cover * (1.0 - vLook.y));
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 21;
    this.mesh.name = 'bullets';
  }

  begin(): void { this.count = 0; }

  push(s: Ribbon): void {
    if (this.count >= this.capacity || s.alpha <= 0.004) return;
    const i = this.count++;
    this.tail.setXYZW(i, s.ax, s.ay, s.az, s.width);
    this.head.setXYZW(i, s.bx, s.by, s.bz, s.alpha);
    this.tint.setXYZ(i, s.r, s.g, s.b);
    this.look.setXY(i, s.glow, s.taper);
  }

  flush(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count) for (const a of [this.tail, this.head, this.tint, this.look]) a.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Furo de bala: miolo preto, reboco lascado em volta. */
function createHoleTexture(): THREE.Texture | null {
  const surface = tryCanvas(64, 64);
  if (!surface) return null;
  const { canvas, ctx: c } = surface;
  const rand = seeded(17);
  const chipped = (radius: number, rough: number, style: string) => {
    c.fillStyle = style;
    c.beginPath();
    for (let i = 0; i < 22; i++) {
      const r = radius * (1 - rough / 2 + rand() * rough);
      c.lineTo(32 + Math.cos((i / 22) * 6.283) * r, 32 + Math.sin((i / 22) * 6.283) * r);
    }
    c.fill();
  };
  chipped(27, 0.55, 'rgba(38,30,22,.16)');
  chipped(17, 0.6, 'rgba(34,27,20,.42)');
  chipped(8.5, 0.3, 'rgba(10,8,6,.95)');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface Bullet { from: THREE.Vector3; to: THREE.Vector3; length: number; travel: number; heavy: boolean; own: boolean; live: boolean }
interface Wake { from: THREE.Vector3; to: THREE.Vector3; life: number; span: number; strength: number }
interface Star { at: THREE.Vector3; direction: THREE.Vector3; size: number; turn: number; life: number }

/** m/s na tela. Bala de verdade ninguém vê: esta cruza o quadro em 3 ou 4 quadros. */
const BULLET_SPEED = 205;
/** De trás da arma o risco é visto de ponta e encolhe: vai mais devagar, mais comprido e mais grosso. */
const OWN_SPEED = 150;
const STAR_SECONDS = 0.05;
const HOLES = 90;
const UP = new THREE.Vector3(0, 1, 0);

export class BulletTrails {
  readonly group = new THREE.Group();
  private readonly metre: number;
  private readonly wakesOn: boolean;
  private readonly ribbons: RibbonBatch;
  private readonly bullets: Bullet[];
  private readonly wakes: Wake[] = [];
  private readonly stars: Star[] = [];
  private readonly holes: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private nextHole = 0;
  private nextBullet = 0;
  private readonly rand = seeded(41);

  constructor(metre: number, quality: 'low' | 'high') {
    this.metre = metre;
    this.wakesOn = quality === 'high';
    this.ribbons = new RibbonBatch(160, metre);
    this.bullets = Array.from({ length: 24 }, () => ({ from: new THREE.Vector3(), to: new THREE.Vector3(), length: 0, travel: 0, heavy: false, own: false, live: false }));
    this.holes = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: createHoleTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      HOLES,
    );
    this.holes.count = 0;
    this.holes.frustumCulled = false;
    this.holes.name = 'bullet-holes';
    this.group.add(this.holes, this.ribbons.mesh);
  }

  get live(): number { return this.bullets.filter((b) => b.live).length; }
  get holeCount(): number { return this.holes.count; }

  /** Solta a bala e devolve em quantos segundos ela chega. `heavy`: fuzil de precisão, que deixa o ar marcado. */
  fire(from: THREE.Vector3, to: THREE.Vector3, heavy: boolean, own = false): number {
    const b = this.bullets[this.nextBullet++ % this.bullets.length];
    b.from.copy(from);
    b.to.copy(to);
    b.length = Math.max(1e-3, from.distanceTo(to));
    b.travel = 0;
    b.heavy = heavy;
    b.own = own;
    b.live = true;
    const arrival = b.length / ((own ? OWN_SPEED : BULLET_SPEED) * this.metre);
    if (!heavy && !this.wakesOn) return arrival;
    if (this.wakes.length >= 20) this.wakes.shift();
    const span = heavy ? 0.95 : 0.3;
    this.wakes.push({ from: from.clone(), to: to.clone(), life: span, span, strength: heavy ? 0.3 : 0.085 });
    return arrival;
  }

  star(at: THREE.Vector3, direction: THREE.Vector3, size: number): void {
    if (this.stars.length >= 12) this.stars.shift();
    this.stars.push({ at: at.clone(), direction: direction.clone(), size, turn: this.rand() * 6.28, life: STAR_SECONDS });
  }

  hole(at: THREE.Vector3, normal: THREE.Vector3, size = 1): void {
    const m = this.metre;
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.rand() * 6.28));
    const s = (0.11 + this.rand() * 0.05) * size * m;
    this.holes.setMatrixAt(this.nextHole++ % HOLES, new THREE.Matrix4().compose(at.clone().addScaledVector(normal, 0.012 * m), turn, new THREE.Vector3(s, s, s)));
    this.holes.count = Math.min(HOLES, this.nextHole);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  reset(): void {
    for (const b of this.bullets) b.live = false;
    this.wakes.length = this.stars.length = 0;
    this.nextHole = this.holes.count = 0;
    this.ribbons.begin();
    this.ribbons.flush();
  }

  update(dt: number): void {
    const { ribbons, metre: m } = this;
    ribbons.begin();
    for (let i = this.wakes.length - 1; i >= 0; i--) {
      const w = this.wakes[i];
      w.life -= dt;
      if (w.life <= 0) {
        this.wakes.splice(i, 1);
        continue;
      }
      const k = w.life / w.span;
      const rise = (1 - k) * 0.1 * m;
      ribbons.push({
        ax: w.from.x, ay: w.from.y + rise * 0.4, az: w.from.z, bx: w.to.x, by: w.to.y + rise, bz: w.to.z,
        width: (0.018 + (1 - k) * 0.05) * m, alpha: w.strength * k * k, r: 0.86, g: 0.87, b: 0.88, glow: 0, taper: 0,
      });
    }
    for (const b of this.bullets) {
      if (!b.live) continue;
      b.travel += (b.own ? OWN_SPEED : BULLET_SPEED) * m * dt;
      const streak = Math.min((b.heavy ? 15 : b.own ? 12 : 8.5) * m, b.length * 0.75);
      const head = Math.min(1, b.travel / b.length);
      const tail = Math.max(0, b.travel - streak) / b.length;
      if (tail >= 1) {
        b.live = false;
        continue;
      }
      const [dx, dy, dz] = [b.to.x - b.from.x, b.to.y - b.from.y, b.to.z - b.from.z];
      ribbons.push({
        ax: b.from.x + dx * tail, ay: b.from.y + dy * tail, az: b.from.z + dz * tail,
        bx: b.from.x + dx * head, by: b.from.y + dy * head, bz: b.from.z + dz * head,
        width: (b.heavy ? 0.055 : 0.04) * (b.own ? 1.7 : 1) * m, alpha: b.heavy ? 1 : 0.92, r: 1, g: b.heavy ? 0.8 : 0.66, b: b.heavy ? 0.5 : 0.26, glow: 1, taper: 1,
      });
    }
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      this.drawStar(s);
      s.life -= dt;
      if (s.life <= 0) this.stars.splice(i, 1);
    }
    ribbons.flush();
  }

  /** Língua para a frente e quatro pontas de lado: lê como clarão de qualquer ângulo. */
  private drawStar({ at, direction: d, size, turn, life }: Star): void {
    const k = 0.55 + 0.45 * (life / STAR_SECONDS);
    const m = this.metre * size * k;
    const right = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
    const up = new THREE.Vector3().crossVectors(right, d);
    const ray = (x: number, y: number, forward: number, length: number, width: number) => {
      const to = d.clone().multiplyScalar(forward).addScaledVector(right, x).addScaledVector(up, y).normalize().multiplyScalar(length * m).add(at);
      // A ponta quente é a do cano: a fita sai de fora para dentro.
      this.ribbons.push({ ax: to.x, ay: to.y, az: to.z, bx: at.x, by: at.y, bz: at.z, width: width * m, alpha: k, r: 1, g: 0.62, b: 0.2, glow: 1, taper: 1 });
    };
    ray(0, 0, 1, 1.15, 0.17);
    for (let i = 0; i < 4; i++) {
      const a = turn + i * 1.571;
      ray(Math.cos(a), Math.sin(a), 0.55, i % 2 ? 0.55 : 0.8, 0.1);
    }
  }

  dispose(): void {
    this.ribbons.dispose();
    this.holes.geometry.dispose();
    this.holes.material.map?.dispose();
    this.holes.material.dispose();
    this.holes.dispose();
  }
}
