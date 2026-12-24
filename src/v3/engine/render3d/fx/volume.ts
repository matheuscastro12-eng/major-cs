// O passo do volume: guarda as nuvens da vez nos uniformes, acende a grade de luz de cada uma e atravessa todas com um raio
// por ponto, na metade da resolução. Só desenha o retângulo de tela que cada nuvem ocupa, da mais longe para a mais perto.
import * as THREE from 'three';
import type { LightUniforms } from '../environment.ts';
import type { ScreenView } from '../post.ts';
import type { Rehearsal } from '../rehearsal.ts';
import { BLAST_DENSITY, BLAST_MARCH } from './blastShader.ts';
import { bakeCloudNoise } from './cloudNoise.ts';
import { FIRE_MARCH } from './fireShader.ts';
import { FILL_SIDE } from './roomFill.ts';
import type { RoomFill } from './roomFill.ts';
import { glowShader, LIGHT_SIDE, MAX_CLOUDS, MAX_CUTS, MAX_HOLES, MAX_LAMPS, MAX_TUNNELS, RECT_VERTEX, SETTLE, SMOKE, SMOKE_MARCH } from './volumeShader.ts';

export { MAX_CLOUDS, MAX_HOLES, MAX_LAMPS, MAX_TUNNELS };

/** Uma nuvem neste quadro. As medidas de cada tipo estão no shader dele. */
export interface CloudFrame {
  kind: 'smoke' | 'blast' | 'fire';
  /** Centro, na cena. */
  readonly at: THREE.Vector3;
  /** Raio que contém tudo, em metros. */
  reach: number;
  /** Raio que faz sombra nas outras e no chão, em metros; 0 = não faz. */
  shade: number;
  readonly shape: THREE.Vector4;
  readonly more: THREE.Vector4;
  readonly plume: THREE.Vector4;
  readonly crown: THREE.Vector4;
  /** Fumaça: cor. Explosão: idade, escala e sorteio. */
  readonly look: THREE.Vector3;
  fill: RoomFill | null;
  /** Inteira atrás de parede: faz sombra, mas não é desenhada. */
  hidden: boolean;
}

export const emptyCloud = (): CloudFrame => ({
  kind: 'smoke', at: new THREE.Vector3(), reach: 0, shade: 0, shape: new THREE.Vector4(), more: new THREE.Vector4(), plume: new THREE.Vector4(), crown: new THREE.Vector4(), look: new THREE.Vector3(1, 1, 1), fill: null, hidden: false,
});

export interface Lamp { at: THREE.Vector3; color: THREE.Color; /** Quão depressa a luz morre dentro da fumaça, por metro. */ fall: number }

export interface VolumeOptions {
  metre: number;
  sun: THREE.DirectionalLight;
  light: LightUniforms;
  fog: THREE.Fog;
  /** Cor do pó do mapa. */
  dust: THREE.ColorRepresentation;
  /** Piso em volta de cada fogo (ground.ts). */
  ground: THREE.Texture;
}

const NO_CUT = 1e6;
/** Raios por quadro: passando disso, a grade de raios encolhe. Nuvem que enche a tela tem gomos grandes, e a diferença não aparece. */
const MAX_RAYS = 150_000;
/** O mesmo para a placa que não acompanha. */
const LEAN_RAYS = 60_000;
const vectors = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
const CLEAR = { r: 0, g: 0, b: 0 };

