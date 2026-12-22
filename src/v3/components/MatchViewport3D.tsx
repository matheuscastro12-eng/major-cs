import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import * as THREE from 'three';
import { loadMapAssets, MAP_UNIT_POSITIONS } from '../data/maps.ts';
import type { MapAssets } from '../data/maps.ts';
import { getUnitPosition } from '../engine/liveMatch.ts';
import type { LiveMatchState, MapId, MapMeta } from '../types.ts';

export interface MatchViewport3DProps {
  /** Fonte única da verdade. O viewport só desenha; quem avança a partida é o pai. */
  match: LiveMatchState;
  /**
   * Chamado ~15x por segundo com o tempo real decorrido, nunca em pausa. Uso típico:
   * `(dt, meta) => setMatch((m) => tickLiveMatch(m, dt, meta))`. A velocidade 1x/2x/4x já é
   * aplicada em tickLiveMatch, então não multiplique o dt.
   */
  onAdvance?: (dtSec: number, meta: MapMeta) => void;
  className?: string;
  style?: CSSProperties;
}

const COLOR = { TR: 0xe3b23c, CT: 0x4c8dff } as const;
const CSS_COLOR = { TR: '#E3B23C', CT: '#4C8DFF' } as const;
const ADVANCE_INTERVAL = 1 / 15;
/** Salto maior que isto é troca de round, não movimento. */
const TELEPORT_DISTANCE = 14;
const MAX_TRACERS = 4;
const UP = new THREE.Vector3(0, 1, 0);

const LABEL_CSS = 'position:absolute;left:0;top:0;white-space:nowrap;padding:1px 6px;background:rgba(11,13,17,.86);'
  + "pointer-events:none;font:600 11px/16px 'IBM Plex Mono',ui-monospace,monospace;will-change:transform;";

interface SceneHandle {
  dispose: () => void;
}

interface LabelEntry {
  el: HTMLSpanElement;
  anchor: THREE.Object3D;
  height: number;
}

function parseMesh(buffer: ArrayBuffer): THREE.BufferGeometry {
  const [nv, nt] = new Uint32Array(buffer, 0, 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buffer, 8, nv * 3), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buffer, 8 + nv * 12, nv * 2), 2));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(buffer, 8 + nv * 20, nt * 3), 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** O y dos landmarks é o centro do volume do callout. Procura o chão logo abaixo, uma vez por mapa. */
function findGround(mesh: THREE.Mesh, meta: MapMeta): Map<string, number> {
  const raycaster = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const ground = new Map<string, number>();
  for (const [name, p] of Object.entries(meta.landmarks)) {
    raycaster.set(new THREE.Vector3(p.x, p.y + 0.3, p.z), down);
    raycaster.far = 4.5;
    ground.set(name, raycaster.intersectObject(mesh, false)[0]?.point.y ?? p.y - 1.3);
  }
  return ground;
}

