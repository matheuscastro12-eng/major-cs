// Palcos da entrada dos times e taças da cerimônia, em imagem pronta. Roda no navegador, pelo servidor de desenvolvimento:
//   const { arena, trophy } = await import('/scripts/bake-arena.ts'); await arena('rio', 2880, 1620)
// Devolve um PNG em data URL; o arquivo final em public/art/arena é webp na metade do tamanho.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

type Roof = 'waves' | 'disc' | 'arches' | 'grid' | 'ribs' | 'trusses' | 'dome' | 'sky' | 'studio';
type Venue = { key: number; fill: number; roof: Roof; wide: number; beams: number; sticks?: boolean; crowd?: number };

const VENUES: Record<string, Venue> = {
  rio: { key: 0xf2b441, fill: 0x1f9a66, roof: 'waves', wide: 1, beams: 14 },
  katowice: { key: 0x8fc0ee, fill: 0x3f6d9c, roof: 'disc', wide: 1.05, beams: 18 },
  cologne: { key: 0xff3b50, fill: 0x9aa6b8, roof: 'arches', wide: 1.1, beams: 14 },
  copenhagen: { key: 0x4a93ff, fill: 0xcfe3f2, roof: 'grid', wide: 1, beams: 12 },
  austin: { key: 0xf0803c, fill: 0xe8b65a, roof: 'trusses', wide: 0.95, beams: 12 },
  shanghai: { key: 0xf0333c, fill: 0xe6bb58, roof: 'ribs', wide: 1.1, beams: 14, sticks: true },
  budapest: { key: 0x49c996, fill: 0xe07a55, roof: 'dome', wide: 1.05, beams: 16 },
  riyadh: { key: 0xf0c36c, fill: 0x7d8ec4, roof: 'sky', wide: 1.15, beams: 16 },
  malta: { key: 0x35a8d8, fill: 0xe3d9c3, roof: 'studio', wide: 0.8, beams: 8, crowd: 0.5 },
};

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** O telão fica quase apagado no meio: é ali que a tela escreve o campeonato. */
function wallTexture(v: Venue, side: boolean) {
  return canvasTexture(1024, side ? 1024 : 460, (c) => {
    const [w, h] = [c.canvas.width, c.canvas.height];
    c.fillStyle = '#05070b';
    c.fillRect(0, 0, w, h);
    c.globalAlpha = side ? 0.9 : 0.5;
    c.strokeStyle = css(v.key);
    c.lineWidth = side ? 26 : 10;
    // Faixas em perspectiva, como uma estrada que sobe até o meio.
    for (let i = -14; i <= 14; i++) {
      c.beginPath();
      c.moveTo(w / 2 + i * (side ? 40 : 26), h * 0.2);
      c.lineTo(w / 2 + i * (side ? 150 : 170), h * 1.05);
      c.stroke();
    }
    const fade = c.createLinearGradient(0, 0, 0, h);
    fade.addColorStop(0, '#05070b');
    fade.addColorStop(side ? 0.5 : 0.72, '#05070be0');
    fade.addColorStop(1, '#05070b20');
    c.globalAlpha = 1;
    c.fillStyle = fade;
    c.fillRect(0, 0, w, h);
    // Grade de módulos do painel de LED.
    c.fillStyle = '#00000059';
    for (let x = 0; x < w; x += 64) c.fillRect(x, 0, 2, h);
    for (let y = 0; y < h; y += 64) c.fillRect(0, y, w, 2);
  });
}

