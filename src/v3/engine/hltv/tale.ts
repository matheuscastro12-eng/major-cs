// A notícia guardada como fato: um código, os nomes e os números. Quem escreve a frase é a tela, no idioma da pessoa (components/portal/tale.ts).
import type { RealPlayer } from '../../data/realTeams.ts';
import ptBR from '../../i18n/locales/pt-BR.ts';

/** O quanto dá para confiar: comentário de corredor, apurado com quem está no negócio ou confirmado pelo clube. */
export type HltvTrust = 'BOATO' | 'APURACAO' | 'OFICIAL';

export type TaleCode =
  // O boato que nasce, o que cresce, o que espera um campeonato e o que esfria.
  | 'BOATO' | 'BOATO_LIVRE' | 'ACERTO' | 'ACERTO_LIVRE' | 'ESPERA' | 'SEM_CAIXA' | 'SEM_SUBSTITUTO' | 'FICA' | 'SEM_TROCA'
  // O que os clubes confirmam.
  | 'TROCA' | 'TROCA_SECA' | 'LIVRE' | 'EMPRESTIMO' | 'VENDA' | 'MULTA'
  // A nossa conversa quando sai na imprensa, e o fim dela.
  | 'MESA_CLUBE' | 'MESA_JOGADOR' | 'MESA_LIVRE' | 'SEM_ACORDO'
  // A line inteira: a conversa que vaza, a compra dos quatro ou cinco, a do núcleo, o acordo que cai, o clube que ficou sem time, o rival que levou e a nossa que foi vendida.
  | 'LINE_VAZA' | 'LINE_FECHA' | 'LINE_NUCLEO' | 'LINE_CAI' | 'LINE_VAZIO' | 'LINE_RIVAL' | 'LINE_VENDIDA'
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
  | 'SEQ_V' | 'SEQ_D' | 'SEM_PERDER' | 'SEM_VENCER' | 'MVP'
  // A peça da semana com o que os clubes pequenos fizeram (shorts.ts).
  | 'CURTAS'
  // A sede do clube: a mudança assinada, a chegada, a volta e o primeiro resultado na casa nova.
  | 'SEDE_ANUNCIA' | 'SEDE_CHEGA' | 'SEDE_RETORNO' | 'SEDE_CASA' | 'SEDE_VITORIA' | 'SEDE_TITULO'
  // As histórias do nosso clube que chegam à imprensa (career/story/papers.ts): a sala cheia depois da taça ou da queda...
  | 'H_CHORA' | 'H_ELENCO' | 'H_CUTUCA' | 'H_PROXIMA' | 'H_CULPA' | 'H_COBRA' | 'H_PACTO' | 'H_SAI' | 'H_VOLTA' | 'H_NAO_VOLTOU'
  // ... a provocação e o reencontro, e o dia a dia do time.
  | 'H_PROVOCA' | 'H_RESPONDE' | 'H_MEME' | 'H_VIROU_MEME' | 'H_CALOU' | 'H_PAGOU' | 'H_POST' | 'H_VIRAL' | 'H_PEGOU_MAL' | 'H_PORTAS' | 'H_FOTO' | 'H_FECHADO'
  | 'H_VAZOU' | 'H_LIVE' | 'H_EVENTO' | 'H_EVENTO_TODOS' | 'H_CLIMA' | 'H_MANIA' | 'H_CAPA' | 'H_DESPEDIDA' | 'H_APOSENTA'
  // A história do atleta da carreira solo (solo/papers.ts): a base, a vaga, o mercado, o duelo da geração e os prêmios.
  | 'S_BASE' | 'S_NOME' | 'S_DUELO_V' | 'S_DUELO_D' | 'S_SOBE' | 'S_QUER' | 'S_FICAR' | 'S_NAO_RENOVA' | 'S_ASSINA' | 'S_RENOVA' | 'S_LIVRE' | 'S_RIVAL' | 'S_MVP' | 'S_VAGA'
  | 'S_PATROCINIO'
  // ... e o que ele faz em campo: a estreia, a noite que fica, a que ninguém quer lembrar, o clutch, a sequência, a marca de mapas, o ex-clube e o EVP.
  | 'S_ESTREIA' | 'S_HISTORICA' | 'S_APAGADO' | 'S_CLUTCH' | 'S_SEQUENCIA' | 'S_MAPAS' | 'S_VINGANCA' | 'S_EVP';

/** Nomes e números que as frases citam. Terminou em K, é dinheiro em milhares; nth é a vez: 2ª, 3ª; quote é a chave da frase dita na história. */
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

const CATALOG: Record<string, string> = ptBR;
const counts = new Map<string, number>();
/** Quantas versões uma frase tem: "news.TROCA.1", "news.TROCA.2"... */
export function versionsOf(base: string): number {
  const known = counts.get(base);
  if (known !== undefined) return known;
  let n = 0;
  while (Object.hasOwn(CATALOG, `${base}.${n + 1}`)) n++;
  counts.set(base, n);
  return n;
}

/** O que diz o título de uma notícia: a manchete pronta ou o fato. */
type Titled = { headline?: string; tale?: Pick<HltvTale, 'code' | 'v' | 'w'> };
/** O título em português, só para comparar: dois que saem iguais nele saem iguais em todo idioma. */
export function plainTitle({ headline = '', tale }: Titled): string {
  if (!tale) return headline;
  const base = `news.${tale.code}`;
  return (CATALOG[`${base}.${(tale.v % versionsOf(base)) + 1}`] ?? '').replace(/\{(\w+)\}/g, (_, key: string) => String(tale.w[key]));
}

/**
 * A versão do título: a partir da que quem escreve pediu, ou da seguinte à última que saiu, a primeira que a lista ainda não tem.
 * Já saíram todas: a que saiu há mais tempo. Sem nenhuma antes, cada save começa de um ponto. A lista vem da mais nova para a mais velha.
 */
export function nextVersion(told: Titled[], { code, w, v }: Pick<HltvTale, 'code' | 'w'> & { v?: number }, seed: number): number {
  const last = told.find((a) => a.tale?.code === code)?.tale;
  const first = v ?? (last ? last.v + 1 : seed);
  const titles = told.map(plainTitle);
  const age = (n: number) => { const at = titles.indexOf(plainTitle({ tale: { code, w, v: n } })); return at < 0 ? Infinity : at; };
  return Array.from({ length: versionsOf(`news.${code}`) }, (_, i) => first + i).reduce((best, n) => (age(n) > age(best) ? n : best), first);
}
