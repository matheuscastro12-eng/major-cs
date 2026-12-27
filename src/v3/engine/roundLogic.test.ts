import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LiveMatchState, LiveUnit, MapId, MapMeta, PlayerRole } from '../types.ts';
import { MAP_UNIT_POSITIONS } from '../data/maps.ts';
import { allIn, createLiveMatchFromLineups, getUnitPosition, tickLiveMatch } from './liveMatch.ts';
import { getDemoPlaybook } from './tactics/demoPlaybooks.ts';

const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];
const metaOf = (id: MapId): MapMeta => JSON.parse(readFileSync(`public/maps3d/${id}_meta.json`, 'utf8'));
const line = (prefix: string, skills = [82, 82, 82, 82, 82]) =>
  ROLES.map((role, i) => ({ id: prefix + i, nick: prefix + i, role, skill: skills[i] }));
const opponent = { id: 'x', name: 'X', tag: 'X' } as unknown as LiveMatchState['opponent'];

function play(mapId: MapId, seed: number, meta: MapMeta, onTick: (m: LiveMatchState, before: LiveMatchState) => void, skills?: number[]) {
  let m = createLiveMatchFromLineups({
    id: 'u', mapId, seed, opponent, stageLabel: 't', userMorale: 70, user: line('u', skills), rival: line('r', skills),
  });
  for (let i = 0; i < 40_000 && !m.finished; i++) {
    const before = m;
    m = tickLiveMatch(m, 0.2, meta);
    onTick(m, before);
  }
  expect(m.finished).toBe(true);
  return m;
}

const alive = (m: LiveMatchState, side: 'TR' | 'CT') => m.units.filter((u) => u.alive && u.side === side);
const fighting = (m: LiveMatchState, u: LiveUnit) => (m.contacts ?? []).some((c) => m.units[c.tr] === u || m.units[c.ct] === u);

describe('CT na bomba', () => {
  it.each<MapId>(['de_nuke', 'de_anubis', 'de_ancient'])('%s: quem está livre em cima da C4 defusa ou finge, não fica olhando', (id) => {
    const meta = metaOf(id);
    const { siteA, siteB } = MAP_UNIT_POSITIONS[id];
    let idle = 0;
    let worst = 0;
    let defuses = 0;
    for (const seed of [11, 22, 33]) {
      play(id, seed, meta, (m, before) => {
        const bomb = m.c4Site && meta.landmarks[m.c4Site === 'A' ? siteA : siteB];
        const free = m.c4State === 'planted' && bomb && m.roundPhase !== 'ended' && m.c4TimerSec > 11 && alive(m, 'CT').some((u) => {
          const p = getUnitPosition(u, meta);
          return Math.hypot(p.x - bomb.x, (p.y - bomb.y) * 2.5, p.z - bomb.z) < 2 && !fighting(m, u) && u.progress >= 1;
        });
        idle = free && !m.defuserId ? idle + 0.2 : 0;
        worst = Math.max(worst, idle);
        if (before.c4State !== 'defused' && m.c4State === 'defused') defuses++;
      });
    }
    // O blefe solta a bomba por no máximo quatro segundos.
    expect(worst).toBeLessThan(5);
    expect(defuses).toBeGreaterThan(0);
  });
});

describe('TR com vantagem', () => {
  it('com dois a mais, começa a execução em segundos', () => {
    const meta = metaOf('de_mirage');
    let since = 0;
    let worst = 0;
    for (const seed of [5, 6, 7]) {
      play('de_mirage', seed, meta, (m) => {
        const ahead = m.roundPhase === 'setup' && alive(m, 'TR').length >= alive(m, 'CT').length + 2;
        since = ahead ? since + 0.2 : 0;
        worst = Math.max(worst, since);
      });
    }
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThan(5);
  });
});

