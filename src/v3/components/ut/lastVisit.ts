// O que o clube já viu: é contra isto que a Casa conta o que mudou. Fica neste aparelho, fora do save: o save sobe inteiro
// para a conta quando uma letra dele muda, e visitar não é jogar.
import type { UtSeen } from "../../engine/ut/home";

const KEY = "rtm-v3-ut-visit";
type Note = UtSeen & { club: number };
const isText = (v: unknown) => typeof v === "string";
const isNote = (v: Partial<Note> | null): v is Note =>
  Number.isFinite(v?.at) && isText(v?.week) && Array.isArray(v?.fire) && v.fire.every(isText) && (v.auction === undefined || isText(v.auction));

/** null: este clube nunca foi visitado aqui, ou a anotação se perdeu. */
export function readVisit(club: number): UtSeen | null {
  try {
    const note = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Note> | null;
    return isNote(note) && note.club === club ? note : null;
  } catch {
    return null;
  }
}
export function noteVisit(club: number, seen: UtSeen): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...seen, club }));
  } catch {
    // Sem espaço: a próxima abertura vem sem novidades.
  }
}

const before = new Map<number, UtSeen | null>();
/** A visita anterior à de hoje. Dura enquanto o jogo está aberto: sair da Casa e voltar não apaga as novidades. */
export function lastVisit(club: number): UtSeen | null {
  if (!before.has(club)) before.set(club, readVisit(club));
  return before.get(club)!;
}