export async function arena(id: string, width: number, height: number): Promise<string> {
  const v = VENUES[id], rng = seeded(id.length * 977 + id.charCodeAt(0));
  const tall = height > width;
  const scene = new THREE.Scene();
  const [key, fill] = [new THREE.Color(v.key), new THREE.Color(v.fill)];
  const night = new THREE.Color(0x05070c).lerp(key, 0.02);
  scene.background = night;
  scene.fog = new THREE.FogExp2(night.clone().lerp(key, 0.05), 0.0105);
  const camera = new THREE.PerspectiveCamera(tall ? 58 : 42, width / height, 0.1, 400);
  camera.position.set(0, tall ? 7 : 5.6, tall ? 37 : 34);
  camera.lookAt(0, tall ? 8 : 7.6, -14);

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, ry = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    scene.add(mesh);
    return mesh;
  };
  const steel = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.45, metalness: 0.8 });
  const matte = new THREE.MeshStandardMaterial({ color: 0x050609, roughness: 0.95 });
  const glow = (c: THREE.Color, power: number) => new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(power) });

  // Palco em dois degraus, com fita de luz na borda.
  const half = 17 * v.wide;
  const floor = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.28, metalness: 0.5 });
  add(new THREE.BoxGeometry(half * 2, 1.6, 14), floor, 0, 0.8, -13);
  add(new THREE.BoxGeometry(half * 1.1, 0.35, 8), floor, 0, 1.78, -14);
  add(new THREE.BoxGeometry(half * 2.02, 0.16, 0.12), glow(key, 2.2), 0, 1.5, -5.95);
  add(new THREE.BoxGeometry(half * 1.12, 0.1, 0.1), glow(fill, 1.8), 0, 1.92, -9.96);
  add(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2), matte);

  // Telões: o do meio guarda espaço para o título.
  const screen = (w: number, h: number, x: number, y: number, z: number, ry: number, side: boolean) => {
    add(new THREE.BoxGeometry(w + 0.5, h + 0.5, 0.5), steel, x, y, z - 0.3, ry);
    add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: wallTexture(v, side), color: new THREE.Color(1.5, 1.5, 1.5) }), x, y, z, ry);
  };
  screen(half * 1.28, half * 0.56, 0, 8.6, -19, 0, false);
  for (const s of [-1, 1]) screen(half * 0.5, half * 0.62, s * half * 0.98, 8.4, -17, -s * 0.42, true);

  // Duas bancadas de cinco, viradas para o meio.
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    const x = s * (half * 0.26 + i * 1.95 * v.wide), z = -11.6 + i * 0.42;
    add(new THREE.BoxGeometry(1.75, 0.95, 0.9), steel, x, 2.1, z, -s * 0.2);
    add(new THREE.BoxGeometry(1.8, 0.07, 0.95), glow(s < 0 ? key : fill, 1.5), x, 2.6, z, -s * 0.2);
    add(new THREE.BoxGeometry(1, 0.6, 0.06), matte, x, 3.05, z - 0.1, -s * 0.2);
    add(new THREE.SphereGeometry(0.24, 14, 10), matte, x, 3.42, z - 0.75);
    add(new THREE.CapsuleGeometry(0.32, 0.5, 4, 10), matte, x, 2.85, z - 0.75);
  }

  // Teto de cada sede.
  const beam = (r: number) => new THREE.MeshStandardMaterial({ color: 0x2b313c, roughness: r, metalness: 0.7 });
  const tube = (points: THREE.Vector3[], r: number, material: THREE.Material) => scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 60, r, 6), material));
  const arc = (z: number, radius: number, top: number, flat: number) => Array.from({ length: 13 }, (_, i) => {
    const a = (i / 12) * Math.PI;
    return new THREE.Vector3(Math.cos(a) * radius, top * Math.sin(a) ** flat, z);
  });
  if (v.roof === 'waves') for (let i = 0; i < 9; i++) {
    const pts = Array.from({ length: 15 }, (_, k) => new THREE.Vector3((k - 7) * 8, 23 + Math.sin(k * 0.9 + i * 0.7) * 2.2 - Math.abs(k - 7) * 0.5, 18 - i * 6));
    tube(pts, 0.28, beam(0.5));
    tube(pts.map((p) => p.clone().setY(p.y - 0.5)), 0.05, glow(i % 2 ? key : fill, 1.4));
  }
  if (v.roof === 'disc') {
    for (let i = 0; i < 7; i++) add(new THREE.TorusGeometry(8 + i * 6.5, 0.3, 6, 90).rotateX(Math.PI / 2), beam(0.4), 0, 25 - i * i * 0.22, -4);
    for (let i = 0; i < 4; i++) add(new THREE.TorusGeometry(11 + i * 9, 0.07, 6, 120).rotateX(Math.PI / 2), glow(i % 2 ? fill : key, 2.2), 0, 24.2 - i * i * 0.42, -4);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      tube([new THREE.Vector3(Math.cos(a) * 8, 25, Math.sin(a) * 8 - 4), new THREE.Vector3(Math.cos(a) * 27, 22.6, Math.sin(a) * 27 - 4), new THREE.Vector3(Math.cos(a) * 48, 16, Math.sin(a) * 48 - 4)], 0.13, beam(0.5));
    }
  }
  if (v.roof === 'arches') for (let i = 0; i < 9; i++) {
    tube(arc(22 - i * 6.5, 44, 27, 0.7), 0.5, beam(0.4));
    tube(arc(22 - i * 6.5 + 0.6, 43.2, 26.2, 0.7), 0.06, glow(i % 3 ? fill : key, 1.5));
  }
  if (v.roof === 'grid') for (let i = 0; i < 12; i++) {
    add(new THREE.BoxGeometry(90, 0.3, 0.3), beam(0.4), 0, 22.5, 24 - i * 5);
    if (i < 11) add(new THREE.BoxGeometry(0.3, 0.3, 62), beam(0.4), (i - 5) * 8, 22.7, -6);
    for (let k = -4; k <= 4; k++) if ((i + k) % 3 === 0) add(new THREE.BoxGeometry(3.6, 0.1, 0.14), glow(k % 2 ? fill : key, 2), k * 8 + 4, 22.2, 24 - i * 5);
  }
  if (v.roof === 'ribs') for (let i = 0; i < 26; i++) {
    const a = -Math.PI / 2 + ((i - 12.5) / 26) * Math.PI * 1.5;
    const at = (r: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r + 12);
    tube([at(5, 27), at(22, 25), at(40, 17), at(50, 6)], 0.3, beam(0.35));
    if (i % 2) tube([at(5, 26.5), at(22, 24.5), at(40, 16.5)], 0.06, glow(i % 4 === 1 ? key : fill, 1.8));
  }
  if (v.roof === 'trusses') for (let i = 0; i < 7; i++) {
    const z = 20 - i * 8;
    for (const y of [20.5, 23]) add(new THREE.BoxGeometry(80, 0.35, 0.35), beam(0.5), 0, y, z);
    for (let k = -13; k <= 13; k++) {
      const bar = add(new THREE.BoxGeometry(0.16, 3.6, 0.16), beam(0.5), k * 3, 21.75, z);
      bar.rotation.z = (k % 2 ? 1 : -1) * 0.75;
    }
    add(new THREE.BoxGeometry(24, 0.1, 0.1), glow(i % 2 ? fill : key, 1.8), 0, 20.2, z);
  }
  // Cúpula de losangos: duas famílias de costelas que giram uma contra a outra.
  if (v.roof === 'dome') {
    const at = (a: number, r: number) => new THREE.Vector3(Math.cos(a) * r, 25.4 - (r / 50) ** 2 * 5.5, Math.sin(a) * r + 2);
    for (const turn of [-1, 1]) for (let i = 0; i < 28; i++) {
      const rib = Array.from({ length: 9 }, (_, k) => at(((i + 0.5) / 28) * Math.PI * 2 + turn * k * 0.084, 8 + k * 5.2));
      tube(rib, 0.16, beam(0.4));
      tube(rib.map((p) => p.clone().setY(p.y - 0.35)), 0.045, glow(i % 7 === 3 ? fill : key, 1.1));
    }
    for (const r of [8, 7.2]) add(new THREE.TorusGeometry(r, r > 7.5 ? 0.3 : 0.08, 6, 80).rotateX(Math.PI / 2), r > 7.5 ? beam(0.4) : glow(key, 2.4), 0, 25, 2);
  }
  if (v.roof === 'sky') {
    // Praça aberta: céu da noite, torres ao longe e cordões de luz.
    for (let i = 0; i < 60; i++) {
      const [h, w] = [8 + rng() ** 2 * 46, 4 + rng() * 6];
      const x = (rng() - 0.5) * 190, tower = add(new THREE.BoxGeometry(w, h, w), new THREE.MeshBasicMaterial({ color: 0x0b1020 }), x, h / 2, -80 - rng() * 60);
      if (Math.abs(x) < 20) tower.scale.y = 0.6;
      for (let k = 0; k < h; k += 1.6) if (rng() < 0.55) add(new THREE.BoxGeometry(w * (0.2 + rng() * 0.6), 0.3, 0.1), glow(rng() < 0.7 ? key : fill, 0.5 + rng()), x, k, tower.position.z + w / 2 + 0.1);
    }
    for (let i = 0; i < 8; i++) for (let k = 0; k <= 34; k++) {
      const u = k / 34 - 0.5;
      add(new THREE.SphereGeometry(0.11, 6, 5), glow(key, 3), u * 84, 22 - (0.25 - u * u) * 18 + 1, 20 - i * 6);
    }
  }
  if (v.roof === 'studio') {
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(60, 0.25, 0.25), beam(0.5), 0, 17, 18 - i * 6);
    for (let k = -6; k <= 6; k++) for (let i = 0; i < 5; i++) if ((k + i) % 2) add(new THREE.BoxGeometry(3, 0.12, 1.4), glow(i % 2 ? key : fill, 1.2), k * 4.4, 16.6, 15 - i * 6);
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) add(new THREE.BoxGeometry(0.3, 15, 2.2), beam(0.8), s * 26, 7.5, 16 - i * 5, s * 0.25);
  }

  // Ponte de luz sobre o palco e fachos que cruzam a fumaça.
  const rig = v.roof === 'studio' ? 14.4 : 17;
  for (const z of [-16, -8]) for (const y of [rig, rig + 1]) add(new THREE.BoxGeometry(half * 2.1, 0.18, 0.18), steel, 0, y, z);
  const haze = (c: THREE.Color, power: number) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { c: { value: c }, p: { value: power } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){vUv=uv; vec4 q=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-q.xyz); gl_Position=projectionMatrix*q;}',
    fragmentShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform vec3 c; uniform float p; void main(){ float e=pow(abs(dot(normalize(vN),normalize(vV))),2.6); gl_FragColor=vec4(c*e*p*pow(vUv.y,2.2),1.);}',
  });
  for (let i = 0; i < v.beams; i++) {
    const u = v.beams === 1 ? 0 : (i / (v.beams - 1)) * 2 - 1, back = i % 2;
    const length = 34, from = new THREE.Vector3(u * half * 1.02, rig - 0.4, back ? -16 : -8);
    const to = new THREE.Vector3(u * half * (back ? 2.3 : 0.35) + (rng() - 0.5) * 4, back ? 27 : 0, back ? 14 : -4 + rng() * 14);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.5, length, 28, 1, true).translate(0, -length / 2, 0), haze(back ? key : fill.clone().lerp(key, 0.4), back ? 0.34 : 0.24));
    cone.position.copy(from);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.sub(from).normalize());
    scene.add(cone);
    add(new THREE.SphereGeometry(0.24, 12, 8), glow(back ? key : fill, 6), from.x, from.y, from.z);
  }

  // Luz de verdade: contraluz do palco no público, topo no palco.
  scene.add(new THREE.HemisphereLight(fill.clone().lerp(new THREE.Color(0xffffff), 0.3), 0x0a0d14, 0.5));
  const spot = (c: THREE.Color, power: number, x: number, y: number, z: number, tx: number, ty: number, tz: number, angle: number) => {
    const l = new THREE.SpotLight(c, power, 0, angle, 0.8, 1.6);
    l.position.set(x, y, z);
    l.target.position.set(tx, ty, tz);
    scene.add(l, l.target);
  };
  spot(key, 5200, 0, 18, -20, 0, 0, 20, 1.15);
  for (const s of [-1, 1]) spot(s < 0 ? key : fill, 3200, s * 24, 17, -18, -s * 4, 0, 18, 0.9);
  for (const s of [-1, 0, 1]) spot(new THREE.Color(0xfff1dc), 900, s * 11, 18, 0, s * 9, 1.6, -13, 0.42);

  // Público: pista na frente e arquibancada subindo dos lados.
  const spots: [number, number, number, number][] = [];
  const density = v.crowd ?? 1;
  for (let z = -2; z < 33; z += 0.92) for (let x = -30; x <= 30; x += 0.78) {
    
    if (rng() < 0.93 * (density < 1 && (Math.abs(x) > 17 || z > 24) ? 0 : 1)) spots.push([x + (rng() - 0.5) * 0.4, 0, z + (rng() - 0.5) * 0.4, 0.94 + rng() * 0.16]);
  }
  // Dois lados, do palco até a altura da câmera.
  if (density === 1) for (const s of [-1, 1]) for (let row = 0; row < 24; row++) for (let i = 0; i < 110; i++) {
    const a = -0.75 + (i / 109) * 1.55, r = 31 + row * 1.05;
    if (i % 22 && rng() < 0.93) spots.push([s * Math.cos(a) * r, 2.2 + row * 0.66, Math.sin(a) * r * 0.9 + 2, 0.92 + rng() * 0.16]);
  }
  const people = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  // Ombro, cintura e pescoço: de costas e no escuro, a silhueta é tudo.
  const torso = new THREE.LatheGeometry([[0.13, -0.95], [0.15, -0.4], [0.145, -0.05], [0.175, 0.25], [0.19, 0.4], [0.15, 0.5], [0.06, 0.56], [0.05, 0.66]].map(([x, y]) => new THREE.Vector2(x, y)), 12).scale(1.42, 1, 0.8);
  const bodies = new THREE.InstancedMesh(torso, people, spots.length);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.115, 12, 10).scale(0.88, 1.18, 1), people, spots.length);
  const arms = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.045, 0.6, 3, 6), people, spots.length * 2);
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffffff }), spots.length);
  const stick = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.035, 0.5, 3, 5), new THREE.MeshBasicMaterial({ color: 0xffffff }), spots.length);
  let [armCount, lightCount, stickCount] = [0, 0, 0];
  const o = new THREE.Object3D(), tone = new THREE.Color();
  spots.forEach(([x, y, z, size], i) => {
    const put = (mesh: THREE.InstancedMesh, k: number, dx: number, dy: number, dz: number, tilt = 0) => {
      o.position.set(x + dx * size, y + dy * size, z + dz);
      o.rotation.set(-0.12, 0, tilt);
      o.scale.setScalar(size);
      o.updateMatrix();
      mesh.setMatrixAt(k, o.matrix);
    };
    put(bodies, i, 0, 1.05, 0);
    put(heads, i, (rng() - 0.5) * 0.06, 1.8, 0);
    tone.setHSL(rng(), 0.12, 0.03 + rng() ** 2 * 0.16);
    bodies.setColorAt(i, tone);
    heads.setColorAt(i, tone.setHSL(0.07, 0.25, 0.03 + rng() * 0.08));
    const up = rng();
    if (up < 0.3) for (const s of up < 0.16 ? [-1, 1] : [1]) {
      put(arms, armCount, s * 0.29, 1.78, 0, -s * (0.05 + rng() * 0.35));
      arms.setColorAt(armCount++, tone);
    }
    // Celular aceso, ou bastão de luz onde é costume.
    if (v.sticks && up < 0.42) {
      put(stick, stickCount, 0.4, 2.3, 0, (rng() - 0.5) * 1.2);
      stick.setColorAt(stickCount++, tone.copy(rng() < 0.7 ? key : fill).multiplyScalar(2.6));
    } else if (up > 0.94) {
      put(lights, lightCount, 0.2, 2.02, 0);
      lights.setColorAt(lightCount++, tone.setRGB(1, 0.95, 0.86).multiplyScalar(1.4 + rng() * 3));
    }
  });
  [arms.count, lights.count, stick.count] = [armCount, lightCount, stickCount];
  scene.add(bodies, heads, arms, lights, stick);
  // Degraus da arquibancada, para ninguém flutuar.
  const concrete = new THREE.MeshStandardMaterial({ color: 0x12151c, roughness: 0.95, side: THREE.DoubleSide });
  if (density === 1) for (const s of [-1, 1]) for (let row = 0; row < 24; row++) {
    const step = new THREE.Mesh(new THREE.RingGeometry(30.5 + row * 1.05, 31.6 + row * 1.05, 60, 1, -0.8, 1.65).rotateX(Math.PI / 2), concrete);
    step.scale.set(s, 1, 0.9);
    step.position.set(0, 2.15 + row * 0.66, 2);
    scene.add(step);
  }
  // Fita de LED na frente da arquibancada.
  if (density === 1) for (const s of [-1, 1]) tube(Array.from({ length: 12 }, (_, i) => {
    const a = -0.75 + (i / 11) * 1.5;
    return new THREE.Vector3(s * Math.cos(a) * 30.4, 2.6, Math.sin(a) * 30.4 * 0.9 + 2);
  }), 0.16, glow(s < 0 ? key : fill, 0.9));

  return shoot(scene, camera, width, height, 0.62, 0.55, 0.78, 1.15);
}

