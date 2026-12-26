// Cria da Base: um jogador de 70 a 75 sobe até 90+ jogando online ou na Arena. O servidor roda estas mesmas contas e
// guarda o nível de cada trilha: carta evoluída sem registro na conta joga como a carta original.
import type { UtCard, UtResult, UtState } from './types.ts';
import { decimalText } from '../career.ts';
import { createUtCard, evolvedTemplateId, getUtTemplate, isEvolvable, parseEvolved } from './cards.ts';

export interface EvolutionProgress {
  matches: number;
  wins: number;
  kills: number;
  clutches: number;
  /** Partidas com rating de pelo menos GOOD_RATING. */
  goodRatings: number;
}

export interface EvolutionTrack {
  /** 1 é a carta original, 4 é o topo. */
  level: number;
  /** Só do nível atual: zera a cada subida. */
  progress: EvolutionProgress;
}

export interface UtEvolutions {
  /** playerId da trilha que recebe o progresso das partidas. */
  active: string | null;
  tracks: Record<string, EvolutionTrack>;
}

/** O que um jogador fez numa partida. */
export interface EvolutionPerformance {
  playerId: string;
  won: boolean;
  kills: number;
  clutches: number;
  rating: number;
}

export const MAX_EVOLUTION_LEVEL = 4;
export const GOOD_RATING = 1.1;
const MAX_TRACKS = 20;

/** O que falta para sair de cada nível: 1 → 2 → 3 → 4. */
export const EVOLUTION_STAGES: Record<number, EvolutionProgress> = {
  1: { matches: 3, wins: 1, kills: 40, clutches: 0, goodRatings: 0 },
  2: { matches: 6, wins: 3, kills: 90, clutches: 1, goodRatings: 2 },
  3: { matches: 10, wins: 6, kills: 160, clutches: 3, goodRatings: 4 },
};

const zero = (): EvolutionProgress => ({ matches: 0, wins: 0, kills: 0, clutches: 0, goodRatings: 0 });
const KEYS = Object.keys(zero()) as (keyof EvolutionProgress)[];

export const createEvolutions = (): UtEvolutions => ({ active: null, tracks: {} });

export const evolutionLevel = (evolutions: UtEvolutions | undefined, playerId: string): number =>
  (evolutions && Object.hasOwn(evolutions.tracks, playerId) ? evolutions.tracks[playerId].level : 1);

/** Liga a trilha do jogador. Trocar de jogador não apaga o progresso do anterior. null quando ele não pode evoluir. */
export function activateEvolution(evolutions: UtEvolutions, playerId: string): UtEvolutions | null {
  const base = getUtTemplate(`base-${playerId}`);
  if (!base || !isEvolvable(base)) return null;
  const known = Object.hasOwn(evolutions.tracks, playerId);
  if (!known && Object.keys(evolutions.tracks).length >= MAX_TRACKS) return null;
  if (evolutionLevel(evolutions, playerId) >= MAX_EVOLUTION_LEVEL) return null;
  return { active: playerId, tracks: known ? evolutions.tracks : { ...evolutions.tracks, [playerId]: { level: 1, progress: zero() } } };
}

/** Soma uma partida na trilha ativa. Quem não jogou não evolui, e uma partida sobe no máximo um nível. */
export function advanceEvolutions(evolutions: UtEvolutions, performances: EvolutionPerformance[]): UtEvolutions {
  const { active } = evolutions;
  const played = active && performances.find((p) => p.playerId === active);
  const track = active ? evolutions.tracks[active] : undefined;
  if (!active || !played || !track || track.level >= MAX_EVOLUTION_LEVEL) return evolutions;
  const { progress } = track;
  const next: EvolutionProgress = {
    matches: progress.matches + 1, wins: progress.wins + Number(played.won), kills: progress.kills + played.kills,
    clutches: progress.clutches + played.clutches, goodRatings: progress.goodRatings + Number(played.rating >= GOOD_RATING),
  };
  const done = KEYS.every((k) => next[k] >= EVOLUTION_STAGES[track.level][k]);
  const level = track.level + Number(done);
  return {
    active: level >= MAX_EVOLUTION_LEVEL ? null : active,
    tracks: { ...evolutions.tracks, [active]: { level, progress: done ? zero() : next } },
  };
}

