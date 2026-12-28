// Só para testes: o resumo de uma partida possível com este placar, sem simular nada. Quem perde ganha os rounds dele primeiro.
import { swapsBy } from '../overtime.ts';
import type { BattleReport } from './battleReport.ts';

export function reportOf(scoreUser: number, scoreOpponent: number, squad: readonly string[]): BattleReport {
  const won = scoreUser > scoreOpponent, low = Math.min(scoreUser, scoreOpponent);
  return {
    rounds: Array.from({ length: scoreUser + scoreOpponent }, (_, i) => {
      const mine = i < low ? !won : won;
      return { won: mine, side: swapsBy(i + 1) % 2 ? 'CT' as const : 'TR' as const, reason: 'ELIMINACAO' as const, planted: false, fallen: mine ? 1 : 5, opened: false };
    }),
    lines: squad.map((cardId) => ({ cardId, kills: scoreUser, entryKills: 0, clutches: 0, flashAssists: 1, headshots: Math.min(5, scoreUser), awpKills: 0 })),
  };
}
