// Como a pessoa gosta de ver a partida. Vale para todos os modos e fica no aparelho.
import { deviceQuality } from "../engine/render3d/device";
import type { Quality } from "../engine/render3d/environment";

export type MatchScreen = "3D" | "RADAR";
/** AUTO = o jogo escolhe pela máquina. */
export type Graphics = "AUTO" | "HIGH" | "LIGHT";

const REEL_KEY = "rtm-v3-live-view";
const SCREEN_KEY = "rtm-v3-live-screen";
const GRAPHICS_KEY = "rtm-v3-live-graphics";
const TAB_KEY = "rtm-v3-match-tab";
const ENCORE_KEY = "rtm-v3-live-replay";
const FELL_KEY = "rtm-v3-live-fell";
/** Fica só na aba: a partida que abre pelo minimapa a pedido, sem mudar a preferência. */
const FLAT_KEY = "rtm-v3-live-flat";
/** Por este tempo depois de uma queda, a cena abre com cuidado. */
const CAREFUL_MS = 3 * 86_400_000;

type Shelf = "localStorage" | "sessionStorage";
const read = (key: string, shelf: Shelf = "localStorage") => {
  try {
    return globalThis[shelf].getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string, shelf: Shelf = "localStorage") => {
  try {
    globalThis[shelf].setItem(key, value);
  } catch {
    // Sem armazenamento a escolha vale só nesta partida.
  }
};

/** true = melhores momentos, o padrão. false = o mapa inteiro. */
export const readReel = () => read(REEL_KEY) !== "full";
export const saveReel = (on: boolean) => write(REEL_KEY, on ? "moments" : "full");
export const readScreen = (): MatchScreen => (read(SCREEN_KEY) === "radar" ? "RADAR" : "3D");
export const saveScreen = (screen: MatchScreen) => {
  write(SCREEN_KEY, screen === "RADAR" ? "radar" : "3d");
  write(FLAT_KEY, "", "sessionStorage");
};
/** Quem cansou de esperar pelo 3D vê esta partida no minimapa, mesmo saindo e voltando. A próxima abre como a pessoa prefere. */
export const flatten = (matchId: string) => write(FLAT_KEY, matchId, "sessionStorage");
export const screenOf = (matchId: string): MatchScreen => (read(FLAT_KEY, "sessionStorage") === matchId ? "RADAR" : readScreen());

/** true = o lance que decide um round nosso passa de novo, visto de fora. */
export const readEncore = () => read(ENCORE_KEY) !== "off";
export const saveEncore = (on: boolean) => write(ENCORE_KEY, on ? "on" : "off");

/** true = a tabela da partida abre como o placar do TAB. */
export const readTab = () => read(TAB_KEY) === "on";
export const saveTab = (on: boolean) => write(TAB_KEY, on ? "on" : "off");

export const readGraphics = (): Graphics => {
  const saved = read(GRAPHICS_KEY);
  return saved === "HIGH" || saved === "LIGHT" ? saved : "AUTO";
};
export const saveGraphics = (graphics: Graphics) => write(GRAPHICS_KEY, graphics);
/** A última queda desta visita: vale também sem armazenamento. */
let fell = 0;
/** A placa largou a cena. */
export const noteFall = () => {
  fell = Date.now();
  write(FELL_KEY, String(fell));
};
/** A placa largou a cena há pouco: a próxima abre leve e monta os materiais um grupo por vez. */
export const fellLately = () => Date.now() - Math.max(fell, Number(read(FELL_KEY) ?? 0)) < CAREFUL_MS;
/** O gráfico da próxima cena. */
export function sceneQuality(): Quality {
  const graphics = readGraphics();
  if (graphics !== "AUTO") return graphics === "HIGH" ? "high" : "low";
  return fellLately() ? "low" : deviceQuality();
}
