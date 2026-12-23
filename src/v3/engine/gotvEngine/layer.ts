// A camada da engine embaixo da cena do GOTV. O Xash3D desenha mapa, céu e corpos; por cima, o three desenha só o que não
// existe no motor (arma na mão, granadas, fumaça, C4, placas, HUD), recortado por uma cópia invisível do mapa e dos corpos.
import * as THREE from 'three';
import type { MapId } from '../../types.ts';
import { bodyFiles, bodyScale, skinMatrix } from './bodies.ts';
import { startEngine } from './engine.ts';
import type { EngineFile, GotvEngine } from './engine.ts';
import { mapTextures, skybox } from './images.ts';
import { loadMapFile } from './mapFile.ts';
import { anglesOf, AT, engineFov, FrameWriter, toEngine, UNITS_PER_METRE } from './protocol.ts';

export interface EngineLayerOptions {
  host: HTMLElement;
  /** O canvas do three: o da engine entra logo atrás dele. */
  front: HTMLCanvasElement;
  mapId: MapId;
  metre: number;
  quality: 'low' | 'high';
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** Malha do mapa: vira só profundidade. */
  map: THREE.Mesh;
  /** O céu: vira foto para a engine e some da cena. O horizonte fica no three, perto demais para caber numa foto. */
  sky: THREE.Object3D;
  /** Tudo que não pode sair na foto do céu. */
  hidden: readonly THREE.Object3D[];
  eye: THREE.Vector3;
  fog: THREE.Fog;
  /** Direção de onde vem o sol e a cor dele. */
  sun: { from: THREE.Vector3; color: THREE.Color };
  /** [céu à vista, luz rebatida] num ponto, 0..1. */
  lightAt: (p: THREE.Vector3) => readonly [number, number];
  /** Corpos à vista neste quadro, com o pé de cada um. */
  bodies: () => { mesh: THREE.SkinnedMesh; at: THREE.Vector3 }[];
  /** Clarões, fogo e C4: acendem o mapa da engine também. */
  lights: readonly THREE.PointLight[];
  /** Todas as malhas que podem aparecer, para virarem modelo antes da partida. */
  shapes: () => { name: string; mesh: THREE.SkinnedMesh; gain: number }[];
}

export interface EngineLayer {
  readonly canvas: HTMLCanvasElement;
  render(camera: THREE.PerspectiveCamera, now: number): void;
  resize(width: number, height: number, ratio: number): void;
  dispose(): void;
}

/** Soma de luz por cima de outro canvas não pode escurecer o que está embaixo: a transparência fica como estava. */
export function lightenOnly(root: THREE.Object3D): void {
  root.traverse((object) => {
    for (const m of [(object as Partial<THREE.Mesh>).material ?? []].flat()) {
      if (m.blending !== THREE.AdditiveBlending) continue;
      m.blending = THREE.CustomBlending;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendDst = THREE.OneFactor;
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
    }
  });
}

/** Apaga o que cobre: escreve profundidade e deixa o pixel transparente, para a camada de baixo aparecer. */
export function cutout(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
    blending: THREE.NoBlending,
    vertexShader: `#include <common>
#include <skinning_pars_vertex>
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
}`,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
  });
}

