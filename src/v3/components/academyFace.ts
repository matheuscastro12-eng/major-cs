// Traços do retrato ilustrado: só dependem do nick. Clube, data e ordem da lista não entram.
// Quem criou o jogador escolheu os traços à mão: aí é a escolha que vale.
import type { FacialHair, HairColor, HairStyle, HeadsetStyle, SkinTone, SoloAppearance } from "../engine/solo/types";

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

// ─── O rosto escolhido na criação ────────────────────────────────────────────

const SKIN: Record<SkinTone, number> = { CLARA: 0, ROSADA: 1, MEDIA: 2, DOURADA: 3, MORENA: 4, PARDA: 5, ESCURA: 6, NEGRA: 7 };
const CUT: Record<HairStyle, number> = {
  RASPADO: 0, CURTO: 1, TOPETE: 2, FRANJA: 3, CACHEADO: 4, MOICANO: 5, LONGO: 6, DEGRADE: 7, ESPETADO: 8, PENTEADO: 9, REPARTIDO: 10, CRESPO: 11, COQUE: 12, BONE: 13,
};
const COLOR: Record<HairColor, number> = { PRETO: 0, CASTANHO: 2, CASTANHO_CLARO: 3, LOIRO: 4, RUIVO: 5, PLATINADO: 6, AZUL: 7 };
const BEARD: Record<FacialHair, number> = { NENHUM: 0, BARBA_CURTA: 3, BARBA_CHEIA: 4, CAVANHAQUE: 5, BIGODE: 6 };
/** Formato, sobrancelha, olho, boca e cor da íris de cada rosto que a criação oferece (FACE_COUNT). */
export const FACE_PRESETS = [
  [0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [2, 2, 2, 2, 2], [3, 0, 2, 3, 1], [4, 4, 3, 2, 0], [5, 3, 0, 1, 3], [2, 1, 1, 3, 0], [1, 2, 3, 0, 2],
] as const;

export interface DrawnFace extends FaceTraits {
  iris: number;
  /** Cor da barba e da sobrancelha: quem pinta o cabelo não pinta as duas. */
  pelo: number;
  headset: HeadsetStyle;
}
/** O que vai para o desenho: o rosto escolhido ou, para quem não escolheu, o que o nick dá. */
export function drawnFace(nick: string, fallback = "", look?: SoloAppearance): DrawnFace {
  if (look?.face === undefined) {
    const f = faceTraits(nick, fallback);
    return { ...f, iris: (f.olho + f.cor) % 4, pelo: f.cor, headset: "CLASSICO" };
  }
  const [rosto, sobrancelha, olho, expressao, iris] = FACE_PRESETS[look.face % FACE_PRESETS.length],
    pele = SKIN[look.skinTone],
    cor = COLOR[look.hairColor];
  return {
    rosto, pele, cabelo: CUT[look.hairStyle], cor, sobrancelha, olho, expressao, barba: BEARD[look.facialHair],
    iris: pele > 4 ? 0 : iris, pelo: cor > 5 ? 1 : cor, headset: look.headsetStyle,
  };
}