/**
 * Junta o registro do servidor ao do save. Em cada trilha fica o nível maior, e no empate o do servidor: conta nova ou
 * servidor zerado não rebaixa a carta de ninguém. A força online continua saindo só do registro do servidor.
 */
export function mergeEvolutions(local: UtEvolutions | undefined, server: UtEvolutions): UtEvolutions {
  const tracks = { ...local?.tracks };
  for (const [playerId, track] of Object.entries(server.tracks)) {
    if (!Object.hasOwn(tracks, playerId) || track.level >= tracks[playerId].level) tracks[playerId] = track;
  }
  return { active: server.active ?? local?.active ?? null, tracks };
}

/** Desafios do nível atual, prontos para a tela. Vazio no topo. */
export function evolutionChallenges(track: EvolutionTrack): { label: string; current: number; target: number }[] {
  if (track.level >= MAX_EVOLUTION_LEVEL) return [];
  const labels: Record<keyof EvolutionProgress, string> = {
    matches: 'Partidas online', wins: 'Vitórias', kills: 'Abates', clutches: 'Clutches', goodRatings: `Partidas com rating ${decimalText(GOOD_RATING)}+`,
  };
  const stage = EVOLUTION_STAGES[track.level];
  return KEYS.filter((k) => stage[k]).map((k) => ({ label: labels[k], current: Math.min(track.progress[k], stage[k]), target: stage[k] }));
}

// ─── No clube ────────────────────────────────────────────────────────────────

/** Coloca uma carta na trilha. Ela fica presa ao clube. */
export function startEvolution(state: UtState, cardId: string): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  if (state.liveMatch) return refuse('Termine a partida antes de mexer na evolução.');
  const card = state.clubCards.find((c) => c.id === cardId);
  if (!card) return refuse('Esta carta não é do seu clube.');
  if (card.evo) return refuse(`${card.nick} já tem uma trilha EVO.`);
  const current = state.evolutions ?? { ...createEvolutions(), cardIds: {} };
  const linked = current.cardIds[card.playerId];
  if (linked && linked !== cardId && state.clubCards.some((c) => c.id === linked)) return refuse(`Outra cópia de ${card.nick} já está evoluindo.`);
  if (!parseEvolved(card.templateId) && !isEvolvable(card)) {
    return refuse('A Cria da Base aceita carta BASE de 70 a 75, brasileira ou de clube Tier 3.');
  }
  const next = activateEvolution(current, card.playerId);
  if (!next) return refuse(`${card.nick} já chegou ao topo ou não há vaga para mais uma trilha.`);
  const locked: UtState = { ...state, clubCards: state.clubCards.map((c) => (c.id === cardId ? { ...c, untradeable: true, quickSellCoins: 0 } : c)) };
  return {
    ...syncEvolutions(locked, { ...next, cardIds: { ...current.cardIds, [card.playerId]: cardId } }), ok: true,
    message: `${card.nick} entrou na Cria da Base.`,
  };
}

/**
 * Troca as cartas do clube pelas versões do nível de cada trilha. É por aqui que entra o registro do servidor, que vale
 * mais que o do save. evolved traz só as cartas que mudaram agora.
 */
export function syncEvolutions(state: UtState, evolutions: UtEvolutions & { cardIds?: Record<string, string> }): { state: UtState; evolved: UtCard[] } {
  const cardIds = { ...(evolutions.cardIds ?? state.evolutions?.cardIds) };
  const evolved: UtCard[] = [];
  let { clubCards, activeSquad } = state;
  for (const [playerId, cardId] of Object.entries(cardIds)) {
    const card = clubCards.find((c) => c.id === cardId);
    const template = getUtTemplate(evolvedTemplateId(playerId, evolutionLevel(evolutions, playerId)));
    if (!card || !template || card.templateId === template.templateId) continue;
    const upgraded: UtCard = { ...createUtCard(template, 1, cardId.split('~')[1], true), ...(card.log && { log: card.log }) };
    evolved.push(upgraded);
    cardIds[playerId] = upgraded.id;
    clubCards = clubCards.map((c) => (c === card ? upgraded : c));
    activeSquad = Object.fromEntries(Object.entries(activeSquad).map(([role, id]) => [role, id === cardId ? upgraded.id : id])) as UtState['activeSquad'];
  }
  return { evolved, state: { ...state, clubCards, activeSquad, evolutions: { active: evolutions.active, tracks: evolutions.tracks, cardIds } } };
}
