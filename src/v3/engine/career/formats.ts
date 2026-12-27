// Formato dos campeonatos: quem entra em cada fase, quem joga com quem e quem passa. Regras puras, sem o save da carreira.
import { makeRng } from '../../../engine/rng.ts';
import type { FormatId } from '../../data/tournaments.ts';
import { hashSeed } from '../career.ts';
import { mapScore } from '../overtime.ts';
import type { FmBestOf, FmCompetition, FmNode, FmRound } from './types.ts';

export type StageKind = 'SWISS' | 'DOUBLE16' | 'DOUBLE8' | 'GSL' | 'KNOCKOUT' | 'SIX';
export type StageKey = 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'GROUPS' | 'PLAYOFFS' | 'BRACKET';

export interface StageSpec {
  key: StageKey;
  kind: StageKind;
  /** Times na fase e quantos seguem. */
  size: number;
  advance: number;
  /** Seeds da lista de inscritos que entram direto aqui, do primeiro ao último, contando de 0. */
  direct?: [number, number];
  groups?: number;
  /** `decisive` = no suíço, o jogo que classifica ou elimina. */
  bestOf: (round: FmRound, decisive: boolean) => FmBestOf;
  /** Semana do evento em que a rodada acontece. */
  part?: (round: FmRound) => 0 | 1;
}
export interface FormatSpec { size: number; stages: StageSpec[] }

const always = (n: FmBestOf) => () => n;
/** Todo jogo em MD3 e a final em MD5. */
const finalInFive = (round: FmRound): FmBestOf => (round === 'F' ? 5 : 3);
const secondWeek = (): 1 => 1;
const swiss = (key: StageKey, direct: [number, number] | undefined, bestOf: StageSpec['bestOf']): StageSpec =>
  ({ key, kind: 'SWISS', size: 16, advance: 8, ...(direct && { direct }), bestOf });
/** MD1, menos o jogo que classifica ou elimina. */
const swissOnes: StageSpec['bestOf'] = (_, decisive) => (decisive ? 3 : 1);
const eight = (extra: Partial<StageSpec> = {}): StageSpec => ({ key: 'PLAYOFFS', kind: 'KNOCKOUT', size: 8, advance: 1, bestOf: finalInFive, ...extra });
const six = (extra: Partial<StageSpec> = {}): StageSpec => ({ key: 'PLAYOFFS', kind: 'SIX', size: 6, advance: 1, bestOf: finalInFive, ...extra });
/** Dois grupos de oito em dupla eliminação; passam três de cada. */
const doubleGroups = (direct: [number, number]): StageSpec => ({ key: 'GROUPS', kind: 'DOUBLE8', size: 16, groups: 2, advance: 6, direct, bestOf: always(3) });
const gsl = (groups: number, each: 2 | 3, bestOf: StageSpec['bestOf']): StageSpec =>
  ({ key: 'GROUPS', kind: 'GSL', size: groups * 4, groups, advance: groups * each, direct: [0, groups * 4 - 1], bestOf });
const openingInOne: StageSpec['bestOf'] = (round) => (round === 'OPEN' ? 1 : 3);

