// DMEs temáticos, com requisitos em lista. Os quatro clássicos continuam em store.ts; completeSbc atende os dois catálogos.
import { hashSeed } from '../career.ts';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import type { PlayerRole } from '../../types.ts';
import { makeRng, shuffle } from '../../../engine/rng.ts';
import { sealsOf } from './cardLog.ts';
import { averageOverall, computeUtChemistry, rarityRank, ROLE_LABEL, squadProblem, utMarketValue } from './cards.ts';
import { lineupRegionOf } from './chemistry.ts';
import type { LineupRegion } from './chemistry.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { recordObjectiveSbc } from './objectives.ts';
import { advanceMissions } from './seasonPass.ts';
import { completeSbc as completeClassicSbc, isEvolving, matchesSbc, UT_SBC_CATALOG } from './store.ts';
import { nextWeekReset, weekOf } from './totw.ts';
import type { UtCard, UtRarity, UtResult, UtSbcEvaluation, UtState } from './types.ts';

export type SbcRequirement =
  | { kind: 'OVERALL'; min: number }
  /** 0..33, a mesma química dos DMEs clássicos. */
  | { kind: 'QUIMICA'; min: number }
  | { kind: 'NACIONALIDADE'; nationality: string; min: number }
  | { kind: 'REGIAO'; region: LineupRegion; min: number }
  | { kind: 'REGIOES_DIFERENTES'; min: number }
  | { kind: 'CLUBES_DIFERENTES'; min: number }
  | { kind: 'FUNCAO'; role: PlayerRole; exactly: number }
  | { kind: 'RARIDADE'; rarity: UtRarity; min: number }
  | { kind: 'TIER_1'; min: number }
  /** Cartas que cumprem juntas todos os filtros de um DME clássico. */
  | { kind: 'CLASSICO'; sbcId: string; label: string; min: number };

export interface SbcChallenge {
  id: string;
  name: string;
  description: string;
  requirements: SbcRequirement[];
  reward: UtReward;
  /** 1 = uma vez só. */
  maxCompletions: number;
  /** Aparece primeiro na lista. */
  featured?: boolean;
}

export const SBC_CHALLENGES: SbcChallenge[] = [
  {
    id: 'quinteto-br-80', name: 'Quinteto BR 80+', description: 'Cinco brasileiros, um capitão e um AWP.', maxCompletions: 3,
    requirements: [{ kind: 'NACIONALIDADE', nationality: 'BR', min: 5 }, { kind: 'OVERALL', min: 80 }, { kind: 'FUNCAO', role: 'IGL', exactly: 1 }, { kind: 'FUNCAO', role: 'AWP', exactly: 1 }],
    reward: { coins: 6_000, packs: { MAJOR_FOIL: 1 } },
  },
  {
    id: 'base-europeia-78', name: 'Base Europeia 78+', description: 'Cinco europeus, cada um de um clube.', maxCompletions: 3,
    requirements: [{ kind: 'REGIAO', region: 'EU', min: 5 }, { kind: 'OVERALL', min: 78 }, { kind: 'CLUBES_DIFERENTES', min: 5 }],
    reward: { coins: 5_000, packs: { OURO_RMR: 2 } },
  },
  {
    id: 'veteranos-de-major', name: 'Veteranos de Major', description: 'Gente de três cantos do mundo que já pisou no palco.', maxCompletions: 1,
    requirements: [{ kind: 'REGIOES_DIFERENTES', min: 3 }, { kind: 'OVERALL', min: 82 }, { kind: 'TIER_1', min: 3 }],
    reward: { coins: 10_000, draw: 'MAJOR_MVP', cosmeticIds: ['banner-veterano'] },
  },
  {
    id: 'lenda-fallen-prime', featured: true, name: 'Desafio Lenda: FalleN Prime', description: 'O Professor só dá aula para elenco à altura.', maxCompletions: 1,
    requirements: [
      { kind: 'OVERALL', min: 85 }, { kind: 'QUIMICA', min: 15 }, { kind: 'NACIONALIDADE', nationality: 'BR', min: 3 }, { kind: 'RARIDADE', rarity: 'MVP EVENTO', min: 3 },
      { kind: 'FUNCAO', role: 'IGL', exactly: 1 },
    ],
    reward: { templateId: 'icon-fallen-prime', cosmeticIds: ['sticker-professor-holo'] },
  },
  {
    id: 'prancheta-do-guerri', name: 'Prancheta do guerri', description: 'Um quinteto entrosado convence o coach a assinar.', maxCompletions: 1,
    requirements: [
      { kind: 'QUIMICA', min: 22 }, { kind: 'OVERALL', min: 74 }, { kind: 'FUNCAO', role: 'IGL', exactly: 1 }, { kind: 'FUNCAO', role: 'ANCHOR', exactly: 1 },
    ],
    reward: { coachId: 'guerri', coins: 3_000 },
  },
  {
    id: 'reciclagem-destaque', name: 'Reciclagem de Destaques', description: 'Repetidas viram cápsula.', maxCompletions: 20,
    requirements: [{ kind: 'RARIDADE', rarity: 'DESTAQUE', min: 3 }, { kind: 'OVERALL', min: 76 }],
    reward: { capsules: { MAJOR: 2 } },
  },
];

