import type { UtCard } from '../src/v3/engine/ut/types.ts';
import type { ArenaProfile } from '../src/v3/engine/ut/arena.ts';
import type { OnlineClub, OnlineMatchResult, VoidedReason } from '../src/v3/engine/ut/protocol.ts';
import type { ReviewMark } from './ut-fairplay.ts';
import type { LiveClub } from './ut-room.ts';
import type { UtServerOptions } from './ut-match-server.d.mts';

/** Conta da Arena como ela mora no disco. */
export interface ArenaAccount {
  id: string;
  elo: number;
  rivals: { wins: number; losses: number };
  /** Desistências na fila, para reconhecer o par que repete. Só no servidor. */
  forfeits?: { rival: string; won: boolean; at: number }[];
  /** Para uma pessoa olhar. Só no servidor. */
  review?: ReviewMark;
}

export const ARENA_DEFAULTS: UtServerOptions;

export class Arena {
  constructor(options: UtServerOptions, now: () => number);
  store: { get(id: string): ArenaAccount | undefined };
  register(body: { club: OnlineClub }): { credentials: { playerId: string; secret: string }; profile: ArenaProfile };
  profile(account: ArenaAccount): ArenaProfile;
  liveClub(club: unknown, account: ArenaAccount | null): LiveClub | null;
  judgeLive(winnerId: string | null | undefined, loserId: string | null | undefined, rounds: number, matchId: string): VoidedReason | undefined;
  rankLivePair(a: string | null | undefined, b: string | null | undefined): boolean;
  settleLive(accountId: string, squad: UtCard[], result: OnlineMatchResult, ranked: boolean): OnlineMatchResult['account'] | null;
  close(): Promise<void>;
}