function createScene(
  host: HTMLDivElement,
  { meta, buffer }: MapAssets,
  radar: THREE.Texture,
  mapId: MapId,
  getMatch: () => LiveMatchState,
  getOnAdvance: () => MatchViewport3DProps['onAdvance'],
  onReady: () => void,
): SceneHandle {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  // O r188 removeu PCFSoftShadowMap: ele avisa no console e vira PCFShadowMap, que já é suave.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';
  host.append(canvas);

  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  host.append(overlay);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 700);

  // ── Mapa ──
  const [minX, minY, minZ] = meta.bounds.min;
  const [maxX, , maxZ] = meta.bounds.max;
  const sizeX = maxX - minX;
  const sizeZ = maxZ - minZ;
  const mapCenter = new THREE.Vector3((minX + maxX) / 2, 4, (minZ + maxZ) / 2);
  const radius = Math.hypot(sizeX, sizeZ) / 2;

  radar.colorSpace = THREE.SRGBColorSpace;
  radar.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mapMesh = new THREE.Mesh(
    parseMesh(buffer),
    new THREE.MeshStandardMaterial({
      map: radar, emissiveMap: radar, emissive: 0xffffff, emissiveIntensity: 0.28,
      roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide,
    }),
  );
  mapMesh.castShadow = true;
  mapMesh.receiveShadow = true;
  scene.add(mapMesh);
  const ground = findGround(mapMesh, meta);
  const groundOf = (name: string) => ground.get(name) ?? 0;

  scene.add(new THREE.HemisphereLight(0xfff7ea, 0xb2cbff, 2.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.position.copy(mapCenter).add(new THREE.Vector3(48, 62, 30));
  sun.target.position.copy(mapCenter);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: 84 + radius * 2 });
  sun.shadow.normalBias = 0.065;
  // Só a arquitetura projeta sombra, e ela não se move.
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0xbcdcff, 0.6);
  fill.position.set(-32, 28, -35);
  scene.add(fill);

  const gridSize = Math.ceil(Math.max(sizeX, sizeZ) / 10) * 10 + 20;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(gridSize, gridSize), new THREE.MeshBasicMaterial({ color: 0x11151d }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(mapCenter.x, minY - 0.6, mapCenter.z);
  const grid = new THREE.GridHelper(gridSize, gridSize / 2, 0x354052, 0x222a37);
  grid.position.set(mapCenter.x, minY - 0.5, mapCenter.z);
  scene.add(floor, grid);

  // ── Peças reutilizadas ──
  const flat = (color: number, opacity = 1, onTop = false) => new THREE.MeshBasicMaterial({
    color, opacity, transparent: opacity < 1 || onTop, depthWrite: opacity === 1 && !onTop, depthTest: !onTop, side: THREE.DoubleSide,
  });
  const labels: LabelEntry[] = [];
  function addLabel(anchor: THREE.Object3D, height: number, className: string): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = `v3-label ${className}`;
    el.style.cssText = LABEL_CSS;
    overlay.append(el);
    labels.push({ el, anchor, height });
    return el;
  }

  // ── Bombs ──
  const positions = MAP_UNIT_POSITIONS[mapId];
  for (const site of ['A', 'B'] as const) {
    const name = site === 'A' ? positions.siteA : positions.siteB;
    const p = meta.landmarks[name];
    const marker = new THREE.Group();
    marker.position.set(p.x, groundOf(name), p.z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.65, 48), flat(0xff6a1a, 0.55, true));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.15;
    ring.renderOrder = 2;
    marker.add(ring);
    scene.add(marker);
    const el = addLabel(marker, 7, 'v3-label-site');
    el.textContent = `SITE ${site}`;
    el.style.cssText += "color:#FF6A1A;border:1px solid #FF6A1A;font:400 18px/22px 'Bebas Neue',Impact,sans-serif;letter-spacing:.04em";
  }

  // ── Jogadores ──
  const ringGeometry = new THREE.RingGeometry(1.2, 1.45, 32);
  const bodyGeometry = new THREE.CapsuleGeometry(0.62, 1.2, 4, 14);
  const headGeometry = new THREE.SphereGeometry(0.46, 14, 10);
  const coneGeometry = new THREE.CircleGeometry(5.4, 20, Math.PI / 2 - 0.42, 0.84);
  const sideMaterials = {
    TR: { solid: flat(COLOR.TR, 1, true), cone: flat(COLOR.TR, 0.26, true) },
    CT: { solid: flat(COLOR.CT, 1, true), cone: flat(COLOR.CT, 0.26, true) },
  };
  const headMaterial = flat(0xf2f0ea, 1, true);
  const actors = getMatch().units.map(() => {
    const group = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number, order: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = y;
      mesh.renderOrder = order;
      group.add(mesh);
      return mesh;
    };
    // O material definitivo vem em syncUnits, porque o lado troca no intervalo.
    const ring = add(ringGeometry, sideMaterials.TR.solid, 0.2, 3);
    ring.rotation.x = -Math.PI / 2;
    const cone = add(coneGeometry, sideMaterials.TR.cone, 0.35, 3);
    // Deitado, o setor aponta para +Z, a frente do grupo.
    cone.rotation.x = Math.PI / 2;
    const body = add(bodyGeometry, sideMaterials.TR.solid, 1.45, 4);
    add(headGeometry, headMaterial, 2.95, 5);
    scene.add(group);
    return {
      group, ring, cone, body, placed: false,
      target: new THREE.Vector3(),
      label: addLabel(group, 4, 'v3-label-unit'),
    };
  });

  // ── Smokes e molotov ──
  const puffGeometry = new THREE.SphereGeometry(1, 16, 12);
  const smokeMaterials = [flat(0xe0e8ef, 0.24), flat(0xb1c2d4, 0.24)];
  const smokes = new THREE.Group();
  scene.add(smokes);
  let smokeKey = '';
  function syncSmokes(names: string[]): void {
    const key = names.join();
    if (key === smokeKey) return;
    smokeKey = key;
    // Geometria e materiais são compartilhados; sair do grupo basta.
    smokes.clear();
    for (const name of names) {
      const p = meta.landmarks[name];
      const cloud = new THREE.Group();
      cloud.position.set(p.x, groundOf(name), p.z);
      for (let i = 0; i < 13; i++) {
        const angle = i * 2.4;
        const reach = i === 0 ? 0 : 1 + (i % 3) * 0.45;
        const puff = new THREE.Mesh(puffGeometry, smokeMaterials[i % 2]);
        puff.position.set(Math.cos(angle) * reach, 1.5 + (i % 4) * 0.62, Math.sin(angle) * reach);
        puff.scale.setScalar(1.75 + (i % 3) * 0.22);
        cloud.add(puff);
      }
      smokes.add(cloud);
    }
  }

  const fire = new THREE.Group();
  const flameMaterials = [flat(0xff5a08, 0.78), flat(0xffb122, 0.78)];
  const flames = Array.from({ length: 18 }, (_, i) => {
    const flame = new THREE.Mesh(puffGeometry, flameMaterials[i % 2]);
    flame.position.set(Math.sin(i * 4) * (i / 7), 0.5, Math.cos(i * 4) * (i / 7));
    fire.add(flame);
    return flame;
  });
  const fireLight = new THREE.PointLight(0xff6000, 160, 16);
  fireLight.position.y = 2;
  fire.add(fireLight);
  scene.add(fire);

  // ── C4 ──
  const beacon = new THREE.Group();
  const beaconMaterial = flat(0xe23b32, 1, true);
  const beaconCore = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.7), beaconMaterial);
  beaconCore.position.y = 0.4;
  beaconCore.renderOrder = 6;
  const pulseMaterial = flat(0xe23b32, 0.8, true);
  const pulse = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 40), pulseMaterial);
  pulse.rotation.x = -Math.PI / 2;
  pulse.position.y = 0.25;
  pulse.renderOrder = 6;
  const beaconLight = new THREE.PointLight(0xe23b32, 60, 14);
  beaconLight.position.y = 1.6;
  beacon.add(beaconCore, pulse, beaconLight);
  scene.add(beacon);

  // ── Traçantes ──
  const haloGeometry = new THREE.CylinderGeometry(0.16, 0.16, 1, 8);
  const tracers = Array.from({ length: MAX_TRACERS }, () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffed85, transparent: true, depthTest: false, depthWrite: false }));
    line.frustumCulled = false;
    line.renderOrder = 8;
    const haloMaterial = flat(0xff930e, 0.4, true);
    const halo = new THREE.Mesh(haloGeometry, haloMaterial);
    halo.renderOrder = 7;
    scene.add(line, halo);
    return { line, halo, haloMaterial };
  });

  // ── Câmera ──
  const goal = { yaw: 0, pitch: 0, distance: 1, center: new THREE.Vector3() };
  const view = { yaw: 0, pitch: 0, distance: 0, center: new THREE.Vector3() };
  let zoom = 1;
  let cameraMode: LiveMatchState['cameraMode'] | null = null;
  let cameraSite: string | null = null;

  function framing(mode: LiveMatchState['cameraMode'], site: 'A' | 'B') {
    if (mode === 'broadcast') {
      const name = site === 'A' ? positions.siteA : positions.siteB;
      const p = meta.landmarks[name];
      return { center: new THREE.Vector3(p.x, groundOf(name) + 1.5, p.z), distance: radius * 0.86 };
    }
    // Distância em que a caixa do mapa cabe na altura e na largura da tela.
    const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const fitHeight = (sizeZ * 0.5 * Math.sin(1.08)) / halfV + sizeZ * 0.25;
    const fitWidth = (sizeX * 0.5) / (halfV * camera.aspect) + sizeZ * 0.25;
    return { center: mapCenter.clone(), distance: Math.max(fitHeight, fitWidth) * 1.06 };
  }

  function syncCamera(match: LiveMatchState): void {
    const site = match.c4Site ?? match.targetSite;
    if (match.cameraMode !== cameraMode) {
      cameraMode = match.cameraMode;
      zoom = 1;
      goal.yaw = cameraMode === 'broadcast' ? 1.05 : -0.16;
      goal.pitch = cameraMode === 'broadcast' ? 0.62 : 1.08;
      cameraSite = null;
    }
    if (cameraSite === site) return;
    cameraSite = site;
    Object.assign(goal, framing(match.cameraMode, site));
  }

  const onPointerDown = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    goal.yaw -= e.movementX * 0.007;
    goal.pitch = THREE.MathUtils.clamp(goal.pitch + e.movementY * 0.006, 0.18, 1.5);
  };
  const onPointerEnd = () => {
    canvas.style.cursor = 'grab';
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.001), 0.35, 2);
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('lostpointercapture', onPointerEnd);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  let width = 0;
  let height = 0;
  const resize = () => {
    width = host.clientWidth;
    height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    cameraSite = null;
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  // ── Quadro a quadro ──
  function syncUnits(match: LiveMatchState, dt: number): void {
    match.units.forEach((unit, i) => {
      const actor = actors[i];
      if (!actor) return;
      actor.group.visible = unit.alive;
      if (!unit.alive) {
        actor.placed = false;
        return;
      }
      const frame = match.replayFrame?.units[i];
      const { x, z } = frame ? {x:frame[0],z:frame[2]} : getUnitPosition(unit, meta);
      const y = frame?.[1] ?? THREE.MathUtils.lerp(groundOf(unit.originLandmark), groundOf(unit.targetLandmark), unit.progress);
      // Afasta quem divide o mesmo landmark.
      actor.target.set(x + Math.cos(i * 2.4) * 1.3, y, z + Math.sin(i * 2.4) * 1.3);
      const jumped = actor.group.position.distanceTo(actor.target) > TELEPORT_DISTANCE;
      if (!actor.placed || jumped) {
        actor.group.position.copy(actor.target);
        actor.placed = true;
      } else {
        actor.group.position.lerp(actor.target, 1 - Math.exp(-dt * 10));
      }

      actor.ring.material = actor.body.material = sideMaterials[unit.side].solid;
      actor.cone.material = sideMaterials[unit.side].cone;

      const text = `${unit.nick} ${unit.hp}`;
      if (actor.label.textContent !== text || actor.label.dataset.side !== unit.side) {
        actor.label.textContent = text;
        actor.label.dataset.side = unit.side;
        actor.label.style.color = CSS_COLOR[unit.side];
        actor.label.style.borderBottom = `2px solid ${CSS_COLOR[unit.side]}`;
      }
    });

    // Quem anda olha para onde vai; quem segura posição olha para o inimigo mais próximo.
    match.units.forEach((unit, i) => {
      const actor = actors[i];
      if (!actor || !unit.alive) return;
      let look: { x: number; z: number } | null = null;
      if (unit.progress < 1) {
        look = meta.landmarks[unit.targetLandmark];
      } else {
        let best = Infinity;
        match.units.forEach((other, j) => {
          if (!other.alive || other.side === unit.side || !actors[j]) return;
          const d = actors[j].group.position.distanceToSquared(actor.group.position);
          if (d < best) {
            best = d;
            look = actors[j].group.position;
          }
        });
      }
      if (!look) return;
      const heading = Math.atan2(look.x - actor.group.position.x, look.z - actor.group.position.z);
      const turn = Math.atan2(Math.sin(heading - actor.group.rotation.y), Math.cos(heading - actor.group.rotation.y));
      actor.group.rotation.y += turn * (1 - Math.exp(-dt * 7));
    });
  }

  function syncEffects(match: LiveMatchState, time: number): void {
    syncSmokes(match.activeSmokes);
    smokes.children.forEach((cloud, i) => {
      cloud.rotation.y = time * 0.12 + i;
      cloud.scale.setScalar(1 + Math.sin(time * 0.9 + i) * 0.025);
    });

    fire.visible = match.activeMolotov !== null;
    if (match.activeMolotov) {
      const p = meta.landmarks[match.activeMolotov];
      fire.position.set(p.x, groundOf(match.activeMolotov), p.z);
      flames.forEach((flame, i) => flame.scale.set(0.8, 1.25 + 0.6 * Math.sin(time * 7 + i), 0.8));
      fireLight.intensity = 150 + Math.sin(time * 17) * 35;
    }

    beacon.visible = match.c4State === 'planted' && match.c4Site !== undefined;
    if (beacon.visible) {
      const name = match.c4Site === 'A' ? positions.siteA : positions.siteB;
      const p = meta.landmarks[name];
      beacon.position.set(p.x, groundOf(name), p.z);
      // O pulso acelera conforme o timer acaba.
      const rate = 1 + (1 - Math.min(1, match.c4TimerSec / 40)) * 2.5;
      const phase = (time * rate) % 1;
      pulse.scale.setScalar(0.8 + phase * 4.2);
      pulseMaterial.opacity = 0.85 * (1 - phase);
      beaconMaterial.color.setHex(phase < 0.3 ? 0xffb0a8 : 0xe23b32);
      beaconLight.intensity = 30 + 70 * (1 - phase);
    }

    tracers.forEach(({ line, halo, haloMaterial }, i) => {
      const pair = match.activeTracers[i];
      const from = pair && actors[pair[0]]?.group.position;
      const to = pair && actors[pair[1]]?.group.position;
      line.visible = halo.visible = Boolean(from && to);
      if (!from || !to) return;
      const start = from.clone().setY(from.y + 2.1);
      const end = to.clone().setY(to.y + 2.1);
      const attribute = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      attribute.setXYZ(0, start.x, start.y, start.z);
      attribute.setXYZ(1, end.x, end.y, end.z);
      attribute.needsUpdate = true;
      const glow = 0.77 + 0.23 * Math.cos(time * 13 + i * 2);
      line.material.opacity = glow;
      haloMaterial.opacity = 0.45 * glow;
      halo.position.lerpVectors(start, end, 0.5);
      halo.scale.y = Math.max(0.01, start.distanceTo(end));
      halo.quaternion.setFromUnitVectors(UP, end.sub(start).normalize());
    });
  }

  function syncLabels(): void {
    const taken: [number, number][] = [];
    const p = new THREE.Vector3();
    for (const { el, anchor, height: lift } of labels) {
      p.copy(anchor.position).setY(anchor.position.y + lift).project(camera);
      const x = ((p.x + 1) * width) / 2;
      let y = ((1 - p.y) * height) / 2;
      const inside = anchor.visible && Math.abs(p.z) < 1 && x > 30 && x < width - 30 && y > 20 && y < height;
      el.style.display = inside ? '' : 'none';
      if (!inside) continue;
      while (taken.some(([u, v]) => Math.abs(x - u) < 78 && Math.abs(y - v) < 22)) y -= 23;
      taken.push([x, y]);
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
    }
  }

  let frame = 0;
  let last = performance.now();
  let time = 0;
  let pending = 0;
  let ready = false;
  function render(now: number): void {
    frame = requestAnimationFrame(render);
    // Aba em segundo plano não vira um salto na partida.
    const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
    last = now;
    if (!width || !height) return;

    const match = getMatch();
    // Durante a troca de mapa a cena antiga ainda pode receber um quadro.
    if (match.mapId !== mapId) return;
    const running = !match.paused && !match.finished;
    if (running) {
      time += dt * match.speed;
      pending += dt;
      if (pending >= ADVANCE_INTERVAL) {
        getOnAdvance()?.(pending, meta);
        pending = 0;
      }
    }

    syncUnits(match, dt * (running ? match.speed : 1));
    syncEffects(match, time);
    syncCamera(match);
    const ease = ready ? 1 - Math.exp(-dt * 5) : 1;
    view.yaw += (goal.yaw - view.yaw) * ease;
    view.pitch += (goal.pitch - view.pitch) * ease;
    view.distance += (goal.distance * zoom - view.distance) * ease;
    view.center.lerp(goal.center, ease);
    camera.position
      .set(Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), Math.cos(view.yaw) * Math.cos(view.pitch))
      .multiplyScalar(view.distance)
      .add(view.center);
    camera.lookAt(view.center);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    syncLabels();
    if (!ready) {
      ready = true;
      onReady();
    }
  }
  frame = requestAnimationFrame(render);

  return {
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('lostpointercapture', onPointerEnd);
      canvas.removeEventListener('wheel', onWheel);
      smokes.clear();
      const geometries = new Set<THREE.BufferGeometry>([puffGeometry]);
      const materials = new Set<THREE.Material>([
        ...smokeMaterials, ...Object.values(sideMaterials).flatMap((m) => [m.solid, m.cone]),
      ]);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          geometries.add(object.geometry);
          for (const material of [object.material].flat()) materials.add(material);
        }
      });
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      radar.dispose();
      sun.shadow.dispose();
      scene.clear();
      renderer.dispose();
      // Libera o contexto já, sem esperar o GC: o navegador limita quantos ficam vivos.
      renderer.forceContextLoss();
      canvas.remove();
      overlay.remove();
    },
  };
}

