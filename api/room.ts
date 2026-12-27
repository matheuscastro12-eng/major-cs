// Carreira com um amigo: POST /api/room, com `action` no corpo. As regras estão em server/rooms.ts.
// Custo: a consulta repetida (`ver` com `since`) lê uma linha e não abre o mundo. O limite dela é por instância, sem banco.
import { neon } from '@neondatabase/serverless';
import { parseJsonBody } from '../server/http.js';
import { internalError } from '../server/internalError.js';
import { clientIp, memoryRateHit, rateLimitHit, respondLimited, type RateRule, type RateSql } from '../server/rate-limit.js';
import { roomRequest } from '../server/rooms.js';

interface Res {
  status: (code: number) => { json: (body: unknown) => void };
  setHeader: (k: string, v: string) => void;
}

/** Criar e entrar contam no banco, para valer entre instâncias: são os que enchem a tabela ou testam códigos. */
const SHARED: Record<string, Omit<RateRule, 'key'>> = { criar: { limit: 10, windowSec: 3600 }, entrar: { limit: 20, windowSec: 600 }, espiar: { limit: 60, windowSec: 600 } };

export default async function handler(
  req: { method?: string; body?: Record<string, unknown> | string; headers?: Record<string, string | string[] | undefined> },
  res: Res,
) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'method not allowed' }); return; }
  const url = process.env.DATABASE_URL?.trim();
  if (!url) { res.status(500).json({ error: 'DATABASE_URL not configured' }); return; }
  if (typeof req.body === 'string' && req.body.length > 8192) { res.status(413).json({ error: 'PEDIDO' }); return; }
  const body = parseJsonBody(req.body);
  if (!body) { res.status(400).json({ error: 'PEDIDO' }); return; }
  try {
    const sql = neon(url);
    const ip = clientIp(req.headers), action = String(body.action ?? '');
    const shared = Object.hasOwn(SHARED, action) ? SHARED[action] : null;
    const hit = shared
      ? await rateLimitHit(sql as unknown as RateSql, [{ key: `sala:${action}:${ip}`, ...shared }])
      : memoryRateHit({ key: `sala:${ip}`, limit: 180, windowSec: 60 });
    if (respondLimited(res, hit)) return;
    const { status, body: out } = await roomRequest((text, params) => sql.query(text, params) as Promise<Record<string, unknown>[]>, body);
    res.status(status).json(out);
  } catch (e) {
    internalError(res, 'sala', e);
  }
}
