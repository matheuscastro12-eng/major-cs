// O chão que falta: o nível do terreno em volta do mapa, que continua o piso de fora sem furá-lo, e o que fecha os lugares
// cobertos ou enterrados onde a malha tem um vão que dá no nada (piso, parede e teto).
import type { GroundGrid } from '../../src/v3/engine/render3d/dressing/format.ts';
import { MeshRay } from '../../src/v3/engine/render3d/meshRay.ts';

export interface GroundInput {
  /** x, y, z de cada casa andável. */
  walk: ArrayLike<number>;
  metre: number;
  sky: (x: number, y: number, z: number) => number;
  /** Só o que se desenha. */
  ray: MeshRay;
  /** Limites do mapa: x mínimo, z mínimo, x máximo, z máximo. */
  bounds: readonly [number, number, number, number];
}

export interface Levels {
  grid: GroundGrid;
  /** O nível de fora em cada casa da grade, antes de o terreno descer para passar por baixo do mapa. */
  yard: Float32Array;
}

/** Até onde a grade passa do mapa, em metros. Depois disso vale a borda dela mais o relevo. */
const MARGIN = 14;
const STEP = 1.25;
/** O terreno fica este tanto abaixo do piso de verdade, em metros. */
const UNDER = 0.12;
/** Piso mais fundo que isto em relação ao pátio é sala enterrada, e não um degrau. */
const BURIED = 1.2;

export function levelGround({ walk, metre: m, sky, ray, bounds }: GroundInput): Levels {
  // Piso a céu aberto, o mais baixo de cada casa de 2,5 m: é o nível que o terreno continua.
  const level = new Map<string, [number, number, number]>();
  const take = (least: number) => {
    for (let c = 0; c < walk.length; c += 3) {
      const [x, y, z] = [walk[c], walk[c + 1], walk[c + 2]];
      if (sky(x, y + 1.5 * m, z) < least) continue;
      const key = `${Math.floor(x / 2.5 / m)},${Math.floor(z / 2.5 / m)}`;
      const known = level.get(key);
      if (!known || y < known[1]) level.set(key, [x, y, z]);
    }
  };
  take(0.4);
  if (level.size < 20) take(-1);
  const spots = [...level.values()];
  const step = STEP * m;
  const min: [number, number] = [bounds[0] - MARGIN * m, bounds[1] - MARGIN * m];
  const size: [number, number] = [Math.ceil((bounds[2] - bounds[0] + 2 * MARGIN * m) / step) + 1, Math.ceil((bounds[3] - bounds[1] + 2 * MARGIN * m) / step) + 1];
  const [nx, nz] = size;
  const wish = new Float32Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const [x, z] = [min[0] + i * step, min[1] + k * step];
    let [sum, w] = [0, 0];
    for (const [a, y, b] of spots) {
      const d = ((a - x) ** 2 + (b - z) ** 2) / (m * m) + 1.5;
      const near = 1 / (d * d);
      sum += y * near;
      w += near;
    }
    wish[i + nx * k] = sum / w;
  }
  // Onde há piso desenhado o terreno passa por baixo dele; nove medidas por casa, para pegar degrau e canaleta.
  const limit = new Float32Array(nx * nz).fill(Infinity);
  const covered = new Uint8Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const at = i + nx * k;
    const y = wish[at];
    let [roofs, deep] = [0, 0];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const [x, z] = [min[0] + (i + a / 3) * step, min[1] + (k + b / 3) * step];
      const roof = ray.hit({ x, y: y + 1.6 * m, z }, { x, y: y + 24 * m, z }) !== null;
      if (roof) roofs++;
      const t = ray.hit({ x, y: y + 1.2 * m, z }, { x, y: y - 7 * m, z });
      if (t === null) continue;
      // Salão com telhado e piso fundo: o terreno acaba na parede dele em vez de descer até lá.
      if (roof && 8.2 * t - 1.2 > BURIED) deep++;
      else limit[at] = Math.min(limit[at], y + (1.2 - 8.2 * t) * m - UNDER * m);
    }
    covered[at] = roofs > 4 ? deep > 2 ? 2 : 1 : 0;
  }
  const y = Array.from(wish, (v, at) => {
    const [i, k] = [at % nx, Math.floor(at / nx)];
    let low = v;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (i + a >= 0 && k + b >= 0 && i + a < nx && k + b < nz) low = Math.min(low, limit[i + a + nx * (k + b)]);
    return Math.round((Number.isFinite(low) ? low : v) * 200) / 200;
  });
  return { grid: { min, cell: step, size, y, covered: covered.join('') }, yard: wish };
}

