// O DME que já fecha com o banco e mais rende. Procurar custa caro para a hora em que a tela monta: um desafio por folga do
// navegador, do prêmio maior para o menor.
import { useEffect, useState } from "react";
import { openDmes, readyDme, rewardResale, type ReadyDme } from "../../engine/ut/home";
import { getSbcChallenge, type UtState } from "../../engine/ut/utEngine";

const gain = (dme: ReadyDme | null) => (dme ? dme.gets - dme.gives : 0);
/** A última busca, e o clube em que ela foi feita. */
let last: { cards: unknown; squad: unknown; done: unknown; but: unknown; dme: ReadyDme | null } | null = null;
const known = (s: UtState, but: string | undefined) =>
  (last && last.cards === s.clubCards && last.squad === s.activeSquad && last.done === s.completedSbcs && last.but === but ? last : null);

/** `but`: o desafio que a Casa já oferece por outro motivo. */
export function useReadyDme(s: UtState, but: string | undefined): ReadyDme | null {
  const [, found] = useState<ReadyDme | null>(null);
  useEffect(() => {
    if (known(s, but) || s.liveMatch) return;
    const open = openDmes(s)
      .filter((id) => id !== but)
      .map((id) => ({ id, gets: rewardResale(getSbcChallenge(id)!.reward) }))
      .sort((a, b) => b.gets - a.gets);
    let best: ReadyDme | null = null,
      timer = 0;
    const look = () => {
      const next = open.shift();
      // O que falta procurar já não paga o que se achou.
      if (!next || next.gets <= gain(best)) {
        last = { cards: s.clubCards, squad: s.activeSquad, done: s.completedSbcs, but, dme: best };
        return found(best);
      }
      const dme = readyDme(s, next.id);
      if (gain(dme) > gain(best)) best = dme;
      timer = window.setTimeout(look, 30);
    };
    timer = window.setTimeout(look, 300);
    return () => clearTimeout(timer);
  }, [s, but]);
  return known(s, but)?.dme ?? null;
}
