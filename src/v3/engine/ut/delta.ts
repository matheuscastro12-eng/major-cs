// Atualizações por diferença. O servidor compara a visão nova com a última que o jogador recebeu e manda só o que mudou.

/** Diferença entre dois objetos ou listas de mesmo tamanho. As três partes são opcionais. */
export interface Patch {
  /** Valores novos, inteiros. */
  s?: Record<string, unknown>;
  /** Diferenças dentro de objetos e listas que continuam no lugar. */
  o?: Record<string, Patch>;
  /** Chaves que sumiram. null é valor legítimo no protocolo, então a remoção vai à parte. */
  d?: string[];
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null;

/**
 * Cópia pronta para JSON, com três casas decimais: sem undefined, NaN ou -0. Os dois lados guardam esta forma, então a
 * comparação nunca acumula erro de arredondamento. Com base, a cópia anterior, o que não mudou volta como a mesma
 * referência: diff pula essas partes, e o servidor não junta lixo a cada envio.
 */
export function compact<T>(value: T, base?: unknown): T {
  if (typeof value === 'number') return (Number.isFinite(value) ? Math.round(value * 1000) / 1000 + 0 : null) as T;
  if (!isObject(value)) return value;
  const old = isObject(base) && Array.isArray(base) === Array.isArray(value) ? base : undefined;
  if (Array.isArray(value)) {
    const list = value.map((v, i) => compact(v ?? null, old?.[i]));
    return (old && old.length === list.length && list.every((v, i) => v === old[i]) ? old : list) as T;
  }
  const copy: Json = {};
  let equal = !!old;
  let size = 0;
  for (const key in value) {
    if (value[key] === undefined) continue;
    copy[key] = compact(value[key], old?.[key]);
    if (equal && copy[key] !== old![key]) equal = false;
    size++;
  }
  return (equal && Object.keys(old!).length === size ? old : copy) as T;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

/** Vale descer? Lista que andou uma posição (abates, falas) é mais barata inteira. */
function mergeable(a: unknown, b: unknown): b is Json {
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  if (!Array.isArray(a) || !Array.isArray(b)) return true;
  return a.length === b.length && a.length > 0 && a.every((v, i) => isObject(v) && isObject(b[i]) && v.id === (b[i] as Json).id);
}

/** Recebe valores já compactados. null quando nada mudou. */
export function diff(prev: object, next: object): Patch | null {
  const [a, b] = [prev as Json, next as Json];
  const patch: Patch = {};
  for (const key of Object.keys(b)) {
    if (Object.hasOwn(a, key) && a[key] === b[key]) continue;
    if (Object.hasOwn(a, key) && mergeable(a[key], b[key])) {
      const inner = diff(a[key] as Json, b[key]);
      if (inner) (patch.o ??= {})[key] = inner;
    } else if (!Object.hasOwn(a, key) || !same(a[key], b[key])) {
      (patch.s ??= {})[key] = b[key];
    }
  }
  for (const key of Object.keys(a)) if (!Object.hasOwn(b, key)) (patch.d ??= []).push(key);
  return patch.s || patch.o || patch.d ? patch : null;
}

/** Não altera base: o que não mudou é a mesma referência, bom para o React. */
export function applyPatch<T extends object>(base: T, patch: Patch): T {
  const next = (Array.isArray(base) ? [...base] : { ...base }) as Json;
  for (const key of patch.d ?? []) delete next[key];
  if (patch.s) Object.assign(next, patch.s);
  for (const [key, inner] of Object.entries(patch.o ?? {})) next[key] = applyPatch(next[key] as object, inner);
  return next as T;
}