/** Quanto a prova anda para os lados de cada casa: a faixa entre ela e a parede também se vê. */
const BESIDE = 0.4;
/** Até esta altura acima do piso o terreno atrapalha. Mais alto, quem joga está embaixo dele, e por baixo ele não aparece. */
const OVERHEAD = 3.2;

export interface SinkInput extends Pick<GroundInput, 'walk' | 'metre' | 'ray'> {
  /** 1 nas casas a que se chega andando. */
  played: ArrayLike<number>;
  /** Triângulos do terreno como o jogo desenha, um vetor por qualidade; a altura de cada ponta sai de `heightAt`. */
  soils: Float32Array[];
  heightAt: (x: number, z: number) => number;
}

/**
 * Monte de terra dentro do mapa: onde a sala é funda e só metade da casa tem teto, o terreno seguia no nível do pátio e
 * atravessava o corredor. Aqui o piso em que se anda manda: os nós que passariam na altura de quem joga descem para baixo dele.
 * Mexe em `grid` e devolve quantos nós desceram.
 */
export function sinkGround(grid: GroundGrid, { walk, played, metre: m, ray, soils, heightAt }: SinkInput): number {
  const [nx, nz] = grid.size;
  const nodeOf = (v: number, k: 0 | 1) => Math.floor((v - grid.min[k]) / grid.cell);
  const spots: [x: number, y: number, z: number, high: number, node: number][] = [];
  for (let c = 0; c < played.length; c++) {
    if (!played[c]) continue;
    const [x, y, z] = [walk[c * 3], walk[c * 3 + 1], walk[c * 3 + 2]];
    const roof = ray.hit({ x, y: y + 0.3 * m, z }, { x, y: y + OVERHEAD * m, z });
    const high = y + (0.3 + (OVERHEAD - 0.3) * (roof ?? 1)) * m;
    for (const [a, b] of [[0, 0], ...SIDES]) {
      const [p, q] = [x + a * BESIDE * m, z + b * BESIDE * m];
      if ((a || b) && ray.hit({ x, y: y + 0.5 * m, z }, { x: p, y: y + 0.5 * m, z: q }) !== null) continue;
      spots.push([p, y, q, high, nodeOf(p, 0) + nx * nodeOf(q, 1)]);
    }
  }
  const sunk = new Set<number>();
  let near: Uint8Array | null = null;
  // Descer um nó muda a encosta em volta: confere de novo ali até nada sobrar.
  for (let turn = 0; turn < 12; turn++) {
    const touched = new Uint8Array(nx * nz);
    let moved = 0;
    for (const tris of soils) {
      for (let v = 0; v < tris.length; v += 3) tris[v + 1] = heightAt(tris[v], tris[v + 2]);
      const soil = new MeshRay(tris);
      for (const [x, y, z, high, node] of spots) {
        if (near && !near[node]) continue;
        if (soil.hit({ x, y: high, z }, { x, y: y + 0.01 * m, z }) === null) continue;
        const low = Math.round((y - UNDER * m) * 200) / 200;
        for (let v = 0; v < 3; v++) {
          // Cada ponta do triângulo sai de quatro nós.
          const at = soil.last * 9 + v * 3;
          const [u, w] = [nodeOf(tris[at], 0), nodeOf(tris[at + 2], 1)];
          for (const i of [u, u + 1]) for (const k of [w, w + 1]) {
            if (i < 0 || k < 0 || i >= nx || k >= nz || grid.y[i + nx * k] <= low) continue;
            grid.y[i + nx * k] = low;
            sunk.add(i + nx * k);
            moved++;
            for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (i + a >= 0 && k + b >= 0 && i + a < nx && k + b < nz) touched[i + a + nx * (k + b)] = 1;
          }
        }
      }
    }
    if (!moved) break;
    near = touched;
  }
  return sunk.size;
}

