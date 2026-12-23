import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TestContext } from 'vitest';
import NodeSocket, { WebSocketServer } from 'ws';
import { arenaElo, defenseCoins, faceitLevel, matchLines, runArenaMatch } from '../src/v3/engine/ut/arena.ts';
import type { ArenaOpponent } from '../src/v3/engine/ut/arena.ts';
import { createUtArenaClient } from '../src/v3/engine/ut/arenaClient.ts';
import type { ArenaResponse, UtArenaClient } from '../src/v3/engine/ut/arenaClient.ts';
import { applyPatch } from '../src/v3/engine/ut/delta.ts';
import { createUtOnlineClient } from '../src/v3/engine/ut/onlineClient.ts';
import type { OnlineCallbacks, OnlineClientOptions } from '../src/v3/engine/ut/onlineClient.ts';
import type { OnlineClub, ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { applyArenaAttack, applyArenaDefenses, createUtState, linkArena, toOnlineClub } from '../src/v3/engine/ut/utEngine.ts';
import type { MapMeta } from '../src/v3/types.ts';
import { startUtMatchServer } from './ut-match-server.mjs';
import type { UtServerHealth, UtServerOptions } from './ut-match-server.mjs';
import { clientIp, TokenBuckets } from './ut-limits.mjs';
import { Wire } from './wire.testkit.ts';

const metaOf = (mapId: string) => JSON.parse(readFileSync(new URL(`../public/maps3d/${mapId}_meta.json`, import.meta.url), 'utf8')) as MapMeta;
const save = (seed: number, clubName = `Clube ${seed}`) => createUtState({ clubName, clubTag: 'tst', seed });
const clubOf = (seed: number, extra: Partial<OnlineClub> = {}): OnlineClub => ({ ...toOnlineClub(save(seed))!, ...extra });
const ASTRALIS = ['lenda-gla1ve~1', 'lenda-dev1ce~1', 'lenda-dupreeh~1', 'lenda-magisk~1', 'lenda-xyp9x~1'];
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function until(test: () => boolean, what: string) {
  for (const limit = Date.now() + 15_000; !test();) {
    if (Date.now() > limit) throw new Error(`não aconteceu: ${what}`);
    await sleep(5);
  }
}

/** A limpeza sai do contexto do teste: em describe.concurrent, o onTestFinished global cai em quem estiver rodando e fecha o servidor alheio. */
async function boot(t: TestContext, options: UtServerOptions = {}) {
  const server = await startUtMatchServer(0, { tickMs: 10, simSpeed: 4000, freezeMs: 20, vetoTurnMs: 20, ...options });
  t.onTestFinished(() => server.close());
  const http = server.url.replace('ws', 'http');
  const wire = async () => {
    const w = new Wire(server.url);
    await w.open();
    return w;
  };
  return { ...server, http, wire, health: async () => (await (await fetch(`${http}/health`)).json()) as UtServerHealth };
}

function data<T>(answer: ArenaResponse<T>): T {
  if (!answer.ok) throw new Error(`${answer.code}: ${answer.message}`);
  return answer.data;
}
const codeOf = (answer: ArenaResponse<unknown>) => (answer.ok ? 'OK' : answer.code);

async function join2(url: string, seed: number, extra: Partial<OnlineClub> = {}) {
  const arena = createUtArenaClient({ url, retries: 0 });
  const club = clubOf(seed, extra);
  const { credentials, profile } = data(await arena.register(club));
  return { arena, club, credentials, id: profile.id };
}

/** Ataca o primeiro da lista que passa no filtro. */
async function attackSomeone(arena: UtArenaClient, club: OnlineClub, test: (o: ArenaOpponent) => boolean = () => true) {
  const target = data(await arena.opponents()).opponents.find(test);
  if (!target) throw new Error('ninguém na lista');
  return { target, result: data(await arena.attack(target.id, club)).result };
}

const tempDir = (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), 'ut-arena-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

describe('limites', () => {
  it('o balde aceita a rajada, recusa o excesso e volta com o tempo', () => {
    let now = 0;
    const bucket = new TokenBuckets(3, 1000, () => now);
    expect([1, 2, 3, 4].map(() => bucket.take('a'))).toEqual([true, true, true, false]);
    expect(bucket.take('b', 3)).toBe(true);
    expect(bucket.waitSec('a')).toBe(1);
    now = 1000;
    expect([bucket.take('a'), bucket.take('a')]).toEqual([true, false]);
    now = 10_000;
    bucket.sweep();
    expect(bucket.buckets.size).toBe(0);
  });

  it('o IP ignora o que o cliente inventa no cabeçalho', () => {
    const from = (remoteAddress: string, header?: string) =>
      ({ socket: { remoteAddress }, headers: header ? { 'x-forwarded-for': header } : {} }) as unknown as IncomingMessage;
    expect(clientIp(from('::ffff:10.0.0.7'), false)).toBe('10.0.0.7');
    expect(clientIp(from('10.0.0.7', '1.2.3.4'), false)).toBe('10.0.0.7');
    expect(clientIp(from('127.0.0.1', '6.6.6.6, 200.1.2.3'), true)).toBe('200.1.2.3');
    expect(clientIp(from('2804:14c:1:2:aaaa::1'), false)).toBe(clientIp(from('2804:14c:1:2:bbbb:0:0:9'), false));
    expect(clientIp(from('2804:14c:1:2::1'), false)).not.toBe(clientIp(from('2804:14c:1:3::1'), false));
  });
});

describe.concurrent('HTTP', () => {
  it('saúde com memória e salas, CORS, e recusa o que não conhece', async (t) => {
    const { http, health } = await boot(t);
    const state = await health();
    expect(state).toMatchObject({ ok: true, rooms: 0, queue: 0, clients: 0, accounts: 0, pendingSims: 0, storage: 'MEMORIA' });
    expect(state.memory.rssMb).toBeGreaterThan(0);
    const preflight = await fetch(`${http}/arena/attack`, { method: 'OPTIONS' });
    expect([preflight.status, preflight.headers.get('access-control-allow-origin')]).toEqual([204, '*']);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');
    const status = async (path: string, init?: RequestInit) => (await fetch(http + path, init)).status;
    expect(await status('/nada')).toBe(404);
    expect(await status('/__proto__')).toBe(404);
    expect(await status('/arena/me')).toBe(401);
    expect(await status('/arena/me', { headers: { authorization: `Bearer ${'0'.repeat(16)}.chute` } })).toBe(401);
    for (const body of ['', '{', '[]', 'null', '{"club":7}']) expect(await status('/arena/register', { method: 'POST', body })).toBe(400);
    expect((await health()).accounts).toBe(0);
  }, 20_000);

  it('corpo gigante é cortado em 413', async (t) => {
    const { port } = await boot(t);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest({ port, path: '/arena/register', method: 'POST' }, (response) => {
        response.resume();
        resolve(response.statusCode);
      });
      request.on('error', reject);
      request.write('x'.repeat(9000));
    });
    expect(status).toBe(413);
  }, 20_000);

  it('limita pedidos e cadastros por IP, dizendo quando voltar', async (t) => {
    const { url, http } = await boot(t, { registerBurst: 2, requestBurst: 6, requestRefillMs: 60_000 });
    const arena = createUtArenaClient({ url, retries: 0 });
    expect(codeOf(await arena.register(clubOf(1)))).toBe('OK');
    expect(codeOf(await arena.register(clubOf(2)))).toBe('OK');
    const third = await arena.register(clubOf(3));
    expect(third).toMatchObject({ ok: false, code: 'RATE_LIMIT' });
    if (!third.ok) expect(third.retryAfterSec).toBeGreaterThan(0);
    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await fetch(`${http}/health`)).status);
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
  }, 20_000);
});

