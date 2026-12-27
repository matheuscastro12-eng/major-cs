// O que deu errado nesta visita e por onde a pessoa passou. Fica na memória da aba até ela mandar um relato.
import { watchSpot } from "../motion/over";

export interface Trouble {
  at: number;
  text: string;
  /** Erro que se repete a cada quadro conta vezes, em vez de empurrar os outros para fora. */
  times: number;
}
const KEEP = 4;
const STEPS = 8;
const seen: Trouble[] = [];
const trail: string[] = [];
let tell: ((text: string) => void) | null = null;

/** A mensagem e as duas primeiras linhas da pilha: com a versão, dá para achar o lugar no código. */
function describe(what: unknown): string {
  if (!(what instanceof Error)) return String(what);
  const from = (what.stack ?? "").split("\n").filter((line) => /:\d+:\d+\)?$/.test(line)).slice(0, 2);
  return [`${what.name}: ${what.message}`, ...from.map((line) => line.trim().replace(/^at /, "").replace(/https?:\/\/[^/]+\//, ""))].join(" < ");
}

export function noteTrouble(what: unknown): void {
  const text = describe(what).slice(0, 260),
    again = seen.find((x) => x.text === text);
  if (again) {
    again.times++;
    again.at = Date.now();
    return;
  }
  seen.push({ at: Date.now(), text, times: 1 });
  if (seen.length > KEEP) seen.shift();
  tell?.(text);
}

export const troubles = (): readonly Trouble[] => seen;
export const steps = (): readonly string[] => trail;

const step = () => {
  const here = location.hash || "#";
  if (trail.at(-1) === here) return;
  trail.push(here);
  if (trail.length > STEPS) trail.shift();
};

/** Uma vez, na abertura do jogo. `told` recebe cada erro novo, uma vez só. */
export function watchTrouble(told?: (text: string) => void): void {
  tell = told ?? null;
  step();
  watchSpot(step);
  addEventListener("error", (e) => noteTrouble(e.error ?? e.message));
  addEventListener("unhandledrejection", (e) => noteTrouble(e.reason));
}

export const REPORT_EVENT = "rtm:report";
/** Abre o relato por cima da tela que estiver de pé. */
export const openReport = (): void => void dispatchEvent(new Event(REPORT_EVENT));

/** Aba aberta de antes de uma atualização pede um arquivo que saiu do ar. Só recarregar resolve. */
export const isStale = (error: unknown): boolean =>
  error instanceof Error && /dynamically imported module|module script failed|preload CSS/i.test(error.message);
