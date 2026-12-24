// Ensaio da partida, atrás da tela de carregamento. A placa só monta o desenho de um material (programa, formato da malha e alvo)
// no primeiro uso dele, e enquanto monta nada muda na tela, nem a página. Sem ensaio o primeiro quadro parava tudo por mais de um
// segundo, e o primeiro tiro e a primeira granada engasgavam no meio do round. Aqui cada combinação é desenhada uma vez, aos poucos.
import * as THREE from 'three';
import type { Pace } from './warmup.ts';

/** Uma cena, o olho que a vê e o alvo em que ela é desenhada (null = o canvas). */
export interface Stage { scene: THREE.Scene; camera: THREE.Camera; target: THREE.WebGLRenderTarget | null }
type Piece = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;

/** Camada que só a câmera do ensaio vê. As luzes entram nela também: menos luz seria outro programa. */
const LAYER = 30;
/** Teto da espera pela placa entre dois desenhos. */
const FENCE_MS = 1500;

const isPiece = (o: THREE.Object3D): o is Piece => 'material' in o && 'geometry' in o;
const materialsOf = (piece: Piece) => [piece.material].flat();

/** Formato da malha para a placa: nomes, tipos e passo dos vetores. */
export function layoutOf(geometry: THREE.BufferGeometry): string {
  return Object.entries(geometry.attributes).map(([name, a]) => {
    const { data, offset } = a as THREE.InterleavedBufferAttribute;
    return `${name}${a.itemSize}${a.array?.constructor.name}${a.normalized ? 'n' : ''}${(a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute ? 'i' : ''}${data ? `${data.stride}+${offset}` : ''}`;
  }).join();
}

export class Rehearsal {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly pace: Pace;
  private readonly alive: () => boolean;
  /** Combinações já desenhadas e malhas que já subiram. */
  private readonly known = new Set<string>();
  private readonly sent = new WeakSet<THREE.BufferGeometry>();
  private readonly tiny = new Map<THREE.WebGLRenderTarget, THREE.WebGLRenderTarget>();
  /** Quantas combinações novas cabem entre duas esperas: dobra enquanto a placa acompanha. */
  private batch = 1;

  constructor(renderer: THREE.WebGLRenderer, pace: Pace, alive: () => boolean) {
    this.renderer = renderer;
    this.pace = pace;
    this.alive = alive;
  }

  /**
   * Compila, sobe as texturas e desenha tudo que há em `roots`, o escondido também. `roots` pode estar fora da cena: entra só na hora
   * do desenho. Com `fresh`, desenha só a combinação que ainda não apareceu.
   */
  async run(stage: Stage, roots: THREE.Object3D[] = [stage.scene], fresh = false): Promise<void> {
    const pieces: Piece[] = [];
    for (const root of roots) root.traverse((o) => { if (isPiece(o)) pieces.push(o); });
    const keys = await this.compile(stage, pieces);
    await this.upload(pieces.flatMap(materialsOf));
    const eye = stage.camera.clone();
    eye.layers.set(LAYER);
    stage.scene.traverse((o) => { if (o instanceof THREE.Light) o.layers.enable(LAYER); });
    let news = 0;
    for (const [i, piece] of pieces.entries()) {
      if (!this.alive()) return;
      const novel = !this.known.has(keys[i]);
      if (!novel && (fresh || this.sent.has(piece.geometry))) continue;
      this.known.add(keys[i]);
      this.sent.add(piece.geometry);
      this.show(stage, eye, piece, roots);
      if (novel && ++news >= this.batch) {
        news = 0;
        await this.settled();
      } else {
        await this.pace();
      }
    }
    if (news) await this.settled();
  }

  /** Liga os programas em paralelo, um pedido por vez, e espera o driver. Devolve a combinação de cada peça. */
  private async compile({ scene, camera, target }: Stage, pieces: Piece[]): Promise<string[]> {
    const { renderer } = this;
    const waiting = new Set<{ isReady: () => boolean }>();
    const keys: string[] = [];
    for (const piece of pieces) {
      if (!this.alive()) return keys;
      const before = renderer.getRenderTarget();
      // Compilar para o canvas gera outro programa: o certo nasceria no meio do jogo.
      renderer.setRenderTarget(target);
      renderer.compile(piece, camera, scene);
      renderer.setRenderTarget(before);
      keys.push(materialsOf(piece).map((m) => {
        const program = (renderer.properties.get(m) as { currentProgram?: { id: number; isReady: () => boolean } }).currentProgram;
        if (program) waiting.add(program);
        return `${program?.id}|${m.blending}${m.transparent}${m.colorWrite}`;
      }).join('/') + `|${target?.texture.uuid}|${layoutOf(piece.geometry)}`);
      await this.pace();
    }
    while (this.alive() && waiting.size) {
      for (const program of waiting) if (program.isReady()) waiting.delete(program);
      if (waiting.size) await this.pace(true);
    }
    return keys;
  }

