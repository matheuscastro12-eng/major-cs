// O que mudou de um save para o outro. Um dia de carreira mexe em 1 KB de um save de 1 MB: em vez do texto inteiro, vai a
// receita para montá-lo a partir da versão que a conta já tem. O servidor confere o resultado pelo SHA-256 antes de gravar.
// Este arquivo roda nos dois lados: nada aqui pode depender do navegador nem do Node.

/** Dois números copiam um trecho da base (salto desde o fim da cópia anterior, tamanho). Um texto entra como está. */
export type DeltaOps = (number | string)[];

const RUN = 16,
  STEP = 8,
  HASH_BITS = 18,
  MULT = 0x01000193;

export function makeDelta(from: string, to: string): DeltaOps {
  const ops: DeltaOps = [],
    slots = new Int32Array(1 << HASH_BITS).fill(-1),
    slotOf = (h: number) => Math.imul(h ^ (h >>> 15), 2654435761) >>> (32 - HASH_BITS);
  let top = 1;
  for (let i = 1; i < RUN; i++) top = Math.imul(top, MULT);
  const hashAt = (text: string, at: number) => {
    let h = 0;
    for (let i = at; i < at + RUN; i++) h = (Math.imul(h, MULT) + text.charCodeAt(i)) | 0;
    return h;
  };
  const same = (at: number, i: number) => {
    if (at < 0 || at + RUN > from.length) return false;
    for (let k = 0; k < RUN; k++) if (from.charCodeAt(at + k) !== to.charCodeAt(i + k)) return false;
    return true;
  };
  for (let i = 0; i + RUN <= from.length; i += STEP) {
    const s = slotOf(hashAt(from, i));
    if (slots[s] < 0) slots[s] = i;
  }
  /** plain: começo do que ainda não foi escrito. next: onde a última cópia parou na base. */
  let plain = 0,
    next = 0,
    i = 0,
    h = to.length >= RUN ? hashAt(to, 0) : 0;
  while (i + RUN <= to.length) {
    // Um valor trocado pelo de mesmo tamanho: a base continua logo adiante. Só depois procura no resto dela.
    let at = next + i - plain;
    if (!same(at, i)) at = slots[slotOf(h)];
    if (!same(at, i)) {
      if (i + RUN < to.length) h = (Math.imul(h - Math.imul(to.charCodeAt(i), top), MULT) + to.charCodeAt(i + RUN)) | 0;
      i++;
      continue;
    }
    let start = i,
      end = i + RUN,
      a = at,
      b = at + RUN;
    while (start > plain && a > 0 && from.charCodeAt(a - 1) === to.charCodeAt(start - 1)) {
      start--;
      a--;
    }
    while (end < to.length && b < from.length && from.charCodeAt(b) === to.charCodeAt(end)) {
      end++;
      b++;
    }
    if (start > plain) ops.push(to.slice(plain, start));
    ops.push(a - next, end - start);
    plain = i = end;
    next = b;
    if (i + RUN <= to.length) h = hashAt(to, i);
  }
  if (plain < to.length) ops.push(to.slice(plain));
  return ops;
}

/** Lança se a receita não serve para esta base. limit: tamanho máximo do resultado, em letras. */
export function applyDelta(from: string, ops: unknown, limit: number): string {
  if (!Array.isArray(ops)) throw new Error('receita inválida');
  const parts: string[] = [];
  let next = 0,
    total = 0;
  for (let i = 0; i < ops.length; i++) {
    const op: unknown = ops[i];
    let part: string;
    if (typeof op === 'string') part = op;
    else {
      const size: unknown = ops[++i],
        at = next + (op as number);
      if (!Number.isSafeInteger(op) || !Number.isSafeInteger(size) || at < 0 || (size as number) < 1 || at + (size as number) > from.length) throw new Error('receita inválida');
      next = at + (size as number);
      part = from.slice(at, next);
    }
    total += part.length;
    if (total > limit) throw new Error('save grande demais');
    parts.push(part);
  }
  return parts.join('');
}

/** O começo e a quebra do envelope da nuvem: cloudWire.ts escreve, e o servidor acha o save dentro dele. */
export const OPEN = '{"rtm":1,"head":',
  SPLIT = ',"save":';
/** O save dentro do envelope, letra por letra. null: não é um envelope como o jogo o escreve. */
export function insideOf(envelope: string): string | null {
  const cut = envelope.indexOf(SPLIT);
  return envelope.startsWith(OPEN) && cut > 0 && envelope.endsWith('}') ? envelope.slice(cut + SPLIT.length, -1) : null;
}
