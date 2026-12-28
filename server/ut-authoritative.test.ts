// Testes de integração do clube autoritativo, anti-cheat (posse de cartas, EVOs e ELO),
// filas separadas (rivals/weekend/draft/friendly), gravação no servidor e escala (polling sem write ocioso).
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EVO_TRACKS } from '../src/v3/engine/ut/cardEvo.ts';
import { UT_CARD_CATALOG } from '../src/v3/engine/ut/cards.ts';
import { DRAFT_ENTRY_COINS } from '../src/v3/engine/ut/draft.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { applyOnlineResult, createUtState } from '../src/v3/engine/ut/utEngine.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import { issueAccountToken } from './session.js';
import {
  bootstrapAuthoritativeClub,
  loadAuthoritativeClub,
  recordOnlineMatchResult,
  resolveOnlineClub,
  rollAuthoritativeDraft,
  startAuthoritativeDraft,
  updateAuthoritativeLineup,
} from './ut-club.ts';
import { createOnline } from './ut-online.ts';
import { clubOf } from './wire.testkit.ts';

const LIMIT = 120_000;
const MIG_ONLINE = readFileSync(new URL('../scripts/migrations/2026-12-27-ut-online.sql', import.meta.url), 'utf8');
const MIG_AUTH = readFileSync(new URL('../scripts/migrations/2026-12-28-ut-authoritative.sql', import.meta.url), 'utf8');
const MIG_PROG = readFileSync(new URL('../scripts/migrations/2026-12-28-ut-progression.sql', import.meta.url), 'utf8');

let db: PGlite, close: () => Promise<void>, sql: RateSql, now = 0;
const prevSecret = process.env.APP_SECRET;

beforeAll(async () => {
  process.env.APP_SECRET = 'test-secret-ut-authoritative-2026';
  ({ db, close } = await openDb());
  sql = neon('postgresql://u:p@fake-neon.test/db') as unknown as RateSql;
}, LIMIT);

afterAll(async () => {
  if (prevSecret === undefined) delete process.env.APP_SECRET;
  else process.env.APP_SECRET = prevSecret;
  await close();
});

beforeEach(async () => {
  now = 1_767_000_000_000;
  await db.exec(MIG_ONLINE);
  await db.exec(MIG_AUTH);
  await db.exec(MIG_PROG);
  // Idempotência da migration: rodar duas vezes não pode falhar.
  await db.exec(MIG_AUTH);
  await db.exec(MIG_PROG);
  await db.exec('TRUNCATE rtm_ult_rooms, rtm_ult_queue, rtm_ult_clubs, rtm_ult_matches; DROP TABLE IF EXISTS rtm_rate_limits');
});

function fiveTemplates(offset: number): string[] {
  const roles = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const;
  return roles.map((role) => {
    const pool = UT_CARD_CATALOG.filter((t) => t.rarity === 'BASE' && t.overall <= 80 && t.role === role);
    return pool[offset % pool.length].templateId;
  });
}

function tokenFor(email: string): string {
  return issueAccountToken(email, 'salt:hash-test');
}