/** Coberto neste ponto? */
function coverOf({ min, cell, size, covered }: GroundGrid): (x: number, z: number) => boolean {
  return (x, z) => {
    const [i, k] = [Math.round((x - min[0]) / cell), Math.round((z - min[1]) / cell)];
    return i >= 0 && k >= 0 && i < size[0] && k < size[1] && covered[i + size[0] * k] !== '0';
  };
}

/** Placa na horizontal, vista de cima (`up`) ou de baixo. */
export interface Slab { x0: number; z0: number; x1: number; z1: number; y: number; up: boolean }
/** Parede de (x0, z0) a (x1, z1), entre duas alturas; (nx, nz) aponta para a sala. */
export interface Panel { x0: number; z0: number; x1: number; z1: number; low: number; high: number; nx: number; nz: number }

/** Até onde se procura o outro lado de um vão, em metros. */
const REACH = 15;
/** O vão que não tem outro lado vira um nicho desta fundura. */
const NICHE = 1;
/** Peça de no máximo este lado: a luz assada é por vértice. */
const PIECE = 1.5;
/** A céu aberto a parede vira mureta: esconde o vão do chão e deixa ver a cidade por cima. */
const PARAPET = 1.1;
/** Teto mais alto que isto não fecha a sala: o forro do vão ficaria no meio da altura dela. */
const CEILING = 5;
/** Alturas em que se tenta passar de uma casa para a outra: por cima de mureta e por janela. */
const HEIGHTS = [0.35, 1, 1.7, 2.4];
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const AROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

/**
 * Sai de cada beirada de chão andável e avança sobre o vazio coberto: onde nada se desenha embaixo, o olho veria o céu pelo
 * piso. Buraco no meio da sala ganha piso inteiro; vão que dá no nada vira um nicho com parede no fundo. O nível mais baixo
 * manda, então sacada sobre vão não vira laje. Forro só entra no vão que sai de um chão com teto perto: no meio e na escada do túnel
 * da Dust2, a céu aberto e mais baixos que o pátio em volta, ele ficava solto no ar.
 */
