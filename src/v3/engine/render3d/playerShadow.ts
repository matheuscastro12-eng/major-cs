import * as THREE from 'three';

/**
 * Sombra dos jogadores. A sombra do mapa é desenhada uma vez só; esta é um passo de profundidade
 * pequeno, por quadro, só com corpos e armas, visto do sol e preso em volta de onde a câmera olha.
 */

/** Lado do quadrado coberto, em metros. */
export const ACTOR_SHADOW_RANGE_M = 18;
/** Distância do foco até a câmera do sol, em metros: cobre telhado e fundo de rampa. */
const SUN_DISTANCE_M = 40;
/** O foco fica no chão, mais ou menos isto à frente da câmera. */
const FOCUS_AHEAD_M = 9;
/** Folga em uv: o pé fora do quadrado ainda pode jogar a cabeça para dentro. */
const REACH_MARGIN = 0.15;

export interface ActorShadowFrame {
  /** Leva um ponto do mundo a (u, v, profundidade) em [0, 1]. */
  matrix: THREE.Matrix4;
  view: THREE.Matrix4;
  projection: THREE.Matrix4;
  /** Centro do quadrado, já preso à grade de texels. */
  center: THREE.Vector3;
}

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** Base do sol: x e y no plano da imagem, z apontando para o sol. */
export function sunBasis(sun: THREE.Vector3): { right: THREE.Vector3; up: THREE.Vector3; back: THREE.Vector3 } {
  const back = sun.clone().normalize();
  const helper = Math.abs(back.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(helper, back).normalize();
  const up = new THREE.Vector3().crossVectors(back, right).normalize();
  return { right, up, back };
}

/**
 * Câmera ortográfica do sol em volta de `focus`. O centro anda de texel em texel: mover o foco menos
 * de um texel não muda a matriz, e a borda da sombra não cintila quando a câmera anda.
 */
export function actorShadowFrame(sun: THREE.Vector3, focus: THREE.Vector3, metre: number, texels: number): ActorShadowFrame {
  const { right, up, back } = sunBasis(sun);
  const half = (ACTOR_SHADOW_RANGE_M / 2) * metre;
  const texel = (half * 2) / texels;
  const x = Math.round(focus.dot(right) / texel) * texel;
  const y = Math.round(focus.dot(up) / texel) * texel;
  const z = focus.dot(back);
  const center = new THREE.Vector3().addScaledVector(right, x).addScaledVector(up, y).addScaledVector(back, z);
  const depth = SUN_DISTANCE_M * metre;
  const eye = center.clone().addScaledVector(back, depth);
  const world = new THREE.Matrix4().makeBasis(right, up, back).setPosition(eye);
  const view = world.clone().invert();
  const projection = new THREE.Matrix4().makeOrthographic(-half, half, half, -half, 0, depth * 2);
  const matrix = BIAS.clone().multiply(projection).multiply(view);
  return { matrix, view, projection, center };
}

/** Onde a sombra se concentra: no chão, à frente da câmera; sem chão à vista, à frente na horizontal. */
export function actorShadowFocus(position: THREE.Vector3, forward: THREE.Vector3, groundY: number, metre: number, out = new THREE.Vector3()): THREE.Vector3 {
  const flat = Math.hypot(forward.x, forward.z) || 1;
  let ahead = FOCUS_AHEAD_M * metre;
  if (forward.y < -0.05) {
    // Raio da câmera até o chão, convertido em distância na horizontal.
    const t = (position.y - groundY) / -forward.y;
    ahead = THREE.MathUtils.clamp(t * flat, 2 * metre, 14 * metre);
  }
  return out.set(position.x + (forward.x / flat) * ahead, groundY, position.z + (forward.z / flat) * ahead);
}

export interface ShadowUniforms {
  uActorShadow: { value: THREE.Texture };
  uActorShadowMatrix: { value: THREE.Matrix4 };
  uActorShadowOn: { value: number };
}

/** Alvo de profundidade e câmera do sol. Quem desenha decide o que entra (só corpos e armas). */
export class ActorShadowPass {
  readonly target: THREE.WebGLRenderTarget;
  readonly camera = new THREE.OrthographicCamera();
  private readonly sun: THREE.Vector3;
  private readonly metre: number;
  private readonly size: number;
  private readonly depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  private readonly focus = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly probe = new THREE.Vector3();
  private readonly shown: boolean[] = [];
  private readonly pose: number[] = [];
  private last: number[] = [];
  private tick = 0;
  private drawn = false;
  /** Só para o bench: desliga o passo e o uso no shader, na mesma build. */
  static enabled = true;
  /** Quadros entre redesenhos (no máximo). */
  static every = 2;

  private readonly uniforms: ShadowUniforms;

  constructor(sun: THREE.Vector3, metre: number, quality: 'low' | 'high', uniforms: ShadowUniforms) {
    this.uniforms = uniforms;
    this.sun = sun.clone().normalize();
    this.metre = metre;
    this.size = quality === 'low' ? 512 : 1024;
    this.target = new THREE.WebGLRenderTarget(this.size, this.size, { depthBuffer: true, stencilBuffer: false });
    // Float: no Metal é o formato nativo de profundidade, sem conversão para amostrar.
    this.target.depthTexture = new THREE.DepthTexture(this.size, this.size, THREE.FloatType);
    this.target.depthTexture.minFilter = this.target.depthTexture.magFilter = THREE.NearestFilter;
  }

  /**
   * Desenha `casters` vistos do sol. Só entra o boneco de `bodies` cujo corpo cai no quadrado (escondido
   * pelo recorte da câmera ou pela 1ª pessoa também); os demais ficam fora do passo. `on = false` só desliga o uso no shader.
   * `drawn` é o número do desenho do mundo neste quadro, se houve outro desenho depois dele.
   */
  render(renderer: THREE.WebGLRenderer, casters: THREE.Object3D, bodies: readonly THREE.Object3D[], view: THREE.Camera, groundY: number, on: boolean, drawn?: number): void {
    on = on && ActorShadowPass.enabled;
    this.uniforms.uActorShadowOn.value = on ? 1 : 0;
    if (!on) {
      this.drawn = false;
      return;
    }
    this.tick++;
    view.getWorldDirection(this.forward);
    const frame = actorShadowFrame(this.sun, actorShadowFocus(view.position, this.forward, groundY, this.metre, this.focus), this.metre, this.size);
    const shown = this.shown;
    shown.length = 0;
    const pose = this.pose;
    pose.length = 0;
    for (const body of bodies) {
      shown.push(body.visible);
      const at = this.probe.copy(body.position).applyMatrix4(frame.matrix);
      const inside = at.x > -REACH_MARGIN && at.x < 1 + REACH_MARGIN && at.y > -REACH_MARGIN && at.y < 1 + REACH_MARGIN;
      if (inside) pose.push(body.position.x, body.position.y, body.position.z, body.rotation.y);
      body.visible = inside;
    }
    pose.push(...frame.matrix.elements);
    // Redesenha no máximo a cada 2 quadros (30 Hz) e só se alguém no quadrado andou ou o quadrado andou um texel.
    const moved = pose.length !== this.last.length || pose.some((v, i) => v !== this.last[i]);
    const due = !this.drawn || (moved && this.tick % ActorShadowPass.every === 0);
    if (due) {
      this.last = pose.slice();
      this.drawn = true;
      this.draw(renderer, casters, frame, drawn);
    }
    bodies.forEach((body, i) => { body.visible = shown[i]; });
  }

  private draw(renderer: THREE.WebGLRenderer, casters: THREE.Object3D, frame: ActorShadowFrame, drawn?: number): void {
    this.camera.matrixWorld.copy(frame.view).invert();
    this.camera.matrixWorldInverse.copy(frame.view);
    this.camera.projectionMatrix.copy(frame.projection);
    this.camera.projectionMatrixInverse.copy(frame.projection).invert();
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    // A matriz só muda junto com a textura: no quadro em que o passo não roda, as duas continuam do anterior.
    this.uniforms.uActorShadowMatrix.value.copy(frame.matrix);
    this.uniforms.uActorShadow.value = this.target.depthTexture!;
    const previous = renderer.getRenderTarget();
    const parent = casters.parent;
    const index = parent ? parent.children.indexOf(casters) : -1;
    const scene = SHADOW_SCENE;
    scene.overrideMaterial = this.depthOnly;
    // A cena do sol é a identidade, como a raiz da cena principal: as matrizes do quadro já valem aqui.
    scene.add(casters);
    renderer.setRenderTarget(this.target);
    renderer.clear(false, true, false);
    const { frame: now } = renderer.info.render;
    reuseFrameNumber(renderer, drawn);
    renderer.render(scene, this.camera);
    renderer.info.render.frame = now;
    scene.remove(casters);
    if (parent) {
      // Volta para o mesmo lugar entre os filhos: a ordem de desenho da cena principal não muda.
      parent.children.splice(index, 0, casters);
      casters.parent = parent;
    }
    renderer.setRenderTarget(previous);
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.depthOnly.dispose();
  }
}

/**
 * TRUQUE, depende da ordem em matchScene.ts: o passo roda DEPOIS de `renderer.render(scene, camera)`.
 * Cada `render()` soma 1 em `info.render.frame`, e o three sobe de novo o esqueleto de cada SkinnedMesh
 * (uma textura por corpo) quando o número muda. Voltando ao número anterior ao do desenho principal, o passo
 * usa o mesmo número dele e reaproveita o esqueleto que ele acabou de subir. Se o passo for para antes do
 * desenho principal, ele passa a usar o esqueleto do quadro anterior; se houver outro `render()` entre os
 * dois (a arma na mão), `drawn` tem que dizer qual foi o do mundo, senão o envio duplicado volta.
 * `playerShadow.test.ts` confere a ordem.
 */
export function reuseFrameNumber(renderer: { info: { render: { frame: number } } }, drawn = renderer.info.render.frame): void {
  renderer.info.render.frame = drawn - 1;
}

const SHADOW_SCENE = new THREE.Scene();
SHADOW_SCENE.matrixWorldAutoUpdate = false;
