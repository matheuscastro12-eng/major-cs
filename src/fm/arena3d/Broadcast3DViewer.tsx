import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  MAP_LAYOUTS_3D,
  THROW_SECONDS,
  angleToYaw,
  buildFloorMesh,
  buildRoundTimeline,
  buildWallMesh,
  elevationAt,
  focusAt,
  momentAt,
  normToWorld,
  sampleOperators,
  type ArenaTheme,
  type MapLayout3D,
  type Prop3D,
  type RawMesh,
} from './mapLayouts3d';
import type { MapId, RoundLog, Side } from '../types';

export type { ArenaTheme };
export type CameraMode = 'broadcast' | 'orbit' | 'clutch' | 'topdown';

export interface Broadcast3DViewerProps {
  mapId: MapId;
  round: RoundLog;
  teamAName?: string;
  teamBName?: string;
  teamATag?: string;
  teamBTag?: string;
  arenaTheme?: ArenaTheme;
  autoPlay?: boolean;
  height?: number | string;
  onClose?: () => void;
  highlightLabel?: string;
  /** Esconde o seletor interno de tema quando a tela já oferece um. */
  hideThemeSelect?: boolean;
}

interface ProjectedLabel {
  id: string;
  nick: string;
  side: Side;
  hp: number;
  alive: boolean;
  hasBomb: boolean;
  isAwp: boolean;
  isHero: boolean;
  x: number;
  y: number;
  visible: boolean;
}

const THEME_ACCENTS: Record<ArenaTheme, { bg: string; fog: string; rim: string; grid: string; label: string }> = {
  default: { bg: '#090D14', fog: '#0C121C', rim: '#F59E0B', grid: '#1E293B', label: 'Major Broadcast' },
  rio_gold: { bg: '#120D07', fog: '#1A1308', rim: '#FBBF24', grid: '#3B2C12', label: 'Rio Gold' },
  katowice_ice: { bg: '#07111A', fog: '#0A1926', rim: '#38BDF8', grid: '#16324A', label: 'Katowice Ice' },
  major_obsidian: { bg: '#07090D', fog: '#0B0E15', rim: '#C8FF2E', grid: '#1F2A18', label: 'Obsidian Lime' },
};

const SIDE_COLOR: Record<Side, number> = {
  CT: 0x38bdf8,
  T: 0xf59e0b,
};

function rawMeshToGeometry(mesh: RawMesh): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  return geo;
}

function splitWallGeometry(mesh: RawMesh): { top: THREE.BufferGeometry; side: THREE.BufferGeometry } {
  const topPos: number[] = [];
  const topNorm: number[] = [];
  const sidePos: number[] = [];
  const sideNorm: number[] = [];
  const count = mesh.faces.length;
  for (let i = 0; i < count; i++) {
    const isSide = mesh.faces[i] > 0.5;
    const pArr = isSide ? sidePos : topPos;
    const nArr = isSide ? sideNorm : topNorm;
    const b = i * 3;
    pArr.push(mesh.positions[b], mesh.positions[b + 1], mesh.positions[b + 2]);
    nArr.push(mesh.normals[b], mesh.normals[b + 1], mesh.normals[b + 2]);
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
  top.setAttribute('normal', new THREE.Float32BufferAttribute(topNorm, 3));
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
  side.setAttribute('normal', new THREE.Float32BufferAttribute(sideNorm, 3));
  return { top, side };
}

function buildPropMesh(prop: Prop3D, layout: MapLayout3D, mapId: MapId): THREE.Object3D {
  const wp = normToWorld(prop.x, prop.y);
  const baseY = elevationAt(mapId, prop.x, prop.y);
  const colorHex = prop.color ?? layout.palette.crate;
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: prop.kind === 'water' ? 0.15 : 0.72,
    metalness: prop.kind === 'wagon' || prop.kind === 'silo' || prop.kind === 'rail' || prop.kind === 'container' ? 0.45 : 0.1,
    transparent: prop.kind === 'water',
    opacity: prop.kind === 'water' ? 0.78 : 1,
  });

  let obj: THREE.Object3D;
  if (prop.kind === 'silo' || prop.kind === 'barrel' || prop.kind === 'column' || prop.kind === 'tower') {
    const geo = new THREE.CylinderGeometry(prop.w * 0.48, prop.w * 0.5, Math.max(0.5, prop.h), 14);
    obj = new THREE.Mesh(geo, mat);
    obj.position.set(wp.x, baseY + prop.h / 2, wp.z);
  } else if (prop.kind === 'dome' || prop.kind === 'fountain') {
    const geo = new THREE.SphereGeometry(prop.w * 0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    obj = new THREE.Mesh(geo, mat);
    obj.position.set(wp.x, baseY, wp.z);
  } else if (prop.kind === 'pyramid' || prop.kind === 'obelisk') {
    const geo = new THREE.ConeGeometry(prop.w * 0.55, Math.max(1, prop.h), 4);
    obj = new THREE.Mesh(geo, mat);
    obj.position.set(wp.x, baseY + prop.h / 2, wp.z);
  } else if (prop.kind === 'palm' || prop.kind === 'tree') {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.34, Math.max(2, prop.h * 0.7), 8),
      new THREE.MeshStandardMaterial({ color: '#6b4f35', roughness: 0.9 })
    );
    trunk.position.y = prop.h * 0.35;
    const crown = new THREE.Mesh(
      new THREE.DodecahedronGeometry(Math.max(1.2, prop.w * 0.55), 0),
      new THREE.MeshStandardMaterial({ color: prop.color ?? '#2e6f40', roughness: 0.85 })
    );
    crown.position.y = prop.h * 0.78;
    group.add(trunk, crown);
    group.position.set(wp.x, baseY, wp.z);
    obj = group;
  } else {
    const h = Math.max(0.18, prop.h);
    const geo = new THREE.BoxGeometry(Math.max(0.4, prop.w), h, Math.max(0.4, prop.d));
    obj = new THREE.Mesh(geo, mat);
    obj.position.set(wp.x, baseY + h / 2, wp.z);
  }

  obj.rotation.y = -(prop.rot * Math.PI) / 180;
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = prop.h > 0.4;
      child.receiveShadow = true;
    }
  });
  return obj;
}

