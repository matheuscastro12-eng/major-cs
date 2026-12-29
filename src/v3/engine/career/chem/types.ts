// Química do time: o extrato da semana. Mora em FmDepthState.chem e passa por JSON.
import type { OutingId, OutingNight, OutingPlan } from '../offgame/types.ts';

/** Por que o entrosamento do time andou. */
export type ChemWhy =
  | 'TREINO' | 'SEM_TREINO' | 'COMISSAO' | 'VITORIA' | 'DERROTA' | 'ATIVIDADE' | 'TRETA' | 'ESTRANHOS' | 'IDIOMA' | 'TROCA' | 'CHEGADA' | 'SAIDA'
  | 'PALAVRA' | 'CONVERSA' | 'BOOTCAMP' | 'SEDE' | 'FECHADO' | 'FUNCAO';
export interface ChemNote {
  absWeek: number;
  why: ChemWhy;
  by: number;
  /** Nick, dupla ou id da atividade. */
  about?: string;
}

export interface ChemState {
  /** Mais recente primeiro. */
  log: ChemNote[];
  /** Retrato do começo da semana, para mostrar o que ela mudou. */
  week?: { absWeek: number; chemistry: number; pairs: Record<string, number> };
  plans: OutingPlan[];
  nights: OutingNight[];
  /** A comissão marca uma atividade por semana. */
  auto?: true;
  /** Gostos que o técnico já viu. */
  known: Record<string, OutingId[]>;
  /** Trocas de abate por dupla no último mapa jogado na tela. */
  field?: { absWeek: number; trades: Record<string, number> };
}
