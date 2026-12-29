// Cena da partida: junta ambiente, jogadores, arma na mão, efeitos, câmeras, replay e gravação.
// Sem React. O componente só entrega os dados a cada quadro por `getProps`.
import * as THREE from 'three';
import * as audio from '../../audio/soundEngine.ts';
import { findPlan, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { getPlanSite, tickLiveMatch } from '../liveMatch.ts';
import type { MapAssets } from '../../data/maps.ts';
import { utilityTimeline } from '../../data/proTactics.ts';
import { VENUE_THEMES } from '../../data/tournaments.ts';
import type { HighlightClip, LiveMatchState, MapId, MapMeta, ReplayFrame, WeaponId } from '../../types.ts';
import type { DemoEvent } from '../cs/demo.ts';
import { CHEST, GUNS, HEAD } from '../cs/guns.ts';
import { EnginePlayback } from '../cs/playback.ts';
import { canWatch, defaultPov, killsBetween, nextPov, REPLAY_TAIL_SECONDS, sampleReplay } from './broadcast.ts';
import type { CameraView } from './broadcast.ts';
import { holdHits, releaseHit, shotsBetween } from './heldHits.ts';
import type { HeldHit } from './heldHits.ts';
import { findHeroSpot, HERO_FOV, HERO_TOP_M, heroFrame, heroPose, inFront } from './heroShot.ts';
import type { HeroFrame, HeroSpot } from './heroShot.ts';
import { BroadcastDirector } from './broadcastDirector.ts';
import { radarCloud } from './radarCloud.ts';
import type { RadarCloud } from './radarCloud.ts';
import type { DirectorSnapshot, Spotlight } from './broadcastDirector.ts';
import { BodyHits } from './fx/bodyHit.ts';
import { clipFileName, clipSupport, downloadBlob, startRecording } from './clipRecorder.ts';
import type { ClipSupport, Recording } from './clipRecorder.ts';
import { applyRendererSettings, CombatEffects, createSkyDome, createSkyReflection, disposeTree, flashExposure, GraffitiWall, LensOverlay, MAP_SUN_DIRECTION, MAP_THEMES } from './cs2Effects.ts';
import type { EffectsOptions, MapGraffiti } from './cs2Effects.ts';
import { FieldEffects } from './fx/effects.ts';
import type { MatchEffects } from './fx/effects.ts';
import { drawnSurfaces, mapEnvironmentSteps } from './environment.ts';
import type { EnvironmentOptions, Quality } from './environment.ts';
import { letGo, offThread } from '../offThread.ts';
import '../offThread.hire.ts';
import { hasHandMesh, keepHandMesh } from './arsenal/hand.ts';
import { openGeometry } from './packed.ts';
import { createContactShadowMaterial, mapPropsSteps, NO_PROPS } from './mapProps.ts';
import { NavPaths, sampleLight } from './navPaths.ts';
import type { MapBake } from './navPaths.ts';
import { loadOpenModel } from './openModels.ts';
import { openCall } from '../calls.ts';
import { angleDelta } from './angles.ts';
import { CameraBody, deathRoll } from './cameraBody.ts';
import { CROUCH_DROP_M, RUN_SPEED, SquadMotion, WALK_SPEED } from './playerMotion.ts';
import { EYE_HEIGHT_M, PlayerModels } from './players3d.ts';
import type { MatchClubs } from './clubKit.ts';
import { giFits } from './gi.ts';
import { frailGpu, noteFps, readGpu } from './device.ts';
import { PostPipeline } from './post.ts';
import { loadStep, photosArrived } from '../matchLoad.ts';
import { inSpotlight, rateAt, roundSeconds } from '../climax.ts';
import type { Climax } from '../climax.ts';
import { Rehearsal } from './rehearsal.ts';
import type { Surroundings } from './players3d.ts';
import { THROW_WINDUP } from './soldier/pose.ts';
import { basePixelRatio, ResolutionGovernor } from './resolution.ts';
import { bodyOf, eyeClearance, FloorSurface, pathClear, resolvePlayerCollision, SolidIndex, TIGHT_RADIUS_M } from './solids.ts';
import { DEFAULT_SKY } from './mapThemes.ts';
import { loadSkyHdr } from './textures.ts';
import { ActorShadowPass } from './playerShadow.ts';
import { GRENADE_MODEL, THROW_LEAD, ViewmodelRig, WEAPON_MODEL_IDS, weaponFeel, WeaponLibrary } from './weapons3d.ts';
import { createPace, warmInSlices, withCap } from './warmup.ts';
import type { WarmItem, Warmup } from './warmup.ts';
import type { ViewmodelCosmetics, WeaponModelId, WeaponSticker } from './weapons3d.ts';
import { stickerKey } from './stickers.ts';

export interface SceneProps {
  match: LiveMatchState;
  /** Outra tela cobre a partida, a simulação corrida ou a cartela final: fica o último quadro, e a máquina é dela. */
  resting?: boolean;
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
  /** Os dois clubes, para a cor e o escudo no uniforme. */
  clubs?: MatchClubs | null;
  arenaAccentColor: string | null;
  heartbeatIntensity: number;
  /** O mini-game tem a mira dele: a da cena sai. */
  hideCrosshair?: boolean;
  replay: HighlightClip | null;
  onReplayEnd?: () => void;
  /** O lance que decide este round, quando a tela vai vê-lo: a câmera chega antes e o tempo desacelera nele. */
  climax?: Climax | null;
  /** O lance aconteceu na tela. A partida só conta dele até três décimos depois, e em câmera lenta isso se ouve. */
  onClimax?: () => void;
  /** Silhueta dos jogadores através da parede. */
  xray?: boolean;
  /** O X-Ray mostra também os adversários. Sem isto, só o próprio time. */
  xrayRivals?: boolean;
  /** Foto do jogador para o cartão ao lado do boneco. Sem foto, entra a inicial. */
  photoOf?: (nick: string) => string | undefined;
  /** Ordem da última chamada, por índice do jogador, para o cartão dele. */
  tagOf?: (index: number) => { tone: string; text: string } | undefined;
  /** A foto não abriu: quem manda as fotos tenta a próxima. */
  onPhotoError?: (url: string) => void;
  /** A cada corte do observador automático, com `view` em BROADCAST. */
  onDirectorChange?: (snapshot: DirectorSnapshot) => void;
  /** Uma vez por cena: a máquina não acompanha nem com a resolução no chão. */
  onDrowning?: () => void;
  /** Medido atrás da tela de carregamento: a placa não dá conta desta qualidade. Quem recebe monta outra cena; esta para aqui. */
  onHeavy?: () => void;
}

/** Um jogador no radar, 0..1 da imagem do mapa. `dx`/`dy` é a direção do olhar. */
export interface RadarBlip {
  x: number; y: number; dx: number; dy: number; alive: boolean;
  /** 1 à vista. Contra gente, cai a 0 em poucos segundos depois que o rival some, no lugar em que ele foi visto. */
  seen: number;
}

/** O que a tela pede à cena: radar e gravação. */
export interface ViewportHandle {
  /** Os dez jogadores como a cena os desenha neste quadro, no replay também. null antes do primeiro quadro. */
  radar: () => readonly RadarBlip[] | null;
  /** null quando só se sabe perto de que lugar a granada caiu. */
  clouds: () => readonly RadarCloud[] | null;
  /** Por onde se anda de um lugar a outro. Vazio enquanto o mapa não carregou. */
  way: (from: string, to: string) => readonly (readonly [number, number])[];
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
/** Espera máxima por um corte de câmera antes de trocar a resolução. */
const SCALE_DEFER_MS = 2500;
/** Unidades do Source por metro. */
const SOURCE_UNIT_M = 0.0254;
/** Quem jogou a flash já virou o rosto. */
const OWN_FLASH = 0.35;
const FPS_FOV = 72;
/** Teto da espera da tela de carregamento pelo que ainda está baixando (céu, fotos, C4 e soldado). */
const READY_CAP_MS = 2000;
const SCOPE_FOV = 20;
/** Campo de visão da arma na mão, como o viewmodel_fov 68 do CS2. */
const VIEWMODEL_FOV = 68;
/** Quem está mais perto que isto da câmera em 1ª pessoa some, para não tampar a lente. Em metros. */
const LENS_CLEAR_M = 1.25;
const ORBIT_FOV = 38;
const BLEND_SECONDS = 0.7;
/** O bastante para um corpo cair e assentar. */
const FALLEN_SECONDS = 2.5;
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
/** Com o futuro já jogado, quanto antes do primeiro tiro a câmera procura quem vai trocar. */
const DUEL_AHEAD_SECONDS = 2.8;
/** Quanto o corpo pode girar para cair no sentido da bala. Mais que isso ele rodaria no próprio eixo. */
const FALL_TURN = 1.1;
/** Folga da lente até qualquer sólido, em metros. */
const LENS_RADIUS_M = 0.2;
const UP = new THREE.Vector3(0, 1, 0);
/** Piso de pedra; nos outros o passo soa em concreto. */
const STONE_MAPS: ReadonlySet<MapId> = new Set<MapId>(['de_mirage', 'de_inferno', 'de_dust2', 'de_ancient', 'de_anubis']);
/** Com esta folga a granada que vai abrir já mede paredes e piso em volta. */
const CLOUD_LEAD = 2.5;
/** Contra gente, nuvem que o time achou depois de aberta: passou disto, ela só aparece no lugar. */
const LATE_POP_SEC = 0.5;
/** De quantos em quantos quadros se confere se há parede entre a câmera e um adversário. */
const SIGHT_FRAMES = 5;
/** Tamanho do cartão do jogador em px, igual ao do CSS (`.v3-label-unit`). */
const CARD = { width: 120, height: 36 };
/** No celular o cartão perde a foto, na mesma condição de tela do gotv.css. */
const SMALL_CARD = { width: 78, height: 22 };
/** Salto de relógio que nenhum passo normal dá, nem em 4x nem com a internet ruim. */
const SKIP_SECONDS = 2.5;
/** Quanto o campo de visão fecha no auge da câmera lenta. */
const CLOSE_IN = 0.2;
/** Segundos de tela que a cena ainda anda depois do fim do mapa: o último corpo termina de cair. */
const OUTRO_SECONDS = 3;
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
      return { ...u, side: clip.unitSides[i] ?? u.side, hp, alive: hp > 0, weapon: clip.demo?.guns[i] ?? clip.kills.find((k) => k.killerId === u.id)?.weapon ?? u.weapon };
    }),
  };
}