  /** Sobe o que os programas vão ler, uma textura por vez: as do material e as que os remendos de shader penduram nos uniformes. */
  private async upload(materials: THREE.Material[]): Promise<void> {
    const textures = new Set<THREE.Texture>();
    for (const m of new Set(materials)) {
      const { uniforms = {} } = this.renderer.properties.get(m) as { uniforms?: Record<string, THREE.IUniform> };
      for (const value of [...Object.values(m), ...Object.values(uniforms).map((u) => u.value)]) {
        if (value instanceof THREE.Texture && !value.isRenderTargetTexture && value.version && value.image) textures.add(value);
      }
    }
    for (const texture of textures) {
      if (!this.alive()) return;
      if ((this.renderer.properties.get(texture) as { __version?: number }).__version === texture.version) continue;
      this.renderer.initTexture(texture);
      await this.pace();
    }
  }

  /** Fotos em camadas: uma camada por fatia. De uma vez eram 50 MB num quadro só. */
  async uploadLayers(texture: THREE.DataArrayTexture): Promise<void> {
    const { state, properties } = this.renderer;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const { width, height, depth, data } = texture.image as { width: number; height: number; depth: number; data: Uint8Array };
    // A primeira passa pelo three, que reserva o espaço de todas. As outras vão direto: por ele, adiar os níveis menores para a última
    // muda a chave da textura e cada camada cairia numa textura nova.
    texture.addLayerUpdate(0);
    this.renderer.initTexture(texture);
    const bind = () => state.bindTexture(gl.TEXTURE_2D_ARRAY, (properties.get(texture) as { __webglTexture: WebGLTexture }).__webglTexture);
    for (let i = 1; i < depth; i++) {
      await this.pace();
      if (!this.alive()) return;
      bind();
      state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, texture.flipY);
      state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, texture.premultiplyAlpha);
      state.pixelStorei(gl.UNPACK_ALIGNMENT, texture.unpackAlignment);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, data, i * width * height * 4);
    }
    await this.pace();
    if (!this.alive()) return;
    bind();
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    state.unbindTexture();
  }

  /** Um passo de tela cheia no alvo dele, em miniatura. */
  async pass(draw: (into: THREE.WebGLRenderTarget) => void, target: THREE.WebGLRenderTarget): Promise<void> {
    if (!this.alive()) return;
    draw(this.small(target));
    await this.settled();
  }

  dispose(): void {
    for (const target of this.tiny.values()) {
      target.depthTexture?.dispose();
      target.dispose();
    }
    this.tiny.clear();
  }

  /** Mesmo formato em 4x4: para a placa a combinação é a mesma, sem gastar com pontos nem sujar a imagem de verdade. */
  private small(target: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
    let copy = this.tiny.get(target);
    if (!copy) {
      copy = target.clone();
      copy.setSize(4, 4);
      this.tiny.set(target, copy);
    }
    return copy;
  }

  /** Desenha esta peça e nada mais, mesmo escondida, vazia ou fora do quadro. */
  private show({ scene, target }: Stage, eye: THREE.Camera, piece: Piece, roots: THREE.Object3D[]): void {
    const { renderer } = this;
    const undo: (() => void)[] = [];
    let top: THREE.Object3D = piece;
    for (let o: THREE.Object3D | null = piece; o; o = o.parent) {
      top = o;
      if (o.visible) continue;
      const hidden = o;
      hidden.visible = true;
      undo.push(() => { hidden.visible = false; });
    }
    if (top !== scene && roots.includes(top)) {
      scene.add(top);
      undo.push(() => { scene.remove(top); });
    }
    const { frustumCulled, geometry } = piece;
    piece.frustumCulled = false;
    piece.layers.enable(LAYER);
    undo.push(() => {
      piece.frustumCulled = frustumCulled;
      piece.layers.disable(LAYER);
    });
    // Fila de partículas vazia não chega a desenhar: finge uma.
    for (const list of [piece as unknown as { count?: number }, geometry as unknown as { instanceCount?: number }] as Record<string, number>[]) {
      for (const name of ['count', 'instanceCount']) {
        if (list[name] !== 0) continue;
        list[name] = 1;
        undo.push(() => { list[name] = 0; });
      }
    }
    if (!geometry.drawRange.count) {
      geometry.setDrawRange(0, 3);
      undo.push(() => geometry.setDrawRange(0, 0));
    }
    const { needsUpdate } = renderer.shadowMap;
    const before = renderer.getRenderTarget();
    // A sombra do mapa é desenhada uma vez só, com tudo: aqui só haveria esta peça.
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(target && this.small(target));
    // No canvas, um ponto no canto: ele já está na página.
    if (!target) {
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
    }
    renderer.render(scene, eye);
    if (!target) renderer.setScissorTest(false);
    renderer.setRenderTarget(before);
    renderer.shadowMap.needsUpdate = needsUpdate;
    undo.reverse().forEach((back) => back());
  }

  /** Espera a placa acabar o que recebeu. É o mesmo processo que pinta a página: um desenho novo por vez não a segura. */
  async settled(): Promise<void> {
    const { turns } = await this.drain(() => this.pace(true));
    this.batch = turns > 2 ? 1 : Math.min(8, this.batch * 2);
  }

  /** Pergunta à placa, uma vez por `turn`, se ela já acabou o que recebeu. Devolve quantas perguntas e quantos ms. */
  async drain(turn: () => Promise<void> = () => new Promise((resolve) => { setTimeout(resolve); })): Promise<{ turns: number; ms: number }> {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const start = performance.now();
    let turns = 0;
    do {
      await turn();
      turns++;
    } while (fence && this.alive() && performance.now() - start < FENCE_MS && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED);
    gl.deleteSync(fence);
    return { turns, ms: performance.now() - start };
  }
}
