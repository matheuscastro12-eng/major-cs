import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { createInitialCareerState } from '../../data/initialState.ts';
import { findPlan, MAP_IDS, MAP_LANES, MAP_TACTICAL_PLANS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createLiveMatch, getPlanSite, ROUND_SECONDS, startNextRound, tickLiveMatch } from '../liveMatch.ts';
import { mirrorMatch, redactMatch } from '../ut/pvp.ts';
import {
  classifyDemoBuy, ctHolds, ctRotationDelay, DEMO_MAP_IDS, DEMO_SOURCES, DEMO_ZONES, demoHeadshotRate, demoZoneOf, entryRoutes, EXECUTE_CLOCK_RANGE,
  executeAtClock, executeUtility, getDemoCombatTelemetry, getDemoPlaybook, parseSetup, pickCtSetup, pickTrStrat, samplePlantTime,
} from './demoPlaybooks.ts';
import type { DemoBuy, DemoShare, Zone } from './demoPlaybooks.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (id: MapId) => metaFiles[`/public/maps3d/${id}_meta.json`];
const BUYS: DemoBuy[] = ['pistol', 'eco', 'force', 'gun'];
const SITES = ['A', 'B'] as const;
const DRAWS = 6000;
/** Mais de quatro desvios-padrão da pior proporção com DRAWS sorteios. */
const TOLERANCE = 0.03;

const sum = (values: number[]) => values.reduce((s, v) => s + v, 0);

function frequencies(draw: () => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < DRAWS; i++) {
    const k = draw();
    out[k] = (out[k] ?? 0) + 1 / DRAWS;
  }
  return out;
}

function expectShares(actual: Record<string, number>, expected: Record<string, number>): void {
  const total = sum(Object.values(expected));
  for (const k of Object.keys(actual)) expect(expected).toHaveProperty(k);
  for (const [k, share] of Object.entries(expected)) {
    expect(Math.abs((actual[k] ?? 0) - share / total), k).toBeLessThan(TOLERANCE);
  }
}

const asRecord = (list: DemoShare[]) => Object.fromEntries(list.map((s) => [s.k, s.share]));

describe('dados das demos', () => {
  it('traz os sete mapas da engine, a Overpass e as fontes', () => {
    expect([...DEMO_MAP_IDS].sort()).toEqual([...MAP_IDS, 'de_overpass'].sort());
    expect(Object.keys(DEMO_SOURCES).length).toBeGreaterThan(0);
  });

  it.each(DEMO_MAP_IDS)('%s: distribuições completas somam 1, e as cortadas não passam de 1', (id) => {
    const p = getDemoPlaybook(id);
    expect(p.rounds).toBeGreaterThan(1000);
    const complete = [
      p.trBuyMix, p.endReasons, p.ct.styles, p.tr.plantSite, p.tr.earlyShape, p.tr.tempo, p.combat.openingKillWinner,
      ...BUYS.flatMap((b) => [p.tr.tempoByBuy[b]!, p.tr.earlyShapeByBuy[b]!]),
    ];
    for (const d of complete) expect(Math.abs(sum(Object.values(d as Record<string, number>)) - 1)).toBeLessThan(0.01);
    const cut = [p.ct.setups, ...BUYS.map((b) => p.ct.setupsByBuy[b]!), ...Object.values(p.ct.holds), ...SITES.map((s) => p.tr.entryRoutes[s])];
    for (const list of cut) {
      expect(list.length).toBeGreaterThan(0);
      expect(sum(list.map((s) => s.share))).toBeLessThan(1.01);
    }
    for (const { k } of [...p.ct.setups, ...BUYS.flatMap((b) => p.ct.setupsByBuy[b]!)]) {
      expect(sum(Object.values(parseSetup(k)))).toBe(5);
    }
  });

  it.each(MAP_IDS)('%s: holds, rotas e granadas expostos só usam landmarks do mapa', (id) => {
    const nodes = new Set(MAP_LANES[id].flat());
    const names = [
      ...(['A', 'M', 'B'] as Zone[]).flatMap((z) => {
        const holds = ctHolds(id, z);
        expect(holds.length).toBeGreaterThan(0);
        return holds.map((h) => h.k);
      }),
      ...SITES.flatMap((s) => {
        expect(entryRoutes(id, s).length).toBeGreaterThan(0);
        expect(executeUtility(id, s).length).toBeGreaterThan(0);
        return [...entryRoutes(id, s).flatMap((r) => r.nodes), ...executeUtility(id, s).flatMap((u) => [u.target, u.origin ?? u.target])];
      }),
    ];
    for (const name of names) {
      expect(metaOf(id).landmarks, name).toHaveProperty(name);
      expect(nodes.has(name), name).toBe(true);
    }
  });

  it('descarta callout que não é nó', () => {
    expect(getDemoPlaybook('de_ancient').ct.holds.A.some((h) => h.k === 'Outside')).toBe(true);
    expect(ctHolds('de_ancient', 'A').some((h) => h.k === 'Outside')).toBe(false);
    expect(executeUtility('de_inferno', 'A').some((u) => u.target === 'Graveyard')).toBe(false);
  });
});

