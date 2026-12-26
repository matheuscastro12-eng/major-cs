// Quem a pessoa criou no Solo tem o rosto que ela escolheu em todo lugar: na semana, na partida, no portal e na imagem de compartilhar.
import { createContext, useContext } from "react";
import type { RealClub } from "../data/realTeams";
import type { SoloAppearance } from "../engine/solo/types";

export interface Own {
  id: string;
  nick: string;
  look?: SoloAppearance;
  club?: RealClub;
}
export const OwnFace = createContext<Own | null>(null);

/** O jogador da pessoa, quando este retrato é dele. Quem tem o id em mãos decide por ele; sem o id, vale o nick. */
export function useOwn(nick: string, playerId?: string): Own | null {
  const own = useContext(OwnFace);
  return own && (playerId ? playerId === own.id : nick === own.nick) ? own : null;
}
