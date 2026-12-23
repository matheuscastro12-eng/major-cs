// Grava um BSP2 (o BSP do Quake com índices de 32 bits, que o Xash3D lê) só para desenhar: árvore k-d, tudo visível, sem colisão. Colisão continua na simulação.
/** Só o nome e o tamanho: a imagem vem de materials/common/<nome>.tga. */
export interface BspTexture { name: string; width: number; height: number }
export interface BspTexinfo { s: [number, number, number, number]; t: [number, number, number, number]; texture: number; special?: boolean }
export interface BspFace {
  /** Índices em `vertices`, em sentido horário para quem olha de frente. */
  loop: number[];
  normal: [number, number, number]; dist: number; texinfo: number;
  /** RGB por luxel, ou null para face sem luz (céu). */
  light: Uint8Array | null;
}

const LEAF_FACES = 40;

class Bytes {
  private buffer = new ArrayBuffer(1 << 16);
  view = new DataView(this.buffer);
  length = 0;
  private room(n: number): number {
    const at = this.length;
    this.length += n;
    if (this.length > this.buffer.byteLength) {
      const next = new ArrayBuffer(Math.max(this.length, this.buffer.byteLength * 2));
      new Uint8Array(next).set(new Uint8Array(this.buffer));
      this.buffer = next; this.view = new DataView(next);
    }
    return at;
  }
  f(...list: number[]): this { for (const v of list) { const at = this.room(4); this.view.setFloat32(at, v, true); } return this; }
  i(...list: number[]): this { for (const v of list) { const at = this.room(4); this.view.setInt32(at, v, true); } return this; }
  b(list: ArrayLike<number>): this { const at = this.room(list.length); new Uint8Array(this.buffer, at, list.length).set(list as Uint8Array); return this; }
  text(value: string, size: number): this { const at = this.room(size); for (let k = 0; k < size; k++) this.view.setUint8(at + k, k < value.length ? value.charCodeAt(k) : 0); return this; }
  done(): Uint8Array { return new Uint8Array(this.buffer, 0, this.length); }
}