/** Os quatro DMEs clássicos no formato dos temáticos, para a tela tratar todos igual. */
const CLASSIC_CHALLENGES: SbcChallenge[] = UT_SBC_CATALOG.map((s) => ({
  id: s.id, name: s.name, description: s.description, maxCompletions: s.maxCompletions,
  requirements: [
    { kind: 'OVERALL', min: s.minOverall }, { kind: 'QUIMICA', min: s.minChemistry },
    ...(s.requiredMinPlayers ? [{
      kind: 'CLASSICO' as const, sbcId: s.id, min: s.requiredMinPlayers,
      label: [
        s.requiredNationality && `de nacionalidade ${s.requiredNationality}`, s.requiredMaxAge && `até ${s.requiredMaxAge} anos`,
        s.requiredRarity && `cartas ${s.requiredRarity} ou melhor`, s.requiredClubIds && 'de clubes Tier 1 da Europa',
      ].filter(Boolean).join(', '),
    }] : []),
  ],
  reward: { coins: s.reward.coins, ...(s.reward.packId ? { packs: { [s.reward.packId]: 1 } } : {}), ...(s.reward.templateId ? { templateId: s.reward.templateId } : {}) },
}));

/** Um por semana, em rodízio. O id leva a semana: conclusão nova a cada segunda-feira. */
const WEEKLY: Omit<SbcChallenge, 'id'>[] = [
  {
    name: 'Semana: Internacional', description: 'Cinco clubes, três regiões, uma call só.', maxCompletions: 1,
    requirements: [{ kind: 'REGIOES_DIFERENTES', min: 3 }, { kind: 'CLUBES_DIFERENTES', min: 5 }, { kind: 'OVERALL', min: 75 }], reward: { coins: 4_000, packs: { OURO_RMR: 1 }, evoTickets: 1 },
  },
  {
    name: 'Semana: Verde e Amarelo', description: 'Quatro brasileiros que se entendem no olhar.', maxCompletions: 1,
    requirements: [{ kind: 'NACIONALIDADE', nationality: 'BR', min: 4 }, { kind: 'QUIMICA', min: 14 }, { kind: 'OVERALL', min: 74 }], reward: { coins: 5_000, packs: { OURO_RMR: 1 } },
  },
  {
    name: 'Semana: Noite de Elite', description: 'Dois da elite puxam a fila.', maxCompletions: 1,
    requirements: [{ kind: 'TIER_1', min: 2 }, { kind: 'FUNCAO', role: 'AWP', exactly: 1 }, { kind: 'OVERALL', min: 77 }], reward: { coins: 3_000, packs: { OURO_RMR: 1 }, capsules: { AUTOGRAFOS: 1 } },
  },
];

export function weeklySbc(now: number): SbcChallenge {
  const week = weekOf(now);
  return { ...WEEKLY[Number(week.slice(-2)) % WEEKLY.length], id: `semanal-${week}` };
}