describe.concurrent('Arena Assíncrona', () => {
  it('ataque simulado no servidor: ELO dos dois, defesa registrada e replay idêntico', async (t) => {
    const { url } = await boot(t);
    const [a, b] = [await join2(url, 1), await join2(url, 2)];
    const { target, result } = await attackSomeone(a.arena, { ...a.club, elo: 4000 }, (o) => o.id === b.id);
    expect(target).toMatchObject({ clubName: 'Clube 2', elo: 1000, level: 4, isCommunity: false });
    const expected = arenaElo(1000, 1000, result.won);
    expect(result).toMatchObject({ elo: expected.attacker, eloDelta: expected.attacker - 1000, level: faceitLevel(expected.attacker), ranked: true });
    expect(result.players.map((p) => p.cardId).sort()).toEqual([...a.club.squad].sort());

    // Quem recebe o replay chega sozinho ao mesmo placar.
    const replayed = runArenaMatch(result.replay, metaOf(result.mapId));
    expect([replayed.winner === 'USER', matchLines(replayed)]).toEqual([result.won, result.players]);

    const { defenses, elo } = data(await b.arena.defenses(0));
    expect(elo).toBe(expected.defender);
    expect(defenses).toMatchObject([{
      seq: 1, matchId: result.matchId, attackerId: a.id, held: !result.won, scoreYou: result.scoreOpponent, scoreOpponent: result.scoreYou,
      eloDelta: expected.defender - 1000, coins: defenseCoins(!result.won),
    }]);
    expect(data(await b.arena.defenses(1)).defenses).toEqual([]);

    // Do outro lado, os dois saves recebem tudo uma vez só.
    const attacker = applyArenaAttack(linkArena(save(1), a.credentials, data(await a.arena.profile()).profile), result);
    expect(attacker.state).toMatchObject({ arena: { elo: result.elo }, elo: 1000 });
    expect(applyArenaAttack(attacker.state, result).ok).toBe(false);
    const defender = applyArenaDefenses({ ...save(2), arena: { credentials: b.credentials, elo: 1000, defenseSeq: 0 } }, defenses, elo);
    expect(defender.state.arena).toMatchObject({ elo, defenseSeq: 1 });
    expect(applyArenaDefenses(defender.state, defenses, elo)).toMatchObject({ ok: false, state: defender.state });

    const { rows, you } = data(await a.arena.ranking());
    expect(rows.map((r) => r.id)).toEqual([a.id]);
    expect(you).toMatchObject({ position: 1, elo: result.elo, wins: Number(result.won), losses: Number(!result.won) });
    expect(data(await createUtArenaClient({ url }).ranking()).you).toBeNull();
  }, 20_000);

  it('o mesmo pedido devolve a mesma partida, e descanso e energia seguram o resto', async (t) => {
    const { url, http } = await boot(t, { attackEnergy: 2 });
    const { arena, club, credentials } = await join2(url, 3);
    const { opponents } = data(await arena.opponents());
    expect(opponents).toHaveLength(6);
    const headers = { authorization: `Bearer ${credentials.playerId}.${credentials.secret}` };
    const post = async (body: unknown) => {
      const response = await fetch(`${http}/arena/attack`, { method: 'POST', headers, body: JSON.stringify(body) });
      return (await response.json()) as ArenaResponse<{ result: { matchId: string } }>;
    };
    const once = { requestId: 'pedido-0001', opponentId: opponents[0].id, club };
    const [first, twin] = await Promise.all([post(once), post(once)]);
    expect(data(first).result.matchId).toBe(data(twin).result.matchId);
    expect(data(await post(once)).result.matchId).toBe(data(first).result.matchId);
    const { attacks } = data(await arena.profile()).profile;
    expect(attacks.wins + attacks.losses).toBe(1);

    expect(codeOf(await arena.attack(opponents[0].id, club))).toBe('COOLDOWN');
    expect(codeOf(await arena.attack(opponents[1].id, { ...club, squad: [...club.squad.slice(1), club.squad[1]] }))).toBe('BAD_SQUAD');
    expect(codeOf(await arena.attack(opponents[1].id, club))).toBe('OK');
    const tired = await arena.attack(opponents[2].id, club);
    expect(tired).toMatchObject({ ok: false, code: 'COOLDOWN' });
    if (!tired.ok) expect(tired.retryAfterSec).toBeGreaterThan(200);
    expect(codeOf(await post({ ...once, requestId: 'x' }))).toBe('BAD_MESSAGE');
  }, 20_000);

  it('só ataca quem o servidor ofereceu, e pedidos juntos nunca rendem partida a mais', async (t) => {
    const { url } = await boot(t);
    const [a, b] = [await join2(url, 1), await join2(url, 2)];
    expect(codeOf(await a.arena.attack(b.id, a.club))).toBe('NOT_FOUND');
    const { opponents } = data(await a.arena.opponents());
    for (const id of ['', '__proto__', 'casa-99', a.id]) expect(codeOf(await a.arena.attack(id, a.club))).toBe('NOT_FOUND');
    const codes = (await Promise.all(opponents.slice(0, 4).map((o) => a.arena.attack(o.id, a.club)))).map(codeOf);
    expect(codes.every((c) => c === 'OK' || c === 'BUSY')).toBe(true);
    const { attacks } = data(await a.arena.profile()).profile;
    expect(attacks.wins + attacks.losses).toBe(codes.filter((c) => c === 'OK').length);
    expect(codes).toContain('OK');
  }, 20_000);

  it('servidor lotado recusa sem gastar a energia de ninguém', async (t) => {
    const { url } = await boot(t, { maxPendingSims: 0, attackEnergy: 1 });
    const { arena, club } = await join2(url, 1);
    const [first] = data(await arena.opponents()).opponents;
    // Se a primeira recusa tivesse custado energia ou descanso, a segunda viraria COOLDOWN.
    for (let i = 0; i < 2; i++) expect(codeOf(await arena.attack(first.id, club))).toBe('BUSY');
  }, 20_000);

  it('carta evoluída sem registro joga como a original, e a trilha só anda no servidor', async (t) => {
    const { url } = await boot(t, { attackEnergy: 50, opponentCooldownMs: 0 });
    // Quatro lendas e um cria da base que se diz no nível 4.
    const squad = ['lenda-fallen~1', 'lenda-cogu~1', 'lenda-fer~1', 'lenda-coldzera~1'];
    const { arena, club } = await join2(url, 4, { squad: [...squad, 'cria4-fa-danoco~1'] });
    expect(data(await arena.profile()).profile.squad[4]).toBe('base-fa-danoco~1');
    const forged = (await attackSomeone(arena, club)).result;
    expect(forged.replay.attacker.squad[4]).toBe('base-fa-danoco~1');
    expect(forged.evolutions).toEqual({ active: null, tracks: {} });

    expect(codeOf(await arena.activateEvolution('vitality-zywoo'))).toBe('NOT_ALLOWED');
    expect(codeOf(await arena.activateEvolution('__proto__'))).toBe('NOT_ALLOWED');
    expect(data(await arena.activateEvolution('fa-danoco')).profile.evolutions.active).toBe('fa-danoco');
    let track;
    for (let i = 0; i < 12 && track?.level !== 2; i++) {
      const { result } = await attackSomeone(arena, club);
      track = result.evolutions!.tracks['fa-danoco'];
    }
    expect(track?.level).toBe(2);
    // Agora a conta tem o nível 2, e o servidor corta só o excesso.
    expect(data(await arena.publishDefense(club)).profile.squad[4]).toBe('cria2-fa-danoco~1');
  }, 20_000);

  it('grava em disco, volta igual ao reiniciar e nunca guarda o segredo', async (t) => {
    const dataDir = tempDir(t);
    const first = await boot(t, { dataDir, saveDelayMs: 5 });
    const { arena, club, credentials, id } = await join2(first.url, 5);
    await attackSomeone(arena, club);
    const before = data(await arena.profile()).profile;
    expect((await first.health()).storage).toBe('DISCO');
    await first.close();
    const files = readdirSync(dataDir);
    expect(files).toEqual([`arena-${id[0]}.json`]);
    const text = readFileSync(join(dataDir, files[0]), 'utf8');
    expect(text).toContain(id);
    expect(text).not.toContain(credentials.secret);

    // Um arquivo estragado e uma conta impossível não derrubam as outras.
    const broken = id[0] === 'a' ? 'b' : 'a';
    writeFileSync(join(dataDir, `arena-${broken}.json`), '{"version":1,"acc');
    const stored = JSON.parse(text) as { version: number; accounts: object[] };
    writeFileSync(join(dataDir, files[0]), JSON.stringify({ ...stored, accounts: [...stored.accounts, { id: 'x' }, null, { ...stored.accounts[0], id: `${id[0]}${'0'.repeat(15)}`, squad: ['x'] }] }));
    const second = await boot(t, { dataDir });
    expect(second.stats().accounts).toBe(1);
    expect(readdirSync(dataDir).some((f) => f.startsWith(`arena-${broken}.json.corrompido-`))).toBe(true);
    const back = createUtArenaClient({ url: second.url, credentials });
    expect(data(await back.profile()).profile).toEqual(before);
    expect(codeOf(await createUtArenaClient({ url: second.url, credentials: { ...credentials, secret: 'outro' } }).profile())).toBe('BAD_ACCOUNT');
  }, 20_000);

  it('conta parada sai sozinha: 7 dias sem jogar, 90 para quem já jogou', async (t) => {
    let now = Date.UTC(2026, 11, 22);
    const { url, stats } = await boot(t, { now: () => now, gcMs: 10 });
    const played = await join2(url, 1);
    await join2(url, 2);
    await attackSomeone(played.arena, played.club, (o) => o.isCommunity);
    now += 8 * 86_400_000;
    await until(() => stats().accounts === 1, 'conta sem uso sair');
    expect(codeOf(await played.arena.profile())).toBe('OK');
    now += 91 * 86_400_000;
    await until(() => stats().accounts === 0, 'conta inativa sair');
  }, 20_000);

  it('sem servidor, responde OFFLINE em vez de lançar', async (t) => {
    const { url, close } = await boot(t);
    await close();
    expect(codeOf(await createUtArenaClient({ url, retries: 1, retryDelayMs: 1 }).opponents())).toBe('OFFLINE');
  }, 20_000);
});

