// O que fica da carreira: a página de cada temporada e a passagem por cada clube.
export interface SoloSeasonPage {
  season: number;
  /** Clubes por que passou, na ordem. null é o tempo na ladder. */
  clubIds: (string | null)[];
  maps: number;
  wins: number;
  kills: number;
  deaths: number;
  ratingSum: number;
  /** A melhor noite do ano. */
  best: { matchId: string; opponentName: string; rating: number; week: number } | null;
  trophies: string[];
  mvps: number;
  evps: number;
  /** Posição no Top 20, quando entrou. */
  top20?: number;
  /** Fechada pelo motor. Sem isto, foi reconstruída do que o histórico ainda guardava. */
  overall?: number;
}

/** Uma noite que ficou. */
export interface SoloNight {
  matchId: string;
  season: number;
  week: number;
  opponentName: string;
  event: string;
  score: string;
  rating: number;
  kills: number;
  deaths: number;
}

/** Uma passagem por um clube. Voltar ao mesmo clube abre outra. null é o tempo na ladder. */
export interface SoloSpell {
  clubId: string | null;
  /** week 0: o save antigo só guardava a temporada. */
  from: { season: number; week: number };
  to: { season: number; week: number };
  maps: number;
  wins: number;
  ratingSum: number;
  trophies: string[];
}

/** O que precisa durar mais que o histórico de jogos. */
export interface SoloGlory {
  spells: SoloSpell[];
  /** Começou no meio da carreira, com jogos que o histórico já tinha esquecido. */
  partial?: true;
  best?: SoloNight;
  /** Mais abates num jogo. */
  frags?: SoloNight;
  clutch?: SoloNight & { enemies: number };
  /** Vitórias seguidas agora. */
  streak: number;
  bestStreak?: { n: number; season: number; week: number };
  /** O primeiro jogo oficial. */
  debut?: SoloNight;
}

/** A página do ano como a tela lê. */
export interface SoloSeasonView extends SoloSeasonPage {
  /** Ainda em jogo. */
  live: boolean;
  /** Faltam jogos na conta: o save antigo não guardava a página. */
  partial: boolean;
}

export type SoloFeatId = 'RATING' | 'ABATES' | 'CLUTCH' | 'SEQUENCIA' | 'ESTREIA' | 'TITULO';
export interface SoloFeat {
  id: SoloFeatId;
  /** O rating, os abates, os adversários do clutch ou as vitórias seguidas. Na estreia, o rating dela. */
  value?: number;
  /** Quando foi. Ausente quando o save antigo guardou só o número. */
  season?: number;
  week?: number;
  night?: SoloNight;
  /** O campeonato do primeiro título, em pt-BR. */
  name?: string;
}

/** Clube mais enfrentado, com o placar dos encontros. */
export interface SoloRivalry {
  clubId: string;
  name: string;
  played: number;
  won: number;
  lost: number;
  /** A pior derrota: "4–13". */
  worst: string | null;
}
