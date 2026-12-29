// Como a pessoa gosta de ver a partida. Vale para todos os modos e fica no aparelho.
import { deviceQuality } from "../engine/render3d/device";
import type { Quality } from "../engine/render3d/environment";

/** Quem o X-Ray mostra através da parede: ninguém, só o próprio time ou os dois. */
export type Xray = "OFF" | "TEAM" | "ALL";
export type MatchScreen = "3D" | "RADAR";
/** AUTO = o jogo escolhe pela máquina. */
export type Graphics = "AUTO" | "HIGH" | "LIGHT";

const REEL_KEY = "rtm-v3-live-view";
const SCREEN_KEY = "rtm-v3-live-screen";
const GRAPHICS_KEY = "rtm-v3-live-graphics";
const TAB_KEY = "rtm-v3-match-tab";
const VETO_KEY = "rtm-v3-own-veto";
const ENCORE_KEY = "rtm-v3-live-replay";
const ASKS_KEY = "rtm-v3-live-moments";
const FELL_KEY = "rtm-v3-live-fell";
const XRAY_KEY = "rtm-v3-live-xray";
const KEYS_KEY = "rtm-v3-call-keys";
const HEAVY_KEY = "rtm-v3-live-heavy";
const TOLD_KEY = "rtm-v3-live-told";
/** Fica só na aba: a partida que abre pelo minimapa a pedido, sem mudar a preferência. */
const FLAT_KEY = "rtm-v3-live-flat";
/** Por este tempo depois de uma queda, ou de a placa pesar, o automático abre leve. */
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

export const readXray = (): Xray => {
  const saved = read(XRAY_KEY);
  return saved === "OFF" || saved === "ALL" ? saved : "TEAM";
};
export const saveXray = (xray: Xray) => write(XRAY_KEY, xray);

/** true = o jogo pergunta ao técnico quando algo muda no round. É o padrão. */
export const readMoments = () => read(ASKS_KEY) !== "off";
export const saveMoments = (on: boolean) => write(ASKS_KEY, on ? "on" : "off");

/** true = a tabela da partida abre como o placar do TAB. */
export const readTab = () => read(TAB_KEY) === "on";
export const saveTab = (on: boolean) => write(TAB_KEY, on ? "on" : "off");

/** true = a pessoa faz o veto, mapa a mapa. Por padrão o assistente decide e a partida abre direto. */
export const readOwnVeto = () => read(VETO_KEY) === "on";
export const saveOwnVeto = (on: boolean) => write(VETO_KEY, on ? "on" : "off");

/** As teclas das chamadas que a pessoa trocou. */
export const readKeys = () => read(KEYS_KEY);
export const saveKeys = (keys: string) => write(KEYS_KEY, keys);

export const readGraphics = (): Graphics => {
  const saved = read(GRAPHICS_KEY);
  return saved === "HIGH" || saved === "LIGHT" ? saved : "AUTO";
};
export const saveGraphics = (graphics: Graphics) => write(GRAPHICS_KEY, graphics);
/** As marcas desta visita: valem também sem armazenamento. */
const marks: Record<string, number> = {};
const mark = (key: string) => write(key, String((marks[key] = Date.now())));
const last = (key: string) => Math.max(marks[key] ?? 0, Number(read(key) ?? 0));
const lately = (key: string) => Date.now() - last(key) < CAREFUL_MS;
/** A placa largou a cena. */
export const noteFall = () => mark(FELL_KEY);
/** A placa não deu conta do gráfico alto. */
export const noteHeavy = () => mark(HEAVY_KEY);
/** A placa largou a cena há pouco: a próxima monta os materiais um grupo por vez. */
export const fellLately = () => lately(FELL_KEY);
/** A placa não deu conta do alto, e a pessoa ainda não leu que a partida abriu no leve por isso. */
export const lighterUntold = () => lately(HEAVY_KEY) && last(HEAVY_KEY) > last(TOLD_KEY);
export const noteTold = () => mark(TOLD_KEY);
/** O gráfico da próxima cena. */
export function sceneQuality(): Quality {
  const graphics = readGraphics();
  if (graphics !== "AUTO") return graphics === "HIGH" ? "high" : "low";
  return fellLately() || lately(HEAVY_KEY) ? "low" : deviceQuality();
}
