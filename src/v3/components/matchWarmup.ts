// Adianta o que a partida vai pedir enquanto a pessoa ainda está no pré-jogo ou no veto.
import { stageArt } from "../data/tournaments";
import type { VenueThemeId } from "../data/tournaments";
import type { MapId } from "../types";
import { readScreen, sceneQuality } from "./viewPrefs";

export const loadLive = () => import("./LiveMatchScreen");

/** Do mapa: o que o minimapa usa, e o que só a cena 3D pede. Na ordem em que fazem falta. */
const FLAT = [".bin", "_meta.json", "_engine.bin", "_nav.json"],
  SCENE = ["_dress.bin", "_gi.bin", "_wear.webp", "_light.bin", "_gi.webp", "_shape.bin", "_solids.bin", "_radar.png"];
/** Mesma quebra do CSS da entrada dos times: em pé, a arena tem outro enquadramento. */
export const TALL = "(max-width: 760px), (orientation: portrait)";
export const arenaImage = (venueId: VenueThemeId) => `/art/arena/${stageArt(venueId)}${window.matchMedia(TALL).matches ? "-tall" : ""}.webp`;

const asked = new Set<string>();
/** O navegador baixa quando sobra rede e guarda; quem pedir depois encontra pronto, mesmo no meio do caminho. */
function ahead(url: string) {
  if (asked.has(url)) return;
  asked.add(url);
  const link = Object.assign(document.createElement("link"), { rel: "prefetch", href: url });
  link.onload = link.onerror = () => link.remove();
  document.head.append(link);
}

const sparing = () => !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;

/** Só passe o mapa quando ele já é o do jogo: são perto de 10 MB. */
export function warmMatch(map?: MapId | null, venueId?: VenueThemeId) {
  if (sparing()) return;
  void loadLive().catch(() => {});
  if (venueId) ahead(arenaImage(venueId));
  if (map) for (const part of readScreen() === "3D" ? [...FLAT, ...SCENE] : FLAT) ahead(`${import.meta.env.BASE_URL}maps3d/${map}${part}`);
}

/** Em 3D, monta fora da tela a malha do mapa do jogo enquanto o veto termina. Devolve como largar: quem sai do veto não fica com ela na memória. */
export function buildAhead(map: MapId): () => void {
  if (sparing() || readScreen() !== "3D") return () => {};
  const started = import("../engine/render3d/sceneAhead").then((x) => x.startScene(map, sceneQuality()));
  started.catch(() => {});
  return () => void started.then((leave) => leave(), () => {});
}
