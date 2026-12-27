// O que toda atividade fora do jogo recebe e devolve.
export interface GameGuest {
  id: string;
  nick: string;
  nation: string;
  role: string;
  /** 0 a 1: quanto ele gosta desta atividade. null: ninguém sabe ainda. */
  taste: number | null;
}
export interface GameSetup {
  /** Mesma semente, mesmo desafio. */
  seed: string;
  guests: GameGuest[];
  /** A dupla em foco, nas atividades de dois. */
  pair?: [string, string];
  /** 0 a 1. */
  difficulty: number;
  /** Clube do outro lado, nos pênaltis. */
  rival?: { id: string; name: string };
}
export interface GameResult {
  /** 0 a 1. 0,5 é o que a comissão faria sozinha; nunca menos que 0,35 para quem jogou até o fim. */
  score: number;
  /** Quem brilhou e quem ficou de fora, por id, para o efeito e a história. */
  stars?: string[];
  cold?: string[];
  /** Fato curto do que aconteceu: chave de texto e dados. */
  story?: { key: string; params?: Record<string, string | number> };
}
export interface GameProps {
  setup: GameSetup;
  /** O resultado está na tela: já vale. Pode ser chamada de novo com o mesmo. */
  ended: (result: GameResult) => void;
  /** Volta para a carreira. */
  done: () => void;
}
