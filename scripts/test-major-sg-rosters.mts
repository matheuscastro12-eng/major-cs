// Elencos do Modo Major (PGL Major Singapore 2026): lista travada da PGL de
// 09/11 com os stand-ins conferidos até 30/11. Roda `tsx --test scripts/test-major-sg-rosters.mts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import data from '../src/data/major-singapore-2026.json' with { type: 'json' };
import type { MajorData } from '../src/engine/majorSingapore.ts';

const D = data as unknown as MajorData;
const team = (id: string) => { const t = D.teams.find((x) => x.id === id); assert.ok(t, id); return t!; };
const has = (id: string, nick: string) => team(id).roster!.some((n) => n.toLowerCase() === nick.toLowerCase());

test('32 times: 8 no Stage 3, 8 no Stage 2, 16 no Stage 1', () => {
  assert.equal(D.teams.length, 32);
  assert.equal(D.teams.filter((t) => t.seed <= 8).length, 8);
  assert.equal(D.teams.filter((t) => t.seed >= 9 && t.seed <= 16).length, 8);
  assert.equal(D.teams.filter((t) => t.seed >= 17).length, 16);
});

test('todo elenco tem 5 jogadores únicos e fonte https', () => {
  for (const t of D.teams) {
    assert.equal(t.roster?.length, 5, t.id);
    assert.equal(new Set(t.roster!.map((n) => n.toLowerCase())).size, 5, t.id);
    assert.match(t.rosterSource ?? '', /^https:\/\//, t.id);
  }
});

test('nenhum jogador em dois times', () => {
  const seen = new Map<string, string>();
  for (const t of D.teams) for (const n of t.roster!) {
    const k = n.toLowerCase();
    assert.ok(!seen.has(k), `${n} em ${seen.get(k)} e ${t.id}`);
    seen.set(k, t.id);
  }
});

test('stand-ins e trocas da lista da PGL', () => {
  assert.ok(has('legacy', 'ksloks') && !has('legacy', 'n1ssim'));
  assert.ok(has('fut-esports', 'SunPayus') && !has('fut-esports', 'cmtry'));
  assert.ok(has('astralis', 'Anlelele') && has('astralis', 'siuhy') && !has('astralis', 'jabbi') && !has('astralis', 'HooXi'));
  assert.ok(has('9z', 'history') && !has('9z', 'meyern'));
  assert.ok(has('team-vitality', 'apEX') && !has('team-vitality', 'jL'));
  assert.ok(has('parivision', 'HObbit') && !has('parivision', 'slaxejezzz'));
  assert.deepEqual([...team('the-mongolz').roster!].sort(), ['910', 'bLitz', 'cobrazera', 'nin9', 'Techno4K'].sort());
  assert.deepEqual([...team('chinggis-warriors').roster!].sort(), ['ROUX', 'sk0R', 'cool4st', 'fury5k', 'tikuak'].sort());
  for (const t of D.teams) for (const s of t.standIns ?? []) assert.ok(has(t.id, s.in) && !has(t.id, s.out), t.id);
});

test('nomes de evento da PGL', () => {
  assert.equal(team('bc-game').eventName, 'GOSH');
  assert.equal(team('1win').eventName, 'The One');
  assert.equal(team('parivision').eventName, 'PVISION');
  assert.equal(team('betboom').eventName, 'BB TEAM');
});
