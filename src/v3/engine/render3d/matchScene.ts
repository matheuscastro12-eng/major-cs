// Cena da partida: junta ambiente, jogadores, arma na mão, efeitos, câmeras, replay e gravação.
// Sem React. O componente só entrega os dados a cada quadro por `getProps`.
import * as THREE from 'three';
import * as audio from '../../audio/soundEngine.ts';
import { findPlan, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { getPlanSite } from '../liveMatch.ts';
import type { MapAssets } from '../../data/maps.ts';
import { utilityTimeline } from '../../data/proTactics.ts';
import { VENUE_THEMES } from '../../data/tournaments.ts';
import type { HighlightClip, LiveMatchState, MapId, MapMeta, ReplayFrame, WeaponId } from '../../types.ts';
import { defaultPov, killsBetween, nextPov, sampleReplay } from './broadcast.ts';
import type { CameraView } from './broadcast.ts';
import { holdHits, releaseHit, shotsBetween } from './heldHits.ts';
import type { HeldHit } from './heldHits.ts';
import { BroadcastDirector } from './broadcastDirector.ts';
import type { DirectorSnapshot } from './broadcastDirector.ts';
import type { EngineLayer } from '../gotvEngine/layer.ts';
import { clipFileName, clipSupport, downloadBlob, startRecording } from './clipRecorder.ts';
import type { ClipSupport, Recording } from './clipRecorder.ts';
import {
  applyRendererSettings, CombatEffects, createMapEnvironment, createSkyDome, createSkyReflection, disposeTree, flashExposure, GraffitiWall, LensOverlay, MAP_SUN_DIRECTION, MAP_THEMES, parseMapMesh,
} from './cs2Effects.ts';
import type { MapGraffiti } from './cs2Effects.ts';
import { createContactShadowMaterial, createMapProps, NO_PROPS } from './mapProps.ts';
import { NavPaths, sampleLight } from './navPaths.ts';
import type { MapBake } from './navPaths.ts';
import { loadOpenModel } from './openModels.ts';
import { angleDelta } from './angles.ts';
import { CameraBody } from './cameraBody.ts';
import { CROUCH_DROP_M, RUN_SPEED, SquadMotion, WALK_SPEED } from './playerMotion.ts';
import { EYE_HEIGHT_M, markVisible, PlayerModels } from './players3d.ts';
import { basePixelRatio, ResolutionGovernor } from './resolution.ts';
import { bodyOf, eyeClearance, FloorSurface, pathClear, resolvePlayerCollision, SolidIndex, TIGHT_RADIUS_M } from './solids.ts';
import { DEFAULT_SKY } from './mapThemes.ts';
import { loadSkyHdr } from './textures.ts';
import { ActorShadowPass } from './playerShadow.ts';
import { GRENADE_MODEL, ViewmodelRig, WEAPON_MODEL_IDS, weaponFeel, WeaponLibrary } from './weapons3d.ts';
import { warmInSlices, withCap } from './warmup.ts';
import type { WarmItem, Warmup } from './warmup.ts';
import type { ViewmodelCosmetics, WeaponSticker } from './weapons3d.ts';
import { stickerKey } from './stickers.ts';

export interface SceneProps {
  match: LiveMatchState;
  onAdvance?: (dtSec: number, meta: MapMeta) => void;
  view: CameraView;
  /** null = a cena escolhe e troca sozinha. */
  povPlayerId: string | null;
  onPovChange?: (unitId: string) => void;
  /** Tiros do jogador da câmera desde a última recarga, a cada mudança. */
  onShots?: (fired: number) => void;
  /** A bala que tirou vida chegou na tela. null = a cena desistiu das que estavam no ar. */
  onImpact?: (victimId: string | null, hp: number) => void;
  grafites: readonly MapGraffiti[];
  weaponSticker: WeaponSticker | null;
  /** Adesivos que podem aparecer na partida. Cada um sobe para a placa antes de a câmera chegar no dono. */
  stickerPool?: readonly WeaponSticker[];
  /** Luvas e faca do usuário. Só aparecem quando a câmera está num jogador dele. */
  cosmetics?: ViewmodelCosmetics | null;
  arenaAccentColor: string | null;
  heartbeatIntensity: number;
  /** O mini-game tem a mira dele: a da cena sai. */
  hideCrosshair?: boolean;
  replay: HighlightClip | null;
  onReplayEnd?: () => void;
  /** Silhueta dos jogadores através da parede. */
  xray?: boolean;
  /** Foto do jogador para o cartão ao lado do boneco. Sem foto, entra a inicial. */
  photoOf?: (nick: string) => string | undefined;
  /** A foto não abriu: quem manda as fotos tenta a próxima. */
  onPhotoError?: (url: string) => void;
  /** A cada corte do observador automático, com `view` em BROADCAST. */
  onDirectorChange?: (snapshot: DirectorSnapshot) => void;
}

/** Um jogador no radar, 0..1 da imagem do mapa. `dx`/`dy` é a direção do olhar. */
export interface RadarBlip { x: number; y: number; dx: number; dy: number; alive: boolean }

/** O que a tela pede à cena: radar e gravação. */
export interface ViewportHandle {
  /** Os dez jogadores como a cena os desenha neste quadro, no replay também. null antes do primeiro quadro. */
  radar: () => readonly RadarBlip[] | null;
  /** O que startClip vai produzir neste navegador. */
  clipSupport: () => ClipSupport;
  /** 'video' começou a gravar; 'photo' já baixou uma foto; null = nada a gravar ainda. */
  startClip: () => Promise<ClipSupport | null>;
  /** Encerra a gravação e baixa o arquivo. */
  stopClip: () => Promise<void>;
}

export interface MatchScene extends ViewportHandle {
  dispose: () => void;
}

export class WebGL2Unavailable extends Error {}

const COLOR = { TR: 0xe3b23c, CT: 0x4c8dff } as const;
const ADVANCE_INTERVAL = 1 / 15;
/** Teto da espera pelos shaders antes de tirar a tela de carregamento. */
const PRECOMPILE_LIMIT_MS = 6000;
/** Espera máxima por um corte de câmera antes de trocar a resolução. */
const SCALE_DEFER_MS = 2500;
/** Unidades do Source por metro. */
const SOURCE_UNIT_M = 0.0254;
/** Quem jogou a flash já virou o rosto. */
const OWN_FLASH = 0.35;
const FPS_FOV = 72;
/** Teto da espera da tela de carregamento pelo aquecimento (céu, C4, soldado e shaders). */
const READY_CAP_MS = 2000;
const SCOPE_FOV = 20;
/** Campo de visão da arma na mão, como o viewmodel_fov 68 do CS2. */
const VIEWMODEL_FOV = 68;
/** Quem está mais perto que isto da câmera em 1ª pessoa some, para não tampar a lente. Em metros. */
const LENS_CLEAR_M = 1.25;
const ORBIT_FOV = 38;
/** Retrato do jogador na hora da decisão: lente fechada, na altura do peito. */
const HERO_FOV = 34;
const HERO_AIM_M = 1.28;
/** Distâncias e ângulos tentados, do melhor enquadramento para o que couber no canto apertado. */
const HERO_RANGE_M = [3.1, 2.5, 1.9, 1.4];
const HERO_TURNS = [0.55, -0.55, 0.95, -0.95, 0.15, 1.4, -1.4, 2.1, -2.1, 2.8];
const BLEND_SECONDS = 0.7;
/** Tempo olhando para o próprio corpo antes de a câmera passar para outro jogador. */
const DEATH_CAM_SECONDS = 1.4;
/** Quem está fora da tela tem a pose refeita 10 vezes por segundo. */
const OFFSCREEN_POSE_SEC = 0.1;
const AIM_HOLD_SECONDS = 1.4;
/** Metros por passo correndo: uns 3,4 passos por segundo. */
const STEP_LENGTH_M = 1.7;
/** Passo que dá para ouvir, em metros. */
const HEARING_M = 26;
/** No replay, quanto antes do abate os dois já se procuram. */
const REPLAY_CONTACT_SECONDS = 1.4;
/** A bala espera até isto a linha de visão abrir. */
const SIGHT_WAIT_SECONDS = 0.9;
/** Folga da lente até qualquer sólido, em metros. */
const LENS_RADIUS_M = 0.2;
const UP = new THREE.Vector3(0, 1, 0);
/** Piso de pedra; nos outros o passo soa em concreto. */
const STONE_MAPS: ReadonlySet<MapId> = new Set<MapId>(['de_mirage', 'de_inferno', 'de_dust2', 'de_ancient', 'de_anubis']);
/** Tamanho do cartão do jogador em px, igual ao do CSS (`.v3-label-unit`). */
const CARD_WIDTH = 120;
const CARD_HEIGHT = 36;
/** Salto de relógio que nenhum passo normal dá, nem em 4x nem com a internet ruim. */
const SKIP_SECONDS = 2.5;
const LABEL_CSS = 'position:absolute;left:0;top:0;white-space:nowrap;padding:1px 6px;background:rgba(11,13,17,.86);'
  + "pointer-events:none;font:600 11px/16px 'Inter',Arial,sans-serif;font-variant-numeric:lining-nums tabular-nums;will-change:transform;";

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** Unidades de cena por metro. Cada mapa tem a sua escala. */
export function metreOf(meta: MapMeta): number {
  return 100 / (meta.radarTransform.scale * 1024) / SOURCE_UNIT_M;
}

/** A partida como ela era em um instante do clipe. Efeitos do round atual não entram no replay. */
export function replayMatch(m: LiveMatchState, clip: HighlightClip, frame: ReplayFrame): LiveMatchState {
  return {
    ...m, activeTracers: [], activeSmokes: [], activeMolotov: null, c4State: 'carried', c4Site: undefined, clutch: null,
    roundKills: clip.kills.filter((k) => k.t <= frame.t),
    // O clipe já sabe quem vai cair: os dois abrem o ângulo antes.
    contacts: clip.kills.filter((k) => k.t > frame.t && k.t - frame.t < REPLAY_CONTACT_SECONDS).flatMap((k) => {
      const [killer, victim] = [k.killerId, k.victimId].map((id) => m.units.findIndex((u) => u.id === id));
      if (killer < 0 || victim < 0) return [];
      const [tr, ct] = clip.unitSides[killer] === 'TR' ? [killer, victim] : [victim, killer];
      return [{ tr, ct, in: k.t - frame.t, left: 1 }];
    }),
    units: m.units.map((u, i) => {
      const hp = frame.units[i]?.[3] ?? 0;
      return { ...u, side: clip.unitSides[i] ?? u.side, hp, alive: hp > 0, weapon: clip.kills.find((k) => k.killerId === u.id)?.weapon ?? u.weapon };
    }),
  };
}

interface Actor {
  holder: THREE.Group;
  rig: ReturnType<PlayerModels['create']>;
  marker: THREE.Group;
  ring: THREE.Mesh;
  cone: THREE.Mesh;
  card: (unit: { nick: string; side: 'TR' | 'CT'; hp: number }) => void;
  /** Pés, na cena. */
  at: THREE.Vector3;
  /** 0 parado, 1 correndo. */
  speed: number;
  yaw: number;
  pitch: number;
  /** Metros andados, para passo, balanço e som. */
  walked: number;
  crouch: number;
  strafe: number;
  /** Direção do passo em relação ao olhar, em radianos: 0 frente, positivo para a esquerda. */
  move: number;
  /** Altura do pé na tela: segue o chão e alisa o degrau. */
  footY: number;
  alive: boolean;
  /** Fora do quadro anterior: não é desenhado e a pose anda em passos largos. */
  offscreen: boolean;
  /** Tempo de pose acumulado fora da tela. */
  owed: number;
}

/** Uma rajada. `clear` só é decidido na hora do primeiro tiro, porque os dois ainda estão se movendo. */
interface Burst {
  start: number; shooter: number; target: number; weapon: WeaponId; headshot: boolean; clear: boolean | null; shift: number;
  /** O dano que a última bala leva. */
  hit: HeldHit | null;
  /** Devolve fogo: só atira com a mira em cima, e nunca acerta. */
  cover: boolean;
  fired: number;
}
interface PendingShot { at: number; last: boolean; burst: Burst }

/** Rajada contínua: até esta distância, em metros, e no máximo este tanto de balas. */
const SPRAY_M = 20;
const SPRAY_BULLETS = 12;

/** Quantas balas saem: um ou dois toques quando é na cabeça, rajada curta de longe, spray de perto. */
function burstLength(usual: number, metres: number, headshot: boolean, hit: boolean): number {
  if (usual === 1) return 1;
  const extra = Math.floor(Math.random() * 4);
  if (headshot) return extra === 0 ? 2 : 1;
  // O que acerta não demora: a rajada continua depois dele, se a briga continuar.
  if (hit) return 2 + (extra % 2);
  if (usual < 4) return usual + (extra % 2);
  return metres > 24 ? 2 + (extra % 2) : metres > 13 ? usual + (extra % 3) : usual + 1 + extra;
}

export function createMatchScene(
  host: HTMLElement, { meta, buffer }: MapAssets, bake: MapBake, radar: THREE.Texture, mapId: MapId,
  getProps: () => SceneProps, onReady: () => void, onLost: () => void, visual: THREE.Object3D | null = null,
  /** Mapa e corpos desenhados pelo Xash3D (gotvEngine/layer.ts). Se ele não subir, a cena segue inteira no three. */
  withEngine = false,
): MatchScene {
  const canvas = document.createElement('canvas');
  // O three r188 só roda em WebGL2: pedir o contexto antes evita uma exceção genérica lá dentro.
  const context = canvas.getContext('webgl2', { antialias: true, alpha: withEngine, stencil: true, powerPreference: 'high-performance' });
  if (!context) throw new WebGL2Unavailable('WebGL2 indisponível');
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: withEngine });
  // Em produção, ler o log do programa no primeiro uso força o quadro a esperar a compilação. O erro de shader aparece no dev.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  const quality = window.innerWidth < 760 || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'high';
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const governor = new ResolutionGovernor();
  renderer.autoClear = false;
  applyRendererSettings(renderer, mapId);
  canvas.style.cssText = `display:block;width:100%;height:100%;touch-action:none${withEngine ? ';position:relative;z-index:1' : ''}`;
  if (withEngine) renderer.setClearColor(0x000000, 0);
  const overlay = document.createElement('div');
  overlay.style.cssText = `position:absolute;inset:0;overflow:hidden;pointer-events:none${withEngine ? ';z-index:2' : ''}`;
  host.append(canvas, overlay);

  // ── Cenário ──
  const metre = metreOf(meta);
  const theme = MAP_THEMES[mapId];
  const venue = getProps().match.venueContext;
  const venueTheme = venue && VENUE_THEMES[venue.venueId];
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FPS_FOV, 1, 0.06, 1500);
  radar.colorSpace = THREE.SRGBColorSpace;
  radar.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const env = createMapEnvironment({
    metre, mapId, meta, geometry: parseMapMesh(buffer, bake.shape), bake, visual, radar, quality, venueColor: venueTheme?.accent, bannerText: venueTheme?.eventTag,
  });
  scene.add(env.group);
  scene.fog = env.fog;
  const nav = new NavPaths(meta, bake.nav);
  const ground = (name: string, lift = 0) => {
    const p = nav.node(name);
    return new THREE.Vector3(p.x, p.y + lift, p.z);
  };
  const positions = MAP_UNIT_POSITIONS[mapId];
  const siteName = (site: 'A' | 'B') => (site === 'A' ? positions.siteA : positions.siteB);
  // Caixas, letras dos bombsites e objetos do mapa. Antes do primeiro quadro: a sombra é desenhada uma vez só.
  // O visual texturizado já traz os objetos dele.
  const props = visual ? NO_PROPS : createMapProps({
    mapId, mapPositions: env.mapMesh.geometry.getAttribute('position').array, nav: bake.nav, light: env.lightUniforms, metre,
    sites: { A: nav.node(positions.siteA), B: nav.node(positions.siteB) },
    spots: Object.keys(meta.landmarks).filter((name) => !/Spawn|^Bombsite/.test(name)).map((name) => nav.node(name)),
    // A sombra do mapa é desenhada uma vez só: um modelo que chega depois pede outra.
    onChange: () => { renderer.shadowMap.needsUpdate = true; },
  });
  scene.add(props.group);
  // Paredes do mapa mais os objetos da cena: ninguém atravessa nenhum dos dois, nem a câmera.
  const solids = new SolidIndex([...(bake.solids?.boxes ?? []), ...props.solids], 2, new FloorSurface(env.mapMesh.geometry.getAttribute('position').array, props.solids));

  const { mapRay } = env;
  /** Primeira parede entre dois pontos. */
  const wallBetween = (from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 | null => {
    const t = mapRay.hit(from, to);
    return t === null ? null : new THREE.Vector3().lerpVectors(from, to, t);
  };

  const effects = new CombatEffects({ quality, metre, sun: env.sun.position.clone().sub(env.sun.target.position), ambient: new THREE.Color(theme.fog.color).lerp(new THREE.Color(0xffffff), 0.5), dust: STONE_MAPS.has(mapId) ? undefined : 0x9a9c9e });
  scene.add(effects.group);
  const wall = new GraffitiWall(mapId, env.lightUniforms, metre, (mesh, g) => {
    // O save guarda um ponto aproximado: encosta a tinta na superfície de verdade.
    const normal = Math.hypot(g.normalX, g.normalZ) < 0.01 ? UP.clone() : new THREE.Vector3(g.normalX, 0, g.normalZ).normalize();
    const start = new THREE.Vector3(g.x, g.y, g.z).addScaledVector(normal, metre);
    const hit = wallBetween(start, start.clone().addScaledVector(normal, -4 * metre));
    if (hit) mesh.position.copy(hit).addScaledVector(normal, 0.02);
  });
  scene.add(wall.group);

  // ── Arma na mão, em cena própria para nunca atravessar a parede ──
  // Duas bibliotecas: a da mão e a das armas dos outros. Um material só nas duas cenas trocava de programa duas vezes por
  // quadro (uma tem neblina e luz de estúdio, a outra não) e o three refazia os parâmetros do shader de cada um a cada troca.
  const library = new WeaponLibrary();
  const handLibrary = new WeaponLibrary();
  const weaponSurfaces = () => [...library.surfaces(), ...handLibrary.surfaces()];
  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene();
  skyScene.add(createSkyDome(mapId, 50));
  let reflection: THREE.WebGLRenderTarget = pmrem.fromScene(skyScene, 0.03, 1, 200);
  disposeTree(skyScene);
  // Metal sem reflexo fica preto.
  for (const m of weaponSurfaces()) m.envMap = reflection.texture;
  const viewScene = new THREE.Scene();
  viewScene.environment = reflection.texture;
  const viewCamera = new THREE.PerspectiveCamera(VIEWMODEL_FOV, 1, 0.01, 10);
  const viewSun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
  viewSun.position.set(...MAP_SUN_DIRECTION[mapId]);
  const viewSky = new THREE.HemisphereLight(theme.ambient.sky, theme.ambient.ground, theme.ambient.intensity);
  const viewmodel = new ViewmodelRig(handLibrary);
  // Luz de estúdio presa à câmera: o recheio abre o lado escuro e a contraluz desenha a borda, para onde quer que ele olhe.
  const viewFill = new THREE.DirectionalLight(0xfff1dc, 2.6);
  const viewRim = new THREE.DirectionalLight(0xcfe2ff, 2.2);
  viewScene.add(viewSun, viewSky, viewFill, viewRim, viewmodel.group);
  // O mapa também reflete: o shader dele já apaga o reflexo onde a luz assada diz que não há céu.
  scene.environment = reflection.texture;
  scene.environmentIntensity = 0.25;
  let disposed = false;
  const skyPhoto = theme.skyPhoto ?? DEFAULT_SKY;
  /** Carregamentos que mudam shader: a tela de carregamento espera por eles (com teto). */
  const loading: Promise<unknown>[] = [];
  /** Depois do `onReady`: o que chega tarde compila em paralelo antes de aparecer. */
  let released = false;
  const useReflection = (texture: THREE.Texture) => {
    for (const m of weaponSurfaces()) m.envMap = texture;
    scene.environment = viewScene.environment = texture;
  };
  loading.push(loadSkyHdr(skyPhoto.hdr).then(async (hdr) => {
    if (!hdr) return;
    if (!disposed) {
      const next = createSkyReflection(pmrem, hdr, MAP_SUN_DIRECTION[mapId], skyPhoto.sunYaw, theme.skyPhoto ? theme.ambient.ground : null);
      if (released) {
        // O reflexo novo muda o programa de todo metal: compila com ele e volta ao velho até ficar pronto.
        useReflection(next.texture);
        const compiled = Promise.all([renderer.compileAsync(scene, camera), renderer.compileAsync(viewScene, viewCamera)]);
        useReflection(reflection.texture);
        await withCap(compiled, 4000);
      }
      if (disposed) {
        next.dispose();
      } else {
        useReflection(next.texture);
        reflection.dispose();
        reflection = next;
        // Parte da luz do céu agora vem da foto: a semiesfera cede o mesmo tanto.
        scene.environmentIntensity = 0.42;
        env.hemisphere.intensity = theme.ambient.intensity * 0.72;
      }
    }
    hdr.dispose();
  }));
  const lens = new LensOverlay();

  // ── Marcadores da visão aérea ──
  const flat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({
    color, opacity, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  const flatDisc = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2);
  const markers = new THREE.Group();
  scene.add(markers);
  const labels: { el: HTMLSpanElement; anchor: THREE.Vector3; lift: number; player: boolean; shown: () => boolean }[] = [];
  const addLabel = (anchor: THREE.Vector3, lift: number, className: string, shown: () => boolean) => {
    const el = document.createElement('span');
    el.className = `v3-label ${className}`;
    // O cartão do jogador é desenhado no CSS da transmissão; aqui fica só a posição.
    el.style.cssText = className === 'v3-label-unit' ? 'position:absolute;left:0;top:0;pointer-events:none;will-change:transform;' : LABEL_CSS;
    overlay.append(el);
    labels.push({ el, anchor, lift, player: className === 'v3-label-unit', shown });
    return el;
  };
  /** Cartão ao lado do boneco: foto, nome e vida. Só mexe no DOM quando algo muda. */
  const playerCard = (el: HTMLSpanElement) => {
    const face = document.createElement('span');
    face.className = 'v3-face';
    const nick = document.createElement('b');
    const life = document.createElement('em');
    const bar = document.createElement('u');
    const text = document.createElement('span');
    text.className = 'v3-who';
    text.append(nick, bar, life);
    el.append(face, text);
    let told = '';
    return (unit: { nick: string; side: 'TR' | 'CT'; hp: number }) => {
      const hp = Math.max(0, Math.round(unit.hp));
      const url = getProps().photoOf?.(unit.nick) ?? '';
      const now = `${unit.nick}|${unit.side}|${hp}|${url}`;
      if (now === told) return;
      told = now;
      el.dataset.side = unit.side;
      nick.textContent = unit.nick;
      life.textContent = String(hp);
      bar.style.setProperty('--hp', String(Math.min(1, hp / 100)));
      bar.dataset.low = String(hp <= 25);
      if (face.dataset.url === url && face.dataset.nick === unit.nick) return;
      face.dataset.url = url;
      face.dataset.nick = unit.nick;
      face.replaceChildren(unit.nick.slice(0, 1).toUpperCase());
      if (!url) return;
      const img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.onload = () => { if (face.dataset.url === url) face.replaceChildren(img); };
      img.onerror = () => getProps().onPhotoError?.(url);
      img.src = url;
    };
  };
  const siteRing = flatDisc(new THREE.RingGeometry(3.4, 3.65, 48));
  const siteMaterial = flat(0xff6a1a, 0.55);
  for (const site of ['A', 'B'] as const) {
    const at = ground(siteName(site), 0.15);
    const ring = new THREE.Mesh(siteRing, siteMaterial);
    ring.position.copy(at);
    ring.renderOrder = 5;
    markers.add(ring);
    const el = addLabel(at, 5, 'v3-label-site', () => true);
    el.textContent = `SITE ${site}`;
    el.style.cssText += "color:#FF6A1A;border:1px solid #FF6A1A;font:400 18px/22px 'Bebas Neue',Impact,sans-serif;letter-spacing:.04em";
  }

  // ── Jogadores ──
  // Os jogadores não recebem a própria sombra: nessa resolução ela viraria acne no corpo.
  // O soldado que baixou depois da tela pronta entra no próximo corte, com as texturas já na placa:
  // trocar no meio do plano subia quatro 2048x1024 e ligava um shader novo no mesmo quadro.
  // Antes do `onReady` ele troca na hora: o `prepare` compila depois e espera os programas pararem de nascer.
  let lateSoldier: { materials: THREE.Material[]; swap: () => void; at: number } | null = null;
  const models = new PlayerModels({ ...env.lightUniforms, uActorShadowOn: { value: 0 } }, library, (materials, swap) => {
    if (released) lateSoldier = { materials, swap, at: 0 };
    else swap();
  });
  const actorShadow = new ActorShadowPass(env.sun.position.clone().sub(env.sun.target.position), metre, quality, env.lightUniforms);
  const contactDiscs: THREE.Mesh[] = [];
  const people = new THREE.Group();
  scene.add(people);
  const ringGeometry = flatDisc(new THREE.RingGeometry(1.2, 1.5, 32));
  // Deitado, o setor aponta para +Z, a frente do boneco.
  const coneGeometry = new THREE.CircleGeometry(5.4, 20, Math.PI / 2 - 0.42, 0.84).rotateX(Math.PI / 2);
  const shadowGeometry = flatDisc(new THREE.PlaneGeometry(1.25, 1.25));
  // Mais fraco: a sombra de verdade (playerShadow.ts) faz o resto; o disco fica para longe e lugar fechado.
  const shadowMaterial = createContactShadowMaterial(0.4);
  const sideMaterials = { TR: { ring: flat(COLOR.TR, 1), cone: flat(COLOR.TR, 0.26) }, CT: { ring: flat(COLOR.CT, 1), cone: flat(COLOR.CT, 0.26) } };
  const actors: Actor[] = getProps().match.units.map((_, i) => {
    const holder = new THREE.Group();
    const rig = models.create();
    const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    shadow.position.y = 0.03;
    contactDiscs.push(shadow);
    holder.add(rig.group, shadow);
    holder.scale.setScalar(metre);
    people.add(holder);
    const marker = new THREE.Group();
    const ring = new THREE.Mesh(ringGeometry, sideMaterials.TR.ring);
    const cone = new THREE.Mesh(coneGeometry, sideMaterials.TR.cone);
    ring.renderOrder = cone.renderOrder = 6;
    marker.add(ring, cone);
    markers.add(marker);
    const at = new THREE.Vector3();
    const label = addLabel(at, 3, 'v3-label-unit', () => Boolean(shown?.units[i]?.alive));
    return {
      holder, rig, marker, ring, cone, at, speed: 0, yaw: 0, pitch: 0, walked: 0, crouch: 0, strafe: 0, move: 0, footY: 0, alive: true, offscreen: false, owed: 0,
      card: playerCard(label),
    };
  });
  const headAt = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y + 1.5 * metre, p.z);
  const squad = new SquadMotion(actors.length, nav, solids, metre, (a, b) => wallBetween(headAt(a), headAt(b)) === null);
  const eyeOf = (i: number, height = EYE_HEIGHT_M) => actors[i].at.clone().setY(actors[i].at.y + (height - actors[i].crouch * CROUCH_DROP_M) * metre);

  // ── Observador automático ──
  const callouts = new Map(positions.calloutLabels.map(([name, label]) => [name, label] as const));
  const hazeAt = new THREE.Vector3();
  const director = new BroadcastDirector({
    solids, metre,
    places: Object.keys(meta.landmarks).map((name) => ({ name: callouts.get(name) ?? name.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase(), at: nav.node(name) })),
    clear: (a, b) => mapRay.hit(a, b) === null,
    haze: (at) => effects.veilAt(hazeAt.set(at.x, at.y, at.z)),
  });
  let told: DirectorSnapshot | null = null;
  /** Disparos e granadas deste quadro, para o diretor. */
  const freshShots: [number, number][] = [];
  const freshUtility: THREE.Vector3[] = [];

  // ── C4 ──
  const bomb = new THREE.Group();
  const bombBody = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.24).translate(0, 0.07, 0), new THREE.MeshStandardMaterial({ color: 0x3a3326, roughness: 0.7 }));
  const bombLamp = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8).translate(0.09, 0.15, 0), new THREE.MeshBasicMaterial({ color: 0xff2a1f, toneMapped: false }));
  bomb.add(bombBody, bombLamp);
  bomb.scale.setScalar(metre * 1.3);
  loading.push(loadOpenModel('c4').then(async (model) => {
    if (!model || disposed) return;
    const body = model.scene.clone();
    if (released) await withCap(renderer.compileAsync(body, camera, scene), 4000);
    if (disposed) return;
    bombBody.removeFromParent();
    bombBody.geometry.dispose();
    bombBody.material.dispose();
    bomb.add(body);
    // Sobre o LED do modelo.
    bombLamp.position.set(-0.028, -0.018, 0.028);
    bombLamp.scale.setScalar(0.6);
  }));
  // O soldado entra em players3d.ts quando baixa; aqui só se espera por ele.
  loading.push(loadOpenModel('soldier'));
  const pulseMaterial = flat(0xe23b32, 0.8);
  const pulse = new THREE.Mesh(flatDisc(new THREE.RingGeometry(0.88, 1, 40)), pulseMaterial);
  pulse.renderOrder = 7;
  // Sempre na cena, com intensidade 0: somar e tirar luz recompila todos os materiais.
  const bombLight = new THREE.PointLight(0xe23b32, 0, 9 * metre);
  scene.add(bomb, bombLight);
  markers.add(pulse);

  // ── Estado do quadro ──
  let shown: LiveMatchState | null = null;
  let source: LiveMatchState | null = null;
  let clip: HighlightClip | null = null;
  let clipTime = 0;
  let time = 0;
  let clock = 0;
  let ownPov: string | null = null;
  let povIndex = 0;
  let equippedFor = '';
  const turn = { yaw: 0, pitch: 0 };
  let deadFor = 0;
  let lastHp = 100;
  let hurt = 0;
  let flash = 0;
  let snapshotSpan = ADVANCE_INTERVAL;
  let sinceSnapshot = 0;
  let shotsFired = 0;
  let shotsTold = 0;
  let quietFor = 0;
  let grenadeUntil = 0;
  let graffitiList: readonly MapGraffiti[] | null = null;
  let accent: string | null | undefined;
  let round = -1;
  /** A tela é o olho do jogador `povIndex`: na 1ª pessoa manual ou quando o diretor escolhe um POV. */
  let firstPerson = false;
  /** Câmera de canto do diretor. */
  let cinematic = false;
  /** Quadro de corte seco: nada herda balanço, exposição ou saque do plano anterior. */
  let justCut = false;
  const queue: PendingShot[] = [];
  /** Danos que a simulação já contou e a tela ainda não: a bala está no cano ou no ar. */
  let flying: HeldHit[] = [];
  /** Quem caiu e se foi na cabeça. */
  const fatal = new Map<string, boolean>();
  /** Granadas do plano que ainda vão sair da mão, na ordem do relógio. */
  const throws: { at: number; run: () => void }[] = [];
  const lastThrow = actors.map(() => -9);
  const smokesDown = new Map<string, THREE.Vector3>();
  const smokesFlying = new Set<string>();
  let fireAt: string | null = null;
  let fireDown = false;

  /** Corta os efeitos e deixa todos aparecerem direto na posição nova. */
  function cut(): void {
    effects.reset();
    queue.length = throws.length = 0;
    flying = [];
    fatal.clear();
    getProps().onImpact?.(null, 0);
    lastThrow.fill(-9);
    smokesDown.clear();
    smokesFlying.clear();
    fireAt = null;
    fireDown = false;
    flash = hurt = deadFor = shotsFired = grenadeUntil = 0;
    freshShots.length = freshUtility.length = 0;
    squad.reset();
  }

  // ── Movimento ──
  function syncMotion(m: LiveMatchState, frame: ReplayFrame | null, dt: number, fresh: boolean): void {
    sinceSnapshot += dt;
    if (!frame && fresh) {
      // 15 estados por segundo aqui, outro ritmo online.
      snapshotSpan = THREE.MathUtils.clamp(sinceSnapshot, 0.02, 1.5);
      sinceSnapshot = 0;
    }
    // Em 2x e 4x a simulação anda mais no mesmo tempo real: o corpo acompanha, em passos curtos.
    const rate = frame ? 1 : m.speed;
    const steps = Math.max(1, Math.min(6, Math.ceil((dt * rate) / 0.08)));
    const step = {
      dt: (dt * rate) / steps, time, clock, frame: frame?.units, every: frame ? 0 : snapshotSpan * rate,
      // Só quem está fora da tela pode correr além da faca para alcançar a simulação.
      unseen: (i: number) => actors[i]?.offscreen ?? false,
      // No replay já se sabe quem vem: a mira chega antes do tiro.
      prefire: clip ? (i: number) => {
        const next = clip!.kills.find((k) => k.killerId === m.units[i].id && k.t >= clipTime - 0.3 && k.t - clipTime < 0.8);
        return next ? m.units.findIndex((u) => u.id === next.victimId) : -1;
      } : undefined,
    };
    for (let n = 0; n < steps; n++) squad.update(m, step);
    m.units.forEach((unit, i) => {
      const a = actors[i];
      if (!a) return;
      const { motion, yaw, pitch, crouch, strafeRate } = squad.actors[i];
      const moved = Math.hypot(motion.at.x - a.at.x, motion.at.z - a.at.z);
      if (moved > 0.004 * metre) a.move = angleDelta(yaw.value, Math.atan2(motion.at.x - a.at.x, motion.at.z - a.at.z));
      a.at.set(motion.at.x, motion.at.y, motion.at.z);
      a.crouch = crouch;
      a.strafe = strafeRate;
      // Degrau vira rampa curta; quem apareceu em outro lugar já chega no chão.
      a.footY = moved > 2 * metre || Math.abs(a.footY - a.at.y) > 0.6 * metre ? a.at.y : damp(a.footY, a.at.y, 20, dt);
      a.speed = unit.alive ? Math.min(1, motion.speed / RUN_SPEED) : 0;
      a.yaw = yaw.value;
      a.pitch = pitch.value;
      const before = Math.floor(a.walked / STEP_LENGTH_M);
      if (unit.alive) a.walked += motion.speed * dt * rate;
      const count = Math.floor(a.walked / STEP_LENGTH_M);
      // Quem anda devagar não faz barulho.
      if (count === before || motion.speed < WALK_SPEED * 1.15) return;
      const far = i === povIndex ? 0.45 : camera.position.distanceTo(a.at) / (HEARING_M * metre);
      if (far < 1 && firstPerson) audio.playFootstep(far, STONE_MAPS.has(mapId) ? 'stone' : 'concrete', count % 2 === 0);
    });
  }

  function nearestEnemy(m: LiveMatchState, i: number): number {
    let best = -1;
    let distance = Infinity;
    m.units.forEach((other, j) => {
      if (!other.alive || other.side === m.units[i].side || !actors[j]) return;
      const d = actors[j].at.distanceToSquared(actors[i].at);
      if (d < distance) [best, distance] = [j, d];
    });
    return best;
  }

  const slim = bodyOf(metre, TIGHT_RADIUS_M);
  /** Para onde o corpo cai: de costas, ou o mais perto disso que tenha 1,2 m de chão sem parede. */
  function freeFall(a: Actor): number {
    for (const turned of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) {
      const back = a.yaw + turned + Math.PI;
      if (pathClear(a.at, { x: a.at.x + Math.sin(back) * 1.2 * metre, y: a.at.y, z: a.at.z + Math.cos(back) * 1.2 * metre }, solids, slim)) return turned;
    }
    return 0;
  }

  function syncActors(m: LiveMatchState, dt: number, aerial: boolean, hidePov: boolean): void {
    const xray = getProps().xray ?? false;
    // O olho do ator observado: a câmera ainda não andou neste quadro.
    const lens = hidePov && actors[povIndex] ? eyeOf(povIndex) : null;
    m.units.forEach((unit, i) => {
      const a = actors[i];
      if (!a) return;
      a.rig.setSide(unit.side);
      a.rig.setWeapon(squad.actors[i].knife ? 'KNIFE' : unit.weapon);
      a.holder.position.set(a.at.x, a.footY, a.at.z);
      a.holder.rotation.y = a.yaw;
      // De longe o boneco em escala real vira um ponto.
      a.holder.scale.setScalar(metre * (aerial ? 1.7 : 1));
      if (a.alive && !unit.alive) a.rig.fallTowards(freeFall(a), fatal.get(unit.id) ?? false);
      a.alive = unit.alive;
      a.rig.setXray(xray && unit.alive && !(hidePov && i === povIndex));
      // Passo de lado também mexe as pernas, mesmo sem avançar no corredor.
      const pace = Math.max(squad.actors[i].motion.speed, Math.abs(a.strafe) * RUN_SPEED);
      a.owed += dt;
      if (!a.offscreen || a.owed >= OFFSCREEN_POSE_SEC) {
        // Plantando ou defusando: ajoelhado com as mãos na bomba. No replay o defusador do round velho não vale, e quem mira solta a bomba.
        a.rig.update(a.owed, Math.min(1, pace / RUN_SPEED), a.pitch, unit.alive, pace, { crouch: a.crouch, strafe: a.strafe, move: a.move, yaw: a.yaw, hands: !clip && unit.alive && !squad.actors[i].aim && ((m.c4State === 'planted' && unit.id === m.defuserId) || (m.c4State === 'carried' && unit.hasC4 && (m.plantProgressSec ?? 0) > 0)) });
        a.owed = 0;
      }
      // Em 1ª pessoa o próprio corpo nunca aparece, e quem encosta na câmera também não.
      let clearOfLens = true;
      if (lens && i !== povIndex) {
        const d = Math.hypot(a.at.x - lens.x, a.at.z - lens.z) / metre;
        // Colado na lateral também some: dele só entraria um braço cortado na borda da tela.
        const off = Math.abs(angleDelta(actors[povIndex].yaw, Math.atan2(a.at.x - lens.x, a.at.z - lens.z)));
        clearOfLens = d >= LENS_CLEAR_M && !(d < LENS_CLEAR_M * 1.8 && off > 0.7);
      }
      // Na câmera de ombro, o companheiro que passa rente à lente também sai da frente.
      if (cinematic && i !== povIndex && Math.hypot(a.at.x - camera.position.x, a.at.z - camera.position.z) < 0.85 * metre && Math.abs(a.at.y + metre - camera.position.y) < 1.8 * metre) clearOfLens = false;
      a.holder.visible = !(hidePov && i === povIndex) && clearOfLens;
      a.marker.visible = unit.alive;
      a.marker.position.copy(a.at).setY(a.at.y + 0.2);
      a.marker.rotation.y = a.yaw;
      a.ring.material = sideMaterials[unit.side].ring;
      a.cone.material = sideMaterials[unit.side].cone;
      a.card(unit);
    });
  }

  // ── Combate ──
  const farness = (p: THREE.Vector3) => Math.min(1, camera.position.distanceTo(p) / (60 * metre));

  function engage(shooter: number, target: number, weapon: WeaponId, hit: HeldHit | null, headshot = false): void {
    if (!actors[shooter] || !actors[target]) return;
    if (hit) flying.push(hit);
    const { burst: usual, cadence } = weaponFeel(weapon);
    // Quem já está apertando o gatilho nesse alvo emenda: a rajada não para para começar outra.
    const mine = queue.filter((s) => s.burst.shooter === shooter);
    const spray = mine.find((s) => s.burst.cover && s.burst.target === target && s.burst.fired > 0);
    for (const s of mine) if (s.burst.cover) queue.splice(queue.indexOf(s), 1);
    // Duas rajadas do mesmo dono nunca se cruzam.
    const busy = Math.max(...mine.filter((s) => !s.burst.cover).map((s) => s.at + s.burst.shift + cadence), 0);
    const start = Math.max(busy, spray ? spray.at + spray.burst.shift : clock + squad.leadOf(shooter, target));
    // A mira do atirador vai ao alvo e quem leva o tiro vira para ele.
    squad.engage(shooter, target, clock + AIM_HOLD_SECONDS);
    freshShots.push([shooter, target]);
    const metres = actors[shooter].at.distanceTo(actors[target].at) / metre;
    const burst: Burst = { start, shooter, target, weapon, headshot, hit, clear: spray ? true : null, shift: 0, cover: false, fired: spray?.burst.fired ?? 0 };
    const bullets = burstLength(usual, metres, headshot, hit !== null);
    for (let n = 0; n < bullets; n++) queue.push({ at: start + n * cadence, last: n === bullets - 1, burst });
    answer(target, shooter, metres);
  }

  /** De perto os dois apertam o gatilho: o alvo devolve fogo enquanto está de pé. */
  function answer(shooter: number, target: number, metres: number): void {
    const weapon = shown?.units[shooter]?.weapon;
    if (!weapon || metres > SPRAY_M || weaponFeel(weapon).burst < 4 || queue.some((s) => s.burst.shooter === shooter) || Math.random() < 0.2) return;
    const start = clock + squad.leadOf(shooter, target) + 0.04 + Math.random() * 0.12;
    queue.push({ at: start, last: false, burst: { start, shooter, target, weapon, headshot: false, hit: null, clear: null, shift: 0, cover: true, fired: 0 } });
  }

  /** Solto o último tiro previsto, de perto o dedo continua até a troca acabar. */
  function keepSpraying({ at, burst }: PendingShot): void {
    const { shooter, target, weapon, fired } = burst;
    const { burst: usual, cadence } = weaponFeel(weapon);
    if (usual < 4 || fired >= SPRAY_BULLETS || flying.some((h) => h.kill && h.victimId === shown?.units[target]?.id)) return;
    if (!actors[target].alive || actors[shooter].at.distanceTo(actors[target].at) > SPRAY_M * metre || queue.some((s) => s.burst.shooter === shooter)) return;
    if (!shown?.contacts?.some((c) => (c.tr === shooter && c.ct === target) || (c.tr === target && c.ct === shooter))) return;
    queue.push({ at: at + cadence, last: false, burst: { ...burst, hit: null, headshot: false, cover: true } });
  }

  /** A bala chegou: agora sim cai a vida, toca o estalo e sai o abate no painel. */
  function land({ hit, headshot, shooter }: Burst): void {
    if (!hit || !flying.includes(hit)) return;
    flying = releaseHit(flying, hit.victimId, hit.hp).slice();
    if (hit.kill) fatal.set(hit.victimId, headshot);
    if (!clip) getProps().onImpact?.(hit.victimId, hit.hp);
    else if (shooter === povIndex) audio.playKillDink(headshot);
  }

  function muzzleOf(i: number, own: boolean): THREE.Vector3 {
    const a = actors[i];
    const barrel = own || a.offscreen || !a.holder.visible ? null : a.rig.muzzle(new THREE.Vector3());
    if (barrel) return barrel;
    const forward = new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    return eyeOf(i, own ? EYE_HEIGHT_M - 0.12 : 1.32).addScaledVector(forward, 0.9 * metre).addScaledVector(right, (own ? 0.12 : 0.05) * metre);
  }

  function fireQueue(step: number): void {
    for (let i = queue.length - 1; i >= 0; i--) {
      const { at, last, burst } = queue[i];
      if (at + burst.shift > clock) continue;
      const standing = actors[burst.shooter].alive;
      if (burst.clear === null) {
        burst.clear = wallBetween(eyeOf(burst.shooter, 1.45), eyeOf(burst.target, 1.5)) === null;
        const ready = burst.clear && squad.onTarget(burst.shooter, burst.target);
        // Ainda abrindo o ângulo, ou a mira ainda não chegou: segura o dedo.
        if (!ready && clock < burst.start + SIGHT_WAIT_SECONDS && standing) {
          burst.clear = null;
          continue;
        }
        if (burst.cover && !ready) burst.clear = false;
        burst.shift = clock - burst.start;
        if (at + burst.shift > clock) continue;
      }
      // Quem morre nesta bala ainda tem um abate para fazer: primeiro sai a dele.
      if (last && burst.hit?.kill && flying.some((h) => h.kill && h.shooterId === burst.hit!.victimId && flying.indexOf(h) < flying.indexOf(burst.hit!))) {
        burst.shift += step;
        continue;
      }
      const [spent] = queue.splice(i, 1);
      const s = { ...burst, last };
      // Sem visão ninguém gasta bala na parede, e morto não atira. Só o tiro que matou sai, e atravessa.
      if (!(s.clear && standing) && !(s.hit?.kill && s.last)) {
        if (last) land(burst);
        continue;
      }
      burst.fired++;
      const own = firstPerson && s.shooter === povIndex;
      const from = muzzleOf(s.shooter, own);
      // O alvo anda entre a mira e a bala.
      const aim = eyeOf(s.target, 1.42);
      const lands = s.last && s.hit !== null;
      // A que erra passa rente: perto o bastante para dar susto, longe o bastante para não parecer acerto.
      const jitter = lands ? 0 : (s.hit ? 0.5 : 1.1) * metre;
      aim.add(new THREE.Vector3((Math.random() - 0.5) * jitter, (Math.random() - 0.3) * jitter, (Math.random() - 0.5) * jitter));
      const { flash: muzzleFlash, bolt } = weaponFeel(s.weapon);
      let end = aim;
      let normal: THREE.Vector3 | undefined;
      if (!lands) {
        // Bala que passa do alvo termina na parede atrás dele, não no ar.
        const far = aim.clone().sub(from).normalize().multiplyScalar(70 * metre).add(from);
        const wall = wallBetween(from, far);
        if (wall) normal = new THREE.Vector3().copy(mapRay.normalTo(from) as THREE.Vector3);
        end = wall ?? far;
      }
      effects.shoot(from, end, { hit: lands, headshot: s.headshot, muzzle: !own, flash: muzzleFlash, heavy: bolt, normal, landed: lands ? () => { land(burst); actors[s.target].rig.flinch(); } : undefined });
      if (s.last || s.cover) keepSpraying(spent);
      squad.actors[s.shooter].hand.fired(weaponFeel(s.weapon).burst >= 4);
      actors[s.shooter].rig.shoot();
      if (!lands) audio.playImpact(farness(end), Math.random() < 0.18);
      // O quadro chega um pouco depois da hora do tiro, cada vez um tanto: o som desconta isso e a rajada sai no compasso.
      audio.playWeaponShot(s.weapon, own ? 0 : farness(from), Math.max(0, step - (clock - at - burst.shift)));
      if (!own) continue;
      viewmodel.fire();
      shotsFired++;
      quietFor = 0;
    }
  }

  /** O companheiro vivo mais próximo arremessa. Sem ninguém por perto, a granada já nasce no lugar. */
  function throwAt(m: LiveMatchState, to: THREE.Vector3, kind: 'smoke' | 'molotov' | 'flash', land: () => void): void {
    let thrower = -1;
    let best = Infinity;
    m.units.forEach((u, i) => {
      const d = actors[i]?.at.distanceTo(to) ?? Infinity;
      // Quem acabou de arremessar ainda está com o braço no ar: a próxima sai de outra mão.
      const cost = d + (clock - lastThrow[i] < 0.9 ? 40 * metre : 0);
      if (u.alive && u.side === 'TR' && cost < best) [thrower, best] = [i, cost];
    });
    if (thrower < 0) return land();
    lastThrow[thrower] = clock;
    if (thrower === povIndex && firstPerson) {
      viewmodel.equip(GRENADE_MODEL[kind], m.units[thrower].side);
      viewmodel.throwGrenade();
      grenadeUntil = clock + 0.75;
    }
    effects.toss(eyeOf(thrower), to, land);
  }

  function syncUtility(m: LiveMatchState, previous: LiveMatchState | null, instant: boolean): void {
    // Smokes primeiro, molotov em seguida, flash por cima quando a entrada já está na esquina.
    const plan = findPlan(mapId, m.roundPlanId);
    // A flash do plano só serve no bomb dele. Quando o round vai para o outro, ela abre em cima do bomb atacado.
    const flashName = plan && [null, m.targetSite].includes(getPlanSite(plan)) && meta.landmarks[plan.flash] ? plan.flash : siteName(m.targetSite);
    // A ordem é a das granadas que o round jogou, que podem ser as das demos e não as do plano.
    const timeline = plan ? utilityTimeline({ smokes: m.activeSmokes, molly: m.activeMolotov ?? plan.molly, flash: flashName }) : [];
    const schedule = (kind: 'smoke' | 'molotov' | 'flash', node: string, run: () => void) => {
      const wait = m.roundPhase === 'execute' ? timeline.find((t) => t.kind === kind && t.node === node)?.at ?? 0 : 0;
      throws.push({ at: clock + wait / m.speed, run });
    };
    for (let i = throws.length - 1; i >= 0; i--) if (throws[i].at <= clock) throws.splice(i, 1)[0].run();
    const wanted = new Set(m.activeSmokes);
    for (const name of smokesDown.keys()) if (!wanted.has(name)) smokesDown.delete(name);
    for (const name of [...smokesFlying]) if (!wanted.has(name)) smokesFlying.delete(name);
    for (const name of wanted) {
      if (smokesDown.has(name) || smokesFlying.has(name)) continue;
      const at = ground(name);
      if (instant) {
        smokesDown.set(name, at);
        continue;
      }
      smokesFlying.add(name);
      schedule('smoke', name, () => {
        if (!smokesFlying.has(name) || !shown) return;
        throwAt(shown, at, 'smoke', () => {
          if (!smokesFlying.delete(name)) return;
          smokesDown.set(name, at);
          freshUtility.push(at);
          audio.playSmokePop(farness(at));
        });
      });
    }
    effects.setSmokes([...smokesDown].map(([id, at]) => ({ id, at })));

    if (m.activeMolotov !== fireAt) {
      const name = fireAt = m.activeMolotov;
      fireDown = false;
      if (name) {
        const land = () => {
          if (fireAt !== name) return;
          fireDown = true;
          freshUtility.push(ground(name));
          if (!instant) audio.playMolotov(farness(ground(name)));
        };
        if (instant) land();
        else schedule('molotov', name, () => { if (fireAt === name && shown) throwAt(shown, ground(name), 'molotov', land); });
      }
    }
    effects.setFire(fireAt && fireDown ? ground(fireAt) : null);

    if (instant || !previous) return;
    // A flash entra junto com as outras granadas da execução.
    if (plan && (previous.utilityPending || previous.roundPhase === 'setup') && !m.utilityPending && m.roundPhase === 'execute' && previous.round === m.round) {
      const at = ground(flashName, 1.6 * metre);
      schedule('flash', flashName, () => throwAt(shown ?? m, at, 'flash', () => {
        effects.flashbang(at);
        freshUtility.push(at);
        const eye = eyeOf(povIndex);
        const a = actors[povIndex];
        const forward = new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
        const seen = firstPerson && !wallBetween(eye, at) ? flashExposure(eye, forward, at, metre) * (m.units[povIndex].side === 'TR' ? OWN_FLASH : 1) : 0;
        flash = Math.max(flash, seen);
        audio.playFlashbang(seen);
      }));
    }
    if (m.c4State === 'exploded' && previous.c4State !== 'exploded' && m.c4Site) {
      const at = ground(siteName(m.c4Site), 0.2);
      effects.explode(at, 3.2);
      audio.playExplosion(farness(at));
    }
  }

  function syncBomb(m: LiveMatchState): void {
    const on = m.c4State === 'planted' && m.c4Site !== undefined;
    bomb.visible = pulse.visible = on;
    bombLight.intensity = 0;
    if (!on) return;
    bomb.position.copy(ground(siteName(m.c4Site!)));
    // O pulso acelera junto com o bipe.
    const phase = (time / audio.c4BeepIntervalSec(m.c4TimerSec)) % 1;
    const lit = phase < 0.25;
    bombLamp.visible = lit;
    bombLight.position.copy(bomb.position).setY(bomb.position.y + 0.5 * metre);
    bombLight.intensity = lit ? 7 : 0;
    pulse.position.copy(bomb.position).setY(bomb.position.y + 0.25);
    pulse.scale.setScalar(0.8 + phase * 4.2);
    pulseMaterial.opacity = 0.85 * (1 - phase);
  }

  // ── Câmeras ──
  const pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: FPS_FOV };
  const blendFrom = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: FPS_FOV };
  const orbit = { yaw: 0, pitch: 1, zoom: 1, distance: 60, center: new THREE.Vector3() };
  const free = { position: new THREE.Vector3(), yaw: 0, pitch: 0 };
  /** Enquadramento do retrato, escolhido uma vez por jogador. null = escolher no próximo quadro. */
  let hero: { of: number; angle: number; range: number; since: number } | null = null;
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const held = new Set<string>();
  let view: CameraView | null = null;
  let blend = 1;
  let ready = false;
  /** Sobe as texturas de uma vez. O compile só liga os shaders: sem isto cada textura subia no primeiro quadro em que aparecia. */
  const upload = (materials: Iterable<THREE.Material>) => {
    for (const m of materials) for (const value of Object.values(m)) if (value instanceof THREE.Texture) renderer.initTexture(value);
  };
  /** Compila também o que está escondido agora (o three só percorre o visível) e espera o driver, com teto para não prender a tela. */
  const precompile = (root: THREE.Object3D, lens: THREE.Camera): Promise<unknown> => {
    const hidden: THREE.Object3D[] = [];
    const materials = new Set<THREE.Material>();
    root.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      for (const m of [(o as Partial<THREE.Mesh>).material ?? []].flat()) materials.add(m);
    });
    upload(materials);
    const done = renderer.compileAsync(root, lens).catch(() => undefined);
    for (const o of hidden) o.visible = false;
    return Promise.race([done, new Promise((wait) => setTimeout(wait, PRECOMPILE_LIMIT_MS))]);
  };
  // Cada jogador tem o próprio adesivo: desenhar e subir o canvas no corte custava de 10 a 20 ms, a cada troca de câmera.
  const stickersUp = new Set<string>();
  let stickerPool: readonly WeaponSticker[] | undefined;
  /** Sobe para a placa os adesivos que ainda não subiram, no máximo `limit` por vez. */
  const warmStickers = (limit: number): Promise<unknown> => {
    const pool = getProps().stickerPool;
    if (pool === stickerPool) return Promise.resolve();
    const fresh = [...new Map((pool ?? []).map((s) => [stickerKey(s), s])).entries()].filter(([key]) => !stickersUp.has(key)).slice(0, limit);
    if (fresh.length < limit) stickerPool = pool;
    if (!fresh.length) return Promise.resolve();
    fresh.forEach(([key]) => stickersUp.add(key));
    const decals = handLibrary.stickerDecals(fresh.map(([, s]) => s));
    for (const d of decals) if ((d.material as THREE.MeshStandardMaterial).map) renderer.initTexture((d.material as THREE.MeshStandardMaterial).map!);
    const rack = new THREE.Group();
    rack.add(...decals);
    viewScene.add(rack);
    const done = renderer.compileAsync(rack, viewCamera, viewScene).catch(() => undefined);
    viewScene.remove(rack);
    return done;
  };
  const eyeHeight = { value: EYE_HEIGHT_M };
  let deathDrop = 0;
  const body = new CameraBody();
  let aerial: boolean | null = null;
  const [minX, , minZ] = meta.bounds.min;
  const [maxX, , maxZ] = meta.bounds.max;
  const [sizeX, sizeZ] = [maxX - minX, maxZ - minZ];

  function orbitGoal(): { center: THREE.Vector3; distance: number } {
    // Distância em que a caixa do mapa cabe na altura e na largura da tela.
    const half = Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV / 2));
    const fitHeight = (sizeZ * 0.5 * Math.sin(1.08)) / half + sizeZ * 0.25;
    const fitWidth = (sizeX * 0.5) / (half * camera.aspect) + sizeZ * 0.25;
    return { center: new THREE.Vector3((minX + maxX) / 2, 4, (minZ + maxZ) / 2), distance: Math.max(fitHeight, fitWidth) * 1.04 };
  }

  function enterView(next: CameraView): void {
    blendFrom.position.copy(camera.position);
    blendFrom.quaternion.copy(camera.quaternion);
    blendFrom.fov = camera.fov;
    // A transmissão entra em corte seco; as outras câmeras deslizam até o lugar.
    blend = ready && !calm && next !== 'BROADCAST' && next !== 'HERO' && view !== 'HERO' ? 0 : 1;
    if (next === 'HERO' || view === 'HERO') justCut = true;
    hero = null;
    if (next === 'BROADCAST') {
      director.reset();
      told = null;
    }
    view = next;
    canvas.style.cursor = next === 'GOTV_FPS' || next === 'BROADCAST' ? 'default' : 'grab';
    if (next === 'FREE') {
      free.position.copy(camera.position);
      euler.setFromQuaternion(camera.quaternion);
      free.yaw = euler.y;
      free.pitch = euler.x;
    } else if (next === 'TACTICAL') {
      orbit.yaw = -0.16;
      orbit.pitch = 1.08;
      orbit.zoom = 1;
      Object.assign(orbit, orbitGoal());
    }
  }

  /** Roda o diretor e decide de quem é a tela neste quadro. */
  function syncDirector(m: LiveMatchState, dt: number): void {
    const before = { firstPerson, cinematic };
    if (view === 'BROADCAST') {
      const site = nav.node(siteName(m.c4Site ?? m.targetSite));
      const snapshot = director.update({
        dt, round: m.round, phase: m.roundPhase, elapsedSec: clip ? clipTime : m.roundElapsedSec,
        units: m.units.map((u, i) => ({ id: u.id, nick: u.nick, side: u.side, role: u.role, alive: u.alive, at: actors[i].at, yaw: actors[i].yaw, speed: squad.actors[i].motion.speed, hasC4: u.hasC4, knife: squad.actors[i].knife, smoked: u.alive && effects.smokeAt(eyeOf(i)) > 0.4 })),
        shots: freshShots, contacts: m.contacts, kills: m.roundKills, bombAt: site, planting: m.plantProgressSec > 0 && m.c4State === 'carried', defusing: m.defuseProgressSec > 0 && m.c4State === 'planted', defuserId: m.defuserId ?? null,
        clutchId: m.clutch?.unitId ?? null, utility: freshUtility, xray: getProps().xray ?? true, aspect: camera.aspect,
      });
      firstPerson = snapshot.mode === 'POV';
      cinematic = !firstPerson;
      if (snapshot !== told) {
        const cutNow = !told || told.mode !== snapshot.mode || told.focusPlayerId !== snapshot.focusPlayerId || told.reason !== snapshot.reason;
        justCut ||= cutNow;
        told = snapshot;
        getProps().onDirectorChange?.(snapshot);
      }
    } else {
      firstPerson = view === 'GOTV_FPS';
      cinematic = false;
    }
    if (before.firstPerson !== firstPerson || before.cinematic !== cinematic) justCut ||= view === 'BROADCAST';
    freshShots.length = freshUtility.length = 0;
  }

  const heroReach = () => (camera.aspect > 1 ? 1 : 1.6);
  /** De frente para o jogador, na diagonal, no primeiro ponto em que nenhuma parede entra entre ele e a lente. */
  function heroFrame(a: (typeof actors)[number], aim: THREE.Vector3): NonNullable<typeof hero> {
    const at = new THREE.Vector3();
    // A distância real da lente (em pé ela recua mais), com folga para não encostar na parede.
    const reach = heroReach() + 0.2;
    for (const range of HERO_RANGE_M) for (const turn of HERO_TURNS) {
      const angle = a.yaw + turn;
      at.set(aim.x + Math.sin(angle) * range * reach * metre, aim.y, aim.z + Math.cos(angle) * range * reach * metre);
      if (!wallBetween(aim, at)) return { of: povIndex, angle, range, since: 0 };
    }
    return { of: povIndex, angle: a.yaw + 0.55, range: HERO_RANGE_M[HERO_RANGE_M.length - 1], since: 0 };
  }

  function updateCamera(m: LiveMatchState, dt: number): void {
    const a = actors[povIndex];
    if (firstPerson) {
      const alive = m.units[povIndex]?.alive;
      deathDrop = damp(deathDrop, alive ? 0 : 1, alive ? 30 : 5, dt);
      if (justCut) body.settle();
      if (!calm) body.step(a.speed, a.strafe, dt);
      // Um passo, um mergulho da cabeça; dois passos, um balanço de lado. Andando em silêncio quase some.
      const phase = (a.walked / STEP_LENGTH_M) * Math.PI;
      const gait = calm ? 0 : 0.18 * a.speed + 0.82 * THREE.MathUtils.smoothstep(a.speed, 0.5, 0.9);
      const breath = calm ? 0 : Math.sin(time * 1.5) * 0.0035 * (1 - a.speed);
      const lift = -Math.abs(Math.sin(phase)) * 0.028 * gait + breath;
      const side = Math.cos(phase) * 0.014 * gait * metre;
      // Teto baixo agacha a câmera aos poucos; ela nunca entra nele.
      const feet = { x: a.at.x, y: a.footY, z: a.at.z };
      const room = eyeClearance(feet, (EYE_HEIGHT_M - a.crouch * CROUCH_DROP_M) * metre, solids, metre) / metre;
      eyeHeight.value = justCut ? room : Math.min(room, damp(eyeHeight.value, room, 13, dt));
      const height = eyeHeight.value + Math.min(lift, room - eyeHeight.value) - deathDrop * Math.max(0, eyeHeight.value - 0.38);
      const eye = { x: a.at.x + Math.cos(a.yaw) * side, y: a.footY + (height - 0.05 + body.drop) * metre, z: a.at.z - Math.sin(a.yaw) * side };
      const free = resolvePlayerCollision(eye, solids, LENS_RADIUS_M * metre, 0, 0.1 * metre);
      pose.position.set(free.x, free.y + 0.05 * metre, free.z);
      euler.set(a.pitch + viewmodel.punch.pitch + body.pitch, a.yaw + Math.PI + viewmodel.punch.yaw + body.yaw, deathDrop * 0.5 + Math.cos(phase) * 0.0035 * gait + body.roll);
      pose.quaternion.setFromEuler(euler);
      pose.fov = THREE.MathUtils.lerp(FPS_FOV, SCOPE_FOV, viewmodel.scope);
    } else if (cinematic) {
      const shot = director.camera();
      // Peso de câmera no tripé: um respiro lento, nunca tremido.
      const float = calm ? 0 : 0.012 * metre;
      pose.position.set(shot.position.x + Math.sin(time * 0.7) * float, shot.position.y + Math.sin(time * 0.9 + 1) * float, shot.position.z + Math.cos(time * 0.6) * float);
      pose.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(pose.position, new THREE.Vector3(shot.target.x, shot.target.y, shot.target.z), UP));
      pose.fov = shot.fov;
    } else if (view === 'HERO') {
      const aim = new THREE.Vector3(a.at.x, a.footY + (HERO_AIM_M - a.crouch * CROUCH_DROP_M) * metre, a.at.z);
      if (hero?.of !== povIndex) hero = heroFrame(a, aim);
      hero.since += dt;
      // Aproxima devagar e gira de leve: a partida está parada, a cena não.
      const push = calm ? 0 : 1 - Math.exp(-hero.since / 5);
      const angle = hero.angle - push * 0.1;
      const wide = camera.aspect > 1;
      const range = hero.range * heroReach() * (1 - push * 0.09) * metre;
      pose.position.set(aim.x + Math.sin(angle) * range, aim.y + 0.02 * metre, aim.z + Math.cos(angle) * range);
      pose.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(pose.position, aim, UP));
      pose.fov = HERO_FOV;
      // O título fica à esquerda e as escolhas embaixo: o jogador vai para a direita e para cima. Em pé, só para cima.
      const half = Math.tan(THREE.MathUtils.degToRad(HERO_FOV / 2));
      pose.quaternion.multiply(new THREE.Quaternion().setFromEuler(euler.set(-Math.atan(half * (wide ? 0.36 : 0.6)), wide ? Math.atan(half * camera.aspect * 0.42) : 0, 0)));
    } else if (view === 'FREE') {
      const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus));
      euler.set(free.pitch, free.yaw, 0);
      pose.quaternion.setFromEuler(euler);
      const move = new THREE.Vector3(axis('d', 'a'), 0, axis('s', 'w')).applyQuaternion(pose.quaternion);
      move.y += axis('e', 'q');
      free.position.addScaledVector(move, dt * 14 * metre);
      free.position.clamp(new THREE.Vector3(minX - 40, meta.bounds.min[1], minZ - 40), new THREE.Vector3(maxX + 40, 90, maxZ + 40));
      pose.position.copy(free.position);
      pose.fov = 60;
    } else {
      const goal = orbitGoal();
      orbit.center.lerp(goal.center, 1 - Math.exp(-dt * 3));
      orbit.distance = damp(orbit.distance, goal.distance * orbit.zoom, 6, dt);
      pose.position.set(Math.sin(orbit.yaw) * Math.cos(orbit.pitch), Math.sin(orbit.pitch), Math.cos(orbit.yaw) * Math.cos(orbit.pitch))
        .multiplyScalar(orbit.distance).add(orbit.center);
      pose.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(pose.position, orbit.center, UP));
      pose.fov = ORBIT_FOV;
    }
    blend = Math.min(1, blend + dt / BLEND_SECONDS);
    const k = THREE.MathUtils.smootherstep(blend, 0, 1);
    camera.position.lerpVectors(blendFrom.position, pose.position, k);
    camera.quaternion.slerpQuaternions(blendFrom.quaternion, pose.quaternion, k);
    camera.fov = THREE.MathUtils.lerp(blendFrom.fov, pose.fov, k);
    // Perto da parede em 1ª pessoa; longe, o plano distante devolve precisão ao z-buffer.
    camera.near = firstPerson ? 0.06 : cinematic || view === 'HERO' ? 0.15 : 0.4;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    env.sky.position.copy(camera.position);
    // O olho se adapta: num beco coberto a exposição sobe, no sol volta ao valor do mapa.
    const [sky] = sampleLight(bake.light, camera.position.x, camera.position.y, camera.position.z);
    // Pouca adaptação: mais que isso estoura a parede clara em branco puro.
    const exposure = theme.exposure * (firstPerson || cinematic || view === 'HERO' ? THREE.MathUtils.lerp(1.65, 1, THREE.MathUtils.smoothstep(sky, 0.1, 0.8)) : 1);
    renderer.toneMappingExposure = ready && !justCut ? damp(renderer.toneMappingExposure, exposure, 2.5, dt) : exposure;
    const high = view === 'TACTICAL' || camera.position.y > meta.bounds.max[1] + 4;
    if (high !== aerial) env.setAerial(aerial = high);
  }

  // ── Ponto de vista ──
  function syncPov(m: LiveMatchState, dt: number): void {
    // Na transmissão quem escolhe é o diretor, e a câmera do usuário fica como estava.
    const directed = view === 'BROADCAST';
    const wanted = directed ? director.snapshot.focusPlayerId : getProps().povPlayerId ?? (ownPov ??= defaultPov(m));
    const found = m.units.findIndex((u) => u.id === wanted);
    const index = found < 0 ? 0 : found;
    if (index !== povIndex) {
      povIndex = index;
      justCut = true;
      deadFor = deathDrop = shotsFired = hurt = flash = grenadeUntil = 0;
      lastHp = m.units[index].hp;
    }
    const unit = m.units[povIndex];
    if (unit.hp < lastHp) {
      hurt = Math.min(0.8, hurt + (lastHp - unit.hp) / 80);
      body.flinch(lastHp - unit.hp);
    }
    lastHp = unit.hp;
    deadFor = unit.alive ? 0 : deadFor + dt;
    if (directed || deadFor < DEATH_CAM_SECONDS) return;
    const next = nextPov(m, unit.id);
    if (!next) return;
    ownPov = next;
    deadFor = 0;
    getProps().onPovChange?.(next);
  }

  const frustum = new THREE.Frustum();
  const bodySphere = new THREE.Sphere();
  /** O esqueleto não tem caixa confiável para o three descartar sozinho: aqui vale uma esfera em volta do corpo, caído também. */
  function cullActors(): void {
    frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const a of actors) {
      const scale = a.holder.scale.x;
      bodySphere.center.copy(a.holder.position).y += 0.9 * scale;
      bodySphere.radius = 2.2 * scale;
      a.offscreen = !frustum.intersectsSphere(bodySphere);
      if (a.offscreen) a.holder.visible = false;
      // Com luneta o alvo distante enche a tela: conta o tamanho que ele tem na imagem.
      else a.rig.setFar(camera.position.distanceTo(a.holder.position) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) > 13 * metre);
    }
  }

  const holders = actors.map((a) => a.holder);
  /** Corpos e armas vistos do sol; o disco de contato não entra. */
  function renderActorShadow(on: boolean): void {
    for (const d of contactDiscs) d.visible = false;
    actorShadow.render(renderer, people, holders, camera, actors[povIndex]?.footY ?? camera.position.y - 1.7 * metre, on);
    for (const d of contactDiscs) d.visible = true;
  }

  function syncViewmodel(m: LiveMatchState, dt: number): void {
    const unit = m.units[povIndex];
    const a = actors[povIndex];
    const key = `${unit.id}|${m.round}|${clip?.id ?? ''}`;
    // Índices 0 a 4 são sempre o time do usuário, no replay também.
    const cosmetics = povIndex < 5 ? getProps().cosmetics : null;
    // Rollout: todos saem do spawn de faca e sacam a arma antes do primeiro contato.
    const showKnife = squad.actors[povIndex].knife;
    if (clock >= grenadeUntil) viewmodel.equip(showKnife ? 'KNIFE' : unit.weapon, unit.side, getProps().weaponSticker, cosmetics);
    if (justCut) {
      viewmodel.settle();
      turn.yaw = a.yaw;
      turn.pitch = a.pitch;
    }
    if (key !== equippedFor) {
      equippedFor = key;
      // Round novo, pente cheio.
      shotsFired = 0;
      // No começo do round há tempo de mostrar o sticker.
      if (m.roundPhase === 'setup' && !clip && !showKnife && view === 'GOTV_FPS') viewmodel.inspect();
    }
    quietFor += dt;
    // O pente na tela é de quem está na câmera, escolhido pelo usuário ou pelo diretor.
    if (firstPerson && shotsFired !== shotsTold) getProps().onShots?.(shotsTold = shotsFired);
    if (shotsFired >= 4 && quietFor > 1.5 && unit.alive && !viewmodel.busy) {
      viewmodel.reload();
      audio.playReload();
      shotsFired = 0;
    }
    const enemy = nearestEnemy(m, povIndex);
    const holding = a.speed < 0.15 && enemy >= 0 && actors[enemy].at.distanceTo(a.at) < 34 * metre;
    const yaw = a.yaw;
    const { yaw: lastYaw, pitch: lastPitch } = turn;
    const rate = dt > 0 ? 1 / dt : 0;
    viewmodel.update(dt, { speed: a.speed, yawRate: angleDelta(lastYaw, yaw) * rate, pitchRate: (a.pitch - lastPitch) * rate, aiming: holding && !viewmodel.inspectingNow, strafe: a.strafe, crouch: a.crouch });
    turn.yaw = yaw;
    turn.pitch = a.pitch;
    // A arma escurece quando o jogador entra num lugar coberto.
    const [sky] = sampleLight(bake.light, camera.position.x, camera.position.y, camera.position.z);
    // Desconta a exposição do beco, senão o metal escuro vira branco.
    const gain = 0.8 * (theme.exposure / renderer.toneMappingExposure) ** 0.85;
    viewSky.intensity = damp(viewSky.intensity, theme.ambient.intensity * (1.15 + 0.45 * sky) * gain, 5, dt);
    viewSun.intensity = damp(viewSun.intensity, theme.sun.intensity * THREE.MathUtils.smoothstep(sky, 0.3, 0.75) * 0.7 * gain, 5, dt);
    viewFill.intensity = damp(viewFill.intensity, (1.9 + 0.9 * sky) * gain, 5, dt);
    viewRim.intensity = damp(viewRim.intensity, (1.5 + 1.1 * sky) * gain, 5, dt);
    viewFill.position.set(-0.55, 0.75, 0.9).applyQuaternion(camera.quaternion);
    viewRim.position.set(0.8, 0.9, -0.55).applyQuaternion(camera.quaternion);
    viewScene.environmentIntensity = (0.95 + 0.6 * sky) * gain;
    // envMap direto no material ignora environmentIntensity.
    for (const material of weaponSurfaces()) material.envMapIntensity = viewScene.environmentIntensity;
  }

  /** De cima, todos os nomes e os bombsites. De perto, nome e vida de quem o X-Ray mostra; sem ele, só na câmera de canto. */
  function syncLabels(above: boolean, xray: boolean): void {
    const on = above || xray || cinematic;
    overlay.style.display = on ? '' : 'none';
    if (!on) return;
    const taken: [number, number][] = [];
    const p = new THREE.Vector3();
    for (const { el, anchor, lift, player, shown: visible } of labels) {
      const beside = player && !above;
      const away = beside ? camera.position.distanceTo(anchor) / metre : 0;
      const crouch = beside ? actors.find((a) => a.at === anchor)?.crouch ?? 0 : 0;
      p.copy(anchor).setY(anchor.y + (above ? lift : beside ? (1.45 - crouch * CROUCH_DROP_M) * metre : 2.1 * metre)).project(camera);
      let x = ((p.x + 1) * width) / 2;
      let y = ((1 - p.y) * height) / 2;
      const own = firstPerson && player && anchor === actors[povIndex].at;
      const inside = visible() && (player || above) && !own && Math.abs(p.z) < 1 && x > 30 && x < width - 30 && y > 20 && y < height;
      el.style.display = inside ? '' : 'none';
      if (!inside) continue;
      if (!beside) {
        while (taken.some(([u, v]) => Math.abs(x - u) < 96 && Math.abs(y - v) < 34)) y -= 35;
        taken.push([x, y]);
        el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
        continue;
      }
      // Ao lado do ombro, do lado que cabe na tela. De longe o cartão encolhe com o boneco.
      const k = THREE.MathUtils.clamp(15 / Math.max(1, away), 0.66, 1);
      const shoulder = (0.42 * metre * height) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(0.5, away) * metre) + 6;
      const left = x + shoulder + CARD_WIDTH * k > width;
      x += left ? -shoulder - (CARD_WIDTH * k) / 2 : shoulder + (CARD_WIDTH * k) / 2;
      while (taken.some(([u, v]) => Math.abs(x - u) < CARD_WIDTH * 0.8 * k && Math.abs(y - v) < CARD_HEIGHT * k)) y -= CARD_HEIGHT * k + 2;
      taken.push([x, y]);
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${k.toFixed(2)})`;
    }
  }

  // ── Entrada ──
  const onPointerDown = (e: PointerEvent) => {
    if (view === 'GOTV_FPS' || view === 'BROADCAST') return;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    if (view === 'FREE') {
      free.yaw -= e.movementX * 0.004;
      free.pitch = THREE.MathUtils.clamp(free.pitch - e.movementY * 0.004, -1.5, 1.5);
    } else {
      orbit.yaw -= e.movementX * 0.007;
      orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + e.movementY * 0.006, 0.18, 1.5);
    }
  };
  const onPointerEnd = () => { canvas.style.cursor = view === 'GOTV_FPS' || view === 'BROADCAST' ? 'default' : 'grab'; };
  const onWheel = (e: WheelEvent) => {
    if (view === 'GOTV_FPS' || view === 'BROADCAST') return;
    e.preventDefault();
    if (view === 'FREE') free.position.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -e.deltaY * 0.02 * metre);
    else orbit.zoom = THREE.MathUtils.clamp(orbit.zoom * Math.exp(e.deltaY * 0.001), 0.35, 2);
  };
  const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable]') !== null;
  const onKeyDown = (e: KeyboardEvent) => {
    if (view === 'FREE' && !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey) held.add(e.key.toLowerCase());
  };
  const onKeyUp = (e: KeyboardEvent) => held.delete(e.key.toLowerCase());
  const onBlur = () => held.clear();
  const onContextLost = (e: Event) => {
    e.preventDefault();
    onLost();
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('lostpointercapture', onPointerEnd);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('webglcontextlost', onContextLost);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  // ── Engine por baixo ──
  let layer: EngineLayer | null = null;
  /** Atrás da tela de carregamento, a engine precisa do processador mais que a cena parada. */
  let layerBooting = false;
  let outline: THREE.Material | null = null;
  /** Com duas camadas, foto e vídeo saem deste canvas, que junta as duas. */
  let joined: { canvas: HTMLCanvasElement; draw: () => void } | null = null;
  const joinLayers = () => {
    if (!layer) return null;
    const both = document.createElement('canvas');
    const ctx = both.getContext('2d', { alpha: false });
    const under = layer.canvas;
    const draw = () => {
      if (both.width !== canvas.width || both.height !== canvas.height) [both.width, both.height] = [canvas.width, canvas.height];
      ctx?.drawImage(under, 0, 0, both.width, both.height);
      ctx?.drawImage(canvas, 0, 0);
    };
    return { canvas: both, draw };
  };
  async function startLayer(): Promise<void> {
    const body = actors[0]?.rig.body;
    if (!body) throw new Error('engine: soldado não carregou');
    const { createEngineLayer, cutout, lightenOnly } = await import('../gotvEngine/layer.ts');
    const made = await createEngineLayer({
      host, front: canvas, mapId, metre, quality, renderer, scene, map: env.mapMesh, fog: env.fog,
      sun: { from: env.sun.position.clone().sub(env.sun.target.position), color: env.sun.color }, lightAt: (p) => sampleLight(bake.light, p.x, p.y, p.z),
      sky: env.sky, hidden: scene.children.concat(env.group.children).filter((child) => child !== env.group && child !== env.sky && !(child as Partial<THREE.Light>).isLight),
      eye: new THREE.Vector3((minX + maxX) / 2, meta.bounds.min[1] + 9, (minZ + maxZ) / 2),
      bodies: () => actors.filter((a) => a.holder.visible).flatMap((a) => (a.rig.body?.shown ?? []).map((mesh) => ({ mesh, at: a.holder.position }))),
      lights: scene.getObjectsByProperty('isPointLight', true) as THREE.PointLight[],
      shapes: () => body.shapes().map(({ name, mesh }) => ({ name, mesh, gain: 2.6 })),
    });
    if (disposed) {
      made.dispose();
      return;
    }
    layer = made;
    // O corpo vira só recorte: quem desenha ele é a engine.
    outline = cutout();
    markVisible(outline);
    for (const a of actors) a.rig.body?.wear(outline);
    [scene, viewScene, lens.scene].forEach(lightenOnly);
    scene.matrixWorldAutoUpdate = false;
    layer.resize(width, height, renderer.getPixelRatio());
  }

  let width = 0;
  let height = 0;
  const resize = () => {
    width = host.clientWidth;
    height = host.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(basePixelRatio(width, height, window.devicePixelRatio, quality) * governor.scale);
    renderer.setSize(width, height, false);
    layer?.resize(width, height, renderer.getPixelRatio());
    camera.aspect = viewCamera.aspect = width / height;
    viewCamera.updateProjectionMatrix();
  };
  // Trocar o tamanho apaga o canvas: fica para o começo do próximo quadro, antes de desenhar, senão a tela pisca preto.
  let resizeDue = false;
  /** Quando o governador pediu outra resolução; 0 sem pedido. */
  let scaleDueAt = 0;
  const observer = new ResizeObserver(() => { resizeDue = true; });
  observer.observe(host);
  resize();

  // ── Quadro a quadro ──
  let frameId = 0;
  let last = performance.now();
  let pending = 0;
  let recording: Recording | null = null;
  let photo: ((blob: Blob | null) => void) | null = null;

  /** Avança o clipe e devolve a partida daquele instante. */
  function stepReplay(m: LiveMatchState, active: HighlightClip, dt: number): { match: LiveMatchState; frame: ReplayFrame } {
    const before = clipTime;
    clipTime += dt;
    const frame = sampleReplay(active.frames, clipTime);
    const match = replayMatch(m, active, frame);
    for (const k of killsBetween(active.kills, before, clipTime)) {
      const [shooter, target] = [k.killerId, k.victimId].map((id) => m.units.findIndex((u) => u.id === id));
      if (shooter < 0 || target < 0) continue;
      engage(shooter, target, k.weapon, { victimId: k.victimId, shooterId: k.killerId, kill: true, hp: 0, at: clipTime, before: shown ?? m }, k.headshot);
    }
    return { match, frame };
  }

  function render(now: number): void {
    frameId = requestAnimationFrame(render);
    // Aba em segundo plano não vira um salto na partida.
    const gap = now - last;
    const dt = Math.min(0.25, Math.max(0, gap / 1000));
    last = now;
    if (resizeDue) {
      resizeDue = false;
      resize();
    }
    if (!width || !height || layerBooting) return;
    const props = getProps();
    // Durante a troca de mapa a cena antiga ainda pode receber um quadro.
    if (props.match.mapId !== mapId) return;
    const began = performance.now();

    if (props.replay !== clip) {
      clip = props.replay?.frames.length ? props.replay : null;
      clipTime = clip ? clip.frames[0].t : 0;
      cut();
      director.reset();
      source = shown = null;
      if (props.replay && !clip) props.onReplayEnd?.();
    }
    // Atrás da tela de carregamento a partida espera: ninguém perde o começo do round.
    const running = ready && (clip !== null || (!props.match.paused && (!props.match.finished || flying.length > 0)));
    if (running) {
      time += dt;
      clock += dt;
      if (!clip) {
        pending += dt;
        if (pending >= ADVANCE_INTERVAL) {
          props.onAdvance?.(pending, meta);
          pending = 0;
        }
      }
    }
    const step = running ? dt : 0;

    let m = props.match;
    let frame: ReplayFrame | null = null;
    if (clip) ({ match: m, frame } = stepReplay(props.match, clip, step));
    const previous = shown;
    // Salto dos melhores momentos: é outro instante do round, os corpos aparecem já no lugar.
    const skipped = previous !== null && !clip && m.round === round && Math.abs(m.roundElapsedSec - previous.roundElapsedSec) > SKIP_SECONDS;
    const jumped = !previous || skipped || (!clip && m.round !== round);
    if (jumped && previous) cut();
    if (skipped) director.reset();
    round = m.round;
    const fresh = m !== source;
    if (!clip && fresh && !jumped) {
      for (const { shooter, target, hit } of shotsBetween(source, m)) {
        const unit = m.units[shooter];
        if (unit) engage(shooter, target, unit.weapon, hit, hit?.kill && m.roundKills.some((k) => k.victimId === hit.victimId && k.headshot));
      }
    }
    source = m;
    m = holdHits(m, flying);
    syncMotion(m, frame, step, fresh);
    shown = m;
    if (props.view !== view) enterView(props.view);
    syncDirector(m, step);
    syncPov(m, step);
    const aerialView = view === 'TACTICAL';
    syncActors(m, step, aerialView, firstPerson);
    fireQueue(step);
    syncUtility(m, previous, jumped || clip !== null);
    syncBomb(m);

    if (props.grafites !== graffitiList) wall.sync(graffitiList = props.grafites);
    if (props.arenaAccentColor !== accent) env.arena.setAccent(accent = props.arenaAccentColor);
    markers.visible = aerialView;

    updateCamera(m, dt);
    cullActors();
    syncViewmodel(m, step);
    // O que trava um quadro fica para o corte de câmera, onde a tela já muda de uma vez. Sem corte, vai depois de um tempo.
    if (lateSoldier && ready && (justCut || now - (lateSoldier.at ||= now) > SCALE_DEFER_MS * 3)) {
      upload(lateSoldier.materials);
      lateSoldier.swap();
      lateSoldier = null;
    }
    // Trocar a resolução realoca o canvas.
    if (scaleDueAt && (justCut || now - scaleDueAt > SCALE_DEFER_MS)) {
      scaleDueAt = 0;
      resizeDue = true;
    }
    justCut = false;
    env.update(step, time);
    effects.update(step, camera.position);
    hurt = damp(hurt, 0, 2.4, step);
    flash = Math.max(0, flash - step / 2.2);

    if (layer) {
      scene.updateMatrixWorld();
      layer.render(camera, now);
    }
    renderer.clear();
    renderer.render(scene, camera);
    // Depois do quadro: a sombra deste passo vale para o próximo (1 quadro de atraso) e a GPU não espera por ela.
    if (!layer) renderActorShadow(!aerialView);
    const inHand = firstPerson && blend >= 1 && m.units[povIndex].alive;
    if (inHand) {
      viewCamera.quaternion.copy(camera.quaternion);
      viewmodel.group.quaternion.copy(camera.quaternion);
      renderer.clearDepth();
      renderer.render(viewScene, viewCamera);
    }
    const speed = actors[povIndex].speed;
    lens.set({
      height, aspect: width / height, time,
      // Mira de CS2 sempre no centro; AWP e Scout sem luneta não têm mira, como no jogo.
      crosshair: inHand && !props.hideCrosshair && viewmodel.scope < 0.3 && !weaponFeel(m.units[povIndex].weapon).scope ? 1 : 0,
      spread: 4 + speed * 7 + viewmodel.punch.pitch * 260,
      scope: inHand ? THREE.MathUtils.smoothstep(viewmodel.scope, 0.6, 0.9) : 0,
      flash: firstPerson ? Math.min(1, flash * 1.6) : 0,
      smoke: firstPerson ? effects.smokeAt(camera.position) : 0,
      heartbeat: view === 'GOTV_FPS' ? THREE.MathUtils.clamp(props.heartbeatIntensity, 0, 1) : 0,
      hurt: firstPerson ? hurt : 0,
    });
    renderer.render(lens.scene, lens.camera);
    if (photo) {
      // No mesmo quadro: depois dele o navegador limpa o canvas e a foto sairia preta.
      const both = joinLayers();
      both?.draw();
      (both?.canvas ?? canvas).toBlob(photo, 'image/png');
      photo = null;
    }
    joined?.draw();
    syncLabels(aerialView && blend > 0.6, props.xray ?? false);

    if (clip && clipTime > clip.frames[clip.frames.length - 1].t + 1.1) props.onReplayEnd?.();
    if (!ready) {
      ready = true;
      void prepare();
    } else if (gate) {
      gate.programs = renderer.info.programs?.length ?? 0;
    } else if (released) void warmStickers(1);
    // Trocar o tamanho no meio de uma gravação cortaria o vídeo. Os quadros da tela de carregamento não contam.
    if (released && !recording && governor.frame(gap, performance.now() - began)) scaleDueAt ||= now;
  }

  /** Enquanto a tela de carregamento espera: quantos programas já existiam no último quadro. */
  let gate: { programs: number } | null = null;
  let warm: Warmup | null = null;
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  /** Compila as duas cenas (o escondido também, via `precompile`, que já sobe as texturas). */
  const compileAll = () => Promise.all([precompile(scene, camera), precompile(viewScene, viewCamera)]);

  /**
   * Antes do `onReady`, com teto de READY_CAP_MS: compila em paralelo tudo que está na cena (clarão, risco de
   * bala, furo e fumaça escondidos inclusive), espera céu, C4 e soldado, e espera os programas pararem de
   * nascer (textura de prop que chega tarde). Sem isto o shader nasce no meio da partida e a tela trava.
   */
  async function prepare() {
    const start = performance.now();
    const left = () => Math.max(0, READY_CAP_MS - (performance.now() - start));
    gate = { programs: renderer.info.programs?.length ?? 0 };
    // As fotos do mapa chegam depois do primeiro quadro; subir no meio do round travava até 200 ms.
    loading.push(env.photos.then((photos) => { if (!disposed) photos.forEach((t) => renderer.initTexture(t)); }));
    // Toda superfície de arma, na mão e no chão: a granada ou a faca que ainda não apareceu ligava um shader novo no meio do round.
    const plane = new THREE.PlaneGeometry();
    const racks = ([[scene, library], [viewScene, handLibrary]] as const).map(([root, shelf]) => {
      const rack = new THREE.Group();
      for (const m of shelf.surfaces()) rack.add(new THREE.Mesh(plane, m));
      root.add(rack);
      return rack;
    });
    const first = Promise.all([compileAll(), warmStickers(Infinity)]);
    racks.forEach((rack) => rack.removeFromParent());
    plane.dispose();
    await withCap(Promise.all([first, Promise.allSettled(loading)]), left());
    let seen = gate.programs;
    let since = performance.now();
    while (!disposed && left() > 0 && performance.now() - since < 250) {
      await sleep(50);
      if (gate.programs !== seen) {
        seen = gate.programs;
        since = performance.now();
      }
    }
    if (disposed) return;
    if (withEngine) {
      layerBooting = true;
      try {
        await startLayer();
      } catch (error) {
        console.warn('GOTV: a engine não subiu, a partida segue no renderizador atual.', error);
      } finally {
        layerBooting = false;
      }
      if (disposed) return;
    }
    await withCap(compileAll(), left());
    if (disposed) return;
    gate = null;
    released = true;
    onReady();
    warm = warmInSlices(warmItems());
  }

  /**
   * Depois do `onReady`, uma arma por fatia ociosa: desenha a geometria (fica no cache da biblioteca) e compila
   * o programa na cena do mapa (3ª pessoa) e na da mão (1ª pessoa, TR e CT, com o adesivo e a skin do jogador).
   * Sem isto a primeira Deagle ou granada de alguém trava a tela.
   */
  function warmItems(): WarmItem[] {
    const { weaponSticker, cosmetics } = getProps();
    const items: WarmItem[] = [];
    for (const id of WEAPON_MODEL_IDS) {
      items.push(() => renderer.compileAsync(library.create(id).group, camera, scene));
      for (const side of ['TR', 'CT'] as const) {
        items.push(() => renderer.compileAsync(handLibrary.create(id, { hands: side }).group, viewCamera, viewScene));
        if (weaponSticker || cosmetics) items.push(() => renderer.compileAsync(handLibrary.create(id, { hands: side, sticker: weaponSticker, cosmetics }).group, viewCamera, viewScene));
      }
    }
    return items;
  }

  frameId = requestAnimationFrame(render);

  const fileName = (extension: string) => {
    const m = getProps().match;
    return clipFileName(['rtm', mapId.slice(3), clip?.label ?? `round ${m.round}`, m.units[povIndex]?.nick ?? ''], extension);
  };

  const blips: RadarBlip[] = actors.map(() => ({ x: 0, y: 0, dx: 0, dy: 1, alive: false }));
  return {
    radar() {
      if (!shown) return null;
      actors.forEach((a, i) => {
        // Mesma projeção do piso em SURFACE_BODY: a cena tem 100 unidades de lado e o centro do radar na origem.
        const b = blips[i];
        b.x = 0.5 + a.at.x / 100;
        b.y = 0.5 + a.at.z / 100;
        b.dx = Math.sin(a.yaw);
        b.dy = Math.cos(a.yaw);
        b.alive = shown!.units[i]?.alive ?? false;
      });
      return blips;
    },
    clipSupport: () => clipSupport(canvas),
    async startClip() {
      if (recording) return 'video';
      if (clipSupport(canvas) === 'video') {
        joined = joinLayers();
        // As camadas só têm imagem dentro do quadro delas: gravar antes disso abriria o vídeo no preto.
        if (joined) await new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame));
        if (disposed) return null;
        recording ??= startRecording(joined?.canvas ?? canvas);
        return 'video';
      }
      const blob = await new Promise<Blob | null>((resolve) => { photo = resolve; });
      if (!blob) return null;
      downloadBlob(blob, fileName('png'));
      return 'photo';
    },
    async stopClip() {
      const active = recording;
      joined = null;
      if (!active) return;
      recording = null;
      const blob = await active.stop();
      // Parar antes do primeiro quadro devolve um arquivo vazio: não é clipe salvo.
      if (!blob.size) throw new Error('Nenhum quadro gravado.');
      downloadBlob(blob, fileName(blob.type.includes('mp4') ? 'mp4' : 'webm'));
    },
    dispose() {
      disposed = true;
      warm?.cancel();
      cancelAnimationFrame(frameId);
      observer.disconnect();
      recording?.cancel();
      photo?.(null);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('lostpointercapture', onPointerEnd);
      canvas.removeEventListener('wheel', onWheel);
      // Antes de forceContextLoss, que dispara o mesmo evento.
      canvas.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      layer?.dispose();
      outline?.dispose();
      wall.dispose();
      props.dispose();
      effects.dispose();
      viewmodel.dispose();
      lens.dispose();
      models.dispose();
      actorShadow.dispose();
      env.dispose();
      disposeTree(scene);
      disposeTree(viewScene);
      library.dispose();
      handLibrary.dispose();
      for (const s of Object.values(sideMaterials)) Object.values(s).forEach((material) => material.dispose());
      reflection.dispose();
      pmrem.dispose();
      radar.dispose();
      renderer.dispose();
      // Libera o contexto já, sem esperar o GC: o navegador limita quantos ficam vivos.
      renderer.forceContextLoss();
      canvas.remove();
      overlay.remove();
    },
  };
}