export const FORMATS: Record<FormatId, FormatSpec> = {
  // 32 times, três fases suíças de 16 e mata-mata de oito.
  MAJOR: { size: 32, stages: [swiss('STAGE_1', [16, 31], swissOnes), swiss('STAGE_2', [8, 15], swissOnes), swiss('STAGE_3', [0, 7], always(3)), eight({ part: secondWeek })] },
  // 24 times: a primeira fase em dupla eliminação dá oito vagas nos grupos.
  MASTERS_24: {
    size: 24, stages: [{ key: 'STAGE_1', kind: 'DOUBLE16', size: 16, advance: 8, direct: [8, 23], bestOf: always(3) }, doubleGroups([0, 7]), six({ part: secondWeek })],
  },
  MASTERS_16: { size: 16, stages: [doubleGroups([0, 15]), six()] },
  RIVALS_8: { size: 8, stages: [gsl(2, 3, always(3)), six()] },
  PRO_LEAGUE: { size: 24, stages: [swiss('STAGE_1', [8, 23], always(3)), swiss('STAGE_2', [0, 7], always(3)), eight()] },
  SWISS_16: { size: 16, stages: [swiss('GROUPS', [0, 15], always(3)), eight()] },
  GSL_16: { size: 16, stages: [gsl(4, 2, openingInOne), eight({ bestOf: always(3) })] },
  GSL_8: { size: 8, stages: [gsl(2, 2, openingInOne), eight({ size: 4, bestOf: always(3) })] },
  WORLD_CUP: {
    size: 16, stages: [{ key: 'BRACKET', kind: 'KNOCKOUT', size: 16, advance: 1, direct: [0, 15], bestOf: finalInFive, part: (r) => (r === 'SF' || r === 'F' ? 1 : 0) }],
  },
  CUP_16: { size: 16, stages: [{ key: 'BRACKET', kind: 'KNOCKOUT', size: 16, advance: 1, direct: [0, 15], bestOf: (r) => (r === 'SF' || r === 'F' ? 3 : 1) }] },
  CUP_8: { size: 8, stages: [{ key: 'BRACKET', kind: 'KNOCKOUT', size: 8, advance: 1, direct: [0, 7], bestOf: (r) => (r === 'QF' ? 1 : 3) }] },
};

// ─── Fases ───────────────────────────────────────────────────────────────────

export const SWISS_ROUNDS = ['R1', 'R2', 'R3', 'R4', 'R5'] as const;
const SWISS_WINS = 3;
export const isSwissNode = (n: Pick<FmNode, 'round'>) => (SWISS_ROUNDS as readonly string[]).includes(n.round);
export const nodesOf = (nodes: FmNode[], stage: number) => nodes.filter((n) => (n.stage ?? 0) === stage);
export const loserOf = (n: FmNode): string | null => (n.winnerId ? n.slots.find((x) => x !== n.winnerId) ?? null : null);

/** Lado de um nó: um seed da fase, o vencedor ou o perdedor de outro nó. */
type Side = number | `W:${string}` | `L:${string}`;
interface Slot { key: string; round: FmRound; step: number; a: Side; b: Side }

const GSL_SLOTS: Slot[] = [
  { key: 'o1', round: 'OPEN', step: 0, a: 0, b: 3 }, { key: 'o2', round: 'OPEN', step: 0, a: 1, b: 2 },
  { key: 'w', round: 'WINNERS', step: 1, a: 'W:o1', b: 'W:o2' }, { key: 'e', round: 'ELIM', step: 1, a: 'L:o1', b: 'L:o2' },
  { key: 'd', round: 'DECIDER', step: 2, a: 'L:w', b: 'W:e' },
];
const GSL_RANK: Side[] = ['W:w', 'W:d', 'L:d', 'L:e'];

const DOUBLE8_SLOTS: Slot[] = [
  { key: 'u1', round: 'UB1', step: 0, a: 0, b: 7 }, { key: 'u2', round: 'UB1', step: 0, a: 3, b: 4 },
  { key: 'u3', round: 'UB1', step: 0, a: 1, b: 6 }, { key: 'u4', round: 'UB1', step: 0, a: 2, b: 5 },
  { key: 's1', round: 'UB2', step: 1, a: 'W:u1', b: 'W:u2' }, { key: 's2', round: 'UB2', step: 1, a: 'W:u3', b: 'W:u4' },
  { key: 'l1', round: 'LB1', step: 1, a: 'L:u1', b: 'L:u2' }, { key: 'l2', round: 'LB1', step: 1, a: 'L:u3', b: 'L:u4' },
  // Quem cai da semifinal superior troca de lado para não repetir o adversário.
  { key: 'm1', round: 'LB2', step: 2, a: 'L:s2', b: 'W:l1' }, { key: 'm2', round: 'LB2', step: 2, a: 'L:s1', b: 'W:l2' },
  { key: 'uf', round: 'UBF', step: 3, a: 'W:s1', b: 'W:s2' }, { key: 'lf', round: 'LBF', step: 3, a: 'W:m1', b: 'W:m2' },
];
const DOUBLE8_RANK: Side[] = ['W:uf', 'L:uf', 'W:lf'];