export class VolumePass {
  /** Luz da nuvem em rgb e quanto passa do que está atrás em a; na segunda textura, a profundidade em que o raio parou. */
  readonly target: THREE.WebGLRenderTarget;
  /** Versão leve: menos raios, passo mais longo e relevo mais espaçado. A forma e o quanto tapa são os mesmos. */
  lean = false;
  readonly uniforms: {
    uMetre: THREE.IUniform<number>; uTime: THREE.IUniform<number>; uLean: THREE.IUniform<number>; uBall: THREE.IUniform<THREE.Vector4[]>; uShape: THREE.IUniform<THREE.Vector4[]>;
    uMore: THREE.IUniform<THREE.Vector4[]>; uPlume: THREE.IUniform<THREE.Vector4[]>; uLook: THREE.IUniform<THREE.Vector4[]>; uVeil: THREE.IUniform<THREE.Vector4[]>; uVeils: THREE.IUniform<number>;
    uHole: THREE.IUniform<THREE.Vector4[]>; uTunnelA: THREE.IUniform<THREE.Vector4[]>; uTunnelB: THREE.IUniform<THREE.Vector4[]>;
    uLampAt: THREE.IUniform<THREE.Vector4[]>; uLampColor: THREE.IUniform<THREE.Color[]>; uLamps: THREE.IUniform<number>;
    uCrown: THREE.IUniform<THREE.Vector4[]>; uMeter: THREE.IUniform<THREE.Texture | null>; uExposure: THREE.IUniform<number>; uCut: THREE.IUniform<THREE.Vector4[]>; uCloud: THREE.IUniform<THREE.Texture | null>; uFill: THREE.IUniform<THREE.Texture>;
    uSun: THREE.IUniform<THREE.Color>; uSunDir: THREE.IUniform<THREE.Vector3>;
  };
  private readonly renderer: THREE.WebGLRenderer;
  private readonly options: VolumeOptions;
  private readonly noise: THREE.WebGL3DRenderTarget;
  private readonly raw: THREE.WebGLRenderTarget;
  private readonly glow: THREE.WebGLRenderTarget;
  private readonly fill: THREE.Data3DTexture;
  /** Qual grade está em cada linha da textura. */
  private readonly rows: (RoomFill | null)[] = Array.from({ length: MAX_CLOUDS }, () => null);
  private readonly rowMix: string[] = Array.from({ length: MAX_CLOUDS }, () => '');
  private readonly quad = new THREE.BufferGeometry();
  private readonly lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly glowScene = new THREE.Scene();
  private readonly marchScene = new THREE.Scene();
  private readonly settleScene = new THREE.Scene();
  private readonly glowMesh: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>[] = [];
  private readonly marchMesh: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>[] = [];
  private readonly rects = vectors(MAX_CLOUDS);
  private readonly materials: Record<'glowSmoke' | 'glowBlast' | 'smoke' | 'blast' | 'fire' | 'settle', THREE.RawShaderMaterial>;
  private readonly far = new Float32Array(MAX_CLOUDS);
  private readonly probe = new THREE.Vector3();

