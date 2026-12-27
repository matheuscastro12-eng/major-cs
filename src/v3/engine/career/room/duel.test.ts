// O jogo entre dois técnicos não pode ter dono da casa: quem pergunta primeiro não ganha nada com isso.
import { describe, expect, test } from 'vitest';
import { MAP_IDS } from '../../../data/maps.ts';
import { winProbability } from '../shared.ts';
import { duelGap, resolveDuel, sideOf, STYLE_EDGE } from './duel.ts';
import { createRoom } from './turn.ts';
import { DUEL_STYLES, NO_ORDERS, viewsOf } from './state.ts';
import type { DuelOrders } from './state.ts';

const [furia, mouz] = viewsOf(createRoom('duelo', ['furia', 'mouz']));
const side = (view: typeof furia, orders: Partial<DuelOrders> = {}) => ({ view, orders: { ...NO_ORDERS, ...orders } });

describe('confronto direto', () => {
  test('a chance de um é o que falta à do outro, em todo mapa e plano', () => {
    for (const map of MAP_IDS) for (const mine of DUEL_STYLES) for (const theirs of DUEL_STYLES) {
      const [a, b] = [side(furia, { style: mine }), side(mouz, { style: theirs })];
      expect(duelGap(a, b, map)).toBeCloseTo(-duelGap(b, a, map), 9);
      expect(winProbability(duelGap(a, b, map)) + winProbability(duelGap(b, a, map))).toBeCloseTo(1, 9);
    }
  });

  test('trocar a ordem dos técnicos não troca o resultado', () => {
    for (const bestOf of [1, 3, 5] as const) for (let i = 0; i < 20; i++) {
      expect(resolveDuel(side(furia), side(mouz), bestOf, `jogo-${i}`)).toEqual(resolveDuel(side(mouz), side(furia), bestOf, `jogo-${i}`));
    }
  });

  test('veto e plano obedecem às ordens', () => {
    const plan = { bans: [MAP_IDS[0], MAP_IDS[1]], picks: [MAP_IDS[2]] };
    const r = resolveDuel(side(furia, { ...plan, style: 'AGRESSIVO' }), side(mouz, { style: 'LENTO' }), 3, 'ordens');
    const ours = r.steps.filter((s) => s.clubId === 'furia');
    expect(ours[0]).toMatchObject({ action: 'BAN', mapId: MAP_IDS[0] });
    expect(new Set(r.steps.map((s) => s.mapId)).size).toBe(MAP_IDS.length);
    const gap = (a: Partial<DuelOrders>, b: Partial<DuelOrders>) => duelGap(side(furia, a), side(mouz, b), MAP_IDS[0]);
    expect(gap({ style: 'AGRESSIVO' }, { style: 'LENTO' }) - gap({}, {})).toBeCloseTo(STYLE_EDGE, 9);
  });

  test('os dois contam o mesmo jogo, cada um do seu lado', () => {
    const r = resolveDuel(side(furia), side(mouz), 3, 'lados');
    const [f, m] = [sideOf(r, 'furia'), sideOf(r, 'mouz')];
    f.maps.forEach((map, i) => {
      expect([map.scoreUser, map.scoreOpponent]).toEqual([m.maps[i].scoreOpponent, m.maps[i].scoreUser]);
      expect([...map.rounds!].filter((x) => x === 'U')).toHaveLength(map.scoreUser);
    });
  });
});
