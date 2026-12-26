// Postgres de verdade, em memória, atrás do driver do Neon: as rotas e os módulos rodam sem saber que é teste.
// O driver fala HTTP e recebe tudo em texto; aqui cada pedido vira uma consulta ao PGlite.
import { PGlite } from '@electric-sql/pglite';
import { neonConfig } from '@neondatabase/serverless';

interface Ask { query: string; params?: unknown[] }
const raw = new Proxy({}, { get: () => (v: string) => v, has: () => true }) as Record<number, (v: string) => string>;
const asText = new Proxy({}, { get: () => (v: unknown) => (typeof v === 'boolean' ? (v ? 't' : 'f') : String(v)), has: () => true }) as Record<number, (v: unknown) => string>;

export async function openDb(): Promise<{ db: PGlite; close: () => Promise<void> }> {
  const db = new PGlite(),
    before = neonConfig.fetchFunction;
  await db.waitReady;
  const run = async (on: Pick<PGlite, 'query'>, { query, params = [] }: Ask) => {
    const r = await on.query<unknown[]>(query, params, { rowMode: 'array', parsers: raw, serializers: asText });
    return { fields: r.fields, rows: r.rows, command: query.trim().split(/\s/)[0].toUpperCase(), rowCount: r.affectedRows ?? r.rows.length };
  };
  neonConfig.fetchFunction = async (_url: string, init: { body: string }) => {
    const ask = JSON.parse(init.body) as Ask & { queries?: Ask[] };
    try {
      const body = ask.queries
        ? { results: await db.transaction(async (tx) => { const out = []; for (const q of ask.queries!) out.push(await run(tx as never, q)); return out; }) }
        : await run(db, ask);
      return Response.json(body);
    } catch (e) {
      const { message, code } = e as { message: string; code?: string };
      return Response.json({ message, code }, { status: 400 });
    }
  };
  return { db, close: async () => { neonConfig.fetchFunction = before; await db.close(); } };
}