/** Qualquer DME aberto agora. O semanal de outra semana já não vale. */
export const getSbcChallenge = (id: string, now = Date.now()): SbcChallenge | undefined =>
  [weeklySbc(now), ...SBC_CHALLENGES, ...CLASSIC_CHALLENGES].find((c) => c.id === id);

export type SbcTag = 'DESTAQUE' | 'REPETIVEL' | 'EXPIRA';

export interface SbcEntry {
  challenge: SbcChallenge;
  tags: SbcTag[];
  done: number;
  completed: boolean;
  /** Só no semanal. */
  expiresAt: number | null;
  /** O clássico não aceita titulares. */
  classic: boolean;
}

/** Todos os DMEs, com os concluídos no fim. */
export function listSbcs(state: UtState, now = Date.now()): SbcEntry[] {
  const weekly = weeklySbc(now);
  return [weekly, ...[...SBC_CHALLENGES, ...CLASSIC_CHALLENGES].sort((a, b) => Number(!!b.featured) - Number(!!a.featured))].map((challenge): SbcEntry => {
    const done = state.completedSbcs[challenge.id] ?? 0;
    return {
      challenge, done, completed: done >= challenge.maxCompletions, expiresAt: challenge === weekly ? nextWeekReset(now) : null, classic: CLASSIC_CHALLENGES.includes(challenge),
      tags: [...(challenge.featured || challenge === weekly ? ['DESTAQUE' as const] : []), ...(challenge.maxCompletions > 1 ? ['REPETIVEL' as const] : []), ...(challenge === weekly ? ['EXPIRA' as const] : [])],
    };
  }).sort((a, b) => Number(a.completed) - Number(b.completed));
}

export interface SbcCheck {
  label: string;
  current: number;
  target: number;
  met: boolean;
}

export interface SbcSubmission extends UtSbcEvaluation {
  /** Um por requisito, na ordem do desafio. */
  checks: SbcCheck[];
  /** Cartas enviadas que hoje são titulares: a tela pede confirmação antes de consumir. */
  activeSquadIds: string[];
}

const TIER_1 = new Set(REAL_CLUBS.filter((c) => c.tier === 1).map((c) => c.id));

function check(r: SbcRequirement, cards: UtCard[], avgOverall: number, chemistry: number): SbcCheck {
  const count = (same: (c: UtCard) => boolean) => cards.filter(same).length;
  const atLeast = (label: string, current: number, target: number): SbcCheck => ({ label, current, target, met: current >= target });
  switch (r.kind) {
    case 'OVERALL': return atLeast(`Overall médio ${r.min}+`, avgOverall, r.min);
    case 'QUIMICA': return atLeast(`Química ${r.min}+`, chemistry, r.min);
    case 'NACIONALIDADE': return atLeast(`${r.min} de nacionalidade ${r.nationality}`, count((c) => c.nationality === r.nationality), r.min);
    case 'REGIAO': return atLeast(`${r.min} da região ${r.region}`, count((c) => lineupRegionOf(c) === r.region), r.min);
    case 'REGIOES_DIFERENTES': return atLeast(`${r.min} regiões diferentes`, new Set(cards.map(lineupRegionOf)).size, r.min);
    case 'CLUBES_DIFERENTES': return atLeast(`${r.min} clubes diferentes`, new Set(cards.map((c) => c.realClubId)).size, r.min);
    case 'RARIDADE': return atLeast(`${r.min} cartas ${r.rarity} ou melhor`, count((c) => rarityRank(c.rarity) >= rarityRank(r.rarity)), r.min);
    case 'TIER_1': return atLeast(`${r.min} de clubes Tier 1`, count((c) => TIER_1.has(c.realClubId)), r.min);
    case 'CLASSICO': return atLeast(`${r.min} ${r.label}`, count((c) => matchesSbc(UT_SBC_CATALOG.find((s) => s.id === r.sbcId)!, c)), r.min);
    case 'FUNCAO': {
      const current = count((c) => c.role === r.role);
      return { label: `Exatamente ${r.exactly} ${ROLE_LABEL[r.role]}`, current, target: r.exactly, met: current === r.exactly };
    }
  }
}