type ReadyWindow = { __RTM_READY?: boolean };

export function MatchViewport3D({ match, onAdvance, className, style }: MatchViewport3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const matchRef = useRef(match);
  const advanceRef = useRef(onAdvance);
  const [status, setStatus] = useState<{ mapId: MapId; kind: 'ready' | 'error' } | null>(null);
  const { mapId } = match;

  useEffect(() => {
    matchRef.current = match;
    advanceRef.current = onAdvance;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let handle: SceneHandle | null = null;
    const flags = window as unknown as ReadyWindow;
    flags.__RTM_READY = false;

    async function start(target: HTMLDivElement) {
      const assets = await loadMapAssets(mapId);
      const radar = await new THREE.TextureLoader().loadAsync(assets.radarUrl);
      if (cancelled) {
        radar.dispose();
        return;
      }
      handle = createScene(target, assets, radar, mapId, () => matchRef.current, () => advanceRef.current, () => {
        flags.__RTM_READY = true;
        setStatus({ mapId, kind: 'ready' });
      });
    }
    start(host).catch((error: unknown) => {
      if (cancelled) return;
      console.error('MatchViewport3D:', error);
      setStatus({ mapId, kind: 'error' });
    });

    return () => {
      cancelled = true;
      handle?.dispose();
      flags.__RTM_READY = false;
    };
  }, [mapId]);

  const kind = status?.mapId === mapId ? status.kind : 'loading';
  return (
    <div
      ref={hostRef}
      className={className}
      data-status={kind}
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', ...style }}
    >
      {kind !== 'ready' && (
        <p
          role="status"
          style={{ position: 'absolute', inset: 0, margin: 0, display: 'grid', placeItems: 'center', color: '#9AA3B2', pointerEvents: 'none' }}
        >
          {kind === 'error' ? 'Mapa 3D indisponível. Verifique o WebGL e a conexão.' : 'Carregando mapa 3D'}
        </p>
      )}
    </div>
  );
}
