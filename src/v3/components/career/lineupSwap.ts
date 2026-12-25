// Titular por reserva: quem entra, quem sai e o que muda no time, com a conta feita antes do clique.
import type { RealPlayer } from "../../data/realTeams";
import * as F from "../../engine/career/fmCareer";

export interface LineupSwap {
  /** A carreira com a troca feita. */
  next: F.FmCareerState;
  up: RealPlayer;
  down: RealPlayer;
  /** Agora e depois da troca. */
  rating: [number, number];
  chemistry: [number, number];
  /** O que a troca faz com a cabeça de quem entra e de quem sai. */
  morale: [number, number];
  /** Função que o quinteto deixa de ter. */
  gap: RealPlayer["role"] | null;
}

/** A troca que acontece se este jogador mudar de lugar. Nula sem ninguém para o lugar dele. */
export function lineupSwap(s: F.FmCareerState, id: string): LineupSwap | null {
  const next = F.toggleStarterStatus(s, id),
    [was, now] = [s, next].map((x) => F.getUserClub(x).players.filter((p) => p.isStarter)),
    up = now.find((p) => was.every((x) => x.id !== p.id)),
    down = was.find((p) => now.every((x) => x.id !== p.id));
  if (!up || !down) return null;
  const mood = (x: F.FmCareerState, p: RealPlayer) => F.getUserClub(x).players.find((y) => y.id === p.id)!.morale;
  return {
    next, up, down,
    rating: [F.computeFmTeamRating(s), F.computeFmTeamRating(next)],
    chemistry: [Math.round(s.chemistry), Math.round(next.chemistry)],
    morale: [mood(next, up) - mood(s, up), mood(next, down) - mood(s, down)],
    gap: now.some((p) => p.role === down.role) ? null : down.role,
  };
}