/** Ordem de chave em que os melhores seeds só se cruzam no fim. */
function bracketOrder(size: number): number[] {
  let order = [0];
  while (order.length < size) order = order.flatMap((seed, i) => (i % 2 ? [order.length * 2 - 1 - seed, seed] : [seed, order.length * 2 - 1 - seed]));
  return order;
}

const KNOCKOUT_ROUND: Record<number, FmRound> = { 16: 'R16', 8: 'QF', 4: 'SF', 2: 'F' };
function knockoutSlots(size: number): Slot[] {
  const order = bracketOrder(size);
  const slots: Slot[] = [];
  for (let teams = size, step = 0; teams > 1; teams /= 2, step++) {
    const round = KNOCKOUT_ROUND[teams];
    const before = KNOCKOUT_ROUND[teams * 2];
    for (let i = 0; i < teams / 2; i++) {
      slots.push(step === 0 ? { key: `${round}${i + 1}`, round, step, a: order[i * 2], b: order[i * 2 + 1] }
        : { key: `${round}${i + 1}`, round, step, a: `W:${before}${i * 2 + 1}`, b: `W:${before}${i * 2 + 2}` });
    }
  }
  return slots;
}

/** Campeões de grupo (0 e 1) esperam na semifinal; segundos (2 e 3) e terceiros (4 e 5) cruzam os grupos nas quartas. */
const SIX_SLOTS: Slot[] = [
  { key: 'q1', round: 'QF', step: 0, a: 3, b: 4 }, { key: 'q2', round: 'QF', step: 0, a: 2, b: 5 },
  { key: 's1', round: 'SF', step: 1, a: 0, b: 'W:q1' }, { key: 's2', round: 'SF', step: 1, a: 1, b: 'W:q2' },
  { key: 'f', round: 'F', step: 2, a: 'W:s1', b: 'W:s2' },
];

const DOUBLE16_SLOTS: Slot[] = (() => {
  const order = bracketOrder(16);
  const eightOf = (make: (i: number) => Slot) => Array.from({ length: 8 }, (_, i) => make(i));
  const fourOf = (make: (i: number) => Slot) => Array.from({ length: 4 }, (_, i) => make(i));
  return [
    ...eightOf((i) => ({ key: `u${i + 1}`, round: 'UB1', step: 0, a: order[i * 2], b: order[i * 2 + 1] })),
    ...fourOf((i) => ({ key: `s${i + 1}`, round: 'UB2', step: 1, a: `W:u${i * 2 + 1}`, b: `W:u${i * 2 + 2}` })),
    ...fourOf((i) => ({ key: `l${i + 1}`, round: 'LB1', step: 1, a: `L:u${i * 2 + 1}`, b: `L:u${i * 2 + 2}` })),
    ...fourOf((i) => ({ key: `m${i + 1}`, round: 'LB2', step: 2, a: `L:s${4 - i}`, b: `W:l${i + 1}` })),
  ];
})();
const DOUBLE16_RANK: Side[] = ['W:s1', 'W:s2', 'W:s3', 'W:s4', 'W:m1', 'W:m2', 'W:m3', 'W:m4'];

const templateOf = (spec: StageSpec): Slot[] =>
  ({ SWISS: [], GSL: GSL_SLOTS, DOUBLE8: DOUBLE8_SLOTS, DOUBLE16: DOUBLE16_SLOTS, SIX: SIX_SLOTS, KNOCKOUT: spec.kind === 'KNOCKOUT' ? knockoutSlots(spec.size) : [] })[spec.kind];
