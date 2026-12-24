// A chave da Visão Geral: onde fica cada jogo, por onde o clube passou e as vagas que ainda esperam dono.
// x e w vão em % da largura; y e h, em px. A mesma conta serve em qualquer janela, sem medir a tela.
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView, FmStageView } from "../../engine/career/fmCareer";
import { playOut, stageTeams } from "../../engine/career/formats";
import type { FormatId } from "../../data/tournaments";
import type { FmBestOf, FmCompetition, FmNode, FmRound } from "../../engine/career/types";
import { swissPools } from "./bracket";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** De onde sai o dono de um lado vazio: a colocação na fase anterior. */
export interface Seat {
  place: number;
  group?: string;
}
export type Seats = [Seat | null, Seat | null];
export interface BoardCard extends Box {
  node: FmNode;
  seats?: Seats;
}
export interface BoardPool extends Box {
  wins: number;
  losses: number;
  /** Jogos que a campanha tem, sorteados ou não. */
  games: number;
  cards: BoardCard[];
}
export interface BoardRound {
  round: FmRound;
  bestOf: FmBestOf;
  x: number;
  y: number;
  w: number;
  /** Rodada do jogo do clube, ou a última que ele jogou. */
  now: boolean;
  cards: BoardCard[];
  pools: BoardPool[];
}
/** mine = o que o clube já percorreu; win e lose = para onde ele vai daqui; done e open = os outros. */
export type LinkTone = "mine" | "win" | "lose" | "done" | "open";
export interface BoardLink {
  key: string;
  /** Jogo de onde a linha sai. */
  from: string;
  path: string;
  tone: LinkTone;
}
export interface BoardEnd extends Box {
  through: boolean;
  /** null = vaga aberta. */
  seats: (string | null)[];
}
export interface Board {
  key: string;
  group?: string;
  rounds: BoardRound[];
  links: BoardLink[];
  /** Quem fecha a fase: as vagas da próxima e quem saiu. */
  ends: BoardEnd[];
  /** Vagas do grupo, da primeira à última. */
  spots: (string | null)[];
  cup?: Box;
  height: number;
  /** Cartão alto: cabe o nome inteiro. */
  big: boolean;
}
export interface BoardStage {
  stage: number;
  kind: FmStageView["kind"];
  /** Fase sem sorteio: os lados dizem de que colocação virá cada time. */
  ahead: boolean;
  boards: Board[];
  height: number;
}

// ─── Medidas ─────────────────────────────────────────────────────────────────

/** Faixa com o nome da rodada. */
export const TITLE = 24;
/** Título do grupo, com as vagas dele. */
export const GROUP_HEAD = 34;
export const POOL = { row: 28, head: 26, gap: 10 };
const MID = { card: 48, gap: 8 },
  BIG = { card: 64, gap: 14 },
  DENSE = { card: 42, gap: 6 };
/** Altura até onde o evento inteiro aparece de uma vez. Daí para cima, uma fase por vez. */
const WHOLE = 400;
export const STAGE_GAP = 20;

// ─── Fase que ainda não abriu ────────────────────────────────────────────────

const shapes = new Map<FormatId, FmCompetition>();
/** Uma edição de mentira, com números no lugar dos times: as regras do motor dizem quem cruza com quem. */
function shapeOf(formatId: FormatId): FmCompetition {
  const known = shapes.get(formatId);
  if (known) return known;
  const field = Array.from({ length: F.FORMATS[formatId].size }, (_, i) => ({ clubId: `#${i}`, seed: i + 1, points: 0 })),
    shape = playOut({ id: "shape", season: 0, eventIds: [], formatId, field, nodes: [], phase: "ENTRY" }, null, 1, "");
  shapes.set(formatId, shape);
  return shape;
}

