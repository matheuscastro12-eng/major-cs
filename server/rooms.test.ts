// A sala inteira num Postgres de verdade (PGlite, em memória), com a migration do repositório. Nada aqui fala com o Neon.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { SEASON_WEEKS } from '../src/v3/data/tournaments.ts';
import type { MarketRow, SeatPanel } from '../src/v3/engine/career/room/panel.ts';
import * as engine from './room-engine.js';
import { pack, roomRequest, unpack } from './rooms.js';
import type { Query } from './rooms.js';

const MIGRATION = readFileSync(new URL('../scripts/migrations/2026-12-26-sala-com-amigo.sql', import.meta.url), 'utf8');
let pg: PGlite;
let log: string[] = [];
const query: Query = async (text, params) => { log.push(text); return (await pg.query(text, params)).rows as Record<string, unknown>[]; };
beforeAll(async () => { pg = new PGlite(); await pg.exec(MIGRATION); });
beforeEach(() => { log = []; });
afterAll(() => pg.close());

type Body = Record<string, unknown> & { version: number; panel: SeatPanel; seats: { ready: boolean }[]; token: string; code: string };
const ask = async (body: Record<string, unknown>) => { const { status, body: out } = await roomRequest(query, body); return { status, body: out as Body }; };
/** Uma sala pronta: quem criou é o assento 0. */
async function open(clubs = ['furia', 'mouz']) {
  const host = (await ask({ action: 'criar', nick: 'Dono', clubId: clubs[0] })).body;
  const guest = (await ask({ action: 'entrar', code: host.code, nick: 'Amigo', clubId: clubs[1] })).body;
  const as = (token: string) => (action: string, more = {}) => ask({ action, code: host.code, token, ...more });
  const [a, b] = [as(host.token), as(guest.token)];
  const ready = async (who: typeof a, more = {}) => { const { season, week } = (await who('ver')).body.panel; return who('pronto', { season, week, ...more }); };
  return { code: host.code, a, b, ready };
}

describe('migration', () => {
  test('roda duas vezes sem perder sala', async () => {
    const { code } = await open();
    await pg.exec(MIGRATION);
    expect((await pg.query('SELECT code FROM rooms WHERE code = $1', [code])).rows).toHaveLength(1);
  });
  test('o banco segura clube e assento repetidos', async () => {
    const { code } = await open();
    const insert = (seat: number, club: string) => pg.query("INSERT INTO room_seats (code, seat, nick, token_hash, club_id) VALUES ($1, $2, 'x', 'x', $3)", [code, seat, club]);
    await expect(insert(1, 'navi')).rejects.toThrow();
    await pg.query('DELETE FROM room_seats WHERE code = $1 AND seat = 1', [code]);
    await expect(insert(1, 'furia')).rejects.toThrow();
  });
});

describe('gzip', () => {
  test('ida e volta pelo banco: a sala lida vira a mesma semana', async () => {
    const table = engine.openTable('ida-e-volta', ['furia', 'mouz']);
    expect(unpack(pack(table))).toEqual(JSON.parse(JSON.stringify(table)));
    let n = 0, m = 0;
    let [live, stored] = [table, unpack<typeof table>(pack(table))];
    for (let i = 0; i < 4; i++) {
      live = engine.turnWeek(live, [], () => `d${n++}`);
      stored = unpack<typeof table>(pack(engine.turnWeek(stored, [], () => `d${m++}`)));
    }
    expect(JSON.stringify(stored)).toBe(JSON.stringify(live));
    expect(pack(table).length).toBeLessThan(JSON.stringify(table).length / 3);
  });
});

