// Telemetria do jogo: eventos anônimos (visita, partida iniciada/concluída etc).
import { neon } from '@neondatabase/serverless';
import { parseJsonBody } from '../server/http.js';
import { clientIp, memoryRateHit, respondLimited } from '../server/rate-limit.js';

const ALLOWED_TYPES = new Set([
  // {ref?, utm_source?, utm_medium?, utm_campaign?, path?, referrer, mobile} — ref/utm
  // vêm do ?ref= dos links de share (src/state/shareLink.ts). ATENÇÃO: antes de
  // out/2026 `ref` guardava o document.referrer; hoje o referrer vai em `referrer`.
  'visit',
  'game_start',
  'game_end',
  'season_start',
  'online_create',
  'online_join',
  'online_done',
  'donate_click',
  'ad_click',
  // {kind, channel: 'x'|'native'|'copy'} — 1 por clique em compartilhar/postar
  // no X (src/state/shareX.ts). kind = ref do link ('daily', 'ult-card', 'legado-major'…).
  // Os eventos de venda (paywall_view, checkout_*, signup_*) passam a levar
  // `ref` = primeiro ?ref= da sessão (first-touch, sessionStorage 'rtm-ref').
  'share_card',
  'presence',
  // funil de conversão da vitalícia (iter39): visão de paywall → checkout → abandono
  'paywall_view',     // {src, placement, moment?} — superfície de venda vista (1x/sessão/src/momento no cliente)
  'checkout_open',    // {src, method} — Stripe redirect ou QR Pix aberto (substitui o antigo checkout_start)
  'checkout_abandon', // {src, from, closed, method, secondsOpen, step?, copied?, copyFailed?} — QR Pix fechado sem pagar; step = vista na hora ('gerando'|'qr'|'espera'|'expirou'|'erro')
  'pix_copy_click',   // {src, ok} — tocou em "Copiar código Pix" (ok=false: o navegador bloqueou); 1 de cada por abertura do QR
  // dado real (28d): checkout_open Stripe converte ~9% em pago contra ~70% do
  // Pix — e o startCheckout() do App.tsx não tinha try/catch: beginCheckout()
  // podia rejeitar (sessão expirada, erro do Stripe) e o clique sumia sem
  // feedback nem chance de retry. checkout_error separa essa falha muda de um
  // abandono real do usuário.
  'checkout_error',   // {src, method, reason, kind} — kind repete reason. beginCheckout()/beginPix() rejeitou. No 409 o motivo é 'ja-tem-conta', 'ja-pago' ou 'pagamento-aberto'
  'checkout_cancel',  // {src, from, method} — voltou do cartão (Stripe) sem pagar
  'signup_start',     // {src} — submit do cadastro pré-pagamento
  'signup_done',      // {src} — cadastro criado (rtm_pending_signups/conta)
  // funil da DEMO do Road to Pro (iter47): {step: 'open'|'created'|'week', week?}
  // — o denominador que faltava pra medir a conversão da demo grátis
  'rtp_demo',
  // Carreira: {step: 'created'|'week', far, paid} — até que semana a pessoa joga; far = semanas corridas desde a criação do
  // calendário (27 = semana 1 da segunda temporada). Só em marcos, no máximo uma dúzia por temporada
  'career_step',
  // Da trava ao Pix. src = primeiro lugar da sessão que mostrou a conta; from = o último, de onde a pessoa saiu para a compra.
  // Todo evento leva mobile (tela com menos de 720 px), posto em src/state/track.ts.
  'paywall_cta_clicked',   // {src, from, placement, moment?} — clicou para comprar. placement é o do paywall_view: v3-campeonatos (trava), v3-menu, v3-selo,
                           // v3-visao, v3-resultado, v3-campanha, v3-vaga, v3-carreiras, v3-nuvem, v3-comparador, v3-historia, v3-escudo, v3-hub, v3-entre-campeonatos, v3-topo (só o clique: o botão está sempre à vista)
  'checkout_view',         // {src, from, via} — abriu a tela de compra (1x/sessão/from/via). via = como ela abriu: trava, convite, aba, topo, volta, falta-pagar, premium ou direto
  'checkout_form_abandon', // {src, from, secondsOpen, typed, step} — saiu dela sem gerar cobrança. step = o ponto mais longe: abriu, focou, digitou, pagar ou erro
  'pix_charge_created',    // {src, from} — o Pix foi gerado (1x por código). O par é pix_confirmed, e no servidor purchase_done
  // Primeiros passos, um de cada por carreira neste aparelho
  'career_hub_opened',     // {} — abriu a Visão Geral de uma carreira nova
  'first_match_started',   // {} — entrou na primeira partida
  'first_match_finished',  // {won, live} — a primeira partida acabou; live=false: simulada, sem abrir a partida
  'week_2_reached',        // {} — virou a primeira semana
  // [U02] funil do Ultimate: {step, mode?, won?, product_kind?, src?, method?, orderId?} — marcos por sessão, sem evento por round
  'ult_funnel',
  // Medição do Modo Major e da ativação (out/2026). Sem dado pessoal: só sid,
  // ref e modo/superfície. Dedupe no cliente (src/state/track.ts): 1x por
  // sessão por superfície; first_match_done 1x por navegador.
  'major_sg_view',          // {shared} — abriu /major-singapore
  'major_vitrine_click',    // {surface: 'landing'|'home'|'sidebar'|'palette'|'onboarding', via?: 'rail'|'menu'|'tabbar'} — entrou no Modo Major por um atalho
  'major_pickem_submit',    // {} — completou o pick'em (campeão escolhido)
  'major_sg_campaign_done', // {champion: 0|1} — terminou um Major jogado com um time
  'first_match_done',       // {mode, secs} — 1ª partida concluída e segundos desde a 1ª visita
  // conv/loop-20261007: o botão de pagar ficava simplesmente desabilitado quando
  // faltava algo no cadastro (e-mail, senha, confirmação ou termos), sem dizer o
  // quê — quem travava aqui desistia em silêncio, fora do funil (paywall_view
  // tem ~2.1k sessões/28d, signup_start menos de 50). Agora o clique é sempre
  // aceito e mostra o motivo; este evento mede QUAL motivo trava mais gente.
  'checkout_blocked', // {src, reason} — clicou em pagar com o cadastro incompleto
  // pedido voluntário de apoio no X: {moment}. Sem prêmio; mede só se o pedido incomoda
  'support_view', 'support_click', 'support_done', 'support_later',
  // apoio mensal de quem já é vitalício: {src: 'hub'|'conta'|'saves'}. view 1x por sessão e superfície; start = o checkout abriu;
  // cancel = pediu para cancelar. O mês pago é o purchase_done do webhook, product 'supporter'
  'supporter_view', 'supporter_click', 'supporter_start', 'supporter_cancel',
  // indicação: criou o próprio link. {src}
  'invite_link',
  'pix_confirmed',    // {src, from, secondsOpen, where} — o polling viu a conta paga com o QR na tela
]);

