// Squad Battles com conta: a sessão que o servidor exige chega junto do placar, por qualquer caminho até a partida.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_REV } from '../proof.ts';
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
  const answer = (b: { action: string; battleId: string; matchId?: string; engine?: number; sessionToken?: string; requestId?: string }) => {
    actions.push(b.action);
    if (b.action === 'sb-start-match') {
      if (b.engine !== ENGINE_REV) return refuse('SB_OUTDATED');
      if (session?.battleId !== b.battleId) session = { token: `t${++serial}`, battleId: b.battleId, at: Date.now() };
      return { ok: true, club: {}, match: { id: `${b.matchId}#1`, proof: { token: session.token, steps: 0, moves: [] } } };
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
    if (net.parts-- > 1) return { ok: true, club: {}, checking: true };
    session = null;
    last = Date.now();
    credited.push(b.battleId);
    return { ok: true, club: {} };
  };
  const net = { up: true, loseReply: false, parts: 1, kept: [] as (boolean | undefined)[] };
  vi.stubGlobal('fetch', async (_: string, init: { body: string; keepalive?: boolean }) => {
    net.kept.push(init.keepalive);
    if (!net.up) throw new TypeError('Failed to fetch');
    const json = answer(JSON.parse(init.body));
    if (net.loseReply) throw new TypeError('Failed to fetch');
    return { ok: json.ok, json: async () => json };
  });
  return { credited, actions, net, forget: () => { session = null; } };
}

/** O que a tela manda no fim da partida que o servidor abriu. */
async function played(battle: { battleId: string; mapId: 'de_mirage'; isFeatured?: boolean }) {
  const res = await syncUtClubStartSquadBattle({ ...battle, matchId: 'ut-7-x' });
  if (!res.ok) throw new Error(res.error);
  return { ...battle, scoreUser: 13, scoreOpponent: 7, proof: { ...res.match!.proof!, steps: 9_000 } };
}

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
    // A do servidor leva o sorteio dele no fim.
    expect(squadBattleOf(`${createFeaturedMatch(s, featured, 'PROFISSIONAL', 'de_nuke', NOW)!.id}#0a1b2c3d`)).toEqual({ battleId: featured, difficulty: 'PROFISSIONAL', isFeatured: true });
    expect(squadBattleOf('rivals-123')).toBeNull();
  });
});

describe('registro no servidor', () => {
  it('partida assistida: joga a do servidor, e voltar para ela não abre outra', async () => {
    const server = fakeServer(), battle = { battleId: 'sb-0-1', mapId: 'de_mirage' } as const;
    const first = await played(battle), again = await played(battle);
    expect(again.proof.token).toBe(first.proof.token);
    vi.setSystemTime(NOW + 60_000);
    expect((await syncUtClubRecordSquadBattle(again)).ok).toBe(true);
    expect(server.actions).toEqual(['sb-start-match', 'sb-start-match', 'sb-record-match']);
  });

  it('o servidor confere em partes: o mesmo pedido se repete até a partida acabar, sem gastar as tentativas', async () => {
    const server = fakeServer(), done = await played({ battleId: 'sb-0-2', mapId: 'de_mirage' });
    vi.setSystemTime(NOW + 60_000);
    server.net.parts = 9;
    expect(await syncUtClubRecordSquadBattle(done)).toMatchObject({ ok: true });
    expect(server.actions.filter((a) => a === 'sb-record-match')).toHaveLength(9);
    expect(server.credited).toEqual(['sb-0-2']);
  });

  it('cedo demais ou logo depois de outra, espera o que o servidor pediu e registra', async () => {
    const server = fakeServer();
    for (const battleId of ['selecao-br', 'major-kings']) {
      const sent = syncUtClubRecordSquadBattle(await played({ battleId, isFeatured: true, mapId: 'de_mirage' }));
      await vi.advanceTimersByTimeAsync(60_000);
      expect((await sent).ok).toBe(true);
    }
    expect(server.credited).toEqual(['selecao-br', 'major-kings']);
  });

  it('sessão que o servidor não conhece mais: a recusa aparece e nada fica para mandar de novo', async () => {
    const server = fakeServer(), done = await played({ battleId: 'sb-0-2', mapId: 'de_mirage' });
    server.forget();
    expect(await syncUtClubRecordSquadBattle(done)).toMatchObject({ ok: false, code: 'SB_NO_SESSION' });
    expect(await flushSquadBattles()).toBeNull();
  });

  it('aba fechada antes da resposta: a próxima entrada registra a partida que ficou, uma vez', async () => {
    const server = fakeServer(), done = await played({ battleId: 'sb-0-3', mapId: 'de_mirage' });
    vi.setSystemTime(NOW + 60_000);
    server.net.up = false;
    const dead = syncUtClubRecordSquadBattle(done);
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