const rankOf = (spec: StageSpec): Side[] => ({ SWISS: [], GSL: GSL_RANK, DOUBLE8: DOUBLE8_RANK, DOUBLE16: DOUBLE16_RANK, SIX: ['W:f' as const], KNOCKOUT: ['W:F1' as const] })[spec.kind];

const GROUP_NAMES = ['A', 'B', 'C', 'D'];
/** Seeds em serpentina: 1 no A, 2 no B, 3 no B, 4 no A. */
function dealGroups(teams: string[], groups: number): string[][] {
  const out: string[][] = Array.from({ length: groups }, () => []);
  teams.forEach((id, i) => {
    const row = Math.floor(i / groups);
    out[row % 2 ? groups - 1 - (i % groups) : i % groups].push(id);
  });
  return out;
}

const nodeId = (edition: FmCompetition, stage: number, round: FmRound, n: number) => `${edition.id}-s${stage + 1}-${round.toLowerCase()}-${n}`;

/** Todos os jogos de uma fase em chave, com os lados que dependem de outro jogo ainda vazios. */
function openBracket(edition: FmCompetition, stage: number, spec: StageSpec, teams: string[]): FmNode[] {
  const template = templateOf(spec);
  const groups = spec.groups ? dealGroups(teams, spec.groups) : [teams];
  const count: Record<string, number> = {};
  return groups.flatMap((ids, g) => {
    const names = new Map(template.map((slot) => {
      count[slot.round] = (count[slot.round] ?? 0) + 1;
      return [slot.key, nodeId(edition, stage, slot.round, count[slot.round])];
    }));
    return template.map((slot): FmNode => {
      const feed = (side: Side) => (typeof side === 'number' ? null : names.get(side.slice(2))!);
      const sides = [slot.a, slot.b] as const;
      return {
        id: names.get(slot.key)!, stage, step: slot.step, round: slot.round, bestOf: spec.bestOf(slot.round, false),
        ...(spec.groups && { group: GROUP_NAMES[g] }),
        slots: sides.map((s) => (typeof s === 'number' ? ids[s] : null)) as FmNode['slots'],
        ...(sides.some((s) => typeof s === 'string') && { from: sides.map(feed) as FmNode['from'] }),
        ...(sides.some((s) => typeof s === 'string' && s[0] === 'L') && { loserOf: sides.map((s) => typeof s === 'string' && s[0] === 'L') as [boolean, boolean] }),
        origin: 'SUMMARY',
      };
    });
  });
}

// ─── Suíço ───────────────────────────────────────────────────────────────────

export interface StageStanding { clubId: string; wins: number; losses: number; /** Vitórias menos derrotas dos adversários enfrentados. */ buchholz: number }

/** Campanha de cada time depois da rodada (0 = antes de começar). Desempate por Buchholz e, depois, pelo seed. */
export function swissTable(teams: string[], nodes: FmNode[], round: number = SWISS_ROUNDS.length): StageStanding[] {
  const table = new Map(teams.map((id) => [id, { clubId: id, wins: 0, losses: 0, buchholz: 0 }]));
  const played = nodes.filter((n) => isSwissNode(n) && n.winnerId && SWISS_ROUNDS.indexOf(n.round as (typeof SWISS_ROUNDS)[number]) < round);
  for (const n of played) for (const id of n.slots) {
    const row = id && table.get(id);
    if (row) row[id === n.winnerId ? 'wins' : 'losses']++;
  }
  for (const n of played) {
    const [a, b] = n.slots.map((id) => table.get(id!));
    if (!a || !b) continue;
    a.buchholz += b.wins - b.losses;
    b.buchholz += a.wins - a.losses;
  }
  return [...table.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.buchholz - a.buchholz || teams.indexOf(a.clubId) - teams.indexOf(b.clubId));
}

const pairKey = (a: string, b: string) => [a, b].sort().join('|');

