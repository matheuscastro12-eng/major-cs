/* eslint-disable react-refresh/only-export-components -- página de medição, não passa pelo hot reload do jogo */
// Abre a partida de verdade com um save novo. ?screen=live (tela inteira) ou scene (só a cena 3D), ?map, ?view, ?gpu=off.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@game/index.css';
import '@game/v3/styles/cabine.css';
import '@game/v3/styles/motion.css';
import Live from '@game/v3/components/LiveMatchScreen';
import { MatchViewport3D } from '@game/v3/components/MatchViewport3D';
import { I18nProvider } from '@game/v3/i18n';
import { openLocale } from '@game/v3/i18n/core';
import { createInitialCareerState } from '@game/v3/data/initialState';
import { createLiveMatch, tickLiveMatch } from '@game/v3/engine/liveMatch';
import { readGpu, deviceQuality } from '@game/v3/engine/render3d/device';
import { PostPipeline } from '@game/v3/engine/render3d/post';
import { ActorShadowPass } from '@game/v3/engine/render3d/playerShadow';
import { ResolutionGovernor } from '@game/v3/engine/render3d/resolution';
import type { LiveMatchState, MapId, MapMeta } from '@game/v3/types';
import * as THREE from 'three';
import { probe } from './probe';

type Loose = Record<string, unknown> & { [key: string]: never };
const query = new URLSearchParams(location.search);
const map = (query.get('map') ?? 'de_dust2') as MapId;
const quality = (query.get('quality') ?? 'high') as 'high' | 'low';
const view = (query.get('view') ?? 'GOTV_FPS') as 'GOTV_FPS' | 'BROADCAST';
const skip = Number(query.get('skip') ?? 0);
const pov = Number(query.get('pov') ?? 0);
const pinned = Number(query.get('scale') ?? 0);
localStorage.clear();
localStorage.setItem('rtm-v3-live-graphics', quality === 'high' ? 'HIGH' : 'LIGHT');
if (query.get('graphics') === 'auto') localStorage.removeItem('rtm-v3-live-graphics');

