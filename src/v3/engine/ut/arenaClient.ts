// Cliente da Arena Assíncrona e do Major de Fim de Semana. Nenhuma função lança: a resposta diz se deu certo, e sem
// servidor o código é OFFLINE. O resultado de uma partida entra no save por applyArenaAttack e applySwissPlay.
import type {
  ArenaAttackResult, ArenaCredentials, ArenaDefense, ArenaErrorCode, ArenaOpponent, ArenaProfile, ArenaRanking, SwissPlayResult, SwissState,
} from './arena.ts';
import type { OnlineClub } from './protocol.ts';

export type ArenaResponse<T> =
  | { ok: true; data: T }
  | { ok: false; code: ArenaErrorCode | 'OFFLINE'; message: string; retryAfterSec?: number };

export interface ArenaClientOptions {
  /** O mesmo endereço do PvP: ws:// ou wss://. */
  url: string;
  /** As do save (state.arena.credentials). Sem elas, chame register. */
  credentials?: ArenaCredentials | null;
  timeoutMs?: number;
  /** Quantas vezes repetir quando a rede falha. Repetir uma partida não joga de novo. */
  retries?: number;
  retryDelayMs?: number;
}

export interface UtArenaClient {
  readonly credentials: ArenaCredentials | null;
  /** Cria a conta. Guarde a resposta no save com linkArena: o segredo não aparece de novo. */
  register(club: OnlineClub): Promise<ArenaResponse<{ credentials: ArenaCredentials; profile: ArenaProfile }>>;
  profile(): Promise<ArenaResponse<{ profile: ArenaProfile }>>;
  /** Publica o quinteto que defende enquanto você está fora. */
  publishDefense(club: OnlineClub): Promise<ArenaResponse<{ profile: ArenaProfile }>>;
  /** Liga a trilha da Cria da Base na conta. Chame junto de startEvolution. */
  activateEvolution(playerId: string): Promise<ArenaResponse<{ profile: ArenaProfile }>>;
  opponents(): Promise<ArenaResponse<{ opponents: ArenaOpponent[] }>>;
  /** Só vale contra quem veio na última lista de opponents. */
  attack(opponentId: string, club: OnlineClub): Promise<ArenaResponse<{ result: ArenaAttackResult }>>;
  /** Defesas depois da número since (state.arena.defenseSeq). Pague com applyArenaDefenses. */
  defenses(since: number): Promise<ArenaResponse<{ elo: number; defenses: ArenaDefense[] }>>;
  /** Funciona sem conta. */
  ranking(): Promise<ArenaResponse<ArenaRanking>>;
  swiss(): Promise<ArenaResponse<SwissState>>;
  playSwiss(club: OnlineClub): Promise<ArenaResponse<{ result: SwissPlayResult }>>;
}

/** crypto.randomUUID não existe em página http fora do localhost, e o jogo roda em rede local. */
const newRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export function createUtArenaClient({ url, credentials = null, timeoutMs = 15_000, retries = 2, retryDelayMs = 800 }: ArenaClientOptions): UtArenaClient {
  const base = url.replace(/^ws/, 'http').replace(/\/+$/, '');
  let account = credentials;

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, attempts = retries): Promise<ArenaResponse<T>> {
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), timeoutMs);
    try {
      const response = await fetch(`${base}/arena/${path}`, {
        method, signal: control.signal, body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(account ? { authorization: `Bearer ${account.playerId}.${account.secret}` } : {}),
        },
      });
      const answer: unknown = await response.json();
      if (typeof answer === 'object' && answer !== null && 'ok' in answer) return answer as ArenaResponse<T>;
    } catch {
      // Rede fora, tempo esgotado ou resposta que não é deste servidor.
    } finally {
      clearTimeout(timer);
    }
    if (attempts <= 0) return { ok: false, code: 'OFFLINE', message: 'A Arena está fora do ar. Jogue um treino offline.' };
    await new Promise((resolve) => { setTimeout(resolve, retryDelayMs); });
    return call(method, path, body, attempts - 1);
  }

  return {
    get credentials() { return account; },
    async register(club) {
      account = null;
      // Sem repetição: se a resposta se perder, a conta órfã some sozinha no servidor.
      const answer = await call<{ credentials: ArenaCredentials; profile: ArenaProfile }>('POST', 'register', { club }, 0);
      if (answer.ok) account = answer.data.credentials;
      return answer;
    },
    profile: () => call('GET', 'me'),
    publishDefense: (club) => call('POST', 'squad', { club }),
    activateEvolution: (playerId) => call('POST', 'evolution', { playerId }),
    opponents: () => call('GET', 'opponents'),
    attack: (opponentId, club) => call('POST', 'attack', { opponentId, club, requestId: newRequestId() }),
    defenses: (since) => call('GET', `defenses?since=${since}`),
    ranking: () => call('GET', 'ranking'),
    swiss: () => call('GET', 'swiss'),
    playSwiss: (club) => call('POST', 'swiss/play', { club, requestId: newRequestId() }),
  };
}
