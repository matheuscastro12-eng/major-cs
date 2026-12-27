import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseMapMesh } from './environment.ts';
import { MeshRay } from './meshRay.ts';
import { basePixelRatio, PIXEL_BUDGET, ResolutionGovernor } from './resolution.ts';
import { seeded } from './textures.ts';

describe('raio contra a malha', () => {
  it.each(['de_dust2', 'de_nuke'])('%s: mesma parede que o Raycaster do three', (mapId) => {
    const file = readFileSync(new URL(`../../../../public/maps3d/${mapId}.bin`, import.meta.url));
    const geometry = parseMapMesh(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const ray = new MeshRay(geometry.getAttribute('position').array);
    const caster = new THREE.Raycaster();
    const rand = seeded(11);
    let walls = 0;
    // 1 em 3 só anda num eixo: a grade tem caso próprio para raio reto e vertical.
    for (let n = 0; n < 60; n++) {
      const from = new THREE.Vector3((rand() - 0.5) * 110, rand() * 12, (rand() - 0.5) * 110);
      const to = n % 3 ? new THREE.Vector3((rand() - 0.5) * 110, rand() * 12, (rand() - 0.5) * 110)
        : from.clone().setComponent((n / 3) % 3, (rand() - 0.5) * 80);
      const length = from.distanceTo(to);
      caster.set(from, to.clone().sub(from).normalize());
      caster.far = length;
      const expected = caster.intersectObject(mesh, false)[0]?.distance ?? null;
      const t = ray.hit(from, to);
      if (expected === null) expect(t).toBeNull();
      else {
        walls++;
        expect(t! * length).toBeCloseTo(expected, 2);
      }
    }
    expect(walls).toBeGreaterThan(10);
  });

  it('malha vazia não tem parede', () => {
    expect(new MeshRay([]).hit({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });
});

describe('resolução do canvas', () => {
  /** Roda `seconds` de quadros; `gap` recebe a escala atual. */
  const play = (g: ResolutionGovernor, seconds: number, gap: (scale: number) => number, work = 3) => {
    for (let t = 0; t < seconds;) {
      const ms = gap(g.scale);
      g.frame(ms, work);
      t += ms / 1000;
    }
  };

  it('tela grande para no orçamento e tela pequena usa a densidade dela', () => {
    expect(basePixelRatio(1440, 810, 2, 'high') ** 2 * 1440 * 810).toBeCloseTo(PIXEL_BUDGET.high, -1);
    expect(basePixelRatio(390, 400, 3, 'low')).toBe(1.5);
    // Nunca abaixo de 1 pixel por ponto antes de o governador medir.
    expect(basePixelRatio(3840, 2160, 1, 'high')).toBe(1);
  });

  it('em tela grande o gráfico leve não pinta mais que uma Full HD, e nas outras nada muda', () => {
    const painted = (w: number, h: number, device: number) => basePixelRatio(w, h, device, 'low') ** 2 * w * h;
    for (const [w, h, device] of [[2560, 1440, 1], [2560, 1440, 1.5], [3840, 2160, 1], [3440, 1440, 1]]) expect(painted(w, h, device)).toBeCloseTo(1920 * 1080, -1);
    for (const [w, h, device] of [[1920, 1080, 1], [1366, 768, 1], [1280, 720, 1]]) expect(basePixelRatio(w, h, device, 'low')).toBe(1);
    // Navegador com o zoom para fora: a tela tem menos de 1 pixel por ponto e continua mandando.
    expect(basePixelRatio(1920, 1080, 0.8, 'low')).toBe(0.8);
  });

  it('placa lenta perde pixels até fluir', () => {
    const g = new ResolutionGovernor();
    play(g, 20, (scale) => Math.max(16.7, 34 * scale ** 2));
    expect(g.scale).toBeLessThan(0.8);
    expect(34 * g.scale ** 2).toBeLessThanOrEqual(19);
  });

  it('quando o limite não é a placa, a imagem fica inteira', () => {
    const blocked = new ResolutionGovernor();
    play(blocked, 25, () => 33.3);
    expect(blocked.scale).toBe(1);
    const busy = new ResolutionGovernor();
    play(busy, 25, () => 33.3, 30);
    expect(busy.scale).toBe(1);
  });

  it('volta a subir quando sobra folga e não fica oscilando', () => {
    const g = new ResolutionGovernor();
    play(g, 5, (scale) => 30 * scale ** 2);
    expect(g.scale).toBeLessThan(1);
    play(g, 90, () => 16.7);
    expect(g.scale).toBe(1);
    const edge = new ResolutionGovernor();
    let changes = 0;
    let last = edge.scale;
    play(edge, 120, (scale) => {
      if (scale !== last) changes++;
      last = scale;
      return scale === 1 ? 24 : 16.7;
    });
    // Desce, tenta subir uma vez, desce de novo e fica: cada troca é um quadro travado.
    expect(changes).toBeLessThanOrEqual(3);
  });

  /** 20 s em que um quadro em cada cinco leva o dobro; `owing` diz se a placa ainda devia o anterior. */
  const stutter = (owing: boolean) => {
    const g = new ResolutionGovernor();
    for (let i = 0; i < 1000; i++) g.frame(i % 5 || g.scale < 1 ? 16.7 : 33.3, 3, owing);
    return g;
  };

  it('um quadro atrasado em cada cinco já conta, mesmo com a mediana em dia', () => {
    expect(stutter(true).scale).toBeLessThan(1);
  });

  it('quadro que atrasou com a placa livre não tira pixel', () => {
    expect(stutter(false).scale).toBe(1);
  });

  it('um engasgo sozinho não muda o tamanho', () => {
    const g = new ResolutionGovernor();
    for (let i = 0; i < 1000; i++) g.frame(i % 100 ? 16.7 : 240, 3);
    expect(g.scale).toBe(1);
  });

  it('placa fraca já abre no tamanho dela; a que dá conta abre inteira', () => {
    const [weak, fine] = [new ResolutionGovernor(), new ResolutionGovernor()];
    weak.start(60);
    fine.start(18);
    expect(weak.scale).toBeLessThan(0.65);
    expect(fine.scale).toBe(1);
  });

  it('na abertura diz se a placa não é para esta qualidade, nem encolhendo a imagem', () => {
    const heavy = (ms: number, seen?: boolean) => {
      const g = new ResolutionGovernor();
      g.start(ms, seen);
      return g.heavy;
    };
    expect([18, 50, 90, Infinity].map((ms) => heavy(ms))).toEqual([false, false, true, true]);
    // Aba escondida durante a abertura: o relógio lento não condena a placa.
    expect(heavy(1000, false)).toBe(false);
  });

  it('quando baixar não adianta, não fica trocando de tamanho a partida inteira', () => {
    const g = new ResolutionGovernor();
    let changes = 0;
    let last = g.scale;
    // Limite fora da placa por 10 minutos: cada tentativa inútil desce e volta.
    play(g, 600, (scale) => {
      if (scale !== last) changes++;
      last = scale;
      return 33.3;
    });
    expect(g.scale).toBe(1);
    // Duas tentativas, cada uma desce e volta. Antes eram duas trocas a cada 30 s.
    expect(changes).toBeLessThanOrEqual(4);
  });

  /**
   * Uma tela de 60: o quadro que passa do tempo espera a volta seguinte inteira. `load(t)` é quanto ele encarece no segundo `t`, e uma parte
   * não encolhe com a imagem. Devolve o intervalo médio e as trocas de tamanho entre `from` e `to`, e a escala do fim.
   */
  const screen60 = (seconds: number, cost: number, load: (t: number) => number, [from, to]: [number, number]) => {
    const beat = 1000 / 60, g = new ResolutionGovernor();
    let [t, sum, n, changes, last] = [0, 0, 0, 0, g.scale];
    while (t < seconds) {
      const gpu = cost * load(t) * (0.3 + 0.7 * g.scale ** 2), gap = beat * Math.ceil(gpu / beat);
      g.frame(gap, 3, gpu > 14);
      t += gap / 1000;
      if (t >= from && t <= to) {
        sum += gap;
        n++;
        if (g.scale !== last) changes++;
      }
      last = g.scale;
    }
    return { gap: sum / n, changes, scale: g.scale };
  };

  it('um degrau que não muda nada na tela de 60 não faz o governador desistir', () => {
    // 22 ms no tamanho inteiro, 18 com um degrau a menos: os dois levam duas voltas da tela. Só o seguinte cabe em uma.
    const end = screen60(60, 22, () => 1, [5, 60]);
    expect(end.scale).toBe(0.74);
    expect(end.gap).toBeLessThan(17.2);
    // Uma tentativa de subir, que não se sustenta.
    expect(end.changes).toBeLessThanOrEqual(2);
  });

  it('outro programa que toma metade da placa custa poucos segundos, e a imagem volta quando ele sai', () => {
    const shared = (t: number) => (t > 30 && t < 90 ? 2 : 1);
    expect(screen60(90, 13, shared, [35, 90]).gap).toBeLessThan(17.2);
    const after = screen60(400, 13, shared, [90, 400]);
    expect(after.scale).toBe(1);
    expect(after.changes).toBeLessThanOrEqual(4);
  });

  it('placa que esquenta no meio da partida volta a correr lisa em poucos segundos', () => {
    // Dois minutos em dia; depois cada quadro encarece até 2,2 vezes em 20 s, e fica assim.
    const hot = (t: number) => 1 + 1.2 * Math.min(1, Math.max(0, (t - 120) / 20));
    expect(screen60(240, 13, hot, [145, 240]).gap).toBeLessThan(17.2);
  });
});
