import photos from "../../data/bo3-photos.json" with { type: "json" };
import csmLocal from "./csmLocal.ts";
import driveLocal, { plainNick } from "./driveLocal.ts";
import liquipediaLocal from "./liquipediaLocal.ts";
import focus from "./photoFocus.json" with { type: "json" };

/** Recortes do bo3.gg guardados pelo nick: não têm endereço em bo3-photos.json, ou o endereço de lá já não responde. */
const bo3Local = byNick("bo3", "ax1le desh destiny freq gbb lash nafany pepe proshow tomate xureba");
/** Fotos de evento do Wikimedia Commons, com licença livre (autores em CREDITS.md). */
const commonsLocal = byNick("cc", "adren dev1ce stewie2k");
const cached = new Set(
  Object.keys(import.meta.glob("/public/players/*.webp")).map((path) =>
    path.slice("/public".length),
  ),
);
const bo3Photos = new Map(
  Object.entries(photos).map(([nick, url]) => [nick.trim().toLowerCase(), url]),
);

function byNick(source: string, nicks: string): Record<string, string> {
  return Object.fromEntries(nicks.split(" ").map((nick) => [nick, `/players/${source}-${nick}.webp`]));
}

/**
 * Ordem: recorte do bo3, retrato da coleção, do CS Manager, foto da Liquipedia e do Commons. Só vale o que está no pacote: o bo3
 * troca o nome dos arquivos, e o endereço antigo deixava o jogador sem foto e sem retrato até a rede desistir.
 */
export function playerPhoto(nick: string, failed: string[] = []) {
  const key = nick.trim().toLowerCase();
  const url = bo3Photos.get(key);
  const packed = [url && "/players/" + url.split("/").pop(), bo3Local[key], driveLocal[key], csmLocal[key], liquipediaLocal[key], commonsLocal[key]];
  return packed.find((p) => p && cached.has(p) && !failed.includes(p)) || undefined;
}

/** Foto de evento tem fundo: não serve de camisa nem de rosto recortado, só aparece inteira. */
export const isEventPhoto = (url: string) => /^\/players\/(liq|cc)-/.test(url);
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

const staff = new Set(Object.keys(import.meta.glob("/public/staff/*.webp")).map((path) => path.slice("/public".length)));
/** Retrato do técnico, quando há um. */
export function staffPhoto(nick?: string) {
  const url = nick && `/staff/${plainNick(nick)}.webp`;
  return url && staff.has(url) ? url : undefined;
}