/** Pares do grupo com o mínimo de revanches. O melhor colocado procura o pior ainda livre. */
function pairGroup(ids: string[], met: Set<string>): [string, string][] {
  let best: { pairs: [string, string][]; repeats: number } | null = null;
  const search = (rest: string[], pairs: [string, string][], repeats: number) => {
    if (best && (best.repeats === 0 || repeats >= best.repeats)) return;
    if (!rest.length) { best = { pairs, repeats }; return; }
    const [first, ...others] = rest;
    for (let i = others.length - 1; i >= 0; i--) {
      search(others.filter((_, j) => j !== i), [...pairs, [first, others[i]]], repeats + Number(met.has(pairKey(first, others[i]))));
    }
  };
  search(ids, [], 0);
  return best!.pairs;
}

/** Próxima rodada do suíço, com quem tem a mesma campanha. Vazia quando todos já passaram ou caíram. */
function nextSwissRound(edition: FmCompetition, stage: number, spec: StageSpec, teams: string[], nodes: FmNode[], step: number): FmNode[] {
  const alive = swissTable(teams, nodes).filter((t) => t.wins < SWISS_WINS && t.losses < SWISS_WINS);
  if (!alive.length) return [];
  const met = new Set(nodes.map((n) => pairKey(n.slots[0]!, n.slots[1]!)));
  const groups = new Map<string, StageStanding[]>();
  for (const t of alive) groups.set(`${t.wins}-${t.losses}`, [...(groups.get(`${t.wins}-${t.losses}`) ?? []), t]);
  const round = SWISS_ROUNDS[step];
  let n = 0;
  return [...groups.values()].flatMap((group) => {
    const decisive = group[0].wins === SWISS_WINS - 1 || group[0].losses === SWISS_WINS - 1;
    const ids = group.map((t) => t.clubId);
    // Na abertura, a metade de cima pega a de baixo na mesma ordem.
    const pairs = step === 0 ? ids.slice(0, ids.length / 2).map((a, i): [string, string] => [a, ids[ids.length / 2 + i]]) : pairGroup(ids, met);
    return pairs.map((slots): FmNode => ({ id: nodeId(edition, stage, round, ++n), stage, step, round, bestOf: spec.bestOf(round, decisive), slots, origin: 'SUMMARY' }));
  });
}

// ─── Andamento ───────────────────────────────────────────────────────────────

export const specOf = (edition: Pick<FmCompetition, 'formatId'>): FormatSpec | null => (edition.formatId ? FORMATS[edition.formatId] : null);
const seedsOf = (edition: FmCompetition) => edition.field.map((f) => f.clubId);

/** Times da fase, em ordem de seed: os que entram direto e, depois, os classificados da anterior. */
export function stageTeams(edition: FmCompetition, stage: number): string[] {
  const spec = specOf(edition)!.stages[stage];
  const direct = spec.direct ? seedsOf(edition).slice(spec.direct[0], spec.direct[1] + 1) : [];
  return [...direct, ...(stage > 0 ? qualified(edition, stage - 1) : [])];
}

const stageDone = (edition: FmCompetition, stage: number): boolean => {
  const nodes = nodesOf(edition.nodes, stage);
  if (!nodes.length || nodes.some((n) => !n.winnerId)) return false;
  return specOf(edition)!.stages[stage].kind !== 'SWISS' || swissTable(stageTeams(edition, stage), nodes).every((t) => t.wins === SWISS_WINS || t.losses === SWISS_WINS);
};

/** Quem passou da fase, do primeiro ao último seed da próxima. Vazio enquanto ela não acaba. */
export function qualified(edition: FmCompetition, stage: number): string[] {
  if (!stageDone(edition, stage)) return [];
  const spec = specOf(edition)!.stages[stage];
  const nodes = nodesOf(edition.nodes, stage);
  if (spec.kind === 'SWISS') return swissTable(stageTeams(edition, stage), nodes).slice(0, spec.advance).map((t) => t.clubId);
  const groups = spec.groups ? GROUP_NAMES.slice(0, spec.groups).map((g) => nodes.filter((n) => n.group === g)) : [nodes];
  const template = templateOf(spec);
  const each = spec.advance / groups.length;
  // Primeiros de todos os grupos, depois segundos, depois terceiros.
  return rankOf(spec).slice(0, each).flatMap((side) => groups.map((list) => {
    const node = list[template.findIndex((t) => t.key === String(side).slice(2))];
    return String(side)[0] === 'W' ? node.winnerId! : loserOf(node)!;
  }));
}

