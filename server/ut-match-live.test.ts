// A partida ao vivo contra gente: o que cada lado recebe, o que a chamada faz e o que sobra quando alguém cai.
import { describe, expect, it, vi } from 'vitest';
import type { TestContext } from 'vitest';
import { MAP_TACTICAL_PLANS } from '../src/v3/data/maps.ts';
import { getPlanSite } from '../src/v3/engine/liveMatch.ts';
import { applyPatch } from '../src/v3/engine/ut/delta.ts';
import { TapeReader } from '../src/v3/engine/ut/tape.ts';
import { createUtOnlineClient } from '../src/v3/engine/ut/onlineClient.ts';
import type { FallbackReason, OnlineCallbacks, OnlineStatus } from '../src/v3/engine/ut/onlineClient.ts';
import { PROTOCOL } from '../src/v3/engine/ut/protocol.ts';
import type { OnlineMatchResult, ServerMessage } from '../src/v3/engine/ut/protocol.ts';
import { READ_BONUS } from '../src/v3/engine/ut/pvp.ts';
import type { MapId } from '../src/v3/types.ts';
import type { UtServerOptions } from './ut-match-server.mjs';
import { arrives, boot, clubOf, freeze, LIMIT, pass, settle, until, Wire } from './wire.testkit.ts';

/** Todos os testes daqui jogam neste mapa: o servidor o abre uma vez só. */
const MAP: MapId = 'de_mirage';
const planOn = (site: 'A' | 'B') => MAP_TACTICAL_PLANS[MAP].find((p) => getPlanSite(p) === site)!;
type State = Extract<ServerMessage, { type: 'MATCH_STATE' }>;

/** Dois clientes crus no mesmo mapa, com o veto feito. tr é quem ataca primeiro. */
async function duel(t: TestContext, options: UtServerOptions = {}, delta = false) {
  const server = await boot(t, { vetoTurnMs: 5000, ...options });
  const [a, b] = [await server.wire(), await server.wire()];
  for (const w of [a, b]) {
    w.socket.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data)) as ServerMessage;
      if (m.type === 'VETO_STATE' && m.yourTurn) w.send({ type: 'VETO_BAN', mapId: m.veto.available.find((id) => id !== MAP)! });
    });
  }
  a.send({ type: 'CREATE_ROOM', club: clubOf(1), delta });
  const { roomCode, token, reconnectToken } = await a.next('ROOM_CREATED');
  expect(reconnectToken).toBe(token);
  b.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2), delta });
  const first = await a.next('FREEZE_START');
  await b.next('FREEZE_START');
  expect(first.mapId).toBe(MAP);
  const [tr, ct] = first.side === 'TR' ? [a, b] : [b, a];
  return { ...server, a, b, tr, ct, roomCode, token };
}
const live = (w: Wire, test: (m: State) => boolean = () => true, from = 0) => w.next('MATCH_STATE', (m) => m.phase === 'LIVE' && test(m), from);
/** O que cada um recebeu do round, na ordem. */
const tapes = (w: Wire) => w.log.flatMap((m) => ((m.type === 'MATCH_STATE' || m.type === 'DELTA') && m.tape ? [m.tape] : []));
/** Refaz um round como o cliente faz, exigindo que todo pacote emende. */
function replay(w: Wire, round: number): TapeReader {
  const { match } = w.log.find((m): m is State => m.type === 'MATCH_STATE' && m.match.round === round)!;
  const reader = new TapeReader();
  for (const p of tapes(w).filter((q) => q.round === round)) expect(reader.read(p, match.units.map((u) => u.side), match.units.map((u) => u.weapon))).toBe(true);
  return reader;
}

