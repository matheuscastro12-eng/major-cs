// O que o minimapa desenha por cima do mapa: a rota até o bomb e a fumaça, cada uma no lugar certo da imagem.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import type { MapId, MapMeta } from '../../types.ts';
import { NavPaths } from './navPaths.ts';
import type { MapNavData } from './navPaths.ts';
import { radarCloud } from './radarCloud.ts';

const json = <T>(name: string) => JSON.parse(readFileSync(new URL(`../../../../public/maps3d/${name}`, import.meta.url), 'utf8')) as T;
const paths = (id: MapId) => new NavPaths(json<MapMeta>(`${id}_meta.json`), json<MapNavData>(`${id}_nav.json`));

describe('a rota no minimapa', () => {
  it.each(MAP_IDS)('%s: termina no bomb, sem atravessar o mapa nem sair da imagem', (id) => {
    const nav = paths(id), { tr: [from], siteA, siteB } = MAP_UNIT_POSITIONS[id];
    for (const to of [siteA, siteB]) {
      const line = nav.line(from, to), end = nav.at(nav.path(from, to).at(-2)!, to, 1);
      expect(line.length).toBeGreaterThanOrEqual(4);
      expect(line.flat().every((v) => v >= 0 && v <= 1)).toBe(true);
      expect(line.at(-1)![0]).toBeCloseTo(0.5 + end.x / 100, 5);
      expect(line.at(-1)![1]).toBeCloseTo(0.5 + end.z / 100, 5);
      // Um passo do desenho nunca atravessa o mapa.
      for (let i = 1; i < line.length; i++) expect(Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])).toBeLessThan(0.2);
    }
    expect(nav.line(siteA, siteA)).toEqual([]);
  });
});

it('a fumaça abre no radar onde abriu no chão, e o fogo é menor do que ela', () => {
  const smoke = radarCloud({ x: 0, z: 0 }, 2, false), fire = radarCloud({ x: 10, z: -5 }, 2, true);
  expect(smoke).toMatchObject({ x: 0.5, y: 0.5, fire: false });
  expect(fire).toMatchObject({ x: 0.7, y: 0.4, fire: true });
  expect(fire.r).toBeLessThan(smoke.r);
});