const groupsOf = (formatId: FormatId, stage: number) => F.FORMATS[formatId].stages[stage].groups ?? 1;
/** Os jogos de uma fase por vir, com quem entra direto no lugar e a origem de cada vaga. */
export function aheadCards(v: FmCompetitionView, stage: number): { node: FmNode; seats: Seats }[] {
  const shape = shapeOf(v.formatId),
    order = stageTeams(shape, stage),
    { direct, kind } = F.FORMATS[v.formatId].stages[stage],
    straight = direct ? direct[1] - direct[0] + 1 : 0,
    groups = stage ? groupsOf(v.formatId, stage - 1) : 1,
    // No suíço só a primeira rodada se conhece antes.
    nodes = shape.nodes.filter((n) => n.stage === stage && (kind !== "SWISS" || n.round === "R1"));
  return nodes.map((n) => {
    const entry = n.slots.map((id, i) => (n.from?.[i] ? -1 : order.indexOf(id!))),
      side = (at: number) => (at >= 0 && at < straight ? v.field[direct![0] + at]?.clubId ?? null : null),
      seat = (at: number): Seat | null => {
        const k = at - straight;
        return at < 0 || k < 0 ? null : groups > 1 ? { place: Math.floor(k / groups) + 1, group: "ABCD"[k % groups] } : { place: k + 1 };
      };
    return {
      node: { id: n.id, stage: n.stage, step: n.step, round: n.round, bestOf: n.bestOf, group: n.group, from: n.from, loserOf: n.loserOf, slots: [side(entry[0]), side(entry[1])], origin: "SUMMARY" },
      seats: [seat(entry[0]), seat(entry[1])],
    };
  });
}

// ─── Linhas ──────────────────────────────────────────────────────────────────

const mid = (b: Box) => b.y + b.h / 2;
/** Altura do lado do clube no cartão: a linha sai e chega no nome dele. */
const sideY = (c: BoardCard, club: string) => {
  const i = c.node.slots.indexOf(club);
  return i < 0 || c.h < DENSE.card ? mid(c) : c.y + c.h * (i ? 0.75 : 0.25);
};
/** De um jogo ao outro. Com colunas no meio, passa pelo vão livre mais perto. */
function route(a: { x: number; y: number }, b: { x: number; y: number }, gap: number, between: Box[] = []): string {
  const out = a.x + gap / 2,
    into = b.x - gap / 2,
    clear = (y: number) => between.every((c) => y < c.y - 2 || y > c.y + c.h + 2),
    ways = [a.y, b.y, ...between.flatMap((c) => [c.y - 4, c.y + c.h + 4])].filter(clear),
    cost = (y: number) => Math.abs(y - a.y) + Math.abs(y - b.y),
    [through = b.y] = ways.sort((p, q) => cost(p) - cost(q)),
    at = (n: number) => +n.toFixed(3);
  return between.length && out < into
    ? `M${at(a.x)} ${at(a.y)}H${at(out)}V${at(through)}H${at(into)}V${at(b.y)}H${at(b.x)}`
    : `M${at(a.x)} ${at(a.y)}H${at(out)}V${at(b.y)}H${at(b.x)}`;
}

// ─── Suíço ───────────────────────────────────────────────────────────────────

const WINS = 3;
/** Campanhas de cada rodada num suíço de 16: vitórias, derrotas e jogos. A conta fecha sempre igual. */
const SWISS: [number, number, number][][] = [
  [[0, 0, 8]],
  [[1, 0, 4], [0, 1, 4]],
  [[2, 0, 2], [1, 1, 4], [0, 2, 2]],
  [[2, 1, 3], [1, 2, 3]],
  [[2, 2, 3]],
];
const poolHeight = (games: number) => POOL.head + games * POOL.row;
const columnHeight = (pools: [number, number, number][]) => pools.reduce((sum, [, , games]) => sum + poolHeight(games) + POOL.gap, -POOL.gap);

/** Quem fechou a campanha no suíço, na ordem em que fechou: a vaga preenchida não troca de lugar na rodada seguinte. */
function closing(nodes: FmNode[]): { in: string[]; out: string[] } {
  const tally = new Map<string, { in: number; out: number }>(),
    closed = { in: [] as string[], out: [] as string[] };
  for (const n of nodes)
    for (const id of n.winnerId ? n.slots : []) {
      const row = tally.get(id!) ?? { in: 0, out: 0 },
        side = id === n.winnerId ? "in" : "out";
      tally.set(id!, row);
      if (++row[side] === WINS) closed[side].push(id!);
    }
  return closed;
}