describe('rounds que não se repetem', () => {
  const stats = (id: MapId, seeds: number[]) => {
    const meta = metaOf(id);
    const shapes = new Map<string, number>();
    const pairs = { rounds: 0, early: 0 };
    for (const seed of seeds) {
      let counted = 0;
      play(id, seed, meta, (m, before) => {
        if (before.roundElapsedSec < 20 && m.roundElapsedSec >= 20) {
          const key = alive(m, 'TR').map((u) => u.targetLandmark).sort().join('|');
          shapes.set(key, (shapes.get(key) ?? 0) + 1);
        }
        if (m.roundKills.length && counted !== m.round) {
          counted = m.round;
          pairs.rounds++;
          if (m.roundElapsedSec < 15) pairs.early++;
        }
      });
    }
    return { shapes, ...pairs };
  };

  it.each<MapId>(['de_nuke', 'de_train', 'de_mirage'])('%s: a formação do TR muda e a briga não abre sempre na largada', (id) => {
    const { shapes, rounds, early } = stats(id, [1, 2, 3, 4]);
    const total = [...shapes.values()].reduce((a, b) => a + b, 0);
    expect(Math.max(...shapes.values()) / total).toBeLessThan(0.35);
    expect(shapes.size).toBeGreaterThan(10);
    expect(early / rounds).toBeLessThan(0.25);
  });

  it('a zona do primeiro contato na Nuke segue as demos: o lado de fora não leva quase todos os rounds', () => {
    const meta = metaOf('de_nuke');
    let outside = 0;
    let rounds = 0;
    for (const seed of [77, 154, 231, 308, 385]) {
      let counted = 0;
      play('de_nuke', seed, meta, (m) => {
        if (!m.roundKills.length || counted === m.round) return;
        counted = m.round;
        rounds++;
        const ct = m.units.find((u) => u.side === 'CT' && [m.roundKills[0].killerId, m.roundKills[0].victimId].includes(u.id))!;
        if (['Outside', 'Garage', 'Secret', 'Silo', 'Yard', 'Red', 'Cross', 'Main'].includes(ct.progress > 0.5 ? ct.targetLandmark : ct.originLandmark)) outside++;
      });
    }
    expect(getDemoPlaybook('de_nuke').combat.firstContactZone.M).toBeLessThan(0.5);
    expect(outside / rounds).toBeLessThan(0.55);
  });
});

describe('overall em campo', () => {
  it('a estrela mata mais que o pior do time na soma, e mesmo assim tem partida ruim', () => {
    const meta = metaOf('de_dust2');
    const skills = [95, 86, 82, 78, 72];
    let star = 0;
    let weak = 0;
    let bad = 0;
    let total = 0;
    for (let seed = 1; seed <= 14; seed++) {
      const m = play('de_dust2', seed * 31, meta, () => {}, skills);
      for (const side of ['u', 'r']) {
        const [best, worst] = [m.units.find((u) => u.id === `${side}0`)!, m.units.find((u) => u.id === `${side}4`)!];
        star += best.kills - best.deaths;
        weak += worst.kills - worst.deaths;
        total++;
        if (m.units.some((u) => u.id.startsWith(side) && u !== best && u.kills - u.deaths > best.kills - best.deaths)) bad++;
      }
    }
    expect(star / total).toBeGreaterThan(weak / total + 5);
    expect(bad).toBeGreaterThan(0);
  });

  it('a forma do dia soma zero no time e sai da semente', () => {
    const make = (seed: number) => createLiveMatchFromLineups({
      id: 'u', mapId: 'de_dust2', seed, opponent, stageLabel: 't', userMorale: 70, user: line('u'), rival: line('r'),
    });
    const forms = make(9).units.map((u) => u.form!);
    expect(Math.abs(forms.slice(0, 5).reduce((a, b) => a + b, 0))).toBeLessThan(0.5);
    expect(make(9).units.map((u) => u.form)).toEqual(forms);
    expect(make(10).units.map((u) => u.form)).not.toEqual(forms);
  });
});


