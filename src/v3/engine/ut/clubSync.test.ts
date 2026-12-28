// Squad Battles com conta: a sessão que o servidor exige chega junto do placar, por qualquer caminho até a partida.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportOf } from './battleReport.testkit.ts';
import { flushSquadBattles, squadBattleOf, syncUtClubQuickBattle, syncUtClubRecordSquadBattle, syncUtClubStartSquadBattle } from './clubSync.ts';
import { createFeaturedMatch, createSquadBattleMatch, createUtState, getFeaturedSquads, totwBattle, weekOf } from './utEngine.ts';

vi.mock('../../../state/account.ts', () => ({ getToken: () => 'conta', readCachedAccount: () => ({ email: account }) }));

let account = 'a@rtm.test';
const NOW = Date.UTC(2026, 11, 28, 12);
const MIN = 10_000, COOLDOWN = 20_000;

/** As mesmas portas do servidor: uma sessão por vez, tempo mínimo e intervalo entre registros. */
function fakeServer() {
  let session: { token: string; battleId: string; at: number } | null = null, last = -Infinity, serial = 0;
  const credited: string[] = [], actions: string[] = [];
  const refuse = (code: string, retryInMs?: number) => ({ ok: false, code, message: code, retryInMs });
  const paid = new Map<string, object>();
  const answer = (b: { action: string; battleId: string; sessionToken?: string; requestId?: string }) => {
    actions.push(b.action);
    if (b.action === 'sb-start-match') {
      session = { token: `t${++serial}`, battleId: b.battleId, at: Date.now() };
      return { ok: true, club: {}, sessionToken: session.token };
    }
    if (b.action === 'sb-quick-match') {
      if (!paid.has(b.requestId!)) credited.push(b.battleId);
      paid.set(b.requestId!, { ok: true, club: { credited: credited.length } });
      return paid.get(b.requestId!) as { ok: boolean };
    }
    if (Date.now() - last < COOLDOWN) return refuse('SB_COOLDOWN', last + COOLDOWN - Date.now());
    if (!session || session.token !== b.sessionToken) return refuse('SB_NO_SESSION');
    if (session.battleId !== b.battleId) return refuse('SB_SESSION_MISMATCH');
    if (Date.now() - session.at < MIN) return refuse('SB_TOO_FAST', session.at + MIN - Date.now());
    session = null;
    last = Date.now();
    credited.push(b.battleId);
    return { ok: true, club: {} };
  };
  const net = { up: true, loseReply: false, kept: [] as (boolean | undefined)[] };
  vi.stubGlobal('fetch', async (_: string, init: { body: string; keepalive?: boolean }) => {
    net.kept.push(init.keepalive);
    if (!net.up) throw new TypeError('Failed to fetch');
    const json = answer(JSON.parse(init.body));
    if (net.loseReply) throw new TypeError('Failed to fetch');
    return { ok: json.ok, json: async () => json };
  });
  return { credited, actions, net, forget: () => { session = null; } };
}

const score = { scoreUser: 13, scoreOpponent: 7, mapId: 'de_mirage', report: reportOf(13, 7, ['a', 'b', 'c', 'd', 'e']) } as const;

