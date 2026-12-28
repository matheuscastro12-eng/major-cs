// Quinteto, divisões e registro de partida. Fica fora de utEngine.ts para os modos usarem sem importar o módulo inteiro.
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { clamp } from '../career.ts';
import { recordEvoMatchProgress } from './cardEvo.ts';
import type { EvoUpgrade } from './cardEvo.ts';
import { logMatch } from './cardLog.ts';
import type { ChemistryContext } from './chemistry.ts';
import { DIVISION_THRESHOLDS, UT_DIVISIONS } from './divisions.ts';
import type { UtMatchLine } from './performance.ts';
import { recordRivalsResult } from './rivals.ts';
import { recordObjectiveMatch } from './objectives.ts';
import { recordPassMatch } from './seasonPass.ts';
import type { UtCard, UtDivision, UtMatchRecord, UtState } from './types.ts';

export const HISTORY_LIMIT = 60;

/** Os titulares, na ordem IGL, AWP, ENTRY, LURKER, ANCHOR. Vaga vazia fica de fora. */
export const getActiveSquad = (state: UtState): UtCard[] =>
  PLAYER_ROLES.flatMap((role) => state.clubCards.filter((c) => c.id === state.activeSquad[role]));

/** O que muda a química do quinteto além das cartas: coach e partidas juntos. */
export const chemistryContext = (state: UtState): ChemistryContext => ({ coachId: state.coachId, pairGames: state.pairGames });

export { DIVISION_THRESHOLDS };

export function divisionForPoints(points: number): UtDivision {
  const index = DIVISION_THRESHOLDS.filter((t) => points >= t).length - 1;
  return UT_DIVISIONS[clamp(index, 0, UT_DIVISIONS.length - 1)];
}

/** Derrota nunca derruba de divisão: o piso é a entrada da divisão atual. */
function addRivalsPoints(state: UtState, points: number): UtState {
  const floor = DIVISION_THRESHOLDS[UT_DIVISIONS.indexOf(state.division)];
  const rivalsPoints = Math.max(floor, state.rivalsPoints + points);
  return { ...state, rivalsPoints, division: divisionForPoints(rivalsPoints) };
}

/** O que a partida ensina: linhas das cartas e a hora. null no treino, que não rende progresso nenhum. */
export type MatchProgress = { lines: UtMatchLine[]; now: number } | null;

/**
 * Soma moedas, pontos, ELO, campanha e histórico; com progress, também passe, missões, EVO, semana de Rivals e a história de
 * cada carta. Quem chama garante que a mesma partida só passa por aqui uma vez.
 */
export function recordMatch(state: UtState, record: UtMatchRecord, progress: MatchProgress): { state: UtState; upgrades: EvoUpgrade[] } {
  const won = record.result === 'V';
  const next: UtState = {
    ...addRivalsPoints(state, record.points), utCoins: state.utCoins + record.coins, elo: Math.max(0, state.elo + record.eloDelta),
    record: { wins: state.record.wins + Number(won), losses: state.record.losses + Number(!won) },
    history: [record, ...state.history].slice(0, HISTORY_LIMIT),
  };
  // Desistir não rende progresso.
  if (!progress || (record.forfeit && !won)) return { state: next, upgrades: [] };
  const report = { matchId: record.id, mapId: record.mapId, won, lines: progress.lines };
  const passed = recordObjectiveMatch(recordPassMatch(next, record.mode, report, progress.now), record.mode, won, progress.now);
  const ranked = record.mode === 'PVP' || record.mode === 'RIVALS' ? recordRivalsResult(passed, won, progress.now) : passed;
  const { state: evolved, upgrades } = recordEvoMatchProgress(ranked, report);
  return { state: { ...evolved, clubCards: logMatch(evolved.clubCards, record, progress.lines) }, upgrades };
}