describe.concurrent('Major de Fim de Semana', () => {
  it('só abre no fim de semana, e a campanha termina em 3 vitórias ou 3 derrotas', async (t) => {
    // Quarta-feira.
    let now = Date.UTC(2026, 11, 23, 12);
    const { url } = await boot(t, { now: () => now });
    const { arena, club } = await join2(url, 6, { squad: ASTRALIS });
    const other = await join2(url, 7);
    expect(codeOf(await arena.playSwiss(club))).toBe('SWISS_CLOSED');
    // Sexta, 13h em Brasília.
    now = Date.UTC(2026, 11, 25, 16);
    expect(data(await arena.swiss())).toMatchObject({ window: { week: '2026-12-25', open: true }, run: null });
    let { run } = data(await arena.playSwiss(club)).result;
    // O outro clube também está 1-0 ou 0-1: se a campanha bater, os dois podem se cruzar.
    await other.arena.playSwiss(other.club);
    while (run.status === 'ATIVO') ({ run } = data(await arena.playSwiss(club)).result);
    expect(Math.max(run.wins, run.losses)).toBe(3);
    expect(run.rounds).toHaveLength(run.wins + run.losses);
    expect(new Set(run.rounds.map((r) => r.opponentId)).size).toBe(run.rounds.length);
    expect(run.rounds[0].record).toBe('0-0');
    expect(codeOf(await arena.playSwiss(club))).toBe('SWISS_OVER');
    const { profile } = data(await arena.profile());
    expect(profile.frame).toBe(run.status === 'CLASSIFICADO' ? 'MAJOR_SUICO' : null);
    // Na terça a campanha ainda aparece; na sexta seguinte começa outra.
    now = Date.UTC(2026, 11, 29, 12);
    expect(data(await arena.swiss())).toMatchObject({ window: { open: false }, run: { week: '2026-12-25' } });
    now = Date.UTC(2027, 0, 1, 16);
    expect(data(await arena.swiss()).run).toBeNull();
    expect(data(await arena.playSwiss(club)).result.run.rounds).toHaveLength(1);
  }, 20_000);
});

