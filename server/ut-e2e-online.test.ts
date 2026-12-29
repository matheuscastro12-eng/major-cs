// Teste E2E com 2 clientes autenticados contra PGlite:
// anti-cheat (bootstrap, requireAuthForRanked, Draft sorteado no servidor),
// economia autoritativa (packs, venda rápida, objetivos e Trilha de Estreia #298, hidratação),
// e partida online Rivals completa (fila -> veto -> freeze -> round ao vivo com call -> pause tático -> reconexão -> fim autoritativo).
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UT_CARD_CATALOG } from '../src/v3/engine/ut/cards.ts';
import { hydrateUtStateFromServer } from '../src/v3/engine/ut/clubSync.ts';
import { DRAFT_ENTRY_COINS } from '../src/v3/engine/ut/draft.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { ClientMessage, ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { createUtState } from '../src/v3/engine/ut/utEngine.ts';
import { openDb } from './pglite.testkit.ts';
import type { RateSql } from './rate-limit.ts';
import { issueAccountToken } from './session.js';
import { Room, ROOM_DEFAULTS, handleSeat } from './ut-room.ts';
import { verifyOnlineClub } from '../src/v3/engine/ut/pvp.ts';
import {
  bootstrapAuthoritativeClub,
  recordOnlineMatchResult,
  claimAuthoritativeDebutStep,
  claimAuthoritativeObjective,
  loadAuthoritativeClub,
  openAuthoritativePack,
  quickSellAuthoritativeCards,
  resolveOnlineClub,
  rollAuthoritativeDraft,
  STARTER_COINS_CAP,
  startAuthoritativeDraft,
  updateAuthoritativeLineup,
} from './ut-club.ts';
import { createOnline, unpackTable } from './ut-online.ts';
import { FORFEIT_MIN_ROUNDS } from '../src/v3/engine/ut/pvp.ts';

const LIMIT = 120_000;
const MIG_ONLINE = readFileSync(new URL('../scripts/migrations/2026-12-27-ut-online.sql', import.meta.url), 'utf8');
const MIG_AUTH = readFileSync(new URL('../scripts/migrations/2026-12-28-ut-authoritative.sql', import.meta.url), 'utf8');
const MIG_PROG = readFileSync(new URL('../scripts/migrations/2026-12-28-ut-progression.sql', import.meta.url), 'utf8');

let db: PGlite, close: () => Promise<void>, sql: RateSql, now = 0;
const prevSecret = process.env.APP_SECRET;

beforeAll(async () => {
  process.env.APP_SECRET = 'test-secret-ut-e2e-2026';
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
  // Idempotência da nova migration.
  await db.exec(MIG_PROG);
  await db.exec('TRUNCATE rtm_ult_rooms, rtm_ult_queue, rtm_ult_clubs, rtm_ult_matches; DROP TABLE IF EXISTS rtm_rate_limits');
});

const tokenFor = (email: string) => issueAccountToken(email, 'salt:e2e-hash');