/** Dois jogadores no cliente do navegador, da sala ao veto, e o que a tela de cada um recebeu. */
function browsers(url: string) {
  const players = [1, 2].map((seed) => {
    const seen = { states: [] as State[], statuses: [] as OnlineStatus[], lost: [] as FallbackReason[], result: undefined as OnlineMatchResult | undefined };
    const callbacks: OnlineCallbacks = {
      onStatus: (s) => seen.statuses.push(s),
      onVeto: (v) => { if (v.yourTurn) client.banMap(v.veto.available.find((id) => id !== MAP)!); },
      onRoomCreated: (code) => players[1].client.joinRoom(code),
      onMatchState: (s) => seen.states.push(s as State),
      onMatchEnd: (r) => { seen.result = r; },
      onFallback: ({ reason }) => seen.lost.push(reason),
    };
    const client = createUtOnlineClient({ url, club: clubOf(seed), callbacks, fallbackBattles: () => [], reconnectDelayMs: 10, connectTimeoutMs: LIMIT });
    return Object.assign(seen, { client });
  });
  players[0].client.createRoom();
  return players;
}

describe('delta', () => {
  /** Refaz a partida como o cliente faz, exigindo que toda base encaixe. */
  function rebuild(log: ServerMessage[]): State {
    let state: State | null = null;
    for (const m of log) {
      if (m.type === 'MATCH_STATE') state = m;
      if (m.type === 'DELTA') {
        expect(m.base).toBe(state?.seq);
        state = { ...(m.patch ? applyPatch(state!, m.patch) : state!), seq: m.seq };
      }
    }
    return state!;
  }

  it('remonta exatamente o estado inteiro, com uma fração dos bytes', async (t) => {
    const { wire, drop } = await boot(t, { simSpeed: 60, freezeMs: 60 });
    const [a, b] = [await wire(), await wire()];
    let [bytes, deltas] = [0, 0];
    a.socket.addEventListener('message', (e) => {
      if (!String(e.data).startsWith('{"type":"DELTA"')) return;
      bytes += String(e.data).length;
      deltas++;
    });
    a.send({ type: 'CREATE_ROOM', club: clubOf(1), delta: true });
    const { roomCode, token } = await a.next('ROOM_CREATED');
    b.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2) });
    await until(() => deltas > 200, 'chegarem 200 deltas');
    // O pedido de estado inteiro responde com o mesmo que os deltas já tinham montado.
    const known = a.log.length;
    a.send({ type: 'RESYNC' });
    const full = await a.next('MATCH_STATE', () => true, known);
    const upTo = a.log.indexOf(full);
    const before = rebuild(a.log.slice(0, upTo));
    // Entre um envio e outro só o relógio anda. O registro do round tem a própria emenda, em ut/tape.test.ts.
    const still = { seq: 0, secondsLeft: 0, tape: undefined };
    expect({ ...before, ...still }).toEqual({ ...full, ...still });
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
    await drop(a);
    const back = await wire();
    back.send({ type: 'REJOIN', roomCode, reconnectToken: token, delta: true });
    await back.next('DELTA');
    expect(back.log.findIndex((m) => m.type === 'MATCH_STATE')).toBeLessThan(back.log.findIndex((m) => m.type === 'DELTA'));
    rebuild(back.log);
  }, LIMIT);
});

describe('versão da conversa', () => {
  it('cliente velho e cliente novo demais são avisados, e nenhum entra numa partida muda', async (t) => {
    const { wire, tr, roomCode, token } = await duel(t, { freezeMs: 60_000 });
    const old = await wire();
    // Quem é de antes da versão não manda o campo.
    old.send({ type: 'CREATE_ROOM', club: clubOf(3), protocol: undefined });
    expect(await old.next('ERROR')).toMatchObject({ code: 'OUTDATED', message: expect.stringMatching(/Recarregue a página/) as string });
    old.send({ type: 'JOIN_QUEUE', club: clubOf(3), protocol: PROTOCOL + 1 });
    expect((await old.next('ERROR', () => true, 1)).message).toMatch(/atualizando/);
    // Página aberta antes da troca tentando voltar: a cadeira continua dela, e a sala que não existe diz que não existe.
    old.send({ type: 'REJOIN', roomCode, reconnectToken: token, protocol: 1 });
    expect((await old.next('ERROR', () => true, 2)).code).toBe('OUTDATED');
    old.send({ type: 'REJOIN', roomCode: 'ZZZZZZ', reconnectToken: token, protocol: 1 });
    expect((await old.next('ERROR', () => true, 3)).code).toBe('ROOM_NOT_FOUND');
    expect(tr.socket.readyState).toBe(1);
    const fresh = await wire();
    fresh.send({ type: 'CREATE_ROOM', club: clubOf(3) });
    expect((await fresh.next('ROOM_CREATED')).protocol).toBe(PROTOCOL);
  }, LIMIT);
});

