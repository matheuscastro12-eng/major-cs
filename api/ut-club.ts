// Endpoint do clube autoritativo do Road to Ultimate (cartas, EVOs, elenco, packs, mercado, DME, cápsulas, passe, objetivos, Squad Battles, ELO, Draft e Weekend Major no Postgres).
import { neon } from '@neondatabase/serverless';
import { respondMissingSecret } from '../server/auth.js';
import { parseJsonBody } from '../server/http.ts';
import { internalError } from '../server/internalError.ts';
import { clientIp, rateLimitHit } from '../server/rate-limit.ts';
import type { RateSql } from '../server/rate-limit.ts';
import {
  authenticateUtToken,
  bootstrapAuthoritativeClub,
  claimAllAuthoritativeObjectives,
  claimAuthoritativeDebutStep,
  claimAuthoritativeObjective,
  claimAuthoritativeReward,
  loadAuthoritativeClub,
  openAuthoritativePack,
  quickSellAuthoritativeCards,
  rollAuthoritativeDraft,
  startAuthoritativeDraft,
  updateAuthoritativeLineup,
} from '../server/ut-club.ts';
import type { AuthoritativeClubSnapshot } from '../server/ut-club.ts';
import { executeAuthoritativeEconomyAction, publishBattles } from '../server/ut-economy.ts';

interface Res {
  status: (code: number) => { json: (body: unknown) => void };
  setHeader: (k: string, v: string) => void;
}
interface Req { method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined> }

const CLUB_RATE = { limit: 120, windowSec: 60 };

/** O clube como sai para o navegador: a marca da auditoria e a chance da sessão aberta ficam no servidor. */
function forClient<T extends object>(result: T): T {
  const { club } = result as { club?: AuthoritativeClubSnapshot | null };
  if (!club?.economyState) return result;
  const { activeSbSession, ...economyState } = club.economyState;
  return { ...result, club: { ...club, economyState: { ...economyState, sbAudit: undefined, ...(activeSbSession && { activeSbSession: { ...activeSbSession, chance: undefined } }) } } };
}

const ECONOMY_ACTIONS = new Set([
  'open-totw-pack',
  'open-daily-deal',
  'totw-sign',
  'market-sync',
  'market-buy-now',
  'market-bid',
  'market-list',
  'market-watchlist',
  'sbc-complete',
  'capsule-open',
  'capsule-trade-up',
  'cosmetic-unlock',
  'cosmetic-equip',
  'pass-claim-tier',
  'pass-claim-premium-tier',
  'pass-unlock-premium',
  'pass-claim-all',
  'sb-start-match',
  'sb-record-match',
  'sb-quick-match',
  'sb-refresh-battles',
  'sb-claim-reward',
  'sb-refresh-featured',
  'sb-set-difficulty',
  'rivals-claim-checkpoint',
  'rivals-claim-weekly',
  'evo-start-card',
  'evo-start-club',
  'start-weekend',
]);

export default async function handler(req: Req, res: Res): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method not allowed' });
  if (respondMissingSecret(res)) return;

  const url = process.env.DATABASE_URL?.replace(/^\uFEFF/, '').trim();
  if (!url) return res.status(503).json({ error: 'DATABASE_URL not configured' });

  const sql = neon(url) as unknown as RateSql;
  const ip = clientIp(req.headers ?? {});
  const body = parseJsonBody(req.body);
  if (!body) return res.status(400).json({ error: 'JSON inválido' });

  try {
    const rate = await rateLimitHit(sql, [{ key: `ut-club:ip:${ip}`, ...CLUB_RATE }]);
    if (rate.limited) return res.status(429).json({ error: 'Muitas requisições. Tente novamente em instantes.' });

    const email = await authenticateUtToken(sql, body.token);
    if (!email) return res.status(401).json({ error: 'Entre na sua conta para sincronizar o clube do Ultimate.' });

    const action = String(body.action ?? 'get');
    if (action === 'get') {
      const club = await loadAuthoritativeClub(sql, email);
      return res.status(200).json(forClient({ ok: true, club }));
    }
    if (action === 'bootstrap') {
      const club = await bootstrapAuthoritativeClub(sql, email, {
        clubName: body.clubName,
        clubTag: body.clubTag,
        coachId: body.coachId,
        coins: body.coins,
        ownedCards: body.ownedCards,
        activeSquad: body.activeSquad,
      });
      return res.status(200).json(forClient({ ok: true, club: await publishBattles(sql, club) }));
    }
    if (action === 'set-lineup') {
      const result = await updateAuthoritativeLineup(sql, email, {
        clubName: body.clubName,
        clubTag: body.clubTag,
        coachId: body.coachId,
        activeSquad: body.activeSquad,
      });
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'roll-draft') {
      const result = await rollAuthoritativeDraft(sql, email);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'start-draft') {
      const result = await startAuthoritativeDraft(sql, email, body.squad);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'open-pack') {
      const result = await openAuthoritativePack(sql, email, body.packId);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'quick-sell') {
      const result = await quickSellAuthoritativeCards(sql, email, body.cardIds);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'claim-objective') {
      const result = await claimAuthoritativeObjective(sql, email, body.objectiveId);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'claim-all-objectives') {
      const result = await claimAllAuthoritativeObjectives(sql, email);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'claim-debut') {
      const result = await claimAuthoritativeDebutStep(sql, email, body.stepId);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (action === 'claim-weekend' || action === 'claim-draft') {
      const result = await claimAuthoritativeReward(sql, email, action === 'claim-weekend' ? 'weekend' : 'draft');
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    if (ECONOMY_ACTIONS.has(action)) {
      const result = await executeAuthoritativeEconomyAction(sql, email, action, body);
      return res.status(result.ok ? 200 : 400).json(forClient(result));
    }
    return res.status(400).json({ error: 'Ação desconhecida' });
  } catch (err) {
    internalError(res, 'ut-club', err);
  }
}
