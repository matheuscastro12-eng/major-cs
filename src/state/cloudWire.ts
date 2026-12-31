// O save viaja num envelope: quem mandou, quando e o texto do save como ele está no aparelho, letra por letra.
import { decodeCloudPayload, encodeCloudPayload, hashCloudPayload, opensGzip } from "./cloudCodec";
import type { CloudWirePayload } from "./cloudCodec";
import { applyDelta, makeDelta, OPEN, SPLIT } from "./cloudDelta";

export interface Head {
  /** "Chrome 143, Windows" */
  device: string;
  /** Relógio do aparelho que mandou, em ms. */
  when: number;
}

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
async function pulled(d: Record<string, unknown>): Promise<Pulled> {
  const at = Number(d.updatedAt) || 0;
  if (typeof d.data !== "string" || !d.data) return { at, data: null };
  try {
    return { at, data: await decodeCloudPayload(d as unknown as CloudWirePayload) };
  } catch {
    // Chegou estragado: é o mesmo que não ter chegado.
    throw new CloudError(0);
  }
}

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
  const text = JSON.stringify(opensGzip() ? { ...body, accept: "gzip-base64" } : body);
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
    throw new CloudError(r.status, (Number(r.headers.get("retry-after")) || 0) * 1000, now && "data" in now ? await pulled(now) : undefined);
  }
  try {
    return (await r.json()) as Record<string, unknown>;
  } catch {
    // Resposta cortada no meio, ou uma página no lugar da API.
    throw new CloudError(0);
  }
}

const answered = async (d: Record<string, unknown>): Promise<Pulled> => (d.unchanged === true ? { at: Number(d.updatedAt) || 0, data: "same" } : pulled(d));

export async function pullSave(token: string, slot: string, since: number): Promise<Pulled> {
  const d = await call({ action: "pull", token, slot, since });
  return answered(d);
}

interface Ask {
  slot: string;
  since: number;
  done: (p: Pulled | Promise<Pulled>) => void;
  fail: (e: unknown) => void;
}
/** O tempo de os pedidos da mesma conferência se juntarem: cada save passa antes pelo cadeado do navegador. */
const TOGETHER = 20;
const asks = new Map<string, Ask[]>();

/** Como pullSave, mas quem pergunta na mesma hora divide um pedido só. Ao abrir, o jogo confere os oito saves da conta. */
export const pullTogether = (token: string, slot: string, since: number): Promise<Pulled> =>
  new Promise((done, fail) => {
    const group = asks.get(token);
    if (group) return void group.push({ slot, since, done, fail });
    asks.set(token, [{ slot, since, done, fail }]);
    setTimeout(() => {
      const all = asks.get(token)!;
      asks.delete(token);
      void ask(token, all);
    }, TOGETHER);
  });

async function ask(token: string, all: Ask[]): Promise<void> {
  const alone = (x: Ask) => x.done(pullSave(token, x.slot, x.since));
  if (all.length < 2) return all.forEach(alone);
  let saves: unknown;
  try {
    ({ saves } = await call({ action: "pull-many", token, saves: all.map(({ slot, since }) => ({ slot, since })) }));
  } catch (e) {
    // 400: servidor de antes do pedido em conjunto.
    if (!(e instanceof CloudError && e.status === 400)) return all.forEach((x) => x.fail(e));
  }
  const found = new Map((Array.isArray(saves) ? (saves as Record<string, unknown>[]) : []).map((d) => [d.slot, d]));
  for (const x of all) {
    const d = found.get(x.slot);
    // Sem resposta para este, ou grande demais para vir com os outros: busca sozinho.
    if (!d || d.later) alone(x);
    else x.done(answered(d));
  }
}

/** Abaixo disto o save inteiro já é pequeno. */
const DELTA_FROM = 4_000;

/** O que mudou desde from, pronto para enviar. null: não compensa, ou este navegador não sabe conferir. */
async function deltaOf(from: string, data: string): Promise<Record<string, unknown> | null> {
  if (data.length < DELTA_FROM) return null;
  try {
    const ops = makeDelta(from, data);
    // Aqui a receita ainda pode ser conferida contra os dois textos. Se um dia falhar, vai o save inteiro.
    if (applyDelta(from, ops, data.length) !== data) return null;
    const [{ data: delta, ...how }, hash] = await Promise.all([encodeCloudPayload(JSON.stringify(ops)), hashCloudPayload(data)]);
    // O save inteiro viaja com cerca de um quinto do tamanho aberto. Perto disso, a receita não vale o trabalho do servidor.
    return hash && delta.length < data.length / 8 ? { delta, ...how, hash } : null;
  } catch {
    return null;
  }
}
/** Recusas que o save inteiro também receberia, ou que pedem para esperar. */
const FINAL = [0, 401, 403, 409, 429];

/**
 * base é a versão de que este save descende: se a conta já andou, o servidor recusa com 409 e nada muda lá.
 * from é o texto do save nessa versão, sem o envelope: com ele vai só o que mudou, e o save inteiro se o servidor não aceitar.
 */
export async function pushSave(token: string, slot: string, data: string, base: number, leaving = false, from?: string): Promise<number> {
  const send = async (body: Record<string, unknown>) => {
    const now = Date.now(),
      d = await call({ token, slot, base, updatedAt: now, ...body }, leaving);
    return Number(d.updatedAt) || now;
  };
  const delta = from !== undefined && base > 0 && data ? await deltaOf(from, data) : null;
  if (delta) {
    try {
      return await send({ action: "push-delta", ...delta });
    } catch (e) {
      if (!(e instanceof CloudError) || FINAL.includes(e.status)) throw e;
    }
  }
  return send({ action: "push", ...(await encodeCloudPayload(data)) });
}
