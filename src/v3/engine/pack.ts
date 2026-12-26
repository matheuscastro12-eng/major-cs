// Guarda um save parado em cerca de um décimo do espaço. Síncrono de propósito: abrir uma carreira não pode ter meio do caminho.
// Repetições viram "volte tanto, copie tanto" (como o LZ4) e os bytes vão de 15 em 15 bits, só em letras que todo navegador grava.

const SIGN = 'LZ1:';
const MIN = 4, WINDOW = 65_535, HASH_BITS = 16;
/** Primeira letra usada: pula os caracteres de controle, e o alcance de 15 bits para antes dos pares substitutos. */
const FIRST = 0x20;

export const isPacked = (text: string): boolean => text.startsWith(SIGN);

export function pack(text: string): string {
  const src = new TextEncoder().encode(text), n = src.length;
  // O pior caso (nada se repete) cabe: um byte de comprimento a cada 255.
  const out = new Uint8Array(n + Math.ceil(n / 255) + 16);
  const last = new Int32Array(1 << HASH_BITS).fill(-1);
  const wordAt = (i: number) => src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24);
  let o = 0, from = 0, i = 0;
  const long = (v: number) => { for (; v >= 255; v -= 255) out[o++] = 255; out[o++] = v; };
  const emit = (to: number, back: number, size: number) => {
    const plain = to - from, copy = size - MIN;
    out[o++] = (Math.min(plain, 15) << 4) | (back ? Math.min(copy, 15) : 0);
    if (plain >= 15) long(plain - 15);
    out.set(src.subarray(from, to), o);
    o += plain;
    if (!back) return;
    out[o++] = back & 255;
    out[o++] = back >> 8;
    if (copy >= 15) long(copy - 15);
  };
  while (i + MIN <= n) {
    const word = wordAt(i), h = Math.imul(word, 2654435761) >>> (32 - HASH_BITS), at = last[h];
    last[h] = i;
    if (at < 0 || i - at > WINDOW || wordAt(at) !== word) { i++; continue; }
    let size = MIN;
    while (i + size < n && src[at + size] === src[i + size]) size++;
    emit(i, i - at, size);
    i += size;
    from = i;
  }
  emit(n, 0, 0);

  const parts: string[] = [`${SIGN}${n}.${o}:`];
  let bits = 0, held = 0, chunk: number[] = [];
  for (let k = 0; k < o; k++) {
    held = (held << 8) | out[k];
    bits += 8;
    if (bits >= 15) {
      bits -= 15;
      chunk.push(FIRST + ((held >>> bits) & 0x7fff));
      held &= (1 << bits) - 1;
      if (chunk.length === 8192) { parts.push(String.fromCharCode(...chunk)); chunk = []; }
    }
  }
  if (bits) chunk.push(FIRST + ((held << (15 - bits)) & 0x7fff));
  parts.push(String.fromCharCode(...chunk));
  return parts.join('');
}

/** Texto que não está compactado volta como veio. Compactado e estragado também: quem lê decide que não abre. */
export function unpack(text: string): string {
  if (!isPacked(text)) return text;
  try {
    const head = text.indexOf(':', SIGN.length), [size, packed] = text.slice(SIGN.length, head).split('.').map(Number);
    if (!(size >= 0 && packed > 0) || text.length - head - 1 !== Math.ceil((packed * 8) / 15)) return text;
    const src = new Uint8Array(packed), out = new Uint8Array(size);
    let bits = 0, held = 0, k = 0;
    for (let i = head + 1; i < text.length; i++) {
      held = (held << 15) | (text.charCodeAt(i) - FIRST);
      bits += 15;
      while (bits >= 8 && k < packed) { bits -= 8; src[k++] = (held >>> bits) & 255; }
      held &= (1 << bits) - 1;
    }
    let i = 0, o = 0;
    const long = (v: number) => { if (v < 15) return v; for (let b = 255; b === 255;) v += b = src[i++]; return v; };
    while (i < packed) {
      const token = src[i++], plain = long(token >> 4);
      out.set(src.subarray(i, i + plain), o);
      i += plain;
      o += plain;
      if (i >= packed) break;
      const back = src[i] | (src[i + 1] << 8);
      i += 2;
      const copy = long(token & 15) + MIN;
      if (!back || back > o || o + copy > size) return text;
      for (let c = 0; c < copy; c++, o++) out[o] = out[o - back];
    }
    return o === size ? new TextDecoder('utf-8', { fatal: true }).decode(out) : text;
  } catch {
    return text;
  }
}