async function shoot(scene: THREE.Scene, camera: THREE.PerspectiveCamera, width: number, height: number, bloom: number, radius: number, threshold: number, exposure: number, alpha = false) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  if (alpha) {
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(studio(), 0.012).texture;
    renderer.render(scene, camera);
  } else {
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), bloom, radius, threshold));
    composer.addPass(new OutputPass());
    composer.render();
  }
  const url = renderer.domElement.toDataURL('image/png');
  renderer.dispose();
  renderer.forceContextLoss();
  return url;
}

/** Estúdio escuro com faixas de luz: é o reflexo delas que desenha o metal. */
function studio() {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x3a4250);
  const strip = (a: number, w: number, h: number, y: number, c: number, power: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(power), side: THREE.DoubleSide }));
    mesh.position.set(Math.sin(a) * 10, y, Math.cos(a) * 10);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  strip(-0.75, 2.2, 15, 1, 0xffffff, 7);
  strip(0.35, 0.7, 13, 2, 0xffffff, 5);
  strip(0.95, 4.6, 11, 3, 0xfff0d8, 3.6);
  strip(1.9, 1.6, 16, 0, 0x9cc4ff, 6);
  strip(-1.8, 1.4, 16, 0, 0xffd9a0, 6);
  strip(0.12, 9, 8, 4, 0xfff4e2, 1.5);
  strip(3, 7, 7, 4, 0xffffff, 2);
  // A fita se abre para fora e olha para o chão: sem luz embaixo, a frente fica preta.
  strip(-0.25, 7, 5, -7, 0xfff0d8, 2.6);
  strip(0.7, 5, 9, -5, 0xffe2b8, 1.1);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5), side: THREE.DoubleSide }));
  top.position.y = 10;
  top.rotation.x = Math.PI / 2;
  room.add(top);
  return room;
}

