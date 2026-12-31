// Save na nuvem (conta vitalícia): sincroniza o save da carreira entre aparelhos.
// Só conta PAGA persiste. Ações (POST body.action): pull | pull-many | push | push-delta.
// push-delta manda só o que mudou desde `base` (server/cloud-save-delta.ts). Se não der para montar o save, a resposta é 422 e
// o jogo manda o save inteiro por push. É outra ação de propósito: um servidor anterior a recusa, em vez de ler um save vazio.
// pull-many confere vários saves num pedido só: ao abrir, o jogo pergunta por todos os slots. `accept: 'gzip-base64'` no pedido
// deixa o save sair comprimido, como está no banco (server/cloud-save-codec.ts).
// O site anterior manda só o relógio dele, e vence a gravação mais nova. O jogo novo manda também `base`, a versão de que o
// save descende: se a conta já andou, nada é gravado e a resposta traz o save que está lá.
import { neon } from '@neondatabase/serverless';
import { respondMissingSecret, verifyAccountToken } from '../server/auth.js';
import { CloudSavePayloadError, decodeCloudSavePayload, packSave, packsSlot, sendSave } from '../server/cloud-save-codec.js';
import { buildFromDelta, RecentSaves } from '../server/cloud-save-delta.js';
import { CLOUD_MAX_FUTURE_MS, clampUpdatedAt, cloudSlotAllowed, pushBase } from '../server/cloud-save-policy.js';
import { sessionEmail } from '../server/session.js';

interface Res { status: (code: number) => { json: (b: unknown) => void }; setHeader: (k: string, v: string) => void; }
const clean = (v?: string) => v?.replace(new RegExp('^\\uFEFF'), '').trim();

const rlBuckets = new Map<string, { count: number; resetAt: number }>();
let schemaReady = false;
const recent = new RecentSaves();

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

// token de conta: server/auth.ts (falha fechada sem APP_SECRET).
const verifyToken = verifyAccountToken;

const MAX_MANY = 12;
/** Uma resposta da Vercel não passa de 4,5 MB, e o texto cresce ao virar JSON. */
const MANY_BYTES = 2_500_000;
const sinceOf = (v: unknown): number => { const n = Math.floor(Number(v)); return Number.isSafeInteger(n) && n > 0 ? n : 0; };

