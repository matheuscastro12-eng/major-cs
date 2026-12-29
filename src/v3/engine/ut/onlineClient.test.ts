// O que o cliente do PvP mostra, e quando: a rede entrega como quer, a tela recebe tudo na ordem e no compasso do round.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveMatchState, LiveUnit } from '../../types.ts';
import { createUtOnlineClient, isWsUrl } from './onlineClient.ts';
import type { OnlineCallbacks } from './onlineClient.ts';
import { PACKET_MS, ROOM_MS } from './pacer.ts';
import { PROTOCOL } from './protocol.ts';
import type { ClientMessage, OnlineClub } from './protocol.ts';
import { HEAD_BYTES, RECORD_BYTES, toText } from './tape.ts';
import type { TapePacket } from './tape.ts';

/** O servidor do outro lado do fio, na mão do teste. */
class Socket {
  static all: Socket[] = [];
  readyState = 0;
  sent: ClientMessage[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor() { Socket.all.push(this); }
  static get now() { return Socket.all.at(-1)!; }
  open() { this.readyState = 1; this.onopen!(); }
  send(text: string) { this.sent.push(JSON.parse(text) as ClientMessage); }
  close() { this.readyState = 3; }
  push(message: object) { this.onmessage!({ data: JSON.stringify(message) }); }
}

/** `count` quadros a partir de `at`: os cinco do time parados, e o rival 7 à vista só no primeiro. */
function packet(round: number, at: number, count: number, from?: number): TapePacket {
  const bytes = new Uint8Array(count * HEAD_BYTES + (from ? 6 * RECORD_BYTES : 0));
  const view = new DataView(bytes.buffer);
  let o = 0;
  for (let n = 0; n < count; n++) {
    const here = from && n === 0 ? 0b10011111 : 0b11111;
    view.setUint16(o, here, true);
    view.setUint16(o + 2, from && n === 0 ? here : 0, true);
    o += HEAD_BYTES;
    if (!from || n) continue;
    for (const p of [0, 1, 2, 3, 4, 7]) {
      view.setInt16(o, p * 100, true);
      view.setUint16(o + 15, 100 << 9, true);
      o += RECORD_BYTES;
    }
  }
  return { round, at, data: toText(bytes), ...(from ? { from } : {}) };
}
const units = Array.from({ length: 10 }, (_, i) => ({ id: `u${i}`, side: i < 5 ? 'TR' : 'CT', weapon: 'AK-47', hp: 100, alive: true }) as LiveUnit);
const state = (seq: number, extra: object = {}, match: object = {}) => ({
  type: 'MATCH_STATE', seq, phase: 'LIVE', secondsLeft: 0, opponentConnected: true, timeoutsLeft: { you: 4, opponent: 4 },
  match: { round: 1, speed: 2, units, killFeed: [], ...match } as unknown as LiveMatchState, ...extra,
});
const JOINED = { type: 'ROOM_JOINED', protocol: PROTOCOL, roomCode: 'ABCDEF', token: 'chave', reconnectToken: 'chave', opponent: { clubTag: 'RIV' } };
/** Um pedaço de 0,4 s de jogo a 2x, e quanto depois de chegar o primeiro estado aparece: um pedaço e a folga da tela. */
const SPAN = PACKET_MS;
const FIRST = PACKET_MS + ROOM_MS;

it('só um endereço ws(s) é o servidor de WebSocket: http(s) é o online por perguntas', () => {
  expect(['wss://a.exemplo', 'ws://localhost:1', 'https://a.exemplo/api/ut-online', '/api/ut-online', null].map(isWsUrl)).toEqual([true, true, false, false, false]);
});

describe('a tela do PvP', () => {
  let log: [what: string, at: number, info?: unknown][] = [];
  let clock = 0;
  const note = (what: string) => (info?: unknown) => { log.push([what, performance.now() - clock, info]); };
  const shown = (what: string) => log.filter(([w]) => w === what).map(([, at]) => Math.round(at));
  const last = () => (log.filter(([w]) => w === 'estado').at(-1)![2] as { match: LiveMatchState }).match;

  const browser = (callbacks: OnlineCallbacks = {}) => createUtOnlineClient({
    url: 'ws://teste', club: { elo: 1000 } as OnlineClub, fallbackBattles: () => [], reconnectDelayMs: 10,
    callbacks: {
      onMatchState: note('estado'), onFreezeStart: note('freeze'), onMatchEnd: note('fim'), onStatus: (s) => note(s)(), onQuickCallAck: note('ouvida'),
      onSilence: note('calado'), onFallback: ({ reason, arena }) => note('desistiu')([reason, arena.length]), ...callbacks,
    },
  });
  function play(callbacks: OnlineCallbacks = {}) {
    const client = browser(callbacks);
    client.joinRoom('abcdef');
    Socket.now.open();
    Socket.now.push(JOINED);
    clock = performance.now();
    return client;
  }

  beforeEach(() => {
    log = [];
    Socket.all = [];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('WebSocket', Socket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('mostra cada estado quando a tela chega nele, e não quando a rede entrega', () => {
    play();
    // Saem de 200 em 200 ms e chegam cada um com o seu atraso.
    const lag = [0, 90, 10, 70, 40];
    lag.forEach((late, n) => {
      vi.advanceTimersByTime(n * SPAN + late - (performance.now() - clock));
      if (!n) Socket.now.push(state(1, { tape: packet(1, 0, 4, 5) }));
      else Socket.now.push({ type: 'DELTA', seq: n + 1, base: n, tape: packet(1, n * 4, 4), patch: { match: { roundElapsedSec: n } } });
    });
    vi.advanceTimersByTime(2000);
    // Nem o primeiro pedaço, que é mais curto, deixa a tela à espera do segundo, que atrasou 90 ms.
    expect(shown('estado')).toEqual(lag.map((_, n) => FIRST + n * SPAN));
    const { tape } = last();
    // Com o último estado na tela, o relógio dela está no último quadro.
    expect(tape!.at(clock + FIRST + 4 * SPAN)).toBeCloseTo(1.9, 6);
    expect(tape!.log.times[tape!.log.frames - 1]).toBeCloseTo(1.9, 6);
    // Quem o time vê vem com lugar, e quem ele não vê vem marcado.
    expect(last().units.map((u) => [Boolean(u.pos), u.unseen === true])).toEqual(units.map((_, i) => [i < 5, i > 4]));
  });

  it('a resposta à chamada chega na hora; o freeze e o fim esperam o que ainda vai passar na tela', () => {
    play();
    Socket.now.push(state(1, { tape: packet(1, 0, 4, 5) }));
    Socket.now.push({ type: 'QUICK_CALL_ACK', call: 'FAKE', round: 1, site: 'A' });
    Socket.now.push({ type: 'FREEZE_START', round: 2 });
    Socket.now.push(state(2, { phase: 'FREEZE' }));
    Socket.now.push({ type: 'MATCH_END', result: { won: true } });
    expect(shown('ouvida')).toEqual([0]);
    expect(shown('estado')).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(log.map(([w]) => w).slice(-6)).toEqual(['ouvida', 'estado', 'freeze', 'estado', 'FINISHED', 'fim']);
    expect(shown('fim')).toEqual([FIRST]);
    // O servidor guarda o resultado até esta confirmação.
    expect(Socket.now.sent.at(-1)).toEqual({ type: 'LEAVE' });
  });

  it('pedaço que não encaixa vira um pedido só, e a tela segue do estado inteiro', () => {
    play();
    Socket.now.push(state(1, { tape: packet(1, 0, 4, 5) }));
    Socket.now.push({ type: 'DELTA', seq: 3, base: 2, patch: {} });
    Socket.now.push({ type: 'DELTA', seq: 4, base: 3, patch: {} });
    // Estado certo com o registro furado também não serve.
    expect(Socket.now.sent.filter((m) => m.type === 'RESYNC')).toHaveLength(1);
    Socket.now.push(state(5, { tape: packet(1, 11, 1, 5) }));
    Socket.now.push({ type: 'DELTA', seq: 6, base: 5, tape: packet(1, 14, 4) });
    expect(Socket.now.sent.filter((m) => m.type === 'RESYNC')).toHaveLength(2);
    vi.advanceTimersByTime(2000);
    expect(log.filter(([w]) => w === 'estado').map(([, , s]) => (s as { seq: number }).seq)).toEqual([1, 5]);
  });

  it('voltou e a partida já tinha acabado: mostra o fim dela, e depois o resultado', () => {
    play();
    Socket.now.push(state(1, { tape: packet(1, 0, 4, 5) }));
    vi.advanceTimersByTime(1000);
    Socket.now.onclose!();
    vi.advanceTimersByTime(100);
    Socket.now.open();
    Socket.now.push(JOINED);
    Socket.now.push(state(9, { phase: 'FINISHED', tape: packet(1, 40, 1, 5) }));
    Socket.now.push({ type: 'MATCH_END', result: { won: true } });
    vi.advanceTimersByTime(1000);
    expect(log.map(([w]) => w).slice(-5)).toEqual(['RECONNECTING', 'PLAYING', 'estado', 'FINISHED', 'fim']);
    expect((log.at(-3)![2] as { phase: string }).phase).toBe('FINISHED');
  });

  it('round que abre sem o primeiro quadro espera por ele', () => {
    play();
    Socket.now.push(state(1));
    vi.advanceTimersByTime(500);
    expect(shown('estado')).toEqual([]);
    Socket.now.push({ type: 'DELTA', seq: 2, base: 1, tape: packet(1, 0, 4, 5) });
    vi.advanceTimersByTime(500);
    expect(shown('estado')).toEqual([500 + FIRST]);
  });

  it('na queda a tela recebe o que já tinha chegado, e a volta usa a chave da partida', () => {
    play();
    Socket.now.push(state(1, { tape: packet(1, 0, 4, 5) }));
    Socket.now.onclose!();
    expect(shown('estado')).toEqual([0]);
    expect(log.at(-1)![0]).toBe('RECONNECTING');
    vi.advanceTimersByTime(20);
    Socket.now.open();
    expect(Socket.now.sent[0]).toMatchObject({ type: 'REJOIN', protocol: PROTOCOL, roomCode: 'ABCDEF', reconnectToken: 'chave', delta: true });
  });

  it('uma tela que falha num estado não segura os seguintes', () => {
    const failure = vi.spyOn(console, 'error').mockImplementation(() => {});
    let times = 0;
    play({ onMatchState: (s) => { if (!times++) throw new Error('quadro ruim'); note('estado')(s); } });
    Socket.now.push(state(1, { tape: packet(1, 0, 4, 5) }));
    Socket.now.push({ type: 'DELTA', seq: 2, base: 1, tape: packet(1, 4, 4) });
    vi.advanceTimersByTime(2000);
    expect(failure).toHaveBeenCalledTimes(1);
    expect(shown('estado')).toEqual([FIRST + SPAN]);
  });

  it('na fila, a queda volta para a fila; sem servidor, sobram os clubes da casa', () => {
    browser().joinQueue();
    for (let i = 0; i < 4; i++) {
      Socket.now.open();
      expect(Socket.now.sent[0].type).toBe('JOIN_QUEUE');
      Socket.now.push({ type: 'QUEUED', position: 1 });
      Socket.now.onclose!();
      vi.advanceTimersByTime(100);
    }
    expect(log.map(([w]) => w)).toEqual(['CONNECTING', 'QUEUED', 'RECONNECTING', 'QUEUED', 'RECONNECTING', 'QUEUED', 'RECONNECTING', 'QUEUED', 'FALLBACK', 'desistiu']);
    expect(log.at(-1)![2]).toEqual(['CONNECTION_LOST', 6]);
    expect(Socket.all).toHaveLength(4);
  });

  it('esperando o amigo, a pergunta sem resposta conta como queda', () => {
    browser().createRoom();
    Socket.now.open();
    Socket.now.push({ type: 'ROOM_CREATED', roomCode: 'ABCDEF', token: 'chave' });
    vi.advanceTimersByTime(29_000);
    expect(Socket.all).toHaveLength(1);
    expect(Socket.now.sent.at(-1)).toEqual({ type: 'PING' });
    vi.advanceTimersByTime(1100);
    Socket.now.open();
    expect(Socket.all).toHaveLength(2);
    expect(Socket.now.sent).toMatchObject([{ type: 'REJOIN', reconnectToken: 'chave' }]);
    // Aqui não há partida para avisar nem para abandonar.
    expect(log.map(([w]) => w)).toEqual(['CONNECTING', 'WAITING_FRIEND', 'RECONNECTING']);
  });
});

describe('o servidor calou no meio da partida', () => {
  let log: [what: string, info?: unknown][] = [];
  const said = (what: string) => log.filter(([w]) => w === what).map(([, info]) => info);
  function play() {
    const client = createUtOnlineClient({
      url: 'ws://teste', club: { elo: 1000 } as OnlineClub, fallbackBattles: () => [],
      callbacks: {
        onStatus: (s) => log.push(['status', s]), onSilence: (left) => log.push(['calado', left]), onMatchEnd: (r) => log.push(['fim', r]),
        onFallback: ({ reason }) => log.push(['desistiu', reason]), onOpponentConnection: (...args) => log.push(['rival', args]),
      },
    });
    client.joinRoom('abcdef');
    Socket.now.open();
    Socket.now.push(JOINED);
    log = [];
    return client;
  }
  beforeEach(() => {
    log = [];
    Socket.all = [];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('WebSocket', Socket);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('com 6 s avisa e abre outra conexão; com 40 s devolve a pessoa, sem resultado', () => {
    play();
    const [first] = Socket.all;
    vi.advanceTimersByTime(5000);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(log).toEqual([['status', 'RECONNECTING'], ['calado', 34]]);
    expect(first.readyState).toBe(3);
    // A máquina do servidor aceita a conexão e ninguém responde: cada tentativa morre em 5 s e outra começa.
    vi.advanceTimersByTime(33_000);
    expect(said('calado')).toEqual(Array.from({ length: 34 }, (_, i) => 34 - i));
    expect(Socket.all.length).toBeGreaterThan(4);
    vi.advanceTimersByTime(1000);
    expect(log.slice(-3)).toEqual([['calado', null], ['status', 'FALLBACK'], ['desistiu', 'MATCH_LOST']]);
    const tried = Socket.all.length;
    vi.advanceTimersByTime(60_000);
    expect(Socket.all).toHaveLength(tried);
    expect(said('fim')).toEqual([]);
    expect(said('desistiu')).toHaveLength(1);
  });

  it('o servidor voltou: o aviso some, e o próximo silêncio conta do zero', () => {
    play();
    vi.advanceTimersByTime(20_000);
    expect(said('calado').at(-1)).toBe(20);
    Socket.now.open();
    expect(Socket.now.sent).toMatchObject([{ type: 'REJOIN', roomCode: 'ABCDEF', reconnectToken: 'chave' }]);
    Socket.now.push(JOINED);
    expect(log.slice(-2)).toEqual([['calado', null], ['status', 'PLAYING']]);
    vi.advanceTimersByTime(5000);
    expect(log.at(-1)).toEqual(['status', 'PLAYING']);
    vi.advanceTimersByTime(1000);
    expect(log.at(-1)).toEqual(['calado', 34]);
  });

  it('só o andamento da partida conta como notícia, e não a resposta ao que o jogador pediu', () => {
    const mute = play();
    for (const message of [{ type: 'PONG' }, { type: 'QUICK_CALL_ACK', call: 'SAVE', round: 1 }, { type: 'FREEZE_ACK', round: 1 }]) {
      vi.advanceTimersByTime(1500);
      Socket.now.push(message);
    }
    vi.advanceTimersByTime(1500);
    expect(said('calado')).toEqual([34]);

    mute.disconnect();
    play();
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(4000);
      Socket.now.push(i % 2 ? { type: 'BEAT' } : { type: 'OPPONENT_DISCONNECTED', graceSeconds: 40, excused: true });
    }
    expect(said('calado')).toEqual([]);
    expect(said('rival').at(-1)).toEqual([false, 40, true]);
  });

  it('conexão que fechou já se sabe que caiu: o aviso vem antes', () => {
    play();
    Socket.now.onclose!();
    vi.advanceTimersByTime(1000);
    expect(said('calado')).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(said('calado')).toEqual([38]);
  });

  it('aba que dormiu cinco minutos não desiste ao acordar', () => {
    play();
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + 300_000);
    vi.advanceTimersByTime(3000);
    expect(log).toEqual([]);
    vi.advanceTimersByTime(2000);
    expect(said('calado')).toEqual([34]);
  });

  it('sala fechada no meio da partida é partida anulada, e não saída do jogador', () => {
    play();
    Socket.now.push({ type: 'ROOM_CLOSED' });
    expect(log).toEqual([['status', 'FALLBACK'], ['desistiu', 'MATCH_ANNULLED']]);
    vi.advanceTimersByTime(60_000);
    expect(log).toHaveLength(2);
  });
});

describe('fila ranked e amistoso por código', () => {
  const RESULT = { matchId: 'pvp-1', won: true, forfeit: false, mapId: 'de_mirage', scoreYou: 13, scoreOpponent: 9, opponent: {}, eloDelta: 18, coins: 3500, points: 30, summary: null, highlights: [] };
  const ends: unknown[] = [];
  const sessions: unknown[] = [];
  const start = (go: (c: ReturnType<typeof createUtOnlineClient>) => void) => {
    const client = createUtOnlineClient({
      url: 'ws://teste', club: { elo: 1000 } as OnlineClub, fallbackBattles: () => [],
      callbacks: { onMatchEnd: (r) => ends.push(r), onSession: (s) => sessions.push(s) },
    });
    go(client);
    Socket.now.open();
    return client;
  };
  beforeEach(() => {
    ends.length = 0;
    sessions.length = 0;
    Socket.all = [];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('WebSocket', Socket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('a fila ranked é ranked e o resultado chega com os pontos', () => {
    const client = start((c) => c.joinQueue());
    expect(Socket.now.sent[0].type).toBe('JOIN_QUEUE');
    Socket.now.push({ ...JOINED, ranked: true, friendly: false });
    expect(client.mode).toBe('RANKED');
    Socket.now.push({ type: 'MATCH_END', result: { ...RESULT, ranked: true } });
    vi.advanceTimersByTime(5000);
    expect(ends).toEqual([{ ...RESULT, ranked: true }]);
  });

  it('sala por código é amistoso, e pontos que viessem no resultado são zerados', () => {
    const client = start((c) => c.createRoom());
    Socket.now.push({ type: 'ROOM_CREATED', roomCode: 'ABCDEF', token: 'chave', ranked: false, friendly: true });
    expect(client.mode).toBe('FRIENDLY');
    expect(sessions.at(-1)).toMatchObject({ roomCode: 'ABCDEF', mode: 'FRIENDLY' });
    Socket.now.push({ ...JOINED, ranked: false, friendly: true });
    // Servidor antigo mandaria pontos: o cliente não deixa o amistoso valer nada.
    Socket.now.push({ type: 'MATCH_END', result: RESULT });
    vi.advanceTimersByTime(5000);
    expect(ends).toEqual([{ ...RESULT, eloDelta: 0, coins: 0, points: 0, ranked: false, friendly: true }]);
  });

  it('quem entra pelo código também joga amistoso, e a volta guardada lembra disso', () => {
    const client = start((c) => c.joinRoom('abcdef'));
    Socket.now.push(JOINED);
    expect(client.mode).toBe('FRIENDLY');
    Socket.now.push({ type: 'MATCH_END', result: { ...RESULT, friendly: true, ranked: false, eloDelta: 0, coins: 0, points: 0 } });
    vi.advanceTimersByTime(5000);
    expect(ends).toEqual([{ ...RESULT, friendly: true, ranked: false, eloDelta: 0, coins: 0, points: 0 }]);

    const back = createUtOnlineClient({ url: 'ws://teste', club: { elo: 1000 } as OnlineClub, fallbackBattles: () => [], callbacks: {} });
    back.resume({ roomCode: 'ABCDEF', token: 'chave', mode: 'RANKED' });
    expect(back.mode).toBe('RANKED');
  });

  it('treino continua treino', () => {
    const client = start((c) => c.playBot());
    Socket.now.push({ ...JOINED, ranked: false, friendly: false });
    expect(client.mode).toBe('PRACTICE');
    Socket.now.push({ type: 'MATCH_END', result: { ...RESULT, practice: true, eloDelta: 0, coins: 0, points: 0 } });
    vi.advanceTimersByTime(5000);
    expect(ends).toEqual([{ ...RESULT, practice: true, ranked: false, eloDelta: 0, coins: 0, points: 0 }]);
  });
});