function createOperatorModel(side: Side): {
  root: THREE.Group;
  body: THREE.Mesh;
  ring: THREE.Mesh;
  cone: THREE.Mesh;
  deadMark: THREE.Group;
} {
  const color = SIDE_COLOR[side];
  const root = new THREE.Group();

  // Floor tactical ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.55, 24),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  root.add(ring);

  // Translucent vision cone facing +Z
  const coneGeo = new THREE.ConeGeometry(2.3, 6.2, 16, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0.2, 3.1);
  const cone = new THREE.Mesh(
    coneGeo,
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })
  );
  root.add(cone);

  // Torso
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.62, 1.05, 6, 12),
    new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.25, emissive: color, emissiveIntensity: 0.18 })
  );
  body.position.y = 1.2;
  body.castShadow = true;
  root.add(body);

  // Helmet / Head
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.2 })
  );
  head.position.y = 2.25;
  head.castShadow = true;
  root.add(head);

  // Weapon barrel pointing +Z
  const gun = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.22, 1.65),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.8 })
  );
  gun.position.set(0.42, 1.45, 0.72);
  root.add(gun);

  // Eliminated X marker
  const deadMark = new THREE.Group();
  const xMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.85 });
  const bar1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.36), xMat);
  bar1.rotation.y = Math.PI / 4;
  const bar2 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.36), xMat);
  bar2.rotation.y = -Math.PI / 4;
  deadMark.add(bar1, bar2);
  deadMark.position.y = 0.14;
  deadMark.visible = false;
  root.add(deadMark);

  return { root, body, ring, cone, deadMark };
}