describe('sorteios', () => {
  it('a mesma semente devolve o mesmo setup e a mesma strat', () => {
    for (const id of MAP_IDS) {
      expect(pickCtSetup(id, 'gun', makeRng(7))).toEqual(pickCtSetup(id, 'gun', makeRng(7)));
      expect(pickTrStrat(id, 'gun', makeRng(7))).toEqual(pickTrStrat(id, 'gun', makeRng(7)));
    }
  });

  it.each(MAP_IDS)('%s: as frequências sorteadas batem com as das demos', (id) => {
    const { ct, tr } = getDemoPlaybook(id);
    const rng = makeRng(2026);
    for (const buy of ['gun', 'pistol'] as const) {
      expectShares(frequencies(() => pickCtSetup(id, buy, rng).label), asRecord(ct.setupsByBuy[buy]!));
      const strats = Array.from({ length: DRAWS }, () => pickTrStrat(id, buy, rng));
      const next = (read: (s: (typeof strats)[number]) => string) => {
        let i = 0;
        return frequencies(() => read(strats[i++]));
      };
      expectShares(next((s) => s.site), tr.plantSite);
      expectShares(next((s) => s.tempo), tr.tempoByBuy[buy]!);
      expectShares(next((s) => s.shape), tr.earlyShapeByBuy[buy]!);
    }
  });

  it.each(MAP_IDS)('%s: cinco CTs, na zona do setup, sem repetir callout enquanto há opção', (id) => {
    const rng = makeRng(11);
    for (let i = 0; i < 400; i++) {
      const setup = pickCtSetup(id, BUYS[i % 4], rng);
      expect(setup.holds).toHaveLength(5);
      for (const zone of ['A', 'M', 'B'] as Zone[]) {
        const options = ctHolds(id, zone).map((h) => h.k);
        const used = setup.holds.filter((h) => h.zone === zone).map((h) => h.landmark);
        expect(used).toHaveLength(setup.counts[zone]);
        for (const name of used) expect(options).toContain(name);
        expect(new Set(used).size).toBe(Math.min(used.length, options.length));
      }
    }
  });

  it('o primeiro callout de uma zona segue a frequência dos holds', () => {
    const rng = makeRng(5);
    const first = () => {
      let hold;
      while (!hold) hold = pickCtSetup('de_mirage', 'gun', rng).holds.find((h) => h.zone === 'A');
      return hold.landmark;
    };
    expectShares(frequencies(first), asRecord(ctHolds('de_mirage', 'A')));
  });

  it.each(DEMO_MAP_IDS)('%s: o plant sorteado segue os quantis e a faixa do ritmo', (id) => {
    const rng = makeRng(3);
    for (const site of SITES) {
      const q = getDemoPlaybook(id).tr.plantTimeSec[site];
      const times = Array.from({ length: DRAWS }, () => samplePlantTime(id, site, rng)).sort((a, b) => a - b);
      expect(times[0]).toBeGreaterThanOrEqual(q.p10);
      expect(times[DRAWS - 1]).toBeLessThanOrEqual(q.p90);
      expect(Math.abs(times[DRAWS / 2] - q.p50)).toBeLessThan(2.5);
      for (let i = 0; i < 200; i++) {
        expect(samplePlantTime(id, site, rng, 'fast')).toBeLessThanOrEqual(Math.max(45, q.p10) + 1e-9);
        const mid = samplePlantTime(id, site, rng, 'mid');
        expect(mid).toBeGreaterThanOrEqual(45 - 1e-9);
        expect(mid).toBeLessThanOrEqual(75 + 1e-9);
        expect(samplePlantTime(id, site, rng, 'late')).toBeGreaterThanOrEqual(75 - 1e-9);
      }
    }
  });

  it('o relógio do execute cai com o tempo de plant e fica na faixa segura', () => {
    for (const id of MAP_IDS) for (const site of SITES) {
      expect(executeAtClock(70, id, site)).toBeGreaterThan(executeAtClock(90, id, site));
      expect(executeAtClock(1, id, site)).toBe(EXECUTE_CLOCK_RANGE.max);
      expect(executeAtClock(ROUND_SECONDS + 20, id, site)).toBe(EXECUTE_CLOCK_RANGE.min);
    }
  });

  it('a compra usa os cortes do minerador', () => {
    expect([[true, 5000], [false, 1999], [false, 2000], [false, 3799], [false, 3800]].map(([p, v]) => classifyDemoBuy(p as boolean, v as number)))
      .toEqual(['pistol', 'eco', 'force', 'force', 'gun']);
  });

  it('a telemetria exposta é a do arquivo', () => {
    for (const id of DEMO_MAP_IDS) {
      const p = getDemoPlaybook(id);
      const t = getDemoCombatTelemetry(id);
      expect(t.headshotRate).toEqual({ TR: p.combat.headshotRate.t, CT: p.combat.headshotRate.ct });
      expect(demoHeadshotRate(id, 'TR')).toBe(p.combat.headshotRate.t);
      expect(t.counterStrafeShare).toBe(p.telemetry.counterStrafeShare);
      expect(t.pitchByZone.CT.A).toBe(p.telemetry.pitchMedianByZoneSide['ct:A']);
      expect(t.pitchByZone.TR.B).toBe(p.telemetry.pitchMedianByZoneSide['t:B']);
      expect(ctRotationDelay(id, 'A')).toBe(p.ct.rotationDelaySec.A.p50);
    }
  });
});

