import photos from "../../data/bo3-photos.json" with { type: "json" };
import liquipediaLocal from "./liquipediaLocal.ts";

const cached = new Set(
  Object.keys(import.meta.glob("/public/players/*.webp")).map((path) =>
    path.slice("/public".length),
  ),
);
const bo3Photos = new Map(
  Object.entries(photos).map(([nick, url]) => [nick.trim().toLowerCase(), url]),
);

/**
 * Ordem: recorte do bo3 empacotado, foto da Liquipedia empacotada e, só no Manager, a URL remota do
 * bo3. A remota vem por último porque o bo3 troca o hash do arquivo e a antiga passa a dar 404.
 */
export function playerPhoto(nick: string, ut: boolean, failed: string[] = []) {
  const key = nick.trim().toLowerCase();
  const url = bo3Photos.get(key);
  const packed = [url && "/players/" + url.split("/").pop(), liquipediaLocal[key]];
  const local = packed.find((p) => p && cached.has(p) && !failed.includes(p));
  if (local) return local;
  return !ut && url && !failed.includes(url) ? url : undefined;
}

/** Foto de evento tem fundo: não serve de camisa nem de rosto recortado, só aparece inteira. */
export const isEventPhoto = (url: string) => url.startsWith("/players/liq-");
