// De quem é a camisa: clube de origem de cada foto e o corpo que veste os reforços.
import { isWholePhoto, playerPhoto } from "../data/playerPhotos";
import { CIRCUIT, REAL_CLUBS, getClubById } from "../data/realTeams";

const key = (s: string) => s.trim().toLowerCase();
// Prefer portraits with a confirmed shirt when a starter's photo predates a move.
const preferred: Record<string, string> = {
  spirit: "donk",
  furia: "fallen",
  vitality: "zywoo",
  navi: "aleksib",
};
/** Clube da camisa que aparece na foto de cada um. */
const origin = new Map(REAL_CLUBS.flatMap((c) => c.players.map((p) => [key(p.nick), c.id] as const)));
export const shirtClub = (nick: string): string | undefined => origin.get(key(nick));

/** Foto de estúdio de um titular do clube: é o corpo com a camisa dele, para o rosto de quem chegou. */
export const shirtPhoto = (clubId: string, bad: string[] = []): string | undefined =>
  getClubById(clubId)
    ?.players.filter((p) => p.isStarter)
    .sort((a, b) => Number(key(b.nick) === preferred[clubId]) - Number(key(a.nick) === preferred[clubId]))
    .map((p) => playerPhoto(p.nick, false, bad))
    .sort((a, b) => Number(!!b?.startsWith("/")) - Number(!!a?.startsWith("/")))
    .find((url) => url && !isWholePhoto(url));

const OWN_PHOTO = new Set([
  // Entraram em 24/12/2026, com o resto do circuito.
  "betboom", "fut", "1win", "nip", "100thieves", "fnatic", "eternalfire", "hotu", "sinners", "luminosity", "magic", "sangal", "jijiehao",
  "k27", "nrg", "galorys", "shinden", "bountyhunters",
  // O corpo que emprestariam veste a camisa de onde o titular jogava antes: MIBR sairia de HEROIC, FaZe sairia de Liquid.
  "mibr", "heroic", "faze", "falcons", "legacy", "astralis", "liquid", "big",
  // Trocaram de nome depois da foto: a camisa ainda é a da Sharks e a da 3DMAX.
  "sharks", "3dmax",
]);
const wearsOwnPhoto = (clubId?: string): boolean => !!clubId && (OWN_PHOTO.has(clubId) || clubId in CIRCUIT);
/** Quem chega a um clube destes, ou sai de um, aparece com a própria foto. O escudo ao lado diz onde ele joga. */
export const keepsOwnPhoto = (nick: string, clubId: string): boolean => wearsOwnPhoto(clubId) || wearsOwnPhoto(shirtClub(nick));

/** Veio de outro clube: a foto dele é a de antes, e o escudo do atual aparece ao lado do rosto. */
export function hasMoved(nick: string, clubId: string): boolean {
  const from = shirtClub(nick);
  return !!from && from !== clubId && !!getClubById(clubId)?.logoUrl;
}
