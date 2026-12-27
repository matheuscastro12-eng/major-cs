// Sessão ligada à credencial (server/session.ts) e o efeito dela nas rotas de
// conta e de save na nuvem, contra um Neon falso.
import assert from 'node:assert/strict';
import test from 'node:test';
import account from '../api/account.js';
import cloudSave from '../api/cloud-save.js';
import { signAccountToken, verifyAccountToken } from './auth.js';
import { FakeNeonHttp, rateLimitRoute, type Row } from './neon-fetch.mock.js';
import { __resetRateLimitForTests } from './rate-limit.js';
import { credentialTag, issueAccountToken, readTokenParts, sessionAllowed, unknownCredential } from './session.js';
import { isSetupHash, setupKeyMatches } from './setup-password.js';

process.env.APP_SECRET = 'test-secret';
process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

const DONA = 'dona@example.com';
const HASH_DONA = 'aaaa:1111';
const HASH_OUTRA = 'bbbb:2222';

test('token com marca da credencial continua legível por quem só lê e-mail e validade', () => {
  const t = issueAccountToken(DONA, HASH_DONA);
  assert.equal(verifyAccountToken(t), DONA);
  const body = Buffer.from(t.split('.')[0], 'base64url').toString();
  const [email, exp] = body.split('|');
  assert.equal(email, DONA);
  assert.ok(Number(exp) > Date.now() / 1000);
  assert.equal(readTokenParts(t)?.tag, credentialTag(HASH_DONA));
  assert.equal(readTokenParts(signAccountToken(DONA))?.tag, '');
});

test('marca muda com a credencial e some sem credencial', () => {
  assert.notEqual(credentialTag(HASH_DONA), credentialTag(HASH_OUTRA));
  assert.equal(credentialTag(''), '');
  assert.equal(credentialTag(null), '');
});

test('regra do piso: sem piso tudo vale; antes do piso só com a marca que ficou com a conta; depois do piso vale', () => {
  const tag = credentialTag(HASH_DONA);
  assert.equal(sessionAllowed({ iat: 100, tag: '' }, null), true);
  assert.equal(sessionAllowed({ iat: 100, tag: '' }, { at: 200, tag }), false);
  assert.equal(sessionAllowed({ iat: 100, tag: credentialTag(HASH_OUTRA) }, { at: 200, tag }), false);
  assert.equal(sessionAllowed({ iat: 100, tag }, { at: 200, tag }), true);
  // piso sem marca (troca de senha, cortesia): nenhuma sessão anterior segue
  assert.equal(sessionAllowed({ iat: 100, tag }, { at: 200, tag: '' }), false);
  assert.equal(sessionAllowed({ iat: 201, tag: '' }, { at: 200.5, tag: '' }), true);
  assert.equal(sessionAllowed({ iat: 200, tag: '' }, { at: 200.5, tag }), false);
  assert.equal(sessionAllowed({ iat: 100, tag: '' }, { at: Number.NaN, tag: '' }), false);
  // marca da credencial atual (senha criada ou trocada depois do pagamento) também vale
  assert.equal(sessionAllowed({ iat: 100, tag: credentialTag(HASH_OUTRA) }, { at: 200, tag: '' }, credentialTag(HASH_OUTRA)), true);
  assert.equal(sessionAllowed({ iat: 100, tag: '' }, { at: 200, tag: '' }, ''), false);
});

test('credencial desconhecida: nenhuma senha nem chave entra', () => {
  const c = unknownCredential();
  assert.equal(isSetupHash(c), true);
  assert.notEqual(c, unknownCredential());
  const verify = (pw: string, stored: string) => stored === pw;
  assert.equal(setupKeyMatches(c, 'a'.repeat(64), verify), false);
});

// ── rotas ────────────────────────────────────────────────────────────────────
type Db = { floor: number | null; floorHash?: string; accountHash: string | null; paid: boolean };

function call(handler: typeof account, body: Record<string, unknown>) {
  const out = { code: 0, body: undefined as unknown as Record<string, unknown> };
  const res = {
    status: (code: number) => ({ json: (b: unknown) => { out.code = code; out.body = b as Record<string, unknown>; } }),
    setHeader: () => {},
  };
  return handler({ method: 'POST', body, headers: { 'x-forwarded-for': '203.0.113.9' } }, res).then(() => out);
}

function install(db: Db) {
  __resetRateLimitForTests();
  const rl = rateLimitRoute(new Map());
  const fake = new FakeNeonHttp((q) => rl(q) ?? route(q.text, q.params) ?? []);
  function route(text: string, params: unknown[]): Row[] | undefined {
    if (!params.includes(DONA)) return undefined;
    if (/SELECT pass_hash FROM rtm_accounts/.test(text)) return db.accountHash ? [{ pass_hash: db.accountHash }] : [];
    if (/FROM rtm_session_floor/.test(text)) return db.floor == null ? [] : [{ at: db.floor, tag: db.floorHash ? credentialTag(db.floorHash) : null }];
    if (/FROM rtm_accounts WHERE email/.test(text) && db.accountHash) {
      return [{ nick: 'dona', paid: db.paid, pass_hash: db.accountHash, is_founder: false, founder_no: null, is_admin: false }];
    }
    if (/SELECT paid FROM rtm_accounts/.test(text)) return db.accountHash ? [{ paid: db.paid }] : [];
    return undefined;
  }
  return fake.install();
}

const now = () => Math.floor(Date.now() / 1000);

test('me e save na nuvem: sessão aberta com outra credencial antes do pagamento deixa de valer', async () => {
  const uninstall = install({ floor: now() + 5, floorHash: HASH_DONA, accountHash: HASH_DONA, paid: true });
  try {
    const antiga = issueAccountToken(DONA, HASH_OUTRA);
    assert.equal((await call(account, { action: 'me', token: antiga })).code, 401);
    assert.equal((await call(account, { action: 'export', token: antiga })).code, 401);
    assert.equal((await call(account, { action: 'summary', token: antiga })).code, 401);
    assert.equal((await call(cloudSave as typeof account, { action: 'pull', token: antiga, slot: 'career' })).code, 401);
    assert.equal((await call(cloudSave as typeof account, { action: 'pull-many', token: antiga, slots: ['career'] })).code, 401);
    assert.equal((await call(account, { action: 'invite', token: antiga })).code, 401);
    assert.equal((await call(account, { action: 'inviteGift', token: antiga, email: 'amiga@exemplo.com' })).code, 401);
    // token sem marca, emitido antes do pagamento, também não vale
    assert.equal((await call(account, { action: 'me', token: signAccountToken(DONA) })).code, 401);
  } finally { uninstall(); }
});

test('me: quem cadastrou e pagou no mesmo aparelho segue dentro, sem passo a mais', async () => {
  const uninstall = install({ floor: now() + 5, floorHash: HASH_DONA, accountHash: 'cccc:3333', paid: true });
  try {
    // marca da credencial que pagou; a senha já foi criada depois (outra credencial), e a sessão segue
    const r = await call(account, { action: 'me', token: issueAccountToken(DONA, HASH_DONA) });
    assert.equal(r.code, 200);
    assert.equal(r.body.paid, true);
  } finally { uninstall(); }
});

test('me: conta sem piso (todas as contas de antes) não muda nada', async () => {
  const uninstall = install({ floor: null, accountHash: HASH_DONA, paid: true });
  try {
    assert.equal((await call(account, { action: 'me', token: signAccountToken(DONA) })).code, 200);
    assert.equal((await call(account, { action: 'me', token: issueAccountToken(DONA, HASH_OUTRA) })).code, 200);
  } finally { uninstall(); }
});