function swissBoard(st: FmStageView, first: { node: FmNode; seats: Seats }[], me: string, bestOf: (round: FmRound) => FmBestOf): Board {
  const drawn = st.nodes.length ? swissPools(st) : [],
    gap = 1.8,
    w = (100 - 5 * gap) / 6,
    tall = Math.max(...SWISS.map(columnHeight)),
    mine = st.nodes.filter((n) => n.slots.includes(me)),
    last = mine.at(-1),
    rounds = SWISS.map((shape, i): BoardRound => {
      const round = F.SWISS_ROUNDS[i],
        x = i * (w + gap);
      let y = TITLE + (tall - columnHeight(shape)) / 2;
      return {
        round, bestOf: bestOf(round), x, y: 0, w, cards: [], now: last?.round === round,
        pools: shape.map(([wins, losses, games]): BoardPool => {
          const top = y,
            nodes = drawn[i]?.find((p) => p.wins === wins && p.losses === losses)?.nodes.map((node) => ({ node })) ?? (i ? [] : first);
          y += poolHeight(games) + POOL.gap;
          return {
            x, y: top, w, h: poolHeight(games), wins, losses, games,
            cards: nodes.map((c, k) => ({ ...c, x, y: top + POOL.head + k * POOL.row, w, h: POOL.row })),
          };
        }),
      };
    }),
    seat = POOL.head + (st.advance / 2) * POOL.row,
    closed = closing(st.nodes),
    end = (through: boolean): BoardEnd => {
      const ids = closed[through ? "in" : "out"],
        size = through ? st.advance : st.size - st.advance;
      return { x: 5 * (w + gap), y: through ? TITLE : TITLE + tall - seat, w, h: seat, through, seats: Array.from({ length: size }, (_, i) => ids[i] ?? null) };
    },
    ends = [end(true), end(false)],
    cards = rounds.map((r) => r.pools.flatMap((p) => p.cards)),
    links: BoardLink[] = [],
    // O alto da coluna de resultado é de quem passa; o pé, de quem sai. As rodadas do meio ficam livres nessas alturas.
    lane = (through: boolean) => (through ? TITLE + POOL.head / 2 : TITLE + tall - POOL.row / 2),
    toEnd = (from: BoardCard, through: boolean, tone: LinkTone) =>
      links.push({ key: `${from.node.id}-${through ? "in" : "out"}`, from: from.node.id, tone, path: route({ x: from.x + w, y: mid(from) }, { x: ends[0].x, y: lane(through) }, gap) });
  mine.forEach((n, i) => {
    const step = n.step ?? 0,
      from = cards[step].find((c) => c.node.id === n.id)!,
      next = mine[i + 1],
      to = next && cards[next.step ?? 0].find((c) => c.node.id === next.id),
      { wins, losses } = rounds[step].pools.find((p) => p.cards.includes(from))!;
    if (to) links.push({ key: n.id, from: n.id, tone: "mine", path: route({ x: from.x + w, y: mid(from) }, { x: to.x, y: mid(to) }, gap) });
    else
      for (const won of n.winnerId ? [n.winnerId === me] : [true, false]) {
        const tone: LinkTone = n.winnerId ? "mine" : won ? "win" : "lose",
          after = [wins + Number(won), losses + Number(!won)];
        if (after[won ? 0 : 1] === WINS) toEnd(from, won, tone);
        else {
          const pool = rounds[step + 1].pools.find((p) => p.wins === after[0] && p.losses === after[1])!;
          links.push({ key: `${n.id}-${won ? "win" : "lose"}`, from: n.id, tone, path: route({ x: from.x + w, y: mid(from) }, { x: pool.x, y: pool.y + POOL.head / 2 }, gap) });
        }
      }
  });
  return { key: st.key, rounds, links, ends, spots: [], height: TITLE + tall, big: false };
}

// ─── Chaves ──────────────────────────────────────────────────────────────────

