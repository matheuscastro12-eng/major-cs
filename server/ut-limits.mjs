// Limites do servidor de UT: baldes de fichas e o IP de quem chama. Nada aqui usa timer próprio.

/** Balde de fichas por chave. Guarda dois números por chave e esquece quem já encheu de novo. */
export class TokenBuckets {
  /** capacity: rajada aceita. refillMs: tempo para voltar uma ficha. */
  constructor(capacity, refillMs, now = Date.now) {
    Object.assign(this, { capacity, refillMs, now });
    this.buckets = new Map();
  }

  level(key) {
    const bucket = this.buckets.get(key);
    return bucket ? Math.min(this.capacity, bucket.tokens + (this.now() - bucket.at) / this.refillMs) : this.capacity;
  }

  /** false quando acabaram as fichas. A recusa não gasta nada. */
  take(key, cost = 1) {
    const tokens = this.level(key);
    if (tokens < cost) return false;
    this.buckets.set(key, { tokens: tokens - cost, at: this.now() });
    return true;
  }

  /** Segundos até caber mais um pedido deste custo. */
  waitSec(key, cost = 1) {
    return Math.max(0, Math.ceil(((cost - this.level(key)) * this.refillMs) / 1000));
  }

  sweep() {
    for (const key of this.buckets.keys()) if (this.level(key) >= this.capacity) this.buckets.delete(key);
  }
}

/**
 * Endereço que conta para os limites. Atrás de um proxy só vale o último item do X-Forwarded-For, que é o que o proxy
 * escreveu: os anteriores quem escreve é o cliente. IPv6 conta por /64, o bloco que cada assinante recebe.
 */
export function clientIp(request, trustProxy) {
  const forwarded = trustProxy ? String(request.headers['x-forwarded-for'] ?? '').split(',').pop().trim() : '';
  const address = (forwarded || request.socket.remoteAddress || 'desconhecido').replace(/^::ffff:(?=\d+\.)/, '');
  if (!address.includes(':')) return address;
  const [head, tail = ''] = address.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail.split(':').filter(Boolean);
  const full = address.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return full.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, '')).join(':');
}
