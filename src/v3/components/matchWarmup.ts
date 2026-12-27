// Adianta o que a partida vai pedir enquanto a pessoa ainda está no pré-jogo ou no veto.
import { assetUrl } from "../assets";
import { preloadMatchAudio } from "../audio/soundEngine";
import { stageArt } from "../data/tournaments";
import type { VenueThemeId } from "../data/tournaments";
import { sceneSignal } from "../engine/matchLoad";
import type { MapId } from "../types";
import { readScreen, sceneQuality } from "./viewPrefs";

export const loadLive = () => import("./LiveMatchScreen");

/** Do mapa: o que o minimapa usa, e o que só a cena 3D pede. */
const FLAT = [".bin", "_meta.json", "_engine.bin", "_nav.json"],
  SCENE = ["_dress.bin", "_gi.bin", "_wear.webp", "_light.bin", "_gi.webp", "_shape.bin", "_solids.bin", "_radar.png"];
/** Mesma quebra do CSS da entrada dos times: em pé, a arena tem outro enquadramento. */
export const TALL = "(max-width: 760px), (orientation: portrait)";
export const arenaImage = (venueId: VenueThemeId) => `/art/arena/${stageArt(venueId)}${window.matchMedia(TALL).matches ? "-tall" : ""}.webp`;

/** Um grupo só começa quando o de cima acabou: numa conexão lenta, o que já deixa abrir pelo minimapa não divide a banda com o resto. */
const ORDER = { first: 0, map: 1, photos: 2, models: 3 };
/** Quantos arquivos do 3D descem ao mesmo tempo. O pedido urgente que chega no meio espera pouco. */
const LANES = 4;

interface Wanted {
  href: string;
  rank: number;
}
const asked = new Set<string>(),
  flying = new Map<HTMLLinkElement, Wanted>();
let waiting: Wanted[] = [],
  holds = 0;

/** O navegador baixa com a menor prioridade e guarda; quem pedir depois encontra pronto, mesmo no meio do caminho. */
function ahead(group: keyof typeof ORDER, paths: readonly string[]) {
  for (const path of paths) {
    const href = path.startsWith("/") ? path : assetUrl(path);
    if (asked.has(href)) continue;
    asked.add(href);
    waiting.push({ href, rank: ORDER[group] });
  }
  waiting.sort((a, b) => a.rank - b.rank);
  pump();
}

function pump() {
  while (!holds && waiting.length) {
    const wanted = waiting[0],
      ranks = [...flying.values()].map((x) => x.rank);
    if (ranks.some((rank) => rank < wanted.rank) || (wanted.rank > ORDER.first && ranks.length >= LANES)) return;
    waiting.shift();
    // No mesmo modo (CORS, sem cookie) do fetch e do TextureLoader que vão pedir o arquivo depois: senão o navegador pode guardar em outra gaveta e baixar de novo.
    const link = Object.assign(document.createElement("link"), { rel: "prefetch", href: wanted.href, crossOrigin: "anonymous" });
    flying.set(link, wanted);
    link.onload = link.onerror = () => {
      link.remove();
      flying.delete(link);
      pump();
    };
    document.head.append(link);
  }
}

/** A tela de agora ainda baixa as imagens dela: a fila espera. Devolve como soltar. */
export function holdWarmup(): () => void {
  holds++;
  return () => {
    holds--;
    pump();
  };
}

/** Pediram o minimapa no lugar do 3D: o que só a cena usa para de baixar. Tirar o link corta o download. */
export function dropWarmup() {
  for (const [link, { href, rank }] of flying) {
    if (rank === ORDER.first) continue;
    link.remove();
    flying.delete(link);
    asked.delete(href);
  }
  for (const { href, rank } of waiting) if (rank > ORDER.first) asked.delete(href);
  waiting = waiting.filter((x) => x.rank === ORDER.first);
}

const sparing = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
const solid = () => readScreen() === "3D";
/** O código da cena pode chegar depois de a pessoa ter trocado o 3D pelo minimapa: aí não serve mais. */
const scene = async () => {
  const signal = sceneSignal(),
    x = await import("../engine/render3d/sceneAhead");
  signal.throwIfAborted();
  return x;
};

/** Em 3D, armas e soldado: 10 MB que servem a qualquer mapa. */
export function warmModels() {
  if (!sparing() && solid()) void scene().then((x) => ahead("models", x.MODEL_FILES), () => {});
}

/** Só passe o mapa quando ele já é o do jogo: em 3D são perto de 15 MB, fora as armas. No minimapa, só os arquivos dele. */
export function warmMatch(map?: MapId | null, venueId?: VenueThemeId) {
  if (sparing()) return;
  void loadLive().catch(() => {});
  // Uns 700 KB de sons da partida, poucos de cada vez. Só baixa se o som já foi ligado por um clique.
  preloadMatchAudio();
  if (venueId) ahead("first", [arenaImage(venueId)]);
  if (!map) return;
  const files = (parts: string[]) => parts.map((part) => `maps3d/${map}${part}`);
  ahead("first", files(FLAT));
  if (!solid()) return;
  ahead("map", files(SCENE));
  void scene().then((x) => ahead("photos", x.photoFiles(map)), () => {});
  warmModels();
}

/** Em 3D, monta fora da tela a malha do mapa do jogo enquanto o veto termina. Devolve como largar: quem sai do veto não fica com ela na memória. */
export function buildAhead(map: MapId): () => void {
  if (sparing() || !solid()) return () => {};
  const started = scene().then((x) => x.startScene(map, sceneQuality()));
  started.catch(() => {});
  return () => void started.then((leave) => leave(), () => {});
}