describe('a partida ao vivo', () => {
  it('a chamada vale como na carreira: escolhe o bomb, espera dez segundos, e o rival não fica sabendo', async (t) => {
    const { tr, ct } = await duel(t, { simSpeed: 30, freezeMs: 60 });
    await live(ct, (m) => m.match.roundElapsedSec > 0);
    ct.send({ type: 'QUICK_CALL', call: 'ROTACIONAR', wanted: 'C' });
    expect((await ct.next('ERROR')).code).toBe('BAD_MESSAGE');
    ct.send({ type: 'QUICK_CALL', call: 'ROTACIONAR', wanted: 'B' });
    expect(await ct.next('QUICK_CALL_ACK')).toEqual({ type: 'QUICK_CALL_ACK', call: 'ROTACIONAR', round: 1, site: 'B' });
    // O livro da carreira não vale contra gente.
    for (const call of ['CRUZADO', 'ROTACAO_CEDO', 'EXECUTAR']) {
      const from = ct.log.length;
      ct.send({ type: 'QUICK_CALL', call, wanted: 'A' });
      expect((await ct.next('ERROR', () => true, from)).code).toBe('BAD_MESSAGE');
    }
    const called = await live(ct, (m) => !!m.match.calls?.length);
    expect(called.match.calls![0]).toMatchObject({ side: 'CT', call: 'ROTACIONAR', site: 'B', won: null });
    expect(called.match.calls![0].orders.length).toBeGreaterThan(0);
    // O time ainda cumpre a primeira. Salvar pode a qualquer hora, uma vez.
    ct.send({ type: 'QUICK_CALL', call: 'FAKE' });
    expect((await ct.next('ERROR', (m) => m.code === 'NOT_ALLOWED')).message).toMatch(/última chamada/);
    ct.send({ type: 'QUICK_CALL', call: 'SAVE' });
    await ct.next('QUICK_CALL_ACK', (m) => m.call === 'SAVE');
    const seen = ct.log.length;
    ct.send({ type: 'QUICK_CALL', call: 'SAVE' });
    await ct.next('ERROR', () => true, seen);
    // Só no fim do round quem chamou descobre no que deu, e do outro lado a chamada nunca aparece.
    const over = await live(ct, (m) => m.match.roundPhase === 'ended');
    expect(over.match.calls!.map((c) => c.won)).toEqual([expect.any(Boolean), expect.any(Boolean)]);
    await tr.next('FREEZE_START', (m) => m.round === 2);
    const told = tr.log.flatMap((m) => (m.type === 'MATCH_STATE' ? m.match.calls ?? [] : []));
    expect(told).toEqual([]);
    expect(tr.log.some((m) => m.type === 'MATCH_STATE' && m.match.liveComms.some((c) => c.speaker === 'IGL'))).toBe(false);
  }, LIMIT);

  it('o round decidido ainda roda um pouco, e no freeze cada um lê quanto valeu o que escolheu', async (t) => {
    const { tr, ct } = await duel(t, { simSpeed: 40, freezeMs: 250 });
    const plan = planOn('A');
    tr.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', planId: plan.id, style: 'AGRESSIVO' });
    ct.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', planId: plan.id, style: 'PADRAO' });
    const [mine, theirs] = await Promise.all([tr, ct].map((w) => w.next('FREEZE_START', (m) => m.round === 2)));
    // O CT preparou o mesmo bomb: leu a jogada.
    expect(mine.duel).toMatchObject({ round: 1, plan: { you: plan.id, opponent: plan.id, pp: -READ_BONUS }, style: { you: 'AGRESSIVO', opponent: 'PADRAO' } });
    expect(theirs.duel).toMatchObject({ plan: { pp: READ_BONUS }, style: { you: 'PADRAO', opponent: 'AGRESSIVO', pp: 0 - mine.duel!.style.pp } });
    expect(mine.duel!.won).toBe(!theirs.duel!.won);
    expect((await tr.next('FREEZE_START')).duel).toBeNull();

    // A queda e o estouro aparecem: o registro segue depois do fim, nos dois lados até o mesmo quadro.
    for (const w of [tr, ct]) {
      const ended = w.log.findIndex((m) => m.type === 'MATCH_STATE' && m.match.roundPhase === 'ended');
      // O relógio da partida para na decisão; o registro continua.
      expect(replay(w, 1).t - (w.log[ended] as State).match.roundElapsedSec).toBeGreaterThan(1.9);
      expect(w.log.findIndex((m) => m.type === 'FREEZE_START' && m.round === 2)).toBeGreaterThan(ended);
    }
    expect(replay(tr, 1).t).toBe(replay(ct, 1).t);
  }, LIMIT);

  it('nada do que chega conta o que é do rival', async (t) => {
    const { tr, ct } = await duel(t, { simSpeed: 60, freezeMs: 60 });
    const plan = planOn('B');
    tr.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', planId: plan.id });
    ct.send({ type: 'FREEZE_DECISION', round: 1, buyType: 'FULL', planId: null });
    await tr.next('FREEZE_START', (m) => m.round === 2);
    const upTo = ct.log.findIndex((m) => m.type === 'FREEZE_START' && m.round === 2);
    expect(JSON.stringify(ct.log.slice(0, upTo))).not.toContain(plan.id);
    for (const w of [tr, ct]) {
      const states = w.log.filter((m): m is State => m.type === 'MATCH_STATE');
      expect(states.length).toBeGreaterThan(20);
      for (const { match } of states) {
        expect(match).toMatchObject({ rngState: 0, replayBuffer: [], highlights: [] });
        for (const secret of ['sim', 'lagSec', 'openerId', 'firstZone', 'braveAtSec', 'rivalTeamwork']) expect(match).not.toHaveProperty(secret);
        expect(match.units.slice(0, 5).every((u) => u.attributes?.length === 9)).toBe(true);
        for (const u of match.units.slice(5)) {
          expect(u).toMatchObject({ hasC4: false, utilities: [], route: [] });
          for (const secret of ['pos', 'attributes']) expect(u).not.toHaveProperty(secret);
        }
      }
    }
    const blind = ct.log.slice(0, upTo).filter((m): m is State => m.type === 'MATCH_STATE' && m.match.c4State === 'carried' && m.match.roundPhase !== 'ended');
    expect(new Set(blind.map((m) => m.match.targetSite))).toEqual(new Set(['A']));
  }, LIMIT);

  it('quem volta, ou perdeu um envio, recebe o round de onde ele está', async (t) => {
    const { tr, ct, a, wire, drop, roomCode, token } = await duel(t, { simSpeed: 10, freezeMs: 60 }, true);
    await until(() => tapes(a).length > 20, 'o round andar');
    expect(tapes(a).filter((p) => p.from)).toHaveLength(1);
    // Todo pacote emenda no anterior.
    const chain = tapes(a);
    chain.slice(1).forEach((p, i) => expect(p.at).toBeGreaterThan(chain[i].at));
    a.send({ type: 'RESYNC' });
    await until(() => tapes(a).filter((p) => p.from).length === 2, 'o registro recomeçar');
    await drop(a);
    const other = a === tr ? ct : tr;
    await other.next('OPPONENT_DISCONNECTED');
    const back = await wire();
    back.send({ type: 'REJOIN', roomCode, reconnectToken: token, delta: true });
    await until(() => tapes(back).length > 3, 'o round continuar');
    const [again, next] = tapes(back);
    expect(again).toMatchObject({ round: 1, from: expect.any(Number) as number });
    expect(again.at).toBeGreaterThan(chain.at(-1)!.at - 1);
    expect(next.at).toBe(again.at + 1);
    expect(next.from).toBeUndefined();
  }, LIMIT);

  it('quem desiste perde na hora, e quem ficou vê a partida acabar', async (t) => {
    const { tr, ct } = await duel(t, { simSpeed: 10, freezeMs: 60 });
    await live(ct, (m) => m.match.roundElapsedSec > 2);
    tr.send({ type: 'LEAVE' });
    const { result } = await ct.next('MATCH_END');
    expect(result).toMatchObject({ won: true, forfeit: true, mapId: MAP, scoreYou: 0, scoreOpponent: 0 });
    expect(ct.log.filter((m): m is State => m.type === 'MATCH_STATE').at(-1)).toMatchObject({ phase: 'FINISHED', match: { finished: true, winner: 'USER' } });
  }, LIMIT);

  it('o cliente do navegador entrega a partida inteira a partir dos deltas, até o fim', async (t) => {
    const { url } = await boot(t, { vetoTurnMs: 5000 });
    const [host] = browsers(url);
    await until(() => !!host.result, 'a partida acabar');
    const last = host.states.at(-1)!;
    expect(last).toMatchObject({ phase: 'FINISHED', match: { finished: true, winner: host.result!.won ? 'USER' : 'OPPONENT' } });
    expect(last.match.units).toHaveLength(10);
    expect(new Set(host.states.map((s) => s.seq)).size).toBe(host.states.length);
  }, LIMIT);
});