export const currentStage = (edition: FmCompetition) => Math.max(0, ...edition.nodes.map((n) => n.stage ?? 0));

/** Preenche os lados que já têm dono. */
function fillSlots(nodes: FmNode[]): FmNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return nodes.map((n) => {
    if (!n.from || n.slots.every(Boolean)) return n;
    const slots = n.slots.map((id, i) => {
      const feed = n.from![i] ? byId.get(n.from![i]!) : undefined;
      return id ?? (feed ? (n.loserOf?.[i] ? loserOf(feed) : feed.winnerId ?? null) : null);
    }) as FmNode['slots'];
    return { ...n, slots };
  });
}

const POINTS_SCALE = 420;
export const winsNeeded = (bestOf: number) => Math.ceil(bestOf / 2);

/** Série entre outros clubes: mapa a mapa pelos pontos do ranking. Mesma edição e mesmo nó, mesmo placar. */
export function drawSeries(edition: FmCompetition, salt: string, node: FmNode): Pick<FmNode, 'winnerId' | 'score'> {
  const [a, b] = node.slots as [string, string];
  const points = new Map(edition.field.map((f) => [f.clubId, f.points]));
  const chance = 1 / (1 + Math.exp(-((points.get(a) ?? 0) - (points.get(b) ?? 0)) / POINTS_SCALE));
  const rng = makeRng(hashSeed(`${salt}-${node.id}-${a}-${b}`));
  if ((node.bestOf ?? 1) === 1) {
    const won = rng() < chance;
    const [high, low] = mapScore(rng, 3 + Math.floor(rng() * 9));
    return { winnerId: won ? a : b, score: won ? [high, low] : [low, high] };
  }
  const need = winsNeeded(node.bestOf!);
  const score: [number, number] = [0, 0];
  while (Math.max(...score) < need) score[rng() < chance ? 0 : 1]++;
  return { winnerId: score[0] === need ? a : b, score };
}

const partOf = (spec: StageSpec, round: FmRound) => spec.part?.(round) ?? 0;
/** Semana do evento em que o jogo acontece. */
export const partOfNode = (edition: FmCompetition, n: FmNode) => partOf(specOf(edition)!.stages[n.stage ?? 0], n.round);

/** Jogo do clube pronto para acontecer. */
export const pendingNode = (edition: FmCompetition, clubId: string): FmNode | null =>
  edition.nodes.find((n) => !n.winnerId && n.slots.every(Boolean) && n.slots.includes(clubId)) ?? null;

/**
 * Anda com a edição até o próximo jogo de `clubId`, o fim da semana pedida ou a taça. Cada rodada espera o jogo dele: os
 * outros confrontos só ganham resultado depois. Com uma lista, a rodada espera todos eles. Sem `clubId`, vai direto. Em -1, só
 * sorteia a primeira rodada.
 */
