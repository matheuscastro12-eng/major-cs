// Squad Battles com conta: a sessão que o servidor exige chega junto do placar, por qualquer caminho até a partida.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { squadBattleOf, syncUtClubRecordSquadBattle, syncUtClubStartSquadBattle } from './clubSync.ts';
import { createFeaturedMatch, createSquadBattleMatch, createUtState, getFeaturedSquads, totwBattle, weekOf } from './utEngine.ts';

vi.mock('../../../state/account.ts', () => ({ getToken: () => 'conta' }));

const NOW = Date.UTC(2026, 11, 28, 12);
const MIN = 10_000, COOLDOWN = 20_000;

/** As mesmas portas do servidor: uma sessão por vez, tempo mínimo e intervalo entre registros. */
function fakeServer() {
  let session: { token: string; battleId: string; at: number } | null = null, last = -Infinity, serial = 0;
  const credited: string[] = [], actions: string[] = [];
  const refuse = (code: string) => ({ ok: false, code, message: code });
  const answer = (b: { action: string; battleId: string; sessionToken?: string }) => {
    actions.push(b.action);
    if (b.action === 'sb-start-match') {
      session = { token: `t${++serial}`, battleId: b.battleId, at: Date.now() };
      return { ok: true, club: {}, sessionToken: session.token };
    }
    if (Date.now() - last < COOLDOWN) return refuse('SB_COOLDOWN');
    if (!session || session.token !== b.sessionToken) return refuse('SB_NO_SESSION');
    if (session.battleId !== b.battleId) return refuse('SB_SESSION_MISMATCH');
    if (Date.now() - session.at < MIN) return refuse('SB_TOO_FAST');
    session = null;
    last = Date.now();
    credited.push(b.battleId);
    return { ok: true, club: {} };
  };
  vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
    const json = answer(JSON.parse(init.body));
    return { ok: json.ok, json: async () => json };
  });
  return { credited, actions, forget: () => { session = null; } };
}

const score = { scoreUser: 13, scoreOpponent: 7, mapId: 'de_mirage' } as const;

beforeEach(() => {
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

  it('duas simulações rápidas seguidas são creditadas, uma depois da outra', async () => {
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
});
