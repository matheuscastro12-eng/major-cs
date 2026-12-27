// A vida do atleta fora do servidor: quem está em volta, as cenas que pedem resposta e o que ficou combinado.
// O motor guarda códigos e fatos, nunca frase pronta: o texto sai na tela, no idioma de quem joga.
import type { PlayerRole } from '../../../types.ts';

/** Onde a cena acontece. É o que a tela usa para encenar: ligação toca, timeline rola, sala do coach fecha a porta. */
export type SoloPlace = 'LIGACAO' | 'VESTIARIO' | 'SALA_COACH' | 'CASA' | 'TIMELINE' | 'SERVIDOR';
export type SoloWho = 'COACH' | 'IGL' | 'COLEGA' | 'AGENTE' | 'FAMILIA' | 'TORCIDA' | 'RIVAL' | 'DIRETORIA' | 'OLHEIRO' | 'FISIO';

export type SoloSceneId =
  | 'BANCO' | 'TROCA_FUNCAO' | 'GRINGA' | 'PRESSAO' | 'HEROI' | 'IGL_CONFLITO' | 'LESAO' | 'TESTE' | 'MULTA' | 'SALARIO_ATRASADO'
  | 'COLEGA_EM_CRISE' | 'BAGRE_DA_VEZ' | 'BASE_IMPACIENTE' | 'VESPERA_MAJOR' | 'RIVAL_PROVOCA' | 'CASA_CHAMA';

/** O que a frase precisa para ficar concreta. */
export interface SoloSceneFacts {
  nick?: string;
  playerId?: string;
  club?: string;
  clubId?: string;
  rival?: string;
  /** Clube do outro lado da conversa. */
  rivalId?: string;
  rating?: number;
  score?: string;
  event?: string;
  role?: PlayerRole;
  n?: number;
}

export interface SoloScene {
  id: string;
  script: SoloSceneId;
  /** Qual das versões do texto. */
  v: number;
  place: SoloPlace;
  who: SoloWho;
  facts: SoloSceneFacts;
  absWeek: number;
}

/** Combinado com prazo: o que os próximos jogos precisam mostrar, e o que vem se mostrarem ou não. */
export interface SoloPact {
  id: string;
  script: SoloSceneId;
  choice: string;
  facts: SoloSceneFacts;
  sinceAbsWeek: number;
  /** Jogos que contam e o rating médio que cumpre. */
  maps: number;
  rating: number;
  /** Ratings já jogados desde o combinado. */
  played: number[];
}

/** O que ficou da cena, para o celular e o vestiário lembrarem. */
export interface SoloLifeNote {
  id: string;
  script: SoloSceneId;
  v: number;
  place: SoloPlace;
  who: SoloWho;
  facts: SoloSceneFacts;
  absWeek: number;
  /** A resposta dada. null: passou sem resposta. */
  choice: string | null;
  /** Combinado que nasceu dela, quando já terminou. */
  kept?: boolean;
}

export interface SoloLife {
  scene: SoloScene | null;
  pacts: SoloPact[];
  /** Relação com cada pessoa do clube, 0..100. Ausente: ainda no ponto de partida. */
  bonds: Record<string, number>;
  /** Semana absoluta da última conversa puxada no vestiário. */
  talkedAbsWeek?: number;
  /** Semana absoluta da última troca de função. */
  roleAbsWeek?: number;
  /** Mais recente primeiro. */
  notes: SoloLifeNote[];
  /** Semana absoluta em que cada roteiro saiu por último. */
  seen: Partial<Record<SoloSceneId, number>>;
}
