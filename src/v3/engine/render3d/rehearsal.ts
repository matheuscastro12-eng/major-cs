// Ensaio da partida, atrás da tela de carregamento. A placa só monta o desenho de um material (programa, formato da malha e alvo)
// no primeiro uso dele, e enquanto monta nada muda na tela, nem a página. Sem ensaio o primeiro quadro parava tudo por mais de um
// segundo, e o primeiro tiro e a primeira granada engasgavam no meio do round. Aqui cada combinação é desenhada uma vez, aos poucos.
// São duas filas andando juntas: uma pede os programas, que o navegador monta em paralelo, e a outra desenha cada peça assim que os dela
// ficam prontos.
import * as THREE from 'three';
import { isStirring } from '../matchLoad.ts';
import type { Pace } from './warmup.ts';

/** Uma cena, o olho que a vê e o alvo em que ela é desenhada (null = o canvas). */
export interface Stage { scene: THREE.Scene; camera: THREE.Camera; target: THREE.WebGLRenderTarget | null }
type Piece = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
/** Programa do three. `usedTimes` chega a zero quando o último material que usava ele vai embora, e aí ele nunca mais fica pronto. */
interface Program { id: number; usedTimes: number; isReady: () => boolean }
/** Resposta de um pedido: o programa que cada material usa agora, e todos os que precisam estar prontos antes de desenhar. */
interface Asked { using: Map<THREE.Material, Program>; programs: Program[] }

/** Camada que só a câmera do ensaio vê. As luzes entram nela também: menos luz seria outro programa. */
const LAYER = 30;
/** Teto da espera pela placa entre dois desenhos. */
const FENCE_MS = 1500;
/** Até aqui, uns dois quadros, a placa está acompanhando. */
const KEEPS_UP_MS = 40;
/** Teto da espera por um programa. Passou disto, o desenho espera por ele parado: demora, mas acaba. */
const PROGRAM_MS = 10_000;
/** Programas em montagem ao mesmo tempo. Com 16, 32 ou todos a carga dura o mesmo: quem manda é a estreia dos desenhos, um por vez. */
const MAKING_CAP = 8;

