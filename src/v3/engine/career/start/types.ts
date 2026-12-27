// A história das primeiras semanas no save.
/** Na ordem em que a história anda. Cada um apresenta uma parte do jogo. */
export const CHAPTERS = ['BRIGA', 'CHAMADA', 'ESTREIA', 'VIDEO', 'TREINO', 'PLANO', 'BASE', 'DUPLA'] as const;
export type ChapterId = (typeof CHAPTERS)[number];
/** Por que os dois brigaram. */
export type ClashCode = 'CALL' | 'AWP' | 'FLASH' | 'ATRASO';
/** Como o capítulo acabou. PULOU: a pessoa passou adiante, ou a dupla se desfez. */
export type ChapterEnd = 'SAIDA' | 'DE_NOVO' | 'CONVERSA' | 'FEITO' | 'VENCEU' | 'PERDEU' | 'UNIDOS' | 'FRIOS' | 'PULOU';
export interface ChapterMark {
  id: ChapterId;
  end: ChapterEnd;
  absDay: number;
  /** O que a tela conta: números de antes e depois, nomes, chave de chamada. */
  facts: Record<string, string | number>;
  /** O desfecho já foi lido. */
  seen?: true;
}
export interface StartStory {
  /** Quem puxou a discussão e o outro. */
  pair: [string, string];
  clash: ClashCode;
  /** Semana absoluta em que a história começou, e o entrosamento da dupla logo depois da briga. */
  from: number;
  low: number;
  /** Do primeiro ao último capítulo encerrado. */
  marks: ChapterMark[];
  /** O capítulo que espera a pessoa. null: há desfecho por ler, ou nada a fazer hoje. */
  open: ChapterId | null;
  /** A pessoa dispensou a história. */
  off?: true;
}