describe('integração com a partida', () => {
  const start = (id: MapId, seed: number) => createLiveMatch(createInitialCareerState(), id, { startRound: 1, seed });
  const goalOf = (u: LiveMatchState['units'][number]) => u.route[u.route.length - 1] ?? u.targetLandmark;

  it.each(MAP_IDS)('%s: partida completa, com setups e tempos de execute vindos dos dados', (id) => {
    const { ct } = getDemoPlaybook(id);
    const known = new Set([...ct.setups, ...BUYS.flatMap((b) => ct.setupsByBuy[b]!)].map((s) => s.k));
    const holds = new Set((['A', 'M', 'B'] as Zone[]).flatMap((z) => ctHolds(id, z).map((h) => h.k)));
    const setups = new Set<string>();
    const clocks = new Set<number>();
    let m = start(id, 5);
    let seen = 0;
    for (let t = 0; t < 6000 && !m.finished; t++) {
      if (m.round !== seen) {
        seen = m.round;
        expect(known.has(m.ctSetupLabel!)).toBe(true);
        setups.add(m.ctSetupLabel!);
        clocks.add(m.executeAtClockSec);
        expect(m.executeAtClockSec).toBeGreaterThanOrEqual(EXECUTE_CLOCK_RANGE.min);
        expect(m.executeAtClockSec).toBeLessThanOrEqual(EXECUTE_CLOCK_RANGE.max);
        const plan = findPlan(id, m.roundPlanId)!;
        expect(getPlanSite(plan) ?? m.targetSite).toBe(m.targetSite);
        expect(m.trStratLabel?.startsWith(m.targetSite)).toBe(true);
      }
      m = tickLiveMatch(m, 1, metaOf(id));
    }
    expect(m.finished).toBe(true);
    expect(setups.size).toBeGreaterThan(2);
    expect(clocks.size).toBeGreaterThan(5);

    const opening = start(id, 9);
    for (const u of opening.units.filter((x) => x.side === 'CT')) expect(holds.has(goalOf(u))).toBe(true);
  });

  it('o plano escolhido manda no bomb, e o tempo continua vindo das demos', () => {
    const plan = MAP_TACTICAL_PLANS.de_mirage.find((p) => getPlanSite(p) === 'B')!;
    const clocks = new Set<number>();
    for (let seed = 0; seed < 20; seed++) {
      const ended: LiveMatchState = { ...start('de_mirage', seed), roundPhase: 'ended' };
      const m = startNextRound(ended, { trPlanId: plan.id });
      expect(m).toMatchObject({ roundPlanId: plan.id, targetSite: 'B', trStratLabel: null });
      clocks.add(m.executeAtClockSec);
    }
    expect(clocks.size).toBeGreaterThan(10);
  });

  it('CT fora das posições clássicas também roda para o bomb atacado, depois da demora real', () => {
    const delay = ctRotationDelay('de_mirage', 'A');
    const base = start('de_mirage', 1);
    const plan = MAP_TACTICAL_PLANS.de_mirage.find((p) => getPlanSite(p) === 'A')!;
    const m: LiveMatchState = {
      ...base, roundPlanId: plan.id, targetSite: 'A', roundPhase: 'execute', executeAtClockSec: 60, roundClockSec: 60 - delay + 0.3,
      units: base.units.map((u) => {
        const at = u.side === 'CT' ? 'Truck' : 'TSpawn';
        return { ...u, originLandmark: at, targetLandmark: at, progress: 1, route: [] };
      }),
    };
    const before = tickLiveMatch(m, 0.2, metaOf('de_mirage'));
    expect(before.ctRotated).toBe(false);
    const after = tickLiveMatch(before, 0.2, metaOf('de_mirage'));
    expect(after.ctRotated).toBe(true);
    for (const u of after.units.filter((x) => x.side === 'CT')) expect(goalOf(u)).toBe('BombsiteA');
  });

  it('no PvP cada lado só vê o próprio setup', () => {
    const m = start('de_mirage', 3);
    expect(m.ctSetupLabel && m.trStratLabel).toBeTruthy();
    const secrets = { planId: null, comms: [] };
    const [mine, theirs] = [redactMatch(m, secrets), redactMatch(mirrorMatch(m, m.opponent), secrets)];
    expect([mine.ctSetupLabel ?? null, mine.trStratLabel]).toEqual([null, m.trStratLabel]);
    expect([theirs.ctSetupLabel, theirs.trStratLabel ?? null]).toEqual([m.ctSetupLabel, null]);
  });
});

describe('régua de zonas', () => {
  it('é a mesma do minerador, callout por callout', () => {
    const py = readFileSync(new URL('../../../../scripts/cs2_demo_zones.py', import.meta.url), 'utf8');
    for (const id of MAP_IDS) {
      const line = py.split('\n').find((l) => l.includes(`'${id}':`))!;
      const zones = Object.fromEntries([...line.matchAll(/'([AMB])':'([^']*)'/g)].map(([, z, names]) => [z, names]));
      expect(DEMO_ZONES[id], id).toEqual(zones);
    }
  });
  it('o LongDog da Train é A, como as demos contam', () => {
    expect(demoZoneOf('de_train', 'LongDog')).toBe('A');
    expect(demoZoneOf('de_train', 'BackofB')).toBe('B');
    expect(demoZoneOf('de_train', 'Inexistente')).toBeUndefined();
  });
});