describe.concurrent('delta', () => {
  type State = Extract<ServerMessage, { type: 'MATCH_STATE' }>;
  /** Refaz a partida como o cliente faz, exigindo que toda base encaixe. */
  function rebuild(log: ServerMessage[]): State {
    let state: State | null = null;
    for (const m of log) {
      if (m.type === 'MATCH_STATE') state = m;
      if (m.type === 'DELTA') {
        expect(m.base).toBe(state?.seq);
        state = { ...applyPatch(state!, m.patch), seq: m.seq };
      }
    }
    return state!;
  }

  it('remonta exatamente o estado inteiro, com uma fração dos bytes', async (t) => {
    const { url, wire } = await boot(t, { simSpeed: 60, freezeMs: 60 });
    const [a, b] = [await wire(), await wire()];
    let [bytes, deltas] = [0, 0];
    a.socket.addEventListener('message', (e) => {
      if (!String(e.data).startsWith('{"type":"DELTA"')) return;
      bytes += String(e.data).length;
      deltas++;
    });
    a.send({ type: 'CREATE_ROOM', club: clubOf(1), delta: true });
    const { roomCode, token, reconnectToken } = await a.next('ROOM_CREATED');
    expect(reconnectToken).toBe(token);
    b.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2) });
    await until(() => deltas > 200, 'chegarem 200 deltas');
    // O pedido de estado inteiro responde com o mesmo que os deltas já tinham montado.
    const known = a.log.length;
    a.send({ type: 'RESYNC' });
    const full = await a.next('MATCH_STATE', () => true, known);
    const upTo = a.log.indexOf(full);
    const before = rebuild(a.log.slice(0, upTo));
    // Entre um envio e outro só o relógio anda.
    expect({ ...before, seq: 0, secondsLeft: 0 }).toEqual({ ...full, seq: 0, secondsLeft: 0 });
    expect(a.log.filter((m) => m.type === 'MATCH_STATE')).toHaveLength(2);
    expect(b.log.some((m) => m.type === 'DELTA')).toBe(false);
    expect(bytes / deltas).toBeLessThan(JSON.stringify(full).length * 0.25);

    // Os dois veem a mesma partida no mesmo instante, um por delta e outro inteira.
    const mine = rebuild(a.log);
    const theirs = await b.next('MATCH_STATE', (m) => m.seq === mine.seq);
    const units = (list: State['match']['units']) => list.map((u) => [u.id, u.hp, u.alive, u.money, u.kills]);
    expect(units(mine.match.units.slice(0, 5))).toEqual(units(theirs.match.units.slice(5)));
    expect(mine.match.roundClockSec).toBeCloseTo(theirs.match.roundClockSec, 2);

    // Quem volta recebe uma base nova.
    a.socket.close();
    const back = new Wire(url);
    await back.open();
    back.send({ type: 'REJOIN', roomCode, reconnectToken: token, delta: true });
    await back.next('DELTA');
    expect(back.log.findIndex((m) => m.type === 'MATCH_STATE')).toBeLessThan(back.log.findIndex((m) => m.type === 'DELTA'));
    rebuild(back.log);
  }, 20_000);
});

