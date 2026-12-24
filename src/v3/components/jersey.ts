// De quem é a camisa: clube de origem de cada foto e o corpo que veste os reforços.
import { isEventPhoto, playerPhoto } from "../data/playerPhotos";
import { REAL_CLUBS, getClubById } from "../data/realTeams";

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
    .find((url) => url && !isEventPhoto(url));

const kits = new Map<string, boolean>();
/** A foto dele é de outro clube e há camisa do atual para vestir. */
export function inNewKit(nick: string, clubId: string): boolean {
  const id = `${clubId}|${key(nick)}`;
  let yes = kits.get(id);
  if (yes === undefined) {
    const own = playerPhoto(nick, false),
      from = shirtClub(nick);
    yes = !!own && !isEventPhoto(own) && !!from && from !== clubId && !!shirtPhoto(clubId);
    kits.set(id, yes);
  }
  return yes;
}