const LOWER: readonly FmRound[] = ["LB1", "LB2", "LBF"];
type Placed = Map<string, { col: number; y: number }>;

/** Coluna e altura de cada jogo. Quem recebe vencedores fica no meio deles. */
function place(kind: FmStageView["kind"], nodes: FmNode[], size: { card: number; gap: number }): { at: Placed; heads: Map<FmRound, { col: number; y: number }>; columns: number; height: number } {
  const at: Placed = new Map(),
    heads = new Map<FmRound, { col: number; y: number }>(),
    pitch = size.card + size.gap,
    rounds = [...new Set(nodes.map((n) => n.round))],
    of = (round: FmRound) => nodes.filter((n) => n.round === round),
    put = (round: FmRound, col: number, top: number, y: (i: number, n: FmNode) => number) => {
      heads.set(round, { col, y: top });
      of(round).forEach((n, i) => at.set(n.id, { col, y: y(i, n) }));
    },
    // Média das alturas de quem alimenta o jogo com o vencedor.
    fed = (n: FmNode) => {
      const ys = (n.from ?? []).flatMap((id, i) => (id && !n.loserOf?.[i] && at.has(id) ? [at.get(id)!.y] : []));
      return ys.reduce((a, b) => a + b, 0) / ys.length;
    };
  if (kind === "GSL") {
    // Vencedores em cima, eliminação embaixo e o decisivo no meio dos dois.
    const low = pitch + TITLE;
    put("OPEN", 0, 0, (i) => TITLE + i * low);
    put("WINNERS", 1, 0, () => TITLE);
    put("ELIM", 1, low, () => TITLE + low);
    put("DECIDER", 2, low / 2, () => TITLE + low / 2);
    return { at, heads, columns: 3, height: TITLE + low + size.card };
  }
  const upper = rounds.filter((r) => !LOWER.includes(r)),
    lower = rounds.filter((r) => LOWER.includes(r)),
    rows = of(upper[0]).length,
    tall = TITLE + rows * pitch - size.gap;
  upper.forEach((r, i) => put(r, kind === "DOUBLE8" ? of(r)[0].step ?? 0 : i, 0, (k, n) => (i ? fed(n) : TITLE + k * pitch)));
  if (kind === "DOUBLE16") {
    // A chave inferior ao lado, na altura da semifinal superior: oito linhas bastam.
    const mirror = of("UB2").map((n) => at.get(n.id)!.y);
    lower.forEach((r, i) => put(r, 2 + i, 0, (k) => mirror[k]));
    return { at, heads, columns: 4, height: tall };
  }
  const top = tall + 10;
  lower.forEach((r, i) => put(r, of(r)[0].step ?? 0, top, (k, n) => (i ? fed(n) : top + TITLE + k * pitch)));
  return {
    at, heads, columns: Math.max(...[...heads.values()].map((h) => h.col)) + 1,
    height: lower.length ? top + TITLE + of(lower[0]).length * pitch - size.gap : tall,
  };
}

/** Quem o grupo classifica, do primeiro ao último. null = ainda sem dono. */
function spotsOf(kind: FmStageView["kind"], nodes: FmNode[], count: number): (string | null)[] {
  const won = (round: FmRound) => nodes.filter((n) => n.round === round).map((n) => n.winnerId ?? null),
    lost = (round: FmRound) => nodes.filter((n) => n.round === round).map((n) => F.loserOf(n));
  switch (kind) {
    case "GSL":
      return [...won("WINNERS"), ...won("DECIDER"), ...lost("DECIDER")].slice(0, count);
    case "DOUBLE8":
      return [...won("UBF"), ...lost("UBF"), ...won("LBF")].slice(0, count);
    case "DOUBLE16":
      return [...won("UB2"), ...won("LB2")];
    default:
      return [];
  }
}