const clean = (v?: string) => v?.replace(new RegExp('^\\uFEFF'), '').trim();

// CUSTO NEON: o DDL (CREATE TABLE IF NOT EXISTS) e a retenção (DELETE de 1 dia)
// rodavam em TODA request de presence — queries extras que mantinham o compute
// ocupado à toa. Agora: DDL 1x por instância; retenção no máx. 1x/10min.
let presenceSchemaReady = false;
let lastRetentionAt = 0;
const RETENTION_MS = 10 * 60_000;

// …e a mesma armadilha existia no INSERT de events: o DELETE de retenção de 24
// MESES ia junto em TODA request, varrendo a tabela inteira (355k linhas, 82 MB,
// sem índice em created_at) pra apagar ZERO linha — a tabela nasceu em jun/2026.
// Isso respondia por ~41 BILHÕES de tuplas lidas, ~90% de todo o I/O do banco.
// Agora a retenção é throttled (1x/12h por instância) e usa idx_events_created.
let lastEventsRetentionAt = 0;
const EVENTS_RETENTION_MS = 12 * 60 * 60_000;

// [O0-36] teto por IP contra script de flood (o funil de conversão que embasa
// decisão de negócio saía envenenado). TODO: em memória POR INSTÂNCIA de
// propósito — um UPSERT no Postgres por evento dobraria as escritas da
// telemetria. A barreira compartilhada é a regra de rate limit do Vercel
// Firewall pra /api/track (configurar no painel; ver notas do PR).
const TRACK_LIMIT_PER_MIN = 120;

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
    res.status(500).json({ error: 'no db' });
    return;
  }
  if (respondLimited(res, memoryRateHit({ key: `track:ip:${clientIp(req.headers)}`, limit: TRACK_LIMIT_PER_MIN, windowSec: 60 }), 'muitos eventos')) return;
  const parsed = parseJsonBody(req.body);
  if (!parsed) { res.status(400).json({ error: 'JSON inválido' }); return; }
  const body = parsed as {
    type?: string;
    sid?: string;
    data?: Record<string, unknown>;
  };
  const type = String(body.type ?? '');
  if (!ALLOWED_TYPES.has(type)) {
    res.status(400).json({ error: 'tipo inválido' });
    return;
  }
  const sid = String(body.sid ?? '').slice(0, 40);
  // país do visitante via header de geo da Vercel (anônimo, só o código ISO)
  const ccHeader = req.headers?.['x-vercel-ip-country'];
  const country = String(Array.isArray(ccHeader) ? ccHeader[0] : (ccHeader ?? '')).slice(0, 2).toLowerCase();
  const rawData = body.data && typeof body.data === 'object' ? body.data : {};
  const data = JSON.stringify(country ? { ...rawData, country } : rawData).slice(0, 2000);
  try {
    const sql = neon(url);
    if (type === 'presence') {
      const payload = body.data && typeof body.data === 'object' ? body.data : {};
      const uaHeader = req.headers?.['user-agent'];
      const userAgent = String(Array.isArray(uaHeader) ? uaHeader[0] : (uaHeader ?? '')).slice(0, 240);
      const path = String(payload.path ?? '').slice(0, 120);
      if (!presenceSchemaReady) {
        await sql`
          CREATE TABLE IF NOT EXISTS online_sessions (
            sid text PRIMARY KEY,
            last_seen timestamptz NOT NULL DEFAULT now(),
            path text,
            user_agent text
          )`;
        presenceSchemaReady = true;
      }
      await sql`
        INSERT INTO online_sessions (sid, last_seen, path, user_agent)
        VALUES (${sid}, now(), ${path}, ${userAgent})
        ON CONFLICT (sid) DO UPDATE
        SET last_seen = now(),
            path = EXCLUDED.path,
            user_agent = EXCLUDED.user_agent`;
      if (Date.now() - lastRetentionAt > RETENTION_MS) {
        lastRetentionAt = Date.now();
        await sql`DELETE FROM online_sessions WHERE last_seen < now() - interval '1 day'`;
      }
      res.status(200).json({ ok: true });
      return;
    }
    await sql`INSERT INTO events (type, sid, data) VALUES (${type}, ${sid}, ${data}::jsonb)`;
    if (Date.now() - lastEventsRetentionAt > EVENTS_RETENTION_MS) {
      lastEventsRetentionAt = Date.now();
      await sql`DELETE FROM events WHERE created_at < now() - interval '24 months'`;
    }
    res.status(200).json({ ok: true });
  } catch {
    res.status(200).json({ ok: false }); // telemetria nunca quebra o jogo
  }
}