export function closeVoids({ walk, metre: m, ray }: Pick<GroundInput, 'walk' | 'metre' | 'ray'>, { grid, yard }: Levels, side: number): { slabs: Slab[]; panels: Panel[] } {
  const cover = coverOf(grid);
  const outside = (x: number, z: number): number => {
    const i = Math.min(grid.size[0] - 1, Math.max(0, Math.round((x - grid.min[0]) / grid.cell)));
    const k = Math.min(grid.size[1] - 1, Math.max(0, Math.round((z - grid.min[1]) / grid.cell)));
    return yard[i + grid.size[0] * k];
  };
  /** A céu aberto quem faz o chão é o terreno. Mais fundo que o pátio, nunca é céu aberto. */
  const open = (x: number, z: number, y: number) => y > outside(x, z) - BURIED * m && !(cover(x, z) || SIDES.some(([a, b]) => cover(x + a * m, z + b * m)));
  const key = (i: number, k: number) => (i + 4096) * 8192 + k + 4096;
  const [iOf, kOf] = [(at: number) => Math.floor(at / 8192) - 4096, (at: number) => (at % 8192) - 4096];
  const floor = new Map<number, number[]>();
  for (let c = 0; c < walk.length; c += 3) {
    const at = key(Math.round(walk[c] / side), Math.round(walk[c + 2] / side));
    const list = floor.get(at);
    if (!list) floor.set(at, [walk[c + 1]]);
    else if (list.every((v) => Math.abs(v - walk[c + 1]) > 0.3 * m)) list.push(walk[c + 1]);
  }
  const walked = (at: number, y: number) => floor.get(at)?.some((v) => Math.abs(v - y) < 0.6 * m) ?? false;
  /** O chão andável que passa por cima deste ponto, ou logo ao lado. A parede de um vão embaixo dele para ali em vez de cortar a passagem. */
  const deck = (i: number, k: number, y: number): number => {
    let low = Infinity;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const v of floor.get(key(i + a, k + b)) ?? []) if (v > y + m) low = Math.min(low, v - 0.05 * m);
    return low;
  };
  const pass = (i: number, k: number, p: number, q: number, y: number) =>
    HEIGHTS.some((h) => ray.hit({ x: i * side, y: y + h * m, z: k * side }, { x: p * side, y: y + h * m, z: q * side }) === null);
  /** Piso já posto: o mais baixo de cada coluna, e todos. */
  const laid = new Map<number, number>();
  const filled = new Map<number, number[]>();
  const slabs: Slab[] = [];
  const panels: Panel[] = [];
  type Step = { i: number; k: number; y: number; step: number; /** O chão de onde a busca saiu tem teto perto. */ indoor: boolean };
  const layers: { cells: Step[]; below: (i: number, k: number, y: number) => number | null | false }[] = [];
  const starts: Step[] = [];
  /** Altura do que há por cima deste ponto, ou null se dali se vê o céu. */
  const over = (i: number, k: number, y: number): number | null => {
    const [x, z] = [i * side, k * side];
    const t = ray.hit({ x, y: y + 0.3 * m, z }, { x, y: y + 30 * m, z });
    return t === null ? null : y + (0.3 + 29.7 * t) * m;
  };
  for (const [at, heights] of floor) for (const y of heights) {
    const [i, k] = [iOf(at), kOf(at)];
    starts.push({ i, k, y, step: 0, indoor: (over(i, k, y) ?? Infinity) < y + CEILING * m });
  }
  starts.sort((a, b) => a.y - b.y);
  const limit = Math.round((REACH * m) / side);
  const niche = Math.round((NICHE * m) / side);
  // Faixas de altura, de baixo para cima; em cada uma, avança por igual a partir de todas as beiradas.
  for (let from = 0; from < starts.length;) {
    let to = from;
    while (to < starts.length && starts[to].y - starts[from].y < 0.5 * m) to++;
    let front = starts.slice(from, to);
    from = to;
    /** O que há embaixo deste ponto, a partir de um palmo acima do nível: altura do piso, ou nada (null). `false` é céu aberto ou lugar já fechado. */
    const under = new Map<number, number | null | false>();
    const below = (i: number, k: number, y: number): number | null | false => {
      const at = key(i, k);
      let is = under.get(at);
      if (is === undefined) {
        const [x, z] = [i * side, k * side];
        const low = laid.get(at);
        if (open(x, z, y) || (low !== undefined && low < y + 0.3 * m)) is = false;
        else {
          const t = ray.hit({ x, y: y + 0.3 * m, z }, { x, y: y - 14 * m, z });
          is = t === null ? null : y + (0.3 - 14.3 * t) * m;
        }
        under.set(at, is);
      }
      return is;
    };
    const isVoid = (i: number, k: number, y: number) => below(i, k, y) === null;
    const found = new Map<number, Step>();
    /** Piso desenhado onde ninguém pisa: a busca passa por cima dele. */
    const solid = new Set<number>();
    while (front.length) {
      const next: Step[] = [];
      for (const s of front) {
        if (s.step >= limit) continue;
        for (const [a, b] of SIDES) {
          const [i, k] = [s.i + a, s.k + b];
          const at = key(i, k);
          if (found.has(at) || solid.has(at) || floor.get(at)?.some((v) => v < s.y + 0.5 * m)) continue;
          const h = below(i, k, s.y);
          if (h === false || (h !== null && h < s.y - 0.5 * m) || !pass(s.i, s.k, i, k, s.y)) continue;
          const c = { i, k, y: h ?? s.y, step: h === null ? s.step + 1 : 0, indoor: s.indoor };
          if (h === null) found.set(at, c); else solid.add(at);
          next.push(c);
        }
      }
      front = next;
    }
    if (!found.size) continue;
    // O vão tem outro lado? Em oito direções: chão, parede ou céu aberto contam; o nada não.
    const kept = new Set<number>();
    const verdict = new Map<number, boolean>();
    for (const [at, c] of found) {
      // Uma casa responde pelas quatro do quadrado dela.
      const block = key(c.i >> 1, c.k >> 1);
      let is = c.step <= niche ? true : verdict.get(block);
      if (is === undefined) {
        let lost = 0;
        for (const [a, b] of AROUND) {
          const long = Math.hypot(a, b);
          const [x, y, z] = [c.i * side, c.y + m, c.k * side];
          const wall = ray.hit({ x, y, z }, { x: x + (a / long) * REACH * m, y, z: z + (b / long) * REACH * m });
          const reach = Math.floor((wall ?? 1) * (REACH * m) / side / long);
          let safe = wall !== null;
          for (let n = 1; n <= reach; n++) {
            const [p, q] = [c.i + a * n, c.k + b * n];
            if (walked(key(p, q), c.y) || !isVoid(p, q, c.y)) { safe = true; break; }
            if (!found.has(key(p, q))) { safe = false; break; }
          }
          if (!safe && ++lost > 2) break;
        }
        verdict.set(block, is = lost <= 2);
      }
      if (is) kept.add(at);
    }
    // Tira a serrilha do contorno: cada casa segue a maioria das vizinhas.
    for (let turn = 0; turn < 3; turn++) {
      const vote: [number, boolean][] = [];
      for (const [at, c] of found) {
        if (c.step <= niche) continue;
        let near = 0;
        for (const [a, b] of AROUND) {
          const by = at + a * 8192 + b;
          if (kept.has(by) || !found.has(by)) near++;
        }
        if (near >= 5 !== kept.has(at)) vote.push([at, near >= 5]);
      }
      for (const [at, yes] of vote) if (yes) kept.add(at); else kept.delete(at);
    }
    // Só fica o que continua ligado a uma beirada.
    const joined = new Set<number>();
    let ring = [...kept].filter((at) => found.get(at)!.step === 1);
    ring.forEach((at) => joined.add(at));
    while (ring.length) {
      const next: number[] = [];
      for (const at of ring) for (const [a, b] of SIDES) {
        const near = at + a * 8192 + b;
        if (kept.has(near) && !joined.has(near)) { joined.add(near); next.push(near); }
      }
      ring = next;
    }
    for (const at of joined) {
      const { y } = found.get(at)!;
      if (!laid.has(at)) laid.set(at, y);
      const list = filled.get(at);
      if (list) list.push(y); else filled.set(at, [y]);
    }
    layers.push({ cells: [...joined].map((at) => found.get(at)!), below });
  }
  /** Já há piso posto logo abaixo? O de cima, vindo de uma escada ao lado, pairava a meio metro do pátio na frente da casa do bomb A da Ancient. */
  const doubled = (at: number, y: number, by = filled) => by.get(at)?.some((v) => v < y - 0.3 * m && v > y - m) ?? false;
  // Margem de duas casas: por baixo do piso que existe, sem fio de luz na emenda, e por trás da parede, que corta caminho.
  const spread = new Map<number, number[]>();
  const floors = layers.map(({ cells: laidHere, below }) => {
    const cells = laidHere.filter((c) => !doubled(key(c.i, c.k), c.y));
    const tiles = new Map<number, number>(cells.map((c) => [key(c.i, c.k), c.y]));
    const margin = new Map<number, number>();
    for (const c of cells) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const at = key(c.i + a, c.k + b);
      if (!tiles.has(at) && !margin.has(at)) margin.set(at, c.y);
    }
    for (const [at, y] of [...tiles, ...margin]) {
      const list = spread.get(at);
      if (list) list.push(y); else spread.set(at, [y]);
    }
    return { cells, tiles, margin, below };
  });
  for (const { cells, tiles, margin, below } of floors) {
    for (const [at, y] of margin) if (!doubled(at, y, spread)) tiles.set(at, y);
    const roofs = new Map<number, number>();
    const edges: Edge[] = [];
    /** Espelho de degrau: onde este piso acaba e outro continua um pouco acima. Em fila própria, para a altura dele não se misturar com a das paredes. */
    const rises: Edge[] = [];
    for (const { i, k, y, indoor } of cells) {
      const [x, z] = [i * side, k * side];
      const roof = over(i, k, y);
      const top = outside(x, z);
      const buried = y < top - BURIED * m;
      const lid = Math.min(top - 0.1 * m, y + 3.4 * m);
      if (roof === null && buried && indoor) roofs.set(key(i, k), lid);
      for (const [a, b] of SIDES) {
        const [p, q] = [i + a, k + b];
        const near = key(p, q);
        // Rampa é uma fila de faixas: a casa ao lado pode ser de outra, um pouco mais alta.
        const beside = Math.min(...(filled.get(near) ?? []).filter((v) => Math.abs(v - y) < 0.9 * m));
        if (beside < y + 0.3 * m || walked(near, y)) continue;
        const step = beside < Infinity;
        const drawn = below(p, q, y);
        // Parede só onde não há nada embaixo; o degrau também pede espelho quando o que há é a laje do mapa, lá no fundo.
        if (step ? typeof drawn === 'number' && drawn > y - 0.5 * m : drawn !== null) continue;
        if (!pass(i, k, p, q, y)) continue;
        // Cantos da casa em meias casas; de um para o outro, a sala fica sempre do mesmo lado.
        const [mx, mz] = [2 * i + a, 2 * k + b];
        const [from, to]: [number, number][] = [[mx + b, mz - a], [mx - b, mz + a]];
        if (step) {
          rises.push({ from, to, low: y - 0.05 * m, high: beside - 0.03 * m, deck: beside - 0.03 * m });
          continue;
        }
        // Enterrada, a parede para no nível do pátio se ali fora não há telhado: a luz do dia entra por cima dela.
        const ceiling = roof ?? (buried ? lid : y + PARAPET * m);
        const high = buried && !cover(p * side, q * side) ? Math.min(ceiling, top + 0.1 * m) : ceiling;
        edges.push({ from, to, low: y - 0.05 * m, high: high + 0.04 * m, deck: deck(i, k, y) });
      }
    }
    const piece = Math.max(1, Math.round((PIECE * m) / side));
    slabs.push(...tile(tiles, side, piece, key, iOf, kOf, true, 0.02 * m), ...tile(roofs, side, piece, key, iOf, kOf, false, 0.1 * m));
    for (const line of [...chain(edges), ...chain(rises)]) panels.push(...wallsAlong(line, side / 2, m));
  }
  return { slabs, panels };
}