describe('economia do time', () => {
  it('quem perde o pistol economiza junto e volta de rifle, e nenhum lado leva quase todos os pistols', () => {
    let [pistols, attackers, together, buys] = [0, 0, 0, 0];
    for (const id of ['de_inferno', 'de_mirage', 'de_nuke'] as MapId[]) {
      const meta = metaOf(id);
      for (let seed = 1; seed <= 20; seed++) {
        const m = play(id, seed * 40_503, meta, (now, before) => {
          if (now.round === before.round || now.round === 1 || now.round === 13) return;
          for (const side of ['TR', 'CT'] as const) {
            const rifles = now.units.filter((u) => u.side === side && !['Glock-18', 'USP-S', 'Desert Eagle'].includes(u.weapon)).length;
            buys++;
            if (rifles <= 1 || rifles >= 4) together++;
          }
        });
        for (const r of m.roundLog) if (r.round === 1 || r.round === 13) { pistols++; if (r.winnerSide === 'TR') attackers++; }
      }
    }
    // Dois ou três de rifle com o resto de pistola é compra quebrada: só sobra de quem guardou arma.
    expect(together / buys).toBeGreaterThan(0.8);
    expect(attackers / pistols).toBeGreaterThan(0.25);
    expect(attackers / pistols).toBeLessThan(0.75);
  }, 120_000);
});

describe('compra pelas demos', () => {
  const armed = (m: LiveMatchState, side: 'TR' | 'CT') => m.units.filter((u) => u.side === side && !['Glock-18', 'USP-S', 'P2000', 'Desert Eagle'].includes(u.weapon)).length;

  it('quem ganha o pistol entra comprado no segundo round, e quem perdeu não', () => {
    let [winners, losers, rounds] = [0, 0, 0];
    for (const id of ['de_mirage', 'de_dust2', 'de_nuke'] as MapId[]) {
      const meta = metaOf(id);
      for (let seed = 1; seed <= 6; seed++) {
        play(id, seed * 911, meta, (m, before) => {
          if (m.round === before.round || (m.round !== 2 && m.round !== 14)) return;
          const won = m.roundLog.at(-1)!.winnerSide;
          rounds++;
          if (armed(m, won) >= 4) winners++;
          if (armed(m, won === 'TR' ? 'CT' : 'TR') >= 4) losers++;
        });
      }
    }
    expect(rounds).toBeGreaterThan(30);
    expect(winners / rounds).toBeGreaterThan(0.9);
    // O force do segundo round existe, mas é a exceção.
    expect(losers / rounds).toBeLessThan(0.6);
  }, 120_000);

  it('com dinheiro dos dois lados, cada um tem uma AWP na maior parte dos rounds, e quase nunca três', () => {
    let [full, one, many] = [0, 0, 0];
    for (const id of ['de_mirage', 'de_inferno'] as MapId[]) {
      const meta = metaOf(id);
      for (let seed = 1; seed <= 6; seed++) {
        play(id, seed * 677, meta, (m, before) => {
          if (m.round === before.round) return;
          for (const side of ['TR', 'CT'] as const) {
            if (m.roundBuy?.[side] !== 'gun') continue;
            const awps = m.units.filter((u) => u.side === side && u.weapon === 'AWP').length;
            full++;
            if (awps === 1) one++;
            if (awps > 2) many++;
          }
        });
      }
    }
    expect(one / full).toBeGreaterThan(0.35);
    expect(many / full).toBeLessThan(0.03);
  }, 120_000);
});

