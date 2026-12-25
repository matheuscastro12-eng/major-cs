// O DME que já fecha com o banco e mais rende. Procurar custa caro para a hora em que a tela monta: um desafio por folga do
// navegador, do prêmio maior para o menor.
import { useEffect, useState } from "react";
import { openDmes, readyDme, type ReadyDme } from "../../engine/ut/home";
import { rewardStoreValue, getSbcChallenge, type UtState } from "../../engine/ut/utEngine";

const gain = (dme: ReadyDme | null) => (dme ? dme.worth - dme.price : -Infinity);
/** A última busca, e o clube em que ela foi feita. */
let last: { cards: unknown; squad: unknown; done: unknown; dme: ReadyDme | null } | null = null;
const known = (s: UtState) => (last && last.cards === s.clubCards && last.squad === s.activeSquad && last.done === s.completedSbcs ? last : null);

export function useReadyDme(s: UtState): ReadyDme | null {
  const [, found] = useState<ReadyDme | null>(null);
  useEffect(() => {
    if (known(s) || s.liveMatch) return;
    const open = openDmes(s)
      .map((id) => ({ id, worth: rewardStoreValue(getSbcChallenge(id)!.reward) }))
      .sort((a, b) => b.worth - a.worth);
    let best: ReadyDme | null = null,
      timer = 0;
    const look = () => {
      const next = open.shift();
      // O que falta procurar já não paga o que se achou.
      if (!next || next.worth <= gain(best)) {
        last = { cards: s.clubCards, squad: s.activeSquad, done: s.completedSbcs, dme: best };
        return found(best);
      }
      const dme = readyDme(s, next.id);
      if (gain(dme) > gain(best)) best = dme;
      timer = window.setTimeout(look, 30);
    };
    timer = window.setTimeout(look, 300);
    return () => clearTimeout(timer);
  }, [s]);
  return known(s)?.dme ?? null;
}