  constructor(renderer: THREE.WebGLRenderer, options: VolumeOptions) {
    this.renderer = renderer;
    this.options = options;
    const { metre, light, fog } = options;
    this.noise = bakeCloudNoise(renderer);
    this.quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    const plain = { depthBuffer: false, type: THREE.HalfFloatType } as const;
    // Duas saídas: a cor e, em separado, a profundidade em que o raio deixou de importar.
    const pair = () => {
      const t = new THREE.WebGLRenderTarget(4, 4, { ...plain, count: 2 });
      t.textures[1].format = THREE.RedFormat;
      t.textures[1].minFilter = t.textures[1].magFilter = THREE.NearestFilter;
      return t;
    };
    this.raw = pair();
    this.target = pair();
    this.glow = new THREE.WebGLRenderTarget(LIGHT_SIDE * LIGHT_SIDE, LIGHT_SIDE * MAX_CLOUDS, plain);
    const N = FILL_SIDE;
    this.fill = new THREE.Data3DTexture(new Uint8Array(N * N * N * MAX_CLOUDS * 2).fill(255), N, N, N * MAX_CLOUDS);
    this.fill.format = THREE.RGFormat;
    this.fill.minFilter = this.fill.magFilter = THREE.LinearFilter;
    this.fill.unpackAlignment = 1;
    this.fill.needsUpdate = true;

    this.uniforms = {
      uMetre: { value: metre }, uTime: { value: 0 }, uLean: { value: 0 },
      uBall: { value: vectors(MAX_CLOUDS) }, uShape: { value: vectors(MAX_CLOUDS) }, uMore: { value: vectors(MAX_CLOUDS) }, uPlume: { value: vectors(MAX_CLOUDS) },
      uLook: { value: vectors(MAX_CLOUDS) }, uVeil: { value: vectors(MAX_CLOUDS) }, uVeils: { value: 0 }, uHole: { value: vectors(MAX_HOLES) },
      uTunnelA: { value: vectors(MAX_TUNNELS) }, uTunnelB: { value: vectors(MAX_TUNNELS) },
      uLampAt: { value: vectors(MAX_LAMPS) }, uLampColor: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Color(0, 0, 0)) }, uLamps: { value: 0 },
      uCrown: { value: vectors(MAX_CLOUDS) }, uMeter: { value: null }, uExposure: { value: 1 }, uCut: { value: vectors(MAX_CLOUDS * MAX_CUTS) }, uCloud: { value: this.noise.texture }, uFill: { value: this.fill },
      uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    };
    const shared = {
      ...this.uniforms, uSlot: { value: 0 }, uRect: { value: new THREE.Vector4(-1, -1, 1, 1) },
      uGlow: { value: this.glow.texture }, uGrid: { value: new THREE.Vector2(1, 1) }, uZ: { value: null }, uTan: { value: new THREE.Vector2() }, uCamera: { value: new THREE.Matrix4() },
      uShadow: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() },
      uFog: { value: fog.color }, uFogRange: { value: new THREE.Vector2() }, uDustTint: { value: new THREE.Color(options.dust) }, uHaze: { value: fog.color },
      uGi: light.uGi, uGiLight: light.uGiLight, uGiWay: light.uGiWay, uGiMin: light.uGiMin, uGiSpan: light.uGiSpan, uGiScale: light.uGiScale, uGiOpen: light.uGiOpen,
      uLightTex: light.uLightTex, uLightMin: light.uLightMin, uLightSize: light.uLightSize, uGround: { value: options.ground },
    };
    const make = (fragmentShader: string, extra: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: RECT_VERTEX, fragmentShader, uniforms: shared, depthTest: false, depthWrite: false, toneMapped: false, ...extra,
    });
    // A nuvem da frente cobre a de trás: a luz soma e o alfa, que é quanto passa, multiplica.
    const over = {
      transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor,
    } as const;
    this.materials = {
      glowSmoke: make(glowShader(SMOKE)), glowBlast: make(glowShader(BLAST_DENSITY)),
      smoke: make(SMOKE_MARCH, over), blast: make(BLAST_MARCH, over), fire: make(FIRE_MARCH, over),
      settle: make(SETTLE),
    };
    // O alvo de cada passo é outro: a leitura do anterior entra à parte.
    this.materials.settle.uniforms = { uFrom: { value: this.raw.textures[0] }, uEnd: { value: this.raw.textures[1] }, uZ: shared.uZ, uGrid: shared.uGrid, uRect: { value: new THREE.Vector4(-1, -1, 1, 1) } };
    for (let i = 0; i < MAX_CLOUDS; i++) {
      const glow = new THREE.Mesh(this.quad, this.materials.glowSmoke);
      const march = new THREE.Mesh(this.quad, this.materials.smoke);
      const row = new THREE.Vector4(-1, (i / MAX_CLOUDS) * 2 - 1, 1, ((i + 1) / MAX_CLOUDS) * 2 - 1);
      const aim = (rect: THREE.Vector4) => (_: unknown, __: unknown, ___: unknown, ____: unknown, material: THREE.Material) => {
        const u = (material as THREE.RawShaderMaterial).uniforms;
        u.uSlot.value = i;
        u.uRect.value.copy(rect);
        (material as THREE.RawShaderMaterial).uniformsNeedUpdate = true;
      };
      glow.onBeforeRender = aim(row);
      march.onBeforeRender = aim(this.rects[i]);
      glow.frustumCulled = march.frustumCulled = false;
      this.glowScene.add(glow);
      this.marchScene.add(march);
      this.glowMesh.push(glow);
      this.marchMesh.push(march);
    }
    const settle = new THREE.Mesh(this.quad, this.materials.settle);
    settle.frustumCulled = false;
    this.settleScene.add(settle);
    for (const scene of [this.glowScene, this.marchScene, this.settleScene]) scene.matrixWorldAutoUpdate = false;
  }

  /** `width` e `height` são os da profundidade reduzida. */
  setSize(width: number, height: number): void {
    this.raw.setSize(width, height);
    this.target.setSize(width, height);
  }

  /** Sobe a grade de paredes de uma vaga. `others` são as vizinhas que se encostam: onde uma não chega, a outra pode chegar. */
  private seat(slot: number, fill: RoomFill, others: readonly RoomFill[]): void {
    const key = others.map((o) => `${o.x.toFixed(2)},${o.y.toFixed(2)},${o.z.toFixed(2)}`).join('|');
    if (this.rows[slot] === fill && this.rowMix[slot] === key) return;
    this.rows[slot] = fill;
    this.rowMix[slot] = key;
    const N = FILL_SIDE;
    const from = slot * N * N * N * 2;
    const data = this.fill.image.data as Uint8Array;
    data.set(fill.data, from);
    const cell = (fill.half * 2) / N;
    for (const o of others) {
      for (let k = 0, i = 0; k < N; k++) for (let j = 0; j < N; j++) for (let n = 0; n < N; n++, i += 2) {
        if (fill.data[i] === 255) continue;
        const [x, y, z] = [fill.x - fill.half + (n + 0.5) * cell, fill.y - fill.half + (j + 0.5) * cell, fill.z - fill.half + (k + 0.5) * cell];
        if (Math.max(Math.abs(x - o.x), Math.abs(y - o.y), Math.abs(z - o.z)) > o.half) continue;
        const way = Math.round(((o.passage(x, y, z) + 1.5) / 2.5) * 255);
        if (way > data[from + i]) data[from + i] = way;
      }
    }
    this.fill.needsUpdate = true;
  }

  /** Pedaço da tela que a esfera ocupa, em -1..1. False quando ela não aparece. */
  private frame(at: THREE.Vector3, radius: number, view: ScreenView, out: THREE.Vector4): boolean {
    const p = this.probe.copy(at).applyMatrix4(view.camera.matrixWorldInverse);
    if (p.z - radius > 0) return false;
    out.set(-1, -1, 1, 1);
    const flat = (c: number, tan: number): [number, number] => {
      const d = Math.hypot(c, p.z);
      if (d <= radius * 1.02) return [-1, 1];
      const mid = Math.atan2(c, -p.z);
      const wide = Math.asin(radius / d);
      const edge = (a: number) => (a <= -1.5 ? -1e9 : a >= 1.5 ? 1e9 : Math.tan(a) / tan);
      return [Math.max(-1, edge(mid - wide)), Math.min(1, edge(mid + wide))];
    };
    const [x0, x1] = flat(p.x, view.tan.x);
    const [y0, y1] = flat(p.y, view.tan.y);
    if (x0 >= x1 || y0 >= y1) return false;
    out.set(x0, y0, x1, y1);
    return true;
  }

  /** Planos que separam duas fumaças que se encostam: cada ponto fica com a dona, e a ordem de desenho nunca se contradiz. */
  private split(clouds: readonly (CloudFrame | null)[], slot: number): number[] {
    const a = clouds[slot]!;
    const { metre } = this.options;
    const near: number[] = [];
    for (let k = 0; k < MAX_CUTS; k++) this.uniforms.uCut.value[slot * MAX_CUTS + k].set(0, 1, 0, NO_CUT);
    if (a.kind !== 'smoke') return near;
    for (let j = 0; j < clouds.length && near.length < MAX_CUTS; j++) {
      const b = clouds[j];
      if (j === slot || b?.kind !== 'smoke') continue;
      const d = this.probe.copy(b.at).sub(a.at).divideScalar(metre);
      const len = d.length();
      if (len < 0.05 || len > a.reach + b.reach) continue;
      const cut = this.uniforms.uCut.value[slot * MAX_CUTS + near.length];
      cut.set(d.x / len, d.y / len, d.z / len, (len * len + a.reach ** 2 - b.reach ** 2) / (2 * len));
      near.push(j);
    }
    return near;
  }

  /** Desenha as nuvens que aparecem. Devolve se alguma apareceu; sem nenhuma, passo nenhum roda. */
  draw(view: ScreenView, clouds: readonly (CloudFrame | null)[], time: number): boolean {
    const { renderer, uniforms: u, options, materials } = this;
    const { metre, sun, fog } = options;
    const eye = view.camera.position;
    const order: number[] = [];
    let veils = 0;
    for (let i = 0; i < MAX_CLOUDS; i++) {
      const c = clouds[i] ?? null;
      this.glowMesh[i].visible = this.marchMesh[i].visible = false;
      if (!c) {
        this.rows[i] = null;
        continue;
      }
      if (c.shade > 0) u.uVeil.value[veils++].set(c.at.x, c.at.y, c.at.z, c.shade);
      if (c.hidden || !this.frame(c.at, c.reach * metre, view, this.rects[i])) continue;
      this.far[i] = c.at.distanceTo(eye);
      order.push(i);
    }
    u.uVeils.value = veils;
    if (!order.length) return false;
    // De longe para perto; entre as que se encostam, o plano que as separa deixa esta ordem certa.
    order.sort((a, b) => this.far[b] - this.far[a]);
    const box = materials.settle.uniforms.uRect.value.set(1, 1, -1, -1);
    let share = 0;
    order.forEach((i, rank) => {
      const c = clouds[i]!;
      const near = this.split(clouds, i);
      const masked = c.fill?.done === true;
      if (masked) this.seat(i, c.fill!, near.map((j) => clouds[j]!.fill).filter((f): f is RoomFill => f?.done === true));
      u.uBall.value[i].set(c.at.x, c.at.y, c.at.z, c.reach);
      u.uShape.value[i].copy(c.shape);
      u.uMore.value[i].copy(c.more);
      if (c.kind === 'smoke') u.uMore.value[i].z = masked ? 1 : 0;
      u.uPlume.value[i].copy(c.plume);
      u.uCrown.value[i].copy(c.crown);
      u.uLook.value[i].set(c.look.x, c.look.y, c.look.z, masked ? c.fill!.half : 0);
      this.glowMesh[i].material = c.kind === 'blast' ? materials.glowBlast : materials.glowSmoke;
      this.marchMesh[i].material = materials[c.kind];
      this.marchMesh[i].renderOrder = rank;
      // O fogo não usa a grade de luz: ele é a luz.
      this.glowMesh[i].visible = c.kind !== 'fire';
      this.marchMesh[i].visible = true;
      const r = this.rects[i];
      share += ((r.z - r.x) * (r.w - r.y)) / 4;
      box.set(Math.min(box.x, r.x), Math.min(box.y, r.y), Math.max(box.z, r.z), Math.max(box.w, r.w));
    });
    const { width, height } = this.raw;
    // Em degraus, para a grade não mudar a cada quadro.
    const fit = Math.ceil(Math.min(1, Math.sqrt((this.lean ? LEAN_RAYS : MAX_RAYS) / (share * width * height))) * 8) / 8;
    this.raw.viewport.set(0, 0, Math.max(2, Math.round(width * fit)), Math.max(2, Math.round(height * fit)));

    const s = materials.smoke.uniforms;
    u.uTime.value = time;
    u.uLean.value = this.lean ? 1 : 0;
    s.uZ.value = view.z;
    s.uGrid.value.set(this.raw.viewport.z, this.raw.viewport.w);
    s.uTan.value.copy(view.tan);
    s.uCamera.value.copy(view.camera.matrixWorld);
    s.uShadow.value = sun.shadow.map?.depthTexture ?? null;
    s.uShadowMatrix.value.copy(sun.shadow.matrix);
    s.uFogRange.value.set(fog.near, fog.far);
    u.uSun.value.copy(sun.color).multiplyScalar(sun.intensity);
    u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();

    renderer.getClearColor(KEPT);
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.glow);
    renderer.render(this.glowScene, this.lens);
    renderer.setClearColor(CLEAR_COLOR, 1);
    renderer.setRenderTarget(this.raw);
    renderer.clear(true, false, false);
    renderer.render(this.marchScene, this.lens);
    renderer.setRenderTarget(this.target);
    renderer.clear(true, false, false);
    renderer.render(this.settleScene, this.lens);
    renderer.setClearColor(KEPT, alpha);
    return true;
  }

  /** Tudo que precisa estar compilado antes do primeiro quadro. */
  compile(): Promise<unknown> {
    const all = Object.values(this.materials);
    const mesh = new THREE.Mesh(this.quad, all[0]);
    const scene = new THREE.Scene().add(mesh);
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.raw);
    const jobs = all.map((m) => {
      mesh.material = m;
      return this.renderer.compileAsync(scene, this.lens);
    });
    this.renderer.setRenderTarget(before);
    this.renderer.initTexture(this.fill);
    return Promise.all(jobs);
  }

  /** Cada passo desenhado uma vez em miniatura, no formato do alvo dele. */
  async rehearse(rehearsal: Rehearsal): Promise<void> {
    const { materials: m, renderer, glow, raw, target } = this;
    const mesh = new THREE.Mesh(this.quad, m.smoke);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene().add(mesh);
    for (const [material, to] of [[m.glowSmoke, glow], [m.glowBlast, glow], [m.smoke, raw], [m.blast, raw], [m.fire, raw], [m.settle, target]] as const) {
      mesh.material = material;
      await rehearsal.pass((into) => {
        renderer.setRenderTarget(into);
        renderer.render(scene, this.lens);
      }, to);
    }
  }

  dispose(): void {
    this.quad.dispose();
    Object.values(this.materials).forEach((m) => m.dispose());
    [this.noise, this.raw, this.target, this.glow].forEach((t) => t.dispose());
    this.fill.dispose();
  }
}

const KEPT = new THREE.Color();
const CLEAR_COLOR = new THREE.Color(CLEAR.r, CLEAR.g, CLEAR.b);
