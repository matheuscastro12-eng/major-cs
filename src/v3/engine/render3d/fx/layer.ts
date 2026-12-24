// A camada de efeitos dentro do pós (post.ts): fumaça em volume e, por cima dela, as partículas num alvo próprio.
// As partículas não passam pelo alvo multiamostrado do mundo: testam a profundidade no shader, somem de leve onde
// encostam numa superfície e perdem força atrás da fumaça. Sem nada vivo na tela, nenhum dos dois alvos é tocado.
import * as THREE from 'three';
import type { PostLayer, ScreenView } from '../post.ts';
import type { Rehearsal } from '../rehearsal.ts';
import type { CloudField } from './clouds.ts';
import { MAX_LAMPS, VolumePass } from './volume.ts';
import type { Lamp, VolumeOptions } from './volume.ts';
import { GLARE } from './volumeShader.ts';

const flat = (r: number, g: number, b: number, a: number) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
};

/** Uniformes que toda partícula lê: profundidade do mundo, lente e as fumaças que podem estar na frente. */
export interface ParticleUniforms {
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uRange: THREE.IUniform<THREE.Vector2>;
  uNow: THREE.IUniform<number>;
  uMetre: THREE.IUniform<number>;
  /** Medida do olho (post.ts) e exposição: quem brilha sozinho desconta as duas. */
  uMeter: THREE.IUniform<THREE.Texture | null>;
  uExposure: THREE.IUniform<number>;
  uVeil: THREE.IUniform<THREE.Vector4[]>;
  uVeils: THREE.IUniform<number>;
  /** Olho na cena e tamanho de um ponto da tela a um metro de cena da lente. */
  uEye: THREE.IUniform<THREE.Vector3>;
  uPixel: THREE.IUniform<THREE.Vector2>;
  uSun: THREE.IUniform<THREE.Color>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uShadow: THREE.IUniform<THREE.Texture | null>;
  uShadowMatrix: THREE.IUniform<THREE.Matrix4>;
  uCloud: THREE.IUniform<THREE.Texture | null>;
  uFog: THREE.IUniform<THREE.Color>;
  uFogRange: THREE.IUniform<THREE.Vector2>;
  uGiLight: THREE.IUniform<THREE.Data3DTexture | null>;
}

export class EffectsLayer implements PostLayer {
  on = false;
  readonly volume: VolumePass;
  readonly uniforms: Record<string, THREE.IUniform>;
  /** O que as partículas usam; cada lote junta o seu por cima. */
  readonly particle: ParticleUniforms & Record<string, THREE.IUniform>;
  /** Lotes de partículas: cada um se esconde quando não tem ninguém vivo. */
  readonly scene = new THREE.Scene();
  /** Segundos da partida: anda, para e corre com ela. */
  time = 0;
  /** Véu sobre a arma de quem está dentro da fumaça: cor em rgb, quanto em w. */
  readonly ghost = new THREE.Vector4(0, 0, 0, 0);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly field: CloudField;
  private readonly options: VolumeOptions;
  private readonly sparks: THREE.WebGLRenderTarget;
  private readonly air = flat(0, 0, 0, 255);
  private readonly none = flat(0, 0, 0, 0);
  private readonly tan = new THREE.Vector2();
  private readonly camera = new THREE.Matrix4();
  private readonly kept = new THREE.Color();