const isPiece = (o: THREE.Object3D): o is Piece => 'material' in o && 'geometry' in o;
const materialsOf = (piece: Piece) => [piece.material].flat();
const isDone = (program: Program) => !program.usedTimes || program.isReady();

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
  /** Um grupo por vez: pede, espera ele inteiro e só então desenha. Quem chama também não adianta o próximo. */
  readonly careful: boolean;
  /** Combinações já desenhadas e malhas que já subiram. */
  private readonly known = new Set<string>();
  private readonly sent = new WeakSet<THREE.BufferGeometry>();
  private readonly tiny = new Map<THREE.WebGLRenderTarget, THREE.WebGLRenderTarget>();
  /** Quantas combinações novas cabem entre duas esperas: dobra enquanto a placa acompanha. */
  private batch = 1;
  /** Programas que ainda estão em montagem. */
  private readonly making = new Set<Program>();
  /** Os pedidos saem um por vez, na ordem em que chegaram. */
  private line: Promise<unknown> = Promise.resolve();

  constructor(renderer: THREE.WebGLRenderer, pace: Pace, alive: () => boolean, careful = false) {
    this.renderer = renderer;
    this.pace = pace;
    this.alive = alive;
    // Sem a extensão o navegador não conta quando um programa ficou pronto, e não há como segurar o teto.
    this.careful = careful || !renderer.extensions.has('KHR_parallel_shader_compile');
  }

  /**
   * Pede já os programas de tudo que há em `roots`, o escondido também, e devolve como desenhar: sobe as texturas e mostra cada peça uma
   * vez. `roots` pode estar fora da cena: entra só na hora do desenho. Com `fresh`, desenha só a combinação que ainda não apareceu.
   */
  ask(stage: Stage, roots: THREE.Object3D[] = [stage.scene], fresh = false): () => Promise<void> {
    const { scene, camera, target } = stage;
    const pieces: Piece[] = [];
    for (const root of roots) root.traverse((o) => { if (isPiece(o)) pieces.push(o); });
    const cues = pieces.map((piece) => ({ piece, asked: this.request(target, () => this.renderer.compile(piece, camera, scene)) }));
    return async () => {
      const eye = camera.clone();
      eye.layers.set(LAYER);
      scene.traverse((o) => { if (o instanceof THREE.Light) o.layers.enable(LAYER); });
      if (this.careful) for (const { asked } of cues) await this.made((await asked).programs);
      let news = 0;
      for (const { piece, asked } of cues) {
        const { using, programs } = await asked;
        const key = materialsOf(piece).map((m) => `${using.get(m)?.id}|${m.blending}${m.transparent}${m.colorWrite}`).join('/') + `|${target?.texture.uuid}|${layoutOf(piece.geometry)}`;
        const novel = !this.known.has(key);
        if (!novel && (fresh || this.sent.has(piece.geometry))) continue;
        await this.made(programs);
        await this.upload(materialsOf(piece));
        if (novel) await this.still();
        if (!this.alive()) return;
        this.known.add(key);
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
    };
  }

  /** Pede e desenha. */
  run(stage: Stage, roots?: THREE.Object3D[], fresh?: boolean): Promise<void> {
    return this.ask(stage, roots, fresh)();
  }

  /** Entra na fila dos pedidos: na vez dele, e com vaga, `compile` roda no alvo em que vai desenhar. Para o canvas nasceria outro programa. */
  request(target: THREE.WebGLRenderTarget | null, compile: () => Iterable<THREE.Material>): Promise<Asked> {
    const asked = this.line.then(async (): Promise<Asked> => {
      while (this.alive() && this.crowded()) await this.pace(true);
      const using: Asked['using'] = new Map();
      if (!this.alive()) return { using, programs: [] };
      const { renderer } = this;
      const all = () => (renderer.info.programs ?? []) as unknown as Program[];
      const [before, count] = [renderer.getRenderTarget(), all().length];
      renderer.setRenderTarget(target);
      for (const m of compile()) {
        const { currentProgram } = renderer.properties.get(m) as { currentProgram?: Program };
        if (currentProgram) using.set(m, currentProgram);
      }
      renderer.setRenderTarget(before);
      // Material de duas faces liga dois programas, e só o último fica como o atual.
      const born = all().slice(count);
      for (const program of born) this.making.add(program);
      await this.pace();
      return { using, programs: [...new Set([...using.values(), ...born])] };
    });
    this.line = asked.catch(() => {});
    return asked;
  }

  private crowded(): boolean {
    if (this.making.size >= MAKING_CAP) for (const program of this.making) if (isDone(program)) this.making.delete(program);
    return this.making.size >= MAKING_CAP;
  }

  /** Espera a entrada dos times assentar: uma estreia, ou uma foto subindo, prende a placa por um décimo de segundo, e no meio de um movimento isso é um soluço. */
  async still(): Promise<void> {
    while (this.alive() && isStirring()) await this.pace(true);
  }

  /** Espera estes programas ficarem prontos. */
  private async made(programs: readonly Program[]): Promise<void> {
    const start = performance.now();
    while (this.alive() && !programs.every(isDone) && performance.now() - start < PROGRAM_MS) await this.pace(true);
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
    await this.still();
    if (!this.alive()) return;
    texture.addLayerUpdate(0);
    this.renderer.initTexture(texture);
    const bind = () => state.bindTexture(gl.TEXTURE_2D_ARRAY, (properties.get(texture) as { __webglTexture: WebGLTexture }).__webglTexture);
    for (let i = 1; i < depth; i++) {
      await this.pace();
      await this.still();
      if (!this.alive()) return;
      bind();
      state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, texture.flipY);
      state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, texture.premultiplyAlpha);
      state.pixelStorei(gl.UNPACK_ALIGNMENT, texture.unpackAlignment);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, data, i * width * height * 4);
    }
    await this.pace();
    await this.still();
    if (!this.alive()) return;
    bind();
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    state.unbindTexture();
  }

  /** Um passo de tela cheia no alvo dele, em miniatura, assim que o pedido dele fica pronto. */
  async pass(asked: Promise<Asked>, draw: (into: THREE.WebGLRenderTarget) => void, target: THREE.WebGLRenderTarget): Promise<void> {
    await this.made((await asked).programs);
    await this.still();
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
    const { ms } = await this.drain(() => this.pace(true));
    this.batch = ms > KEEPS_UP_MS ? 1 : Math.min(8, this.batch * 2);
  }

  /** Pergunta à placa, uma vez por `turn`, se ela já acabou o que recebeu. Devolve em quantos ms. */
  async drain(turn: () => Promise<void> = () => new Promise((resolve) => { setTimeout(resolve); })): Promise<{ ms: number }> {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const start = performance.now();
    do {
      await turn();
    } while (fence && this.alive() && performance.now() - start < FENCE_MS && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED);
    gl.deleteSync(fence);
    return { ms: performance.now() - start };
  }
}
