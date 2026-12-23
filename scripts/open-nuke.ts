/**
 * Acerta a Nuke para o time andar por ela como na partida de verdade. Dois erros da malha e dos callouts de origem
 * empurravam quase toda briga para a porta grande do bomb A:
 *   1. a porta entre o Hell e o bomb A vinha fechada, e o CT do Heaven e do Hell dava a volta pelo lado de fora;
 *   2. "Outside" é o pátio inteiro num ponto só, e o centro dele cai dentro do galpão do A.
 * Aqui a porta sai da malha e o pátio ganha pontos de verdade. Pode rodar de novo: não muda o que já está certo.
 *
 * Rode com: node scripts/open-nuke.ts
 * Depois: node --max-old-space-size=3000 scripts/bake-nav3d.ts de_nuke && node scripts/bake-sight3d.ts de_nuke
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { LOOSE, parseMapShape } from '../src/v3/engine/render3d/navPaths.ts';

const DIR = new URL('../public/maps3d/', import.meta.url).pathname;
type V3 = [number, number, number];

/** O vão da porta: sai toda peça que cabe inteira aqui (folha, vidro, maçaneta, dobradiça). A parede em volta fica. */
const DOOR: [V3, V3] = [[11.4, 4.95, -3.95], [12.5, 6.62, -2.4]];
/** Do lado do Hell a parede é um pano só, sem vão: x dela, e o vão a recortar em z e na altura. O batente vai até o lado do A. */
const FLOOR = 5.035;
const WALL = { x: 12.46, near: 11.79, z: [-3.8, -2.84], top: 6.5 };

/** Pontos do pátio, em unidades da cena, na altura do peito de quem está em pé no asfalto. */
const YARD: Record<string, V3> = {
  // Saída do TR, antes do silo.
  Yard: [-7, 6, 12.5],
  // Atrás do silo, no asfalto. O callout de origem é o topo dele, onde ninguém joga.
  Silo: [-0.4, 6, 20.2],
  // Atrás do contêiner vermelho.
  Red: [4.3, 6, 20.6],
  // Meio do pátio, na frente do Mini.
  Outside: [11.4, 6, 17.6],
  // A travessia, na boca da escada do Secret.
  Cross: [14.3, 6, 22.6],
  // Corredor do CT, entre o prédio do A e a garagem.
  Main: [17.2, 6, 5.6],
};

const file = readFileSync(`${DIR}de_nuke.bin`);
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const [vertices, triangles] = new Uint32Array(buffer, 0, 2);
const position = new Float32Array(buffer, 8, vertices * 3);
const index = new Uint32Array(buffer, 8 + vertices * 20, triangles * 3);
const shapeFile = readFileSync(`${DIR}de_nuke_shape.bin`);
const shape = parseMapShape(shapeFile.buffer.slice(shapeFile.byteOffset, shapeFile.byteOffset + shapeFile.byteLength) as ArrayBuffer);

