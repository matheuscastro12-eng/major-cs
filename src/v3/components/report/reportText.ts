// O relato que a pessoa manda. Quem lê é quem conserta o jogo: sai sempre em português, qualquer que seja o idioma da tela.
import { openedSlot, SLOTS, slotKey } from "../../engine/career/careerSlots";
import { FM_SAVE_KEY } from "../../engine/career/fmCareer";
import { unpack } from "../../engine/pack";
import type { LoadTimes } from "../../engine/matchLoad";
import { PROFILE_SAVE_KEY } from "../../engine/profile";
import { SOLO_SAVE_KEY } from "../../engine/solo/soloCareer";
import { UT_SAVE_KEY } from "../../engine/ut/utEngine";
import { asideKey } from "../../engine/storage";
import type { LiveMatchState } from "../../types";
import type { Trouble } from "./trouble";

export const KINDS = ["BROKE", "ODD", "UGLY", "IDEA"] as const;
export type ReportKind = (typeof KINDS)[number];
const KIND_TEXT: Record<ReportKind, string> = { BROKE: "Travou ou quebrou", ODD: "Não fez sentido", UGLY: "Ficou feio", IDEA: "Ideia" };

const SAVES = { carreira: FM_SAVE_KEY, solo: SOLO_SAVE_KEY, ut: UT_SAVE_KEY, perfil: PROFILE_SAVE_KEY };
/** A carreira de que o relato fala é a que está aberta. */
const keyOf = (mode: keyof typeof SAVES) => (mode === "carreira" ? slotKey(openedSlot()) : SAVES[mode]);
type Saved = Partial<{
  season: number;
  week: number;
  userClubId: string;
  division: string;
  colorMode: string;
  liveMatch: Partial<LiveMatchState> | null;
}>;

/** O que está gravado, sem passar pelas migrações: pode ser uma delas que quebrou. */
function saved(key: string): Saved {
  try {
    return (JSON.parse(unpack(localStorage.getItem(key) ?? "{}")) as Saved | null) ?? {};
  } catch {
    return {};
  }
}
export const savedColorMode = () => (saved(PROFILE_SAVE_KEY).colorMode === "light" ? "light" : "dark");

/** Todos os saves num arquivo só, para abrir o jogo no ponto em que a pessoa está. */
export const savesFile = (): Blob =>
  new Blob([JSON.stringify(Object.fromEntries([...Object.values(SAVES), ...SLOTS.slice(1).map(slotKey)].map((key) => {
    const text = localStorage.getItem(key);
    return [key, text ? unpack(text) : undefined];
  })))], { type: "application/json" });

/** O jogo passa a abrir sem save. Nada é apagado: cada um fica guardado ao lado, com outro nome. Da Carreira sai só a aberta. */
export function setSavesAside(): void {
  for (const key of (Object.keys(SAVES) as (keyof typeof SAVES)[]).map(keyOf)) {
    const text = localStorage.getItem(key);
    if (!text) continue;
    // Tira antes de guardar: os dois juntos podem não caber.
    localStorage.removeItem(key);
    localStorage.setItem(asideKey(key), text);
  }
}

/** "Chrome 143, Windows". O Edge, o Opera e o Samsung também se dizem Chrome: vêm antes. */
export function browserName(agent: string): string {
  const browser = /\b(Edg|OPR|SamsungBrowser|Firefox|CriOS)\/(\d+)/.exec(agent) ?? /\b(Chrome)\/(\d+)/.exec(agent) ?? /\b(Version)\/(\d+).*Safari/.exec(agent),
    system = ["iPhone", "iPad", "Android", "Windows", "Mac OS X", "Linux"].find((name) => agent.includes(name)),
    names: Record<string, string> = { Edg: "Edge", OPR: "Opera", SamsungBrowser: "Samsung", CriOS: "Chrome", Version: "Safari" };
  return [browser && `${names[browser[1]] ?? browser[1]} ${browser[2]}`, system].filter(Boolean).join(", ") || agent.slice(0, 80);
}

export interface Scene {
  hash: string;
  steps: readonly string[];
  troubles: readonly Trouble[];
  sha: string;
  agent: string;
  gpu: string;
  graphics: string;
  /** A última medida numa partida em 3D. */
  fps: number | null;
  /** Em quantos ms a última partida passou de cada ponto da carga. */
  load: Readonly<LoadTimes>;
  size: string;
  locale: string;
}

/** Nome de cada ponto da carga para quem lê o relato, que é quem conserta o jogo. */
const LOAD_TEXT: Record<keyof LoadTimes, string> = {
  map: "mapa", teams: "times", scene: "montagem", photos: "fotos", shaders: "materiais", light: "luz", round: "round", flat: "pediu o minimapa",
};
/** "Carga: times 0,7 s, mapa 1,6 s, montagem 2,3 s", na ordem em que aconteceu e contando desde Jogar. */
function loadLine(load: Readonly<LoadTimes>): string {
  const marks = (Object.entries(load) as [keyof LoadTimes, number][]).sort(([, a], [, b]) => a - b);
  return marks.length ? `Carga: ${marks.map(([mark, at]) => `${LOAD_TEXT[mark]} ${(at / 1000).toFixed(1).replace(".", ",")} s`).join(", ")}` : "";
}

/** O que importa mais vem antes: o link do WhatsApp corta do fim para o começo. */
export function reportText(kind: ReportKind, words: string, at: Scene): string {
  const mode = at.hash.slice(1).split("/")[0],
    save = mode in SAVES ? saved(keyOf(mode as keyof typeof SAVES)) : {},
    m = save.liveMatch,
    [mine, theirs] = m?.userSide === "TR" ? [m.scoreTR, m.scoreCT] : [m?.scoreCT, m?.scoreTR],
    where = [save.userClubId, save.division && `divisão ${save.division}`, save.season && `temporada ${save.season}`, save.week && `semana ${save.week}`].filter(Boolean).join(", ");
  return [
    `*Road to Major alpha ${at.sha}*`,
    [KIND_TEXT[kind], words.trim()].filter(Boolean).join(": "),
    `Tela: ${at.hash || "#"}`,
    where && `Save: ${where}`,
    m && `Partida: ${m.mapId}, round ${m.round}, ${mine} a ${theirs}, de ${m.userSide}`,
    ...at.troubles.map((x) => `Erro às ${new Date(x.at).toLocaleTimeString("pt-BR")}${x.times > 1 ? ` (${x.times} vezes)` : ""}: ${x.text}`),
    `Vídeo: ${at.gpu || "sem 3D"}, gráfico ${at.graphics}${at.fps ? `, ${Math.round(at.fps)} fps` : ""}`,
    loadLine(at.load),
    `Aparelho: ${browserName(at.agent)}, ${at.size}, ${at.locale}`,
    `Caminho: ${at.steps.join(" ")}`,
  ].filter(Boolean).join("\n");
}

/** O Windows não abre o aplicativo por um endereço maior que isto. */
const LINK_MAX = 1900;
/** Abre a escolha de conversa com o texto pronto. O que não couber sai pelo fim, nunca pelas palavras da pessoa. */
export function whatsAppLink(report: string): string {
  const lines = report.split("\n"),
    link = () => `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
  while (link().length > LINK_MAX && lines.length > 3) lines.pop();
  return link();
}
