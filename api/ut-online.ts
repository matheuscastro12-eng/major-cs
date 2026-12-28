// PvP ao vivo do Road to Ultimate. As regras e o relógio estão em server/ut-online.ts; aqui só entra e sai o pedido.
// Os imports terminam em .ts porque a engine inteira é assim; api/tsconfig.json manda a Vercel trocá-los por .js.
import { neon } from '@neondatabase/serverless';
import { parseJsonBody } from '../server/http.ts';
import { internalError } from '../server/internalError.ts';
import { clientIp } from '../server/rate-limit.ts';
import type { RateSql } from '../server/rate-limit.ts';
import { createOnline } from '../server/ut-online.ts';

interface Res {
  status: (code: number) => { json: (body: unknown) => void };
  setHeader: (k: string, v: string) => void;
}
interface Req { method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined> }

let online: { url: string; ask: ReturnType<typeof createOnline>['ask'] } | null = null;

export default async function handler(req: Req, res: Res): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
  const url = process.env.DATABASE_URL?.replace(/^\uFEFF/, '').trim();
  if (!url) return res.status(503).json({ error: 'DATABASE_URL not configured' });
  if (online?.url !== url) online = { url, ...createOnline({ sql: neon(url) as unknown as RateSql, requireAuthForRanked: true }) };
  try {
    const { status, reply } = await online.ask(parseJsonBody(req.body), clientIp(req.headers ?? {}));
    return res.status(status).json(reply);
  } catch (error) {
    internalError(res, 'ut-online', error);
  }
}