describe.concurrent('salas e fila', () => {
  it('no celular: quem cria a sala cai, o amigo entra, e a chave traz de volta', async (t) => {
    const { wire, stats } = await boot(t, { freezeMs: 5000, reconnectGraceMs: 3000 });
    const [host, friend] = [await wire(), await wire()];
    host.send({ type: 'CREATE_ROOM', club: clubOf(1) });
    const { roomCode, token } = await host.next('ROOM_CREATED');
    host.socket.close();
    await until(() => stats().clients === 1, 'queda');
    expect(stats().rooms).toBe(1);
    const again = await wire();
    again.send({ type: 'REJOIN', roomCode, reconnectToken: token });
    expect(await again.next('ROOM_CREATED')).toMatchObject({ roomCode, token });
    again.socket.close();
    await until(() => stats().clients === 1, 'segunda queda');
    friend.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2) });
    await friend.next('ROOM_JOINED');
    expect((await friend.next('OPPONENT_DISCONNECTED')).graceSeconds).toBe(3);
    const back = await wire();
    back.send({ type: 'REJOIN', roomCode, reconnectToken: token });
    await Promise.all([back.next('ROOM_JOINED'), friend.next('OPPONENT_RECONNECTED'), back.next('FREEZE_START')]);
  }, 20_000);

  it('sala esquecida fecha, e quem perdeu a conexão ainda vê a derrota', async (t) => {
    const { wire, stats } = await boot(t, { reconnectGraceMs: 80, freezeMs: 5000 });
    const alone = await wire();
    alone.send({ type: 'CREATE_ROOM', club: clubOf(1) });
    await alone.next('ROOM_CREATED');
    alone.socket.close();
    await until(() => stats().rooms === 0, 'sala sem dono fechar');

    const [a, b] = [await wire(), await wire()];
    a.send({ type: 'CREATE_ROOM', club: clubOf(1) });
    const { roomCode, token } = await a.next('ROOM_CREATED');
    b.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2) });
    await b.next('FREEZE_START');
    a.socket.close();
    expect((await b.next('MATCH_END')).result).toMatchObject({ won: true, forfeit: true });
    b.socket.close();
    await until(() => stats().clients === 0, 'os dois fora');
    const late = await wire();
    late.send({ type: 'REJOIN', roomCode, reconnectToken: token });
    expect((await late.next('MATCH_END')).result).toMatchObject({ won: false, forfeit: true });
    late.socket.close();
    await until(() => stats().rooms === 0, 'sala entregue fechar');
  }, 20_000);

  it('limpa conexão ociosa, sala sem amigo e quem parou de responder', async (t) => {
    const { url, wire, stats } = await boot(t, { idleClientMs: 60, gcMs: 20, lobbyTtlMs: 150, heartbeatMs: 60 });
    const idle = await wire();
    const waiting = await wire();
    waiting.send({ type: 'CREATE_ROOM', club: clubOf(1) });
    // Conexão morta: recebe o ping e nunca responde.
    const dead = new NodeSocket(url, { autoPong: false });
    dead.on('error', () => {});
    const deadClosed = new Promise((resolve) => { dead.on('close', resolve); });
    await new Promise((resolve) => { dead.on('open', resolve); });
    dead.send(JSON.stringify({ type: 'CREATE_ROOM', club: clubOf(2) }));
    await until(() => idle.socket.readyState === 3, 'ocioso sair');
    await waiting.next('ROOM_CLOSED');
    await deadClosed;
    await until(() => stats().rooms === 0 && stats().clients === 0, 'tudo limpo');
  }, 20_000);

  it('oferece a Arena a quem espera, e entrega adversários quando a fila acaba', async (t) => {
    const { wire } = await boot(t, { arenaOfferMs: 60, queueTimeoutMs: 250 });
    const w = await wire();
    w.send({ type: 'JOIN_QUEUE', club: clubOf(1) });
    const { opponents } = await w.next('ARENA_OFFER');
    expect(opponents).toHaveLength(6);
    expect(opponents.every((o) => o.isCommunity)).toBe(true);
    expect((await w.next('QUEUE_TIMEOUT')).arena).toEqual(opponents);
    expect(w.log.filter((m) => m.type === 'ARENA_OFFER')).toHaveLength(1);
  }, 20_000);

  it('fila com conta vale o ELO do servidor, uma vez por dupla', async (t) => {
    const { url, wire } = await boot(t, { messageBurst: 200 });
    const [a, b] = [await join2(url, 1), await join2(url, 2)];
    const [wa, twin, wb] = [await wire(), await wire(), await wire()];
    const enter = (w: Wire, who: typeof a) => w.send({ type: 'JOIN_QUEUE', club: { ...who.club, elo: 3999 }, account: who.credentials });
    wa.send({ type: 'JOIN_QUEUE', club: a.club, account: { ...a.credentials, secret: 'errado' } });
    await wa.next('ERROR', (m) => m.code === 'BAD_ACCOUNT');
    enter(wa, a);
    enter(twin, a);
    await twin.next('QUEUED');
    await sleep(80);
    // Duas abas da mesma conta não se enfrentam.
    expect(wa.log.some((m) => m.type === 'ROOM_JOINED')).toBe(false);
    twin.send({ type: 'LEAVE_QUEUE' });
    await twin.next('QUEUE_LEFT');
    enter(wb, b);
    expect((await wb.next('ROOM_JOINED')).opponent.elo).toBe(1000);
    const [ra, rb] = (await Promise.all([wa.next('MATCH_END'), wb.next('MATCH_END')])).map((m) => m.result);
    expect(ra.account).toMatchObject({ elo: 1000 + ra.eloDelta, ranked: true });
    expect(rb.account).toMatchObject({ elo: 1000 + rb.eloDelta, ranked: true });
    expect(data(await a.arena.profile()).profile).toMatchObject({ elo: ra.account!.elo, rivals: { wins: Number(ra.won), losses: Number(!ra.won) } });

    const [wa2, wb2] = [await wire(), await wire()];
    enter(wa2, a);
    enter(wb2, b);
    const rematch = (await wa2.next('MATCH_END')).result;
    expect(rematch.account).toMatchObject({ elo: ra.account!.elo, ranked: false });
  }, 20_000);
});