export async function createEngineLayer(o: EngineLayerOptions): Promise<EngineLayer> {
  const scale = UNITS_PER_METRE / o.metre;
  const canvas = document.createElement('canvas');
  canvas.id = 'canvas';
  canvas.style.cssText = 'position:absolute;inset:0;display:block;width:100%;height:100%;pointer-events:none';
  canvas.width = Math.max(2, o.front.width);
  canvas.height = Math.max(2, o.front.height);
  canvas.dataset.engine = 'xash3d';

  // A foto do céu sai antes, com o resto escondido.
  const show = o.hidden.map((h) => h.visible);
  o.hidden.forEach((h) => { h.visible = false; });
  const fog = o.scene.fog;
  o.scene.fog = null;
  o.sky.position.copy(o.eye);
  o.sky.updateMatrixWorld();
  const photo = skybox(o.renderer, o.scene, o.eye, `rtm_${o.mapId}`, o.quality === 'high' ? 1024 : 512);
  o.scene.fog = fog;
  o.hidden.forEach((h, i) => { h.visible = show[i]; });
  // A sombra do sol é desenhada uma vez só, e a foto do céu acabou de gastar essa vez com o mapa escondido.
  o.renderer.shadowMap.needsUpdate = true;

  const slots = new Map<THREE.BufferGeometry, { slot: number; scale: number }>();
  const files: EngineFile[] = [...photo];
  const names: string[] = [];
  for (const { name, mesh, gain } of o.shapes()) {
    const size = bodyScale(mesh, scale);
    files.push(...bodyFiles(name, mesh, size, gain));
    slots.set(mesh.geometry, { slot: names.push(name) - 1, scale: size });
  }
  const [bsp, textures] = await Promise.all([
    loadMapFile(`${import.meta.env.BASE_URL}gotv-engine/maps/${o.mapId}.bin`),
    mapTextures(o.mapId, o.quality === 'high' ? 1024 : 512),
  ]);
  files.push({ path: `maps/${o.mapId}.bsp`, data: bsp }, ...textures);

  o.host.insertBefore(canvas, o.front);
  let engine: GotvEngine;
  try {
    engine = await startEngine(canvas, o.mapId, files, import.meta.env.DEV ? (line) => { (globalThis as { gotvLog?: string[] }).gotvLog?.push(line); } : undefined);
    for (let i = 0; i < names.length; i++) await engine.model(i, `models/${names[i]}.mdl`);
    await engine.live;
    // As mensagens da subida ficariam alguns segundos no canto da tela.
    engine.command('clear');
  } catch (error) {
    canvas.remove();
    throw error;
  }

  // Daqui em diante o mapa só recorta: um material barato, sem cor.
  const solid = o.map.material;
  const depth = cutout();
  o.map.material = depth;
  o.sky.visible = false;

  const writer = new FrameWriter(engine.state);
  const pool: THREE.Matrix4[] = [];
  const [right, up, forward] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const color = o.fog.color.clone().convertLinearToSRGB();
  engine.state.set([color.r * 255, color.g * 255, color.b * 255], AT.fogColor);
  toEngine(o.sun.from.clone().normalize().negate(), 1, engine.state, AT.sun);
  const warm = o.sun.color.clone().lerp(new THREE.Color(1, 1, 1), 0.35).convertLinearToSRGB();
  engine.state.set([warm.r, warm.g, warm.b], AT.sunColor);
  const chest = new THREE.Vector3();
  const glow = new THREE.Color();
  let size = '';
  if (import.meta.env.DEV) Object.assign(globalThis, { gotvEngine: engine });

  return {
    canvas,
    render(camera, now) {
      const { state } = engine;
      toEngine(camera.position, scale, state, AT.camera);
      camera.updateMatrixWorld();
      camera.matrixWorld.extractBasis(right, up, forward);
      state.set(anglesOf(forward.negate(), right, up), AT.angles);
      state[AT.fov] = engineFov(camera.fov, camera.aspect);
      // Neblina exponencial, mais fraca que a linear no meio do caminho. A vista aérea recua as duas.
      state[AT.fogDensity] = 0.3 / (((o.fog.near + o.fog.far) / 2) * scale);
      writer.reset();
      let used = 0;
      for (const { mesh, at } of o.bodies()) {
        const model = slots.get(mesh.geometry);
        // A câmera livre nasce dentro da cabeça de alguém. O three corta o que está colado nela; o motor mostraria a máscara por dentro.
        const inside = Math.hypot(at.x - camera.position.x, at.z - camera.position.z) < camera.near && Math.abs(at.y + 1.6 * o.metre - camera.position.y) < 0.5 * o.metre;
        if (!model || inside) continue;
        const from = used;
        for (let b = 0; b < mesh.skeleton.bones.length; b++, used++) skinMatrix(mesh, b, pool[used] ??= new THREE.Matrix4());
        const [sky, bounce] = o.lightAt(chest.copy(at).setY(at.y + 1.2 * o.metre));
        writer.item(model.slot, pool.slice(from, used).map((m) => m.elements), at, scale, model.scale, [60 + 45 * sky + 60 * bounce, 40 + 110 * THREE.MathUtils.smoothstep(sky, 0.3, 0.75)]);
      }
      for (const light of o.lights) {
        if (light.intensity < 0.05) continue;
        // O motor soma luz em linha reta até o raio; a cor carrega a força a dois metros dela.
        const force = Math.min(1, light.intensity / (2 * o.metre) ** light.decay / 9);
        const tone = glow.copy(light.color).convertLinearToSRGB();
        writer.light(light.getWorldPosition(chest), scale, (light.distance || 8 * o.metre) * scale * 0.75, [tone.r * force * 255, tone.g * force * 255, tone.b * force * 255]);
      }
      engine.flush();
      engine.step(now);
    },
    resize(width, height, ratio) {
      const [w, h] = [Math.max(2, Math.floor(width * ratio)), Math.max(2, Math.floor(height * ratio))];
      if (size === `${w}x${h}`) return;
      size = `${w}x${h}`;
      engine.resize(w, h);
    },
    dispose() {
      engine.stop();
      o.map.material = solid;
      o.sky.visible = true;
      depth.dispose();
      canvas.remove();
    },
  };
}
