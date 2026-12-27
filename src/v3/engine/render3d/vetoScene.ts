// Mesa do veto: os mapas em maquete, numa fila que corre para o lado. O mapa banido desmorona e sai da fila.
// As maquetes vêm de scripts/bake-mini3d.ts: a malha da partida vista de cima e um mapa de alturas, de onde o shader tira sombra.
import * as THREE from 'three';
import { assetUrl } from '../../assets.ts';
import type { MapId } from '../../types.ts';
import { MAP_THEMES } from './mapThemes.ts';
import { MINI, miniSun, unpackMini } from './miniFormat.ts';

type Spot = [number, number, number];
type MiniIndex = Record<MapId, { tall: number; a: Spot; b: Spot }>;

/** Onde o palco fica dentro da tela, em pixels. A maquete da vez enche esse retângulo. */
export interface StageRect { x: number; y: number; width: number; height: number }
/** Bombs da maquete da vez, em pixels da tela. */
export type SiteMarks = { a: [number, number]; b: [number, number]; shown: number };

export interface VetoSceneOptions {
  /** Sem corrida, tremor nem queda: só troca. */
  calm: boolean;
  onMarks: (marks: SiteMarks) => void;
  /** O aparelho não dá conta da cena: quem chamou descarta e mostra as fotos. */
  onSlow: () => void;
}

const SPACING = 2.2;
const FOV = 24;
/** Inclinação da câmera sobre a mesa. */
const PITCH = 0.62;
/** Largura da maquete girando, com folga, em unidades da cena. */
const SPAN = 2.16;
const FALL_S = 1.25;
/** Pixels por ponto da tela: teto, piso e o quadro lento que faz a cena descer um degrau. */
const MAX_RATIO = 1.5;
const MIN_RATIO = 0.6;
const SLOW_MS = 22;
/** Quadro lento demais para insistir: já no piso, e em qualquer resolução. */
const STUCK_MS = 40;
const HOPELESS_MS = 90;
/** Quanto a luz da mesa abre em cada mapa: a Train é quase toda asfalto e tijolo escuro. */
const EXPOSURE: Partial<Record<MapId, number>> = { de_train: 1.75, de_dust2: 1.15, de_inferno: 0.92 };

