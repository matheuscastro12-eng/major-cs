// As duas travas saem do mesmo pedido e nenhuma muda a outra.
import assert from 'node:assert/strict';
import test from 'node:test';
import liveops from '../api/liveops.js';
import { captureRes, FAKE_DATABASE_URL, installFakeNeon } from './neon-http.mock.js';

process.env.DATABASE_URL = FAKE_DATABASE_URL;
const ENVS = ['PAYWALL_GATE', 'CARREIRA_PAYWALL_GATE'] as const;

/** rows null: a tabela ainda não existe. */
async function flags(rows: Record<string, string> | null, env: Partial<Record<(typeof ENVS)[number], string>> = {}): Promise<unknown> {
  for (const k of ENVS) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
  const db = installFakeNeon((sql) => {
    if (!sql.includes('FROM rtm_settings')) return [];
    if (!rows) throw new Error('relation "rtm_settings" does not exist');
    return Object.entries(rows).map(([key, value]) => ({ key, value }));
  });
  const res = captureRes();
  try { await liveops({ method: 'GET' }, res); } finally { db.restore(); for (const k of ENVS) delete process.env[k]; }
  assert.equal(res.statusCode, 200);
  return (res.body as { flags: unknown }).flags;
}
const says = (paywallGate: boolean, carreiraPaywallGate: boolean) => ({ paywallGate, carreiraPaywallGate });

test('sem tabela e sem env, as duas ficam desligadas', async () => {
  assert.deepEqual(await flags(null), says(false, false));
  assert.deepEqual(await flags({}), says(false, false));
});
test('ligar a da Carreira não liga a do site anterior, e o contrário também não', async () => {
  assert.deepEqual(await flags({ carreira_paywall_gate: 'on' }), says(false, true));
  assert.deepEqual(await flags({ paywall_gate: 'on' }), says(true, false));
  assert.deepEqual(await flags(null, { CARREIRA_PAYWALL_GATE: 'on' }), says(false, true));
  assert.deepEqual(await flags(null, { PAYWALL_GATE: 'on' }), says(true, false));
});
test('o banco vence a env, cada chave por si', async () => {
  assert.deepEqual(await flags({ carreira_paywall_gate: 'off', paywall_gate: 'on' }, { CARREIRA_PAYWALL_GATE: 'on', PAYWALL_GATE: 'off' }), says(true, false));
  assert.deepEqual(await flags({ paywall_gate: 'off' }, { CARREIRA_PAYWALL_GATE: 'on' }), says(false, true));
});
