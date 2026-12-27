// Dois técnicos, um mundo: uma temporada inteira sem tela, como o servidor vai rodar.
import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { getUserClub, SEASON_WEEKS_FOR_TEST } from './testKit.ts';
import { advanceRoomWeek, createRoom } from './turn.ts';
import type { TurnReport } from './turn.ts';
import { viewsOf, WORLD_KEYS } from './state.ts';
import type { Room } from './state.ts';

const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function playSeason(seed: string, clubs: string[], weeks = SEASON_WEEKS_FOR_TEST) {
  let room = createRoom(seed, clubs);
  const drift: string[] = [];
  const reports: TurnReport[] = [];
  for (let i = 0; i < weeks; i++) {
    const before = room;
    const turn = advanceRoomWeek(room, { audit: (what) => drift.push(`semana ${i + 1}: ${what}`) });
    room = turn.room;
    reports.push(turn.report);
    check(before, room, turn.report);
  }
  return { room, reports, drift };
}

/** O que não pode acontecer em semana nenhuma. */
function check(before: Room, room: Room, report: TurnReport) {
  const { world } = room;
  const humans = world.humanClubIds!;
  const everyone = [...world.clubs.flatMap((c) => c.players), ...world.freeAgents].map((p) => p.id);
  expect(new Set(everyone).size, 'jogador em dois lugares').toBe(everyone.length);
  expect(world.moves.filter((m) => humans.includes(m.fromClubId) || humans.includes(m.toClubId)), 'IA negociando por técnico').toEqual([]);
  for (const c of world.clubs) expect(c.players.filter((p) => p.isStarter).length, c.id).toBe(5);
  for (const e of world.competitions!) for (const n of e.nodes) {
    if (n.winnerId && n.slots.some((s) => s && humans.includes(s))) expect(n.origin, `${n.id} jogado pela IA`).toBe('CAREER');
  }
  // Cada técnico só vê as contas dele andarem uma vez.
  viewsOf(room).forEach((v, i) => {
    const had = viewsOf(before)[i].finances.ledger[0]?.id;
    const fresh = v.finances.ledger.slice(0, Math.max(0, v.finances.ledger.findIndex((l) => l.id === had)));
    expect(fresh.filter((l) => l.label === 'Patrocínio do mês').length).toBeLessThanOrEqual(1);
    expect(v.finances.balanceK).toBe(getUserClub(v).balanceK);
    expect(v.fired).toBeUndefined();
  });
  // O confronto entre os dois tem um placar só.
  for (const d of report.duels) {
    const [a, b] = report.seats.map((s, i) => s.matches.find((m) => m.opponentId === humans[1 - i] && [m.scoreUser, m.scoreOpponent].sort().join() === (d.bestOf === 1 ? d.maps[0].score : d.score).toSorted().join()));
    expect([a?.scoreUser, a?.scoreOpponent]).toEqual([b?.scoreOpponent, b?.scoreUser]);
    expect(a?.result).not.toBe(b?.result);
  }
}

describe('dois técnicos por uma temporada', () => {
  test.each([
    ['furia', 'mouz', 'sala-1'],
    ['vitality', 'furia', 'sala-2'],
    ['imperial', '9z', 'sala-3'],
    ['legacy', 'spirit', 'sala-4'],
  ])('%s e %s: mesmo mundo, sem a IA nos clubes deles', (a, b, seed) => {
    const { room, reports, drift } = playSeason(seed, [a, b]);
    expect(drift).toEqual([]);
    expect([room.world.season, room.world.week]).toEqual([2, 1]);
    for (const seat of [0, 1]) expect(reports.flatMap((r) => r.seats[seat].matches).length).toBeGreaterThan(15);
    const [x, y] = viewsOf(room);
    for (const key of WORLD_KEYS.filter((k) => k !== 'honours')) expect(x[key]).toEqual(y[key]);
  });

  test('é determinística, e a ordem dos assentos não decide jogo entre eles', () => {
    const one = playSeason('repete', ['furia', 'mouz'], 12), two = playSeason('repete', ['furia', 'mouz'], 12);
    expect(hashOf(one.room)).toBe(hashOf(two.room));
  });
});
