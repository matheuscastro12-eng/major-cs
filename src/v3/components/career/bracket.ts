// Leituras do campeonato para a tela: nomes de fase e rodada, caminho do clube, grupos do suíço e posições da chave.
import { t } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FixtureOutcome, FmCompetitionView, FmStageView } from "../../engine/career/fmCareer";
import type { MapId } from "../../types";
import type { FmNode, FmRound } from "../../engine/career/types";

const ROUND: Record<Exclude<FmRound, "R1" | "R2" | "R3" | "R4" | "R5">, TranslationKey> = {
  R16: "cup.round.r16", QF: "cup.round.qf", SF: "cup.round.sf", F: "fm.bracket.final",
  OPEN: "cup.round.open", WINNERS: "cup.round.winners", ELIM: "cup.round.elim", DECIDER: "cup.round.decider",
  UB1: "cup.round.ub1", UB2: "cup.round.ub2", UBF: "cup.round.ubf", LB1: "cup.round.lb1", LB2: "cup.round.lb2", LBF: "cup.round.lbf",
};
export const roundName = (round: FmRound): string =>
  round[0] === "R" && round !== "R16" ? t("cup.round.swiss", { round: round.slice(1) }) : t(ROUND[round as keyof typeof ROUND]);

const STAGE: Record<F.StageKey, TranslationKey> = {
  STAGE_1: "cup.stage.1", STAGE_2: "cup.stage.2", STAGE_3: "cup.stage.3", GROUPS: "cup.stage.groups", PLAYOFFS: "fm.bracket.playoffs", BRACKET: "cup.stage.bracket",
};
export const stageName = (st: Pick<FmStageView, "key" | "kind">) => t(st.key === "GROUPS" && st.kind === "SWISS" ? "fm.bracket.swiss" : STAGE[st.key]);
/** "Suíço · 16 times, 8 vagas". */
export const stageSize = (st: Pick<FmStageView, "size" | "advance">) =>
  st.advance === 1 ? t("cup.size.title", { teams: st.size }) : t("fm.bracket.size", { teams: st.size, spots: st.advance });

export const recordOf = (g: { wins: number; losses: number }) => `${g.wins}–${g.losses}`;

/** No meio da frase, "Eliminação" sozinho parece o fim da campanha. */
const GROUP_GAME: Partial<Record<FmRound, TranslationKey>> = { WINNERS: "cup.out.winners", ELIM: "cup.out.elim", DECIDER: "cup.out.decider" };
export function stakeText(o: FixtureOutcome): string {
  switch (o.kind) {
    case "TITLE":
      return t("fm.bracket.title");
    case "QUALIFIED":
      return t("cup.out.qualified");
    case "OUT":
      return t("cup.out.out");
    case "ROUND": {
      const game = GROUP_GAME[o.round];
      return game ? t(game) : roundName(o.round);
    }
    case "RECORD":
      return t("cup.out.record", { record: recordOf(o) });
  }
}

// ─── Caminho ─────────────────────────────────────────────────────────────────

export interface PathStep {
  key: string;
  label: string;
  /** done = jogado; next = o de agora; ahead = ainda depende do resto. */
  state: "won" | "lost" | "next" | "ahead";
  opponentId?: string;
  bestOf?: number;
  score?: [number, number];
  matchId?: string;
}

/** Os jogos do clube na edição, o próximo e o que falta até a taça. */
export function pathOf(v: FmCompetitionView, me: string): PathStep[] {
  const nodes = v.stages.flatMap((st) => st.nodes),
    // Rodada do suíço ou grupo se repete de uma fase para outra: a fase vai junto no nome.
    label = (n: FmNode) => {
      const st = v.stages[n.stage ?? 0];
      return v.stages.filter((x) => x.kind === "SWISS").length > 1 && st.kind === "SWISS" ? `${stageName(st)} · R${n.round.slice(1)}` : roundName(n.round);
    },
    mine = nodes
      .filter((n) => n.slots.includes(me) && n.slots.every(Boolean))
      .sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0) || (a.step ?? 0) - (b.step ?? 0)),
    steps = mine.map((n): PathStep => {
      const i = n.slots[0] === me ? 0 : 1;
      return {
        key: n.id, label: label(n), opponentId: n.slots[1 - i]!, bestOf: n.bestOf ?? 1, state: n.winnerId ? (n.winnerId === me ? "won" : "lost") : "next",
        ...(n.score && { score: i ? [n.score[1], n.score[0]] : n.score }), ...(n.matchId && { matchId: n.matchId }),
      };
    });
  if (v.status !== "UPCOMING" && v.status !== "QUALIFIED") return steps;
  const last = mine.at(-1),
    at = last?.stage ?? v.stage,
    knockout = last && (v.stages[at].kind === "KNOCKOUT" || v.stages[at].kind === "SIX"),
    order: FmRound[] = ["R16", "QF", "SF", "F"],
    rest = knockout ? order.slice(order.indexOf(last.round) + 1).map((r): PathStep => ({ key: r, label: roundName(r), state: "ahead" })) : [];
  return [...steps, ...rest, ...v.stages.slice(at + 1).map((st): PathStep => ({ key: st.key, label: stageName(st), state: "ahead" }))];
}

