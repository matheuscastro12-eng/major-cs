// O celular que conta história: ligações com ramos, comentários na rede e quem lembra do que o técnico respondeu. O save guarda índices, nunca texto.
import type { MapId } from '../../../types.ts';
import type { PlayerPromiseKind } from '../depth/types.ts';
import type { ScriptId } from './scripts.ts';

export type Caller = 'PRES' | 'PATRO' | 'AGENTE' | 'JORN' | 'TORC' | 'RIV' | 'JOG' | 'EX' | 'AMI' | 'CLUBE';
export type NetTone = 'PAZ' | 'IRONIA' | 'XINGA';

/** O que uma escolha mexe: moral do elenco, pressão, hype, torcida, diretoria, caixa em mil, rivalidade e, na conversa sobre um jogador, a moral e a relação dele. */
export interface StoryFx { morale?: number; pressure?: number; hype?: number; fans?: number; board?: number; moneyK?: number; rivalry?: number; one?: number; bond?: number; /** Pontos percentuais por round: negativo é o rival mais duro, positivo é o time embalado. */ field?: number }

/** Fatos do save que entram nas frases. */
export interface StoryFacts {
  rival?: string; rivalId?: string; nick?: string; playerId?: string; n?: number; score?: string; map?: MapId; event?: string; brand?: string;
  /** A conta que recebeu a resposta. */
  who?: string;
  us?: string;
  /** Segundo nome e segundo número do motivo: quem ocupa a vaga, a folha, a posição do rival. */
  other?: string; m?: number;
  /** Dinheiro em mil. */
  cashK?: number; payK?: number;
  /** A promessa do vestiário que está para vencer. */
  pledge?: PlayerPromiseKind;
}

/** META e TACA moram nas metas do conselho e PROMESSA no vestiário; as outras o celular confere no save. */
export type WordKind = 'META' | 'TACA' | 'VITORIAS' | 'PROXIMO' | 'DUELO' | 'CAIXA' | 'MUDAR' | 'FICA' | 'REDE' | 'LIMPO' | 'PROMESSA';
/** CAIU: o jogo não aconteceu ou o jogador saiu. Ninguém paga por isso. */
export type WordStatus = 'ABERTA' | 'CUMPRIDA' | 'QUEBRADA' | 'CAIU';
export interface PhoneWord {
  /** O da ligação em que foi dito. */
  id: number;
  script: ScriptId; choice: number;
  who: Caller; name?: string;
  facts: StoryFacts;
  kind: WordKind;
  day: number;
  /** Última semana absoluta que ainda conta. */
  until: number;
  /** Vitórias, treinos, semanas ou caixa em mil. */
  n?: number;
  pledge?: PlayerPromiseKind;
  /** A promessa ou a meta que cobra isto. */
  ref?: string;
  /** O último jogo antes da conversa. */
  after?: string;
  /** Os titulares do dia, para saber se mudou. */
  five?: string[];
  stretched?: number;
  /** Falou na rede quando tinha dito que não falaria. */
  bust?: true;
  /** O que cada final mexe. */
  win: StoryFx; lose: StoryFx;
  status: WordStatus;
  /** Dia em que fechou, e o que mexeu de verdade. */
  closed?: number;
  moved?: StoryFx;
  /** Falta a pessoa ligar de volta. */
  owes?: true;
}

/** TOCANDO: hoje. PERDIDA e RECUSADA: podem voltar. ESCRITA: virou mensagem e ainda aceita resposta. FEITA: acabou, com ou sem fala. */
export type CallStatus = 'TOCANDO' | 'PERDIDA' | 'RECUSADA' | 'ESCRITA' | 'ABERTA' | 'FEITA' | 'VENCIDA';
export interface PhoneCall {
  id: number;
  script: ScriptId;
  who: Caller;
  /** Nome de quem fala. Sem ele, a tela monta com o cargo e o rival. */
  name?: string;
  /** Qual das duas aberturas. */
  v: 0 | 1;
  facts: StoryFacts;
  /** Dia absoluto em que tocou pela última vez. */
  day: number;
  status: CallStatus;
  /** Escolhas feitas, na posição do roteiro. */
  path: number[];
  /** O que cada escolha mexeu, já com os limites. */
  moved: StoryFx[];
  /** O que custou não atender. */
  cost?: StoryFx;
  /** Tocou de novo: qual abertura de quem insiste. */
  again?: number;
  /** Veio por escrito: qual abertura. */
  wrote?: number;
  /** Final de uma história em cadeia: 0 e 1 do caminho a, 2 e 3 do b. */
  end?: number;
  /** Ligou para falar de um combinado: a frase dita, quando, e o que o final mexeu. */
  back?: { script: ScriptId; choice: number; week: number; moved: StoryFx };
}

export interface NetComment {
  /** Frase: grupo e posição. */
  k: string; i: number;
  /** Conta fictícia, pela posição em HANDLES. */
  by: number;
  /** As três respostas à mão, na ordem PAZ, IRONIA, XINGA. Sem elas, o comentário só passa. */
  o?: [number, number, number];
  /** A resposta dada e o que ela rendeu. */
  a?: NetTone;
  got?: 'BEM' | 'MAL' | 'PRINT';
  /** O que a conta disse de volta. */
  back?: [group: string, at: number];
  moved?: StoryFx;
}
export interface NetThread {
  /** Postagem a que os comentários respondem. */
  post: string;
  day: number;
  facts: StoryFacts;
  comments: NetComment[];
  /** Quem chegou depois do xingamento. */
  pile?: [by: number, line: number][];
}

/** Uma conta e o que ela guarda do técnico. */
export interface NetPerson { mood: number; n: number; print?: number }

export interface PhoneArc { id: ArcId; branch: 'a' | 'b'; /** Dia em que o próximo passo pode acontecer; −1 enquanto a conversa dele está aberta. */ due: number; choice?: number; facts: StoryFacts; name?: string }
export type ArcId = 'faixa' | 'comercial' | 'aposta' | 'vazador' | 'lan';

export interface PhoneStory {
  nextId: number;
  /** Mais recente primeiro. */
  calls: PhoneCall[];
  threads: NetThread[];
  people: Record<number, NetPerson>;
  /** Quantas vezes cada frase já saiu nesta temporada, um dígito por posição. */
  used: { season: number; lines: Record<string, string>; said: Record<string, number>; rude: number; prints: number; /** Quantas vezes cada um já ligou de volta. */ backs?: Partial<Record<ScriptId, number>> };
  /** Última temporada de cada roteiro, e a abertura que saiu. */
  seen: Partial<Record<ScriptId, [season: number, v: 0 | 1]>>;
  /** Interrupções da semana e o último dia em que houve uma. */
  rings: { week: number; n: number; day: number };
  /** Quem ficou de ligar de novo: id da ligação e o dia. */
  redial?: [id: number, day: number][];
  arc?: PhoneArc;
  /** O que ficou combinado, do mais novo ao mais velho. */
  words?: PhoneWord[];
  /** O xingamento que virou print. */
  print?: { day: number; who: string; asked?: true };
  /** O assunto da rede que faz o celular subir hoje. */
  hot?: { day: number; post: string };
  /** Não perturbe: nada toca, tudo chega por escrito. */
  quiet?: true;
}