describe('tela que não fica parada sem motivo', () => {
  const gone = (w: Wire) => w.log.flatMap((m) => (m.type === 'OPPONENT_DISCONNECTED' ? [[m.graceSeconds, m.excused]] : []));
  const beats = (w: Wire) => w.log.filter((m) => m.type === 'BEAT').length;

  it('no veto a sala dá sinal a cada segundo, e com o rival fora o prazo dele também', async (t) => {
    const { wire, drop } = await boot(t, { vetoTurnMs: 15_000 });
    const [a, b] = [await wire(), await wire()];
    a.send({ type: 'CREATE_ROOM', club: clubOf(1) });
    const { roomCode } = await a.next('ROOM_CREATED');
    await pass(5000);
    // Esperando o amigo não há partida para vigiar.
    expect(beats(a)).toBe(0);
    b.send({ type: 'JOIN_ROOM', roomCode, club: clubOf(2) });
    await settle();
    await pass(4000);
    expect([beats(a), beats(b)]).toEqual([4, 4]);
    await drop(b);
    await pass(3000);
    expect(gone(a)).toEqual([[45, false], [44, false], [43, false], [42, false]]);
  }, LIMIT);

  it('com o round rolando só os quadros falam: sala que não anda não se finge de viva', async (t) => {
    const { tr } = await duel(t, { simSpeed: 10, freezeMs: 60 });
    await live(tr, (m) => m.match.roundElapsedSec > 0);
    const from = tr.log.length;
    await pass(3000);
    expect(tr.log.slice(from).length).toBeGreaterThan(100);
    expect(beats(tr)).toBe(0);
  }, LIMIT);

  it('os dois caíram e ninguém voltou: a sala fecha sem vencedor', async (t) => {
    const { a, b, wire, drop, stats, roomCode, token } = await duel(t, { freezeMs: 60_000 });
    await drop(a);
    await pass(20_000);
    await drop(b);
    await pass(30_000);
    expect(stats().rooms).toBe(0);
    const late = await wire();
    late.send({ type: 'REJOIN', roomCode, reconnectToken: token });
    expect((await late.next('ERROR')).code).toBe('ROOM_NOT_FOUND');
  }, LIMIT);

  it('o servidor travou: quem caiu por isso tem o prazo inteiro, e se não voltar ninguém perde', async (t) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { a, b, wire, drop, stats, roomCode, token } = await duel(t, { freezeMs: 60_000 });
    // A já tinha gasto parte do prazo numa queda dele.
    await drop(a);
    await pass(20_000);
    const again = await wire();
    again.send({ type: 'REJOIN', roomCode, reconnectToken: token });
    await again.next('ROOM_JOINED');
    freeze(20_000);
    await drop(again);
    await settle();
    expect(gone(b).at(-1)).toEqual([45, true]);
    await pass(10);
    expect(warn.mock.calls[0][0]).toMatch(/^\[ut-server\] 20\d{3} ms sem rodar, \d+ ms de processador$/);
    await pass(44_000);
    expect(stats().rooms).toBe(1);
    await pass(1000);
    expect(b.log.at(-1)).toEqual({ type: 'ROOM_CLOSED' });
    expect(b.log.some((m) => m.type === 'MATCH_END')).toBe(false);
  }, LIMIT);

  it('voltando do travamento, o servidor não derruba quem respondeu enquanto ele estava parado', async (t) => {
    const { wire, stats } = await boot(t, { heartbeatMs: 15_000 });
    const w = await wire();
    vi.advanceTimersByTime(15_000);
    freeze(10_000);
    vi.advanceTimersByTime(15_000);
    await settle();
    expect(w.socket.readyState).toBe(1);
    // Sem travamento, duas perguntas sem resposta no meio são conexão morta.
    vi.advanceTimersByTime(30_000);
    await arrives(() => stats().clients === 0);
  }, LIMIT);

  it('a conexão morreu junto com o fim da partida: quem volta vê o fim e recebe o resultado', async (t) => {
    const { a, b, wire, drop, stats, roomCode, token } = await duel(t, { simSpeed: 10, freezeMs: 60 });
    await live(a, (m) => m.match.roundElapsedSec > 2);
    b.send({ type: 'LEAVE' });
    const { result } = await a.next('MATCH_END');
    // O servidor mandou, e nada prova que a tela leu.
    await drop(a);
    const back = await wire();
    back.send({ type: 'REJOIN', roomCode, reconnectToken: token, delta: true });
    expect((await back.next('MATCH_END')).result).toEqual(result);
    expect(back.log.map((m) => m.type)).toEqual(['ROOM_JOINED', 'MATCH_STATE', 'MATCH_END']);
    expect(back.log[1]).toMatchObject({ phase: 'FINISHED', match: { finished: true, winner: 'USER', round: 1 }, tape: { round: 1 } });
    back.send({ type: 'LEAVE' });
    await settle();
    expect(stats().rooms).toBe(0);
  }, LIMIT);

  it('o servidor engasgou no último round: as duas telas voltam e recebem o mesmo resultado', async (t) => {
    const { url, stats } = await boot(t, { vetoTurnMs: 5000 });
    let score = 0;
    const Socket = WebSocket;
    // O placar sai da rede: a tela mostra tudo com um pouco de atraso.
    vi.stubGlobal('WebSocket', class extends Socket {
      constructor(to: string) {
        super(to);
        this.addEventListener('message', (e) => {
          const m = JSON.parse(String(e.data)) as ServerMessage;
          if (m.type === 'FREEZE_START') score = Math.max(m.scoreYou, m.scoreOpponent);
        });
      }
    });
    const players = browsers(url);
    await until(() => score === 12, 'o último round');
    // O servidor joga até o fim de uma vez, sem ler a rede. Seis segundos depois as duas telas já largaram a conexão.
    vi.advanceTimersByTime(8000);
    expect(players.map((p) => p.statuses.at(-1))).toEqual(['RECONNECTING', 'RECONNECTING']);
    await until(() => players.every((p) => p.result || p.lost.length), 'as telas saberem o que houve');
    expect(players.map((p) => p.lost)).toEqual([[], []]);
    const [a, b] = players.map((p) => p.result!);
    expect([a.won, a.scoreYou, a.scoreOpponent]).toEqual([!b.won, b.scoreOpponent, b.scoreYou]);
    expect(Math.max(a.scoreYou, a.scoreOpponent)).toBeGreaterThan(12);
    for (const p of players) expect(p.states.at(-1)).toMatchObject({ phase: 'FINISHED', match: { finished: true, winner: p.result!.won ? 'USER' : 'OPPONENT' } });
    await settle();
    expect(stats().rooms).toBe(0);
  }, LIMIT);

  it('servidor que desliga avisa quem está jogando', async (t) => {
    const { a, b, close } = await duel(t, { freezeMs: 60_000 });
    await close();
    await arrives(() => [a, b].every((w) => w.socket.readyState === 3));
    for (const w of [a, b]) expect(w.log.at(-1)).toEqual({ type: 'ROOM_CLOSED' });
  }, LIMIT);
});