// ─── Mapas da série ──────────────────────────────────────────────────────────

export interface SeriesMap {
  mapId: MapId;
  scoreUser?: number;
  scoreOpponent?: number;
}
/** Mapas do registro. Jogo de um mapa só não tem lista. */
export const mapsOf = (m: F.FmMatchRecord): SeriesMap[] => m.maps ?? [m];

// ─── Suíço ───────────────────────────────────────────────────────────────────

export interface SwissPool {
  wins: number;
  losses: number;
  nodes: FmNode[];
}

/** Jogos de cada rodada, juntos por campanha: quem tem 2–1 só enfrenta quem tem 2–1. */
export function swissPools(st: FmStageView): SwissPool[][] {
  return F.SWISS_ROUNDS.map((round, i) => {
    const table = F.swissTable(st.teams, st.nodes, i),
      pools: SwissPool[] = [];
    for (const n of st.nodes.filter((x) => x.round === round)) {
      const { wins, losses } = table.find((x) => x.clubId === n.slots[0])!;
      let pool = pools.find((p) => p.wins === wins && p.losses === losses);
      if (!pool) pools.push((pool = { wins, losses, nodes: [] }));
      pool.nodes.push(n);
    }
    return pools.sort((a, b) => b.wins - a.wins);
  });
}

// ─── Chave ───────────────────────────────────────────────────────────────────

const LOWER: readonly FmRound[] = ["ELIM", "DECIDER", "LB1", "LB2", "LBF"];
export const CARD = { height: 60, gap: 14, head: 30, link: 28 };

export interface BracketLayout {
  cards: { node: FmNode; x: number; y: number }[];
  heads: { round: FmRound; x: number; y: number }[];
  /** Quem vence segue pela linha. Quem cai muda de chave, sem linha. */
  links: { from: FmNode; path: string }[];
  col: number;
  height: number;
}

/** Colunas pela ordem dos jogos; a chave inferior vai embaixo. Cada jogo fica no meio dos dois que o alimentam. */
export function bracketLayout(nodes: FmNode[], width: number): BracketLayout {
  const { height: h, gap, head, link } = CARD,
    columns = Math.max(...nodes.map((n) => n.step ?? 0)) + 1,
    col = Math.floor((width - (columns - 1) * link) / columns),
    at = new Map<string, number>(),
    out: BracketLayout = { cards: [], heads: [], links: [], col, height: 0 };
  for (const lane of [nodes.filter((n) => !LOWER.includes(n.round)), nodes.filter((n) => LOWER.includes(n.round))]) {
    if (!lane.length) continue;
    const top = out.height + (out.height ? 18 : 0) + head,
      steps = [...new Set(lane.map((n) => n.step ?? 0))].sort((a, b) => a - b),
      tall = Math.max(...steps.map((step) => lane.filter((n) => (n.step ?? 0) === step).length)),
      full = tall * (h + gap) - gap;
    for (const step of steps) {
      const list = lane.filter((n) => (n.step ?? 0) === step),
        x = step * (col + link);
      out.heads.push({ round: list[0].round, x, y: top - head });
      list.forEach((node, i) => {
        const feeds = (node.from ?? []).flatMap((id, side) => (id && !node.loserOf?.[side] && at.has(id) ? [at.get(id)!] : [])),
          // Sem jogo antes dele nesta chave, os cartões dividem a altura.
          y = feeds.length ? feeds.reduce((a, b) => a + b, 0) / feeds.length : top + ((i + 0.5) * full) / list.length - h / 2;
        at.set(node.id, y);
        out.cards.push({ node, x, y });
      });
    }
    out.height = top + full;
  }
  for (const { node, x, y } of out.cards)
    node.from?.forEach((id, side) => {
      const from = !node.loserOf?.[side] && out.cards.find((c) => c.node.id === id);
      if (from) out.links.push({ from: from.node, path: `M${from.x + col} ${from.y + h / 2}H${x - link / 2}V${y + h / 2}H${x}` });
    });
  return out;
}