/** Confere um elenco contra o desafio, sem mexer em nada. null com desafio desconhecido. */
export function evaluateSbcSubmission(state: UtState, challengeId: string, cardIds: string[], now = Date.now()): SbcSubmission | null {
  const challenge = getSbcChallenge(challengeId, now);
  if (!challenge) return null;
  const ids = new Set(cardIds);
  const cards = state.clubCards.filter((c) => ids.has(c.id));
  const avgOverall = averageOverall(cards);
  const chemistry = computeUtChemistry(cards).total;
  const checks = challenge.requirements.map((r) => check(r, cards, avgOverall, chemistry));
  const problem = squadProblem(cards);
  const reasons = [
    ids.size !== cardIds.length && 'A mesma carta foi enviada duas vezes.', cards.length !== ids.size && 'Uma das cartas não é do seu clube.', problem,
    cards.some((c) => isEvolving(state, c)) && 'Carta em evolução não entra em DME.', ...checks.map((c) => !c.met && `${c.label}: ${c.current} de ${c.target}.`),
  ].filter((r) => typeof r === 'string');
  const titular = new Set(Object.values(state.activeSquad));
  return { valid: !reasons.length, reasons, avgOverall, chemistry, checks, activeSquadIds: cards.filter((c) => titular.has(c.id)).map((c) => c.id) };
}

// ─── Sugestão ────────────────────────────────────────────────────────────────

const SUGGEST_STARTS = 6;

/**
 * As cinco reservas mais baratas que fecham o desafio, por busca local. Titular, carta em evolução e carta com selo nunca
 * entram. Sem solução no clube, devolve o que chega mais perto, com valid = false.
 */
export function suggestSbcCards(state: UtState, challengeId: string, now = Date.now()): { ids: string[]; valid: boolean } {
  const challenge = getSbcChallenge(challengeId, now);
  if (!challenge) return { ids: [], valid: false };
  const starters = new Set(Object.values(state.activeSquad));
  const usable = state.clubCards.filter((c) => !starters.has(c.id) && !isEvolving(state, c) && !sealsOf(c).length);
  if (usable.length < 5) return { ids: usable.map((c) => c.id), valid: false };
  const byValue = [...usable].sort((a, b) => utMarketValue(a) - utMarketValue(b));
  const target = challenge.requirements.find((r) => r.kind === 'OVERALL')?.min ?? 70;
  const byOverall = [...usable].sort((a, b) => b.overall - a.overall);
  const near = [...usable].sort((a, b) => Math.abs(a.overall - target) - Math.abs(b.overall - target));
  // Uma fatia por requisito: sem isso, quem cumpre o mais comum lota a busca e tira quem cumpre o mais raro.
  const filters = challenge.requirements.filter((r) => !['OVERALL', 'QUIMICA', 'REGIOES_DIFERENTES', 'CLUBES_DIFERENTES'].includes(r.kind))
    .map((r) => (c: UtCard) => check(r, [c], 0, 0).current > 0);
  const slices = [() => true, ...filters].flatMap((fits) => [near.filter(fits).slice(0, 14), byValue.filter(fits).slice(0, 8), byOverall.filter(fits).slice(0, 8)]);
  const pool = [...new Set(slices.flat())];
  // Partir de cartas perto da média pedida evita fechar a conta com uma estrela e quatro cartas fracas.
  const seeds = [...new Set(slices.filter((_, i) => i % 3 === 0).flat())];
  const worth = new Map(pool.map((c) => [c, utMarketValue(c)]));
  // A química é a conta cara: fica por último, e a troca que já perde sem ela nem chega a fazê-la.
  const asked = [...challenge.requirements].sort((a, b) => Number(a.kind === 'QUIMICA') - Number(b.kind === 'QUIMICA'));
  /** Primeiro o que falta, depois o preço. Passou de `limit`, o resto da conta não interessa. */
  const cost = (cards: UtCard[], limit = Infinity) => {
    const price = cards.reduce((sum, c) => sum + worth.get(c)!, 0), overall = averageOverall(cards);
    let missing = squadProblem(cards) ? 100 : 0;
    for (const r of asked) {
      if (missing * 1e8 + price >= limit) break;
      const c = check(r, cards, overall, r.kind === 'QUIMICA' ? computeUtChemistry(cards).total : 0);
      if (!c.met) missing += Math.abs(c.target - c.current) * (r.kind === 'OVERALL' || r.kind === 'QUIMICA' ? 1 : 4);
    }
    return missing * 1e8 + price;
  };
  const rng = makeRng(hashSeed(`${state.seed}-sugestao-${challengeId}`));
  let best: { cards: UtCard[]; cost: number } | null = null;
  for (let start = 0; start < SUGGEST_STARTS; start++) {
    let cards = shuffle(rng, seeds.length < 5 ? pool : seeds).slice(0, 5);
    let price = cost(cards);
    for (let improved = true; improved;) {
      improved = false;
      for (let slot = 0; slot < 5; slot++) {
        for (const c of pool) {
          if (cards.includes(c)) continue;
          const trial = cards.map((old, i) => (i === slot ? c : old));
          const next = cost(trial, price);
          if (next >= price) continue;
          [cards, price, improved] = [trial, next, true];
        }
      }
    }
    if (!best || price < best.cost) best = { cards, cost: price };
  }
  const ids = best!.cards.map((c) => c.id);
  return { ids, valid: evaluateSbcSubmission(state, challengeId, ids, now)!.valid };
}