/** A taça: uma estrada que sobe em espiral e termina num anel. Dourada no Major, de aço nos outros títulos. */
export async function trophy(kind: 'major' | 'cup', width: number, height: number): Promise<string> {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, width / height, 0.1, 50);
  camera.position.set(0, 2.9, 11.4);
  camera.lookAt(0, 2.12, 0);
  const major = kind === 'major';
  const metal = new THREE.MeshPhysicalMaterial({ color: major ? 0xf0b54a : 0xc3ccd8, metalness: 1, roughness: 0.15, clearcoat: 0.6, clearcoatRoughness: 0.1, side: THREE.DoubleSide });
  const dark = new THREE.MeshPhysicalMaterial({ color: 0x14181f, metalness: 0.7, roughness: 0.32, clearcoat: 1 });
  // Fita da estrada: larga embaixo, fina em cima, com duas voltas e meia.
  const ribbon = (phase: number, wide: number, lift: number) => {
    const n = 420, m = 10, positions: number[] = [], index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, a = phase + u * Math.PI * 2 * 1.35;
      const r = 0.34 + 0.62 * Math.sin(Math.PI * Math.min(1, u * 0.62 + 0.36)) ** 2.2 * (0.55 + u * 0.75);
      const y = 0.62 + u * 2.75 + lift;
      const w = wide * (0.55 + 0.6 * Math.sin(Math.PI * (0.12 + u * 0.8)));
      for (let k = 0; k <= m; k++) {
        const s = k / m - 0.5;
        // A pista inclina para fora enquanto sobe.
        const lean = 0.35 + u * 0.5, rr = r + s * w * Math.sin(lean) + 0.05 * Math.cos(s * Math.PI);
        positions.push(Math.cos(a) * rr, y + s * w * Math.cos(lean), Math.sin(a) * rr);
        if (i < n && k < m) {
          const q = i * (m + 1) + k;
          index.push(q, q + 1, q + m + 1, q + 1, q + m + 2, q + m + 1);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };
  const strips = major ? 3 : 2;
  for (let i = 0; i < strips; i++) {
    scene.add(new THREE.Mesh(ribbon((i / strips) * Math.PI * 2 + 0.5, major ? 0.62 : 0.5, 0), metal));
  }
  scene.add(new THREE.Mesh(new THREE.LatheGeometry([[0, 0.5], [0.3, 0.6], [0.1, 0.95], [0.05, 1.8], [0.06, 2.7], [0.16, 3.2], [0, 3.36]].map(([x, y]) => new THREE.Vector2(x, y)), 48), metal));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, major ? 0.085 : 0.06, 20, 120), metal);
  ring.rotation.x = Math.PI / 2 - 0.12;
  ring.position.y = 3.62;
  scene.add(ring);
  if (major) {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), new THREE.MeshPhysicalMaterial({ color: 0xf5c15c, metalness: 1, roughness: 0.12, flatShading: true }));
    gem.scale.y = 1.5;
    gem.position.y = 3.72;
    scene.add(gem);
  }
  const base = (r0: number, r1: number, h: number, y: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 8).rotateY(Math.PI / 8), material);
    mesh.position.y = y;
    scene.add(mesh);
  };
  base(0.6, 0.72, 0.2, 0.52, metal);
  base(0.6, 0.6, 0.02, 0.63, dark);
  base(0.86, 0.98, 0.42, 0.21, dark);
  base(1.0, 1.02, 0.06, 0.0, metal);
  const light = (c: number, power: number, x: number, y: number, z: number) => {
    const l = new THREE.DirectionalLight(c, power);
    l.position.set(x, y, z);
    scene.add(l);
  };
  light(0xffffff, 0.5, 3, 6, 5);
  light(major ? 0xffc46a : 0x9cc4ff, 4, -6, 3, -4);
  light(0x86b4ff, 2.2, 6, 1, -5);
  return shoot(scene, camera, width, height, 0, 0, 1, 1.05, true);
}
