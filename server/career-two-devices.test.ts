// Dois aparelhos na mesma conta, com o sincronizador do jogo e a rota de verdade. Só o banco é de mentira.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import cloudSave from '../api/cloud-save';
import { CloudSync, SLOTS } from '../src/state/cloudSync';
import type { CloudIo, SlotId, Views } from '../src/state/cloudSync';
import { pullTogether, pushSave } from '../src/state/cloudWire';
import { signAccountToken } from './auth';
import { captureRes } from './neon-http.mock';
import { FakeNeonHttp } from './neon-fetch.mock';

/** O que a consulta de vários saves devolve: o texto só sai se a conta andou depois do que o aparelho conhece. */
function manyRows(rows: Map<string, { data: string; updated_at: number }>, [, slots, since]: unknown[]) {
  const list = (v: unknown) => String(v).replace(/[{}"]/g, '').split(',');
  return list(slots).flatMap((slot, i) => {
    const row = rows.get(slot), at = Number(list(since)[i]);
    if (!row) return [];
    const fresh = !(at > 0 && row.data && row.updated_at <= at);
    return [{ slot, updated_at: row.updated_at, fresh, data: fresh ? row.data : null }];
  });
}

const wire = (slot: SlotId) => `v3-${slot}`;
let rows: Map<string, { data: string; updated_at: number }>, time: number, undo: () => void, email: string, tests = 0;

beforeEach(() => {
  process.env.APP_SECRET = 'test-secret';
  process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
  rows = new Map();
  // Uma conta por teste: a rota limita as consultas por conta em cada minuto.
  email = `tecnico${++tests}@exemplo.test`;
  time = Date.now();
  undo = new FakeNeonHttp(({ text, params: p }) => {
    if (text.startsWith('SELECT paid FROM rtm_accounts')) return [{ paid: true }];
    if (text.startsWith('SELECT slot, updated_at, fresh')) return manyRows(rows, p);
    if (text.startsWith('SELECT CASE WHEN')) {
      const [since, , , slot] = p, row = rows.get(String(slot));
      return row ? [{ data: Number(since) > 0 && row.data && row.updated_at <= Number(since) ? null : row.data, updated_at: row.updated_at }] : [];
    }
    if (text.startsWith('SELECT data, updated_at')) {
      const row = rows.get(String(p[1]));
      return row ? [{ ...row }] : [];
    }
    if (text.startsWith('UPDATE rtm_saves')) {
      const [data, at, , slot, base] = p;
      if (rows.get(String(slot))?.updated_at !== Number(base)) return [];
      rows.set(String(slot), { data: String(data), updated_at: Number(at) });
      return [{ updated_at: Number(at) }];
    }
    if (text.startsWith('INSERT INTO rtm_saves')) {
      const [, slot, data, at] = p;
      if (rows.has(String(slot))) return [];
      rows.set(String(slot), { data: String(data), updated_at: Number(at) });
      return [{ updated_at: Number(at) }];
    }
    return [];
  }).install();
  let ip = 0;
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const res = captureRes();
    await cloudSave({ method: 'POST', body: init.body, headers: { 'x-forwarded-for': `10.0.0.${++ip % 200}` } }, res);
    return Response.json(res.body, { status: res.statusCode, headers: res.headers });
  });
});
afterEach(() => { undo(); vi.unstubAllGlobals(); });

interface Career { story: string; name: string; week: number }
class Device {
  disk = new Map<string, string>();
  kept: string[] = [];
  views!: Views;
  readonly sync: CloudSync;
  constructor(name: string) {
    const token = signAccountToken(email);
    this.sync = new CloudSync({
      slots: Object.fromEntries(SLOTS.map((slot) => [slot, {
        read: () => this.disk.get(slot) ?? null,
        adopt: (text: string) => { this.disk.set(slot, text); return true; },
        mark: (text: string) => { const c = JSON.parse(text) as Career; return { story: c.story, reach: [c.week] }; },
        clear: () => void this.disk.delete(slot),
      }])) as unknown as CloudIo['slots'],
      ledger: { read: (slot) => this.disk.get(`ledger/${slot}`) ?? null, write: (slot, text) => void this.disk.set(`ledger/${slot}`, text) },
      pull: (slot, since) => pullTogether(token, wire(slot), since),
      push: (slot, data, base, leaving, from) => pushSave(token, wire(slot), data, base, leaving, from),
      keep: async (_slot, text) => { this.kept.push(text); return true; },
      lock: (_slot, run) => run(),
      device: () => name,
      now: () => (time += 1_000),
      later: () => () => {},
      refused: (status) => { throw new Error(`recusado ${status}`); },
    }, (views) => { this.views = views; });
    this.views = this.sync.read();
    this.sync.woke();
  }
  enter() { return this.sync.start(email); }
  async play(slot: SlotId, career: Career) {
    this.disk.set(slot, JSON.stringify(career));
    this.sync.touch(slot);
    await this.sync.flush();
  }
  career(slot: SlotId) { const text = this.disk.get(slot); return text ? JSON.parse(text) as Career : null; }
}

it('a carreira criada em um aparece no outro, e o avanço, o nome e a vaga 2 voltam', async () => {
  const a = new Device('A'), b = new Device('B');
  await a.enter();
  await a.play('manager', { story: 'furia', name: 'Furia 1', week: 1 });
  await b.enter();
  expect(b.career('manager')).toEqual({ story: 'furia', name: 'Furia 1', week: 1 });
  await b.play('manager', { story: 'furia', name: 'A volta', week: 4 });
  await b.play('manager-2', { story: 'navi', name: 'Navi', week: 1 });
  await a.sync.check();
  expect(a.career('manager')).toEqual({ story: 'furia', name: 'A volta', week: 4 });
  expect(a.career('manager-2')).toEqual({ story: 'navi', name: 'Navi', week: 1 });
});

it('os dois avançam sem se ver: ninguém é trocado às cegas, e a escolha vale nos dois', async () => {
  const a = new Device('A'), b = new Device('B');
  await a.enter();
  await a.play('manager', { story: 'furia', name: 'x', week: 1 });
  await b.enter();
  await a.play('manager', { story: 'furia', name: 'de A', week: 3 });
  await b.play('manager', { story: 'furia', name: 'de B', week: 2 });
  expect(b.views.manager.phase).toBe('ask');
  expect(b.career('manager')!.name).toBe('de B');
  expect(await b.sync.answer('manager', 'there')).toBe(true);
  expect(b.career('manager')!.name).toBe('de A');
  expect(b.kept.some((text) => text.includes('de B'))).toBe(true);
  await a.sync.check();
  expect(a.career('manager')!.name).toBe('de A');
});

it('apagar em um tira do outro, e a carreira não volta', async () => {
  const a = new Device('A'), b = new Device('B');
  await a.enter();
  await a.play('manager-2', { story: 'navi', name: 'Navi', week: 1 });
  await b.enter();
  a.disk.delete('manager-2');
  await a.sync.forget('manager-2');
  expect(rows.get('v3-manager-2')!.data).toBe('');
  await b.sync.check();
  expect(b.career('manager-2')).toBeNull();
  await a.sync.check();
  await b.sync.check();
  expect([a.career('manager-2'), b.career('manager-2')]).toEqual([null, null]);
});
