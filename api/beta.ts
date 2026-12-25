// Controle de acesso ao beta fechado do modo carreira.
// Fluxo: o usuário pede acesso com o nick (action 'request'); o dono aprova ou
// recusa no CRM (#carreira-acessos, action 'list'/'decide' com senha de admin);
// o cliente checa o status (action 'check'). Também aceita o código direto
// (BETA_CODE) como atalho de liberação (compatibilidade).
import { neon } from '@neondatabase/serverless';
import { requireAdmin } from '../server/admin-auth.js';
import { parseJsonBody } from '../server/http.js';
import { internalError } from '../server/internalError.js';
import type { RateSql } from '../server/rate-limit.js';

const clean = (v?: string) => v?.replace(new RegExp('^\\uFEFF'), '').trim();

let betaTableReady = false;

interface Res {
  status: (code: number) => { json: (body: unknown) => void };
  setHeader: (k: string, v: string) => void;
}

export default async function handler(
  req: { method?: string; body?: Record<string, unknown> | string; headers?: Record<string, string | string[] | undefined> },
  res: Res,
) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  const parsed = parseJsonBody(req.body);
  if (!parsed) { res.status(400).json({ error: 'JSON inválido' }); return; }
  const body = parsed as {
    action?: string;
    nick?: string;
    code?: string;
    password?: string;
    decision?: string;
  };
  const action = String(body.action ?? '');
  const nick = String(body.nick ?? '').trim().slice(0, 24);
  const key = nick.toLowerCase();

  // atalho: código de liberação direto (sem precisar de aprovação)
  if (!action) {
    const expected = (clean(process.env.BETA_CODE) || 'MAJOR2026').toUpperCase();
    const code = String(body.code ?? '').trim().toUpperCase();
    res.status(200).json({ ok: code.length > 0 && code === expected });
    return;
  }

  const url = clean(process.env.DATABASE_URL);
  if (!url) {
    res.status(500).json({ error: 'no db' });
    return;
  }
  const sql = neon(url);
  // cria a tabela UMA vez por instância (não a cada request)
  const ensure = async () => {
    if (betaTableReady) return;
    await sql`
      CREATE TABLE IF NOT EXISTS beta_requests (
        nick_key text PRIMARY KEY,
        nick text NOT NULL,
        status text NOT NULL DEFAULT 'pending',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`;
    betaTableReady = true;
  };

  // admin: sessão da conta ou senha mestra, tempo constante + rate limit (O0-16).
  const adminOk = () => requireAdmin(sql as unknown as RateSql, parsed, req, res);

  try {
    await ensure();

    // usuário pede acesso pelo nick
    if (action === 'request') {
      if (!key) { res.status(400).json({ error: 'nick obrigatório' }); return; }
      // já existe: não rebaixa um aprovado; mantém o status atual. ON CONFLICT
      // porque dois cliques juntos passavam pelo SELECT e o 2º INSERT dava 500.
      await sql`INSERT INTO beta_requests (nick_key, nick) VALUES (${key}, ${nick}) ON CONFLICT (nick_key) DO NOTHING`;
      const row = await sql`SELECT status FROM beta_requests WHERE nick_key = ${key}`;
      res.status(200).json({ ok: true, status: row[0]?.status ?? 'pending' });
      return;
    }

    // cliente consulta o status do próprio nick
    if (action === 'check') {
      if (!key) { res.status(200).json({ status: 'none' }); return; }
      const rows = await sql`SELECT status FROM beta_requests WHERE nick_key = ${key}`;
      res.status(200).json({ status: rows.length ? rows[0].status : 'none' });
      return;
    }

    // ----- admin (senha) -----
    if (action === 'list') {
      if (!(await adminOk())) return;
      const rows = await sql`
        SELECT nick, status, created_at, updated_at FROM beta_requests
        ORDER BY (status = 'pending') DESC, updated_at DESC LIMIT 500`;
      // o LIMIT corta a lista; os totais dizem quantos existem de verdade
      const counts = await sql`SELECT status, count(*)::int AS n FROM beta_requests GROUP BY status`;
      res.status(200).json({ requests: rows, counts: Object.fromEntries(counts.map((c) => [String(c.status), Number(c.n)])) });
      return;
    }

    if (action === 'decide') {
      if (!(await adminOk())) return;
      const decision = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : null;
      if (!key || !decision) { res.status(400).json({ error: 'dados inválidos' }); return; }
      const upd = await sql`
        UPDATE beta_requests SET status = ${decision}, updated_at = now() WHERE nick_key = ${key} RETURNING nick`;
      if (!upd.length) { res.status(404).json({ error: 'pedido não encontrado' }); return; }
      res.status(200).json({ ok: true, status: decision });
      return;
    }

    res.status(400).json({ error: 'ação inválida' });
  } catch (e) {
    internalError(res, 'beta', e);
  }
}
