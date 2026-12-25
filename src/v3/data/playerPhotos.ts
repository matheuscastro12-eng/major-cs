import photos from "../../data/bo3-photos.json" with { type: "json" };
import csmLocal from "./csmLocal.ts";
import liquipediaLocal from "./liquipediaLocal.ts";
import focus from "./photoFocus.json" with { type: "json" };

/** Recortes do bo3.gg que já estavam no jogo sem endereço em bo3-photos.json. */
const bo3Local: Record<string, string> = { freq: "/players/bo3-freq.webp", lash: "/players/bo3-lash.webp", xureba: "/players/bo3-xureba.webp" };
const cached = new Set(
  Object.keys(import.meta.glob("/public/players/*.webp")).map((path) =>
    path.slice("/public".length),
  ),
);
const bo3Photos = new Map(
  Object.entries(photos).map(([nick, url]) => [nick.trim().toLowerCase(), url]),
);

/**
 * Ordem: recorte do bo3 empacotado, retrato do CS Manager, foto da Liquipedia e, só no Manager, a URL remota do
 * bo3. A remota vem por último porque o bo3 troca o hash do arquivo e a antiga passa a dar 404.
 */
export function playerPhoto(nick: string, ut: boolean, failed: string[] = []) {
  const key = nick.trim().toLowerCase();
  const url = bo3Photos.get(key);
  const packed = [url ? "/players/" + url.split("/").pop() : bo3Local[key], csmLocal[key], liquipediaLocal[key]];
  const local = packed.find((p) => p && cached.has(p) && !failed.includes(p));
  if (local) return local;
  return !ut && url && !failed.includes(url) ? url : undefined;
}

/** Foto de evento tem fundo: não serve de camisa nem de rosto recortado, só aparece inteira. */
export const isEventPhoto = (url: string) => url.startsWith("/players/liq-");
/** Só entra como é: nem empresta a camisa a um reforço nem tem o rosto posto na camisa de outro. */
export const isWholePhoto = (url: string) => isEventPhoto(url) || url.startsWith("/players/csm-");

const FOCUS: Record<string, number[]> = focus;
/**
 * Onde está o rosto na foto e que forma ela tem, para o CSS pôr todo rosto no mesmo lugar e do mesmo tamanho.
 * scripts/photo-focus.swift mede; foto que ainda não passou por ele usa o meio-termo da forma dela. ratio: largura sobre altura.
 */
export function framing(url: string, ratio: number) {
  const [x, y, face] = FOCUS[url.slice(9, -5).slice(0, 13)] ?? (isEventPhoto(url) ? [50, 38, 24] : ratio > 1.05 ? [51, 32, 30] : [50, 21, 20]);
  return { "--x": x / 100, "--y": y / 100, "--face": face / 100, "--ratio": ratio } as Record<string, number>;
}
