import type { UtDivision } from './types.ts';

/** Da entrada ao topo. Fica separado do catálogo de cartas porque o perfil também usa. */
export const UT_DIVISIONS: UtDivision[] = [
  'DIV_10', 'DIV_9', 'DIV_8', 'DIV_7', 'DIV_6', 'DIV_5', 'DIV_4', 'DIV_3', 'DIV_2', 'DIV_1', 'ELITE',
];

/** Pontos de Rivals para entrar em cada divisão, da 10 à Elite. */
export const DIVISION_THRESHOLDS = [0, 80, 180, 300, 440, 600, 780, 980, 1200, 1440, 1700];

export const divisionLabel = (division: UtDivision): string => (division === 'ELITE' ? 'Elite' : division.replace('DIV_', 'Divisão '));
