// O que cada carta fez numa partida, no formato que EVO, missões e passe consomem.
import type { MapId } from '../../types.ts';
import { computeHltvPostMatchSummary } from '../liveMatch.ts';
import type { LiveMatchState } from '../../types.ts';

export interface UtMatchLine {
  cardId: string;
  kills: number;
  /** Primeiro abate do round. */
  entryKills: number;
  clutches: number;
  flashAssists: number;
  headshots: number;
  awpKills: number;
}

export interface UtMatchReport {
  matchId: string;
  mapId: MapId;
  won: boolean;
  /** Vazio quando não há resumo: abandono, por exemplo. */
  lines: UtMatchLine[];
}

interface SourceLine {
  kills: number;
  openingKills?: number;
  headshots?: number;
  flashAssists?: number;
  awpKills?: number;
}

/** Aceita a linha da Arena, da HLTV e a de um servidor antigo, sem os campos novos. */
export const toMatchLine = (cardId: string, clutches: number, l: SourceLine): UtMatchLine => ({
  cardId, clutches, kills: l.kills, entryKills: l.openingKills ?? 0, headshots: l.headshots ?? 0, flashAssists: l.flashAssists ?? 0, awpKills: l.awpKills ?? 0,
});

/** As cinco cartas do lado do usuário. O id da carta vem depois do prefixo de dois caracteres. */
export const linesOfMatch = (match: LiveMatchState): UtMatchLine[] =>
  computeHltvPostMatchSummary(match).players.filter((p) => p.team === 'USER').map((p) => toMatchLine(p.id.slice(2), p.clutchesWon, p));