export function writeBsp(vertices: number[][], textures: BspTexture[], texinfos: BspTexinfo[], input: BspFace[], entities: string): Uint8Array {
  const box = (list: number[]) => {
    const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
    for (const f of list) for (const v of input[f].loop) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], vertices[v][k]); hi[k] = Math.max(hi[k], vertices[v][k]);
    }
    return { lo, hi };
  };
  const middle = input.map((f) => [0, 1, 2].map((k) => f.loop.reduce((s, v) => s + vertices[v][k], 0) / f.loop.length));

  // Planos compartilhados. O nó corta por plano de eixo; a face guarda o dela.
  const planes = new Bytes(); const planeAt = new Map<string, number>();
  const plane = (n: number[], d: number): number => {
    const key = `${n.map((v) => v.toFixed(5)).join()},${d.toFixed(2)}`;
    let at = planeAt.get(key);
    if (at === undefined) {
      planeAt.set(key, at = planeAt.size);
      const axis = n.findIndex((v) => v === 1);
      const major = n.map(Math.abs);
      planes.f(n[0], n[1], n[2], d).i(axis >= 0 ? axis : 3 + major.indexOf(Math.max(...major)));
    }
    return at;
  };

  // Folha 0 é o sólido comum, como o formato pede.
  const leafs = new Bytes().i(-2, -1).f(0, 0, 0, 0, 0, 0).i(0, 0).b([0, 0, 0, 0]);
  let leafCount = 1;
  const marks: number[] = []; const order: number[] = [];
  interface Node { plane: number; children: [number, number]; lo: number[]; hi: number[]; first: number; faces: number }
  const nodes: Node[] = [];
  const bounds = (lo: number[], hi: number[]) => [...lo.map((v) => v - 1), ...hi.map((v) => v + 1)];
  const leaf = (list: number[]): number => {
    const { lo, hi } = list.length ? box(list) : { lo: [0, 0, 0], hi: [0, 0, 0] };
    leafs.i(-1, -1).f(...bounds(lo, hi)).i(marks.length, list.length).b([0, 0, 0, 0]);
    // As marcas apontam para a ordem final, que só existe quando o nó pai grava as faces.
    for (const f of list) marks.push(f);
    return -(leafCount++) - 1;
  };
  // O motor marca as faces de uma folha quando passa por ela e desenha as do nó entre um filho e outro. Por isso o último nó
  // tem os dois filhos na mesma folha: venha de que lado vier a câmera, as faces dele já estão marcadas.
  const build = (list: number[]): number => {
    const { lo, hi } = box(list);
    const at = nodes.length;
    const lows = [0, 1, 2].map((k) => list.reduce((m, f) => Math.min(m, middle[f][k]), Infinity));
    const spread = [0, 1, 2].map((k) => list.reduce((m, f) => Math.max(m, middle[f][k]), -Infinity) - lows[k]);
    const axis = spread.indexOf(Math.max(...spread));
    const sorted = list.slice().sort((a, b) => middle[a][axis] - middle[b][axis]);
    const half = sorted.length >> 1;
    const node: Node = { plane: plane([0, 1, 2].map((k) => (k === axis ? 1 : 0)), middle[sorted[half]][axis]), children: [0, 0], lo, hi, first: order.length, faces: 0 };
    nodes.push(node);
    if (list.length <= LEAF_FACES) {
      const only = leaf(list);
      node.children = [only, only];
      node.faces = list.length;
      order.push(...list);
      return at;
    }
    node.children[0] = build(sorted.slice(half));
    node.children[1] = build(sorted.slice(0, half));
    return at;
  };
  build(input.map((_, i) => i));

  const place = new Uint32Array(input.length);
  order.forEach((f, i) => { place[f] = i; });
  const faces = new Bytes(); const lighting = new Bytes(); const lightAt = new Map<Uint8Array, number>(); const surfedges = new Bytes();
  // A aresta 0 não pode ser usada: o sinal dela não diz a direção.
  const edges = new Bytes().i(0, 0); const edgeAt = new Map<number, number>();
  let edgeCount = 1; let surfCount = 0;
  for (const f of order) {
    const face = input[f];
    const first = surfCount;
    face.loop.forEach((a, i) => {
      const b = face.loop[(i + 1) % face.loop.length];
      const back = edgeAt.get(b * 1048576 + a);
      if (back !== undefined) { surfedges.i(-back); } else {
        edgeAt.set(a * 1048576 + b, edgeCount); edges.i(a, b); surfedges.i(edgeCount++);
      }
      surfCount++;
    });
    let at = -1;
    // Faces que dividem o mesmo vetor de luz dividem o pedaço do arquivo.
    if (face.light) { at = lightAt.get(face.light) ?? lighting.length; if (!lightAt.has(face.light)) { lightAt.set(face.light, at); lighting.b(face.light); } }
    faces.i(plane(face.normal, face.dist), 0, first, face.loop.length, face.texinfo).b([face.light ? 0 : 255, 255, 255, 255]).i(at);
  }

  const nodeLump = new Bytes();
  for (const n of nodes) nodeLump.i(n.plane, n.children[0], n.children[1]).f(...bounds(n.lo, n.hi)).i(n.first, n.faces);
  const info = new Bytes();
  for (const t of texinfos) info.f(...t.s, ...t.t).i(t.texture, t.special ? 1 : 0);

  const mips = textures.map((t) => {
    const out = new Bytes().text(t.name, 16).i(t.width, t.height);
    let at = 40;
    for (let k = 0; k < 4; k++) { out.i(at); at += (t.width >> k) * (t.height >> k); }
    for (let k = 0; k < 4; k++) out.b(new Uint8Array((t.width >> k) * (t.height >> k)));
    return out.done();
  });
  const texLump = new Bytes().i(mips.length);
  let offset = 4 + mips.length * 4;
  for (const m of mips) { texLump.i(offset); offset += m.length; }
  for (const m of mips) texLump.b(m);

  const whole = box(input.map((_, i) => i));
  const model = new Bytes().f(...whole.lo, ...whole.hi, 0, 0, 0).i(0, 0, 0, 0, leafCount - 1, 0, input.length);
  const vertexLump = new Bytes();
  for (const v of vertices) vertexLump.f(v[0], v[1], v[2]);
  const markLump = new Bytes();
  for (const f of marks) markLump.i(place[f]);
  const text = new Bytes().text(entities, entities.length + 1);
  const clip = new Bytes().i(0, -1, -1);
  const lumps = [text, planes, texLump, vertexLump, new Bytes(), nodeLump, info, faces, lighting, clip, leafs, markLump, edges, surfedges, model].map((l) => l.done());
  const head = new Bytes().text('BSP2', 4);
  let where = 4 + 15 * 8;
  for (const l of lumps) { head.i(where, l.length); where += (l.length + 3) & ~3; }
  const file = new Uint8Array(where);
  file.set(head.done());
  let to = 4 + 15 * 8;
  for (const l of lumps) { file.set(l, to); to += (l.length + 3) & ~3; }
  return file;
}
