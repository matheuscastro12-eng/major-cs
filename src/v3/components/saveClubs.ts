// Os clubes da carreira aberta. É onde vivem a org que voltou sem time e o clube criado: a lista do jogo não os conhece.
import { createContext, useCallback, useContext } from "react";
import { getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";

export const SaveClubs = createContext<RealClub[] | undefined>(undefined);

/** Acha o clube na carreira aberta e, se não estiver lá, na lista do jogo. `clubs` troca a carreira por outra lista. */
export function useClubs(clubs?: RealClub[]): (id: string) => RealClub | undefined {
  const saved = useContext(SaveClubs),
    list = clubs ?? saved;
  // Estável enquanto a lista for a mesma: a partida guarda contas que dependem dela.
  return useCallback((id) => getClubById(id, list) ?? getClubById(id), [list]);
}
