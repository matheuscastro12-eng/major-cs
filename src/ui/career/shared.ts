import type { ActionResult } from '../../fm/market';
import type { CareerState } from '../../fm/types';

/** 'new' abre o wizard; 'weekly' abre o wizard já no Desafio Semanal. Sem valor, retoma o último save. */
export type CareerStart = 'new' | 'weekly';
export type CareerTab = 'central' | 'inbox' | 'elenco' | 'mercado' | 'temporada' | 'midia';

/** O que toda aba da carreira recebe. */
export interface TabProps {
  career: CareerState;
  /** Grava o novo estado (e o save). */
  commit: (next: CareerState, message?: string) => void;
  /** Grava se deu certo e mostra a mensagem da engine nos dois casos. */
  run: (result: ActionResult) => boolean;
  goTo: (tab: CareerTab) => void;
}
