// Recompensa de veterano: a rota api/account.ts contra um Neon falso que imita só
// o que importa aqui, o UNIQUE (email, op_id) do ledger e as datas de conta e save.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import handler from '../api/account.js';
import { getUtPack } from '../src/v3/engine/ut/store.ts';
import { UT_VETERAN_COSMETICS } from '../src/v3/engine/ut/cosmetics.ts';
import { signAccountToken } from './auth.js';
import { FakeNeonHttp, rateLimitRoute, type Row, type SeenQuery } from './neon-fetch.mock.js';
import { VETERAN_COSMETIC_ID, VETERAN_OP_ID, VETERAN_PACK_ID, veteranCutoff } from './veteran-reward.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
const CUTOFF = '2027-01-10T12:00:00-03:00';
const A = 'aparelho-a-0123456789', B = 'aparelho-b-0123456789';
const at = (iso: string) => Date.parse(iso);

let accounts: Record<string, number>, saves: Record<string, number>, ledger: Map<string, Row>;
const limits = new Map<string, number>();
const limit = rateLimitRoute(limits);
const db = new FakeNeonHttp((q: SeenQuery) => {
  const limited = limit(q);
  if (limited) return limited;
  const p = q.params.map(String);
  if (q.text.startsWith('INSERT INTO rtm_ult_ledger')) {
    const [email, op, meta] = p;
    const key = `${email}|${op}`;
    const old = accounts[email] < at(CUTOFF) || (saves[email] > 0 && saves[email] < at(CUTOFF));
    if (old && !ledger.has(key)) ledger.set(key, { meta: JSON.parse(meta) as Row });
    return [];
  }
  if (q.text.startsWith('SELECT meta FROM rtm_ult_ledger')) {
    const row = ledger.get(`${p[0]}|${p[1]}`);
    return row ? [row] : [];
  }
  return [];
});
let uninstall = () => {};
beforeAll(() => { uninstall = db.install(); });
afterAll(() => uninstall());
beforeEach(() => {
  process.env.VETERAN_CUTOFF = CUTOFF;
  accounts = { 'velho@x.com': at('2026-10-01T00:00:00Z'), 'novo@x.com': at('2027-02-01T00:00:00Z'), 'nuvem@x.com': at('2027-02-01T00:00:00Z') };
  saves = { 'nuvem@x.com': at('2026-11-01T00:00:00Z') };
  ledger = new Map();
  limits.clear();
  db.seen = [];
});

async function claim(email: string | null, claimId: unknown = A) {
  const out = { status: 0, body: {} as Record<string, unknown> };
  await handler(
    { method: 'POST', headers: {}, body: { action: 'veteranClaim', token: email ? signAccountToken(email) : 'forjado', claimId } },
    { setHeader: () => {}, status: (code) => ({ json: (b) => { out.status = code; out.body = b as Record<string, unknown>; } }) },
  );
  return out;
}

describe('recompensa de veterano', () => {
  it('conta anterior ao corte recebe item e pack', async () => {
    expect(await claim('velho@x.com')).toEqual({ status: 200, body: { veteran: true, cosmeticId: VETERAN_COSMETIC_ID, packId: VETERAN_PACK_ID, pack: true } });
  });
  it('save na nuvem anterior ao corte também vale', async () => {
    expect((await claim('nuvem@x.com')).body).toMatchObject({ veteran: true, pack: true });
  });
  it('conta nova não recebe nada', async () => {
    expect(await claim('novo@x.com')).toEqual({ status: 200, body: { veteran: false } });
    expect(ledger.size).toBe(0);
  });
  it('pedidos simultâneos de dois aparelhos entregam um pack só', async () => {
    const all = await Promise.all([claim('velho@x.com', A), claim('velho@x.com', B), claim('velho@x.com', A), claim('velho@x.com', B)]);
    const packs = all.map((r) => r.body.pack);
    expect(packs[0]).toBe(packs[2]);
    expect(packs[1]).toBe(packs[3]);
    expect(packs[0]).not.toBe(packs[1]);
    expect(ledger.size).toBe(1);
  });
  it('repetir no mesmo aparelho devolve o mesmo; outro aparelho só vê o item', async () => {
    await claim('velho@x.com', A);
    expect((await claim('velho@x.com', A)).body.pack).toBe(true);
    expect((await claim('velho@x.com', B)).body).toMatchObject({ veteran: true, pack: false });
  });
  it('recusa token forjado e pedido malformado', async () => {
    expect((await claim(null)).status).toBe(401);
    expect((await claim('velho@x.com', 'x')).status).toBe(400);
    expect(ledger.size).toBe(0);
  });
  it('sem corte válido ninguém recebe e o pedido pode ser repetido', async () => {
    for (const bad of ['', 'amanhã', '2027-01-10', '2027-01-10T12:00:00']) {
      process.env.VETERAN_CUTOFF = bad;
      expect((await claim('velho@x.com')).status, bad).toBe(503);
    }
    expect(ledger.size).toBe(0);
    expect(veteranCutoff(CUTOFF)?.toISOString()).toBe('2027-01-10T15:00:00.000Z');
  });
  it('não escreve em saves nem em contas', async () => {
    await claim('velho@x.com');
    expect(db.texts().filter((t) => /^(UPDATE|DELETE|INSERT)/.test(t) && /rtm_(saves|accounts)\b/.test(t.split(/\bSELECT\b/)[0]))).toEqual([]);
    expect([...ledger.keys()]).toEqual([`velho@x.com|${VETERAN_OP_ID}`]);
  });
  it('item e pack existem no catálogo do jogo', () => {
    expect(getUtPack(VETERAN_PACK_ID)).toBeTruthy();
    expect(UT_VETERAN_COSMETICS.map((c) => c.id)).toContain(VETERAN_COSMETIC_ID);
  });
});