const corners = (t: number) => [0, 1, 2].map((k): V3 => [0, 1, 2].map((axis) => position[index[t * 3 + k] * 3 + axis]) as V3);
const all = Array.from({ length: triangles }, (_, t) => t);
const inDoor = (p: V3) => p.every((v, k) => v >= DOOR[0][k] && v <= DOOR[1][k]);
/** O pano: as folhas no plano da parede que cobrem o vão de ponta a ponta. */
const across = (t: number) => {
  const p = corners(t);
  return p.every((q) => Math.abs(q[0] - WALL.x) < 0.02) && Math.min(...p.map((q) => q[2])) < WALL.z[0] - 0.5 && Math.max(...p.map((q) => q[2])) > WALL.z[1] + 0.5;
};
const panel = all.filter((t) => across(t) && Math.min(...corners(t).map((q) => q[1])) < 5.5 && Math.max(...corners(t).map((q) => q[1])) > WALL.top);
/** O rodapé embaixo dele, que viraria um degrau na porta. */
const skirt = all.filter((t) => across(t) && Math.max(...corners(t).map((q) => q[1])) < 5.2);
// Sem o pano, a porta já foi aberta: o que cabe no vão agora é o batente.
const gone = new Set(panel.length ? [...panel, ...skirt, ...all.filter((t) => corners(t).every(inDoor))] : []);
if (gone.size) {
  const added: { points: V3[]; plane: number }[] = [];
  {
    const points = panel.flatMap(corners);
    const span = (axis: number) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))];
    const [[y0, y1], [z0, z1]] = [span(1), span(2)];
    const { x, near, z: [a, b], top } = WALL;
    // Face virada para o Hell (+x): a mesma volta do pano que saiu.
    const face = (za: number, zb: number, ya: number, yb: number) => added.push({ points: [[x, ya, za], [x, yb, za], [x, yb, zb], [x, ya, zb]], plane: shape.of[panel[0]] });
    face(z0, a, y0, y1);
    face(b, z1, y0, y1);
    face(a, b, top, y1);
    face(z0, a, FLOOR, y0);
    face(b, z1, FLOOR, y0);
    // Embaixo da porta não havia piso.
    added.push({ points: [[near, FLOOR, a], [near, FLOOR, b], [x, FLOOR, b], [x, FLOOR, a]], plane: LOOSE });
    // Batente: os dois lados e a verga.
    added.push({ points: [[near, FLOOR, a], [near, top, a], [x, top, a], [x, FLOOR, a]], plane: LOOSE });
    added.push({ points: [[x, FLOOR, b], [x, top, b], [near, top, b], [near, FLOOR, b]], plane: LOOSE });
    added.push({ points: [[near, top, a], [near, top, b], [x, top, b], [x, top, a]], plane: LOOSE });
  }
  const kept = all.filter((t) => !gone.has(t));
  const [nv, nt] = [vertices + added.length * 4, kept.length + added.length * 2];
  const points = Float32Array.from([...position, ...added.flatMap((q) => q.points.flat())]);
  const uvs = Float32Array.from([...new Float32Array(buffer, 8 + vertices * 12, vertices * 2),
    ...added.flatMap((q) => q.points.flatMap(([x, , z]) => [0.5 + x / 100, 0.5 - z / 100]))]);
  const faces = Uint32Array.from([...kept.flatMap((t) => [...index.subarray(t * 3, t * 3 + 3)]),
    ...added.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => vertices + i * 4 + k))]);
  const bytes = (view: ArrayBufferView) => Buffer.from(view.buffer, view.byteOffset, view.byteLength);
  writeFileSync(`${DIR}de_nuke.bin`, Buffer.concat([bytes(Uint32Array.of(nv, nt)), bytes(points), bytes(uvs), bytes(faces)]));
  writeFileSync(`${DIR}de_nuke_shape.bin`, Buffer.concat([
    bytes(Uint32Array.of(shape.table.length / 4, nt)), bytes(shape.table),
    bytes(Uint16Array.from([...kept.map((t) => shape.of[t]), ...added.flatMap((q) => [q.plane, q.plane])])),
  ]));
  console.log(`porta: ${gone.size} triângulos fora, ${added.length * 2} no batente`);
}

const path = `${DIR}de_nuke_meta.json`;
const text = readFileSync(path, 'utf8');
const meta = JSON.parse(text) as { landmarks: Record<string, object> };
// O telhado do lobby não tem chão na malha: o ponto caía dentro do lobby, num caminho que não existe.
delete meta.landmarks.Roof;
const round = (v: number, digits: number) => Number(v.toFixed(digits));
for (const [name, [x, y, z]] of Object.entries(YARD)) meta.landmarks[name] = { x, y, z, rx: round(0.5 + x / 100, 4), ry: round(0.5 + z / 100, 4) };
const [nv, nt] = new Uint32Array(readFileSync(`${DIR}de_nuke.bin`).subarray(0, 8).slice().buffer, 0, 2);
writeFileSync(path, text
  .replace(/"vertices": \d+/, `"vertices": ${nv}`)
  .replace(/"triangles": \d+/, `"triangles": ${nt}`)
  .replace(/"landmarks": \{[\s\S]*?\n {2}\}/, `"landmarks": ${JSON.stringify(meta.landmarks, null, 2).replace(/\n/g, '\n  ')}`));
console.log(`pátio: ${Object.keys(YARD).join(', ')}`);
