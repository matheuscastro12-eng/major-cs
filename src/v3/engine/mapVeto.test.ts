import { describe, expect, it } from 'vitest';
import { MAP_IDS } from '../data/maps.ts';
import { createVetoState } from '../data/initialState.ts';
import type { MapId } from '../types.ts';
import { adviseVeto, answerVeto } from './mapVeto.ts';

const rates = (of: (i: number) => number) => ({ mapWinrates: Object.fromEntries(MAP_IDS.map((id, i) => [id, of(i)])) as Record<MapId, number> });
const [us, them] = [rates((i) => 40 + i * 3), rates(() => 50)];

describe('veto contra a casa', () => {
  it('o rival tira o nosso melhor mapa, e a sugestão tira o nosso pior', () => {
    const start = createVetoState('BO1');
    expect(adviseVeto(start, us, them)).toBe(MAP_IDS[0]);
    const next = answerVeto(start, MAP_IDS[0], us, them);
    expect(next.steps.map((x) => [x.by, x.mapId])).toEqual([['TR', MAP_IDS[0]], ['CT', MAP_IDS[6]]]);
    expect(answerVeto(next, MAP_IDS[0], us, them)).toBe(next);
  });

  it.each(['BO1', 'BO3'] as const)('%s seguindo a sugestão fecha com cada mapa usado uma vez', (format) => {
    let veto = createVetoState(format);
    for (let tip = adviseVeto(veto, us, them); tip; tip = adviseVeto(veto, us, them)) veto = answerVeto(veto, tip, us, them);
    expect(veto.completed).toBe(true);
    expect(veto.steps.map((x) => x.mapId).toSorted()).toEqual([...MAP_IDS].toSorted());
    expect(veto.pickedMaps).toHaveLength(format === 'BO1' ? 1 : 3);
  });
});
