// A marca gruda na peça certa: furo de bala, folha que ela atravessa e o queimado que sobe pelo degrau.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FINISH_NAMES } from '../dressing/finishes.ts';
import type { Finish } from '../dressing/finishes.ts';
import { MeshRay } from '../meshRay.ts';
import { GroundRows } from './ground.ts';
import { cutPolygon, Marks, MAX_HOLES_SHOWN } from './marks.ts';
import { Pieces } from './pieces.ts';
import { quad, steps } from './steps.testkit.ts';
import { MapSurfaces } from './surfaces.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('mancha de fogo', () => {
  it('pega o espelho dos degraus e a parede pelo lado do fogo', () => {
    const { ray, wall, floor, at, patch } = steps();
    const marks = new Marks(ray, new Pieces(null), 1, new GroundRows(1, floor, wall), {} as never);
    marks.scar('fire', at, 3.4, 0, patch, 0);
    const { geometry } = marks.group.children[0] as THREE.Mesh;
    const [p, n] = [geometry.getAttribute('position'), geometry.getAttribute('aNormal')];
    const risers = new Set<number>();
    const sides = new Set<number>();
    for (let i = 0; i < geometry.drawRange.count; i++) {
      if (Math.abs(n.getZ(i)) > 0.9) risers.add(Math.round(p.getZ(i) * 10) / 10);
      if (Math.abs(n.getX(i)) > 0.9) sides.add(Math.sign(n.getX(i)));
    }
    expect([...risers].sort()).toEqual([0, 0.4]);
    expect([...sides]).toEqual([-1]);
  });
});

describe('bala na parede', () => {
  /** Placa em `z`, de 2 x 2 m, no formato dos blocos do cenário. */
  const plate = (finish: Finish, z: number): THREE.Mesh => {
    const geometry = new THREE.BufferGeometry();
    const step = (v: number) => Math.round((v / 4) * 65535);
    geometry.setAttribute('position', new THREE.BufferAttribute(new Uint16Array([[1, 0], [3, 0], [3, 2], [1, 2]].flatMap(([x, y]) => [step(x), step(y), step(z), 0])), 4, true));
    geometry.setAttribute('aTint', new THREE.BufferAttribute(new Uint8Array(Array.from({ length: 4 }, () => [200, 120, 60, FINISH_NAMES.indexOf(finish)]).flat()), 4));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new THREE.Mesh(geometry);
    mesh.position.set(-2, 0, 0);
    mesh.scale.setScalar(4);
    return mesh;
  };
  const wallTris = quad([-4, 0, 0], [4, 0, 0], [4, 4, 0], [-4, 4, 0]);
  const scene = (...plates: THREE.Mesh[]) => {
    const group = new THREE.Group();
    group.add(...plates);
    const [ray, pieces] = [new MeshRay(wallTris), new Pieces(group)];
    return { ray, pieces, surfaces: new MapSurfaces(ray, pieces, new Uint8Array(12), 'de_dust2', 1) };
  };
  const [AT, OUT, WAY] = [V(0, 1, 0), V(0, 0, 1), V(0, 0, -1)];

  it('para no caixote que está na frente da parede e atravessa a folha', () => {
    const got = scene(plate('wood', 0.3), plate('leaf', 0.5)).surfaces.strike(AT, OUT, WAY);
    expect([got.kind, got.piece]).toEqual(['wood', true]);
    expect(got.at.z).toBeCloseTo(0.3, 3);
    expect(got.normal.z).toBeCloseTo(1);
    expect(got.leaves?.at.z).toBeCloseTo(0.5, 3);
  });

  it('sem peça, vale a parede do mapa; longe da frente, a peça não conta', () => {
    const got = scene(plate('leaf', 0.5)).surfaces.strike(AT, OUT, WAY);
    expect([got.piece, got.at.z]).toEqual([false, 0]);
    expect(got.leaves).not.toBeNull();
    expect(scene(plate('wood', 2)).surfaces.strike(AT, OUT, WAY).piece).toBe(false);
  });

  it('o furo não passa da quina, e os mais velhos dão lugar aos novos', () => {
    const { ray, pieces } = scene();
    const marks = new Marks(ray, pieces, 1, new GroundRows(1, () => 0, () => null), {} as never);
    const strike = { at: V(3.95, 1, 0), normal: OUT, kind: 'stone', piece: false } as const;
    marks.hole(strike, 0.1, 0);
    const p = (marks.group.children[1] as THREE.Mesh).geometry.getAttribute('position');
    const xs = Array.from({ length: 48 }, (_, i) => p.getX(i)).filter((x) => x !== 0);
    expect(Math.min(...xs)).toBeCloseTo(3.85, 4);
    expect(Math.max(...xs)).toBeCloseTo(4, 4);
    for (let i = 0; i < MAX_HOLES_SHOWN + 5; i++) marks.hole({ ...strike, at: V(0, 1, 0) }, 0.1, i);
    expect(marks.holeCount).toBe(MAX_HOLES_SHOWN);
  });

  it('corta o triângulo no limite', () => {
    const cut = cutPolygon([[0, 0, 0], [2, 0, 0], [0, 2, 0]], 0, 1, 1);
    expect(cut).toHaveLength(4);
    expect(Math.max(...cut.map((c) => c[0]))).toBe(1);
  });
});
