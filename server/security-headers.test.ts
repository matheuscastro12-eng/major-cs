// Cabeçalhos de segurança do vercel.json e o coletor da CSP Report-Only (O1-11).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import errorRoute from '../api/error.js';
import cspRoute from '../api/csp-report.js';
import { __resetCspDedupeForTests, cspReportToError, cspReportsFromRaw, cspSeenRecently } from './csp-report.js';
import { FakeNeonHttp } from './neon-fetch.mock.js';
import { LEGAL_SCRIPT } from '../src/legal/page.js';

process.env.DATABASE_URL = 'postgresql://user:pw@fake-neon.test/db';

interface HeaderRule { source: string; headers: { key: string; value: string }[] }
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as { headers: HeaderRule[] };

function globalHeaders(): Map<string, string> {
  const rule = vercel.headers.find((h) => h.source === '/(.*)');
  assert.ok(rule, 'regra de cabeçalhos pra todas as rotas');
  return new Map(rule.headers.map((h) => [h.key, h.value]));
}

test('vercel.json: nosniff, Referrer-Policy e anti-clickjacking valem de verdade', () => {
  const h = globalHeaders();
  assert.equal(h.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(h.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  // frame-ancestors é ignorado em Report-Only: o X-Frame-Options é quem bloqueia o iframe hoje
  assert.equal(h.get('X-Frame-Options'), 'DENY');
  assert.match(h.get('Permissions-Policy') ?? '', /camera=\(\)/);
});

test('o CRM não é anunciado: fora do robots.txt, que todo mundo lê, e com noindex para o buscador que achar o endereço', () => {
  assert.doesNotMatch(readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8'), /admin/);
  assert.deepEqual(vercel.headers.find((h) => h.source === '/admin(.*)')?.headers, [{ key: 'X-Robots-Tag', value: 'noindex' }]);
});

function cspDirectives(): Map<string, string[]> {
  const csp = globalHeaders().get('Content-Security-Policy-Report-Only') ?? '';
  return new Map(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const [name, ...vals] = d.split(/\s+/);
    return [name, vals] as const;
  }));
}

test('vercel.json: CSP ainda em Report-Only, estrita e com report-uri', () => {
  // trocar pra Content-Security-Policy é decisão consciente, depois de ler os relatórios
  assert.equal(globalHeaders().has('Content-Security-Policy'), false);
  const dirs = cspDirectives();
  assert.deepEqual(dirs.get('default-src'), ["'self'"]);
  assert.deepEqual(dirs.get('object-src'), ["'none'"]);
  assert.deepEqual(dirs.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(dirs.get('base-uri'), ["'self'"]);
  const script = dirs.get('script-src') ?? [];
  assert.ok(script.includes("'self'"));
  assert.ok(!script.includes("'unsafe-inline'") && !script.includes("'unsafe-eval'"), 'script sem inline/eval');
  // A v3 não tem o post do X embutido nem analytics de terceiros: de fora, só a barra da Vercel nas previews.
  assert.deepEqual(script.filter((v) => v.startsWith('http')), ['https://vercel.live']);
  assert.ok(script.includes("'wasm-unsafe-eval'"), 'o mapa 3D descompacta a malha em WebAssembly');
  assert.deepEqual(dirs.get('worker-src'), ["'self'"], 'a preparação da partida roda num worker do próprio site');
  assert.ok((dirs.get('style-src') ?? []).includes('https://fonts.googleapis.com'));
  assert.ok((dirs.get('font-src') ?? []).includes('https://fonts.gstatic.com'));
  assert.ok((dirs.get('connect-src') ?? []).includes('blob:'), 'as texturas dos modelos 3D são lidas de blob:');
  assert.ok((dirs.get('connect-src') ?? []).includes('wss:'), 'o servidor do PvP mora em outro endereço');
  assert.ok((dirs.get('img-src') ?? []).includes('https:'), 'fotos dos jogadores vêm do bo3.gg');
  assert.deepEqual(dirs.get('report-uri'), ['/api/csp-report']);
});

test('vercel.json: todo trecho embutido no HTML está liberado pelo resumo dele, e nenhum outro', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g), ...html.matchAll(/\son\w+="([^"]*)"/g)].map((m) => m[1]);
  const wanted = [...new Set([...inline, LEGAL_SCRIPT])].map((code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  const allowed = (cspDirectives().get('script-src') ?? []).filter((v) => v.startsWith("'sha256-"));
  assert.deepEqual(allowed.sort(), wanted.sort(), 'mudou um trecho embutido: ponha no script-src do vercel.json os resumos esperados aqui');
});

test('cspReportToError: diretiva + origem bloqueada; ignora corpo que não é relatório', () => {
  const r = cspReportToError({ 'csp-report': {
    'document-uri': 'https://roadtomajor.com.br/ultimate?x=1',
    'effective-directive': 'script-src-elem',
    'blocked-uri': 'https://evil.example/x.js?token=abc',
    'source-file': 'https://roadtomajor.com.br/assets/index.js', 'line-number': 12,
  } });
  assert.ok(r);
  assert.equal(r.message, 'CSP script-src-elem bloquearia https://evil.example');
  assert.equal(r.page, 'https://roadtomajor.com.br/ultimate');
  assert.equal(cspReportToError({ message: 'erro comum' }), null);
  assert.equal(cspReportToError({ 'csp-report': 'x' }), null);
});

test('dedupe: a mesma violação grava 1x a cada 6h por instância', () => {
  __resetCspDedupeForTests();
  const t0 = 1_000_000;
  assert.equal(cspSeenRecently('CSP a', t0), false);
  assert.equal(cspSeenRecently('CSP a', t0 + 60_000), true);
  assert.equal(cspSeenRecently('CSP b', t0 + 60_000), false);
  assert.equal(cspSeenRecently('CSP a', t0 + 7 * 60 * 60_000), false);
});

test('POST /api/error com application/csp-report (Buffer) grava kind csp uma vez', async () => {
  __resetCspDedupeForTests();
  const db = new FakeNeonHttp();
  const uninstall = db.install();
  try {
    const report = Buffer.from(JSON.stringify({ 'csp-report': { 'document-uri': 'https://roadtomajor.com.br/', 'violated-directive': 'img-src', 'blocked-uri': 'http://inseguro.example/a.png' } }));
    const send = async () => {
      const out = { code: 0, body: {} as Record<string, unknown> };
      await errorRoute({ method: 'POST', body: report, headers: { 'x-forwarded-for': '198.51.100.7', 'user-agent': 'UA' } }, {
        status: (code: number) => ({ json: (b: unknown) => { out.code = code; out.body = b as Record<string, unknown>; } }),
        setHeader: () => {},
      });
      return out;
    };
    const first = await send();
    assert.equal(first.code, 200);
    const insert = db.seen.find((q) => q.text.startsWith('INSERT INTO client_errors'));
    assert.ok(insert);
    assert.equal(insert.params[1], 'csp');
    assert.equal(insert.params[2], 'CSP img-src bloquearia http://inseguro.example');
    const second = await send();
    assert.equal(second.body.dedup, true);
    assert.equal(db.seen.filter((q) => q.text.startsWith('INSERT INTO client_errors')).length, 1);
  } finally { uninstall(); }
});

// O runtime da Vercel não parseia application/csp-report: o /api/error recebia
// o corpo vazio e devolvia 400 pra todo relatório. O /api/csp-report lê o cru.
function cspPost(body: string, contentType = 'application/csp-report', ip = '198.51.100.9'): Request {
  return new Request('https://roadtomajor.com.br/api/csp-report', {
    method: 'POST',
    headers: { 'content-type': contentType, 'x-forwarded-for': ip, 'user-agent': 'UA', 'x-vercel-ip-country': 'BR' },
    body,
  });
}

test('POST /api/csp-report (corpo cru application/csp-report) grava kind csp uma vez', async () => {
  __resetCspDedupeForTests();
  const db = new FakeNeonHttp();
  const uninstall = db.install();
  try {
    const body = JSON.stringify({ 'csp-report': { 'document-uri': 'https://roadtomajor.com.br/jogar', 'effective-directive': 'connect-src', 'blocked-uri': 'https://api.exemplo.com/x' } });
    const first = await cspRoute.fetch(cspPost(body));
    assert.equal(first.status, 204);
    const insert = db.seen.find((q) => q.text.startsWith('INSERT INTO client_errors'));
    assert.ok(insert, 'gravou');
    assert.equal(insert.params[0], 'CSP connect-src bloquearia https://api.exemplo.com');
    assert.equal(insert.params[2], 'https://roadtomajor.com.br/jogar');
    const again = await cspRoute.fetch(cspPost(body));
    assert.equal(again.status, 204);
    assert.equal(db.seen.filter((q) => q.text.startsWith('INSERT INTO client_errors')).length, 1, 'dedupe');
  } finally { uninstall(); }
});

test('POST /api/csp-report aceita o formato da Reporting API e recusa corpo sem relatório', async () => {
  __resetCspDedupeForTests();
  const db = new FakeNeonHttp();
  const uninstall = db.install();
  try {
    const reports = JSON.stringify([{ type: 'csp-violation', body: { documentURL: 'https://roadtomajor.com.br/', effectiveDirective: 'img-src', blockedURL: 'http://inseguro.example/a.png' } }]);
    assert.equal((await cspRoute.fetch(cspPost(reports, 'application/reports+json', '198.51.100.10'))).status, 204);
    assert.ok(db.seen.some((q) => q.text.startsWith('INSERT INTO client_errors') && q.params[0] === 'CSP img-src bloquearia http://inseguro.example'));
    assert.equal((await cspRoute.fetch(cspPost('{}', 'application/csp-report', '198.51.100.11'))).status, 400);
    assert.equal((await cspRoute.fetch(cspPost('não é json', 'application/csp-report', '198.51.100.12'))).status, 400);
    assert.equal((await cspRoute.fetch(new Request('https://roadtomajor.com.br/api/csp-report'))).status, 405);
  } finally { uninstall(); }
});

test('cspReportsFromRaw: ignora itens que não são violação de CSP', () => {
  assert.deepEqual(cspReportsFromRaw('[{"type":"deprecation","body":{}}]'), []);
  assert.equal(cspReportsFromRaw('{"csp-report":{"violated-directive":"style-src-elem","blocked-uri":"inline"}}')[0]?.message, 'CSP style-src-elem bloquearia inline');
});