interface Actor {
  holder: THREE.Group;
  rig: ReturnType<PlayerModels['create']>;
  marker: THREE.Group;
  ring: THREE.Mesh;
  cone: THREE.Mesh;
  card: (unit: { nick: string; side: 'TR' | 'CT'; hp: number }, tag?: { tone: string; text: string }) => void;
  /** Pés, na cena. */
  at: THREE.Vector3;
  /** 0 parado, 1 correndo. */
  speed: number;
  /** Metros por segundo. */
  pace: number;
  /** O que tem na mão. */
  model: WeaponModelId;
  /** Mirando em alguém: não larga a arma para mexer na bomba. */
  aiming: boolean;
  /** Mãos na bomba, segundo a engine. */
  busy: boolean;
  scoped: boolean;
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

/** O que a cena recebe pronto. */
export interface SceneParts { bake: MapBake; quality: Quality; made: NonNullable<EnvironmentOptions['made']> }

/** A parte pesada da montagem, nos workers: mapa vestido e iluminado, terreno, texturas desenhadas e a mão. */
export async function makeSceneParts(mapId: MapId, { meta, buffer }: MapAssets, bake: MapBake, quality: Quality): Promise<SceneParts> {
  // Malha trocada sem assar a luz de novo: melhor a luz antiga que uma sombra no lugar errado.
  if (bake.gi && !giFits(bake.gi, buffer)) {
    console.warn(`Luz assada de ${mapId} é de outra malha: rode scripts/bake-light.mjs`);
    bake = { ...bake, gi: null };
  }
  const { shape = null, light, nav, gi, dress } = bake;
  const [map, drawn, hand] = await Promise.all([
    offThread('map', {
      mapId, mesh: buffer, bounds: meta.bounds, shape, light, nav, metre: metreOf(meta), quality,
      gi: gi ? { of: gi.data.of, frame: gi.data.frame, atlas: gi.data.atlas } : null, floor: gi && dress?.ground || null,
    }),
    Promise.all(drawnSurfaces(mapId, quality).map(([kind, size, seed]) => offThread('surface', kind, size, seed))),
    hasHandMesh() ? null : offThread('hand'),
  ]);
  if (hand) keepHandMesh({ geometry: openGeometry(hand.geometry), inverse: hand.inverse.map((m) => new THREE.Matrix4().fromArray(m)) });
  return { bake, quality, made: { ...map, drawn } };
}

export async function createMatchScene(
  host: HTMLElement, { meta }: MapAssets, { bake, quality, made }: SceneParts, radar: THREE.Texture, mapId: MapId,
  getProps: () => SceneProps, onReady: () => void, onLost: () => void, visual: THREE.Object3D | null = null, careful = false,
): Promise<MatchScene> {
  // A entrada dos times anda enquanto isto monta: cada fatia cabe num quadro.
  const pace = createPace();
  // A barra da tela de carregamento: aqui a etapa é a luz.
  const lit = (part: number) => loadStep('light', part);
  const canvas = document.createElement('canvas');
  // Em qualidade alta a cena é alisada no alvo dela (post.ts): multiamostrar o canvas também só gasta banda.
  const direct = quality === 'low', antialias = direct && !frailGpu(readGpu());
  // O three r188 só roda em WebGL2: pedir o contexto antes evita uma exceção genérica lá dentro.
  const context = canvas.getContext('webgl2', { antialias, alpha: false, stencil: direct, powerPreference: 'high-performance' });
  if (!context) throw new WebGL2Unavailable('WebGL2 indisponível');
  const gl: WebGL2RenderingContext = context;
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias });
  // Em produção, ler o log do programa no primeiro uso força o quadro a esperar a compilação. O erro de shader aparece no dev.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = window.matchMedia('(max-width: 700px), (max-height: 480px)');
  const governor = new ResolutionGovernor();
  let drowned = false;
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
  await pace();
  lit(0.05);
  let disposed = false;
  const rehearsal = new Rehearsal(renderer, pace, () => !disposed, careful);
  const env = await pace.run(mapEnvironmentSteps({
    metre, mapId, meta, geometry: openGeometry(made.mesh), bake, visual, radar, quality, venueColor: venueTheme?.accent, bannerText: venueTheme?.eventTag,
    // Com o visual texturizado o terreno é outro: aí a conta é refeita aqui.
    made: visual ? undefined : made,
    upload: async (photos) => { for (const texture of photos) await rehearsal.uploadLayers(texture); },
  }));
  scene.add(env.group);
  scene.fog = env.fog;
  const post = new PostPipeline(renderer, {
    quality, metre, sun: env.sun, light: env.lightUniforms, haze: theme.fog.color, dust: theme.dust ?? 0.006, floor: meta.bounds.min[1],
  });
  env.lightUniforms.uHdr.value = post.enabled ? 1 : 0;
  /** Compila para o alvo em que a cena é desenhada. */
  const compile = (root: THREE.Object3D, lens: THREE.Camera, into?: THREE.Scene) => post.through(() => renderer.compileAsync(root, lens, into));
  const nav = new NavPaths(meta, bake.nav);
  const ground = (name: string, lift = 0) => {
    const p = nav.node(name);
    return new THREE.Vector3(p.x, p.y + lift, p.z);
  };
  const positions = MAP_UNIT_POSITIONS[mapId];
  const siteName = (site: 'A' | 'B') => (site === 'A' ? positions.siteA : positions.siteB);
  // Caixas, letras dos bombsites e objetos do mapa. Antes do primeiro quadro: a sombra é desenhada uma vez só.
  // O visual texturizado já traz os objetos dele.
  const props = visual ? NO_PROPS : await pace.run(mapPropsSteps({
    mapId, mapPositions: env.mapMesh.geometry.getAttribute('position').array, nav: bake.nav, light: env.lightUniforms, metre,
    sites: { A: nav.node(positions.siteA), B: nav.node(positions.siteB) },
    spots: Object.keys(meta.landmarks).filter((name) => !/Spawn|^Bombsite/.test(name)).map((name) => nav.node(name)),
    dressed: !!(bake.gi && bake.dress),
    // A sombra do mapa é desenhada uma vez só: um modelo que chega depois pede outra.
    onChange: () => { renderer.shadowMap.needsUpdate = true; },
  }));
  scene.add(props.group);
  await pace();
  lit(0.15);
  // Paredes do mapa mais os objetos da cena: ninguém atravessa nenhum dos dois, nem a câmera.
  const solids = new SolidIndex([...(bake.solids?.boxes ?? []), ...props.solids], 2, new FloorSurface(env.mapMesh.geometry.getAttribute('position').array, props.solids));

  await pace();

  const { mapRay } = env;
  /** Primeira parede entre dois pontos. */
  const wallBetween = (from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3 | null => {
    const t = mapRay.hit(from, to);
    return t === null ? null : new THREE.Vector3().lerpVectors(from, to, t);
  };

  const looks: EffectsOptions & { metre: number } = { quality, metre, sun: env.sun.position.clone().sub(env.sun.target.position), ambient: new THREE.Color(theme.fog.color).lerp(new THREE.Color(0xffffff), 0.5), dust: STONE_MAPS.has(mapId) ? undefined : 0x9a9c9e };
  // Com o pós ligado, fumaça e fogo têm volume (fx/). Sem ele fica a versão simples.
  const effects: MatchEffects = post.enabled
    ? new FieldEffects(renderer, post, { ...looks, mapId, sunLight: env.sun, light: env.lightUniforms, fog: env.fog, world: meta.stage?.world ?? null, ray: mapRay, skin: env.mapMesh.geometry.getAttribute('aSkin').array, dressing: env.group.getObjectByName('dressing'), floor: solids.floor })
    : new CombatEffects(looks);
  scene.add(effects.group);
  // Sangue, faísca e fibra de quem leva o tiro.
  const wounds = new BodyHits({
    light: env.lightUniforms, sun: env.sun, sky: new THREE.Color(theme.ambient.sky).multiplyScalar(theme.ambient.intensity / Math.PI), metre, quality,
    surface: (from, to) => {
      const at = wallBetween(from, to);
      return at && { at, normal: new THREE.Vector3().copy(mapRay.normalTo(from) as THREE.Vector3) };
    },
  });
  scene.add(wounds.group);
  const wall = new GraffitiWall(mapId, env.lightUniforms, metre, (mesh, g) => {
    // O save guarda um ponto aproximado: encosta a tinta na superfície de verdade.
    const normal = Math.hypot(g.normalX, g.normalZ) < 0.01 ? UP.clone() : new THREE.Vector3(g.normalX, 0, g.normalZ).normalize();
    const start = new THREE.Vector3(g.x, g.y, g.z).addScaledVector(normal, metre);
    const hit = wallBetween(start, start.clone().addScaledVector(normal, -4 * metre));
    if (hit) mesh.position.copy(hit).addScaledVector(normal, 0.02);
  });
  scene.add(wall.group);
  await pace();
  lit(0.25);

  // ── Arma na mão, em cena própria para nunca atravessar a parede ──
  // Duas bibliotecas: a da mão e a das armas dos outros. Um material só nas duas cenas trocava de programa duas vezes por
  // quadro (uma tem neblina e luz de estúdio, a outra não) e o three refazia os parâmetros do shader de cada um a cada troca.
  const library = new WeaponLibrary();
  const handLibrary = new WeaponLibrary();
  const weaponSurfaces = () => [...library.surfaces(), ...handLibrary.surfaces()];
  effects.arm?.((kind) => library.create(GRENADE_MODEL[kind]).group);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const viewScene = new THREE.Scene();
  const viewCamera = new THREE.PerspectiveCamera(VIEWMODEL_FOV, 1, 0.01, 10);
  const viewSun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
  viewSun.position.set(...MAP_SUN_DIRECTION[mapId]);
  const viewSky = new THREE.HemisphereLight(theme.ambient.sky, theme.ambient.ground, theme.ambient.intensity);
  const viewmodel = new ViewmodelRig(handLibrary);
  // Luz de estúdio presa à câmera: o recheio abre o lado escuro e a contraluz desenha a borda, para onde quer que ele olhe.
  const viewFill = new THREE.DirectionalLight(0xfff1dc, 2.6);
  const viewRim = new THREE.DirectionalLight(0xe4ebf5, 2.2);
  viewScene.add(viewSun, viewSky, viewFill, viewRim, viewmodel.group);
  // O mapa também reflete: o shader dele já apaga o reflexo onde a luz assada diz que não há céu.
  scene.environmentIntensity = 0.25;
  let reflection: THREE.WebGLRenderTarget | null = null;
  const wearReflection = ({ texture }: THREE.WebGLRenderTarget) => {
    for (const m of weaponSurfaces()) m.envMap = texture;
    scene.environment = viewScene.environment = texture;
  };
  /** Reflexo do céu desenhado, só se a foto do céu não vier a tempo: metal sem reflexo fica preto. */
  const drawnReflection = () => {
    const skyScene = new THREE.Scene();
    skyScene.add(createSkyDome(mapId, 50));
    const target = pmrem.fromScene(skyScene, 0.03, 1, 200);
    disposeTree(skyScene);
    return target;
  };
  const skyPhoto = theme.skyPhoto ?? DEFAULT_SKY;
  /** Carregamentos que mudam shader: a tela de carregamento espera por eles (com teto). */
  const loading: Promise<unknown>[] = [];
  /** Depois do `onReady`: o que chega tarde compila em paralelo antes de aparecer. */
  let released = false;
  loading.push(loadSkyHdr(skyPhoto.hdr).then(async (hdr) => {
    if (!hdr) return;
    await pace(true);
    await rehearsal.still();
    if (!disposed) {
      const next = createSkyReflection(pmrem, hdr, MAP_SUN_DIRECTION[mapId], skyPhoto.sunYaw, theme.skyPhoto ? theme.ambient.ground : null);
      if (released && reflection) {
        // O reflexo novo muda o programa de todo metal: compila com ele e volta ao velho até ficar pronto.
        wearReflection(next);
        const compiled = Promise.all([compile(scene, camera), compile(viewScene, viewCamera)]);
        wearReflection(reflection);
        await withCap(compiled, 4000);
      }
      if (disposed) {
        next.dispose();
      } else {
        wearReflection(next);
        reflection?.dispose();
        reflection = next;
        // Parte da luz do céu agora vem da foto: a semiesfera cede o mesmo tanto.
        scene.environmentIntensity = 0.42;
        env.hemisphere.intensity = theme.ambient.intensity * 0.72;
      }
    }
    hdr.dispose();
  }));
  await pace();
  const lens = new LensOverlay();

  // ── Marcadores da visão aérea ──
  const flat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({
    color, opacity, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  const flatDisc = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2);
  const markers = new THREE.Group();
  // Cor de interface: entra por cima da imagem pronta, sem passar pela curva da câmera.
  const markerScene = new THREE.Scene();
  markerScene.add(markers);
  const labels: { el: HTMLSpanElement; anchor: THREE.Vector3; lift: number; player: boolean; shown: () => boolean; /** Um adversário ao vivo: o cartão só vale com ele à vista da câmera. */ rival: boolean; clear: boolean; due: number }[] = [];
  const addLabel = (anchor: THREE.Vector3, lift: number, className: string, shown: () => boolean, rival = false) => {
    const el = document.createElement('span');
    el.className = `v3-label ${className}`;
    // O cartão do jogador é desenhado no CSS da transmissão; aqui fica só a posição.
    el.style.cssText = className === 'v3-label-unit' ? 'position:absolute;left:0;top:0;pointer-events:none;will-change:transform;' : LABEL_CSS;
    overlay.append(el);
    labels.push({ el, anchor, lift, player: className === 'v3-label-unit', shown, rival, clear: false, due: labels.length % SIGHT_FRAMES });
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
    const order = document.createElement('i');
    order.className = 'v3-order';
    el.append(face, text, order);
    let told = '';
    return (unit: { nick: string; side: 'TR' | 'CT'; hp: number }, tag?: { tone: string; text: string }) => {
      const hp = Math.max(0, Math.round(unit.hp));
      const url = getProps().photoOf?.(unit.nick) ?? '';
      const now = `${unit.nick}|${unit.side}|${hp}|${url}|${tag?.text}`;
      if (now === told) return;
      told = now;
      order.textContent = tag?.text ?? '';
      order.dataset.tone = tag?.tone ?? '';
      el.dataset.side = unit.side;
      nick.textContent = unit.nick;
      life.textContent = String(hp);
      bar.style.setProperty('--hp', String(Math.min(1, hp / 100)));
      bar.dataset.low = String(hp <= 25);
      if (face.dataset.url === url && face.dataset.nick === unit.nick) return;
      face.dataset.url = url;
      face.dataset.nick = unit.nick;
      // Vazio, o CSS põe a silhueta.
      face.replaceChildren();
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
  await pace();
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
  // O pé acompanha a rampa; o corpo caído assenta no piso e para na parede.
  const around: Surroundings = {
    floor: (x, y, z) => solids.floor?.heightAt(x, z, y - 2.6 * metre, y + 0.42 * metre) ?? null,
    room: (x, y, z, dx, dz, far) => {
      let free = 0;
      for (let d = far / 6; d < far * 1.01; d += far / 6) {
        if (!pathClear({ x, y, z }, { x: x + dx * d, y, z: z + dz * d }, solids, slim)) break;
        free = d;
      }
      return free;
    },
  };
  /** Força da bala que derrubou cada um. 1 é um rifle. */
  const blows = new Map<number, number>();
  /** Instante do registro em que os corpos foram desenhados por último. */
  let posedAt = 0;
  /** A cena acabou de abrir ou de saltar no tempo: quem já tinha caído aparece no chão. */
  let arriving = true;
  /** Relógio do registro quando os efeitos andaram pela última vez. */
  let effectsAt = 0;
  const actors: Actor[] = getProps().match.units.map((_, i) => {
    const holder = new THREE.Group();
    const rig = models.create();
    rig.setSurroundings(around);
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
    const label = addLabel(at, 3, 'v3-label-unit', () => Boolean(shown?.units[i]?.alive && !shown.units[i].unseen), i >= 5);
    return {
      holder, rig, marker, ring, cone, at, speed: 0, pace: 0, model: 'KNIFE', aiming: false, busy: false, scoped: false, yaw: 0, pitch: 0, walked: 0, crouch: 0, strafe: 0, move: 0, footY: 0, alive: true, offscreen: false, owed: 0,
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
    if (released) await withCap(compile(body, camera, scene), 4000);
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
  /** Para onde a chamada manda cada um: um aro no chão do posto, até ele chegar. */
  const goalGeometry = flatDisc(new THREE.RingGeometry(0.72, 1, 32));
  const goalMaterials = { TR: flat(COLOR.TR, 0.85), CT: flat(COLOR.CT, 0.85) };
  const goals = Array.from({ length: 5 }, () => {
    const mesh = new THREE.Mesh(goalGeometry, goalMaterials.TR);
    mesh.visible = false;
    mesh.renderOrder = 7;
    markers.add(mesh);
    return mesh;
  });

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
  /** Enquadramento do retrato da decisão, escolhido uma vez por jogador. null = escolher no próximo quadro. */
  let hero: (HeroSpot & { of: number; since: number; frame: HeroFrame }) | null = null;
  /** Quadro de corte seco: nada herda balanço, exposição ou saque do plano anterior. */
  let justCut = false;
  const queue: PendingShot[] = [];
  /** Danos que a simulação já contou e a tela ainda não: a bala está no cano ou no ar. */
  let flying: HeldHit[] = [];
  /** Quem caiu e se foi na cabeça. */
  const fatal = new Map<string, boolean>();
  /** Para onde a bala que matou empurrou cada um, em radianos do mundo. Só a engine sabe. */
  const pushed = new Map<number, number>();
  // Quando a partida vem da engine, o registro do round já traz corpo, mira, bala e granada com hora exata: a cena só desenha.
  const playback = new EnginePlayback(actors.length, metre);
  /** O quadro anterior saiu do registro. */
  let onTape = false;
  /** Última granada do jogador da câmera que já saiu da mão dele na tela. */
  let thrownId = -1;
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
    wounds.reset();
    queue.length = throws.length = 0;
    flying = [];
    fatal.clear();
    pushed.clear();
    thrownId = -1;
    getProps().onImpact?.(null, 0);
    lastThrow.fill(-9);
    arriving = true;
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
      const { motion, yaw, pitch, crouch, strafeRate, knife, aim } = squad.actors[i];
      const moved = Math.hypot(motion.at.x - a.at.x, motion.at.z - a.at.z);
      if (moved > 0.004 * metre) a.move = angleDelta(yaw.value, Math.atan2(motion.at.x - a.at.x, motion.at.z - a.at.z));
      a.at.set(motion.at.x, motion.at.y, motion.at.z);
      a.crouch = crouch;
      a.strafe = strafeRate;
      // Degrau vira rampa curta; quem apareceu em outro lugar já chega no chão.
      a.footY = moved > 2 * metre || Math.abs(a.footY - a.at.y) > 0.6 * metre ? a.at.y : damp(a.footY, a.at.y, 20, dt);
      a.pace = motion.speed;
      a.speed = unit.alive ? Math.min(1, motion.speed / RUN_SPEED) : 0;
      a.yaw = yaw.value;
      a.pitch = pitch.value;
      a.model = knife ? 'KNIFE' : unit.weapon;
      a.aiming = Boolean(aim);
      if (unit.alive) tread(i, dt * rate);
    });
  }

  /** Conta o passo e toca o pé no chão. */
  function tread(i: number, dt: number): void {
    const a = actors[i];
    const before = Math.floor(a.walked / STEP_LENGTH_M);
    a.walked += a.pace * dt;
    const count = Math.floor(a.walked / STEP_LENGTH_M);
    // Quem anda devagar não faz barulho.
    if (count === before || a.pace < WALK_SPEED * 1.15) return;
    const far = i === povIndex ? 0.45 : camera.position.distanceTo(a.at) / (HEARING_M * metre);
    if (far < 1 && firstPerson) audio.playFootstep(far, STONE_MAPS.has(mapId) ? 'stone' : 'concrete', count % 2 === 0);
  }

  // ── Registro da engine ──
  const spot = (e: { x: number; y: number; z: number }) => new THREE.Vector3(e.x, e.y, e.z).multiplyScalar(metre);

  let opened: { units: LiveMatchState['units']; state: LiveMatchState } | null = null;
  /** Antes do primeiro passo do round a engine ainda não abriu: a tela mostra os dez onde ela vai colocá-los. */
  function openingOf(m: LiveMatchState): LiveMatchState {
    // Online quem abre o round é o servidor.
    if (m.sim || !meta.stage || m.finished || !getProps().onAdvance) return m;
    if (opened?.units !== m.units) opened = { units: m.units, state: tickLiveMatch({ ...m, paused: false, speed: 1 }, 0.1, meta) };
    return opened.state.sim ? { ...m, units: opened.state.units, sim: opened.state.sim } : m;
  }
  // Abrir o round leva uns 60 ms: ganha a fatia dele, fora do primeiro quadro.
  openingOf(getProps().match);
  await pace();
  lit(0.35);

  /** A partida com a vida de cada um no instante que está na tela, e quem o jogador não vê nele. */
  function playedMatch(m: LiveMatchState): LiveMatchState {
    return {
      ...m, units: m.units.map((u, i) => {
        const { hp, c4, hidden } = playback.actors[i];
        // Escondido é vivo: quem cai aparece para os dois lados.
        if (hidden) return { ...u, alive: true, hasC4: false, unseen: true };
        return u.hp === hp && u.alive === hp > 0 && u.hasC4 === c4 && !u.unseen ? u : { ...u, hp, alive: hp > 0, hasC4: c4, unseen: false };
      }),
    };
  }

  /** Os corpos do instante que está na tela. */
  function syncPlayed(m: LiveMatchState, dt: number): void {
    m.units.forEach((unit, i) => {
      const a = actors[i];
      const p = playback.actors[i];
      // Degrau vira rampa curta; no pulo, e quem apareceu em outro lugar, o pé está onde a engine diz.
      const leap = p.air || Math.hypot(p.x - a.at.x, p.z - a.at.z) > 2 * metre || Math.abs(a.footY - p.y) > 0.6 * metre;
      a.at.set(p.x, p.y, p.z);
      a.footY = leap ? p.y : damp(a.footY, p.y, 20, dt);
      a.yaw = p.yaw;
      a.pitch = p.pitch;
      a.crouch = p.low;
      a.pace = unit.alive ? Math.hypot(p.vx, p.vz) : 0;
      a.speed = Math.min(1, a.pace / RUN_SPEED);
      if (a.pace > 0.1) a.move = angleDelta(p.yaw, Math.atan2(p.vx, p.vz));
      a.strafe = damp(a.strafe, -Math.sin(a.move) * a.speed, 14, dt);
      a.model = p.hand === 'knife' ? 'KNIFE' : p.hand === 'gun' || p.hand === 'c4' ? unit.weapon : GRENADE_MODEL[p.hand];
      a.aiming = false;
      a.busy = p.busy;
      a.scoped = p.scoped;
      if (unit.alive && !p.air) tread(i, dt * m.speed);
    });
  }

  /** Quem caiu neste quadro, antes de o corpo ser desenhado. */
  function noteFalls(events: readonly DemoEvent[], m: LiveMatchState): void {
    for (const e of events) {
      if (e.k !== 'kill') continue;
      fatal.set(m.units[e.to].id, e.headshot);
      if (e.dx || e.dz) pushed.set(e.to, Math.atan2(e.dx, e.dz));
      const { kind, damage } = GUNS[e.gun];
      blows.set(e.to, kind === 'sniper' ? 1.5 : damage > 50 ? 1.3 : kind === 'rifle' ? 1 : 0.75);
    }
  }

  /** Cada coisa do registro vira som e imagem na hora em que aconteceu. */
  function playEvents(events: readonly DemoEvent[], m: LiveMatchState, dt: number): void {
    for (const e of events) {
      // O quadro chega um pouco depois da hora do lance, cada vez um tanto: o som desconta isso e a rajada sai no compasso.
      const delay = Math.max(0, dt - (playback.clock - e.t) / m.speed);
      if (e.k === 'shot') playShot(e, delay, m);
      else if (e.k === 'hurt') {
        const d = Math.hypot(e.dx, e.dz) || 1;
        actors[e.to].rig.flinch(e.dx / d, e.dz / d, e.part, e.damage);
      }
      else if (e.k === 'kill') {
        if (clip && e.by === povIndex) audio.playKillDink(e.headshot);
      } else if (e.k === 'throw') toss(e.by, e.id);
      else if (e.k === 'pop') playPop(e);
      else if (e.k === 'reload') {
        actors[e.by].rig.reload(GUNS[playback.guns[e.by]].reload);
        if (!firstPerson || e.by !== povIndex) continue;
        viewmodel.reload();
        audio.playReload();
      } else if (e.k === 'explode') {
        effects.explode(spot(e).setY(e.y * metre + 0.2), 3.2, 'c4');
        audio.playExplosion(farness(spot(e)));
      }
    }
  }

  /** Raio de cada parte do corpo desenhado, em metros. */
  const GIRTH = [0.1, 0.17, 0.15, 0.08];
  /** Por onde a bala entrou no corpo como ele está desenhado: a engine só conhece o cilindro dele. */
  function entryOf(target: number, part: number, on: THREE.Vector3, way: THREE.Vector3): THREE.Vector3 {
    const { rig, at, yaw } = actors[target];
    const left = (on.x - at.x) * Math.cos(yaw) - (on.z - at.z) * Math.sin(yaw) > 0;
    const middle = rig.spot(part, left, new THREE.Vector3());
    const girth = (GIRTH[part] ?? 0.15) * metre;
    // Ponto da linha da bala mais perto do meio da parte, trazido para dentro dela.
    const off = on.clone().sub(middle);
    off.addScaledVector(way, -off.dot(way)).clampLength(0, girth * 0.7);
    return middle.add(off).addScaledVector(way, -Math.sqrt(girth * girth - off.lengthSq()));
  }

  function playShot(e: Extract<DemoEvent, { k: 'shot' }>, delay: number, m: LiveMatchState): void {
    const own = firstPerson && e.by === povIndex;
    // Contra gente, o tiro de quem ninguém vê é só o risco que chega: o cano não aparece.
    const unseen = e.by < 0 || playback.actors[e.by].hidden;
    const from = unseen ? spot(e) : muzzleOf(e.by, own);
    const way = new THREE.Vector3(e.dx, e.dy, e.dz);
    let end = spot({ x: e.x + e.dx * e.d, y: e.y + e.dy * e.d, z: e.z + e.dz * e.d });
    const { flash: muzzleFlash, bolt } = weaponFeel(e.gun);
    const wall = e.nx || e.ny || e.nz ? new THREE.Vector3(e.nx, e.ny, e.nz) : undefined;
    if (e.to >= 0) end = entryOf(e.to, e.part, end, way);
    // O corpo reage no instante do tiro, e não quando o risco da bala chega: é a engine que manda na hora.
    if (e.damage) wounds.strike({ at: end, way, part: e.part, damage: e.damage, plate: e.plate, fatal: !m.units[e.to].alive, own: firstPerson && e.to === povIndex });
    effects.shoot(from, end, { hit: e.to >= 0, muzzle: !own && !unseen, flash: muzzleFlash, heavy: bolt, gun: e.gun, normal: e.to < 0 ? wall : undefined });
    if (e.by >= 0) {
      actors[e.by].rig.shoot();
      freshShots.push([e.by, e.to]);
    }
    if (wall && e.to < 0) audio.playImpact(farness(end), Math.random() < 0.18);
    audio.playWeaponShot(e.gun, own ? 0 : farness(from), delay);
    if (own) viewmodel.fire();
  }

  function playPop(e: Extract<DemoEvent, { k: 'pop' }>): void {
    const at = spot(e);
    // Nuvem que já estava lá quando o time a viu: nem estouro, nem notícia.
    if (playback.clock - e.t > LATE_POP_SEC) return;
    freshUtility.push(at);
    if (e.kind === 'smoke') return audio.playSmokePop(farness(at));
    if (e.kind === 'molotov') return audio.playMolotov(farness(at));
    if (e.kind === 'he') {
      effects.explode(at, 1, String(e.id));
      return audio.playExplosion(0.35 + 0.65 * farness(at));
    }
    effects.flashbang(at);
    const a = actors[povIndex];
    const eye = eyeOf(povIndex);
    const seen = firstPerson && !wallBetween(eye, at) ? flashExposure(eye, new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw)), at, metre) : 0;
    // O branco de verdade vem da engine (`blind`); aqui fica o clarão de quem só pegou a beirada.
    flash = Math.max(flash, seen * 0.5);
    audio.playFlashbang(seen);
  }

  /** O braço de quem está na câmera começa o arremesso antes de a granada sair. */
  function toss(by: number, id: number): void {
    if (!firstPerson || by !== povIndex || id === thrownId) return;
    thrownId = id;
    viewmodel.throwGrenade();
    grenadeUntil = clock + 0.75;
  }

  /** Fumaça, fogo, granada no ar e C4: o que está no mapa neste instante. */
  function syncTape(): void {
    const smokes: Parameters<MatchEffects['setSmokes']>[0] = [];
    const fires: Parameters<MatchEffects['setFires']>[0] = [];
    for (const c of playback.clouds.values()) (c.kind === 'smoke' ? smokes : fires).push({ id: String(c.id), at: spot(c), age: playback.clock - c.t, left: c.ends - playback.clock });
    effects.setSmokes(smokes);
    effects.setFires(fires);
    effects.setFlying([...playback.flights.values()].map((arc) => {
      const at = new THREE.Vector3();
      playback.flightAt(arc, at);
      return { id: arc.id, at, hot: arc.kind === 'molotov', kind: arc.kind, leg: arc.t };
    }));
    if (firstPerson && playback.actors[povIndex].blind) flash = Math.max(flash, 0.72);
    for (const e of playback.upcoming(THROW_LEAD)) if (e.k === 'throw') toss(e.by, e.id);
    for (const e of playback.upcoming(CLOUD_LEAD)) {
      if (e.k === 'pop' && e.kind !== 'flash') effects.expect?.(String(e.id), spot(e), e.kind, e.t - playback.clock);
      else if (e.k === 'explode') effects.expect?.('c4', spot(e), 'c4');
    }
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
  function freeFall(a: Actor, push?: number): number {
    // De costas; com a bala conhecida, no sentido dela.
    const lean = push === undefined ? 0 : THREE.MathUtils.clamp(angleDelta(a.yaw + Math.PI, push), -FALL_TURN, FALL_TURN);
    for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) {
      const turned = lean + off;
      const back = a.yaw + turned + Math.PI;
      if (pathClear(a.at, { x: a.at.x + Math.sin(back) * 1.2 * metre, y: a.at.y, z: a.at.z + Math.cos(back) * 1.2 * metre }, solids, slim)) return turned;
    }
    return 0;
  }

  function syncActors(m: LiveMatchState, dt: number, aerial: boolean, hidePov: boolean): void {
    const { xray = false, xrayRivals = false } = getProps();
    // O olho do ator observado: a câmera ainda não andou neste quadro.
    const lens = hidePov && actors[povIndex] ? eyeOf(povIndex) : null;
    // Em 2x ou 4x a passada acelera junto: o tempo do corpo é o do registro.
    const lived = onTape ? THREE.MathUtils.clamp(playback.clock - posedAt, 0, 0.3) : dt;
    posedAt = playback.clock;
    models.clubs.dress(getProps().clubs ?? null, m.units[0].side, m.units);
    // O braço começa o arremesso antes de a granada sair.
    if (onTape) for (const e of playback.upcoming(THROW_WINDUP)) if (e.k === 'throw') actors[e.by].rig.throwIn(e.t - playback.clock);
    m.units.forEach((unit, i) => {
      const a = actors[i];
      if (!a) return;
      // Ninguém do time o vê: some inteiro, com a sombra, até aparecer de novo.
      a.rig.group.visible = !unit.unseen;
      if (unit.unseen) {
        a.holder.visible = a.marker.visible = false;
        a.alive = true;
        a.owed = 0;
        return;
      }
      a.rig.setSide(unit.side);
      a.rig.setWeapon(a.model);
      a.holder.position.set(a.at.x, a.footY, a.at.z);
      a.holder.rotation.y = a.yaw;
      // De longe o boneco em escala real vira um ponto.
      a.holder.scale.setScalar(metre * (aerial ? 1.7 : 1));
      if (a.alive && !unit.alive) {
        a.rig.fallTowards(freeFall(a, pushed.get(i)), fatal.get(unit.id) ?? false, { push: pushed.get(i), force: blows.get(i) });
        // A queda anda com o relógio do round, e numa partida pausada ele ficaria morto em pé.
        if (arriving) for (let t = 0; t < FALLEN_SECONDS; t += 0.05) a.rig.update(0.05, 0, a.pitch, false);
      }
      a.alive = unit.alive;
      // Através da parede só se vê o próprio time, a não ser que a pessoa peça os dois. No replay o round já acabou, e valem os dez.
      a.rig.setXray(xray && unit.alive && (i < 5 || xrayRivals || clip !== null) && !(hidePov && i === povIndex));
      // Passo de lado também mexe as pernas, mesmo sem avançar no corredor.
      const pace = onTape ? a.pace : Math.max(a.pace, Math.abs(a.strafe) * RUN_SPEED);
      a.owed += lived;
      if (!a.offscreen || a.owed >= OFFSCREEN_POSE_SEC) {
        // Plantando ou defusando: ajoelhado com as mãos na bomba. No replay o defusador do round velho não vale, e quem mira solta a bomba.
        const hands = onTape ? a.busy : !clip && !a.aiming && ((m.c4State === 'planted' && unit.id === m.defuserId) || (m.c4State === 'carried' && unit.hasC4 && (m.plantProgressSec ?? 0) > 0));
        const p = playback.actors[i];
        // De cima o boneco é 1,7 vez maior: para ele, o mesmo caminho tem menos metros.
        const size = aerial ? 1.7 : 1;
        a.rig.update(a.owed, Math.min(1, pace / RUN_SPEED), a.pitch, unit.alive, pace / size, {
          crouch: a.crouch, strafe: a.strafe, move: a.move, yaw: a.yaw, hands: unit.alive && hands, scoped: a.scoped, bomb: hands && bomb.visible ? bomb.position : null, c4: unit.hasC4,
          ...(onTape ? { vx: p.vx / size, vz: p.vz / size, air: p.air, blind: p.blind } : {}),
        });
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
      // No retrato da decisão, quem ficou entre a lente e o jogador também.
      if (hero?.hide.includes(i)) clearOfLens = false;
      a.holder.visible = !(hidePov && i === povIndex) && clearOfLens;
      a.marker.visible = unit.alive;
      a.marker.position.copy(a.at).setY(a.at.y + 0.2);
      a.marker.rotation.y = a.yaw;
      a.ring.material = sideMaterials[unit.side].ring;
      a.cone.material = sideMaterials[unit.side].cone;
      a.card(unit, getProps().tagOf?.(i));
    });
    arriving = false;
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
      effects.shoot(from, end, {
        hit: lands, muzzle: !own, flash: muzzleFlash, heavy: bolt, gun: s.weapon, normal,
        landed: lands ? () => {
          land(burst);
          const way = end.clone().sub(from).normalize();
          const part = s.headshot ? HEAD : CHEST;
          wounds.strike({ at: entryOf(s.target, part, end, way), way, part, damage: s.hit?.kill ? 90 : 30, plate: true, fatal: s.hit?.kill ?? false, own: firstPerson && s.target === povIndex });
          const d = Math.hypot(way.x, way.z) || 1;
          actors[s.target].rig.flinch(way.x / d, way.z / d, part);
        } : undefined,
      });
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

  function syncGoals(m: LiveMatchState): void {
    const call = openCall(m, m.userSide);
    const orders = !call || onTape || m.roundPhase === 'ended' || call.doneAt !== undefined ? [] : call.orders.filter((o) => {
      const u = o.mood && o.mood !== 'STUBBORN' && o.duty !== 'HOLD' && meta.landmarks[o.to] ? m.units.find((x) => x.id === o.unitId) : undefined;
      return u?.alive && (o.way || u.progress < 1 || u.route.length > 0);
    });
    goals.forEach((mesh, i) => {
      const order = orders[i];
      mesh.visible = !!order;
      if (!order) return;
      mesh.material = goalMaterials[m.userSide];
      const at = ground(order.to);
      // Dois no mesmo posto: um aro dentro do outro.
      const inner = orders.slice(0, i).filter((o) => o.to === order.to).length;
      mesh.position.copy(at).setY(at.y + 0.3);
      mesh.scale.setScalar((order.way ? 1.6 : 2.4) * (1 - inner * 0.22));
    });
  }

  function syncBomb(m: LiveMatchState): void {
    const tape = onTape ? playback.bomb : null;
    const on = tape ? tape.planted && tape.live : !onTape && m.c4State === 'planted' && m.c4Site !== undefined;
    bomb.visible = on || tape !== null;
    pulse.visible = on;
    bombLight.intensity = 0;
    if (tape) bomb.position.copy(spot(tape));
    else if (on) bomb.position.copy(ground(siteName(m.c4Site!)));
    // Caída ou desarmada ela não pisca.
    if (!on) {
      bombLamp.visible = false;
      return;
    }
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
  /** O ensaio está usando a placa: o laço espera. */
  let rehearsing = false;
  /** Algum quadro inteiro já foi desenhado. */
  let drawn = false;
  /** Sobe as texturas de uma vez. O compile só liga os shaders: sem isto cada textura subia no primeiro quadro em que aparecia. */
  const upload = (materials: Iterable<THREE.Material>) => {
    for (const m of materials) for (const value of Object.values(m)) if (value instanceof THREE.Texture) renderer.initTexture(value);
  };
  // Cada jogador tem o próprio adesivo: desenhar e subir o canvas no corte custava de 10 a 20 ms, a cada troca de câmera.
  const stickersUp = new Set<string>();
  let stickerPool: readonly WeaponSticker[] | undefined;
  /** Pede os adesivos que ainda não subiram para a placa, no máximo `limit`, um por fatia, e devolve como mostrar cada um. */
  const askStickers = (limit: number): (() => Promise<void>) => {
    const pool = getProps().stickerPool;
    if (pool === stickerPool) return async () => {};
    const fresh = [...new Map((pool ?? []).map((s) => [stickerKey(s), s])).entries()].filter(([key]) => !stickersUp.has(key)).slice(0, limit);
    if (fresh.length < limit) stickerPool = pool;
    fresh.forEach(([key]) => stickersUp.add(key));
    const plays = (async () => {
      const asked: (() => Promise<void>)[] = [];
      for (const [, sticker] of fresh) {
        asked.push(rehearsal.ask({ scene: viewScene, camera: viewCamera, target: post.target }, handLibrary.stickerDecals([sticker]), true));
        await pace();
      }
      return asked;
    })();
    return async () => { for (const play of await plays) await play(); };
  };
  const eyeHeight = { value: EYE_HEIGHT_M };
  let deathDrop = 0;
  /** Segundos desde que este jogador caiu. */
  let fallenFor = 0;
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

  /** Quem a câmera mostra quando o usuário chama: primeiro quem cumpre a ordem, depois quem do outro lado caiu nela. */
  function callShot(m: LiveMatchState): { id: string; index: number; reason: string } | null {
    const call = clip || m.roundPhase === 'ended' ? undefined : openCall(m, m.userSide);
    if (!call) return null;
    const standing = (ids: string[]) => ids.map((id) => m.units.findIndex((u) => u.id === id)).filter((i) => m.units[i]?.alive);
    if (call.testedAt !== null && m.roundElapsedSec - call.testedAt < 3) {
      const [index] = standing(call.fooled);
      if (index !== undefined) return { id: `${call.id}:isca`, index, reason: `${m.units[index].nick} caiu na chamada` };
    }
    if (m.roundElapsedSec - call.at > 4) return null;
    const first = call.call === 'FAKE' ? 'BAIT' : 'GO';
    const rank = (o: (typeof call.orders)[number]) => Number(o.unitId === call.star) * 2 + Number(o.duty === first || (!call.star && o.duty === 'POST'));
    const [index] = standing([...call.orders].sort((a, b) => rank(b) - rank(a)).map((o) => o.unitId));
    if (index === undefined) return null;
    const tr = call.side === 'TR';
    const reason = { ROTACIONAR: tr ? `Rodando para o ${call.site}` : `Reforço no ${call.site}`, FAKE: tr ? `Isca no ${call.decoy}` : `Armadilha no ${call.site}`, SEGURAR_BOMB: 'Segurando posição', SAVE: 'Guardando as armas' }[call.call as 'SAVE'] ?? 'Cumprindo a chamada';
    return { id: call.id, index, reason: call.planted && call.call !== 'SAVE' ? `C4 no ${call.site}` : reason };
  }

  /** Segundo do round que a tela mostra agora. */
  const screenClock = (m: LiveMatchState) => (clip ? clipTime : onTape ? playback.clock : roundSeconds(m));

  /** Onde os dois estão no instante do lance do replay: a gravação já sabe, e a câmera se põe para ele. */
  let staged: { clip: HighlightClip; pair: Spotlight['pair'] } | null = null;
  function pairOf(from: HighlightClip): Spotlight['pair'] {
    if (staged?.clip === from) return staged.pair;
    const kill = from.kills[from.kills.length - 1];
    let pair: Spotlight['pair'] = null;
    if (from.demo && kill) {
      const peek = new EnginePlayback(actors.length, metre);
      peek.show(from.demo, kill.t);
      const [star, victim] = [from.playerId, kill.victimId].map((id) => getProps().match.units.findIndex((u) => u.id === id));
      const at = (i: number) => ({ x: peek.actors[i].x, y: peek.actors[i].y, z: peek.actors[i].z });
      if (star >= 0 && victim >= 0) pair = { star: at(star), victim, fall: at(victim) };
    }
    staged = { clip: from, pair };
    return pair;
  }

  /** De quem é a tela antes de o lance acontecer. */
  function starring(m: LiveMatchState): Spotlight | null {
    const indexOf = (id: string | null | undefined) => m.units.findIndex((u) => u.id === id);
    if (clip) return clip.outside ? { index: indexOf(clip.playerId), outside: true, pair: pairOf(clip) } : null;
    const { climax } = getProps();
    return climax && climax.round === m.round && inSpotlight(climax, screenClock(m)) ? { index: indexOf(climax.unitId) } : null;
  }

  /** Roda o diretor e decide de quem é a tela neste quadro. `dt` é tempo de tela: em câmera lenta os cortes não ficam lentos. */
  function syncDirector(m: LiveMatchState, dt: number): void {
    const before = { firstPerson, cinematic };
    if (view === 'BROADCAST') {
      const site = onTape && playback.bomb ? spot(playback.bomb) : nav.node(siteName(m.c4Site ?? m.targetSite));
      const duels = onTape ? playback.duels(DUEL_AHEAD_SECONDS) : [];
      const busy = onTape ? m.units.findIndex((u, i) => u.alive && actors[i].busy) : -1;
      const snapshot = director.update({
        dt, round: m.round, phase: m.roundPhase, elapsedSec: clip ? clipTime : m.roundElapsedSec,
        units: m.units.map((u, i) => ({ id: u.id, nick: u.nick, side: u.side, role: u.role, alive: u.alive && !u.unseen, guest: !clip && u.alive && !canWatch(m, i), at: actors[i].at, yaw: actors[i].yaw, speed: actors[i].pace, hasC4: u.hasC4, knife: actors[i].model === 'KNIFE', smoked: u.alive && effects.smokeAt(eyeOf(i)) > 0.4 })),
        shots: freshShots, contacts: duels.length ? duels : m.contacts, kills: m.roundKills, bombAt: site,
        planting: onTape ? m.units[busy]?.side === 'TR' : m.plantProgressSec > 0 && m.c4State === 'carried',
        defusing: onTape ? m.units[busy]?.side === 'CT' : m.defuseProgressSec > 0 && m.c4State === 'planted',
        defuserId: onTape ? m.units[busy]?.id ?? null : m.defuserId ?? null,
        clutchId: m.clutch?.unitId ?? null, utility: freshUtility, call: callShot(m), xray: getProps().xray ?? true, aspect: camera.aspect,
        own: m.units[0]?.side, spotlight: starring(m),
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

  function updateCamera(m: LiveMatchState, dt: number): void {
    const a = actors[povIndex];
    if (firstPerson) {
      const alive = m.units[povIndex]?.alive;
      fallenFor = alive ? 0 : fallenFor + dt;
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
      euler.set(a.pitch + viewmodel.lift + viewmodel.punch.pitch + body.pitch, a.yaw + Math.PI + viewmodel.punch.yaw + body.yaw, (calm ? 0 : deathRoll(fallenFor)) + Math.cos(phase) * 0.0035 * gait + body.roll);
      pose.quaternion.setFromEuler(euler);
      // Em câmera lenta o olho fecha um pouco no alvo.
      pose.fov = THREE.MathUtils.lerp(FPS_FOV, SCOPE_FOV, viewmodel.scope) * (1 - (clip ? 0 : CLOSE_IN * (1 - Math.min(1, tempo * m.speed))));
    } else if (cinematic) {
      const shot = director.camera();
      // Peso de câmera no tripé: um respiro lento, nunca tremido.
      const float = calm ? 0 : 0.012 * metre;
      pose.position.set(shot.position.x + Math.sin(time * 0.7) * float, shot.position.y + Math.sin(time * 0.9 + 1) * float, shot.position.z + Math.cos(time * 0.6) * float);
      pose.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(pose.position, new THREE.Vector3(shot.target.x, shot.target.y, shot.target.z), UP));
      pose.fov = shot.fov;
    } else if (view === 'HERO') {
      const low = a.crouch * CROUCH_DROP_M;
      const others = m.units.map((u, i) => (i === povIndex || !u.alive || u.unseen ? null : { x: (actors[i].at.x - a.at.x) / metre, z: (actors[i].at.z - a.at.z) / metre }));
      if (hero?.of !== povIndex || hero.frame.aspect !== camera.aspect) {
        const chest = new THREE.Vector3(a.at.x, a.footY + (1.28 - low) * metre, a.at.z), frame = heroFrame(camera.aspect, host.clientHeight);
        hero = { ...findHeroSpot(a.yaw, frame, others, (x, z) => !wallBetween(chest, new THREE.Vector3(chest.x + x * metre, chest.y, chest.z + z * metre))), of: povIndex, since: 0, frame };
      }
      hero.since += dt;
      // Aproxima devagar e gira de leve: a partida está parada, a cena não.
      const push = calm ? 0 : 1 - Math.exp(-hero.since / 5);
      const angle = hero.angle - push * 0.1;
      const range = hero.range * hero.frame.reach * (1 - push * 0.09);
      const shot = heroPose(range, HERO_TOP_M - low, hero.frame);
      const dx = Math.sin(angle) * range, dz = Math.cos(angle) * range;
      // Conferido a cada quadro: ao abrir a partida os corpos ainda estão chegando ao lugar.
      hero.hide = inFront(dx, dz, hero.frame, others);
      for (const i of hero.hide) actors[i].holder.visible = false;
      pose.position.set(a.at.x + dx * metre, a.footY + shot.height * metre, a.at.z + dz * metre);
      pose.quaternion.setFromEuler(euler.set(shot.pitch, angle + shot.yaw, 0));
      pose.fov = HERO_FOV;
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
    // Com o pós ligado quem mede a claridade é ele (post.ts), e aqui fica só um empurrão. Mais que isso estoura a parede clara em branco puro.
    const lift = post.enabled ? 1.2 : 1.65;
    const exposure = theme.exposure * (firstPerson || cinematic || view === 'HERO' ? THREE.MathUtils.lerp(lift, 1, THREE.MathUtils.smoothstep(sky, 0.1, 0.8)) : 1);
    renderer.toneMappingExposure = ready && !justCut ? damp(renderer.toneMappingExposure, exposure, 2.5, dt) : exposure;
    const high = view === 'TACTICAL' || camera.position.y > meta.bounds.max[1] + 4;
    if (high !== aerial) env.setAerial(aerial = high);
  }

  // ── Ponto de vista ──
  function syncPov(m: LiveMatchState, dt: number): void {
    // Na transmissão quem escolhe é o diretor, e a câmera do usuário fica como estava.
    const directed = view === 'BROADCAST';
    const wanted = directed ? director.snapshot.focusPlayerId : getProps().povPlayerId ?? (ownPov ??= defaultPov(m));
    const asked = Math.max(0, m.units.findIndex((u) => u.id === wanted));
    // Contra gente a câmera não segue o rival: quem ficou nele volta para o próprio time.
    const index = clip || !m.units[asked].alive || canWatch(m, asked) ? asked : m.units.findIndex((u) => u.id === defaultPov(m));
    if (index !== povIndex) {
      povIndex = index;
      justCut = true;
      deadFor = deathDrop = fallenFor = shotsFired = hurt = flash = grenadeUntil = 0;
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

  /** A arma na mão gira com o olho. */
  function drawHand(): void {
    viewCamera.quaternion.copy(camera.quaternion);
    viewmodel.group.quaternion.copy(camera.quaternion);
    renderer.render(viewScene, viewCamera);
  }

  const holders = actors.map((a) => a.holder);
  /** Corpos e armas vistos do sol; o disco de contato não entra. `drawn` é o número do desenho do mundo neste quadro. */
  function renderActorShadow(on: boolean, drawn?: number): void {
    for (const d of contactDiscs) d.visible = false;
    actorShadow.render(renderer, people, holders, camera, actors[povIndex]?.footY ?? camera.position.y - 1.7 * metre, on, drawn);
    for (const d of contactDiscs) d.visible = true;
  }

  function syncViewmodel(m: LiveMatchState, dt: number): void {
    const unit = m.units[povIndex];
    const a = actors[povIndex];
    const key = `${unit.id}|${m.round}|${clip?.id ?? ''}`;
    // Índices 0 a 4 são sempre o time do usuário, no replay também.
    const cosmetics = povIndex < 5 ? getProps().cosmetics : null;
    // Rollout: todos saem do spawn de faca e sacam a arma antes do primeiro contato.
    const showKnife = a.model === 'KNIFE';
    // Mãos na bomba: quem planta segura a C4 e digita o código, quem desarma pega o alicate.
    const onBomb = onTape ? a.busy : !clip && ((m.c4State === 'planted' && unit.id === m.defuserId) || (m.c4State === 'carried' && unit.hasC4 && (m.plantProgressSec ?? 0) > 0));
    if (clock >= grenadeUntil) viewmodel.equip(onBomb ? (unit.side === 'TR' ? 'C4' : 'DEFUSER') : a.model, unit.side, getProps().weaponSticker, cosmetics);
    handLibrary.dressSleeve(unit.side, ...models.sleeveOf(unit.side, povIndex));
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
    // A engine sabe quantas balas saíram do pente, também de quem acabou de entrar na tela.
    if (onTape) shotsFired = playback.fired(povIndex);
    // O pente na tela é de quem está na câmera, escolhido pelo usuário ou pelo diretor.
    if (firstPerson && shotsFired !== shotsTold) getProps().onShots?.(shotsTold = shotsFired);
    if (!onTape && shotsFired >= 4 && quietFor > 1.5 && unit.alive && !viewmodel.busy) {
      viewmodel.reload();
      audio.playReload();
      shotsFired = 0;
    }
    const enemy = onTape ? -1 : nearestEnemy(m, povIndex);
    const holding = onTape ? a.scoped : a.speed < 0.15 && enemy >= 0 && actors[enemy].at.distanceTo(a.at) < 34 * metre;
    const yaw = a.yaw;
    const { yaw: lastYaw, pitch: lastPitch } = turn;
    const rate = dt > 0 ? 1 / dt : 0;
    viewmodel.update(dt, { speed: a.speed, yawRate: angleDelta(lastYaw, yaw) * rate, pitchRate: (a.pitch - lastPitch) * rate, aiming: holding && !viewmodel.inspectingNow, strafe: a.strafe, crouch: a.crouch });
    turn.yaw = yaw;
    turn.pitch = a.pitch;
    // A arma escurece quando o jogador entra num lugar coberto.
    const [sky] = sampleLight(bake.light, camera.position.x, camera.position.y, camera.position.z);
    // Desconta a exposição do beco, senão o metal escuro vira branco, e a do mapa: a luva preta tem o mesmo tom em todos.
    const gain = 0.8 * (0.77 / theme.exposure) ** 0.8 * (theme.exposure / renderer.toneMappingExposure) ** 0.85;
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
  function syncLabels(above: boolean, xray: boolean, rivals: boolean): void {
    const on = above || xray || cinematic;
    overlay.style.display = on ? '' : 'none';
    if (!on) return;
    const taken: [number, number][] = [];
    const card = phone.matches && overlay.closest('.gotv') ? SMALL_CARD : CARD;
    const p = new THREE.Vector3(), head = new THREE.Vector3();
    for (const label of labels) {
      const { el, anchor, lift, player, shown: visible } = label;
      const beside = player && !above;
      const away = beside ? camera.position.distanceTo(anchor) / metre : 0;
      const crouch = beside ? actors.find((a) => a.at === anchor)?.crouch ?? 0 : 0;
      p.copy(anchor).setY(anchor.y + (above ? lift : beside ? (1.45 - crouch * CROUCH_DROP_M) * metre : 2.1 * metre)).project(camera);
      let x = ((p.x + 1) * width) / 2;
      let y = ((1 - p.y) * height) / 2;
      const own = firstPerson && player && anchor === actors[povIndex].at;
      const inside = visible() && (player || above) && !own && Math.abs(p.z) < 1 && x > 30 && x < width - 30 && y > 20 && y < height;
      if (inside && beside && label.rival && !clip && !rivals && ++label.due >= SIGHT_FRAMES) {
        label.due = 0;
        label.clear = !wallBetween(camera.position, head.copy(anchor).setY(anchor.y + (1.6 - crouch * CROUCH_DROP_M) * metre));
      }
      const show = inside && (!beside || !label.rival || rivals || clip !== null || label.clear);
      el.style.display = show ? '' : 'none';
      if (!show) continue;
      if (!beside) {
        while (taken.some(([u, v]) => Math.abs(x - u) < 96 && Math.abs(y - v) < 34)) y -= 35;
        taken.push([x, y]);
        el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
        continue;
      }
      // Ao lado do ombro, do lado que cabe na tela. De longe o cartão encolhe com o boneco.
      const k = THREE.MathUtils.clamp(15 / Math.max(1, away), 0.66, 1);
      const shoulder = (0.42 * metre * height) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(0.5, away) * metre) + 6;
      const left = x + shoulder + card.width * k > width;
      x += left ? -shoulder - (card.width * k) / 2 : shoulder + (card.width * k) / 2;
      while (taken.some(([u, v]) => Math.abs(x - u) < card.width * 0.8 * k && Math.abs(y - v) < card.height * k)) y -= card.height * k + 2;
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
  // A placa pode ter largado a cena enquanto ela montava, antes de haver quem ouvisse: o radar assume.
  if (gl.isContextLost()) throw new Error('A placa de vídeo largou a cena durante a montagem');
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
    // Com alvo próprio, o governador mexe só nele: mexer no canvas apaga a tela e trava um quadro.
    const ratio = basePixelRatio(width, height, window.devicePixelRatio, quality) * (post.enabled ? 1 : governor.scale);
    if (Math.floor(width * ratio) !== canvas.width || Math.floor(height * ratio) !== canvas.height) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    }
    post.setSize(canvas.width, canvas.height, governor.scale);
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
  let sinceAdvance = 0;
  let recording: Recording | null = null;
  let photo: ((blob: Blob | null) => void) | null = null;
  /** Marca deixada no fim de cada quadro: se no começo do seguinte a placa ainda não passou por ela, quem atrasou foi a placa. */
  let mark: WebGLSync | null = null;
  /** Quanto do tempo normal passa por quadro: 1 fora do lance, menos em câmera lenta. */
  let tempo = 1;
  /** Segundos de tela desde o fim do mapa. */
  let outro = 0;
  /** O lance que já foi avisado. */
  let struck = '';

  /** O ritmo deste quadro. Entra na câmera lenta de uma vez e sai dela aos poucos. */
  function tempoOf(m: LiveMatchState, dt: number): number {
    const lit = getProps().climax;
    const goal = clip ? clip.rate ?? 1 : lit && lit.round === m.round ? rateAt(lit, screenClock(m), m.speed) / m.speed : 1;
    return Math.abs(goal - tempo) < 0.01 ? goal : damp(tempo, goal, goal < tempo ? 14 : 6, dt);
  }

  /** Avança o clipe e devolve a partida daquele instante. */
  function stepReplay(m: LiveMatchState, active: HighlightClip, dt: number): { match: LiveMatchState; frame: ReplayFrame } {
    const before = clipTime;
    clipTime += dt;
    const frame = sampleReplay(active.frames, clipTime);
    const match = replayMatch(m, active, frame);
    if (active.demo) return { match, frame };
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
    if (rehearsing) return;
    if (resizeDue) {
      resizeDue = false;
      resize();
    }
    if (!width || !height) return;
    const props = getProps();
    // Durante a troca de mapa a cena antiga ainda pode receber um quadro.
    if (props.match.mapId !== mapId || (props.resting && released)) return;
    const began = performance.now();
    const owing = !mark || gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED;

    if (props.replay !== clip) {
      clip = props.replay?.frames.length ? props.replay : null;
      clipTime = clip ? clip.frames[0].t : 0;
      tempo = clip?.rate ?? 1;
      cut();
      director.reset();
      source = shown = null;
      if (props.replay && !clip) props.onReplayEnd?.();
    }
    // Atrás da tela de carregamento a partida espera: ninguém perde o começo do round.
    const { finished } = props.match;
    const running = released && (clip !== null || (!props.match.paused && (!finished || flying.length > 0 || outro < OUTRO_SECONDS)));
    if (running) {
      tempo = tempoOf(props.match, dt);
      time += dt * tempo;
      clock += dt * tempo;
      if (!clip && finished) outro += dt;
      if (!clip) {
        pending += dt * tempo;
        sinceAdvance += dt;
        if (sinceAdvance >= ADVANCE_INTERVAL) {
          props.onAdvance?.(pending, meta);
          pending = sinceAdvance = 0;
        }
      }
    }
    // `beat` é tempo de tela, para câmera e cortes; `step` é o do jogo, mais curto em câmera lenta.
    const beat = running ? dt : 0;
    const step = beat * tempo;

    let m = clip ? props.match : openingOf(props.match);
    let frame: ReplayFrame | null = null;
    if (clip) ({ match: m, frame } = stepReplay(props.match, clip, step));
    const previous = shown;
    const tape = clip ? clip.demo : m.sim?.log ?? m.tape?.log;
    if (tape) {
      sinceSnapshot = m === source ? sinceSnapshot + step : 0;
      source = m;
      const events = clip ? playback.show(tape, clipTime)
        // Contra gente o round vem gravado da rede, no compasso dela; aqui dentro ele é o da engine.
        : m.tape ? playback.follow({ t: m.tape.at(now), log: tape }, 0, step * m.speed)
          : playback.follow(m.sim!, (m.lagSec ?? 0) + sinceSnapshot * m.speed, step * m.speed);
      // Salto dos melhores momentos ou round novo: é outro instante, os corpos aparecem já no lugar.
      if (!events || !onTape) {
        if (previous) cut();
        if (previous && m.round === round) director.reset();
      }
      // Furo de bala, mancha e destroço de antes do salto voltam para o lugar.
      if (!events) effects.recall?.(playback.past(), playback.clock);
      onTape = true;
      round = m.round;
      m = playedMatch(m);
      if (events) noteFalls(events, m);
      syncPlayed(m, step);
      shown = m;
      if (props.view !== view) enterView(props.view);
      syncDirector(m, beat);
      syncPov(m, beat);
      syncActors(m, step, view === 'TACTICAL', firstPerson);
      if (events) playEvents(events, m, step);
      syncTape();
    } else {
      const skipped = previous !== null && !clip && m.round === round && Math.abs(m.roundElapsedSec - previous.roundElapsedSec) > SKIP_SECONDS;
      const jumped = !previous || skipped || onTape || (!clip && m.round !== round);
      if (jumped && previous) cut();
      if (skipped) director.reset();
      onTape = false;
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
      syncDirector(m, beat);
      syncPov(m, beat);
      syncActors(m, step, view === 'TACTICAL', firstPerson);
      fireQueue(step);
      syncUtility(m, previous, jumped || clip !== null);
    }
    syncBomb(m);
    syncGoals(m);
    const { climax } = props;
    if (climax && !clip && climax.round === m.round && struck !== `${climax.round}:${climax.t}`) {
      const since = screenClock(m) - climax.t;
      if (since >= 0) struck = `${climax.round}:${climax.t}`;
      // Quem voltou à partida depois do lance não ouve o estalo dele.
      if (since >= 0 && since < 0.5) props.onClimax?.();
    }
    const aerialView = view === 'TACTICAL';

    if (props.grafites !== graffitiList) wall.sync(graffitiList = props.grafites);
    if (props.arenaAccentColor !== accent) env.arena.setAccent(accent = props.arenaAccentColor);
    markers.visible = aerialView;

    updateCamera(m, dt);
    if (!calm && !aerialView) effects.shake?.(camera);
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
    // Num corte o olho já chega acostumado à luz do lugar novo.
    const settle = justCut || !drawn ? 1 : 1 - Math.exp(-step * 2.4);
    justCut = false;
    env.update(step, time, camera.position);
    // No relógio da partida: em 2x, 4x e câmera lenta a fumaça anda junto.
    effects.update(onTape ? THREE.MathUtils.clamp(playback.clock - effectsAt, 0, 0.5) : step, camera.position);
    effectsAt = playback.clock;
    wounds.update(step);
    hurt = damp(hurt, 0, 2.4, step);
    flash = Math.max(0, flash - step / 2.2);
    if (!ready) {
      // O primeiro quadro só põe todos no lugar. Quem desenha pela primeira vez é o ensaio, aos poucos.
      ready = true;
      prepare().catch((error: unknown) => {
        if (disposed || released) return;
        // Sem isto a tela de carregamento ficava para sempre.
        console.error('Ensaio da cena:', error);
        onLost();
      });
      return;
    }
    drawn = true;

    const inHand = firstPerson && blend >= 1 && m.units[povIndex].alive;
    // Quando a sombra do mapa vai ser refeita, o three religa o alvo no meio do desenho: aí cada um junta as próprias amostras.
    post.begin(inHand && !renderer.shadowMap.needsUpdate);
    renderer.render(scene, camera);
    const { frame: worldFrame } = renderer.info.render;
    if (inHand) post.hand(drawHand);
    // Depois do quadro: a sombra deste passo vale para o próximo (1 quadro de atraso) e a GPU não espera por ela.
    renderActorShadow(!aerialView, worldFrame);
    post.atmosphere(camera, time);
    post.finish(time, settle);
    if (aerialView) renderer.render(markerScene, camera);
    const speed = actors[povIndex].speed;
    lens.set({
      height, aspect: width / height, time,
      // Mira de CS2 sempre no centro; AWP e Scout sem luneta não têm mira, como no jogo.
      crosshair: inHand && !props.hideCrosshair && viewmodel.scope < 0.3 && !weaponFeel(m.units[povIndex].weapon).scope ? 1 : 0,
      spread: 4 + speed * 7 + viewmodel.punch.pitch * 260,
      scope: inHand ? THREE.MathUtils.smoothstep(viewmodel.scope, 0.6, 0.9) : 0,
      flash: firstPerson ? Math.min(1, flash * 1.6) : 0,
      smoke: firstPerson && !post.enabled ? effects.smokeAt(camera.position) : 0,
      heartbeat: view === 'GOTV_FPS' ? THREE.MathUtils.clamp(props.heartbeatIntensity, 0, 1) : 0,
      hurt: firstPerson ? hurt : 0,
    });
    renderer.render(lens.scene, lens.camera);
    if (photo) {
      // No mesmo quadro: depois dele o navegador limpa o canvas e a foto sairia preta.
      canvas.toBlob(photo, 'image/png');
      photo = null;
    }
    syncLabels(aerialView && blend > 0.6, props.xray ?? false, (props.xray && props.xrayRivals) ?? false);

    if (clip && clipTime > clip.frames[clip.frames.length - 1].t + REPLAY_TAIL_SECONDS) props.onReplayEnd?.();
    if (released) void askStickers(1)();
    gl.deleteSync(mark);
    mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    // Trocar o tamanho no meio de uma gravação cortaria o vídeo. Os quadros da tela de carregamento não contam, nem os de antes da
    // troca pedida: por eles o governador concluía que baixar não adiantava, e desistia sem ter baixado.
    if (released && !recording && !scaleDueAt && governor.frame(gap, performance.now() - began, owing)) scaleDueAt = now;
    noteFps(governor.fps);
    if (!drowned && governor.drowning) {
      drowned = true;
      props.onDrowning?.();
    }
  }

  let warm: Warmup | null = null;

  /**
   * Antes do `onReady`: ensaia tudo que a partida pode mostrar, escondido também: clarão, risco de bala, furo, fumaça, cada arma e cada
   * passo da imagem. Sem isto a tela travava no primeiro quadro e no primeiro uso de cada um. O que ainda está baixando (com teto) entra
   * no fim.
   */
  async function prepare() {
    rehearsing = true;
    loading.push(env.photos);
    const arrived = withCap(Promise.allSettled(loading), READY_CAP_MS).then(() => { if (!disposed) photosArrived(); });
    if (rehearsal.careful) await arrived;
    await rehearsal.still();
    if (disposed) return;
    // No programa do metal entra o tamanho do reflexo, e não a imagem: com um liso no lugar, os pedidos não esperam a foto do céu.
    const blank = reflection ? null : pmrem.fromScene(new THREE.Scene(), 0, 1, 200);
    if (blank) wearReflection(reflection = blank);
    await pace(true);
    const world = { scene, camera, target: post.target };
    const inHand = { scene: viewScene, camera: viewCamera, target: post.target };
    const acts: [part: number, ask: () => () => Promise<void>][] = [
      [0.5, () => post.rehearse(rehearsal)],
      [0.76, () => rehearsal.ask(world)],
      [0.8, () => rehearsal.ask(inHand)],
      [0.8, () => rehearsal.ask({ scene: markerScene, camera, target: null })],
      [0.81, () => rehearsal.ask({ scene: lens.scene, camera: lens.camera, target: null })],
      // Toda arma, na mão e no chão: a granada ou a faca que ainda não apareceu ligava um shader novo no meio do round.
      [0.83, () => rehearsal.ask(world, WEAPON_MODEL_IDS.map((id) => library.create(id).group), true)],
      [0.85, () => rehearsal.ask(inHand, WEAPON_MODEL_IDS.map((id) => handLibrary.create(id, { hands: 'TR' }).group), true)],
      [0.88, () => askStickers(Infinity)],
    ];
    // Tudo é pedido de saída. Depois de uma queda de vídeo, um grupo por vez: o próximo só é pedido com o anterior desenhado.
    const plays = acts.map(([part, ask]) => [part, rehearsal.careful ? () => ask()() : ask()] as const);
    for (const [part, play] of plays) {
      await play();
      if (disposed) return;
      lit(part);
    }
    await arrived;
    if (disposed) return;
    letGo();
    if (blank && reflection === blank) {
      wearReflection(reflection = drawnReflection());
      blank.dispose();
    }
    // O soldado ou a bomba que chegou no meio do ensaio tem programa próprio, e ainda não passou por ele.
    await rehearsal.run(world, [scene], true);
    await rehearsal.still();
    if (disposed) return;
    lit(0.9);
    renderActorShadow(true);
    await rehearsal.settled();
    if (disposed) return;
    // Três quadros inteiros ainda atrás da tela: no primeiro estreiam a sombra do mapa e o canvas, os outros dizem o que a placa aguenta.
    let cost = Infinity, seen = !document.hidden;
    for (let n = 0; n < 3; n++) {
      await rehearsal.still();
      if (disposed) return;
      rehearsing = false;
      cancelAnimationFrame(frameId);
      render(performance.now());
      rehearsing = true;
      const { ms } = await rehearsal.drain();
      if (n) cost = Math.min(cost, ms);
      seen &&= !document.hidden;
      await pace(true);
      if (disposed) return;
    }
    governor.start(cost, seen);
    const { onHeavy } = getProps();
    if (governor.heavy && onHeavy) {
      // Largar esta cena e começar a leve prende a página: também espera a entrada dos times assentar.
      await rehearsal.still();
      if (!disposed) onHeavy();
      return;
    }
    rehearsing = false;
    if (governor.scale < 1) {
      resizeDue = true;
      await rehearsal.settled();
      if (disposed) return;
    }
    released = true;
    onReady();
    warm = warmInSlices(warmItems());
  }

  /** Depois do `onReady`, uma arma por fatia ociosa: sobe as malhas que ainda não apareceram, na mão (TR e CT, com a skin do jogador) e no chão. */
  function warmItems(): WarmItem[] {
    const { weaponSticker, cosmetics } = getProps();
    const world = { scene, camera, target: post.target };
    const inHand = { scene: viewScene, camera: viewCamera, target: post.target };
    return WEAPON_MODEL_IDS.flatMap((id): WarmItem[] => [
      () => rehearsal.run(world, [library.create(id).group]),
      () => rehearsal.run(inHand, [handLibrary.create(id, { hands: 'CT', sticker: weaponSticker, cosmetics }).group]),
    ]);
  }

  frameId = requestAnimationFrame(render);

  const fileName = (extension: string) => {
    const m = getProps().match;
    return clipFileName(['rtm', mapId.slice(3), clip?.label ?? `round ${m.round}`, m.units[povIndex]?.nick ?? ''], extension);
  };

  const blips: RadarBlip[] = actors.map(() => ({ x: 0, y: 0, dx: 0, dy: 1, alive: false, seen: 1 }));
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
        b.seen = onTape ? playback.seen(i) : 1;
      });
      return blips;
    },
    clouds() {
      if (!onTape) return null;
      return [...playback.clouds.values()].map((c) => radarCloud(c, metre, c.kind !== 'smoke'));
    },
    way: (from, to) => nav.line(from, to),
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
      letGo();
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
      wall.dispose();
      props.dispose();
      effects.dispose();
      wounds.dispose();
      viewmodel.dispose();
      lens.dispose();
      models.dispose();
      actorShadow.dispose();
      post.dispose();
      env.dispose();
      disposeTree(scene);
      disposeTree(markerScene);
      disposeTree(viewScene);
      library.dispose();
      handLibrary.dispose();
      for (const s of Object.values(sideMaterials)) Object.values(s).forEach((material) => material.dispose());
      rehearsal.dispose();
      reflection?.dispose();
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