describe.concurrent('abuso', () => {
  it('avisa uma vez, ignora a enxurrada e derruba quem insiste', async (t) => {
    const { wire } = await boot(t, { messageBurst: 10, messageRefillMs: 60_000 });
    const w = await wire();
    for (let i = 0; i < 60; i++) w.send({ type: 'PING' });
    await w.next('ERROR', (m) => m.code === 'RATE_LIMIT');
    await sleep(30);
    expect(w.log.map((m) => m.type)).toEqual([...Array<string>(10).fill('PONG'), 'ERROR']);
    expect(w.socket.readyState).toBe(1);
    for (let i = 0; i < 60; i++) w.send({ type: 'PING' });
    await until(() => w.socket.readyState === 3, 'ser derrubado');
  }, 20_000);

  it('limita conexões por IP e corta mensagem gigante', async (t) => {
    const { url, wire, stats } = await boot(t, { maxClientsPerIp: 2 });
    const [a, b] = [await wire(), await wire()];
    await expect(new Wire(url).open()).rejects.toThrow('sem conexão');
    b.socket.close();
    await until(() => stats().clients === 1, 'vaga abrir');
    await wire();
    a.socket.send('x'.repeat(5000));
    await until(() => a.socket.readyState === 3, 'mensagem gigante cair');
  }, 20_000);

  it('a forma de jogar vale no PvP e só aparece para o rival no round seguinte', async (t) => {
    const { wire } = await boot(t, { freezeMs: 400 });
    const [a, b] = [await wire(), await wire()];
    a.send({ type: 'CREATE_ROOM', club: clubOf(1) });
    const { roomCode } = await a.next('ROOM_CREATED');
    b.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2) });
    const [first] = await Promise.all([a.next('FREEZE_START'), b.next('FREEZE_START')]);
    expect(first.rivalStyle).toBeNull();
    a.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', planId: null, style: 'INVENTADO' });
    expect((await a.next('ERROR')).code).toBe('BAD_MESSAGE');
    a.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', planId: null, style: 'AGRESSIVO' });
    expect(await a.next('FREEZE_ACK')).toMatchObject({ style: 'AGRESSIVO' });
    expect(await b.next('OPPONENT_READY')).toEqual({ type: 'OPPONENT_READY', round: 1 });
    // Cliente antigo, sem estilo: joga o padrão.
    b.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', planId: null });
    const second = (m: { round: number }) => m.round === 2;
    expect((await b.next('FREEZE_START', second)).rivalStyle).toBe('AGRESSIVO');
    expect((await a.next('FREEZE_START', second)).rivalStyle).toBe('PADRAO');
  }, 20_000);

  it('comando fora de hora ou inventado é recusado sem mexer na partida', async (t) => {
    const { wire } = await boot(t, { vetoTurnMs: 5000, freezeMs: 5000 });
    const [a, b] = [await wire(), await wire()];
    a.send({ type: 'VETO_BAN', mapId: 'de_dust2' });
    await a.next('ERROR', (m) => m.code === 'NOT_ALLOWED');
    a.send({ type: 'CREATE_ROOM', club: clubOf(1) });
    const { roomCode } = await a.next('ROOM_CREATED');
    a.send({ type: 'VETO_BAN', mapId: 'de_dust2' });
    b.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2) });
    const [va, vb] = [await a.next('VETO_STATE'), await b.next('VETO_STATE')];
    const turn = va.yourTurn ? a : b;
    expect(va.yourTurn).toBe(!vb.yourTurn);
    for (const [message, code] of [
      [{ type: 'VETO_BAN', mapId: 'de_cache' }, 'NOT_ALLOWED'], [{ type: 'VETO_BAN', mapId: { a: 1 } }, 'NOT_ALLOWED'],
      [{ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL' }, 'NOT_ALLOWED'], [{ type: 'QUICK_CALL', call: 'WALLHACK' }, 'BAD_MESSAGE'],
      [{ type: 'QUICK_CALL', call: 'SAVE' }, 'NOT_ALLOWED'], [{ type: 'REQUEST_TIMEOUT' }, 'NOT_ALLOWED'],
      [{ type: 'RESUME_TIMEOUT' }, 'NOT_ALLOWED'], [{ type: 'MATCH_END', result: { won: true } }, 'BAD_MESSAGE'],
    ] as const) {
      const from = turn.log.length;
      turn.send(message);
      expect((await turn.next('ERROR', () => true, from)).code).toBe(code);
    }
    expect(turn.log.filter((m) => m.type === 'VETO_STATE')).toHaveLength(1);
    turn.send({ type: 'VETO_BAN', mapId: va.veto.available[0] });
    expect((await turn.next('VETO_STATE', (m) => m.veto.steps.length === 1)).yourTurn).toBe(false);
  }, 20_000);
});

