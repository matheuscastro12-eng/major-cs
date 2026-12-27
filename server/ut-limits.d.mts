import type { IncomingMessage } from 'node:http';

export class TokenBuckets {
  constructor(capacity: number, refillMs: number, now?: () => number);
  readonly buckets: Map<string, { tokens: number; at: number }>;
  take(key: string, cost?: number): boolean;
  waitSec(key: string, cost?: number): number;
  sweep(): void;
}

export function clientIp(request: IncomingMessage, trustProxy: boolean): string;