function bracketBoard(st: FmStageView, list: { node: FmNode; seats?: Seats }[], me: string, count: number, size: { card: number; gap: number }): Board {
  const nodes = list.map((c) => c.node),
    group = nodes[0].group,
    { at, heads, columns, height } = place(st.kind, nodes, size),
    knockout = st.kind === "KNOCKOUT" || st.kind === "SIX",
    ends16 = st.kind === "DOUBLE16",
    gap = knockout ? 3.2 : ends16 ? 2 : 4,
    // A taça, ou as vagas, no fim da linha.
    tail = knockout ? 13 : 0,
    share = columns + Number(ends16),
    w = Math.min(knockout ? 30 : 100, (100 - tail - (share - 1 + Number(knockout)) * gap) / share),
    card = (c: { node: FmNode; seats?: Seats }): BoardCard => {
      const p = at.get(c.node.id)!;
      return { ...c, x: p.col * (w + gap), y: p.y, w, h: size.card };
    },
    cards = list.map(card),
    byId = new Map(cards.map((c) => [c.node.id, c])),
    mine = cards.filter((c) => c.node.slots.includes(me)).sort((a, b) => (a.node.step ?? 0) - (b.node.step ?? 0)),
    last = mine.at(-1),
    cup: Box | undefined = knockout ? { x: columns * (w + gap), y: TITLE, w: 100 - columns * (w + gap), h: height - TITLE } : undefined,
    links: BoardLink[] = [],
    lit = new Set<string>(),
    between = (a: BoardCard, b: BoardCard) => cards.filter((c) => c.x > a.x + 0.1 && c.x < b.x - 0.1),
    join = (a: BoardCard, b: BoardCard, tone: LinkTone, club = "") => {
      const key = `${a.node.id}>${b.node.id}`;
      if (lit.has(key)) return;
      lit.add(key);
      links.push({ key, from: a.node.id, tone, path: route({ x: a.x + w, y: sideY(a, club) }, { x: b.x, y: sideY(b, club) }, gap, between(a, b)) });
    },
    crown = (a: BoardCard, tone: LinkTone, club = "") => links.push({ key: `${a.node.id}>cup`, from: a.node.id, tone, path: `M${a.x + w} ${sideY(a, club)}H${cup!.x}` }),
    follow = (a: BoardCard, loser: boolean) => cards.find((c) => c.node.from?.some((id, i) => id === a.node.id && !!c.node.loserOf?.[i] === loser)),
    seat = POOL.head + 4 * POOL.row,
    result = columns * (w + gap),
    // Fase que acaba em lista: quem passa sai pelo alto, quem cai sai pelo pé.
    toEnd = (a: BoardCard, through: boolean, tone: LinkTone, club: string) => links.push({
      key: `${a.node.id}-${through ? "in" : "out"}`, from: a.node.id, tone,
      path: route({ x: a.x + w, y: sideY(a, club) }, { x: result, y: through ? TITLE + POOL.head / 2 : height - POOL.row / 2 }, gap, cards.filter((c) => c.x > a.x + 0.1)),
    });
  mine.slice(1).forEach((c, i) => join(mine[i], c, "mine", me));
  if (last && !last.node.winnerId) {
    // Daqui até a taça, se ganhar tudo. Perdendo, a segunda chance, quando ela existe.
    let from = last;
    for (let to = follow(from, false); to; to = follow(from, false)) {
      join(from, to, "win", from === last ? me : "");
      from = to;
    }
    if (cup) crown(from, "win", from === last ? me : "");
    if (ends16) toEnd(from, true, "win", from === last ? me : "");
    const second = last.node.slots.every(Boolean) && follow(last, true);
    if (second) join(last, second, "lose", me);
    else if (ends16) toEnd(last, false, "lose", me);
  } else if (last && ends16) {
    const won = last.node.winnerId === me;
    if (!follow(last, !won)) toEnd(last, won, "mine", me);
  }
  for (const c of cards)
    c.node.from?.forEach((id, i) => {
      const from = id && !c.node.loserOf?.[i] && byId.get(id);
      if (from) join(from, c, from.node.winnerId ? "done" : "open");
    });
  const final = cards.find((c) => c.node.round === "F");
  if (cup && final && !links.some((l) => l.key.endsWith(">cup"))) crown(final, final.node.winnerId === me ? "mine" : final.node.winnerId ? "done" : "open", final.node.winnerId);
  const out = [...nodes.filter((n) => n.round === "LB1"), ...nodes.filter((n) => n.round === "LB2")].map((n) => F.loserOf(n)),
    end = (through: boolean): BoardEnd => ({
      x: result, y: through ? TITLE : height - seat, w, h: seat, through,
      seats: through ? spotsOf(st.kind, nodes, 8) : [...out.filter(Boolean), ...out.filter((x) => !x)],
    });
  return {
    key: st.key + (group ?? ""), ...(group && { group }), links, cup, height, big: size === BIG,
    spots: ends16 ? [] : spotsOf(st.kind, nodes, count),
    ends: ends16 ? [end(true), end(false)] : [],
    rounds: [...heads].map(([round, h]): BoardRound => ({
      round, bestOf: nodes.find((n) => n.round === round)!.bestOf ?? 1, x: h.col * (w + gap), y: h.y, w, pools: [],
      now: last?.node.round === round, cards: cards.filter((c) => c.node.round === round),
    })),
  };
}