/** Beirada de uma casa que dá no nada. Cantos em meias casas. */
interface Edge { from: [number, number]; to: [number, number]; low: number; high: number; deck: number }

/** Beiradas em fila, cada uma começando onde a anterior acaba. */
function chain(edges: Edge[]): Edge[][] {
  const name = (p: [number, number]) => p.join();
  const starts = new Map<string, Edge[]>();
  const ends = new Set(edges.map((e) => name(e.to)));
  for (const e of edges) starts.set(name(e.from), [...(starts.get(name(e.from)) ?? []), e]);
  const lines: Edge[][] = [];
  // As pontas soltas primeiro; o que sobra são voltas fechadas.
  for (const first of [...edges.filter((e) => !ends.has(name(e.from))), ...edges]) {
    const line: Edge[] = [];
    for (let e: Edge | undefined = first; e;) {
      const list: Edge[] | undefined = starts.get(name(e.from));
      const n = list?.indexOf(e) ?? -1;
      if (n < 0) break;
      list!.splice(n, 1);
      line.push(e);
      e = starts.get(name(e.to))?.[0];
    }
    if (line.length) lines.push(line);
  }
  return lines;
}

/** Quanto a parede reta pode se afastar da beirada em degraus, em metros. */
const SLACK = 0.4;

/** A fila de beiradas vira poucas paredes retas, em peças de até PIECE metros. */
function wallsAlong(line: Edge[], unit: number, m: number): Panel[] {
  const points = [line[0].from, ...line.map((e) => e.to)].map(([x, z]) => [x * unit, z * unit]);
  const keep = new Set([0, points.length - 1]);
  const split = (a: number, b: number) => {
    let [far, at] = [SLACK * m, -1];
    const [dx, dz] = [points[b][0] - points[a][0], points[b][1] - points[a][1]];
    const long = Math.hypot(dx, dz);
    for (let n = a + 1; n < b; n++) {
      const [x, z] = [points[n][0] - points[a][0], points[n][1] - points[a][1]];
      const away = long < 1e-6 ? Math.hypot(x, z) : Math.abs(x * dz - z * dx) / long;
      if (away > far) [far, at] = [away, n];
    }
    if (at < 0) return;
    keep.add(at);
    split(a, at);
    split(at, b);
  };
  split(0, points.length - 1);
  const stops = [...keep].sort((a, b) => a - b);
  const out: Panel[] = [];
  for (let n = 1; n < stops.length; n++) {
    const [a, b] = [stops[n - 1], stops[n]];
    let [[x0, z0], [x1, z1]] = [points[a], points[b]];
    const long = Math.hypot(x1 - x0, z1 - z0);
    if (long < 1e-6) continue;
    const [tx, tz] = [(x1 - x0) / long, (z1 - z0) / long];
    // As pontas soltas entram um pouco na parede vizinha.
    if (n === 1) [x0, z0] = [x0 - tx * 0.3 * m, z0 - tz * 0.3 * m];
    if (n === stops.length - 1) [x1, z1] = [x1 + tx * 0.3 * m, z1 + tz * 0.3 * m];
    const part = line.slice(a, b);
    const low = Math.min(...part.map((e) => e.low));
    const pieces = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (PIECE * m)));
    for (let k = 0; k < pieces; k++) {
      const [u, v] = [k / pieces, (k + 1) / pieces];
      // Cada peça com a altura do que há em cima dela: um canto embaixo do prédio levantava a rua inteira até o telhado.
      const here = part.slice(Math.floor(u * part.length), Math.ceil(v * part.length));
      const high = Math.min(Math.max(...here.map((e) => e.high)), ...here.map((e) => e.deck));
      out.push({ x0: x0 + (x1 - x0) * u, z0: z0 + (z1 - z0) * u, x1: x0 + (x1 - x0) * v, z1: z0 + (z1 - z0) * v, low, high, nx: -tz, nz: tx });
    }
  }
  return out;
}

/** Junta casas da mesma altura em placas quadradas de até `piece` casas de lado. */
function tile(
  cells: Map<number, number>, side: number, piece: number, key: (i: number, k: number) => number, iOf: (at: number) => number, kOf: (at: number) => number, up: boolean, slack: number,
): Slab[] {
  const out: Slab[] = [];
  const left = new Map(cells);
  for (const at of [...cells.keys()].sort((a, b) => a - b)) {
    const y = left.get(at);
    if (y === undefined) continue;
    const [i, k] = [iOf(at), kOf(at)];
    const same = (p: number, q: number) => Math.abs((left.get(key(p, q)) ?? Infinity) - y) < slack;
    let [w, h] = [1, 1];
    while (h < piece && same(i, k + h)) h++;
    grow: while (w < piece) {
      for (let q = 0; q < h; q++) if (!same(i + w, k + q)) break grow;
      w++;
    }
    for (let p = 0; p < w; p++) for (let q = 0; q < h; q++) left.delete(key(i + p, k + q));
    out.push({ x0: (i - 0.5) * side, z0: (k - 0.5) * side, x1: (i + w - 0.5) * side, z1: (k + h - 0.5) * side, y, up });
  }
  return out;
}