describe('entrar na sala', () => {
  test('código curto, convite e reserva do clube', async () => {
    const host = (await ask({ action: 'criar', nick: 'Dono', clubId: 'furia' })).body;
    expect(host.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect((await ask({ action: 'espiar', code: host.code.toLowerCase() })).body).toMatchObject({ host: 'Dono', full: false, taken: ['furia'] });
    const enter = (nick: string, clubId: string) => ask({ action: 'entrar', code: host.code, nick, clubId });
    expect((await enter('Amigo', 'furia')).body.error).toBe('CLUBE_OCUPADO');
    expect((await enter('dono', 'mouz')).body.error).toBe('APELIDO_REPETIDO');
    expect((await enter('Amigo', 'inventado')).body.error).toBe('CLUBE');
    expect((await enter('x', 'mouz')).body.error).toBe('APELIDO');
    expect((await ask({ action: 'pronto', code: host.code, token: host.token })).body.error).toBe('FALTA_O_AMIGO');
    // Dois amigos ao mesmo tempo: entra um.
    const both = await Promise.all([enter('Ana', 'mouz'), enter('Bia', 'navi')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await pg.query('SELECT 1 FROM room_seats WHERE code = $1', [host.code])).rows).toHaveLength(2);
  });

  test('sem o token do assento, nada', async () => {
    const { code } = await open();
    for (const token of [undefined, '', 'x'.repeat(43), { $ne: null }]) expect((await ask({ action: 'ver', code, token })).status).toBe(401);
    expect((await ask({ action: 'ver', code: 'ZZZZZZ', token: 'x' })).status).toBe(401);
    expect((await ask({ action: 'toString', code })).status).toBe(401);
  });

  test('sala de um servidor mais novo não abre neste', async () => {
    const { code, a } = await open();
    await pg.query('UPDATE rooms SET engine_rev = $2 WHERE code = $1', [code, engine.ENGINE_REV + 1]);
    expect((await a('ver')).body.error).toBe('ATUALIZE');
  });
});

describe('a semana', () => {
  test('o último Pronto vira, e só ele', async () => {
    const { a, b, ready } = await open();
    const first = await ready(a);
    expect(first.body.panel.week).toBe(1);
    expect(first.body.seats.map((s) => s.ready)).toEqual([true, false]);
    const second = await ready(b);
    expect(second.body.panel).toMatchObject({ season: 1, week: 2, last: { week: 1 } });
    expect(second.body.seats.map((s) => s.ready)).toEqual([false, false]);
    // Clique atrasado, com a semana velha na tela.
    expect((await a('pronto', { season: 1, week: 1 })).body).toMatchObject({ error: 'RECUSADO', reason: 'SEMANA_VIROU' });
    expect((await a('ver')).body.panel.ranking).toEqual((await b('ver')).body.panel.ranking.map((r) => expect.objectContaining({ clubId: r.clubId, rank: r.rank })));
  });

  test('dois Prontos no mesmo instante viram uma semana, não duas', async () => {
    const { code, a, b } = await open();
    const both = await Promise.all([a('pronto', { season: 1, week: 1 }), b('pronto', { season: 1, week: 1 })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await a('ver')).body.panel.week).toBe(2);
    expect((await pg.query('SELECT version, season, week FROM rooms WHERE code = $1', [code])).rows).toEqual([{ version: 4, season: 1, week: 2 }]);
  });

  test('duas viradas com o prazo vencido: a que perdeu a corrida não grava nada', async () => {
    const { code, a, b, ready } = await open();
    await ready(a);
    await pg.query("UPDATE rooms SET deadline_at = now() - interval '1 minute' WHERE code = $1", [code]);
    const [x, y] = await Promise.all([a('ver', { since: 3 }), b('ver', { since: 3 })]);
    for (const r of [x, y]) expect(r.body.panel).toMatchObject({ week: 2 });
    expect(x.body.panel.last).toMatchObject({ assisted: false, friendAssisted: true });
    expect(y.body.panel.last).toMatchObject({ assisted: true, friendAssisted: false });
    expect((await pg.query('SELECT version, week, deadline_at > now() AS open FROM rooms WHERE code = $1', [code])).rows).toEqual([{ version: 4, week: 2, open: true }]);
  });

  test('prazo vencido sem ninguém pronto espera: a semana não corre sozinha', async () => {
    const { code, a, ready } = await open();
    await pg.query("UPDATE rooms SET deadline_at = now() - interval '1 minute' WHERE code = $1", [code]);
    expect((await a('ver')).body.panel.week).toBe(1);
    expect((await ready(a)).body.panel.week).toBe(2);
  });

  test('ordens simultâneas dos dois ficam as duas', async () => {
    const { a, b } = await open();
    const [x, y] = await Promise.all([a('ordem', { command: { type: 'TREINO', focus: 'MIRA' } }), b('ordem', { command: { type: 'TREINO', focus: 'RETAKE' } })]);
    expect([x.status, y.status]).toEqual([200, 200]);
    expect([(await a('ver')).body.panel.training, (await b('ver')).body.panel.training]).toEqual(['MIRA', 'RETAKE']);
  });
});

describe('custo e sigilo', () => {
  test('sem novidade, a consulta não abre o mundo', async () => {
    const { a } = await open();
    const { version } = (await a('ver')).body;
    log = [];
    expect((await a('ver', { since: version })).body).toMatchObject({ unchanged: true, version });
    expect(log).toHaveLength(3);
    expect(log.join()).not.toMatch(/world|desk/);
  });

  test('a resposta não leva semente, mesa, token nem lance fechado do amigo', async () => {
    const { code, a, b } = await open();
    const [{ seed }] = (await pg.query('SELECT seed FROM rooms WHERE code = $1', [code])).rows as { seed: string }[];
    const rows = (await a('mercado')).body.market as MarketRow[];
    const target = rows.find((r) => !r.clubId && !r.blocked)!;
    const mine = (await a('propor', { offer: { kind: 'LIVRE', playerId: target.id, terms: { cashK: 0, salaryK: target.salaryK, months: 12 }, seat: 1, status: 'VENCEU' } })).body;
    expect(mine.panel.offers).toMatchObject([{ mine: true, kind: 'LIVRE', status: 'ABERTA' }]);
    await a('desafiar', { bestOf: 3, orders: { style: 'AGRESSIVO', bans: ['de_nuke'], picks: [] } });
    const theirs = (await b('ver')).body, text = JSON.stringify(theirs);
    expect(theirs.panel.offers).toEqual([]);
    expect(theirs.panel.duels).toMatchObject([{ status: 'ABERTO', mine: false }]);
    for (const secret of [seed, 'matchSalt', 'seed', 'token', 'AGRESSIVO', 'nextSerial', 'told']) expect(text).not.toContain(secret);
    expect(Object.keys(theirs.panel.friend).sort()).toEqual(['id', 'name', 'points', 'rank', 'squad', 'tag']);
    expect(text.length).toBeLessThan(40_000);
  });
});

describe('entre os dois', () => {
  test('amistoso joga na hora, não mexe em ranking e entra no H2H', async () => {
    const { a, b } = await open();
    const before = (await a('ver')).body.panel;
    const id = (await a('desafiar', { bestOf: 3, orders: {} })).body.panel.duels[0].id;
    expect((await a('desafio', { id, reply: 'ACEITAR' })).body.reason).toBe('INVALIDO');
    const theirs = (await b('desafio', { id, reply: 'ACEITAR', orders: { style: 'LENTO' } })).body.panel, mine = (await a('ver')).body.panel;
    expect(theirs.duels[0].score).toEqual([...mine.duels[0].score!].reverse());
    expect([theirs.h2h.wins + theirs.h2h.losses, mine.h2h.wins]).toEqual([1, theirs.h2h.losses]);
    expect(mine.ranking).toEqual(before.ranking);
    expect(mine.money).toEqual(before.money);
  });

  test('o placar geral conta os confrontos que já saíram da lista', async () => {
    const { a, b } = await open();
    const id = (await a('desafiar', { bestOf: 3 })).body.panel.duels[0].id;
    await b('desafio', { id, reply: 'ACEITAR' });
    const one = (await a('ver')).body.panel.h2h;
    await pg.query(`INSERT INTO room_duels (id, code, week, seat_a, seat_b, kind, status, best_of, season, season_week, result, created_at)
      SELECT id || g, code, week, seat_a, seat_b, 'OFICIAL', status, best_of, season, season_week, result, created_at - g * interval '1 minute' FROM room_duels, generate_series(1, 69) g WHERE id = $1`, [id]);
    const [mine, theirs] = [(await a('ver')).body.panel, (await b('ver')).body.panel];
    expect(mine.duels).toHaveLength(60);
    expect(mine.h2h).toEqual({ wins: one.wins * 70, losses: one.losses * 70, official: [one.wins * 69, one.losses * 69], maps: one.maps.map((n) => n * 70) });
    expect(theirs.h2h).toMatchObject({ wins: mine.h2h.losses, losses: mine.h2h.wins, maps: [...mine.h2h.maps].reverse() });
  });

  test('troca: contraproposta e aceite, com as duas mesas gravadas juntas', async () => {
    const { a, b } = await open();
    const { squad, friend } = (await a('ver')).body.panel;
    const [ours, theirs] = [squad[1].id, friend.squad[1].id];
    const sent = (await a('propor', { offer: { kind: 'TROCA', terms: { cashK: 0, salaryK: 0, months: 0, giveIds: [ours], wantIds: [theirs] } } })).body;
    expect(sent.reason).toBeUndefined();
    const back = (await b('responder', { id: sent.panel.offers[0].id, reply: 'CONTRAPROPOR', offer: { kind: 'TROCA', terms: { cashK: -10, salaryK: 0, months: 0, giveIds: [theirs], wantIds: [ours] } } })).body;
    const open2 = back.panel.offers.find((o) => o.status === 'ABERTA')!;
    expect(back.panel.offers.map((o) => o.status).sort()).toEqual(['ABERTA', 'CONTRAPROPOSTA']);
    const done = (await a('responder', { id: open2.id, reply: 'ACEITAR' })).body.panel;
    expect(done.squad.map((p) => p.id)).toContain(theirs);
    expect((await b('ver')).body.panel.squad.map((p) => p.id)).toContain(ours);
  });

  test('a multa avisa o dono, que não vê os outros lances', async () => {
    const { a, b } = await open();
    const { friend } = (await a('ver')).body.panel;
    const target = friend.squad.find((p) => !p.raidBlocked);
    if (!target) throw new Error('nenhum alvo de multa nesta semana');
    await a('propor', { offer: { kind: 'MULTA', playerId: target.id, terms: { cashK: target.raidK, salaryK: target.salaryK, months: 12 } } });
    expect((await b('ver')).body.panel.offers).toMatchObject([{ mine: false, kind: 'MULTA', playerId: target.id, status: 'ABERTA' }]);
  });
});

test('o corte das propostas no SQL usa o tamanho da temporada', () => expect(SEASON_WEEKS).toBe(26));