export function playOut(input: FmCompetition, clubId: string | readonly string[] | null, part: -1 | 0 | 1, salt: string): FmCompetition {
  const waits = typeof clubId === 'string' ? [clubId] : clubId ?? [];
  const spec = specOf(input);
  if (!spec) return input;
  let edition = input;
  for (;;) {
    const stage = currentStage(edition);
    const now = spec.stages[stage];
    const nodes = nodesOf(edition.nodes, stage);
    const open = nodes.filter((n) => !n.winnerId);
    if (open.length) {
      const step = Math.min(...open.map((n) => n.step ?? 0));
      const round = open.filter((n) => (n.step ?? 0) === step);
      if (partOf(now, round[0].round) > part || round.some((n) => n.slots.some((id) => id && waits.includes(id)))) return edition;
      const played = new Map(round.map((n) => [n.id, { ...n, ...drawSeries(edition, salt, n) }]));
      edition = { ...edition, nodes: fillSlots(edition.nodes.map((n) => played.get(n.id) ?? n)) };
      continue;
    }
    if (nodes.length && now.kind === 'SWISS') {
      const next = nextSwissRound(edition, stage, now, stageTeams(edition, stage), nodes, Math.max(...nodes.map((n) => n.step ?? 0)) + 1);
      if (next.length) { edition = { ...edition, nodes: [...edition.nodes, ...next] }; continue; }
    }
    const opening = nodes.length ? stage + 1 : stage;
    if (opening >= spec.stages.length) return { ...edition, phase: 'CLOSED' };
    const following = spec.stages[opening];
    const teams = stageTeams(edition, opening);
    const fresh = following.kind === 'SWISS' ? nextSwissRound(edition, opening, following, teams, [], 0) : openBracket(edition, opening, following, teams);
    edition = { ...edition, phase: following.key === 'PLAYOFFS' || following.key === 'BRACKET' ? 'PLAYOFF' : 'SWISS', nodes: [...edition.nodes, ...fresh] };
  }
}

/** Grava o resultado de um jogo que aconteceu de verdade. */
export const settleNode = (edition: FmCompetition, id: string, change: Pick<FmNode, 'winnerId' | 'score' | 'matchId' | 'origin'>): FmCompetition =>
  ({ ...edition, nodes: fillSlots(edition.nodes.map((n) => (n.id === id ? { ...n, ...change } : n))) });

export const finalOf = (edition: FmCompetition): FmNode | null => edition.nodes.find((n) => n.round === 'F') ?? null;
export const championOf = (edition: FmCompetition): string | null => finalOf(edition)?.winnerId ?? null;

/** O clube ainda disputa a taça? */
export function isAlive(edition: FmCompetition, clubId: string): boolean {
  const spec = specOf(edition);
  if (!spec || edition.phase === 'CLOSED' || !edition.field.some((f) => f.clubId === clubId)) return false;
  if (pendingNode(edition, clubId)) return true;
  const stage = currentStage(edition);
  const seed = edition.field.findIndex((f) => f.clubId === clubId);
  if (spec.stages.some((s, i) => (i > stage || !edition.nodes.length) && s.direct && seed >= s.direct[0] && seed <= s.direct[1])) return true;
  if (stageDone(edition, stage)) return stage < spec.stages.length - 1 && qualified(edition, stage).includes(clubId);
  if (spec.stages[stage].kind === 'SWISS') return (swissTable(stageTeams(edition, stage), nodesOf(edition.nodes, stage)).find((t) => t.clubId === clubId)?.losses ?? SWISS_WINS) < SWISS_WINS;
  // Na chave, quem tem um lado garantido em algum jogo por vir segue vivo.
  return edition.nodes.some((n) => !n.winnerId && n.slots.includes(clubId));
}

/** Colocação final, da melhor à pior posição do bloco em que o clube caiu. null para quem segue vivo ou não jogou. */
export function placeOf(edition: FmCompetition, clubId: string): [number, number] | null {
  const spec = specOf(edition);
  if (!spec || isAlive(edition, clubId)) return null;
  if (championOf(edition) === clubId) return [1, 1];
  const last = edition.nodes.findLast((n) => n.slots.includes(clubId) && n.winnerId);
  return last ? exitBand(spec, last.stage ?? 0, last.round) : null;
}

/** Bloco de quem cai numa fase: na chave conta a rodada; nos grupos e no suíço, todos os que não passaram. */
function exitBand(spec: FormatSpec, stage: number, round: FmRound): [number, number] {
  const { kind, size, advance } = spec.stages[stage];
  if (kind === 'KNOCKOUT' || kind === 'SIX') {
    if (round === 'F') return [2, 2];
    if (round === 'SF') return [3, 4];
    return round === 'QF' ? [5, kind === 'SIX' ? 6 : 8] : [9, 16];
  }
  // Quem segue: os classificados daqui e quem ainda ia entrar direto numa fase mais adiante.
  const left = advance + spec.stages.slice(stage + 1).reduce((sum, s) => sum + (s.direct ? s.direct[1] - s.direct[0] + 1 : 0), 0);
  return [left + 1, left + size - advance];
}

