// O save viaja num envelope: quem mandou, quando e o texto do save como ele está no aparelho, letra por letra.
import { encodeCloudPayload } from "./cloudCodec";

export interface Head {
  /** "Chrome 143, Windows" */
  device: string;
  /** Relógio do aparelho que mandou, em ms. */
  when: number;
}

const OPEN = '{"rtm":1,"head":',
  SPLIT = ',"save":';

/** save é o texto gravado no aparelho, em JSON. */
export const wrap = ({ device, when }: Head, save: string): string => `${OPEN}${JSON.stringify({ device, when })}${SPLIT}${save}}`;

/** "newer": gravado por um jogo mais novo que este. null: não dá para ler. */
export function unwrap(data: string): { head: Head; save: string } | "newer" | null {
  const cut = data.indexOf(SPLIT);
  try {
    // Aspas dentro do nome do aparelho saem escapadas, então a primeira quebra é sempre a do envelope.
    if (data.startsWith(OPEN) && cut > 0 && data.endsWith("}")) return { head: JSON.parse(data.slice(OPEN.length, cut)) as Head, save: data.slice(cut + SPLIT.length, -1) };
    const box = JSON.parse(data) as { rtm?: unknown; head?: Head; save?: unknown } | null;
    if (typeof box?.rtm === "number" && box.rtm > 1) return "newer";
    // Alguém no caminho rearrumou o JSON: vale o conteúdo.
    return box?.rtm === 1 && box.head && box.save !== undefined ? { head: box.head, save: JSON.stringify(box.save) } : null;
  } catch {
    return null;
  }
}

/** Marca curta de um texto, para saber se ele mudou. Não serve de segredo. */
export function print(text: string): string {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length.toString(36)}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** Limite do servidor para um save, em bytes, já fora da compressão. */
export const SAVE_LIMIT = 2_000_000;
export const sizeOf = (text: string) => new TextEncoder().encode(text).byteLength;

/** data null: a conta não tem este save. "same": continua na versão que o aparelho já conhece. */
export interface Pulled {
  at: number;
  data: string | null | "same";
}
/** Lápide ou slot nunca usado: não há save, mas a versão vale para o próximo envio. */
const pulled = (d: Record<string, unknown>): Pulled => ({ at: Number(d.updatedAt) || 0, data: typeof d.data === "string" && d.data ? d.data : null });

export class CloudError extends Error {
  /** HTTP, ou 0 quando nem chegou ao servidor. */
  readonly status: number;
  /** O servidor pediu para esperar, em ms. */
  readonly wait: number;
  /** 409: o que está na conta. */
  readonly there?: Pulled;
  constructor(status: number, wait = 0, there?: Pulled) {
    super(`cloud-save ${status}`);
    this.status = status;
    this.wait = wait;
    this.there = there;
  }
}

const TIMEOUT = 45_000;
/** O navegador só garante pedido depois de fechar a aba até este tamanho. */
const KEEPALIVE_LIMIT = 60_000;

async function call(body: Record<string, unknown>, leaving = false): Promise<Record<string, unknown>> {
  const text = JSON.stringify(body);
  let r: Response;
  try {
    r = await fetch("/api/cloud-save", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: text,
      keepalive: leaving && text.length < KEEPALIVE_LIMIT,
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch {
    throw new CloudError(0);
  }
  if (!r.ok) {
    const now = r.status === 409 ? ((await r.json().catch(() => null)) as Record<string, unknown> | null) : null;
    throw new CloudError(r.status, (Number(r.headers.get("retry-after")) || 0) * 1000, now && "data" in now ? pulled(now) : undefined);
  }
  try {
    return (await r.json()) as Record<string, unknown>;
  } catch {
    // Resposta cortada no meio, ou uma página no lugar da API.
    throw new CloudError(0);
  }
}

export async function pullSave(token: string, slot: string, since: number): Promise<Pulled> {
  const d = await call({ action: "pull", token, slot, since });
  return d.unchanged === true ? { at: Number(d.updatedAt) || 0, data: "same" } : pulled(d);
}

/** base é a versão de que este save descende: se a conta já andou, o servidor recusa com 409 e nada muda lá. */
export async function pushSave(token: string, slot: string, data: string, base: number, leaving = false): Promise<number> {
  const now = Date.now(),
    d = await call({ action: "push", token, slot, base, updatedAt: now, ...(await encodeCloudPayload(data)) }, leaving);
  return Number(d.updatedAt) || now;
}
