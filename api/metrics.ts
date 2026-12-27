// Painel de métricas do admin: acessos, jogos, conversão e dificuldade real.
import { neon } from '@neondatabase/serverless';
import { communityWeekId } from '../src/engine/ultimate/communityGoal.js'; // [URG-5]
import { requireAdmin } from '../server/admin-auth.js';
import { parseJsonBody } from '../server/http.js';
import { internalError } from '../server/internalError.js';
import type { RateSql } from '../server/rate-limit.js';

const clean = (v?: string) => v?.replace(new RegExp('^\\uFEFF'), '').trim();

export default async function handler(
  req: { method?: string; body?: Record<string, unknown> | string; headers?: Record<string, string | string[] | undefined> },
  res: {
    status: (code: number) => { json: (body: unknown) => void };
    setHeader: (k: string, v: string) => void;
  },
) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }
  const url = clean(process.env.DATABASE_URL);
  if (!url) {
    res.status(500).json({ error: 'env não configurada' });
    return;
  }
  const body = parseJsonBody(req.body);
  if (!body) { res.status(400).json({ ok: false, error: 'JSON inválido' }); return; }
  const sql = neon(url);
  if (!(await requireAdmin(sql as unknown as RateSql, body, req, res))) return; // O0-16

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS online_sessions (
        sid text PRIMARY KEY,
        last_seen timestamptz NOT NULL DEFAULT now(),
        path text,
        user_agent text
      )`;
    const [totals, visitsByDay, games, byDifficulty, byPool, online, recent, hall, byCountry, rtpDemoFunnel, ultFunnel] = await Promise.all([
      sql`SELECT
            COUNT(*) FILTER (WHERE type = 'visit') AS visits,
            COUNT(DISTINCT sid) FILTER (WHERE type = 'visit') AS unique_visitors,
            COUNT(*) FILTER (WHERE type = 'visit' AND created_at > now() - interval '1 day') AS visits_24h,
            COUNT(DISTINCT sid) FILTER (WHERE type = 'visit' AND created_at > now() - interval '1 day') AS visitors_24h,
            COUNT(DISTINCT sid) FILTER (WHERE type = 'visit' AND created_at > now() - interval '7 days') AS visitors_7d,
            COUNT(*) FILTER (WHERE type = 'game_start') AS games_started,
            COUNT(*) FILTER (WHERE type = 'game_end') AS games_finished,
            COUNT(*) FILTER (WHERE type = 'season_start') AS seasons_started,
            COUNT(*) FILTER (WHERE type = 'donate_click') AS donate_clicks,
            COUNT(*) FILTER (WHERE type = 'ad_click') AS ad_clicks,
            COUNT(*) FILTER (WHERE type = 'ad_click' AND created_at > now() - interval '1 day') AS ad_clicks_24h,
            COUNT(*) FILTER (WHERE type = 'share_card') AS share_cards
          FROM events`,
      sql`SELECT date_trunc('day', created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day,
                 COUNT(*) AS visits,
                 COUNT(DISTINCT sid) AS visitors
          FROM events WHERE type = 'visit' AND created_at > now() - interval '14 days'
          GROUP BY 1 ORDER BY 1 DESC`,
      sql`SELECT COUNT(*) FILTER (WHERE COALESCE((data->>'champion')::boolean, false)) AS titles,
                 COUNT(*) AS total
          FROM events WHERE type = 'game_end'`,
      sql`SELECT COALESCE(data->>'difficulty', 'normal') AS difficulty,
                 COUNT(*) AS games,
                 COUNT(*) FILTER (WHERE COALESCE((data->>'champion')::boolean, false)) AS titles
          FROM events WHERE type = 'game_end'
          GROUP BY 1 ORDER BY 2 DESC`,
      sql`SELECT COALESCE(data->>'pool', 'world') AS pool, COUNT(*) AS games
          FROM events WHERE type = 'game_start'
          GROUP BY 1 ORDER BY 2 DESC`,
      sql`SELECT
            (SELECT COUNT(*) FROM lobbies) AS lobbies_total,
            (SELECT COUNT(*) FROM lobbies WHERE created_at > now() - interval '7 days') AS lobbies_7d,
            (SELECT COUNT(*) FROM lobby_players) AS lobby_players_total,
            (SELECT COUNT(*) FROM online_sessions WHERE last_seen > now() - interval '2 minutes') AS online_now`,
      sql`SELECT type, COUNT(*) AS n
          FROM events WHERE created_at > now() - interval '24 hours'
          GROUP BY 1 ORDER BY 2 DESC`,
      sql`SELECT COUNT(*) AS campaigns, COUNT(*) FILTER (WHERE placement = '1') AS titles FROM campaigns`,
      sql`SELECT lower(data->>'country') AS country,
                 COUNT(*) AS visits,
                 COUNT(DISTINCT sid) AS visitors
          FROM events
          WHERE type = 'visit' AND COALESCE(data->>'country', '') <> ''
          GROUP BY 1 ORDER BY 3 DESC LIMIT 40`,
      // FUNIL DA DEMO DO RtP — sessões distintas em cada degrau, 30 dias.
      // Contado por sid (não por evento) porque o que interessa é "quantas
      // pessoas chegaram até aqui", não quantas vezes dispararam. Usa
      // idx_events_type_time nos ramos por tipo.
      sql`SELECT 'entrou na demo' AS etapa, 1 AS ord, COUNT(DISTINCT sid) AS sids
            FROM events WHERE type = 'rtp_demo' AND data->>'step' = 'open'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'preencheu a ficha', 2, COUNT(DISTINCT sid)
            FROM events WHERE type = 'rtp_demo' AND data->>'step' = 'form_submit'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'criou o jogador', 3, COUNT(DISTINCT sid)
            FROM events WHERE type = 'rtp_demo' AND data->>'step' = 'created'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'semana ' || (data->>'week'), 3 + (data->>'week')::int, COUNT(DISTINCT sid)
            FROM events WHERE type = 'rtp_demo' AND data->>'step' = 'week'
              AND created_at > now() - interval '30 days'
              AND (data->>'week') ~ '^[0-9]{1,3}$'
            GROUP BY data->>'week'
          UNION ALL
          SELECT 'viu o cliffhanger', 890, COUNT(DISTINCT sid)
            FROM events WHERE type = 'rtp_demo' AND data->>'step' = 'cliff_view'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'cliffhanger expirou', 891, COUNT(DISTINCT sid)
            FROM events WHERE type = 'rtp_demo' AND data->>'step' = 'cliff_expired'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'bateu na trava', 900, COUNT(DISTINCT sid)
            FROM events WHERE type = 'paywall_view' AND data->>'src' IN ('rtp-demo-gate', 'rtp-demo-cliff')
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'abriu o checkout', 901, COUNT(DISTINCT sid)
            FROM events WHERE type = 'checkout_open' AND data->>'src' = 'rtp-demo'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'abriu o checkout (cliffhanger)', 902, COUNT(DISTINCT sid)
            FROM events WHERE type = 'checkout_open' AND data->>'src' = 'rtp-demo-cliff'
              AND created_at > now() - interval '30 days'
          ORDER BY ord`,
      // [U02] FUNIL DO ULTIMATE — sids distintos por degrau, 30 dias. Mesmo
      // desenho do funil da demo: contar PESSOAS (sid), não disparos. As
      // compras confirmadas contam PEDIDOS distintos (orderId), não sids.
      sql`SELECT 'entrou no Ultimate' AS etapa, 1 AS ord, COUNT(DISTINCT sid) AS n
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'enter'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'recebeu o time inicial', 2, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'starter_claimed'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'começou a 1ª partida', 3, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'match_started'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'concluiu a 1ª partida', 4, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'match_completed'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'ajustou o squad', 5, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'squad_adjusted'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'começou a 2ª partida', 6, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'second_match_started'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'viu oferta: ' || COALESCE(data->>'product_kind', '?'), 7, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'offer_viewed'
              AND created_at > now() - interval '30 days'
            GROUP BY data->>'product_kind'
          UNION ALL
          SELECT 'clicou em comprar: ' || COALESCE(data->>'product_kind', '?'), 8, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'purchase_intent'
              AND created_at > now() - interval '30 days'
            GROUP BY data->>'product_kind'
          UNION ALL
          SELECT 'compra confirmada (pedidos): ' || COALESCE(data->>'product_kind', '?'), 9, COUNT(DISTINCT data->>'orderId')
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'purchase_fulfilled'
              AND created_at > now() - interval '30 days'
            GROUP BY data->>'product_kind'
          UNION ALL
          SELECT 'compartilhou a meta da comunidade', 10, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'community_goal_share'
              AND created_at > now() - interval '30 days'
          UNION ALL
          SELECT 'resgatou a meta da comunidade', 11, COUNT(DISTINCT sid)
            FROM events WHERE type = 'ult_funnel' AND data->>'step' = 'community_goal_claim'
              AND created_at > now() - interval '30 days'
          ORDER BY ord, etapa`,
    ]);
    // [URG-5] META COMUNITÁRIA da semana corrente: total, alvo e contribuintes.
    // Query separada e tolerante: a tabela nasce no primeiro report/leitura de
    // api/ranking.ts — antes disso o painel não pode quebrar por causa dela.
    const weekId = communityWeekId(Date.now());
    let communityGoal: { week_id: string; target: number; total: number; contributors: number; claimed: number } | null = null;
    try {
      const cgRows = await sql`SELECT g.week_id, g.target, g.total,
            (SELECT COUNT(*) FROM rtm_community_contrib c WHERE c.week_id = g.week_id) AS contributors,
            (SELECT COUNT(*) FROM rtm_community_contrib c WHERE c.week_id = g.week_id AND c.claimed) AS claimed
          FROM rtm_community_goal g WHERE g.week_id = ${weekId}`;
      if (cgRows[0]) communityGoal = { week_id: String(cgRows[0].week_id), target: Number(cgRows[0].target), total: Number(cgRows[0].total), contributors: Number(cgRows[0].contributors), claimed: Number(cgRows[0].claimed) };
    } catch { /* tabela ainda não existe */ }
    res.status(200).json({
      totals: totals[0],
      visitsByDay,
      games: games[0],
      byDifficulty,
      byPool,
      online: online[0],
      last24h: recent,
      hall: hall[0],
      byCountry,
      rtpDemoFunnel,
      ultFunnel,
      communityGoal,
    });
  } catch (e) {
    internalError(res, 'metrics', e);
  }
}
