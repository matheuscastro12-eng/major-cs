// O Pix na trava da segunda temporada: do aviso assinado do Woovi até a conta que guarda carreiras.
import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { vi } from 'vitest';
import cloudSave from '../api/cloud-save.js';
import webhook from '../api/woovi-webhook.js';
import { signAccountToken } from './auth.js';
import { captureRes } from './neon-http.mock.js';
import { FakeNeonHttp } from './neon-fetch.mock.js';
import { pixAccountPriceCents } from './payments.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';
const ours = generateKeyPairSync('rsa', { modulusLength: 1024 }), other = generateKeyPairSync('rsa', { modulusLength: 1024 });
process.env.WOOVI_PUBLIC_KEY = ours.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const EMAIL = 'tecnico@exemplo.test';

function world() {
  const pending = new Set([EMAIL]), paid = new Set<string>(), events = new Set<string>(), sales: unknown[] = [];
  const uninstall = new FakeNeonHttp(({ text, params }) => {
    if (text.startsWith('INSERT INTO rtm_webhook_events')) {
      const key = String(params[0]);
      if (events.has(key)) return [];
      events.add(key);
      return [{ event_key: key }];
    }
    if (text.startsWith('DELETE FROM rtm_webhook_events')) events.delete(String(params[0]));
    if (text.startsWith('INSERT INTO rtm_accounts') && text.includes('FROM rtm_pending_signups') && params.includes(EMAIL) && pending.has(EMAIL)) paid.add(EMAIL);
    if (text.startsWith('DELETE FROM rtm_pending_signups')) pending.delete(String(params[0]));
    if (text.startsWith('SELECT paid FROM rtm_accounts')) return [{ paid: paid.has(String(params[0])) }];
    if (text.includes('INTO rtm_events') || text.includes('purchase_done')) sales.push(params);
    return [];
  }).install();
  return { paid, sales, uninstall };
}
async function notice({ event = 'OPENPIX:CHARGE_COMPLETED', value = pixAccountPriceCents(), key = ours.privateKey, swap = (raw: string) => raw } = {}) {
  const raw = JSON.stringify({ event, charge: { correlationID: `rtm-${EMAIL}-1766700000000`, value, status: event.endsWith('EXPIRED') ? 'EXPIRED' : 'COMPLETED' }, pix: { value, endToEndId: 'E-1' } }),
    signature = createSign('sha256').update(raw).sign(key, 'base64');
  const r = await webhook.fetch(new Request('https://exemplo.test/api/woovi-webhook', { method: 'POST', headers: { 'x-webhook-signature': signature }, body: swap(raw) }));
  return { status: r.status, body: await r.json() as Record<string, unknown> };
}
async function keeps() {
  const res = captureRes();
  await cloudSave({ method: 'POST', body: { action: 'pull', token: signAccountToken(EMAIL), slot: 'v3-manager-2' } }, res);
  return res.statusCode;
}

test('Pix pago: a conta passa a guardar as cinco carreiras na hora, e o aviso repetido não vende de novo', async () => {
  const w = world();
  try {
    assert.equal(await keeps(), 403);
    assert.equal((await notice()).body.processed, true);
    assert.equal(await keeps(), 200);
    const sold = w.sales.length;
    assert.ok(sold > 0);
    assert.equal((await notice()).body.duplicate, true);
    assert.equal(w.sales.length, sold);
    assert.equal(await keeps(), 200);
  } finally { w.uninstall(); }
});
test('aviso com outra chave ou mexido no caminho é recusado, e a conta segue grátis', async () => {
  const w = world();
  try {
    assert.equal((await notice({ key: other.privateKey })).status, 401);
    assert.equal((await notice({ value: 1, swap: (raw) => raw.replaceAll('"value":1', `"value":${pixAccountPriceCents()}`) })).status, 401);
    assert.equal(w.paid.size, 0);
    assert.equal(await keeps(), 403);
  } finally { w.uninstall(); }
});
test('Pix vencido ou abaixo do preço não libera a conta', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const over of [{ event: 'OPENPIX:CHARGE_EXPIRED' }, { value: pixAccountPriceCents() - 1 }]) {
    const w = world();
    try {
      const { status, body } = await notice(over);
      assert.deepEqual([status, body.processed], [200, false]);
      assert.equal(await keeps(), 403);
    } finally { w.uninstall(); }
  }
  quiet.mockRestore();
});
