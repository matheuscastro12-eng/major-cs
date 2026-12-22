export interface UtServerOptions {
  vetoTurnMs?: number;
  freezeMs?: number;
  timeoutMs?: number;
  timeoutsPerTeam?: number;
  tickMs?: number;
  /** Segundos de jogo por segundo real. */
  simSpeed?: number;
  queueTimeoutMs?: number;
  reconnectGraceMs?: number;
  maxRooms?: number;
}

export interface UtServerHandle {
  port: number;
  url: string;
  stats(): { rooms: number; queue: number; clients: number };
  close(): Promise<void>;
}

export function startUtMatchServer(port?: number, options?: UtServerOptions): Promise<UtServerHandle>;
