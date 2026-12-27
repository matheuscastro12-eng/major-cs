// LIVE-OPS do Ultimate (fase A — servidor). Duas faces numa rota só:
//   - 'active' (PÚBLICA): o jogo lê os eventos ativos ANTES mesmo do login —
//     sem token, rate limit por IP, resposta pequena e cacheável (max-age=300).
//     Também aceita GET (equivale a action=active) pra caches de borda.
//   - 'list' | 'upsert' | 'delete' (ADMIN): CRM agenda promos/SBCs/avisos —
//     senha de admin no body (env ADMIN_PASSWORD, mesmo padrão do
//     api/admin-accounts.ts). Erro de validação → 400 com {field, error}.
import { neon } from '@neondatabase/serverless';
import {
  activeLiveops,
  deleteLiveop,
  listLiveops,
  liveopsSchemaQueries,
  upsertLiveop,
  type SqlTag,
} from '../server/liveops.js';
import { mergeWeekendEvent, serverWeekendCatalog } from '../server/weekendEvent.js'; // [URG-2]
import { authorizeAdmin } from '../server/admin-auth.js';
import { readGates } from '../server/paywall-gate.js';
import { parseJsonBody } from '../server/http.js';
import { readSupportTweet } from '../server/support-post.js';
import { internalError } from '../server/internalError.js';
import type { RateSql } from '../server/rate-limit.js';

interface Req { method?: string; body?: Record<string, unknown> | string; headers?: Record<string, string | string[] | undefined> }
interface Res { status: (code: number) => { json: (b: unknown) => void }; setHeader: (k: string, v: string) => void; }
const clean = (v?: string) => v?.replace(new RegExp('^\\uFEFF'), '').trim();

const rlBuckets = new Map<string, { count: number; resetAt: number }>();
let schemaReady = false;

function rateLimited(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  if (rlBuckets.size > 5000) rlBuckets.clear();
  const current = rlBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rlBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  current.count += 1;
  return current.count > limit;
}

function clientIp(headers?: Record<string, string | string[] | undefined>): string {
  const raw = headers?.['x-forwarded-for'] ?? headers?.['x-real-ip'] ?? '';
  const value = Array.isArray(raw) ? raw[0] : String(raw);
  return value.split(',')[0].trim() || 'unknown';
}

export default async function handler(req: Req, res: Res) {
  try { await route(req, res); } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    internalError(res, 'liveops', e);
  }
}

async function route(
  req: Req,
  res: Res,
) {
  const ip = clientIp(req.headers);
  if (rateLimited(`ip:${ip}`, 120)) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'muitas requisições' });
    return;
  }

  let body: Record<string, unknown> = {};
  if (req.method === 'POST') {
    const parsed = parseJsonBody(req.body); // null, array e texto quebrado viram 400
    if (!parsed) { res.status(400).json({ error: 'JSON inválido' }); return; }
    body = parsed;
  } else if (req.method !== 'GET') {
    res.status(405).json({ error: 'method' });
    return;
  }
  // GET = leitura pública dos ativos (cacheável na borda); POST escolhe pela action.
  const action = req.method === 'GET' ? 'active' : String(body.action ?? '');

  const dbUrl = clean(process.env.DATABASE_URL);
  if (!dbUrl) { res.status(500).json({ error: 'DATABASE_URL não configurada' }); return; }
  const sql = neon(dbUrl) as unknown as SqlTag;
  if (!schemaReady) {
    for (const q of liveopsSchemaQueries(sql)) await q;
    schemaReady = true;
  }

  // ---------------------------------------------------------------- pública
  if (action === 'active') {
    // só o que o jogo precisa: id/kind/payload/janela — nada de created_by/enabled.
    // [URG-2] o evento automático de fim de semana entra aqui quando não há item manual com o mesmo id
    const now = new Date();
    const rows = mergeWeekendEvent(await activeLiveops(sql, now), now, serverWeekendCatalog);
    // travas de pagamento (server/paywall-gate.ts): só SELECT, tolera tabela ausente, padrão OFF
    const flags = await readGates(sql as never, { PAYWALL_GATE: clean(process.env.PAYWALL_GATE), CARREIRA_PAYWALL_GATE: clean(process.env.CARREIRA_PAYWALL_GATE) });
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).json({
      flags,
      items: rows.map((r) => ({ id: r.id, kind: r.kind, payload: r.payload, startsAt: r.startsAt, endsAt: r.endsAt })),
      supportTweet: await readSupportTweet(sql as never),
    });
    return;
  }

  // ------------------------------------------------------------------ admin
  res.setHeader('Cache-Control', 'no-store');
  const admin = await authorizeAdmin(sql as unknown as RateSql, body, req, res); // O0-16
  if (!admin) return;

  if (action === 'list') {
    const rows = await listLiveops(sql);
    res.status(200).json({ items: rows });
    return;
  }

  if (action === 'upsert') {
    const result = await upsertLiveop(sql, {
      id: String(body.id ?? ''),
      kind: String(body.kind ?? ''),
      payload: body.payload,
      startsAt: String(body.startsAt ?? ''),
      endsAt: String(body.endsAt ?? ''),
      enabled: body.enabled !== false,
      createdBy: admin.actor, // quem autenticou, não o que o body diz
    });
    if (!result.ok) { res.status(400).json({ error: result.error, field: result.field }); return; }
    res.status(200).json({ ok: true, item: result.row });
    return;
  }

  if (action === 'delete') {
    const removed = await deleteLiveop(sql, String(body.id ?? ''));
    res.status(200).json({ ok: true, removed });
    return;
  }

  res.status(400).json({ error: 'ação inválida' });
}