export default async function handler(
  req: { method?: string; body?: Record<string, unknown> | string; headers?: Record<string, string | string[] | undefined> },
  res: Res,
) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  if (respondMissingSecret(res)) return; // falha fechada (SEGU-10)
  const ip = clientIp(req.headers);
  if (rateLimited(`ip:${ip}`, 180)) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'muitas requisições' });
    return;
  }

  let body: Record<string, unknown>;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {}); } catch {
    res.status(400).json({ error: 'JSON inválido' });
    return;
  }
  const action = String(body.action ?? '');
  const email = verifyToken(String(body.token ?? ''));
  if (!email) { res.status(401).json({ error: 'Entre na sua conta pra usar o save na nuvem.' }); return; }
  if (rateLimited(`account:${email}:${action}`, action.startsWith('push') ? 30 : 60)) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'muitas sincronizações' });
    return;
  }

  const dbUrl = clean(process.env.DATABASE_URL);
  if (!dbUrl) { res.status(500).json({ error: 'DATABASE_URL não configurada' }); return; }
  const sql = neon(dbUrl);
  if (!schemaReady) {
    await sql`CREATE TABLE IF NOT EXISTS rtm_saves (email TEXT, slot TEXT, data TEXT, updated_at BIGINT DEFAULT 0, PRIMARY KEY (email, slot))`;
    schemaReady = true;
  }

  // piso de sessão (server/session.ts): token aberto antes do pagamento só vale com a credencial da conta
  // As duas consultas não dependem uma da outra: juntas, a função espera o banco uma vez.
  const [session, acc] = await Promise.all([sessionEmail(sql, String(body.token ?? '')), sql`SELECT paid FROM rtm_accounts WHERE email=${email}`]);
  if (session !== email) { res.status(401).json({ error: 'Entre na sua conta pra usar o save na nuvem.' }); return; }
  if (!acc.length) { res.status(401).json({ error: 'conta não encontrada' }); return; }
  if (!acc[0].paid) { res.status(403).json({ error: 'unpaid', message: 'Este recurso faz parte da conta com save na nuvem.' }); return; }

  const gzip = body.accept === 'gzip-base64';

  if (action === 'pull-many') {
    const asked = Array.isArray(body.saves) ? (body.saves as ({ slot?: unknown; since?: unknown } | null)[]) : [];
    const since = new Map(asked.slice(0, MAX_MANY + 1).map((s) => [String(s?.slot ?? ''), sinceOf(s?.since)]));
    if (!since.size || since.size > MAX_MANY || [...since.keys()].some((s) => !cloudSlotAllowed(s))) { res.status(400).json({ error: 'slot inválido' }); return; }
    // O banco só devolve o texto do que mudou, e até o teto de uma resposta. O que passar dele vem marcado, e o jogo busca sozinho.
    const rows = await sql`
      SELECT slot, updated_at, fresh, CASE WHEN fresh AND total <= ${MANY_BYTES}::bigint THEN data END AS data
      FROM (
        SELECT slot, updated_at, data, fresh, sum(CASE WHEN fresh THEN octet_length(data) ELSE 0 END) OVER (ORDER BY slot) AS total
        FROM (
          SELECT s.slot, s.updated_at, COALESCE(s.data, '') AS data, NOT (w.since > 0 AND COALESCE(s.data, '') <> '' AND s.updated_at <= w.since) AS fresh
          FROM rtm_saves s JOIN unnest(${[...since.keys()]}::text[], ${[...since.values()]}::bigint[]) AS w(slot, since) ON w.slot = s.slot
          WHERE s.email = ${email}
        ) seen
      ) summed`;
    const found = new Map(rows.map((r) => [String(r.slot), r]));
    res.status(200).json({
      saves: [...since.keys()].map((slot) => {
        const row = found.get(slot);
        if (!row) return { slot, data: null, updatedAt: 0 };
        const updatedAt = Number(row.updated_at ?? 0);
        if (!row.fresh) return { slot, unchanged: true, updatedAt };
        return row.data === null ? { slot, later: true } : { slot, ...sendSave(String(row.data), gzip), updatedAt };
      }),
    });
    return;
  }

  // [O0-29] só slots conhecidos (career, career-2..5, rtp, online, ultimate, v3-*).
  const slot = String(body.slot ?? 'career').slice(0, 40);
  if (!cloudSlotAllowed(slot)) { res.status(400).json({ error: 'slot inválido' }); return; }

  if (action === 'pull') {
    const since = sinceOf(body.since);
    // pull condicional: se o cliente já tem esta versão (ou mais nova) e NÃO é um
    // tombstone (''), devolve só o timestamp. Quem decide é o banco: antes o blob
    // de até 2 MB saía do Neon em toda conferência, para ser jogado fora aqui.
    // Tombstone SEMPRE vai inteiro (é vazio) pra a exclusão continuar propagando.
    const r = await sql`
      SELECT CASE WHEN ${since}::bigint > 0 AND COALESCE(data, '') <> '' AND updated_at <= ${since}::bigint THEN NULL ELSE COALESCE(data, '') END AS data, updated_at
      FROM rtm_saves WHERE email=${email} AND slot=${slot}`;
    if (!r.length) { res.status(200).json({ data: null, updatedAt: 0 }); return; }
    const updatedAt = Number(r[0].updated_at ?? 0);
    if (r[0].data === null) { res.status(200).json({ unchanged: true, updatedAt }); return; }
    res.status(200).json({ ...sendSave(String(r[0].data), gzip), updatedAt });
    return;
  }

  if (action === 'push' || action === 'push-delta') {
    const key = `${email}/${slot}`;
    let data: string;
    if (action === 'push-delta') {
      const from = pushBase(slot, body.base);
      if (!slot.startsWith('v3-') || !from || from === 'bad') { res.status(400).json({ error: 'base inválida' }); return; }
      let saved = recent.get(key, from);
      if (saved === null) {
        const cur = await sql`SELECT data, updated_at FROM rtm_saves WHERE email=${email} AND slot=${slot}`;
        const at = Number(cur[0]?.updated_at ?? 0);
        // A conta já andou: a mesma recusa do envio inteiro.
        if (at !== from) { res.status(409).json({ error: 'conflict', conflict: true, updatedAt: at, ...(cur.length ? sendSave(String(cur[0].data ?? ''), gzip) : { data: null }) }); return; }
        saved = String(cur[0].data ?? '');
      }
      const built = buildFromDelta(saved, body);
      if (!built) {
        recent.drop(key);
        console.warn('[cloud-save 422]', JSON.stringify({ slot, wireChars: String(body.delta ?? '').length }));
        res.status(422).json({ error: 'mande o save inteiro' });
        return;
      }
      data = built;
    } else try {
      data = decodeCloudSavePayload(String(body.data ?? ''), body.encoding, body.originalBytes);
    } catch (error) {
      const message = error instanceof CloudSavePayloadError ? error.message : 'save inválido';
      // [O0-14] o 413 cobre tamanho, JSON/UTF-8 inválido e payload corrompido:
      // registra o motivo e os tamanhos (sem o save) pra medir antes de assumir
      // a causa. Os runtime logs dão a distribuição de originalBytes.
      console.warn('[cloud-save 413]', JSON.stringify({ slot: String(body.slot ?? '').slice(0, 40), message, encoding: body.encoding ?? null, originalBytes: Number(body.originalBytes) || null, wireChars: String(body.data ?? '').length }));
      res.status(413).json({ error: message });
      return;
    }
    const stored = packsSlot(slot) ? packSave(data, action === 'push' && body.encoding === 'gzip-base64' ? { data: String(body.data), encoding: 'gzip-base64' } : undefined) : data;
    // data vazio = tombstone (lápide) de exclusão. NÃO é erro: grava '' com o
    // timestamp pra que o last-write-wins marque o slot como apagado e ele não
    // ressuscite no próximo sync. Antes isso retornava 400 e o save voltava.
    // [O0-29] timestamp do cliente limitado a agora+5min: relógio adiantado não
    // tranca mais o slot pra sempre. Linha já envenenada (além da tolerância)
    // aceita ser sobrescrita — é assim que ela se cura.
    const now = Date.now();
    const base = pushBase(slot, body.base);
    if (base === 'bad') { res.status(400).json({ error: 'base inválida' }); return; }
    if (base !== null) {
      // Uma instrução só: duas gravações com a mesma base não passam as duas.
      const at = Math.max(now, base + 1);
      const done = base
        ? await sql`UPDATE rtm_saves SET data=${stored}, updated_at=${at} WHERE email=${email} AND slot=${slot} AND updated_at=${base} RETURNING updated_at`
        : await sql`INSERT INTO rtm_saves (email, slot, data, updated_at) VALUES (${email}, ${slot}, ${stored}, ${at}) ON CONFLICT (email, slot) DO NOTHING RETURNING updated_at`;
      if (done.length) {
        if (slot.startsWith('v3-')) recent.put(key, at, stored);
        res.status(200).json({ ok: true, updatedAt: at, deleted: !data });
        return;
      }
      recent.drop(key);
      const cur = await sql`SELECT data, updated_at FROM rtm_saves WHERE email=${email} AND slot=${slot}`;
      res.status(409).json({ error: 'conflict', conflict: true, updatedAt: Number(cur[0]?.updated_at ?? 0), ...(cur.length ? sendSave(String(cur[0].data ?? ''), gzip) : { data: null }) });
      return;
    }
    const updatedAt = clampUpdatedAt(body.updatedAt, now);
    const poisonedAfter = now + CLOUD_MAX_FUTURE_MS;
    const written = await sql`
      INSERT INTO rtm_saves (email, slot, data, updated_at) VALUES (${email}, ${slot}, ${stored}, ${updatedAt})
      ON CONFLICT (email, slot) DO UPDATE SET data=EXCLUDED.data, updated_at=EXCLUDED.updated_at
      WHERE EXCLUDED.updated_at >= rtm_saves.updated_at OR rtm_saves.updated_at > ${poisonedAfter}
      RETURNING updated_at`;
    if (!written.length) {
      // o servidor tem versão mais nova: antes respondia ok:true e o save sumia em
      // silêncio. Agora 409 com o timestamp atual, pro cliente reconciliar (pull).
      const cur = await sql`SELECT updated_at FROM rtm_saves WHERE email=${email} AND slot=${slot}`;
      res.status(409).json({ error: 'conflict', conflict: true, updatedAt: Number(cur[0]?.updated_at ?? 0) });
      return;
    }
    res.status(200).json({ ok: true, updatedAt, deleted: !data });
    return;
  }

  res.status(400).json({ error: 'ação desconhecida' });
}