// ─── Fase inteira ────────────────────────────────────────────────────────────

/** Uma fase desenhada: o suíço, a chave ou os grupos, com o do clube na frente. */
export function boardStage(v: FmCompetitionView, stage: number, me: string, small = false): BoardStage {
  const st = v.stages[stage],
    ahead = !st.nodes.length,
    spec = F.FORMATS[v.formatId].stages[stage],
    list: { node: FmNode; seats?: Seats }[] = ahead ? aheadCards(v, stage) : st.nodes.map((node) => ({ node }));
  if (st.kind === "SWISS") {
    const board = swissBoard(st, ahead ? (list as { node: FmNode; seats: Seats }[]) : [], me, (round) => spec.bestOf(round, false));
    return { stage, kind: st.kind, ahead, boards: [board], height: board.height };
  }
  const names = [...new Set(list.map((c) => c.node.group ?? ""))],
    knockout = st.kind === "KNOCKOUT" || st.kind === "SIX",
    size = knockout ? (st.size === 16 ? DENSE : small ? MID : BIG) : st.kind === "DOUBLE16" ? DENSE : MID,
    count = st.advance / names.length,
    has = (b: Board) => Number(b.rounds.some((r) => r.cards.some((c) => c.node.slots.includes(me)))),
    boards = names.map((g) => bracketBoard(st, list.filter((c) => (c.node.group ?? "") === g), me, count, size)).sort((a, b) => has(b) - has(a)),
    // Os grupos andam de dois em dois.
    rows = Math.ceil(boards.length / 2);
  return { stage, kind: st.kind, ahead, boards, height: names.length > 1 ? rows * (GROUP_HEAD + boards[0].height) + (rows - 1) * STAGE_GAP : boards[0].height };
}

/** As fases que a tela mostra juntas: o evento inteiro, quando ele cabe. */
export function wholeCup(v: FmCompetitionView, me: string): BoardStage[] | null {
  const all = v.stages.map((_, i) => boardStage(v, i, me, v.stages.length > 1)),
    total = all.reduce((sum, st) => sum + st.height, 0) + (all.length - 1) * (STAGE_GAP + TITLE);
  return total <= WHOLE ? all : null;
}

/** Fase em que a tela abre: a do próximo jogo, a que o clube espera, ou aquela em que ele caiu. */
export function focusStage(v: FmCompetitionView, me: string): number {
  const last = v.stages.findLastIndex((st) => st.nodes.some((n) => n.slots.includes(me)) || st.teams.includes(me));
  return v.status === "ABSENT" || last < 0 ? v.stage : last;
}

/** Campanha do clube na fase: "2–1" no suíço, vitórias e derrotas na chave. */
export function stageRecord(st: FmStageView, me: string): { wins: number; losses: number } | null {
  const played = st.nodes.filter((n) => n.winnerId && n.slots.includes(me));
  return played.length || st.teams.includes(me)
    ? { wins: played.filter((n) => n.winnerId === me).length, losses: played.filter((n) => n.winnerId !== me).length }
    : null;
}
