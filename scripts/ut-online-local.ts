// O online do Road to Ultimate na sua máquina, sem conta em lugar nenhum: a mesma função da Vercel com um Postgres em memória.
// `npm run ut-online` numa aba do terminal e `npm run dev` na outra; o Vite manda /api/ut-online para cá.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { neon } from '@neondatabase/serverless';
import { openDb } from '../server/pglite.testkit.ts';
import type { RateSql } from '../server/rate-limit.ts';
import { createOnline } from '../server/ut-online.ts';

const PORT = 8787;
const { db } = await openDb();
await db.exec(readFileSync(new URL('./migrations/2026-12-27-ut-online.sql', import.meta.url), 'utf8'));
const { ask } = createOnline({ sql: neon('postgresql://local:local@local.neon.tech/local') as unknown as RateSql });

createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  let answer: { status: number; reply: unknown };
  try {
    answer = await ask(JSON.parse(body || 'null'), 'local');
  } catch (error) {
    console.error(error);
    answer = { status: 500, reply: { error: 'internal' } };
  }
  res.writeHead(answer.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(answer.reply));
}).listen(PORT, '127.0.0.1', () => console.log(`online local em http://127.0.0.1:${PORT}`));
