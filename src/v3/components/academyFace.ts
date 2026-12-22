// Traços do retrato ilustrado: só dependem do nick. Clube, data e ordem da lista não entram.
export const FACE_VERSION = "rtm-face-v1";

/** FNV-1a de 32 bits sobre os bytes UTF-8. */
export function fnv1a(text: string) {
  let h = 2166136261;
  for (const byte of new TextEncoder().encode(text))
    h = Math.imul(h ^ byte, 16777619);
  return h >>> 0;
}

export const FACE_SIZES = {
  rosto: 6,
  pele: 8,
  cabelo: 12,
  cor: 6,
  sobrancelha: 5,
  olho: 4,
  expressao: 4,
  barba: 6,
} as const;
export type FaceTraits = Record<keyof typeof FACE_SIZES, number>;

/** `fallback` é o id persistente do jogador, usado só quando o nick vem vazio. */
export function faceTraits(nick: string, fallback = ""): FaceTraits {
  const id = nick.normalize("NFKC").trim().toLowerCase() || fallback,
    key = `${FACE_VERSION}|${id}`;
  return Object.fromEntries(
    Object.entries(FACE_SIZES).map(([name, size]) => [
      name,
      fnv1a(`${key}|${name}`) % size,
    ]),
  ) as FaceTraits;
}
