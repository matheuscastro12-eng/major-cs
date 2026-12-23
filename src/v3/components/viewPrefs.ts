// Como a pessoa gosta de ver a partida. Vale para todos os modos e fica no aparelho.
export type MatchScreen = "3D" | "RADAR";

const REEL_KEY = "rtm-v3-live-view";
const SCREEN_KEY = "rtm-v3-live-screen";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sem armazenamento a escolha vale só nesta partida.
  }
};

/** true = melhores momentos, o padrão. false = o mapa inteiro. */
export const readReel = () => read(REEL_KEY) !== "full";
export const saveReel = (on: boolean) => write(REEL_KEY, on ? "moments" : "full");
export const readScreen = (): MatchScreen => (read(SCREEN_KEY) === "radar" ? "RADAR" : "3D");
export const saveScreen = (screen: MatchScreen) => write(SCREEN_KEY, screen === "RADAR" ? "radar" : "3d");
