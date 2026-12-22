// Cena da partida: junta ambiente, jogadores, arma na mão, efeitos, câmeras, replay e gravação.
// Sem React. O componente só entrega os dados a cada quadro por `getProps`.
import * as THREE from 'three';
import * as audio from '../../audio/soundEngine.ts';
import { findPlan, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import type { MapAssets } from '../../data/maps.ts';
import { VENUE_THEMES } from '../../data/tournaments.ts';
import type { HighlightClip, LiveMatchState, LiveUnit, MapId, MapMeta, ReplayFrame, WeaponId } from '../../types.ts';
import { defaultPov, killsBetween, newTracers, nextPov, sampleReplay } from './broadcast.ts';
import type { CameraView } from './broadcast.ts';
import { clipFileName, clipSupport, downloadBlob, startRecording } from './clipRecorder.ts';
import type { ClipSupport, Recording } from './clipRecorder.ts';
import {
  applyRendererSettings, CombatEffects, createMapEnvironment, createSkyDome, createSkyReflection, disposeTree, flashExposure, GraffitiWall, LensOverlay, MAP_SUN_DIRECTION, MAP_THEMES, parseMapMesh,
} from './cs2Effects.ts';
import type { MapGraffiti } from './cs2Effects.ts';
import { createMapProps } from './mapProps.ts';
import { NavPaths, sampleLight } from './navPaths.ts';
import type { LanePosition, MapBake, NavPoint } from './navPaths.ts';
import { EYE_HEIGHT_M, PlayerModels } from './players3d.ts';
import { loadSkyHdr } from './textures.ts';
import { GRENADE_MODEL, ViewmodelRig, weaponFeel, WeaponLibrary } from './weapons3d.ts';
import type { ViewmodelCosmetics, WeaponSticker } from './weapons3d.ts';

export interface SceneProps {
  match: LiveMatchState;
  onAdvance?: (dtSec: number, meta: MapMeta) => void;
  view: CameraView;
  /** null = a cena escolhe e troca sozinha. */
  povPlayerId: string | null;
  onPovChange?: (unitId: string) => void;
  /** Tiros do jogador da câmera desde a última recarga, a cada mudança. */
  onShots?: (fired: number) => void;
  grafites: readonly MapGraffiti[];
  weaponSticker: WeaponSticker | null;
  /** Luvas e faca do usuário. Só aparecem quando a câmera está num jogador dele. */
  cosmetics?: ViewmodelCosmetics | null;
  arenaAccentColor: string | null;
  heartbeatIntensity: number;
  replay: HighlightClip | null;
  onReplayEnd?: () => void;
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

const CSS_COLOR = { TR: '#E3B23C', CT: '#4C8DFF' } as const;
const COLOR = { TR: 0xe3b23c, CT: 0x4c8dff } as const;
const ADVANCE_INTERVAL = 1 / 15;
/** Salto maior que isto, em metros, é troca de round, não movimento. */
const TELEPORT_M = 9;
/** Unidades do Source por metro. */
const SOURCE_UNIT_M = 0.0254;
const FPS_FOV = 72;
const SCOPE_FOV = 20;
/** Campo de visão da arma na mão, como o viewmodel_fov 68 do CS2. */
const VIEWMODEL_FOV = 68;
/** Quem está mais perto que isto da câmera em 1ª pessoa some, para não tampar a lente. Em metros. */
const LENS_CLEAR_M = 1.25;
const ORBIT_FOV = 38;
const BLEND_SECONDS = 0.7;
/** Tempo olhando para o próprio corpo antes de a câmera passar para outro jogador. */
const DEATH_CAM_SECONDS = 1.4;
const KNIFE_SECONDS = 3.5;
const AIM_HOLD_SECONDS = 0.9;
const UP = new THREE.Vector3(0, 1, 0);
const LABEL_CSS = 'position:absolute;left:0;top:0;white-space:nowrap;padding:1px 6px;background:rgba(11,13,17,.86);'
  + "pointer-events:none;font:600 11px/16px 'Inter',Arial,sans-serif;font-variant-numeric:lining-nums tabular-nums;will-change:transform;";

const damp = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const angleDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Unidades de cena por metro. Cada mapa tem a sua escala. */
export function metreOf(meta: MapMeta): number {
  return 100 / (meta.radarTransform.scale * 1024) / SOURCE_UNIT_M;
}

/** A partida como ela era em um instante do clipe. Efeitos do round atual não entram no replay. */
export function replayMatch(m: LiveMatchState, clip: HighlightClip, frame: ReplayFrame): LiveMatchState {
  return {
    ...m, activeTracers: [], activeSmokes: [], activeMolotov: null, c4State: 'carried', c4Site: undefined, clutch: null,
    roundKills: clip.kills.filter((k) => k.t <= frame.t),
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
  label: HTMLSpanElement;
  /** Pés, na cena. */
  at: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  velocity: THREE.Vector3;
  placed: boolean;
  speed: number;
  yaw: number;
  pitch: number;
  /** Alvo de um tiro recente. */
  aim: { index: number; until: number } | null;
  lane: LanePosition | null;
}

interface PendingShot { at: number; shooter: number; target: number; last: boolean; weapon: WeaponId; end: THREE.Vector3; blocked: boolean }

export function createMatchScene(
  host: HTMLElement, { meta, buffer }: MapAssets, bake: MapBake, radar: THREE.Texture, mapId: MapId,
  getProps: () => SceneProps, onReady: () => void, onLost: () => void,
): MatchScene {
  const canvas = document.createElement('canvas');
  // O three r188 só roda em WebGL2: pedir o contexto antes evita uma exceção genérica lá dentro.
  const context = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!context) throw new WebGL2Unavailable('WebGL2 indisponível');
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  const quality = window.innerWidth < 760 || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'high';
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 2 : 1.5));
  renderer.autoClear = false;
  applyRendererSettings(renderer, mapId);
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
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
    metre, mapId, meta, geometry: parseMapMesh(buffer), bake, radar, quality, venueColor: venueTheme?.accent, bannerText: venueTheme?.eventTag,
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
  const props = createMapProps({
    mapId, mapPositions: env.mapMesh.geometry.getAttribute('position').array, nav: bake.nav, light: env.lightUniforms, metre,
    sites: { A: nav.node(positions.siteA), B: nav.node(positions.siteB) },
    spots: Object.keys(meta.landmarks).filter((name) => !/Spawn|^Bombsite/.test(name)).map((name) => nav.node(name)),
  });
  scene.add(props.group);

  const raycaster = new THREE.Raycaster();
  /** Primeira parede entre dois pontos. Mil vezes por quadro seria caro; é usado uma vez por disparo. */
  const wallBetween = (from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 | null => {
    const direction = to.clone().sub(from);
    raycaster.far = direction.length();
    raycaster.set(from, direction.normalize());
    return raycaster.intersectObject(env.mapMesh, false)[0]?.point ?? null;
  };

  const effects = new CombatEffects({ quality, metre, sun: env.sun.position.clone().sub(env.sun.target.position), ambient: new THREE.Color(theme.fog.color).lerp(new THREE.Color(0xffffff), 0.5) });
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
  const library = new WeaponLibrary();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene();
  skyScene.add(createSkyDome(mapId, 50));
  let reflection: THREE.WebGLRenderTarget = pmrem.fromScene(skyScene, 0.03, 1, 200);
  disposeTree(skyScene);
  // Metal sem reflexo fica preto. O material é o mesmo na mão e nas armas dos outros.
  for (const m of library.surfaces()) m.envMap = reflection.texture;
  const viewScene = new THREE.Scene();
  viewScene.environment = reflection.texture;
  const viewCamera = new THREE.PerspectiveCamera(VIEWMODEL_FOV, 1, 0.01, 10);
  const viewSun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
  viewSun.position.set(...MAP_SUN_DIRECTION[mapId]);
  const viewSky = new THREE.HemisphereLight(theme.ambient.sky, theme.ambient.ground, theme.ambient.intensity);
  const viewmodel = new ViewmodelRig(library);
  viewScene.add(viewSun, viewSky, viewmodel.group);
  // O mapa também reflete: o shader dele já apaga o reflexo onde a luz assada diz que não há céu.
  scene.environment = reflection.texture;
  scene.environmentIntensity = 0.25;
  let disposed = false;
  void loadSkyHdr().then((hdr) => {
    if (!hdr) return;
    if (!disposed) {
      const next = createSkyReflection(pmrem, hdr, MAP_SUN_DIRECTION[mapId]);
      for (const m of library.surfaces()) m.envMap = next.texture;
      scene.environment = viewScene.environment = next.texture;
      reflection.dispose();
      reflection = next;
      // Parte da luz do céu agora vem da foto: a semiesfera cede o mesmo tanto.
      scene.environmentIntensity = 0.42;
      env.hemisphere.intensity = theme.ambient.intensity * 0.72;
    }
    hdr.dispose();
  });
  const lens = new LensOverlay();

  // ── Marcadores da visão aérea ──
  const flat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({
    color, opacity, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  const flatDisc = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2);
  const markers = new THREE.Group();
  scene.add(markers);
  const labels: { el: HTMLSpanElement; anchor: THREE.Vector3; lift: number; shown: () => boolean }[] = [];
  const addLabel = (anchor: THREE.Vector3, lift: number, className: string, shown: () => boolean) => {
    const el = document.createElement('span');
    el.className = `v3-label ${className}`;
    el.style.cssText = LABEL_CSS;
    overlay.append(el);
    labels.push({ el, anchor, lift, shown });
    return el;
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
  const models = new PlayerModels(env.lightUniforms, library);
  const people = new THREE.Group();
  scene.add(people);
  const ringGeometry = flatDisc(new THREE.RingGeometry(1.2, 1.5, 32));
  // Deitado, o setor aponta para +Z, a frente do boneco.
  const coneGeometry = new THREE.CircleGeometry(5.4, 20, Math.PI / 2 - 0.42, 0.84).rotateX(Math.PI / 2);
  const shadowGeometry = flatDisc(new THREE.CircleGeometry(0.42, 20));
  const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0.34, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const sideMaterials = { TR: { ring: flat(COLOR.TR, 1), cone: flat(COLOR.TR, 0.26) }, CT: { ring: flat(COLOR.CT, 1), cone: flat(COLOR.CT, 0.26) } };
  const actors: Actor[] = getProps().match.units.map((_, i) => {
    const holder = new THREE.Group();
    const rig = models.create();
    const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    shadow.position.y = 0.03;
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
    return {
      holder, rig, marker, ring, cone, at, from: new THREE.Vector3(), to: new THREE.Vector3(), velocity: new THREE.Vector3(),
      placed: false, speed: 0, yaw: 0, pitch: 0, aim: null, lane: null,
      label: addLabel(at, 3, 'v3-label-unit', () => Boolean(shown?.units[i]?.alive)),
    };
  });
  const eyeOf = (i: number, height = EYE_HEIGHT_M) => actors[i].at.clone().setY(actors[i].at.y + height * metre);

  // ── C4 ──
  const bomb = new THREE.Group();
  const bombBody = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.24).translate(0, 0.07, 0), new THREE.MeshStandardMaterial({ color: 0x3a3326, roughness: 0.7 }));
  const bombLamp = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8).translate(0.09, 0.15, 0), new THREE.MeshBasicMaterial({ color: 0xff2a1f, toneMapped: false }));
  bomb.add(bombBody, bombLamp);
  bomb.scale.setScalar(metre * 1.3);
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
  let snapshotAge = 0;
  let snapshotSpan = ADVANCE_INTERVAL;
  let sinceSnapshot = 0;
  let shotsFired = 0;
  let shotsTold = 0;
  let quietFor = 0;
  let grenadeUntil = 0;
  let graffitiList: readonly MapGraffiti[] | null = null;
  let accent: string | null | undefined;
  let round = -1;
  const queue: PendingShot[] = [];
  const smokesDown = new Map<string, THREE.Vector3>();
  const smokesFlying = new Set<string>();
  let fireAt: string | null = null;
  let fireDown = false;

  /** Corta os efeitos e deixa todos aparecerem direto na posição nova. */
  function cut(): void {
    effects.reset();
    queue.length = 0;
    smokesDown.clear();
    smokesFlying.clear();
    fireAt = null;
    fireDown = false;
    flash = hurt = deadFor = shotsFired = grenadeUntil = 0;
    for (const a of actors) {
      a.placed = false;
      a.aim = null;
      a.lane = null;
    }
  }

  // ── Movimento ──
  /** Quem divide o mesmo corredor abre para os lados, sem sair do espaço livre. */
  function spread(i: number, p: NavPoint, out: THREE.Vector3): void {
    const r = Math.min(p.clearance * 0.6, 0.85 * metre);
    out.set(p.x + Math.cos(i * 2.4) * r, p.y, p.z + Math.sin(i * 2.4) * r);
  }

  function syncTargets(m: LiveMatchState, frame: ReplayFrame | null, dt: number): void {
    const fresh = frame !== null || m !== source;
    sinceSnapshot += dt;
    if (fresh) {
      // A partida anda em passos (15 por segundo aqui, outro ritmo online): interpola entre os dois últimos.
      snapshotSpan = frame ? 1e-3 : THREE.MathUtils.clamp(sinceSnapshot, 0.02, 1.1);
      snapshotAge = sinceSnapshot = 0;
    }
    snapshotAge += dt;
    const k = frame ? 1 : Math.min(1, snapshotAge / snapshotSpan);
    m.units.forEach((unit, i) => {
      const a = actors[i];
      if (!a) return;
      if (fresh && (unit.alive || !a.placed)) {
        a.from.copy(a.at);
        let p: NavPoint;
        const raw = frame?.units[i];
        if (raw) {
          a.lane = nav.locate(raw[0], raw[1], raw[2], a.lane);
          p = nav.at(a.lane.from, a.lane.to, a.lane.t);
        } else {
          p = nav.at(unit.originLandmark, unit.targetLandmark, unit.progress);
        }
        spread(i, p, a.to);
        if (!a.placed || a.from.distanceTo(a.to) > TELEPORT_M * metre) {
          a.from.copy(a.to);
          a.at.copy(a.to);
        }
      }
      const before = a.at.clone();
      a.at.lerpVectors(a.from, a.to, k);
      if (dt > 0) a.velocity.lerp(before.sub(a.at).multiplyScalar(-1 / dt), 1 - Math.exp(-dt * 12));
      // 5 m/s já é corrida.
      a.speed = a.placed && unit.alive ? Math.min(1, Math.hypot(a.velocity.x, a.velocity.z) / (5 * metre)) : 0;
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

  /** Ponto que o jogador olha: o alvo do tiro, o caminho adiante ou o corredor que ele segura. */
  function lookPoint(m: LiveMatchState, unit: LiveUnit, i: number): THREE.Vector3 | null {
    const a = actors[i];
    const eye = EYE_HEIGHT_M * metre;
    if (clip) {
      // No replay já se sabe quem vem: a mira chega antes do tiro.
      const next = clip.kills.find((k) => k.killerId === unit.id && k.t >= clipTime - 0.3 && k.t - clipTime < 0.8);
      const j = next ? m.units.findIndex((u) => u.id === next.victimId) : -1;
      if (actors[j]) return eyeOf(j, 1.35);
    }
    if (a.aim && a.aim.until > clock && actors[a.aim.index]) return eyeOf(a.aim.index, 1.35);
    if (clip ? a.speed > 0.15 : unit.progress < 1) {
      if (clip) return a.at.clone().add(a.velocity).setY(a.at.y + eye);
      const reach = 3.5 * metre;
      let p = nav.at(unit.originLandmark, unit.targetLandmark, unit.progress, reach);
      const left = nav.laneLength(unit.originLandmark, unit.targetLandmark) * (1 - unit.progress);
      if (left < reach && unit.route[0]) p = nav.at(unit.targetLandmark, unit.route[0], 0, reach - left);
      if (Math.hypot(p.x - a.at.x, p.z - a.at.z) < 0.6 * metre) return null;
      return new THREE.Vector3(p.x, p.y + eye, p.z);
    }
    const enemy = nearestEnemy(m, i);
    if (enemy < 0) return null;
    const node = clip ? (a.lane && (a.lane.t > 0.5 ? a.lane.to : a.lane.from)) : unit.targetLandmark;
    const p = nav.watchPoint(node ?? '', actors[enemy].at.x, actors[enemy].at.z);
    return new THREE.Vector3(p.x, p.y + eye, p.z);
  }

  function syncActors(m: LiveMatchState, dt: number, aerial: boolean, hidePov: boolean): void {
    // O olho do ator observado: a câmera ainda não andou neste quadro.
    const lens = hidePov && actors[povIndex] ? eyeOf(povIndex) : null;
    m.units.forEach((unit, i) => {
      const a = actors[i];
      if (!a) return;
      if (unit.alive) {
        const look = lookPoint(m, unit, i);
        const engaged = a.aim !== null && a.aim.until > clock;
        if (look) {
          const eye = eyeOf(i);
          const yaw = Math.atan2(look.x - eye.x, look.z - eye.z) + (engaged || unit.progress < 1 ? 0 : Math.sin(time * 0.55 + i * 2) * 0.14);
          const pitch = THREE.MathUtils.clamp(Math.atan2(look.y - eye.y, Math.hypot(look.x - eye.x, look.z - eye.z)), -0.6, 0.6);
          const rate = a.placed ? 1 - Math.exp(-dt * (engaged ? 20 : 6)) : 1;
          a.yaw += angleDelta(a.yaw, yaw) * rate;
          a.pitch += (pitch - a.pitch) * rate;
        }
      }
      a.placed = true;
      a.rig.setSide(unit.side);
      a.rig.setWeapon(unit.weapon);
      a.rig.update(dt, a.speed, a.pitch, unit.alive);
      a.holder.position.copy(a.at);
      a.holder.rotation.y = a.yaw;
      // De longe o boneco em escala real vira um ponto.
      a.holder.scale.setScalar(metre * (aerial ? 1.7 : 1));
      // Em 1ª pessoa o próprio corpo nunca aparece, e quem encosta na câmera também não.
      let clearOfLens = true;
      if (lens && i !== povIndex) {
        const d = Math.hypot(a.at.x - lens.x, a.at.z - lens.z) / metre;
        // Colado na lateral também some: dele só entraria um braço cortado na borda da tela.
        const off = Math.abs(angleDelta(actors[povIndex].yaw, Math.atan2(a.at.x - lens.x, a.at.z - lens.z)));
        clearOfLens = d >= LENS_CLEAR_M && !(d < LENS_CLEAR_M * 1.8 && off > 0.7);
      }
      a.holder.visible = !(hidePov && i === povIndex) && clearOfLens;
      a.marker.visible = unit.alive;
      a.marker.position.copy(a.at).setY(a.at.y + 0.2);
      a.marker.rotation.y = a.yaw;
      a.ring.material = sideMaterials[unit.side].ring;
      a.cone.material = sideMaterials[unit.side].cone;
      const text = `${unit.nick} ${Math.max(0, Math.round(unit.hp))}`;
      if (a.label.textContent !== text || a.label.dataset.side !== unit.side) {
        a.label.textContent = text;
        a.label.dataset.side = unit.side;
        a.label.style.color = CSS_COLOR[unit.side];
        a.label.style.borderBottom = `2px solid ${CSS_COLOR[unit.side]}`;
      }
    });
  }

  // ── Combate ──
  const farness = (p: THREE.Vector3) => Math.min(1, camera.position.distanceTo(p) / (60 * metre));

  function engage(shooter: number, target: number, weapon: WeaponId): void {
    if (!actors[shooter] || !actors[target]) return;
    actors[shooter].aim = { index: target, until: clock + AIM_HOLD_SECONDS };
    // Quem leva o tiro vira para quem atirou.
    actors[target].aim ??= { index: shooter, until: clock + AIM_HOLD_SECONDS };
    const { burst, cadence } = weaponFeel(weapon);
    const chest = eyeOf(target, 1.3);
    // A simulação decide o duelo por distância. Se há parede no meio, a bala para nela.
    const wallAt = wallBetween(eyeOf(shooter, 1.45), chest);
    for (let n = 0; n < burst; n++) {
      queue.push({ at: clock + 0.06 + n * cadence, shooter, target, last: n === burst - 1, weapon, end: wallAt ?? chest, blocked: wallAt !== null });
    }
  }

  function muzzleOf(i: number, own: boolean): THREE.Vector3 {
    const a = actors[i];
    const forward = new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    return eyeOf(i, own ? EYE_HEIGHT_M - 0.12 : 1.32).addScaledVector(forward, 0.9 * metre).addScaledVector(right, (own ? 0.12 : 0.05) * metre);
  }

  function fireQueue(firstPerson: boolean): void {
    for (let i = queue.length - 1; i >= 0; i--) {
      const s = queue[i];
      if (s.at > clock) continue;
      queue.splice(i, 1);
      const own = firstPerson && s.shooter === povIndex;
      const from = muzzleOf(s.shooter, own);
      const jitter = s.last ? 0 : 0.22 * metre;
      const end = s.end.clone().add(new THREE.Vector3((Math.random() - 0.5) * jitter, (Math.random() - 0.3) * jitter, (Math.random() - 0.5) * jitter));
      effects.shoot(from, end, { hit: s.last && !s.blocked, muzzle: !own });
      actors[s.shooter].rig.shoot();
      audio.playWeaponShot(s.weapon, own ? 0 : farness(from));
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
      if (u.alive && u.side === 'TR' && d < best) [thrower, best] = [i, d];
    });
    if (thrower < 0) return land();
    if (thrower === povIndex && getProps().view === 'GOTV_FPS') {
      viewmodel.equip(GRENADE_MODEL[kind], m.units[thrower].side);
      viewmodel.throwGrenade();
      grenadeUntil = clock + 0.75;
    }
    effects.toss(eyeOf(thrower), to, land);
  }

  function syncUtility(m: LiveMatchState, previous: LiveMatchState | null, instant: boolean): void {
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
      throwAt(m, at, 'smoke', () => {
        if (!smokesFlying.delete(name)) return;
        smokesDown.set(name, at);
        audio.playSmokePop(farness(at));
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
          if (!instant) audio.playMolotov(farness(ground(name)));
        };
        if (instant) land();
        else throwAt(m, ground(name), 'molotov', land);
      }
    }
    effects.setFire(fireAt && fireDown ? ground(fireAt) : null);

    if (instant || !previous) return;
    // A execução abre com a flash do plano.
    const flashName = previous.roundPhase === 'setup' && m.roundPhase === 'execute' ? findPlan(mapId, m.roundPlanId)?.flash : undefined;
    if (flashName && meta.landmarks[flashName]) {
      const at = ground(flashName, 1.6 * metre);
      throwAt(m, at, 'flash', () => {
        effects.flashbang(at);
        const eye = eyeOf(povIndex);
        const a = actors[povIndex];
        const forward = new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
        const seen = getProps().view === 'GOTV_FPS' && !wallBetween(eye, at) ? flashExposure(eye, forward, at, metre) : 0;
        flash = Math.max(flash, seen);
        audio.playFlashbang(seen);
      });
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
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const held = new Set<string>();
  let view: CameraView | null = null;
  let blend = 1;
  let ready = false;
  let bobStride = 0;
  let deathDrop = 0;
  let aerial: boolean | null = null;
  const [minX, , minZ] = meta.bounds.min;
  const [maxX, , maxZ] = meta.bounds.max;
  const [sizeX, sizeZ] = [maxX - minX, maxZ - minZ];

  function orbitGoal(m: LiveMatchState): { center: THREE.Vector3; distance: number } {
    if (view === 'BROADCAST') return { center: ground(siteName(m.c4Site ?? m.targetSite), 1.5), distance: Math.hypot(sizeX, sizeZ) * 0.36 };
    // Distância em que a caixa do mapa cabe na altura e na largura da tela.
    const half = Math.tan(THREE.MathUtils.degToRad(ORBIT_FOV / 2));
    const fitHeight = (sizeZ * 0.5 * Math.sin(1.08)) / half + sizeZ * 0.25;
    const fitWidth = (sizeX * 0.5) / (half * camera.aspect) + sizeZ * 0.25;
    return { center: new THREE.Vector3((minX + maxX) / 2, 4, (minZ + maxZ) / 2), distance: Math.max(fitHeight, fitWidth) * 1.04 };
  }

  function enterView(next: CameraView, m: LiveMatchState): void {
    blendFrom.position.copy(camera.position);
    blendFrom.quaternion.copy(camera.quaternion);
    blendFrom.fov = camera.fov;
    blend = ready && !calm ? 0 : 1;
    view = next;
    canvas.style.cursor = next === 'GOTV_FPS' ? 'default' : 'grab';
    if (next === 'FREE') {
      free.position.copy(camera.position);
      euler.setFromQuaternion(camera.quaternion);
      free.yaw = euler.y;
      free.pitch = euler.x;
    } else if (next !== 'GOTV_FPS') {
      orbit.yaw = next === 'BROADCAST' ? 1.05 : -0.16;
      orbit.pitch = next === 'BROADCAST' ? 0.85 : 1.08;
      orbit.zoom = 1;
      Object.assign(orbit, orbitGoal(m));
    }
  }

  function updateCamera(m: LiveMatchState, dt: number): void {
    const a = actors[povIndex];
    if (view === 'GOTV_FPS') {
      const alive = m.units[povIndex]?.alive;
      deathDrop = damp(deathDrop, alive ? 0 : 1, alive ? 30 : 5, dt);
      bobStride += dt * a.speed * 10.5;
      const bob = calm ? 0 : Math.abs(Math.sin(bobStride)) * 0.028 * a.speed;
      pose.position.copy(eyeOf(povIndex, EYE_HEIGHT_M - bob - deathDrop * 1.25));
      euler.set(a.pitch + viewmodel.punch.pitch, a.yaw + Math.PI + viewmodel.punch.yaw, deathDrop * 0.5);
      pose.quaternion.setFromEuler(euler);
      pose.fov = THREE.MathUtils.lerp(FPS_FOV, SCOPE_FOV, viewmodel.scope);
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
      const goal = orbitGoal(m);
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
    camera.near = view === 'GOTV_FPS' ? 0.06 : 0.4;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    env.sky.position.copy(camera.position);
    // O olho se adapta: num beco coberto a exposição sobe, no sol volta ao valor do mapa.
    const [sky] = sampleLight(bake.light, camera.position.x, camera.position.y, camera.position.z);
    // Pouca adaptação: mais que isso estoura a parede clara em branco puro.
    const exposure = theme.exposure * (view === 'GOTV_FPS' ? THREE.MathUtils.lerp(1.65, 1, THREE.MathUtils.smoothstep(sky, 0.1, 0.8)) : 1);
    renderer.toneMappingExposure = ready ? damp(renderer.toneMappingExposure, exposure, 2.5, dt) : exposure;
    const high = view === 'TACTICAL' || view === 'BROADCAST' || camera.position.y > meta.bounds.max[1] + 4;
    if (high !== aerial) env.setAerial(aerial = high);
  }

  // ── Ponto de vista ──
  function syncPov(m: LiveMatchState, dt: number): void {
    const wanted = getProps().povPlayerId ?? (ownPov ??= defaultPov(m));
    const found = m.units.findIndex((u) => u.id === wanted);
    const index = found < 0 ? 0 : found;
    if (index !== povIndex) {
      povIndex = index;
      deadFor = deathDrop = shotsFired = hurt = flash = grenadeUntil = 0;
      lastHp = m.units[index].hp;
    }
    const unit = m.units[povIndex];
    if (unit.hp < lastHp) hurt = Math.min(0.8, hurt + (lastHp - unit.hp) / 80);
    lastHp = unit.hp;
    deadFor = unit.alive ? 0 : deadFor + dt;
    if (deadFor < DEATH_CAM_SECONDS) return;
    const next = nextPov(m, unit.id);
    if (!next) return;
    ownPov = next;
    deadFor = 0;
    getProps().onPovChange?.(next);
  }

  function syncViewmodel(m: LiveMatchState, dt: number): void {
    const unit = m.units[povIndex];
    const a = actors[povIndex];
    const key = `${unit.id}|${m.round}|${clip?.id ?? ''}`;
    // Índices 0 a 4 são sempre o time do usuário, no replay também.
    const cosmetics = povIndex < 5 ? getProps().cosmetics : null;
    // Quem tem faca equipada começa o round com ela na mão, antes de sacar a arma.
    const showKnife = !!cosmetics?.knife && !clip && m.roundPhase === 'setup' && m.roundElapsedSec < KNIFE_SECONDS;
    if (clock >= grenadeUntil) viewmodel.equip(showKnife ? 'KNIFE' : unit.weapon, unit.side, getProps().weaponSticker, cosmetics);
    if (key !== equippedFor) {
      equippedFor = key;
      // Round novo, pente cheio.
      shotsFired = 0;
      // No começo do round há tempo de mostrar o sticker.
      if (m.roundPhase === 'setup' && !clip) viewmodel.inspect();
    }
    quietFor += dt;
    if (shotsFired !== shotsTold) getProps().onShots?.(shotsTold = shotsFired);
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
    viewmodel.update(dt, { speed: a.speed, yawRate: angleDelta(lastYaw, yaw) * rate, pitchRate: (a.pitch - lastPitch) * rate, aiming: holding && !viewmodel.inspectingNow });
    turn.yaw = yaw;
    turn.pitch = a.pitch;
    // A arma escurece quando o jogador entra num lugar coberto.
    const [sky] = sampleLight(bake.light, camera.position.x, camera.position.y, camera.position.z);
    // Desconta a exposição do beco, senão o metal escuro vira branco.
    const gain = 0.8 * (theme.exposure / renderer.toneMappingExposure) ** 0.85;
    viewSky.intensity = damp(viewSky.intensity, theme.ambient.intensity * (0.5 + 0.5 * sky) * gain, 5, dt);
    viewSun.intensity = damp(viewSun.intensity, theme.sun.intensity * THREE.MathUtils.smoothstep(sky, 0.3, 0.75) * 0.7 * gain, 5, dt);
    viewScene.environmentIntensity = (0.45 + 0.55 * sky) * gain;
    // envMap direto no material ignora environmentIntensity.
    for (const material of library.surfaces()) material.envMapIntensity = viewScene.environmentIntensity;
  }

  function syncLabels(on: boolean): void {
    overlay.style.display = on ? '' : 'none';
    if (!on) return;
    const taken: [number, number][] = [];
    const p = new THREE.Vector3();
    for (const { el, anchor, lift, shown: visible } of labels) {
      p.copy(anchor).setY(anchor.y + lift).project(camera);
      const x = ((p.x + 1) * width) / 2;
      let y = ((1 - p.y) * height) / 2;
      const inside = visible() && Math.abs(p.z) < 1 && x > 30 && x < width - 30 && y > 20 && y < height;
      el.style.display = inside ? '' : 'none';
      if (!inside) continue;
      while (taken.some(([u, v]) => Math.abs(x - u) < 78 && Math.abs(y - v) < 22)) y -= 23;
      taken.push([x, y]);
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    }
  }

  // ── Entrada ──
  const onPointerDown = (e: PointerEvent) => {
    if (view === 'GOTV_FPS') return;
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
  const onPointerEnd = () => { canvas.style.cursor = view === 'GOTV_FPS' ? 'default' : 'grab'; };
  const onWheel = (e: WheelEvent) => {
    if (view === 'GOTV_FPS') return;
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

  let width = 0;
  let height = 0;
  const resize = () => {
    width = host.clientWidth;
    height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = viewCamera.aspect = width / height;
    viewCamera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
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
      engage(shooter, target, k.weapon);
      if (shooter === povIndex) audio.playKillDink(k.headshot);
    }
    return { match, frame };
  }

  function render(now: number): void {
    frameId = requestAnimationFrame(render);
    // Aba em segundo plano não vira um salto na partida.
    const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    if (!width || !height) return;
    const props = getProps();
    // Durante a troca de mapa a cena antiga ainda pode receber um quadro.
    if (props.match.mapId !== mapId) return;

    if (props.replay !== clip) {
      clip = props.replay?.frames.length ? props.replay : null;
      clipTime = clip ? clip.frames[0].t : 0;
      cut();
      source = shown = null;
      if (props.replay && !clip) props.onReplayEnd?.();
    }
    const running = clip !== null || (!props.match.paused && !props.match.finished);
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
    const jumped = !previous || (!clip && m.round !== round);
    if (jumped && previous) cut();
    round = m.round;
    syncTargets(m, frame, step);
    if (!clip && m !== source) {
      const shots = jumped ? [] : newTracers(source?.activeTracers ?? [], m.activeTracers);
      for (const [a, b] of shots) if (m.units[a]) engage(a, b, m.units[a].weapon);
    }
    source = m;
    shown = m;
    syncPov(m, step);
    if (props.view !== view) enterView(props.view, m);
    const firstPerson = view === 'GOTV_FPS';
    const aerialView = view === 'TACTICAL' || view === 'BROADCAST';
    syncActors(m, step, aerialView, firstPerson);
    fireQueue(firstPerson);
    syncUtility(m, previous, jumped || clip !== null);
    syncBomb(m);

    if (props.grafites !== graffitiList) wall.sync(graffitiList = props.grafites);
    if (props.arenaAccentColor !== accent) env.arena.setAccent(accent = props.arenaAccentColor);
    markers.visible = aerialView;

    updateCamera(m, dt);
    syncViewmodel(m, step);
    env.update(step, time);
    effects.update(step, camera.position);
    hurt = damp(hurt, 0, 2.4, step);
    flash = Math.max(0, flash - step / 2.2);

    renderer.clear();
    renderer.render(scene, camera);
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
      crosshair: inHand && viewmodel.scope < 0.3 && !weaponFeel(m.units[povIndex].weapon).scope ? 1 : 0,
      spread: 4 + speed * 7 + viewmodel.punch.pitch * 260,
      scope: inHand ? THREE.MathUtils.smoothstep(viewmodel.scope, 0.6, 0.9) : 0,
      flash: firstPerson ? Math.min(1, flash * 1.6) : 0,
      smoke: firstPerson ? effects.smokeAt(camera.position) : 0,
      heartbeat: firstPerson ? THREE.MathUtils.clamp(props.heartbeatIntensity, 0, 1) : 0,
      hurt: firstPerson ? hurt : 0,
    });
    renderer.render(lens.scene, lens.camera);
    if (photo) {
      // No mesmo quadro: depois dele o navegador limpa o canvas e a foto sairia preta.
      canvas.toBlob(photo, 'image/png');
      photo = null;
    }
    syncLabels(aerialView && blend > 0.6);

    if (clip && clipTime > clip.frames[clip.frames.length - 1].t + 1.1) props.onReplayEnd?.();
    if (!ready) {
      ready = true;
      onReady();
    }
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
        recording = startRecording(canvas);
        return 'video';
      }
      const blob = await new Promise<Blob | null>((resolve) => { photo = resolve; });
      if (!blob) return null;
      downloadBlob(blob, fileName('png'));
      return 'photo';
    },
    async stopClip() {
      const active = recording;
      if (!active) return;
      recording = null;
      const blob = await active.stop();
      // Parar antes do primeiro quadro devolve um arquivo vazio: não é clipe salvo.
      if (!blob.size) throw new Error('Nenhum quadro gravado.');
      downloadBlob(blob, fileName(blob.type.includes('mp4') ? 'mp4' : 'webm'));
    },
    dispose() {
      disposed = true;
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
      wall.dispose();
      props.dispose();
      effects.dispose();
      viewmodel.dispose();
      lens.dispose();
      models.dispose();
      env.dispose();
      disposeTree(scene);
      disposeTree(viewScene);
      library.dispose();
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