/** A fase em que o clube entra no evento, e a colocação de quem cai nela, ou no primeiro jogo quando ela é de mata-mata. */
export function firstExit(edition: FmCompetition, clubId: string): { kind: StageKind; place: [number, number] } {
  const spec = specOf(edition)!;
  const seed = edition.field.findIndex((f) => f.clubId === clubId);
  const stage = spec.stages.findIndex((s) => s.direct && seed >= s.direct[0] && seed <= s.direct[1]);
  const { kind, size } = spec.stages[stage];
  return { kind, place: exitBand(spec, stage, KNOCKOUT_ROUND[size]) };
}

/** Blocos de colocação do formato, da taça à lanterna. */
export function placeBands(formatId: FormatId): [number, number][] {
  const bands: [number, number][] = [];
  let next = 1;
  const take = (n: number) => { if (n > 0) { bands.push([next, next + n - 1]); next += n; } };
  for (const { kind, size, advance } of [...FORMATS[formatId].stages].reverse()) {
    if (kind === 'SIX') [1, 1, 2, 2].forEach(take);
    else if (kind === 'KNOCKOUT') for (take(1); next <= size; ) take(next - 1);
    else take(size - advance);
  }
  return bands;
}

export type FixtureOutcome =
  | { kind: 'TITLE' | 'QUALIFIED' | 'OUT' }
  /** Próximo jogo na mesma chave. */
  | { kind: 'ROUND'; round: FmRound }
  /** Campanha no suíço, com jogo pela frente. */
  | { kind: 'RECORD'; wins: number; losses: number };

/** O que acontece com o clube se ganhar ou perder este jogo. */
export function outcomeOf(edition: FmCompetition, node: FmNode, clubId: string, won: boolean): FixtureOutcome {
  const stage = node.stage ?? 0;
  const spec = specOf(edition)!.stages[stage];
  if (spec.kind === 'SWISS') {
    const row = swissTable(stageTeams(edition, stage), nodesOf(edition.nodes, stage)).find((t) => t.clubId === clubId)!;
    const wins = row.wins + Number(won);
    const losses = row.losses + Number(!won);
    return wins === SWISS_WINS ? { kind: 'QUALIFIED' } : losses === SWISS_WINS ? { kind: 'OUT' } : { kind: 'RECORD', wins, losses };
  }
  if (won && node.round === 'F') return { kind: 'TITLE' };
  const next = edition.nodes.find((n) => n.from?.some((id, i) => id === node.id && !!n.loserOf?.[i] !== won));
  if (next) return { kind: 'ROUND', round: next.round };
  const list = nodesOf(edition.nodes, stage).filter((n) => n.group === node.group);
  const { key } = templateOf(spec)[list.findIndex((n) => n.id === node.id)];
  const place = rankOf(spec).indexOf(`${won ? 'W' : 'L'}:${key}`);
  if (place < 0 || place >= spec.advance / (spec.groups ?? 1)) return { kind: 'OUT' };
  // Playoffs de seis: o campeão do grupo pula as quartas.
  return specOf(edition)!.stages[stage + 1].kind === 'SIX' ? { kind: 'ROUND', round: place === 0 ? 'SF' : 'QF' } : { kind: 'QUALIFIED' };
}

/** Parte da premiação do evento por colocação, na proporção que o Major paga. */
const PRIZE_SHARE: [place: number, share: number][] = [[1, 0.4], [2, 0.136], [4, 0.064], [8, 0.036], [16, 0.016], [24, 0.008]];
export const prizeShare = ([, worst]: [number, number]): number => PRIZE_SHARE.find(([place]) => worst <= place)?.[1] ?? 0;