export interface CompleteSbcOptions {
  /** O usuário confirmou que quer gastar titulares. As vagas deles ficam abertas. */
  confirmActiveSquad?: boolean;
  now?: number;
}
export type CompleteSbcResult = UtResult<{ rewardCards: UtCard[]; evaluation: UtSbcEvaluation | null }>;

/** Consome as cartas e entrega o prêmio. Vale para os DMEs clássicos e os temáticos. */
export function completeSbc(state: UtState, challengeId: string, cardIds: string[], { confirmActiveSquad = false, now = Date.now() }: CompleteSbcOptions = {}): CompleteSbcResult {
  if (UT_SBC_CATALOG.some((s) => s.id === challengeId)) {
    const done = completeClassicSbc(state, challengeId, cardIds, now);
    return done.ok ? { ...done, state: recordObjectiveSbc(advanceMissions(done.state, { sbcs: 1 }, now), now) } : done;
  }
  const challenge = getSbcChallenge(challengeId, now);
  const evaluation = evaluateSbcSubmission(state, challengeId, cardIds, now);
  const refuse = (message: string): CompleteSbcResult => ({ state, ok: false, message, rewardCards: [], evaluation });
  if (!challenge || !evaluation) return refuse('DME desconhecido.');
  const done = state.completedSbcs[challengeId] ?? 0;
  if (done >= challenge.maxCompletions) return refuse('Você já completou este DME.');
  if (!evaluation.valid) return refuse(evaluation.reasons.join(' '));
  if (evaluation.activeSquadIds.length) {
    if (state.liveMatch) return refuse('Termine a partida antes de enviar titulares.');
    if (!confirmActiveSquad) return refuse('Há titulares no envio: confirme para consumir ou tire do quinteto.');
  }
  const ids = new Set(cardIds);
  const spent: UtState = {
    ...state, clubCards: state.clubCards.filter((c) => !ids.has(c.id)), completedSbcs: { ...state.completedSbcs, [challengeId]: done + 1 },
    activeSquad: Object.fromEntries(Object.entries(state.activeSquad).map(([role, id]) => [role, id && ids.has(id) ? null : id])) as UtState['activeSquad'],
  };
  const granted = grantReward(spent, challenge.reward, `dme-${challengeId}-${done}`, now);
  return {
    state: recordObjectiveSbc(advanceMissions(granted.state, { sbcs: 1 }, now), now), ok: true, rewardCards: granted.cards, evaluation,
    message: `${challenge.name} concluído: ${describeReward(challenge.reward)}.`,
  };
}
