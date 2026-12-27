// As atividades fora do jogo no save.
import type { FmDay } from '../types.ts';
import type { GameResult } from './games/types.ts';

export type OutingId = 'jogos' | 'quem' | 'karaoke' | 'cartas' | 'churrasco' | 'boliche' | 'kart' | 'escape' | 'idioma';
export type Taste = 'GOSTA' | 'TANTO_FAZ' | 'NAO_GOSTA';
/** Sábado é dia de jogo. */
export type OutingDay = Exclude<FmDay, 5>;
export interface OutingPlan {
  absWeek: number;
  day: OutingDay;
  what: OutingId;
  ids: string[];
}
/** ATRASO: o grupo dormiu tarde. VAZOU: a foto rodou na rede. TRETA: uma dupla se desentendeu. */
export type TwistCode = 'ATRASO' | 'VAZOU' | 'TRETA';
export interface OutingTwist { code: TwistCode; pair?: [string, string] }
export interface OutingNight extends OutingPlan {
  /** 0..1 do minigame; null quando a comissão tocou. */
  score: number | null;
  /** Dupla, afinidade antes e depois. */
  pairs: [key: string, from: number, to: number][];
  /** O que o entrosamento do time ganhou. */
  chemistry: number;
  /** Gostos descobertos nesta noite. */
  learned: { id: string; what: OutingId }[];
  twist?: OutingTwist;
  story?: GameResult['story'];
}