// ── Chaves de medição: mexem nos protótipos, só nesta página ──
let post: { renderer: THREE.WebGLRenderer; enabled: boolean; target: THREE.WebGLRenderTarget | null } | null = null;
let world: THREE.Object3D | null = null;
const P = PostPipeline.prototype as unknown as Loose;
const resize = P.setSize as unknown as (this: unknown, ...a: unknown[]) => unknown;
Object.assign(PostPipeline.prototype, {
  setSize(this: never, ...a: unknown[]) { if (post !== this) split((post = this as NonNullable<typeof post>).renderer); return resize.apply(this, a); },
});
const pixel = { [WebGL2RenderingContext.UNSIGNED_BYTE]: new Uint8Array(4), [WebGL2RenderingContext.FLOAT]: new Float32Array(4), [WebGL2RenderingContext.HALF_FLOAT]: new Uint16Array(4) } as Record<number, ArrayBufferView>;
/** Lê um ponto do alvo que acabou de ser desenhado: só assim a placa tem que terminar. finish() no Chrome é só um flush, e ler outro alvo não espera por este. */
function settle(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const [read, draw] = [gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)];
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target ? (renderer.properties.get(target) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer : null);
  const [format, type] = [gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT), gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE)];
  const known = pixel[type] ? type : gl.UNSIGNED_BYTE;
  gl.readPixels(0, 0, 1, 1, known === type ? format : gl.RGBA, known, pixel[known]);
  const error = gl.getError();
  if (error) console.warn('leitura falhou', error, target?.width, format, type);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
}
let eye: THREE.Camera | null = null;
/** Prepara o ensaio do mundo congelado: devolve as versões, cada uma sem uma parte. Quem mede é o run.mjs, pelo tempo de CPU do processo da placa. */
const leaf = (o: THREE.Object3D) => (((o as THREE.Mesh).material as THREE.Material | undefined)?.alphaTest ?? 0) > 0;
let versions: Record<string, [THREE.WebGLRenderTarget, () => () => void]> = {};
function trial(): string[] {
  const { renderer, target } = post!;
  const scene = world!.parent as THREE.Scene;
  const from = target ?? new THREE.WebGLRenderTarget(renderer.domElement.width, renderer.domElement.height, { type: THREE.HalfFloatType, samples: 4 });
  const [tiny, plain] = [from.clone(), from.clone()];
  tiny.setSize(4, 4);
  plain.samples = 0;
  const basic = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const hide = (pick: (o: THREE.Object3D) => boolean) => () => { const off: THREE.Object3D[] = []; scene.traverse((o) => { if (o.visible && pick(o)) { o.visible = false; off.push(o); } }); return () => off.forEach((o) => { o.visible = true; }); };
  const nothing = () => () => {};
  versions = {
    'tudo': [from, nothing],
    'só vértices (alvo 4x4)': [tiny, nothing],
    'sem multiamostragem': [plain, nothing],
    'sombreador simples': [from, () => { scene.overrideMaterial = basic; return () => { scene.overrideMaterial = null; }; }],
    'sem bonecos e armas': [from, hide((o) => o === world)],
    'sem raio X': [from, hide((o) => o.name === 'xray')],
    'sem cenário modelado': [from, hide((o) => o.name === 'dressing' && o instanceof THREE.Group)],
    'sem folhagem': [from, hide((o) => o.name === 'dressing' && leaf(o))],
    'sem malha do mapa': [from, hide((o) => o.name === 'map-lit')],
    'sem terreno': [from, hide((o) => o.name === 'terrain')],
    'sem horizonte': [from, hide((o) => o.name === 'horizon')],
    'sem telhados': [from, hide((o) => o.name === 'roofs')],
    // Só as que somam zero: a imagem é a mesma. O three recompila os programas com menos luzes.
    'sem luzes apagadas': [from, hide((o) => o instanceof THREE.Light && o.intensity === 0)],
  };
  busy = true;
  return Object.keys(versions);
}
function shoot(name: string, times: number): void {
  const { renderer } = post!, scene = world!.parent as THREE.Scene, [into, change] = versions[name];
  const back = change(), before = renderer.getRenderTarget();
  for (let n = 0; n < times; n++) {
    renderer.setRenderTarget(into);
    renderer.clear();
    raw!.call(renderer, scene, eye!);
    settle(renderer, into);
  }
  renderer.setRenderTarget(before);
  back();
}
let busy = false;
let raw: THREE.WebGLRenderer['render'] | null = null;
function split(renderer: THREE.WebGLRenderer): void {
  const draw = (raw = renderer.render);
  renderer.render = function (scene, camera) {
    if (world && scene === world.parent) eye = camera;
    // Durante o ensaio o jogo não desenha: a fila da placa é só dele.
    if (busy) return;
    return draw.call(renderer, scene, camera);
  };
}
const realShadow = ActorShadowPass.prototype.render;
ActorShadowPass.prototype.render = function (...a) { world = a[1]; return realShadow.apply(this, a); };
if (pinned) {
  Object.defineProperty(ResolutionGovernor.prototype, 'scale', { get: () => pinned });
  ResolutionGovernor.prototype.frame = () => false;
  ResolutionGovernor.prototype.start = () => {};
}
Object.assign(window, {
  __bench: {
    trial, shoot, rest() { busy = false; },
    /** Triângulos por parte da cena, do que a câmera alcança agora. */
    parts() {
      const out: Record<string, number> = {}, view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye!.projectionMatrix, eye!.matrixWorldInverse));
      world?.parent?.traverseVisible((o) => {
        if (!(o instanceof THREE.Mesh) || (o.frustumCulled && !view.intersectsObject(o))) return;
        const g = o.geometry as THREE.BufferGeometry, n = Math.min(g.index?.count ?? g.getAttribute('position').count, g.drawRange.count) / 3;
        const name = o.name || o.parent?.name || 'sem nome';
        out[name] = Math.round((out[name] ?? 0) + n * (o instanceof THREE.InstancedMesh ? o.count : 1));
      });
      return Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 12);
    },
    info: () => ({
      gpu: readGpu().name, auto: deviceQuality(), caiu: localStorage.getItem('rtm-v3-live-fell') !== null, post: post?.enabled ?? null, cena: post?.target && `${post.target.width}x${post.target.height}`, dpr: devicePixelRatio, canvas: [document.querySelector('canvas')?.width, document.querySelector('canvas')?.height],
      programs: post?.renderer.info.programs?.length, memory: post?.renderer.info.memory, textures: probe.textures, shaders: probe.shaders, uploads: probe.uploads,
    }),
  },
});
const initial = createLiveMatch(createInitialCareerState(), map, { startRound: 1, seed: Number(query.get('match') ?? 11) });
const nothing = () => {};

function Scene() {
  const [match, set] = useState<LiveMatchState>(initial);
  const [paused, pause] = useState(false);
  const skipped = useRef(false);
  // ?skip: adianta a partida e congela no primeiro passo. A imagem é a mesma em toda rodada.
  const advance = (dt: number, meta: MapMeta) => {
    if (skip && skipped.current) return;
    skipped.current = true;
    set((m) => { let next = m; for (let s = 0; s < skip; s += 0.1) next = tickLiveMatch(next, 0.1, meta); return skip ? next : tickLiveMatch(m, dt, meta); });
    if (skip) { pause(true); probe.marks.frozen = performance.now(); }
  };
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <MatchViewport3D match={paused ? { ...match, paused: true } : match} view={view} quality={quality} xray={view === 'BROADCAST' || skip > 0} povPlayerId={skip ? initial.units[pov].id : undefined} onAdvance={advance}
        onSceneChange={(on) => { if (on) probe.marks.ready ??= performance.now(); }} />
    </div>
  );
}
function Screen() {
  useEffect(() => {
    const id = setInterval(() => { if ((window as unknown as { __RTM_READY?: boolean }).__RTM_READY) { probe.marks.ready ??= performance.now(); clearInterval(id); } }, 10);
    return () => clearInterval(id);
  }, []);
  return <Live initial={initial} checkpoint={nothing} home="furia" tag="FUR" solo={null} saveSolo={nothing} manager={false} finish={nothing} exit={nothing} life={null} muted onToggleMute={nothing} />;
}
probe.marks.mount = performance.now();
void openLocale().then(() => createRoot(document.getElementById('root')!).render(<I18nProvider>{query.get('screen') === 'live' ? <Screen /> : <Scene />}</I18nProvider>));