describe.concurrent('cliente do navegador', () => {
  const browser = (url: string, seed: number, callbacks: OnlineCallbacks, extra: Partial<OnlineClientOptions> = {}) => createUtOnlineClient({
    url, club: clubOf(seed), callbacks, fallbackBattles: () => [], reconnectDelayMs: 10, ...extra,
  });

  it('entrega a partida inteira a partir dos deltas, até o fim', async (t) => {
    const { url } = await boot(t);
    const seen: Extract<ServerMessage, { type: 'MATCH_STATE' }>[] = [];
    const won = await new Promise<boolean>((resolve) => {
      const guest = browser(url, 2, {});
      const host = browser(url, 1, {
        onRoomCreated: (code) => guest.joinRoom(code), onMatchState: (s) => seen.push(s as (typeof seen)[number]), onMatchEnd: (r) => resolve(r.won),
      });
      host.createRoom();
    });
    const last = seen.at(-1)!;
    expect(last).toMatchObject({ phase: 'FINISHED', match: { finished: true, winner: won ? 'USER' : 'OPPONENT' } });
    expect(last.match.units).toHaveLength(10);
    expect(new Set(seen.map((s) => s.seq)).size).toBe(seen.length);
  }, 20_000);

  it('na fila, a queda volta para a fila; sem servidor, sobram os clubes da casa', async (t) => {
    const { url, close } = await boot(t, { arenaOfferMs: 30 });
    const statuses: string[] = [];
    // Um porteiro no meio, para derrubar a conexão sem o cliente pedir.
    const gate = new WebSocketServer({ port: 0 });
    t.onTestFinished(() => { gate.close(); });
    let visits = 0;
    gate.on('connection', (socket) => {
      visits++;
      const inner = new NodeSocket(url);
      socket.on('message', (raw) => {
        const pass = () => inner.send(raw.toString());
        if (inner.readyState === 1) pass();
        else inner.once('open', pass);
      });
      inner.on('message', (raw) => {
        socket.send(raw.toString());
        if (visits === 1) socket.terminate();
      });
      inner.on('error', () => {});
      inner.on('close', () => socket.terminate());
      socket.on('close', () => inner.terminate());
    });
    const { port } = gate.address() as { port: number };
    const fallback = await new Promise<{ reason: string; arena: ArenaOpponent[] }>((resolve) => {
      browser(`ws://localhost:${port}`, 1, {
        onStatus: (s) => statuses.push(s), onArenaOffer: () => void close(), onFallback: resolve,
      }).joinQueue();
    });
    expect(statuses.slice(0, 5)).toEqual(['CONNECTING', 'QUEUED', 'RECONNECTING', 'QUEUED', 'RECONNECTING']);
    expect(fallback.reason).toBe('CONNECTION_LOST');
    expect(fallback.arena).toHaveLength(6);
  }, 20_000);

  it('percebe servidor mudo e pede o estado inteiro quando um delta não encaixa', async (t) => {
    const mute = new WebSocketServer({ port: 0 });
    t.onTestFinished(() => { mute.close(); });
    const heard: string[] = [];
    let connections = 0;
    mute.on('connection', (socket) => {
      connections++;
      socket.on('message', (raw) => heard.push((JSON.parse(raw.toString()) as { type: string }).type));
      if (connections > 1) return;
      socket.send(JSON.stringify({ type: 'ROOM_CREATED', roomCode: 'ABCDEF', token: 't' }));
      for (const seq of [8, 9]) socket.send(JSON.stringify({ type: 'DELTA', seq, base: seq - 1, patch: { s: { phase: 'LIVE' } } }));
    });
    const { port } = mute.address() as { port: number };
    const states: unknown[] = [];
    const client = browser(`ws://localhost:${port}`, 1, { onMatchState: (s) => states.push(s) }, { pingMs: 20, silenceMs: 60 });
    t.onTestFinished(() => client.disconnect());
    client.createRoom();
    await until(() => heard.includes('REJOIN'), 'reconectar sozinho');
    expect(heard.filter((t) => t === 'RESYNC')).toHaveLength(1);
    expect(heard).toContain('PING');
    expect(states).toEqual([]);
  }, 20_000);
});