  constructor(renderer: THREE.WebGLRenderer, options: VolumeOptions, field: CloudField) {
    this.renderer = renderer;
    this.field = field;
    this.options = options;
    this.volume = new VolumePass(renderer, options);
    this.sparks = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType });
    const u = this.volume.uniforms;
    this.uniforms = {
      uVolume: { value: this.air }, uVolumeEnd: { value: this.none }, uSparks: { value: this.none }, uHalfZ: { value: null }, uCloud: u.uCloud, uVeil: u.uVeil, uVeils: u.uVeils, uSunDir: u.uSunDir,
      uCamera: { value: this.camera }, uTan: { value: this.tan }, uMetre: u.uMetre, uTime: u.uTime, uGhost: { value: this.ghost },
    };
    const { light, fog, metre } = options;
    const { sun } = options;
    this.particle = {
      uDepth: { value: null }, uRange: { value: new THREE.Vector2(0.1, 1000) }, uNow: { value: 0 }, uMetre: { value: metre }, uMeter: u.uMeter, uExposure: u.uExposure, uVeil: u.uVeil, uVeils: u.uVeils, uEye: { value: new THREE.Vector3() }, uPixel: { value: new THREE.Vector2() },
      uSun: u.uSun, uSunDir: u.uSunDir, uShadow: { value: null }, uShadowMatrix: { value: sun.shadow.matrix }, uCloud: u.uCloud,
      uFog: { value: fog.color }, uFogRange: { value: new THREE.Vector2() }, uHaze: { value: fog.color },
      uGi: light.uGi, uGiLight: light.uGiLight, uGiWay: light.uGiWay, uGiMin: light.uGiMin, uGiSpan: light.uGiSpan, uGiScale: light.uGiScale, uGiOpen: light.uGiOpen,
      uLightTex: light.uLightTex, uLightMin: light.uLightMin, uLightSize: light.uLightSize,
    };
    this.scene.matrixWorldAutoUpdate = false;
  }

  setSize(width: number, height: number, scale = 1): void {
    this.volume.lean = scale < 1;
    this.sparks.setSize(width, height);
    this.volume.setSize(Math.max(2, Math.ceil(width / 2)), Math.max(2, Math.ceil(height / 2)));
  }

  /** O mesmo desconto de `glare()` para as luzes de verdade, só pela exposição do lugar. */
  get gain(): number { return (GLARE.exposure / this.renderer.toneMappingExposure) ** GLARE.follow; }

  /** Hora, olho e sol deste quadro. Vale também para o que é desenhado junto do mundo, antes da camada. */
  tick(eye: THREE.Vector3): void {
    const { particle, options: { sun, fog }, volume: { uniforms: u } } = this;
    u.uSun.value.copy(sun.color).multiplyScalar(sun.intensity);
    u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    u.uExposure.value = this.renderer.toneMappingExposure;
    particle.uNow.value = this.time;
    particle.uEye.value.copy(eye);
    particle.uShadow.value = sun.shadow.map?.depthTexture ?? null;
    particle.uFogRange.value.set(fog.near, fog.far);
  }

  /** Clarões que acendem a fumaça por dentro. */
  light(lamps: readonly Lamp[]): void {
    const { uLampAt, uLampColor, uLamps } = this.volume.uniforms;
    uLamps.value = Math.min(MAX_LAMPS, lamps.length);
    for (let i = 0; i < uLamps.value; i++) {
      const { at, color, fall } = lamps[i];
      uLampAt.value[i].set(at.x, at.y, at.z, fall);
      uLampColor.value[i].copy(color);
    }
  }

  draw(view: ScreenView): void {
    const { renderer, volume, particle } = this;
    const u = volume.uniforms;
    u.uMeter.value = view.meter;
    u.uExposure.value = renderer.toneMappingExposure;
    const cloudy = volume.draw(view, this.field.frames(u.uHole.value, u.uTunnelA.value, u.uTunnelB.value), this.time);
    const busy = this.scene.children.some((c) => c.visible);
    this.on = cloudy || busy;
    if (!this.on) return;
    this.tan.copy(view.tan);
    this.camera.copy(view.camera.matrixWorld);
    this.uniforms.uHalfZ.value = view.z;
    this.uniforms.uVolume.value = cloudy ? volume.target.textures[0] : this.air;
    this.uniforms.uVolumeEnd.value = cloudy ? volume.target.textures[1] : this.none;
    this.uniforms.uSparks.value = busy ? this.sparks.texture : this.none;
    if (!busy) return;
    u.uTime.value = this.time;
    this.tick(view.camera.position);
    particle.uDepth.value = view.depth;
    particle.uRange.value.set(view.camera.near, view.camera.far);
    particle.uPixel.value.set((2 * view.tan.x) / this.sparks.width, (2 * view.tan.y) / this.sparks.height);
    renderer.getClearColor(this.kept);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.sparks);
    renderer.clear(true, false, false);
    renderer.render(this.scene, view.camera);
    renderer.setClearColor(this.kept, alpha);
  }

  compile(): Promise<unknown> {
    const hidden = this.scene.children.filter((c) => !c.visible);
    hidden.forEach((c) => { c.visible = true; });
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.sparks);
    const job = this.renderer.compileAsync(this.scene, new THREE.PerspectiveCamera());
    this.renderer.setRenderTarget(before);
    hidden.forEach((c) => { c.visible = false; });
    return Promise.all([this.volume.compile(), job]);
  }

  /** A placa só monta cada desenho no primeiro uso: sem isto a primeira fumaça travaria a tela no meio do round. */
  async rehearse(rehearsal: Rehearsal): Promise<void> {
    await this.volume.rehearse(rehearsal);
    await rehearsal.run({ scene: this.scene, camera: new THREE.PerspectiveCamera(), target: this.sparks });
  }

  dispose(): void {
    this.volume.dispose();
    [this.sparks, this.air, this.none].forEach((t) => t.dispose());
  }
}
