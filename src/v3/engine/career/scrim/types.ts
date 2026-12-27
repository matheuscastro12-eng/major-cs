// Os treinos contra outros times: o grupo de cada nível, o que se combina e o que fica de cada um.
import type { MapId, Side } from '../../../types.ts';
import type { TrainingBlock } from '../depth/types.ts';

/** Os cinco grupos, pelo ranking. */
export type ScrimTier = 'S' | 'A' | 'B' | 'C' | 'D';

/** O que o time vai treinar: o livro do mapa, uma jogada, as calls, o pistol, a retomada, o jogo contra eco, uma dupla ou um reserva. */
export type ScrimAim = 'BOOK' | 'PLAY' | 'CALLS' | 'PISTOL' | 'RETAKE' | 'ECO' | 'PAIR' | 'BENCH';

/** Intervenção do técnico: vale do round seguinte em diante. STOP para e corrige; REPEAT repete a situação duas vezes. */
export interface ScrimCall { after: number; kind: 'STOP' | 'REPEAT' }

/** O que foi combinado para um treino. Mora no bloco do dia. */
export interface ScrimSetup {
  aim: ScrimAim;
  /** PLAY. */
  playId?: string;
  /** PAIR: os dois. */
  pair?: [string, string];
  /** BENCH: quem entra e quem sai. */
  bench?: { inId: string; outId: string };
  /** Mostrar as jogadas do livro. Esconder ensina menos, e eles não descobrem nada. */
  open: boolean;
  /** Hora combinada. */
  hour: number;
  calls?: ScrimCall[];
}

export type ScrimSpot = 'PISTOL' | 'ANTI_ECO' | 'SAVE' | 'EXECUTE' | 'HOLD' | 'RETAKE';
export type ScrimEnd = 'ELIM' | 'BOMB' | 'DEFUSE' | 'TIME';

/** Um abate, na ordem em que aconteceu. */
export interface ScrimKill { by: string; on: string; mine: boolean; assist?: string; hs: boolean }
export interface ScrimRound {
  round: number;
  side: Side;
  won: boolean;
  spot: ScrimSpot;
  /** O bomb em que a bola rolou. */
  site: 'A' | 'B';
  end: ScrimEnd;
  /** A jogada do livro que saiu. */
  playId?: string;
  /** Contou para o que se queria treinar, e se saiu como combinado. */
  rep: boolean;
  ok: boolean;
  kills: ScrimKill[];
}

/** A linha do TAB que o save guarda. */
export interface ScrimLine {
  id: string; nick: string; mine: boolean;
  kills: number; assists: number; deaths: number; hs: number;
  adr: number; kast: number; rating: number;
}

/** O que ficou de um treino, além do placar. Treino de save antigo não tem. */
export interface ScrimReport {
  day: number;
  tier: ScrimTier;
  setup: ScrimSetup;
  start: Side;
  /** 24 letras: U nosso, O deles. */
  rounds: string;
  /** Por situação: ganhos e jogados. */
  spots: Partial<Record<ScrimSpot, [won: number, total: number]>>;
  reps: [ok: number, total: number];
  lines: ScrimLine[];
  /** O que se treinou, antes e depois. */
  gained?: { from: number; to: number };
  /** Vezes em que cada jogada nossa apareceu para eles. */
  shown: Record<string, number>;
  /** O que se sabe dos titulares deles, em média, e as entradas deles em cada bomb. */
  known: [from: number, to: number];
  hits: [a: number, b: number];
  /** O que se fez com o que se viu deles. */
  kept?: 'KEPT' | 'SHARED';
}

// ─── O grupo ─────────────────────────────────────────────────────────────────

/** OFFER procura treino; DEAL fecha com outro; THANKS agradece; CANCEL desmarca; FLAKE cobra quem não apareceu. O resto fala com o nosso clube. */
export type ScrimMsgKind =
  | 'OFFER' | 'DEAL' | 'THANKS' | 'CANCEL' | 'FLAKE'
  | 'ASK' | 'YES' | 'OTHER' | 'BUSY' | 'LEVEL' | 'TRUST' | 'CLOSED' | 'WE_CANCEL' | 'AFTER' | 'LEAKED';

export interface ScrimMsg {
  id: string;
  tier: ScrimTier;
  /** Clube que escreve. O nosso também é um clube. */
  from: string;
  kind: ScrimMsgKind;
  /** Qual das frases. */
  v: number;
  /** Dia da semana e hora em que saiu, em minutos. */
  day: number;
  minute: number;
  /** Clube citado. */
  them?: string;
  /** Dia, hora e mapas de que a mensagem fala. */
  on?: number;
  hour?: number;
  maps?: MapId[];
  score?: [number, number];
  aim?: ScrimAim;
  /** Dá para fechar. */
  open?: true;
  /** A oferta que esta mensagem responde. */
  re?: string;
}

/** Treino marcado: o dia que ele tomou da agenda, e o que havia ali. */
export interface ScrimDate { absWeek: number; day: number; clubId: string; tier: ScrimTier; before: TrainingBlock }

export interface ScrimRoom {
  /** Reputação de treino, 0..100. */
  trust: number;
  /** Quem está em cada grupo nesta semana: a lista fecha na segunda. */
  week?: { abs: number; own: ScrimTier; clubs: Partial<Record<ScrimTier, string[]>> };
  /** O que se falou com o nosso clube nesta semana. */
  talk: ScrimMsg[];
  dates: ScrimDate[];
  /** Último dia absoluto em que o clube publicou um pedido. */
  askedDay?: number;
  /** Clubes que não treinam com a gente até a semana dada. */
  cold?: Record<string, number>;
}