beforeEach(() => {
  account = 'a@rtm.test';
  vi.useFakeTimers({ now: NOW });
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('de que batalha é a partida', () => {
  it('lê o id das partidas que o jogo cria: lista, elenco em destaque e Seleção da Semana', () => {
    const s = createUtState({ clubName: 'Clube', clubTag: 'CLB', seed: 7 }), listed = s.squadBattles[0].id, featured = getFeaturedSquads(s, NOW)[0].id, totw = totwBattle(weekOf(NOW)).id;
    expect(squadBattleOf(createSquadBattleMatch(s, listed, 'de_nuke', NOW)!.id)).toEqual({ battleId: listed });
    expect(squadBattleOf(createSquadBattleMatch(s, totw, 'de_nuke', NOW)!.id)).toEqual({ battleId: totw, isTotw: true });
    expect(squadBattleOf(createFeaturedMatch(s, featured, 'PROFISSIONAL', 'de_nuke', NOW)!.id)).toEqual({ battleId: featured, difficulty: 'PROFISSIONAL', isFeatured: true });
    expect(squadBattleOf('rivals-123')).toBeNull();
  });
});

describe('registro no servidor', () => {
  it('partida assistida: a sessão aberta na entrada vale no placar, e voltar para ela não abre outra', async () => {
    const server = fakeServer(), battle = { battleId: 'sb-0-1', mapId: 'de_mirage' } as const;
    await syncUtClubStartSquadBattle(battle);
    await syncUtClubStartSquadBattle(battle);
    vi.setSystemTime(NOW + 60_000);
    expect((await syncUtClubRecordSquadBattle({ ...battle, ...score })).ok).toBe(true);
    expect(server.actions).toEqual(['sb-start-match', 'sb-record-match']);
  });

  it('duas partidas seguidas são creditadas, uma depois da outra', async () => {
    const server = fakeServer();
    const both = Promise.all(['selecao-br', 'major-kings'].map((battleId) => syncUtClubRecordSquadBattle({ battleId, difficulty: 'PROFISSIONAL', isFeatured: true, ...score })));
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await both).map((r) => r.ok)).toEqual([true, true]);
    expect(server.credited).toEqual(['selecao-br', 'major-kings']);
  });

  it('sessão perdida no servidor é aberta de novo em vez de custar o prêmio', async () => {
    const server = fakeServer(), battle = { battleId: 'sb-0-2', mapId: 'de_mirage' } as const;
    await syncUtClubStartSquadBattle(battle);
    server.forget();
    const done = syncUtClubRecordSquadBattle({ ...battle, ...score });
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await done).ok).toBe(true);
  });

  it('aba fechada antes da resposta: a próxima entrada registra a partida que ficou, uma vez', async () => {
    const server = fakeServer(), battle = { battleId: 'sb-0-3', mapId: 'de_mirage' } as const;
    await syncUtClubStartSquadBattle(battle);
    vi.setSystemTime(NOW + 60_000);
    server.net.up = false;
    const dead = syncUtClubRecordSquadBattle({ ...battle, ...score });
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await dead).ok).toBe(false);
    server.net.up = true;
    expect(await flushSquadBattles()).toEqual({});
    expect(server.credited).toEqual(['sb-0-3']);
    expect(await flushSquadBattles()).toBeNull();
  });
});

describe('simulação rápida', () => {
  const battle = { battleId: 'selecao-br', difficulty: 'PROFISSIONAL', isFeatured: true, mapId: 'de_mirage' } as const;

  it('é um pedido só, que sobrevive ao fechamento da aba, e não espera nada', async () => {
    const server = fakeServer();
    expect((await syncUtClubQuickBattle(battle)).ok).toBe(true);
    expect(server.actions).toEqual(['sb-quick-match']);
    expect(server.net.kept).toEqual([true]);
    expect(await flushSquadBattles()).toBeNull();
  });

  it('resposta perdida: tentar de novo ou voltar depois usa a mesma chave e paga uma vez', async () => {
    const server = fakeServer();
    server.net.loseReply = true;
    expect(await syncUtClubQuickBattle(battle)).toMatchObject({ ok: false, code: 'NETWORK' });
    server.net.loseReply = false;
    expect(await flushSquadBattles()).toEqual({ credited: 1 });
    expect(server.credited).toEqual(['selecao-br']);
  });

  it('o que uma conta deixou pendente não vai pela outra', async () => {
    const server = fakeServer();
    server.net.up = false;
    await syncUtClubQuickBattle(battle);
    server.net.up = true;
    account = 'b@rtm.test';
    expect(await flushSquadBattles()).toBeNull();
    expect(server.credited).toEqual([]);
    account = 'a@rtm.test';
    expect(await flushSquadBattles()).toEqual({ credited: 1 });
  });
});
