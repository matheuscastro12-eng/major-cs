// A rota da licença contra as colunas reais de rtm_accounts: quem pagou no site
// tem de conseguir entrar no launcher.
import { scryptSync } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import handler from '../api/desktop-license.js';
import { FakeNeonHttp, type Row } from './neon-fetch.mock.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

const REAL_COLUMNS = ['email', 'nick', 'pass_hash', 'paid', 'is_founder', 'founder_no', 'is_admin', 'payment_method', 'stripe_ref', 'created_at'];
const pass_hash = `sal:${scryptSync('hunter2', 'sal', 64).toString('hex')}`;
const base = { nick: 'Zé', pass_hash, paid: true, is_founder: false, is_admin: false };
const accounts: Record<string, Row> = {
  'pago@x.com': base,
  'fundador@x.com': { ...base, is_founder: true },
  'admin@x.com': { ...base, is_admin: true },
  'gratis@x.com': { ...base, paid: false },
  'pagoantes@x.com': { ...base, paid: false },
};
const db = new FakeNeonHttp((q) => {
  const email = String(q.params[0]);
  if (q.text.includes('FROM rtm_paid_emails')) return email === 'pagoantes@x.com' ? [{ paid: 1 }] : [];
  const columns = /^SELECT (.*) FROM rtm_accounts/.exec(q.text)?.[1].split(', ') ?? [];
  const unknown = columns.filter((c) => !REAL_COLUMNS.includes(c));
  if (!columns.length || unknown.length) throw new Error(`coluna inexistente: ${unknown.join()}`);
  return accounts[email] ? [accounts[email]] : [];
});
let uninstall = () => {};
beforeAll(() => { uninstall = db.install(); });
afterAll(() => uninstall());

async function login(email: string, password = 'hunter2') {
  const out = { status: 0, body: {} as Record<string, unknown> };
  await handler(
    { method: 'POST', headers: {}, body: { action: 'login', email, password, deviceId: 'pc-1' } },
    { setHeader: () => {}, status: (code) => ({ json: (b) => { out.status = code; out.body = b as Record<string, unknown>; }, end: () => {} }) },
  );
  return out;
}

describe('licença do desktop com a conta do site', () => {
  it.each([['pago@x.com', 'premium'], ['Fundador@x.com', 'founder'], ['admin@x.com', 'admin'], ['pagoantes@x.com', 'premium']])('%s entra como %s', async (email, plan) => {
    expect(await login(email)).toMatchObject({ status: 200, body: { ok: true, account: { plan } } });
  });
  it('conta sem pagamento, senha errada e conta inexistente ficam de fora', async () => {
    expect(await login('gratis@x.com')).toMatchObject({ status: 403, body: { code: 'NO_PREMIUM' } });
    expect((await login('pago@x.com', 'errada')).status).toBe(401);
    expect((await login('ninguem@x.com')).status).toBe(401);
  });
});