describe('clube autoritativo e anti-cheat do Road to Ultimate', () => {
  it('recusa cartas que não pertencem ao clube e impõe ELO/EVO reais do Postgres', async () => {
    const email = 'alice@rtm.test';
    const token = tokenFor(email);
    const owned = fiveTemplates(0);
    const unowned = fiveTemplates(5)[0];
    expect(owned).not.toContain(unowned);

    const boot = await bootstrapAuthoritativeClub(sql, email, {
      clubName: 'Alice FC',
      clubTag: 'ALC',
      coins: 999_999, // teto de bootstrap impede injeção de moedas
      ownedCards: owned.map((templateId, i) => ({ id: `${templateId}~${i + 1}`, templateId })),
      activeSquad: owned.map((templateId, i) => `${templateId}~${i + 1}`),
    });
    expect(boot.coins).toBeLessThanOrEqual(85_000);
    expect(boot.elo).toBe(1000);

    // Tentar escalar carta que não pertence à conta é recusado tanto em updateLineup quanto no online.
    const badLineup = await updateAuthoritativeLineup(sql, email, { activeSquad: [unowned, ...owned.slice(1)] });
    expect(badLineup.ok).toBe(false);

    const badOnline = await resolveOnlineClub(sql, {
      token,
      requestedClub: { clubName: 'Hacker', clubTag: 'HCK', elo: 3999, division: 'ELITE', squad: [unowned, ...owned.slice(1)] },
      mode: 'rivals',
    });
    expect(badOnline.ok).toBe(false);
    if (!badOnline.ok) expect(badOnline.code).toBe('BAD_SQUAD');

    // Grava EVO elegível e ELO real no Postgres e confirma que o servidor aplica EVO e ignora ELO falso do navegador.
    const evoTrack = EVO_TRACKS.find((t) => t.id === 'ministerio-do-clutch')!;
    const evoCard = UT_CARD_CATALOG.find((c) => c.rarity === 'BASE' && c.overall >= evoTrack.minOverall && c.overall <= evoTrack.maxOverall && c.role === 'IGL')!;
    const evoSquad = [evoCard.templateId, ...owned.slice(1)];
    const evoOwned = evoSquad.map((templateId, i) => ({
      id: `${templateId}~${i + 1}`,
      templateId,
      ...(i === 0 ? { evo: { trackId: evoTrack.id, stage: 2, completed: true, baseOverall: evoCard.overall } } : {}),
    }));
    await sql`UPDATE rtm_ult_clubs SET elo = 1480, division = 'DIV_5', owned_cards = ${JSON.stringify(evoOwned)}::jsonb, active_squad = ${JSON.stringify(evoOwned.map((c) => c.id))}::jsonb WHERE email = ${email}`;

    const okOnline = await resolveOnlineClub(sql, {
      token,
      requestedClub: { clubName: 'Fake', clubTag: 'FK', elo: 3999, division: 'ELITE', squad: evoOwned.map((c) => c.id) },
      mode: 'rivals',
    });
    expect(okOnline.ok).toBe(true);
    if (okOnline.ok) {
      expect(okOnline.authoritative).toBe(true);
      expect(okOnline.club.profile.elo).toBe(1480);
      expect(okOnline.club.profile.division).toBe('DIV_5');
      expect(okOnline.club.squad[0].overall).toBeGreaterThan(evoCard.overall);
      expect(okOnline.club.squad[0].playStyles).toContain('CLUTCH_MINISTER');
    }
  }, LIMIT);

  it('mantém filas separadas (rivals, weekend, draft) e valida elenco sorteado do UT Draft', async () => {
    const online = createOnline({ sql, clock: () => now, enforceWeekendWindow: false });
    const a = { conn: randomUUID(), ack: 0 };
    const b = { conn: randomUUID(), ack: 0 };
    const c = { conn: randomUUID(), ack: 0 };
    const d = { conn: randomUUID(), ack: 0 };

    // A entra em rivals, B entra em weekend, C entra em draft: nenhum pode cruzar fila.
    await online.ask({ ...a, send: [[1, { type: 'JOIN_QUEUE', queueMode: 'rivals', protocol: PROTOCOL, delta: true, club: clubOf(1) }]] }, '1.1.1.1');
    await online.ask({ ...b, send: [[1, { type: 'JOIN_QUEUE', queueMode: 'weekend', protocol: PROTOCOL, delta: true, club: clubOf(2) }]] }, '1.1.1.2');
    await online.ask({ ...c, send: [[1, { type: 'JOIN_QUEUE', queueMode: 'draft', protocol: PROTOCOL, delta: true, club: clubOf(3) }]] }, '1.1.1.3');

    const waitA = (await online.ask({ ...a, send: [] }, '1.1.1.1')).reply;
    const waitB = (await online.ask({ ...b, send: [] }, '1.1.1.2')).reply;
    expect(waitA.room).toBeUndefined();
    expect(waitB.room).toBeUndefined();
    expect(waitA.pollMs).toBeGreaterThanOrEqual(1000);

    // D entra na fila weekend e pareia exclusivamente com B.
    await online.ask({ ...d, send: [[1, { type: 'JOIN_QUEUE', queueMode: 'weekend', protocol: PROTOCOL, delta: true, club: clubOf(4) }]] }, '1.1.1.4');
    const matchedD = (await online.ask({ ...d, send: [] }, '1.1.1.4')).reply;
    expect(matchedD.room).toBeTruthy();
    const stillWaitingA = (await online.ask({ ...a, send: [] }, '1.1.1.1')).reply;
    expect(stillWaitingA.room).toBeUndefined();

    // UT Draft autoritativo: desconta entrada e recusa carta fora do elenco sorteado.
    const draftEmail = 'draft@rtm.test';
    const draftToken = tokenFor(draftEmail);
    const owned = fiveTemplates(0);
    const drafted = fiveTemplates(2);
    await bootstrapAuthoritativeClub(sql, draftEmail, { clubName: 'Draft FC', clubTag: 'DRF', ownedCards: owned.map((t, i) => ({ id: `${t}~${i}`, templateId: t })) });
    await sql`UPDATE rtm_ult_clubs SET coins = ${DRAFT_ENTRY_COINS + 1000} WHERE email = ${draftEmail}`;
    // Sem sortear ofertas no servidor, iniciar Draft deve ser recusado.
    const noRoll = await startAuthoritativeDraft(sql, draftEmail, drafted);
    expect(noRoll.ok).toBe(false);
    // Sorteia ofertas no servidor e confirma que repetir roll retorna as mesmas ofertas (sem farm de reroll).
    const rolled1 = await rollAuthoritativeDraft(sql, draftEmail);
    expect(rolled1.ok).toBe(true);
    if (!rolled1.ok) return;
    const rolled2 = await rollAuthoritativeDraft(sql, draftEmail);
    expect(rolled2.ok).toBe(true);
    if (rolled2.ok) expect(rolled2.offers).toEqual(rolled1.offers);
    const serverDraftSquad = (['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'] as const).map((r) => rolled1.offers[r][0]);
    const started = await startAuthoritativeDraft(sql, draftEmail, serverDraftSquad);
    expect(started.ok).toBe(true);
    if (started.ok) expect(started.club.coins).toBe(1000);

    const cheatDraft = await resolveOnlineClub(sql, {
      token: draftToken,
      requestedClub: { clubName: 'Draft FC', clubTag: 'DRF', elo: 1000, division: 'DIV_10', squad: owned },
      mode: 'draft',
    });
    expect(cheatDraft.ok).toBe(false);
    const validDraft = await resolveOnlineClub(sql, {
      token: draftToken,
      requestedClub: { clubName: 'Draft FC', clubTag: 'DRF', elo: 1000, division: 'DIV_10', squad: serverDraftSquad },
      mode: 'draft',
    });
    expect(validDraft.ok).toBe(true);
  }, LIMIT);

  it('grava resultado ranked no servidor com idempotência e zera pontos/ELO em sala amistosa por código', async () => {
    const online = createOnline({ sql, clock: () => now });
    const emailA = 'p1@rtm.test', emailB = 'p2@rtm.test';
    const tokA = tokenFor(emailA), tokB = tokenFor(emailB);
    const sqA = fiveTemplates(0), sqB = fiveTemplates(1);
    await bootstrapAuthoritativeClub(sql, emailA, { clubName: 'P1', clubTag: 'P1', coins: 2000, ownedCards: sqA.map((t, i) => ({ id: `${t}~${i}`, templateId: t })), activeSquad: sqA.map((t, i) => `${t}~${i}`) });
    await bootstrapAuthoritativeClub(sql, emailB, { clubName: 'P2', clubTag: 'P2', coins: 2000, ownedCards: sqB.map((t, i) => ({ id: `${t}~${i}`, templateId: t })), activeSquad: sqB.map((t, i) => `${t}~${i}`) });

    // 1. Sala privada por código = amistoso sem valer pontos nem ELO.
    const hostConn = randomUUID(), guestConn = randomUUID();
    const created = (await online.ask({ conn: hostConn, ack: 0, send: [[1, { type: 'CREATE_ROOM', protocol: PROTOCOL, delta: true, accountToken: tokA, club: { clubName: 'P1', clubTag: 'P1', elo: 1000, division: 'DIV_10', squad: sqA } }]] }, '2.2.2.1')).reply;
    const roomCode = created.room!;
    await online.ask({ conn: guestConn, ack: 0, send: [[1, { type: 'JOIN_ROOM', roomCode, protocol: PROTOCOL, delta: true, accountToken: tokB, club: { clubName: 'P2', clubTag: 'P2', elo: 1000, division: 'DIV_10', squad: sqB } }]] }, '2.2.2.2');
    await online.ask({ conn: guestConn, room: roomCode, ack: 0, send: [[2, { type: 'LEAVE' }]] }, '2.2.2.2');
    const hostPoll = (await online.ask({ conn: hostConn, room: roomCode, ack: 0, send: [] }, '2.2.2.1')).reply;
    const endMsg = hostPoll.out.map(([, m]) => m).find((m): m is Extract<ServerMessage, { type: 'MATCH_END' }> => m.type === 'MATCH_END');
    expect(endMsg?.result.friendly).toBe(true);
    expect(endMsg?.result.eloDelta).toBe(0);
    expect(endMsg?.result.points).toBe(0);
    expect(endMsg?.result.coins).toBe(0);

    const afterFriendlyA = await loadAuthoritativeClub(sql, emailA);
    expect(afterFriendlyA?.elo).toBe(1000);
    expect(afterFriendlyA?.coins).toBe(2000);

    // Cliente também não altera histórico/ELO ao receber amistoso.
    const localState = createUtState({ clubName: 'P1', clubTag: 'P1', seed: 1 });
    const appliedFriendly = applyOnlineResult(localState, endMsg!.result);
    expect(appliedFriendly.state.history.length).toBe(0);
    expect(appliedFriendly.state.elo).toBe(localState.elo);

    // 2. Gravação autoritativa de partida Rivals (com idempotência por matchId).
    const [updA, updB] = await recordOnlineMatchResult(sql, {
      matchId: 'match-rivals-1',
      mode: 'rivals',
      roomCode: 'ABCDEF',
      mapId: 'de_mirage',
      now,
      seats: [
        { email: emailA, score: 13, won: true, eloDelta: 16, coins: 3500, points: 30 },
        { email: emailB, score: 7, won: false, eloDelta: -16, coins: 1530, points: -12 },
      ],
    });
    expect(updA?.elo).toBe(1016);
    expect(updA?.coins).toBe(5500);
    expect(updA?.rivalsPoints).toBe(30);
    expect(updB?.elo).toBe(984);

    // Repetir o mesmo matchId não contabiliza de novo.
    const dup = await recordOnlineMatchResult(sql, {
      matchId: 'match-rivals-1',
      mode: 'rivals',
      roomCode: 'ABCDEF',
      mapId: 'de_mirage',
      now,
      seats: [
        { email: emailA, score: 13, won: true, eloDelta: 16, coins: 3500, points: 30 },
        { email: emailB, score: 7, won: false, eloDelta: -16, coins: 1530, points: -12 },
      ],
    });
    expect(dup).toEqual([null, null]);
    expect((await loadAuthoritativeClub(sql, emailA))?.coins).toBe(5500);
  }, LIMIT);

  it('evita UPDATE ocioso no Postgres durante polling em LOBBY e retorna pollMs adaptativo', async () => {
    const online = createOnline({ sql, clock: () => now });
    const conn = randomUUID();
    const created = (await online.ask({ conn, ack: 0, send: [[1, { type: 'CREATE_ROOM', protocol: PROTOCOL, delta: true, club: clubOf(1) }]] }, '3.3.3.3')).reply;
    const roomCode = created.room!;
    const lastAck = created.out.at(-1)?.[0] ?? 0;
    // Confirma o ack inicial uma vez.
    await online.ask({ conn, room: roomCode, ack: lastAck, send: [] }, '3.3.3.3');
    const [vBefore] = await sql`SELECT version FROM rtm_ult_rooms WHERE code = ${roomCode}`;

    // Vários polls de leitura pura em LOBBY sem mensagem nova não devem reescrever a linha no Postgres.
    for (let i = 0; i < 5; i++) {
      now += 1_000;
      const poll = (await online.ask({ conn, room: roomCode, ack: lastAck, send: [] }, '3.3.3.3')).reply;
      expect(poll.pollMs).toBe(1100);
    }
    const [vAfter] = await sql`SELECT version FROM rtm_ult_rooms WHERE code = ${roomCode}`;
    expect(Number(vAfter.version)).toBe(Number(vBefore.version));
  }, LIMIT);
});
