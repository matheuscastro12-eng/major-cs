// Entre um campeonato grátis e o outro: quando a janela da conta vitalícia abre, e para qual campeonato ela já falou.
import { useState } from "react";
import { useExtraSeasons } from "../../../state/invite";
import type { FmCareerState } from "../../engine/career/fmCareer";
import { tk } from "../../i18n";
import type { Locale } from "../../i18n";
import { cupsPlayed, spent } from "./gate";
import { PLANS } from "./plan";
import { useSale } from "./sale";

export interface CupBreak {
  /** Este campeonato, nesta carreira: o endereço dele se repete de uma carreira para outra. */
  key: string;
  /** Campeonatos grátis que a carreira já jogou, e quantos ainda tem. */
  played: number;
  left: number;
}
type Run = Pick<FmCareerState, "season"> & Partial<Pick<FmCareerState, "cupRuns" | "matchSalt" | "seed">>;

/** O campeonato que acabou de terminar, enquanto ainda resta algum de graça. Depois do último quem fala é a trava. */
export function cupBreak(s: Run): CupBreak | null {
  const runs = cupsPlayed(s);
  if (!runs.length || spent(s)) return null;
  return { key: `${s.matchSalt ?? ""}${s.seed ?? ""}:${runs[0].season}-${runs[0].id}`, played: runs.length, left: PLANS.free.cups - runs.length };
}

const KEY = "rtm-v3-entre-campeonatos";
/** Sem armazenamento, vale enquanto a página está aberta. */
const memory = new Set<string>();
const list = (): string[] => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
};
export const answered = (key: string): boolean => memory.has(key) || list().includes(key);
/** Fechou, ou foi comprar: para este campeonato a janela não volta. */
export function answer(key: string): void {
  if (answered(key)) return;
  memory.add(key);
  try {
    localStorage.setItem(KEY, JSON.stringify([...list(), key].slice(-60)));
  } catch {
    // Vale o que está na memória.
  }
}

const LEFT = { one: tk("offer.leftOne"), few: tk("offer.leftFew"), other: tk("offer.leftOther") } as const;
/** "Resta 1", "Restam 4": cada idioma com o plural dele. O russo tem três. */
export function leftKey(locale: Locale, n: number) {
  const form = new Intl.PluralRules(locale).select(n);
  return form === "one" || form === "few" ? LEFT[form] : LEFT.other;
}

/** A janela que espera agora, e o jeito de dispensá-la. Só para quem pode comprar, onde a trava está ligada e sem temporada ganha de amigos. */
export function useCupBreak(s: FmCareerState): { now: CupBreak | null; done: () => void } {
  const price = useSale(),
    extra = useExtraSeasons(),
    [, again] = useState(0),
    found = price && !extra ? cupBreak(s) : null,
    now = found && !answered(found.key) ? found : null;
  return {
    now,
    done: () => {
      if (now) answer(now.key);
      again((n) => n + 1);
    },
  };
}