describe('ritmo do meio do round', () => {
  it.each<MapId>(['de_nuke', 'de_mirage'])('%s: o abate de abertura não vira uma fila de duelos antes da execução', (id) => {
    const meta = metaOf(id);
    let executes = 0;
    let packed = 0;
    for (const seed of [101, 202, 303, 404]) {
      play(id, seed, meta, (m, before) => {
        if (before.roundPhase !== 'setup' || m.roundPhase !== 'execute') return;
        executes++;
        if (alive(m, 'TR').length >= 4) packed++;
      });
    }
    expect(packed / executes).toBeGreaterThan(0.5);
  });

  it('depois do abate no meio do mapa, os dois lados esperam antes de abrir outro ângulo', () => {
    const meta = metaOf('de_nuke');
    let checked = 0;
    for (const seed of [5, 6]) {
      play('de_nuke', seed, meta, (m, before) => {
        if (m.round !== before.round || m.roundPhase !== 'setup' || m.roundKills.length <= before.roundKills.length) return;
        if (alive(m, 'TR').length >= alive(m, 'CT').length + 2 || alive(m, 'CT').length === 1) return;
        checked++;
        expect(m.braveAtSec!.TR).toBeGreaterThanOrEqual(m.roundElapsedSec + 7);
        expect(m.braveAtSec!.CT).toBeGreaterThanOrEqual(m.braveAtSec!.TR);
      });
    }
    expect(checked).toBeGreaterThan(3);
  });

  it('quem ia salvar e viu o último TR cair, com relógio de sobra, volta e desarma', () => {
    let [free, lost] = [0, 0];
    for (const id of ['de_nuke', 'de_mirage', 'de_inferno', 'de_ancient'] as MapId[]) {
      const meta = metaOf(id);
      for (const seed of [9, 11, 12, 13]) {
        let watch = false;
        play(id, seed * 7_919, meta, (m, before) => {
          if (m.round !== before.round) watch = false;
          if (m.c4State === 'planted' && alive(before, 'TR').length && !alive(m, 'TR').length && alive(m, 'CT').length && m.c4TimerSec >= 25) [watch, free] = [true, free + 1];
          if (watch && m.c4State === 'exploded') [watch, lost] = [false, lost + 1];
        });
      }
    }
    expect(free).toBeGreaterThan(5);
    expect(lost).toBe(0);
  });

  it('TR que guardou a arma com três a menos é caçado: o round não morre no relógio', () => {
    let [saves, clock] = [0, 0];
    for (const id of ['de_mirage', 'de_nuke'] as MapId[]) {
      const meta = metaOf(id);
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        let saving = false;
        play(id, seed * 7_919 + 3, meta, (m, before) => {
          if (m.round !== before.round) saving = false;
          if (m.trSaving && !saving && alive(m, 'CT').length >= alive(m, 'TR').length + 3 && m.roundClockSec >= 30) [saving, saves] = [true, saves + 1];
          if (saving && m.roundPhase === 'ended' && before.roundPhase !== 'ended' && m.roundLog.at(-1)!.reason === 'TEMPO') clock++;
        });
      }
    }
    expect(saves).toBeGreaterThan(8);
    // Antes, 8 em 10 rounds assim acabavam no tempo com o TR intacto no spawn; caçando, metade.
    expect(clock / saves).toBeLessThan(0.65);
  });

  it('no último round da metade e no match point deles ninguém guarda a arma', () => {
    let [last, down, hid] = [0, 0, 0];
    for (const id of ['de_mirage', 'de_nuke'] as MapId[]) {
      const meta = metaOf(id);
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) play(id, seed * 7_919 + 3, meta, (m, before) => {
        if (m.roundPhase === 'ended') return;
        if (allIn(m, 'TR')) {
          if (m.round !== before.round) last++;
          if (m.trSaving) hid++;
        }
        if (m.roundPhase !== 'postplant' || !allIn(m, 'CT') || m.retakeAtC4Sec !== null) return;
        const team = alive(m, 'CT');
        if (team.length + 2 <= alive(m, 'TR').length) down++;
        if (team.some((u) => u.route.at(-1) === 'CTSpawn')) hid++;
      });
    }
    expect(last).toBeGreaterThan(20);
    expect(down).toBeGreaterThan(20);
    expect(hid).toBe(0);
  });

  it('CT sem chance na retomada guarda a arma em vez de entrar para morrer', () => {
    const meta = metaOf('de_mirage');
    let saves = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      play('de_mirage', seed, meta, (m, before) => {
        if (m.roundPhase !== 'ended' || before.roundPhase === 'ended') return;
        if (m.roundLog.at(-1)!.reason === 'BOMBA' && alive(m, 'CT').length) saves++;
      });
    }
    expect(saves).toBeGreaterThan(0);
  });
});
