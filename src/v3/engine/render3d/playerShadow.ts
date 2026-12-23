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
   */
  render(renderer: THREE.WebGLRenderer, casters: THREE.Object3D, bodies: readonly THREE.Object3D[], view: THREE.Camera, groundY: number, on: boolean): void {
    this.uniforms.uActorShadowOn.value = on ? 1 : 0;
    if (!on) return;
    view.getWorldDirection(this.forward);
    const frame = actorShadowFrame(this.sun, actorShadowFocus(view.position, this.forward, groundY, this.metre, this.focus), this.metre, this.size);
    this.camera.matrixWorld.copy(frame.view).invert();
    this.camera.matrixWorldInverse.copy(frame.view);
    this.camera.projectionMatrix.copy(frame.projection);
    this.camera.projectionMatrixInverse.copy(frame.projection).invert();
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    this.uniforms.uActorShadowMatrix.value.copy(frame.matrix);
    this.uniforms.uActorShadow.value = this.target.depthTexture!;
    const shown = this.shown;
    shown.length = 0;
    for (const body of bodies) {
      shown.push(body.visible);
      const at = this.probe.copy(body.position).applyMatrix4(frame.matrix);
      body.visible = at.x > -REACH_MARGIN && at.x < 1 + REACH_MARGIN && at.y > -REACH_MARGIN && at.y < 1 + REACH_MARGIN;
    }

    const previous = renderer.getRenderTarget();
    const parent = casters.parent;
    const index = parent ? parent.children.indexOf(casters) : -1;
    const scene = SHADOW_SCENE;
    scene.overrideMaterial = this.depthOnly;
    scene.add(casters);
    // A cena do sol é a identidade, como a raiz da cena principal: atualiza só o pose deste quadro.
    casters.updateMatrixWorld(true);
    renderer.setRenderTarget(this.target);
    renderer.clear(false, true, false);
    // Chamado logo depois do desenho principal: com o mesmo número de quadro o three não sobe de novo
    // o esqueleto de cada corpo (uma textura por corpo), que custava mais que o passo inteiro.
    renderer.info.render.frame -= 1;
    renderer.render(scene, this.camera);
    scene.remove(casters);
    if (parent) {
      // Volta para o mesmo lugar entre os filhos: a ordem de desenho da cena principal não muda.
      parent.children.splice(index, 0, casters);
      casters.parent = parent;
    }
    renderer.setRenderTarget(previous);
    bodies.forEach((body, i) => { body.visible = shown[i]; });
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.depthOnly.dispose();
  }
}

const SHADOW_SCENE = new THREE.Scene();
SHADOW_SCENE.matrixWorldAutoUpdate = false;
