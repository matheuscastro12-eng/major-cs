// Leituras da chave para a tela: rótulos, grupos do suíço e posições da árvore.
import { t } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import type { FmNode } from "../../engine/career/types";

export const PLAYOFF_ROUNDS = ["QF", "SF", "F"] as const;
export type PlayoffRound = (typeof PLAYOFF_ROUNDS)[number];
export const isPlayoff = (n: FmNode) => (PLAYOFF_ROUNDS as readonly string[]).includes(n.round);
export const roundsOf = (v: FmCompetitionView, round: FmNode["round"]) => v.nodes.filter((n) => n.round === round);
/** "Q1", "S2", "F". */
export const nodeCode = (n: Pick<FmNode, "id" | "round">) =>
  n.round === "F" ? "F" : (n.round[0] === "R" ? n.round + "." : n.round[0]) + n.id.split("-").at(-1);
export const roundName = (round: PlayoffRound) =>
  t(round === "QF" ? "fm.bracket.quarters" : round === "SF" ? "fm.bracket.semis" : "fm.bracket.final");

/** Nome do lado: clube conhecido, "Vencedor de Q1" ou a definir. */
export function slotName(s: F.FmCareerState, v: FmCompetitionView, n: FmNode, side: 0 | 1): string {
  const id = n.slots[side];
  if (id) return s.clubs.find((c) => c.id === id)?.tag ?? "—";
  const from = v.nodes.find((x) => x.id === n.from?.[side]);
  return from ? t("fm.bracket.winnerOf", { node: nodeCode(from) }) : t("fm.bracket.tbd");
}

/** Placar do ponto de vista de cada lado. Só existe para a partida da carreira. */
export function nodeScore(s: F.FmCareerState, n: FmNode): [number, number] | null {
  const m = n.matchId ? s.matchHistory.find((x) => x.id === n.matchId) : undefined;
  if (!m) return null;
  return n.slots[0] === s.userClubId ? [m.scoreUser, m.scoreOpponent] : [m.scoreOpponent, m.scoreUser];
}

export interface SwissGroup {
  wins: number;
  losses: number;
  clubs: string[];
  /** Jogos que esse grupo fez a seguir. */
  pairs: FmNode[];
}
export const swissDone = (v: FmCompetitionView) => v.standings !== null;

/** Grupos por campanha depois da rodada. Quem já saiu aparece só na rodada em que saiu. */
export function swissGroups(v: FmCompetitionView, round: number): SwissGroup[] {
  if (round > 0 && !swissDone(v)) return [];
  const table = F.standingsAfter(v.field, v.nodes, round),
    next = v.nodes.filter((n) => n.round === F.SWISS_ROUNDS[round]),
    groups: SwissGroup[] = [];
  for (const row of table) {
    if (row.wins + row.losses !== round) continue;
    let g = groups.find((x) => x.wins === row.wins);
    if (!g) groups.push((g = { wins: row.wins, losses: row.losses, clubs: [], pairs: [] }));
    g.clubs.push(row.clubId);
  }
  for (const g of groups) g.pairs = next.filter((n) => g.clubs.includes(n.slots[0]!));
  return groups;
}

/** Colunas e centros da árvore, em px, para a largura útil medida. */
export function treeLayout(width: number) {
  const wide = width >= 1100,
    link = wide ? 40 : 32,
    title = wide ? 212 : 190,
    col = Math.floor((width - 3 * link - title) / 3),
    x = [0, col + link, 2 * (col + link), 3 * (col + link)],
    y: Record<PlayoffRound, number[]> = { QF: [52, 156, 260, 364], SF: [104, 312], F: [208] };
  return { link, title, col, x, y, height: 416 };
}
