export interface UtServerOptions {
  vetoTurnMs?: number;
  freezeMs?: number;
  timeoutMs?: number;
  timeoutsPerTeam?: number;
  resumeMs?: number;
  tickMs?: number;
  /** Segundos de jogo por segundo real. */
  simSpeed?: number;
  queueTimeoutMs?: number;
  /** Espera na fila até oferecer adversários da Arena. */
  arenaOfferMs?: number;
  reconnectGraceMs?: number;
  /** Relógio parado por mais que isto: o servidor travou, e quem cair por causa disso não perde. */
  stallMs?: number;
  maxRooms?: number;
  maxClients?: number;
  maxClientsPerIp?: number;
  lobbyTtlMs?: number;
  finishedTtlMs?: number;
  idleClientMs?: number;
  heartbeatMs?: number;
  gcMs?: number;
  /** Conexão HTTP parada fecha depois deste tempo. */
  keepAliveMs?: number;
  messageBurst?: number;
  messageRefillMs?: number;
  requestBurst?: number;
  requestRefillMs?: number;
  registerBurst?: number;
  registerRefillMs?: number;
  /** Usa o último item de X-Forwarded-For como IP. Só atrás de um proxy seu. */
  trustProxy?: boolean;
  /** Relógio de parede: semana, suíço, limites e limpeza. */
  now?: () => number;

  // Arena
  /** Pasta das contas. Sem ela, tudo fica na memória. */
  dataDir?: string | null;
  saveDelayMs?: number;
  maxAccounts?: number;
  attackEnergy?: number;
  attackRefillMs?: number;
  opponentCooldownMs?: number;
  livePairCooldownMs?: number;
  maxPendingSims?: number;
}

export interface UtServerStats {
  rooms: number;
  queue: number;
  clients: number;
  accounts: number;
}

/** Corpo de GET /health. */
export interface UtServerHealth extends UtServerStats {
  ok: true;
  pendingSims: number;
  uptimeSec: number;
  memory: { rssMb: number; heapUsedMb: number };
  storage: 'MEMORIA' | 'DISCO' | 'FALHA';
}

export interface UtServerHandle {
  port: number;
  url: string;
  stats(): UtServerStats;
  /** Fecha as conexões e grava as contas pendentes. */
  close(): Promise<void>;
}

export function startUtMatchServer(port?: number, options?: UtServerOptions): Promise<UtServerHandle>;
