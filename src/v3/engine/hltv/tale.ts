// A notícia guardada como fato: um código, os nomes e os números. Quem escreve a frase é a tela, no idioma da pessoa (components/portal/tale.ts).
import type { RealPlayer } from '../../data/realTeams.ts';

/** O quanto dá para confiar: comentário de corredor, apurado com quem está no negócio ou confirmado pelo clube. */
export type HltvTrust = 'BOATO' | 'APURACAO' | 'OFICIAL';

export type TaleCode =
  // O boato que nasce, o que cresce, o que espera um campeonato e o que esfria.
  | 'BOATO' | 'BOATO_LIVRE' | 'ACERTO' | 'ACERTO_LIVRE' | 'ESPERA' | 'SEM_CAIXA' | 'SEM_SUBSTITUTO' | 'FICA' | 'SEM_TROCA'
  // O que os clubes confirmam.
  | 'TROCA' | 'TROCA_SECA' | 'LIVRE' | 'EMPRESTIMO' | 'VENDA' | 'MULTA'
  // A nossa conversa quando sai na imprensa, e o fim dela.
  | 'MESA_CLUBE' | 'MESA_JOGADOR' | 'MESA_LIVRE' | 'SEM_ACORDO'
  // O que aconteceu antes de a carreira começar (data/worldNews.ts).
  | 'CAMPEA' | 'MELHOR_DO_MAJOR' | 'REFORMA' | 'TOP20' | 'NOME_NOVO' | 'SEM_CLUBE'
  // Quem o clube deixou de lado: um nome, dois de uma vez ou os cinco titulares.
  | 'DESPEDIDA' | 'DESPEDIDA_DOIS' | 'FORA_DO_TIME' | 'FORA_DO_TIME_DOIS' | 'A_VENDA' | 'A_VENDA_DOIS' | 'TIME_NO_BANCO';

/** Nomes e números que as frases citam. Terminou em K, é dinheiro em milhares. */
export type TaleWords = Record<string, string | number>;

/** O rating como o portal escreve. */
export const ratingOf = ({ stats }: Pick<RealPlayer, 'stats'>): number => Math.round(stats.rating * 100) / 100;
/** Quem é o jogador, em números que o save tem. Idade que ninguém publicou não vira notícia. */
export const aboutPlayer = (player: RealPlayer): TaleWords => ({ nick: player.nick, ...(!player.ageGuess && { age: player.age }), rating: ratingOf(player) });
/** Nome que todo mundo conhece. */
export const isStar = (player: Pick<RealPlayer, 'overall'>): boolean => player.overall >= 84;
/** A frase que apresenta o jogador. */
export const whoLine = (player: RealPlayer): string => (player.ageGuess ? 'nota' : 'quem');

export interface HltvTale {
  code: TaleCode;
  /** Qual versão do título sai. A próxima notícia do mesmo tipo leva a seguinte. */
  v: number;
  /** Um parágrafo por item, com as frases separadas por espaço. O primeiro é a linha de apoio. */
  say: string[];
  w: TaleWords;
}

/** Parágrafos com as frases que existem hoje. */
export const says = (...paragraphs: (string | false | null | undefined)[][]): string[] =>
  paragraphs.map((sentences) => sentences.filter(Boolean).join(' ')).filter(Boolean);

/** A versão seguinte à última que saiu. Sem nenhuma antes, cada save começa de um ponto. */
export const nextVersion = (told: { tale?: HltvTale }[], code: TaleCode, seed: number): number => {
  const last = told.find((a) => a.tale?.code === code)?.tale;
  return last ? last.v + 1 : seed;
};