export function Broadcast3DViewer({
  mapId,
  round,
  teamAName = 'Time A',
  teamBName = 'Time B',
  teamATag = 'TMA',
  teamBTag = 'TMB',
  arenaTheme = 'default',
  autoPlay = true,
  height = 460,
  onClose,
  highlightLabel,
  hideThemeSelect = false,
}: Broadcast3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(autoPlay);
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1);
  const [cameraMode, setCameraMode] = useState<CameraMode>('broadcast');
  const [activeTheme, setActiveTheme] = useState<ArenaTheme>(arenaTheme);
  const [currentTime, setCurrentTime] = useState(0);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const [webglError, setWebglError] = useState<string | null>(null);

  const timeline = useMemo(() => buildRoundTimeline(mapId, round), [mapId, round]);
  const layout = MAP_LAYOUTS_3D[mapId];

  const stateRef = useRef({
    playing: autoPlay,
    speed: 1 as 0.5 | 1 | 2,
    cameraMode: 'broadcast' as CameraMode,
    time: 0,
    orbitYaw: -0.65,
    orbitPitch: 0.78,
    orbitDist: 78,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    stateRef.current.playing = playing;
  }, [playing]);
  useEffect(() => {
    stateRef.current.speed = speed;
  }, [speed]);
  useEffect(() => {
    stateRef.current.cameraMode = cameraMode;
  }, [cameraMode]);
  useEffect(() => {
    setActiveTheme(arenaTheme);
  }, [arenaTheme]);
  useEffect(() => {
    stateRef.current.time = 0;
    setCurrentTime(0);
  }, [timeline]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL indisponível neste navegador.');
      return;
    }

    setWebglError(null);
    const themeSpec = THEME_ACCENTS[activeTheme];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 460);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(themeSpec.bg);
    scene.fog = new THREE.FogExp2(themeSpec.fog, 0.0052);

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 460),
      0.5,
      450
    );
    camera.position.set(0, 62, 58);
    camera.lookAt(0, 0, 0);

    // Broadcast lighting
    const hemi = new THREE.HemisphereLight('#dce8ff', '#161b26', 0.95);
    scene.add(hemi);

    const sunAz = (layout.sun.azimuth * Math.PI) / 180;
    const sunAlt = (layout.sun.altitude * Math.PI) / 180;
    const sunDist = 110;
    const sun = new THREE.DirectionalLight(layout.sun.color, layout.sun.intensity * 1.25);
    sun.position.set(
      Math.cos(sunAz) * Math.cos(sunAlt) * sunDist,
      Math.sin(sunAlt) * sunDist,
      Math.sin(sunAz) * Math.cos(sunAlt) * sunDist
    );
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    const d = 68;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    scene.add(sun);

    const rimLight = new THREE.DirectionalLight(themeSpec.rim, 0.55);
    rimLight.position.set(-70, 45, -60);
    scene.add(rimLight);

    // Subtle tactical arena grid beneath map
    const grid = new THREE.GridHelper(160, 32, themeSpec.rim, themeSpec.grid);
    grid.position.y = -4.9;
    scene.add(grid);

    // Map Floor
    const floorGeo = rawMeshToGeometry(buildFloorMesh(mapId));
    const floorMat = new THREE.MeshStandardMaterial({
      color: layout.palette.floor,
      roughness: 0.88,
      metalness: 0.06,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Map Walls (top cap + vertical walls)
    const { top: wallTopGeo, side: wallSideGeo } = splitWallGeometry(buildWallMesh(mapId));
    const wallSideMesh = new THREE.Mesh(
      wallSideGeo,
      new THREE.MeshStandardMaterial({ color: layout.palette.wall, roughness: 0.78, metalness: 0.08 })
    );
    wallSideMesh.castShadow = true;
    wallSideMesh.receiveShadow = true;
    const wallTopMesh = new THREE.Mesh(
      wallTopGeo,
      new THREE.MeshStandardMaterial({ color: layout.palette.cap, roughness: 0.65, metalness: 0.15 })
    );
    wallTopMesh.receiveShadow = true;
    scene.add(wallSideMesh, wallTopMesh);

    // Architectural buildings around the playable lanes
    for (const b of layout.buildings) {
      const wp = normToWorld(b.x, b.y);
      const bColor = layout.palette.buildings[b.tint % layout.palette.buildings.length] ?? layout.palette.wall;
      const rColor = layout.palette.roofs[b.tint % layout.palette.roofs.length] ?? layout.palette.cap;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(b.w, b.h, b.d),
        new THREE.MeshStandardMaterial({ color: bColor, roughness: 0.82 })
      );
      mesh.position.set(wp.x, b.h / 2 - 1, wp.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(b.w + 0.35, 0.55, b.d + 0.35),
        new THREE.MeshStandardMaterial({ color: rColor, roughness: 0.6 })
      );
      roof.position.set(wp.x, b.h - 0.8, wp.z);
      scene.add(roof);
    }

    // Map Props (crates, wagons, rails, silos, arches, water, palms...)
    for (const prop of layout.props) {
      scene.add(buildPropMesh(prop, layout, mapId));
    }

    // Bombsite A & B glowing tactical zones
    for (const site of Object.values(layout.sites)) {
      const wp = normToWorld(site.x, site.y);
      const siteColor = site.site === 'A' ? 0xf59e0b : 0x38bdf8;
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(site.radius, 32),
        new THREE.MeshBasicMaterial({ color: siteColor, transparent: true, opacity: 0.14, side: THREE.DoubleSide })
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(wp.x, site.elevation + 0.12, wp.z);
      scene.add(disc);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(site.radius - 0.35, site.radius, 36),
        new THREE.MeshBasicMaterial({ color: siteColor, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(wp.x, site.elevation + 0.15, wp.z);
      scene.add(ring);

      const pLight = new THREE.PointLight(siteColor, 1.4, 24);
      pLight.position.set(wp.x, site.elevation + 5.5, wp.z);
      scene.add(pLight);
    }

    // 10 Stylized Operators
    const opModels = new Map<string, ReturnType<typeof createOperatorModel>>();
    for (const track of timeline.tracks) {
      const model = createOperatorModel(track.side);
      scene.add(model.root);
      opModels.set(track.playerId, model);
    }

    // Dynamic effects layer (tracers, smokes, flashes, molotovs, planted C4)
    const fxGroup = new THREE.Group();
    scene.add(fxGroup);

    // Planted C4 beacon
    const c4Group = new THREE.Group();
    const c4Core = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.35, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.4 })
    );
    const c4Wave = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1.25, 28),
      new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    c4Wave.rotation.x = -Math.PI / 2;
    c4Wave.position.y = 0.22;
    const c4Light = new THREE.PointLight(0xff3b5c, 2.2, 18);
    c4Light.position.y = 1.5;
    c4Group.add(c4Core, c4Wave, c4Light);
    c4Group.visible = false;
    scene.add(c4Group);

    // Orbit mouse controls
    const dom = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      stateRef.current.dragging = true;
      stateRef.current.lastX = e.clientX;
      stateRef.current.lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!stateRef.current.dragging) return;
      const dx = e.clientX - stateRef.current.lastX;
      const dy = e.clientY - stateRef.current.lastY;
      stateRef.current.lastX = e.clientX;
      stateRef.current.lastY = e.clientY;
      stateRef.current.orbitYaw -= dx * 0.008;
      stateRef.current.orbitPitch = Math.max(0.28, Math.min(1.45, stateRef.current.orbitPitch + dy * 0.007));
      if (stateRef.current.cameraMode !== 'orbit') setCameraMode('orbit');
    };
    const onPointerUp = () => {
      stateRef.current.dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      stateRef.current.orbitDist = Math.max(28, Math.min(130, stateRef.current.orbitDist + e.deltaY * 0.06));
      if (stateRef.current.cameraMode !== 'orbit') setCameraMode('orbit');
    };
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(200, container.clientWidth);
      const h = Math.max(200, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Clear helper for transient FX
    const clearFx = () => {
      while (fxGroup.children.length > 0) {
        const child = fxGroup.children.pop()!;
        child.traverse((node) => {
          if (node instanceof THREE.Mesh || node instanceof THREE.Line) {
            node.geometry.dispose();
            if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose());
            else node.material.dispose();
          }
        });
      }
    };

    let rafId = 0;
    let lastTs = performance.now();
    let labelTick = 0;
    const camTarget = new THREE.Vector3(0, 0, 0);
    const camPos = new THREE.Vector3(0, 62, 58);

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const st = stateRef.current;
      if (st.playing) {
        st.time += dt * st.speed;
        if (st.time > timeline.duration) st.time = 0;
      }

      const ops = sampleOperators(timeline, st.time);
      for (const op of ops) {
        const model = opModels.get(op.playerId);
        if (!model) continue;
        const wp = normToWorld(op.x, op.y);
        const y = elevationAt(mapId, op.x, op.y);
        model.root.position.set(wp.x, y, wp.z);
        model.root.rotation.y = angleToYaw(op.angle);
        model.body.visible = op.alive;
        model.ring.visible = op.alive;
        model.cone.visible = op.alive;
        model.deadMark.visible = !op.alive;
      }

      // Rebuild transient FX (tracers, utility, grenades)
      clearFx();

      // Kill tracers (visible 0.55s around kill time)
      for (const k of timeline.kills) {
        const age = st.time - k.at;
        if (age >= -0.05 && age <= 0.55) {
          const pFrom = normToWorld(k.from.x, k.from.y);
          const pTo = normToWorld(k.to.x, k.to.y);
          const yFrom = elevationAt(mapId, k.from.x, k.from.y) + 1.5;
          const yTo = elevationAt(mapId, k.to.x, k.to.y) + 1.4;
          const alpha = Math.max(0, 1 - Math.abs(age) / 0.55);
          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(pFrom.x, yFrom, pFrom.z),
            new THREE.Vector3(pTo.x, yTo, pTo.z),
          ]);
          const lineMat = new THREE.LineBasicMaterial({
            color: k.event.headshot ? 0xff3b5c : 0xfef08a,
            transparent: true,
            opacity: alpha,
          });
          fxGroup.add(new THREE.Line(lineGeo, lineMat));

          // Impact burst
          const burst = new THREE.Mesh(
            new THREE.SphereGeometry(0.45 + (1 - alpha) * 0.9, 10, 8),
            new THREE.MeshBasicMaterial({ color: k.event.headshot ? 0xff3b5c : 0xf59e0b, transparent: true, opacity: alpha * 0.75 })
          );
          burst.position.set(pTo.x, yTo, pTo.z);
          fxGroup.add(burst);
        }
      }

      // Utility (smokes, flashes, molotovs, HE)
      for (const u of timeline.utility) {
        const throwStart = u.at - THROW_SECONDS;
        if (st.time >= throwStart && st.time < u.at) {
          const p = (st.time - throwStart) / THROW_SECONDS;
          const o = normToWorld(u.origin.x, u.origin.y);
          const dest = normToWorld(u.x, u.y);
          const arcY = elevationAt(mapId, u.x, u.y) + 1.5 + Math.sin(p * Math.PI) * 5.2;
          const nade = new THREE.Mesh(
            new THREE.SphereGeometry(0.32, 8, 8),
            new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
          );
          nade.position.set(o.x + (dest.x - o.x) * p, arcY, o.z + (dest.z - o.z) * p);
          fxGroup.add(nade);
        } else if (st.time >= u.at && st.time <= u.end) {
          const wp = normToWorld(u.x, u.y);
          const y = elevationAt(mapId, u.x, u.y);
          const life = (st.time - u.at) / Math.max(0.1, u.end - u.at);
          if (u.type === 'smoke') {
            const grow = Math.min(1, (st.time - u.at) / 0.9);
            const fade = life > 0.85 ? (1 - life) / 0.15 : 1;
            const r = Math.max(2.6, u.radius * 0.65) * grow;
            const smokeGroup = new THREE.Group();
            const mat = new THREE.MeshStandardMaterial({
              color: u.side === 'CT' ? 0x94a3b8 : 0xcbd5e1,
              roughness: 0.95,
              transparent: true,
              opacity: 0.56 * fade,
            });
            const offsets = [
              [0, r * 0.65, 0, 1],
              [r * 0.5, r * 0.45, r * 0.3, 0.72],
              [-r * 0.45, r * 0.5, -r * 0.35, 0.76],
              [0.2, r * 0.95, -0.25, 0.62],
            ];
            for (const [ox, oy, oz, sc] of offsets) {
              const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r * sc, 1), mat);
              puff.position.set(ox, oy + Math.sin(now * 0.002 + ox) * 0.18, oz);
              smokeGroup.add(puff);
            }
            smokeGroup.position.set(wp.x, y, wp.z);
            fxGroup.add(smokeGroup);
          } else if (u.type === 'molotov') {
            const pulse = 0.88 + Math.sin(now * 0.015) * 0.14;
            const fire = new THREE.Mesh(
              new THREE.CircleGeometry(Math.max(2.2, u.radius * 0.6) * pulse, 20),
              new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.68, side: THREE.DoubleSide })
            );
            fire.rotation.x = -Math.PI / 2;
            fire.position.set(wp.x, y + 0.18, wp.z);
            fxGroup.add(fire);
          } else if (u.type === 'flash' || u.type === 'he') {
            const fade = Math.max(0, 1 - life);
            const flash = new THREE.Mesh(
              new THREE.SphereGeometry(2.8 * (0.4 + life), 12, 10),
              new THREE.MeshBasicMaterial({
                color: u.type === 'flash' ? 0xffffff : 0xf97316,
                transparent: true,
                opacity: fade * 0.78,
              })
            );
            flash.position.set(wp.x, y + 2.4, wp.z);
            fxGroup.add(flash);
          }
        }
      }

      // Planted C4 pulse
      if (timeline.plantAt !== null && timeline.bombSpot && st.time >= timeline.plantAt) {
        const bp = normToWorld(timeline.bombSpot.x, timeline.bombSpot.y);
        const by = elevationAt(mapId, timeline.bombSpot.x, timeline.bombSpot.y);
        c4Group.visible = true;
        c4Group.position.set(bp.x, by + 0.2, bp.z);
        const wave = ((now * 0.0022) % 1);
        c4Wave.scale.setScalar(1 + wave * 3.4);
        (c4Wave.material as THREE.MeshBasicMaterial).opacity = (1 - wave) * 0.85;
      } else {
        c4Group.visible = false;
      }

      // Camera positioning (4 live broadcast modes)
      const focus = focusAt(timeline, st.time, ops);
      const fw = normToWorld(focus.x, focus.y);
      const desiredTarget = new THREE.Vector3(fw.x, 1.5, fw.z);
      const desiredPos = new THREE.Vector3();

      if (st.cameraMode === 'broadcast') {
        const pan = Math.sin(st.time * 0.28) * 9;
        desiredPos.set(fw.x * 0.45 + pan, 56, fw.z * 0.45 + 52);
        desiredTarget.set(fw.x * 0.65, 1.2, fw.z * 0.65);
      } else if (st.cameraMode === 'orbit') {
        desiredTarget.set(0, 1.5, 0);
        desiredPos.set(
          Math.cos(st.orbitYaw) * Math.cos(st.orbitPitch) * st.orbitDist,
          Math.sin(st.orbitPitch) * st.orbitDist,
          Math.sin(st.orbitYaw) * Math.cos(st.orbitPitch) * st.orbitDist
        );
      } else if (st.cameraMode === 'clutch') {
        const hero = ops.find((o) => o.playerId === timeline.heroId && o.alive) ?? ops.find((o) => o.alive) ?? ops[0];
        if (hero) {
          const hw = normToWorld(hero.x, hero.y);
          const hy = elevationAt(mapId, hero.x, hero.y);
          desiredTarget.set(hw.x, hy + 1.8, hw.z);
          desiredPos.set(hw.x - 16, hy + 21, hw.z + 18);
        }
      } else {
        desiredTarget.set(0, 0, 0);
        desiredPos.set(0, 108, 12);
      }

      camTarget.lerp(desiredTarget, 0.08);
      camPos.lerp(desiredPos, 0.08);
      camera.position.copy(camPos);
      camera.lookAt(camTarget);

      renderer.render(scene, camera);

      // Update projected HTML labels & HUD clock (~15fps to stay super crisp & light)
      labelTick++;
      if (labelTick % 4 === 0) {
        const w = container.clientWidth || 800;
        const h = container.clientHeight || 460;
        const nextLabels: ProjectedLabel[] = ops.map((op) => {
          const wp = normToWorld(op.x, op.y);
          const y = elevationAt(mapId, op.x, op.y) + 3.2;
          const v = new THREE.Vector3(wp.x, y, wp.z).project(camera);
          const visible = v.z < 1 && v.x >= -1.05 && v.x <= 1.05 && v.y >= -1.05 && v.y <= 1.05;
          return {
            id: op.playerId,
            nick: op.nick,
            side: op.side,
            hp: op.hp,
            alive: op.alive,
            hasBomb: op.hasBomb,
            isAwp: op.weapon === 'awp',
            isHero: op.playerId === timeline.heroId,
            x: ((v.x + 1) / 2) * w,
            y: ((-v.y + 1) / 2) * h,
            visible,
          };
        });
        setLabels(nextLabels);
        setCurrentTime(st.time);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      clearFx();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, [mapId, timeline, layout, activeTheme]);

  const moment = useMemo(() => momentAt(timeline, currentTime), [timeline, currentTime]);
  const visibleKills = useMemo(
    () => timeline.kills.filter((k) => k.at <= currentTime + 0.05).slice(-5),
    [timeline, currentTime]
  );

  const roster = useMemo(() => new Map(timeline.tracks.map((t) => [t.playerId, t])), [timeline]);

  const handleScrub = (val: number) => {
    stateRef.current.time = val;
    setCurrentTime(val);
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        background: '#080B11',
        borderRadius: 12,
        overflow: 'hidden',
        border: '1px solid rgba(255,255,255,0.12)',
        boxShadow: '0 20px 50px rgba(0,0,0,0.55)',
      }}
    >
      {/* 3D WebGL Canvas Mount */}
      <div ref={mountRef} style={{ width: '100%', height: '100%', cursor: cameraMode === 'orbit' ? 'grab' : 'default' }} />

      {/* WebGL Fallback */}
      {webglError && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#0B1018',
            color: '#E2E8F0',
            padding: 24,
            textAlign: 'center',
          }}
        >
          <div style={{ fontWeight: 800, fontSize: 16, color: '#F59E0B', marginBottom: 6 }}>
            3D Broadcast Replay — Modo Compatibilidade
          </div>
          <div style={{ fontSize: 13, color: '#94A3B8', maxWidth: 420 }}>{webglError}</div>
        </div>
      )}

      {/* Projected 3D -> 2D Operator Labels */}
      {!webglError && (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
          {labels
            .filter((l) => l.visible && l.alive)
            .map((l) => (
              <div
                key={l.id}
                style={{
                  position: 'absolute',
                  left: l.x,
                  top: l.y,
                  transform: 'translate(-50%, -100%)',
                  background: 'rgba(8, 12, 18, 0.84)',
                  border: `1px solid ${l.side === 'CT' ? 'rgba(56,189,248,0.65)' : 'rgba(245,158,11,0.72)'}`,
                  borderRadius: 4,
                  padding: '2px 5px',
                  fontSize: 10,
                  lineHeight: 1.15,
                  color: '#F8FAFC',
                  whiteSpace: 'nowrap',
                  boxShadow: l.isHero ? '0 0 10px rgba(200,255,46,0.45)' : '0 2px 6px rgba(0,0,0,0.5)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700, fontFamily: 'monospace' }}>
                  <span style={{ color: l.side === 'CT' ? '#38BDF8' : '#F59E0B' }}>{l.nick}</span>
                  {l.hasBomb && <span style={{ color: '#FF3B5C', fontWeight: 900 }}>C4</span>}
                  {l.isAwp && <span style={{ color: '#C8FF2E', fontWeight: 800 }}>AWP</span>}
                </div>
                <div style={{ height: 2, background: 'rgba(255,255,255,0.16)', marginTop: 2, borderRadius: 2 }}>
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(100, l.hp))}%`,
                      height: '100%',
                      background: l.hp > 50 ? '#4ADE80' : l.hp > 25 ? '#FBBF24' : '#EF4444',
                      borderRadius: 2,
                    }}
                  />
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Top Broadcast HUD */}
      <div
        className="v3-top"
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          right: 12,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 10,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: 'rgba(9, 13, 20, 0.88)',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: 8,
            padding: '6px 12px',
            backdropFilter: 'blur(8px)',
            pointerEvents: 'auto',
          }}
        >
          <span
            style={{
              background: '#C8FF2E',
              color: '#090D14',
              fontSize: 10,
              fontWeight: 900,
              letterSpacing: 0.8,
              padding: '2px 6px',
              borderRadius: 4,
            }}
          >
            3D REPLAY
          </span>
          <span style={{ fontWeight: 800, fontSize: 13, color: '#F8FAFC', letterSpacing: 0.5 }}>
            {layout.label.toUpperCase()} · R{round.number}
          </span>
          <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#94A3B8' }}>
            {teamATag} <strong style={{ color: '#F8FAFC' }}>{round.score[0]}:{round.score[1]}</strong> {teamBTag}
          </span>
          <span
            style={{
              fontFamily: 'monospace',
              fontWeight: 800,
              fontSize: 12,
              color: moment.bombTimer ? '#FF3B5C' : '#E2E8F0',
              background: moment.bombTimer ? 'rgba(255,59,92,0.16)' : 'rgba(255,255,255,0.06)',
              padding: '2px 7px',
              borderRadius: 4,
            }}
          >
            {moment.bombTimer ? `C4 ${moment.clock}` : moment.clock}
          </span>
          {highlightLabel && (
            <span className="v3-highlight" style={{ fontSize: 11, fontWeight: 700, color: '#F59E0B' }}>★ {highlightLabel}</span>
          )}
        </div>

        {/* Live Killfeed */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              style={{
                pointerEvents: 'auto',
                background: 'rgba(15,23,42,0.9)',
                border: '1px solid rgba(255,255,255,0.18)',
                color: '#F8FAFC',
                borderRadius: 6,
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Fechar 3D ✕
            </button>
          )}
          {visibleKills.map((k, idx) => (
            <div
              key={`${k.event.killerId}-${k.event.victimId}-${idx}`}
              style={{
                background: 'rgba(9, 13, 20, 0.85)',
                borderLeft: `3px solid ${k.event.headshot ? '#FF3B5C' : '#F59E0B'}`,
                borderRadius: 4,
                padding: '3px 8px',
                fontSize: 11,
                fontFamily: 'monospace',
                color: '#F1F5F9',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span style={{ color: roster.get(k.event.killerId)?.side === 'CT' ? '#38BDF8' : '#F59E0B', fontWeight: 700 }}>
                {roster.get(k.event.killerId)?.nick}
              </span>
              <span style={{ color: '#94A3B8', fontSize: 10 }}>
                [{k.event.weapon.toUpperCase()}{k.event.headshot ? ' HS' : ''}]
              </span>
              <span style={{ color: roster.get(k.event.killerId)?.side === 'CT' ? '#F59E0B' : '#38BDF8' }}>
                {roster.get(k.event.victimId)?.nick}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Broadcast Controls */}
      <div
        style={{
          position: 'absolute',
          left: 12,
          right: 12,
          bottom: 12,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          background: 'rgba(9, 13, 20, 0.9)',
          border: '1px solid rgba(255,255,255,0.14)',
          borderRadius: 10,
          padding: '8px 12px',
          backdropFilter: 'blur(8px)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            style={{
              background: '#C8FF2E',
              color: '#090D14',
              border: 'none',
              borderRadius: 6,
              padding: '5px 12px',
              fontSize: 11,
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            {playing ? 'PAUSAR' : 'PLAY'}
          </button>
          {([0.5, 1, 2] as const).map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSpeed(sp)}
              style={{
                background: speed === sp ? 'rgba(245,158,11,0.22)' : 'rgba(255,255,255,0.06)',
                color: speed === sp ? '#F59E0B' : '#CBD5E1',
                border: `1px solid ${speed === sp ? '#F59E0B' : 'rgba(255,255,255,0.1)'}`,
                borderRadius: 5,
                padding: '4px 8px',
                fontSize: 11,
                fontWeight: 700,
                fontFamily: 'monospace',
                cursor: 'pointer',
              }}
            >
              {sp}x
            </button>
          ))}
        </div>

        {/* Scrubber */}
        <div style={{ flex: 1, minWidth: 140, display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, timeline.duration)}
            step={0.05}
            value={currentTime}
            onChange={(e) => handleScrub(Number(e.target.value))}
            style={{ width: '100%', accentColor: '#C8FF2E', cursor: 'pointer' }}
          />
          <span style={{ fontFamily: 'monospace', fontSize: 11, color: '#94A3B8', minWidth: 42 }}>
            {currentTime.toFixed(1)}s
          </span>
        </div>

        {/* 4 Broadcast Cameras */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
          {(
            [
              ['broadcast', 'Broadcast'],
              ['orbit', 'Orbit 3D'],
              ['clutch', 'Clutch Cam'],
              ['topdown', 'Tática'],
            ] as [CameraMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setCameraMode(mode)}
              style={{
                background: cameraMode === mode ? 'rgba(56,189,248,0.22)' : 'rgba(255,255,255,0.05)',
                color: cameraMode === mode ? '#38BDF8' : '#CBD5E1',
                border: `1px solid ${cameraMode === mode ? '#38BDF8' : 'rgba(255,255,255,0.1)'}`,
                borderRadius: 5,
                padding: '4px 8px',
                fontSize: 10,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
          {!hideThemeSelect && <select
            aria-label="Tema de Arena 3D"
            value={activeTheme}
            onChange={(e) => setActiveTheme(e.target.value as ArenaTheme)}
            style={{
              background: '#111827',
              color: '#E2E8F0',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 5,
              padding: '4px 6px',
              fontSize: 10,
              fontWeight: 700,
            }}
          >
            {(Object.keys(THEME_ACCENTS) as ArenaTheme[]).map((k) => (
              <option key={k} value={k}>
                {THEME_ACCENTS[k].label}
              </option>
            ))}
          </select>}
        </div>
      </div>

      {/* Matchup caption */}
      <div
        className="v3-caption"
        style={{
          position: 'absolute',
          left: 14,
          bottom: 62,
          fontSize: 11,
          color: 'rgba(226,232,240,0.72)',
          pointerEvents: 'none',
          fontWeight: 600,
        }}
      >
        {teamAName} vs {teamBName} · {layout.tagline}
      </div>
    </div>
  );
}
