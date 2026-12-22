// DMEs temáticos, com requisitos em lista. Os quatro clássicos continuam em store.ts; completeSbc atende os dois catálogos.
import { REAL_CLUBS } from '../../data/realTeams.ts';
import type { PlayerRole } from '../../types.ts';
import { averageOverall, computeUtChemistry, rarityRank, squadProblem } from './cards.ts';
import { lineupRegionOf } from './chemistry.ts';
import type { LineupRegion } from './chemistry.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { advanceMissions } from './seasonPass.ts';
import { completeSbc as completeClassicSbc, isEvolving, UT_SBC_CATALOG } from './store.ts';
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
  | { kind: 'TIER_1'; min: number };

export interface SbcChallenge {
  id: string;
  name: string;
  description: string;
  requirements: SbcRequirement[];
  reward: UtReward;
  /** 1 = uma vez só. */
  maxCompletions: number;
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
    id: 'lenda-fallen-prime', name: 'Desafio Lenda: FalleN Prime', description: 'O Professor só dá aula para elenco à altura.', maxCompletions: 1,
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
    case 'FUNCAO': {
      const current = count((c) => c.role === r.role);
      return { label: `Exatamente ${r.exactly} ${r.role}`, current, target: r.exactly, met: current === r.exactly };
    }
  }
}

/** Confere um elenco contra o desafio, sem mexer em nada. null com desafio desconhecido. */
export function evaluateSbcSubmission(state: UtState, challengeId: string, cardIds: string[]): SbcSubmission | null {
  const challenge = SBC_CHALLENGES.find((c) => c.id === challengeId);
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

export interface CompleteSbcOptions {
  /** O usuário confirmou que quer gastar titulares. As vagas deles ficam abertas. */
  confirmActiveSquad?: boolean;
  now?: number;
}
export type CompleteSbcResult = UtResult<{ rewardCards: UtCard[]; evaluation: UtSbcEvaluation | null }>;

/** Consome as cartas e entrega o prêmio. Vale para os DMEs clássicos e os temáticos. */
export function completeSbc(state: UtState, challengeId: string, cardIds: string[], { confirmActiveSquad = false, now = Date.now() }: CompleteSbcOptions = {}): CompleteSbcResult {
  if (UT_SBC_CATALOG.some((s) => s.id === challengeId)) {
    const done = completeClassicSbc(state, challengeId, cardIds);
    return done.ok ? { ...done, state: advanceMissions(done.state, { sbcs: 1 }, now) } : done;
  }
  const challenge = SBC_CHALLENGES.find((c) => c.id === challengeId);
  const evaluation = evaluateSbcSubmission(state, challengeId, cardIds);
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
    state: advanceMissions(granted.state, { sbcs: 1 }, now), ok: true, rewardCards: granted.cards, evaluation,
    message: `${challenge.name} concluído: ${describeReward(challenge.reward)}.`,
  };
}