describe('E2E Road to Ultimate — anti-cheat, economia autoritativa e partida online com 2 clientes', () => {
  it('bloqueia injeção de Lendas no bootstrap, exige auth em filas ranqueadas e valida Draft sorteado no servidor', async () => {
    const email = 'cheater@e2e.test';

    // 1. Tentar injetar 5 cartas LENDA/MAJOR FOIL + 999.999 moedas no bootstrap:
    // o servidor rejeita as cartas de raridade alta, gera kit inicial BASE legítimo e trava moedas no teto.
    const legends = UT_CARD_CATALOG.filter((c) => c.rarity === 'LENDA' || c.rarity === 'MAJOR FOIL').slice(0, 5);
    const boot = await bootstrapAuthoritativeClub(sql, email, {
      clubName: 'Cheat FC',
      clubTag: 'CHT',
      coins: 999_999,
      ownedCards: legends.map((c, i) => ({ id: `${c.templateId}~${i + 1}`, templateId: c.templateId })),
      activeSquad: legends.map((c, i) => `${c.templateId}~${i + 1}`),
    });
    expect(boot.coins).toBe(STARTER_COINS_CAP);
    expect(boot.ownedCards.length).toBeGreaterThanOrEqual(5);
    expect(boot.ownedCards.some((c) => legends.some((l) => l.templateId === c.templateId))).toBe(false);

    // 2. Modo ranqueado sem token é recusado quando requireAuthForRanked = true.
    const noAuth = await resolveOnlineClub(sql, {
      requestedClub: { clubName: 'Guest', clubTag: 'GST', elo: 3500, division: 'ELITE', squad: legends.map((c) => c.templateId) },
      mode: 'rivals',
      requireAuthForRanked: true,
    });
    expect(noAuth.ok).toBe(false);
    if (!noAuth.ok) expect(noAuth.code).toBe('NOT_ALLOWED');

    // Amistoso sem token continua permitido.
    const friendlyNoAuth = await resolveOnlineClub(sql, {
      requestedClub: { clubName: 'Guest', clubTag: 'GST', elo: 1000, division: 'DIV_10', squad: boot.activeSquad },
      mode: 'friendly',
      requireAuthForRanked: true,
    });
    expect(friendlyNoAuth.ok).toBe(true);

    // 3. Draft sorteado no servidor: escolher carta fora das ofertas sorteadas é recusado.
    const rolled = await rollAuthoritativeDraft(sql, email);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) return;

    const badDraft = await startAuthoritativeDraft(sql, email, legends.map((c) => c.templateId));
    expect(badDraft.ok).toBe(false);

    const validPicks = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'].map((role) => rolled.offers[role][0]);
    const okDraft = await startAuthoritativeDraft(sql, email, validPicks);
    expect(okDraft.ok).toBe(true);
    if (okDraft.ok) {
      expect(okDraft.club.coins).toBe(STARTER_COINS_CAP - DRAFT_ENTRY_COINS);
      expect(okDraft.club.draftState?.active).toBe(true);
      expect(okDraft.club.draftOffers).toBeNull();
    }
  }, LIMIT);

  it('persiste packs, venda rápida, objetivos e Trilha de Estreia (#298) no servidor e hidrata o cliente', async () => {
    const email = 'econ@e2e.test';
    const token = tokenFor(email);
    const boot = await bootstrapAuthoritativeClub(sql, email, { clubName: 'Econ FC', clubTag: 'ECN' });
    const startCoins = boot.coins;

    // 1. Abrir Pack Bronze no servidor: desconta 9.400 e adiciona 3 cartas reais em owned_cards.
    const pack = await openAuthoritativePack(sql, email, 'BRONZE', now);
    expect(pack.ok).toBe(true);
    if (!pack.ok) return;
    expect(pack.usedFreePack).toBe(false);
    expect(pack.cards).toHaveLength(3);
    expect(pack.club.coins).toBe(startCoins - 9_400);
    expect(pack.club.ownedCards.length).toBe(boot.ownedCards.length + 3);

    // 2. A carta nova do pack pode ser escalada no quinteto titular e aceita no online!
    const pulled = pack.cards[0];
    const currentLineup = pack.club.activeSquad;
    const replaced = currentLineup.map((id) => {
      const rec = pack.club.ownedCards.find((c) => c.id === id)!;
      const tpl = UT_CARD_CATALOG.find((t) => t.templateId === rec.templateId)!;
      return tpl.role === pulled.role ? pulled.id : id;
    });
    const lineupRes = await updateAuthoritativeLineup(sql, email, { activeSquad: replaced }, now);
    expect(lineupRes.ok).toBe(true);

    const onlineCheck = await resolveOnlineClub(sql, {
      token,
      requestedClub: { clubName: 'Econ FC', clubTag: 'ECN', elo: 1000, division: 'DIV_10', squad: replaced },
      mode: 'rivals',
      requireAuthForRanked: true,
    });
    expect(onlineCheck.ok).toBe(true);

    // 3. Venda rápida: bloqueia carta titular e vende carta reserva.
    const failSell = await quickSellAuthoritativeCards(sql, email, [pulled.id]);
    expect(failSell.ok).toBe(false);
    const starter = pack.club.ownedCards.find((c) => c.untradeable && !replaced.includes(c.id))!;
    expect(await quickSellAuthoritativeCards(sql, email, [starter.id])).toMatchObject({ ok: false, code: 'UNTRADEABLE' });
    const benchCard = pack.cards.find((c) => !replaced.includes(c.id))!;
    const okSell = await quickSellAuthoritativeCards(sql, email, [benchCard.id]);
    expect(okSell.ok).toBe(true);
    if (okSell.ok) expect(okSell.coinsAwarded).toBeGreaterThan(0);

    // 4. Resgate de objetivo e passo da Trilha de Estreia (#298) com idempotência + pack grátis.
    const objClaim = await claimAuthoritativeObjective(sql, email, 'obj-d-club', now);
    expect(objClaim.ok).toBe(true);
    const objDup = await claimAuthoritativeObjective(sql, email, 'obj-d-club', now);
    expect(objDup.ok).toBe(false);

    const debutClaim = await claimAuthoritativeDebutStep(sql, email, 'first-pack', now);
    expect(debutClaim.ok).toBe(true);
    if (!debutClaim.ok) return;
    expect(debutClaim.club.progressionState.unopenedPacks?.BRONZE).toBe(1);
    const debutDup = await claimAuthoritativeDebutStep(sql, email, 'first-pack', now);
    expect(debutDup.ok).toBe(false);

    // Abrir Pack Bronze agora consome o pack grátis ganho na Trilha de Estreia (custo 0 moedas).
    const coinsBeforeFree = debutClaim.club.coins;
    const freePack = await openAuthoritativePack(sql, email, 'BRONZE', now);
    expect(freePack.ok).toBe(true);
    if (!freePack.ok) return;
    expect(freePack.usedFreePack).toBe(true);
    expect(freePack.club.coins).toBe(coinsBeforeFree);

    // 5. Hidratação do estado local a partir do snapshot autoritativo do Postgres.
    const local = createUtState({ clubName: 'Outro', clubTag: 'OTR', seed: 7 });
    const hydrated = hydrateUtStateFromServer(local, freePack.club);
    expect(hydrated.clubName).toBe('Econ FC');
    expect(hydrated.utCoins).toBe(freePack.club.coins);
    expect(hydrated.clubCards.length).toBe(freePack.club.ownedCards.length);
    expect(hydrated.debutTrail?.claimed).toContain('first-pack');
  }, LIMIT);

  it('roda partida Rivals online completa com 2 clientes autenticados: fila -> veto -> live + call -> pause -> reconexão -> gravação no Postgres', async () => {
    const online = createOnline({ sql, clock: () => now, requireAuthForRanked: true, options: { freezeMs: 4_000, vetoTurnMs: 20_000 } });
    const emailA = 'alice@e2e.test';
    const emailB = 'bob@e2e.test';
    const tokA = tokenFor(emailA);
    const tokB = tokenFor(emailB);

    const clubA = await bootstrapAuthoritativeClub(sql, emailA, { clubName: 'Alice Five', clubTag: 'ALC' });
    const clubB = await bootstrapAuthoritativeClub(sql, emailB, { clubName: 'Bob Five', clubTag: 'BOB' });

    const makeClient = (ip: string) => {
      let conn = randomUUID();
      let ack = 0;
      let seq = 0;
      let room: string | undefined;
      let reconnectToken: string | undefined;
      const inbox: ServerMessage[] = [];
      return {
        get room() { return room; },
        get reconnectToken() { return reconnectToken; },
        get inbox() { return inbox; },
        async send(msgs: ClientMessage[] = []) {
          const numbered: [number, ClientMessage][] = msgs.map((m) => [++seq, m]);
          const { status, reply } = await online.ask({ conn, room, ack, send: numbered }, ip);
          expect(status).toBe(200);
          if (reply.room) room = reply.room;
          for (const [n, m] of reply.out) {
            if (n > ack) ack = n;
            inbox.push(m);
            if ((m.type === 'ROOM_CREATED' || m.type === 'ROOM_JOINED') && 'token' in m && m.token) {
              reconnectToken = m.token;
            }
          }
          return reply;
        },
        resetConn() {
          conn = randomUUID();
          room = undefined;
          ack = 0;
          seq = 0;
        },
      };
    };

    const a = makeClient('10.0.0.1');
    const b = makeClient('10.0.0.2');

    // 1. Ambos entram na fila Rivals autenticados.
    await a.send([{
      type: 'JOIN_QUEUE', queueMode: 'rivals', protocol: PROTOCOL, delta: true, accountToken: tokA,
      club: { clubName: clubA.clubName, clubTag: clubA.clubTag, elo: clubA.elo, division: clubA.division, squad: clubA.activeSquad },
    }]);
    await b.send([{
      type: 'JOIN_QUEUE', queueMode: 'rivals', protocol: PROTOCOL, delta: true, accountToken: tokB,
      club: { clubName: clubB.clubName, clubTag: clubB.clubTag, elo: clubB.elo, division: clubB.division, squad: clubB.activeSquad },
    }]);
    await a.send([]);
    await b.send([]);

    expect(a.room).toBeTruthy();
    expect(a.room).toBe(b.room);

    // 2. Completa o veto de mapas alternando turnos até entrar em FREEZE.
    for (let step = 0; step < 12; step++) {
      const lastVetoA = [...a.inbox].reverse().find((m): m is Extract<ServerMessage, { type: 'VETO_STATE' }> => m.type === 'VETO_STATE');
      const lastStateA = [...a.inbox].reverse().find((m): m is Extract<ServerMessage, { type: 'MATCH_STATE' }> => m.type === 'MATCH_STATE');
      if (lastStateA?.phase === 'FREEZE' || lastStateA?.phase === 'LIVE') break;
      if (lastVetoA && lastVetoA.veto.available.length > 1) {
        const picker = lastVetoA.yourTurn ? a : b;
        await picker.send([{ type: 'VETO_BAN', mapId: lastVetoA.veto.available[0] }]);
      }
      now += 600;
      await a.send([]);
      await b.send([]);
    }

    // 3. No FREEZE do Round 1 (pistol), compra FULL (rifle) é rejeitada no servidor; compra pistol (FORCE/HALF) é aceita.
    const beforeErr = a.inbox.length;
    await a.send([{ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', opening: 'DEFAULT' }]);
    const pistolErr = a.inbox.slice(beforeErr).find((m) => m.type === 'ERROR');
    expect(pistolErr).toMatchObject({ type: 'ERROR', code: 'NOT_ALLOWED' });

    await a.send([{ type: 'FREEZE_DECISION', round: 1, buyType: 'FORCE', opening: 'DEFAULT' }]);
    await b.send([{ type: 'FREEZE_DECISION', round: 1, buyType: 'HALF', opening: 'DEFAULT' }]);
    for (let i = 0; i < 12; i++) {
      now += 500;
      await a.send([]);
      await b.send([]);
      if (a.inbox.some((m) => (m.type === 'MATCH_STATE' && m.phase === 'LIVE') || (m.type === 'DELTA' && m.patch?.s?.phase === 'LIVE'))) break;
    }

    // 4. Durante o round ao vivo, Alice dá uma call em tempo real (ir A / mudar plano) e pede pause tático.
    await a.send([{ type: 'QUICK_CALL', call: 'EXECUTAR', wanted: 'A' }]);
    await a.send([{ type: 'REQUEST_TIMEOUT' }]);
    now += 600;
    await a.send([]);
    await b.send([]);

    const sawPauseScheduledOrStart = a.inbox.some((m) => m.type === 'TIMEOUT_SCHEDULED' || m.type === 'TIMEOUT_START');
    expect(sawPauseScheduledOrStart).toBe(true);

    // 5. Alice reconecta com uma nova conexão HTTP usando reconnectToken (simula queda/troca de rede).
    expect(a.reconnectToken).toBeTruthy();
    const roomCode = a.room!;
    const tokRejoin = a.reconnectToken!;
    a.resetConn();
    await a.send([{ type: 'REJOIN', roomCode, token: tokRejoin, protocol: PROTOCOL, delta: true }]);
    expect(a.inbox.some((m) => m.type === 'ROOM_JOINED')).toBe(true);

    // A partida anda até a desistência valer a vitória.
    const rounds = async () => {
      const [row] = await sql`SELECT state FROM rtm_ult_rooms WHERE code = ${roomCode}`;
      const { match } = unpackTable(String(row.state), ROOM_DEFAULTS).room;
      return match ? match.scoreTR + match.scoreCT : 0;
    };
    for (let i = 0; i < 900 && !(i % 10 === 0 && await rounds() >= FORFEIT_MIN_ROUNDS); i++) {
      now += 1200;
      await a.send([]);
      await b.send([]);
    }
    expect(await rounds()).toBeGreaterThanOrEqual(FORFEIT_MIN_ROUNDS);

    // 6. Bob abandona -> Alice vence por W.O., partida fecha e grava autoritativamente no Postgres.
    await b.send([{ type: 'LEAVE' }]);
    now += 600;
    await a.send([]);

    const endA = a.inbox.find((m): m is Extract<ServerMessage, { type: 'MATCH_END' }> => m.type === 'MATCH_END');
    expect(endA).toBeTruthy();
    expect(endA!.result.won).toBe(true);
    expect(endA!.result.ranked).toBe(true);
    expect(endA!.result.serverClub).toBeTruthy();
    expect(endA!.result.serverClub!.elo).toBeGreaterThan(1000);

    const afterA = await loadAuthoritativeClub(sql, emailA);
    const afterB = await loadAuthoritativeClub(sql, emailB);
    expect(afterA!.elo).toBe(endA!.result.serverClub!.elo);
    expect(afterA!.rivalsPoints).toBeGreaterThan(0);
    expect(afterA!.progressionState.rivalsPlayed).toBe(1);
    expect(afterA!.progressionState.totalWins).toBe(1);
    // XP do Passe de Temporada creditado autoritativamente no servidor para ambos os lados.
    expect(afterA!.progressionState.passXp).toBeGreaterThanOrEqual(120);
    expect(afterA!.economyState.seasonPass?.xp).toBeGreaterThanOrEqual(120);
    // B saiu da partida: perde ELO e não soma passe nem missões.
    expect(afterB!.progressionState.passXp ?? 0).toBe(0);
    expect(afterB!.progressionState.dailyProgress?.matches ?? 0).toBe(0);
    expect(afterB!.elo).toBeLessThan(1000);

    const matchRows = await sql`SELECT * FROM rtm_ult_matches WHERE room_code = ${roomCode}`;
    expect(matchRows).toHaveLength(1);
    expect(matchRows[0].mode).toBe('rivals');
    expect(matchRows[0].winner_email).toBe(emailA);
  }, LIMIT);

  it('rejeita compra FULL no Round 13 (pistol do 2º tempo) e usa concorrência otimista em recordOnlineMatchResult', async () => {
    const emailA = 'p13a@e2e.test';
    const emailB = 'p13b@e2e.test';
    const clubA = await bootstrapAuthoritativeClub(sql, emailA, { clubName: 'Pistol A', clubTag: 'PSA', coins: 20_000 });
    const clubB = await bootstrapAuthoritativeClub(sql, emailB, { clubName: 'Pistol B', clubTag: 'PSB', coins: 20_000 });

    // Verifica Round 13 (segundo pistol) na Room diretamente: FULL é recusado, FORCE é aceito.
    const verifiedA = verifyOnlineClub({ clubName: clubA.clubName, clubTag: clubA.clubTag, elo: 1000, division: 'DIV_10', squad: clubA.activeSquad })!;
    const verifiedB = verifyOnlineClub({ clubName: clubB.clubName, clubTag: clubB.clubTag, elo: 1000, division: 'DIV_10', squad: clubB.activeSquad })!;
    const room = new Room('PIST13', ROOM_DEFAULTS);
    const seatA = room.addSeat(null, verifiedA, false);
    room.addSeat(null, verifiedB, false);
    room.start();
    while (room.phase === 'VETO') {
      const turnSeat = room.veto.nextTurn === 'USER' ? room.seats[0] : room.seats[1];
      handleSeat(room, turnSeat, { type: 'VETO_BAN', mapId: room.veto.available[0] });
    }
    expect(room.phase).toBe('FREEZE');
    // Simula chegada no Round 13 (fim do 1º tempo: round 12 ended -> nextRound === 13)
    room.match!.round = 12;
    room.match!.roundPhase = 'ended';
    room.match!.roundLog.push({ round: 12, winner: 'USER', winnerSide: 'TR', reason: 'ELIMINACAO' });
    room.beginFreeze();
    expect(room.nextRound).toBe(13);
    const refusal = handleSeat(room, seatA, { type: 'FREEZE_DECISION', round: 13, buyType: 'FULL', opening: 'DEFAULT' });
    expect(refusal?.[0]).toBe('NOT_ALLOWED');
    const accepted = handleSeat(room, seatA, { type: 'FREEZE_DECISION', round: 13, buyType: 'FORCE', opening: 'DEFAULT' });
    expect(accepted).toBeUndefined();

    // Verifica recordOnlineMatchResult com versão + idempotência de XP do Passe.
    const matchId = 'r13-test-' + randomUUID();
    const [resA] = await recordOnlineMatchResult(sql, {
      matchId,
      mode: 'rivals',
      roomCode: 'PIST13',
      mapId: 'de_mirage',
      now,
      seats: [
        { email: emailA, won: true, score: 13, eloDelta: 22, coins: 3500, points: 30 },
        { email: emailB, won: false, score: 8, eloDelta: -22, coins: 1200, points: 5 },
      ],
    });
    expect(resA).toBeTruthy();
    expect(resA!.passXpAwarded).toBeGreaterThanOrEqual(120);
    const loadedA = await loadAuthoritativeClub(sql, emailA);
    expect(loadedA!.version).toBeGreaterThan(clubA.version);
    expect(loadedA!.progressionState.passXp).toBeGreaterThanOrEqual(120);

    // Repetir o mesmo matchId não duplica moedas nem XP do Passe.
    const [dupA] = await recordOnlineMatchResult(sql, {
      matchId,
      mode: 'rivals',
      roomCode: 'PIST13',
      mapId: 'de_mirage',
      now,
      seats: [
        { email: emailA, won: true, score: 13, eloDelta: 22, coins: 3500, points: 30 },
        { email: emailB, won: false, score: 8, eloDelta: -22, coins: 1200, points: 5 },
      ],
    });
    expect(dupA).toBeNull();
  }, LIMIT);
});
