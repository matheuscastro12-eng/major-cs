import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailSignupDecision, isSetupHash, makeSetupHash, setupKeyMatches, setupKeyValid, HELD_LOCK_SEC, SETUP_LOCK_SEC } from './setup-password.ts';

// hash de mentira só pra testar o encadeamento (o real é scrypt em api/account.ts)
const hashPw = (s: string) => `salt:${s}`;
const verifyPw = (pw: string, stored: string) => stored === `salt:${pw}`;
const KEY = 'a'.repeat(64);

test('chave de configuração: formato, hash e verificação', () => {
  assert.equal(setupKeyValid(KEY), true);
  assert.equal(setupKeyValid('curta'), false);
  assert.equal(setupKeyValid('Z'.repeat(64)), false);
  const h = makeSetupHash(KEY, hashPw);
  assert.equal(isSetupHash(h), true);
  assert.equal(isSetupHash('salt:hash'), false);
  assert.equal(setupKeyMatches(h, KEY, verifyPw), true);
  assert.equal(setupKeyMatches(h, 'b'.repeat(64), verifyPw), false);
  // senha normal nunca vale como chave
  assert.equal(setupKeyMatches(`salt:${KEY}`, KEY, verifyPw), false);
});

test('cadastro só com e-mail: conta existente ou e-mail pago → login', () => {
  assert.equal(emailSignupDecision({ hasAccount: true, paidEmail: false, pending: null }), 'login');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: true, pending: null }), 'login');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: null }), 'ok');
});

test('cadastro só com e-mail: pendente de outro navegador fica travado por um tempo', () => {
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: true, sameKey: false, ageSec: 60 } }), 'busy');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: true, sameKey: true, ageSec: 60 } }), 'ok');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: true, sameKey: false, ageSec: SETUP_LOCK_SEC + 1 } }), 'ok');
  // pendente com senha de outra pessoa também trava (antes era sobrescrito)
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: false, sameKey: false, ageSec: 60 } }), 'busy');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: false, sameKey: true, ageSec: 60 } }), 'ok');
});

test('cadastro com cobrança em aberto fica com quem pediu enquanto ela pode ser paga', () => {
  const old = SETUP_LOCK_SEC + 1;
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: false, sameKey: false, ageSec: old, heldSec: 3600 } }), 'busy');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: true, sameKey: false, ageSec: old, heldSec: HELD_LOCK_SEC - 1 } }), 'busy');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: false, sameKey: false, ageSec: old, heldSec: HELD_LOCK_SEC + 1 } }), 'ok');
  assert.equal(emailSignupDecision({ hasAccount: false, paidEmail: false, pending: { setup: false, sameKey: false, ageSec: old, heldSec: null } }), 'ok');
});