const VERTEX = /* glsl */ `
attribute float aLump;
attribute vec4 aTone;
uniform float uBreak;
uniform float uRise;
varying vec3 vP;
varying vec4 vTone;
varying float vGone;
float h1(float n) { return fract(sin(n * 91.17) * 43758.5453); }
void main() {
  vec3 p = position / GRID;
  float lump = aLump;
  vP = p;
  vTone = aTone;
  // Cada pedaço cai no seu tempo, de fora para dentro.
  float far = length(p.xz);
  float wait = h1(lump) * 0.45 + (1.0 - min(far, 1.0)) * 0.25;
  float k = clamp((uBreak - wait * 0.7) / 0.45, 0.0, 1.0);
  vec3 way = vec3(h1(lump + 3.0) - 0.5, 0.0, h1(lump + 7.0) - 0.5) + vec3(p.x, 0.0, p.z) * 0.35;
  p += way * k * 0.9;
  p.y += k * 0.28 * h1(lump + 11.0) - k * k * 3.4;
  // Na chegada os pedaços sobem até o lugar, em onda.
  float r = clamp((uRise - (far * 0.3 + h1(lump + 5.0) * 0.3)) / 0.4, 0.0, 1.0);
  r = 1.0 - pow(1.0 - r, 3.0);
  p.y -= (1.0 - r) * (0.5 + h1(lump + 2.0) * 0.6);
  vGone = max(k * k, 1.0 - r);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uHeight;
uniform float uTall;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform vec3 uBounce;
uniform vec3 uAccent;
uniform float uDim;
uniform float uCold;
uniform float uRise;
varying vec3 vP;
varying vec4 vTone;
varying float vGone;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec3 at(vec2 p) { return texture2D(uHeight, p * 0.5 + 0.5).rgb; }
void main() {
  // Pedaço caindo some na poeira em vez de cortar.
  if (vGone > hash(floor(gl_FragCoord.xyz)) * 0.9 + 0.08) discard;
  vec3 n = normalize(cross(dFdx(vP), dFdy(vP)));
  vec3 tone = pow(vTone.rgb, vec3(2.2));
  float grain = noise(vP * 34.0) * 0.6 + noise(vP * 120.0) * 0.4;
  vec3 color;
  if (vTone.a > 0.5) {
    // Lateral da fatia: camadas de terra que escurecem até a mesa.
    float layer = noise(vec3(vP.x * 5.0, vP.y * 46.0, vP.z * 5.0));
    color = tone * (0.55 + 0.9 * layer) * mix(0.25, 1.0, smoothstep(-0.075, 0.03, vP.y));
    color *= 0.55 + 0.75 * max(dot(n, uSun), 0.0);
  } else {
    // O azul diz até que altura a sombra chega em cada ponto do chão: acima dela, sol.
    vec2 foot = vP.xz + n.xz * 0.006;
    float shade = 0.0;
    for (int i = 0; i < 5; i++) {
      vec2 off = i == 0 ? vec2(0.0) : vec2(i < 3 ? 1.0 : -1.0, i % 2 == 0 ? 1.0 : -1.0) * 0.0022;
      float dark = at(foot + off).b * uTall;
      shade += smoothstep(dark - 0.002, dark + 0.008, vP.y);
    }
    shade *= 0.2;
    vec3 below = at(vP.xz + n.xz * 0.025);
    float open = n.y > 0.5 ? at(vP.xz).g : mix(0.42, 0.95, smoothstep(0.0, 0.09, vP.y - below.r * uTall)) * mix(0.75, 1.0, below.g);
    open = pow(open, 1.5);
    float lit = max(dot(n, uSun), 0.0) * shade;
    color = tone * (0.82 + 0.36 * grain) * (uSunColor * lit + uSky * open * (0.65 + 0.35 * n.y) + uBounce * open * (0.5 - 0.5 * n.y));
    // Contraluz fria na quina virada para a câmera: separa prédio de chão.
    color += uSky * 0.05 * pow(1.0 - abs(n.y), 3.0) * open;
  }
  // Onda de montagem na cor do clube.
  float wave = uRise * 1.5 - 0.25 - length(vP.xz);
  color += uAccent * 1.6 * exp(-wave * wave * 260.0) * step(uRise, 0.999);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(color, vec3(grey) * vec3(0.72, 0.84, 1.0), uCold);
  color *= uDim;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Mini {
  id: MapId;
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  /** Lugar na fila, que persegue o alvo quando alguém sai dela. */
  slot: number;
  yaw: number;
  rise: number;
  fall: number;
  /** Quanto dura a queda, em segundos. */
  fallS: number;
  falling: (() => void) | null;
}

const ease = (now: number, to: number, rate: number, dt: number) => to + (now - to) * Math.exp(-rate * dt);

export class VetoScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
  private readonly table = new THREE.Group();
  private readonly minis = new Map<MapId, Mini>();
  private readonly loads = new Map<MapId, Promise<Mini | null>>();
  private readonly index: Promise<MiniIndex>;
  private sites: MiniIndex | null = null;
  private reel: MapId[] = [];
  private focused: MapId | null = null;
  private place = 0;
  private rate = 5.5;
  private shake = 0;
  private spin = 0;
  private drag: { x: number; at: number } | null = null;
  private lean = new THREE.Vector2();
  private leanTo = new THREE.Vector2();
  private stage: StageRect = { x: 0, y: 0, width: 1, height: 1 };
  private size = { width: 1, height: 1 };
  private zoom = 1;
  private zoomTo = 1;
  private dive = 0;
  private diving: (() => void) | null = null;
  private frame = 0;
  private ratio = Math.min(window.devicePixelRatio, MAX_RATIO);
  /** Tempos de quadro da janela atual, em ms. */
  private pace: number[] = [];
  private paceMs = 0;
  private last = 0;
  private readonly dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly host: HTMLElement;
  private readonly options: VetoSceneOptions;

  /** Lança quando não há WebGL2: a tela segue só com as fotos. */
  constructor(host: HTMLElement, accent: string, options: VetoSceneOptions) {
    this.host = host;
    this.options = options;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' });
    if (!context) throw new Error('WebGL2 indisponível');
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
    this.renderer.setClearColor(0, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setPixelRatio(this.ratio);
    canvas.setAttribute('aria-hidden', 'true');
    host.append(canvas);
    this.table.add(turntable(accent));
    this.dust = createDust();
    this.table.add(this.dust);
    this.scene.add(this.table);
    this.index = fetch(assetUrl('maps3d/mini.json')).then((r) => r.json() as Promise<MiniIndex>);
    this.index.then((sites) => { this.sites = sites; }, () => {});
    this.accent = new THREE.Color(accent);
    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.render);
  }

  private readonly accent: THREE.Color;

  /** Quem ainda está na fila, na ordem. */
  setReel(ids: MapId[]): void {
    const at = this.focused ? this.reel.indexOf(this.focused) : -1;
    this.reel = ids;
    // Primeira chamada: nasce já parado no lugar.
    if (at < 0 && this.focused) this.place = ids.indexOf(this.focused);
  }

  /** Traz a maquete para o palco. `rate` maior corre mais, como uma roleta. */
  focus(id: MapId, rate = 5.5): void {
    const first = !this.focused;
    this.focused = id;
    this.rate = rate;
    if (first || this.options.calm) this.place = Math.max(0, this.reel.indexOf(id));
    void this.load(id);
  }

  /** Baixa as outras depois da que está no palco. No mergulho para de pedir: daqui em diante a rede é da partida. */
  async preload(ids: MapId[]): Promise<void> {
    for (const id of ids) if (!this.gone && !this.diving) await this.load(id);
  }

  setStage(stage: StageRect, width: number, height: number): void {
    this.stage = stage;
    if (width === this.size.width && height === this.size.height) return;
    this.size = { width, height };
    this.renderer.setSize(width, height, false);
  }

  /** Os mapas passam depressa: cada um chega montado, e o que está no palco termina de subir. */
  hurry(): void {
    this.hurried = true;
    for (const mini of this.minis.values()) if (!mini.group.visible) mini.rise = 1;
  }

  /** O mapa desmorona. Resolve quando o último pedaço sumiu. */
  async shatter(id: MapId, seconds = FALL_S): Promise<void> {
    const mini = this.minis.get(id);
    if (!mini || this.options.calm) {
      if (mini) { mini.fall = 1; mini.group.visible = false; }
      return;
    }
    this.shake = 1;
    const { material } = this.dust;
    this.dust.position.set(this.x(mini), 0, 0);
    material.uniforms.uAge.value = 0;
    mini.fallS = seconds;
    await new Promise<void>((done) => { mini.falling = done; });
  }

  /** O mapa que sobrou cresce no palco. */
  crown(): void {
    this.zoomTo = 1.16;
    if (!this.options.calm) this.shake = 0.5;
  }

  /** A câmera mergulha no mapa. Resolve quando ela chega ao chão. */
  plunge(): Promise<void> {
    if (this.options.calm) return Promise.resolve();
    return new Promise((done) => { this.diving = done; });
  }

  private x(mini: Mini): number {
    return (mini.slot - this.place) * SPACING;
  }

  private load(id: MapId): Promise<Mini | null> {
    const known = this.loads.get(id);
    if (known) return known;
    const file = (end: string) => assetUrl(`maps3d/${id}_mini${end}`);
    const pending = Promise.all([
      this.index,
      fetch(file('.bin')).then((r) => { if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }),
      new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' }).loadAsync(file('.webp')),
    ]).then(([index, buffer, image]) => {
      if (this.gone) return null;
      const mini = createMini(id, buffer, image, index[id].tall, this.accent);
      if (this.options.calm || this.hurried) mini.rise = 1;
      mini.slot = Math.max(0, this.reel.indexOf(id));
      this.table.add(mini.group);
      this.minis.set(id, mini);
      return mini;
    }).catch((error: unknown) => {
      console.warn(`Maquete de ${id} indisponível:`, error);
      this.loads.delete(id);
      return null;
    });
    this.loads.set(id, pending);
    return pending;
  }

  private gone = false;
  private hurried = false;

  private readonly onDown = (e: PointerEvent) => { this.drag = { x: e.clientX, at: e.pointerId }; };
  private readonly onMove = (e: PointerEvent) => {
    this.leanTo.set(e.clientX / window.innerWidth - 0.5, e.clientY / window.innerHeight - 0.5);
    if (!this.drag) return;
    this.spin = THREE.MathUtils.clamp((e.clientX - this.drag.x) * 0.45, -9, 9);
    this.drag.x = e.clientX;
  };
  private readonly onUp = () => { this.drag = null; };

  private readonly render = (now: number) => {
    this.frame = requestAnimationFrame(this.render);
    const took = now - this.last;
    const dt = Math.min(0.05, took / 1000);
    this.last = now;
    const { calm } = this.options;
    const goal = this.focused ? Math.max(0, this.reel.indexOf(this.focused)) : 0;
    this.place = calm ? goal : ease(this.place, goal, this.rate, dt);
    this.spin = this.drag ? this.spin * 0.86 : ease(this.spin, 0, 2.4, dt);
    this.zoom = calm ? this.zoomTo : ease(this.zoom, this.zoomTo, 2.2, dt);
    this.shake = ease(this.shake, 0, 4.5, dt);
    this.lean.lerp(calm ? this.lean : this.leanTo, 1 - Math.exp(-3 * dt));

    for (const mini of this.minis.values()) {
      // Antes do corte de visibilidade: quem cai fora do quadro também tem de terminar.
      if (mini.falling) {
        mini.fall += dt / mini.fallS;
        if (mini.fall >= 1) { mini.falling(); mini.falling = null; }
      }
      const at = this.reel.indexOf(mini.id);
      if (at >= 0) mini.slot = calm ? at : ease(mini.slot, at, this.hurried ? this.rate : 5, dt);
      const x = this.x(mini);
      const away = Math.min(1.6, Math.abs(x) / SPACING);
      mini.group.visible = away < 1.6 && mini.fall < 1 && (at >= 0 || mini.falling !== null);
      if (!mini.group.visible) continue;
      const near = 1 - THREE.MathUtils.smoothstep(away, 0, 1);
      if (mini.rise < 1 && (this.hurried || !this.reelIsRunning())) mini.rise = Math.min(1, mini.rise + dt / (this.hurried ? 0.25 : 1.15));
      mini.yaw += (calm ? 0 : 0.1 * near) * dt + this.spin * near * dt * 0.35;
      mini.group.position.set(x, -0.05, -away * 0.75);
      mini.group.rotation.y = mini.yaw;
      mini.group.scale.setScalar(0.66 + near * 0.34);
      const u = mini.material.uniforms;
      u.uRise.value = mini.rise;
      u.uBreak.value = mini.fall;
      u.uDim.value = 0.3 + near * 0.7;
      u.uCold.value = Math.max(0.75 * (1 - near), Math.min(1, mini.fall * 5) * 0.8);
    }
    const { uniforms } = this.dust.material;
    uniforms.uAge.value += dt;
    this.dust.visible = uniforms.uAge.value < 2.4;

    this.look(dt);
    this.renderer.render(this.scene, this.camera);
    this.mark();
    // Por último: pode descartar a cena.
    this.adapt(took);
  };

  /** Aparelho que não acompanha perde resolução; se nem assim, a tela troca a cena pelas fotos. */
  private adapt(ms: number): void {
    // Aba que voltou do fundo não diz nada sobre o aparelho.
    if (ms > 1000) { this.pace = []; this.paceMs = 0; return; }
    this.pace.push(ms);
    this.paceMs += ms;
    if (this.paceMs < 900) return;
    // Mediana: um engasgo de carregamento não conta como aparelho lento.
    const typical = this.pace.sort((a, b) => a - b)[this.pace.length >> 1];
    this.pace = [];
    this.paceMs = 0;
    if (typical < SLOW_MS || !this.minis.size) return;
    if (typical > HOPELESS_MS || (this.ratio <= MIN_RATIO && typical > STUCK_MS)) return this.options.onSlow();
    if (this.ratio <= MIN_RATIO) return;
    this.ratio = Math.max(MIN_RATIO, this.ratio * 0.75);
    this.renderer.setPixelRatio(this.ratio);
  }

  /** Fila correndo: a maquete que passa não começa a se montar no meio do caminho. */
  private reelIsRunning(): boolean {
    return this.focused !== null && Math.abs(this.place - this.reel.indexOf(this.focused)) > 0.7;
  }

  private look(dt: number): void {
    const { width, height } = this.size;
    const { stage, camera } = this;
    camera.aspect = width / height;
    const perUnit = 2 * Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
    // Distância em que a maquete enche o palco, no lado que apertar primeiro.
    const fit = Math.max(SPAN * height / Math.max(1, stage.width), SPAN * 0.66 * height / Math.max(1, stage.height));
    let distance = fit / perUnit / this.zoom;
    let pitch = PITCH + this.lean.y * 0.12;
    let side = this.lean.x * 0.22;
    if (this.diving || this.dive > 0) {
      this.dive = Math.min(1, this.dive + dt / 1.25);
      const k = this.dive * this.dive * (1.6 - 0.6 * this.dive);
      distance = THREE.MathUtils.lerp(distance, 0.34, k);
      pitch = THREE.MathUtils.lerp(pitch, 0.34, k);
      side *= 1 - k;
      if (this.dive >= 1 && this.diving) { this.diving(); this.diving = null; }
    }
    camera.position.set(Math.sin(side) * Math.cos(pitch) * distance, Math.sin(pitch) * distance, Math.cos(side) * Math.cos(pitch) * distance);
    camera.lookAt(0, 0.02 + this.dive * 0.12, 0);
    if (this.shake > 0.01) {
      const t = this.last * 0.05;
      camera.position.x += Math.sin(t * 2.3) * this.shake * 0.035;
      camera.position.y += Math.sin(t * 3.1 + 1) * this.shake * 0.045;
    }
    // O centro da cena cai no centro do palco, onde quer que o layout o ponha.
    camera.setViewOffset(width, height, width / 2 - (stage.x + stage.width / 2), height / 2 - (stage.y + stage.height / 2), width, height);
  }

  private readonly point = new THREE.Vector3();
  private mark(): void {
    const mini = this.focused && this.minis.get(this.focused);
    const spots = mini && this.sites?.[mini.id];
    if (!mini || !spots) return this.options.onMarks({ a: [0, 0], b: [0, 0], shown: 0 });
    const on = (spot: Spot): [number, number] => {
      this.point.set(spot[0], spot[1] + 0.13, spot[2]).applyMatrix4(mini.group.matrixWorld).project(this.camera);
      return [(this.point.x + 1) / 2 * this.size.width, (1 - this.point.y) / 2 * this.size.height];
    };
    const still = 1 - Math.min(1, Math.abs(this.x(mini)) * 2);
    this.options.onMarks({ a: on(spots.a), b: on(spots.b), shown: mini.rise >= 1 && !mini.fall && !this.dive ? still : 0 });
  }

  dispose(): void {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    // Quem espera uma queda ou o mergulho segue em frente.
    for (const mini of this.minis.values()) mini.falling?.();
    this.diving?.();
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line)) return;
      (o.geometry as THREE.BufferGeometry).dispose();
      (o.material as THREE.Material).dispose();
    });
    for (const { material } of this.minis.values()) (material.uniforms.uHeight.value as THREE.Texture).dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.host.replaceChildren();
  }
}

function createMini(id: MapId, buffer: ArrayBuffer, image: ImageBitmap, tall: number, accent: THREE.Color): Mini {
  const { at, tone, lump, index } = unpackMini(new Uint8Array(buffer));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  geometry.setAttribute('aTone', new THREE.BufferAttribute(tone, 4, true));
  geometry.setAttribute('aLump', new THREE.BufferAttribute(lump, 1));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const height = new THREE.Texture(image);
  height.flipY = false;
  height.generateMipmaps = false;
  height.minFilter = height.magFilter = THREE.LinearFilter;
  height.needsUpdate = true;
  const theme = MAP_THEMES[id];
  // Luz de estúdio: puxa o sol do mapa para o neutro, senão a Ancient fica verde-limão.
  const lamp = (color: number, power: number) => new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.4).multiplyScalar(power * (EXPOSURE[id] ?? 1));
  const material = new THREE.ShaderMaterial({
    defines: { GRID: MINI.grid.toFixed(1) }, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide,
    uniforms: {
      uHeight: { value: height }, uTall: { value: tall }, uSun: { value: new THREE.Vector3(...miniSun(id)) },
      uSunColor: { value: lamp(theme.sun.color, 2.2) },
      uSky: { value: lamp(theme.ambient.sky, 0.36) },
      uBounce: { value: lamp(theme.ambient.ground, 0.26) },
      uAccent: { value: accent }, uDim: { value: 1 }, uCold: { value: 0 }, uRise: { value: 0 }, uBreak: { value: 0 },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const group = new THREE.Group();
  group.add(mesh);
  return { id, group, material, slot: 0, yaw: -0.5, rise: 0, fall: 0, fallS: FALL_S, falling: null };
}

/** Prato da mesa: um círculo de medida com marcas, e a luz que cai nele. */
function turntable(accent: string): THREE.Group {
  const group = new THREE.Group();
  const y = -0.13;
  const color = new THREE.Color(accent);
  const lines: number[] = [];
  const ring = (radius: number, parts: number, from = 0, to = Math.PI * 2) => {
    for (let i = 0; i < parts; i++) {
      const [a, b] = [from + (to - from) * i / parts, from + (to - from) * (i + 1) / parts];
      lines.push(Math.cos(a) * radius, y, Math.sin(a) * radius, Math.cos(b) * radius, y, Math.sin(b) * radius);
    }
  };
  ring(1.12, 128);
  for (let i = 0; i < 72; i++) {
    const a = i / 72 * Math.PI * 2;
    const long = i % 6 ? 0.025 : 0.07;
    lines.push(Math.cos(a) * 1.12, y, Math.sin(a) * 1.12, Math.cos(a) * (1.12 + long), y, Math.sin(a) * (1.12 + long));
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.4 })));
  const pool = new THREE.Mesh(new THREE.CircleGeometry(2.6, 48).rotateX(-Math.PI / 2).translate(0, y - 0.01, 0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // Sombra da maquete na mesa: escura no meio, some antes da borda.
    fragmentShader: 'varying vec2 vAt; void main() { float d = length(vAt); gl_FragColor = vec4(0.01, 0.016, 0.026, 0.78 * smoothstep(1.7, 0.7, d)); }',
  }));
  pool.renderOrder = -1;
  group.add(pool);
  return group;
}

/** Poeira do desmoronamento. Idade em segundos; começa vencida. */
function createDust(count = 420): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const seed = new Float32Array(count * 3);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(seed, 3));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uAge: { value: 9 } },
    vertexShader: /* glsl */ `
      uniform float uAge; varying float vA;
      void main() {
        float a = position.x * 6.2832, life = clamp(uAge / (1.0 + position.y * 1.3), 0.0, 1.0);
        float r = sqrt(position.z) * 0.95 + (1.0 - pow(1.0 - life, 3.0)) * 0.9 * position.y;
        vec3 p = vec3(cos(a) * r, -0.05 + life * 0.5 * position.y - life * life * 0.3, sin(a) * r);
        vA = (1.0 - life) * smoothstep(0.0, 0.12, uAge) * 0.5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (4.0 + position.y * 26.0 * life) * (6.0 / gl_Position.w);
      }`,
    fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.62, 0.68, 0.76), vA * 0.45 * smoothstep(1.0, 0.0, d)); }',
  }));
  points.frustumCulled = false;
  return points;
}
