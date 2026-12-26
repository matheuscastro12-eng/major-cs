// As contas que o balanço do campeonato mostra, tiradas da chave e do histórico.
import * as F from "../../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../../engine/career/fmCareer";
import type { FmMatchRecord, FmNode } from "../../../engine/career/types";
import { mapsOf, pathOf } from "../bracket";
import type { PathStep } from "../bracket";

export interface RunStep extends PathStep { match?: FmMatchRecord }
/** Cada série do clube, com os mapas dela. */
export const runSteps = (v: FmCompetitionView, me: string): RunStep[] =>
  pathOf(v, me).filter((x) => x.state === "won" || x.state === "lost").map((x) => ({ ...x, match: v.matches.find((m) => m.id === x.matchId) }));

/** Mapas ganhos e perdidos na campanha inteira. */
export function mapRecord(v: FmCompetitionView): [number, number] {
  const maps = v.matches.flatMap(mapsOf),
    won = maps.filter((m) => (m.scoreUser ?? 0) > (m.scoreOpponent ?? 0)).length;
  return [won, maps.length - won];
}

const seedOf = (v: FmCompetitionView, id: string | null) => v.field.find((f) => f.clubId === id)?.seed ?? 0;
/** O adversário mais bem colocado que o clube venceu. */
export function bestWin(v: FmCompetitionView, me: string): { clubId: string; seed: number; score?: [number, number] } | null {
  const [top] = runSteps(v, me).filter((x) => x.state === "won" && x.opponentId).sort((a, b) => seedOf(v, a.opponentId!) - seedOf(v, b.opponentId!));
  return top ? { clubId: top.opponentId!, seed: seedOf(v, top.opponentId!), score: top.score } : null;
}

export interface Told { winnerId: string; loserId: string; score?: [number, number] }
const told = (n: FmNode): Told => ({
  winnerId: n.winnerId!, loserId: F.loserOf(n)!, ...(n.score && { score: n.slots[0] === n.winnerId ? n.score : [n.score[1], n.score[0]] }),
});
const played = (v: FmCompetitionView) => v.stages.flatMap((st) => st.nodes).filter((n) => n.winnerId && n.slots.every(Boolean));
export const finalGame = (v: FmCompetitionView): Told | null => {
  const node = played(v).find((n) => n.round === "F");
  return node ? told(node) : null;
};
/** Diferença de posição entre os inscritos a partir da qual a vitória vira a zebra do evento. */
const UPSET_GAP = 4;
export function biggestUpset(v: FmCompetitionView): Told | null {
  const gap = (n: FmNode) => seedOf(v, n.winnerId!) - seedOf(v, F.loserOf(n)),
    [top] = played(v).sort((a, b) => gap(b) - gap(a));
  return top && gap(top) >= UPSET_GAP ? told(top) : null;
}
export const eventSize = (v: FmCompetitionView) => {
  const nodes = played(v);
  return { teams: v.field.length, series: nodes.length, maps: nodes.reduce((sum, n) => sum + ((n.bestOf ?? 1) > 1 && n.score ? n.score[0] + n.score[1] : 1), 0) };
};
