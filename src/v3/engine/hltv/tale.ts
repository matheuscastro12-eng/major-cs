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
  | 'DESPEDIDA' | 'DESPEDIDA_DOIS' | 'FORA_DO_TIME' | 'FORA_DO_TIME_DOIS' | 'A_VENDA' | 'A_VENDA_DOIS' | 'TIME_NO_BANCO'
  // O campeonato que começa: o primeiro da temporada, com campeão para defender a taça, com o mesmo campeão nas últimas edições ou sem ninguém saber quem ganhou.
  | 'ABRE' | 'ABRE_DEFESA' | 'ABRE_TRI' | 'ABRE_VOLTA'
  // O circuito: quem levou a taça, a zebra da rodada e o ranking da semana.
  | 'CAMPEAO' | 'ZEBRA' | 'SALTO' | 'LIDER' | 'TOPO' | 'QUEDA'
  // O nosso mata-mata, com quem vence e quem perde, e a vaga nele.
  | 'PASSA_R16' | 'PASSA_QF' | 'PASSA_SF' | 'CAI_R16' | 'CAI_QF' | 'CAI_SF' | 'FORA' | 'VAGA' | 'VICE'
  // O mesmo resultado contra o mesmo rival, ou no mesmo campeonato, outra vez na temporada. E a provocação ao mesmo rival.
  | 'CAMPEAO_BIS' | 'PASSA_BIS' | 'VAGA_BIS' | 'VICE_BIS' | 'VENCE_BIS' | 'PERDE_BIS' | 'PROVOCA_BIS'
  // A sequência do clube, e quem foi o melhor em campo.
  | 'SEQ_V' | 'SEQ_D' | 'SEM_PERDER' | 'SEM_VENCER' | 'MVP';

/** Nomes e números que as frases citam. Terminou em K, é dinheiro em milhares; nth é a vez: 2ª, 3ª. */
export type TaleWords = Record<string, string | number>;

/** A vez de um fato que se repete na temporada, como número e como ordinal. */
export const again = (times: number): TaleWords => ({ times, nth: times });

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
  /** Um parágrafo por item, com as frases separadas por espaço. O primeiro é a linha de apoio. Vazio: a notícia traz o corpo pronto. */
  say: string[];
  w: TaleWords;
}

/** Parágrafos com as frases que existem hoje. */
export const says = (...paragraphs: (string | false | null | undefined)[][]): string[] =>
  paragraphs.map((sentences) => sentences.filter(Boolean).join(' ')).filter(Boolean);

/** Quantos títulos existem para o melhor em campo. O teste confere com o catálogo. */
export const MVP_TITLES = 6;
/** Os números que esses títulos citam. */
const QUOTED = ['kills', 'rating', 'adr'];
/**
 * A versão seguinte à última que saiu. Sem nenhuma antes, cada save começa de um ponto. Quando o melhor em campo repete um número
 * contra o mesmo rival, pula o título que já saiu com ele.
 */
export const nextVersion = (told: { tale?: HltvTale }[], { code, w }: Pick<HltvTale, 'code' | 'w'>, seed: number): number => {
  const same = told.flatMap(({ tale }) => (tale?.code === code ? [tale] : []));
  const next = same.length ? same[0].v + 1 : seed;
  if (code !== 'MVP') return next;
  const twins = same.filter((x) => x.w.nick === w.nick && x.w.rival === w.rival && QUOTED.some((k) => x.w[k] === w[k]));
  return Array.from({ length: MVP_TITLES }, (_, k) => next + k).find((v) => twins.every((x) => (x.v - v) % MVP_TITLES !== 0)) ?? next;
};
