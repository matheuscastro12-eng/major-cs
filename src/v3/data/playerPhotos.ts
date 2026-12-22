import photos from "../../data/bo3-photos.json";
import liquipediaLocal from "./liquipediaLocal";

const cached = new Set(
  Object.keys(import.meta.glob("/public/players/*.webp")).map((path) =>
    path.slice("/public".length),
  ),
);
const bo3Photos = new Map(
  Object.entries(photos).map(([nick, url]) => [nick.trim().toLowerCase(), url]),
);

/** O UT só usa arquivos empacotados. O Manager mantém o fallback remoto do bo3. */
export function playerPhoto(nick: string, ut: boolean, failed: string[] = []) {
  const key = nick.trim().toLowerCase();
  const url = bo3Photos.get(key);
  const local = url && "/players/" + url.split("/").pop();
  if (local && cached.has(local) && !failed.includes(local)) return local;
  if (!ut) return url && !failed.includes(url) ? url : undefined;
  const alternate = liquipediaLocal[key];
  if (cached.has(alternate) && !failed.includes(alternate)) return alternate;
}
