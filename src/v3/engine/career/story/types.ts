// Contrato das histórias do elenco: quem é cada um, o que foi dito e o que isso vale em campo. Mora em FmDepthState.
import type { PlayerPromiseKind } from '../depth/types.ts';
import type { SponsorGoalKind } from '../types.ts';

// ─── Gente ───────────────────────────────────────────────────────────────────

/** O jeito de falar e de reagir. */
export type Temper = 'LIDER' | 'CASCUDO' | 'ESTRELA' | 'PRODIGIO' | 'CALADO' | 'ESQUENTADO' | 'METODICO' | 'GOZADOR';
/** O que ele quer da carreira. */
export type Ambition = 'TITULO' | 'CONTRATO' | 'PROTAGONISTA' | 'CHAMADA' | 'CASA' | 'EVOLUIR';
/** O que o tira do sério. */
export type Nerve = 'BANCO' | 'COBRANCA' | 'PALAVRA' | 'INTERFERENCIA' | 'DERROTA' | 'CANSACO';
export interface Person { temper: Temper; ambition: Ambition; nerve: Nerve }
export type Trait = Temper | Ambition | Nerve;

// ─── Efeitos com prazo ───────────────────────────────────────────────────────

/** Como a história entra em campo. O valor é em pontos percentuais por round, para o time. */
export type MoodCode =
  | 'CHAMADA' | 'ESTRELA_CHAMA' | 'PROTAGONISTA' | 'VITRINE' | 'MAGOADO' | 'UNIDO' | 'RACHADO' | 'DUPLA' | 'DOR' | 'DESPEDIDA' | 'FECHADO' | 'CONTRARIADO' | 'EMBALO' | 'REVANCHE' | 'LIDO';

export type StoryEffect =
  | { id: string; kind: 'CAMPO'; code: MoodCode; playerId?: string; value: number; from: number; until: number; arcId?: string; /** Só vale contra este clube. */ clubId?: string; /** Rounds com ele valendo. */ rounds?: [won: number, lost: number] }
  /** MERCADO multiplica a chance de proposta; EVOLUCAO, a de subir de nível; SALARIO soma ao pedido de renovação (−0,08 = 8% a menos). */
  | { id: string; kind: 'MERCADO' | 'EVOLUCAO' | 'SALARIO'; playerId: string; value: number; from: number; until: number; arcId?: string };

// ─── Histórias ───────────────────────────────────────────────────────────────

export type ArcKind = 'CHAMADA' | 'VAGA' | 'CONTRATO' | 'META' | 'SAIDA' | 'CRISE' | 'BRIGA' | 'CORPO' | 'DESPEDIDA' | 'MOMENTO'
  /** Depois do jogo: a imprensa na taça e na queda, e o jogador do outro time que resolveu falar. */
  | 'TITULO' | 'QUEDA' | 'PROVOCA'
  /** O dia a dia do time. */
  | 'TRETA' | 'VAZOU' | 'POST' | 'TORCIDA' | 'MANIA' | 'MADRUGADA' | 'MESTRE' | 'CONVITE'
  /** Quem não quer mudar de país com o clube. */
  | 'MUDANCA';
/** Quem puxa a conversa. */
export type ArcVoice = 'JOGADOR' | 'DIRETORIA' | 'IMPRENSA' | 'RIVAL';

/** Quem está na cena: o dono da história, o outro lado dela, o elenco inteiro ou o melhor reserva. */
export type Who = 'SELF' | 'OTHER' | 'SQUAD' | 'BENCH';

/** O que uma resposta faz. A tela mostra cada uma destas linhas antes do clique, e o motor aplica a mesma lista. */
export type Deed =
  | { do: 'PLEDGE'; who: Who; kind: PlayerPromiseKind; weeks: number; /** Teto de chamadas por mapa, dias de folga por semana. */ target?: number }
  /** Palavra quebrada ali mesmo. */
  | { do: 'BREAK'; who: Who; kind: PlayerPromiseKind }
  | { do: 'GOAL'; kind: SponsorGoalKind; target: number; /** Semanas; sem elas, até o fim do split. */ weeks?: number; reward: number; penalty: number; moneyK: number; /** Titulares de até 21 anos por série. */ young?: number }
  /** Multiplica alvo e prêmio da meta de vitórias em curso. */
  | { do: 'STRETCH'; target: number; from: number; to: number; money: number }
  | { do: 'FIELD'; who?: Who; code: MoodCode; pp: number; weeks: number; /** Só contra o clube desta história. */ vs?: true }
  | { do: 'MARKET'; who: Who; factor: number; weeks: number }
  | { do: 'GROWTH'; who: Who; factor: number; weeks: number }
  | { do: 'ASK'; who: Who; pct: number; weeks: number }
  | { do: 'SWAP'; up: Who; down: Who }
  | { do: 'RENEW'; who: Who; salaryK: number; months: number }
  /** `when` só quando a proposta não chega hoje: há um campeonato no meio, o mercado reabre na segunda, ou já há uma venda na mesa. */
  | { do: 'OFFER'; who: Who; clubId: string; priceK: number; when?: 'ABERTURA' | 'SEGUNDA' | 'DEPOIS' }
  | { do: 'PAIR'; by: number }
  /** Relação com o técnico e moral, fora do que cada um já sente ao ouvir a resposta. */
  | { do: 'BOND' | 'MORALE'; who: Who; by: number }
  /** Familiaridade com o livro, nos sete mapas. */
  | { do: 'BOOK'; by: number }
  | { do: 'REST'; days: number }
  | { do: 'BODY'; who: Who; burnout: number; fatigue: number }
  | { do: 'BOARD'; by: number }
  | { do: 'FANS'; by: number }
  /** Esquenta ou esfria a rivalidade com o clube desta história. */
  | { do: 'RIVAL'; by: number }
  /** Para de jogar e sai do elenco. */
  | { do: 'RETIRE'; who: Who; staff: boolean }
  /** Negativo sai do caixa. */
  | { do: 'MONEY'; k: number }
  /** Semanas a menos de adaptação na sede nova. */
  | { do: 'ADAPT'; who: Who; weeks: number }
  /** O que ele tem que entregar no servidor até o fim do prazo: rating médio nos mapas. */
  | { do: 'FORM'; rating: number; weeks: number }
  /** Sorteio à vista: chance de dar errado. */
  | { do: 'RISK'; pct: number };

/** Para onde a história vai depois da resposta. PLEDGE e GOAL esperam a conta fechar; kept, broken e roll aceitam cena ou final. */
export type NextStep =
  | { scene: string; weeks: number }
  | { end: string }
  /** Final já decidido, que só acontece daqui a algumas semanas. */
  | { later: string; weeks: number }
  | { wait: 'PLEDGE' | 'GOAL'; kept: string; broken: string }
  /** A conta é o rating dele nos mapas até lá, contra o FORM da resposta. */
  | { form: [good: string, bad: string] }
  /** O próximo jogo contra o clube desta história decide. Passou o prazo sem se encontrarem, o assunto esfria. */
  | { rematch: [won: string, lost: string]; weeks: number }
  | { roll: [good: string, bad: string]; weeks: number };

export interface SceneChoice {
  /** Quanto a relação muda com o dono da história e com o outro lado. */
  self?: number;
  other?: number;
  /** Quem mais no elenco gosta ou não gosta de ouvir isso. */
  likes?: readonly Trait[];
  hates?: readonly Trait[];
  deeds: Deed[];
  next: NextStep;
}

export interface Ending { good: boolean; self?: number; other?: number; deeds?: Deed[] }

/**
 * Números e nomes citados na carta, congelados na hora em que ela foi escrita. Chave que termina em K é dinheiro; `v` é a
 * versão do texto, pelo motivo da conversa.
 */
export type StoryParams = Record<string, string | number>;

export interface StoryArc {
  id: string;
  kind: ArcKind;
  /** Vazio quando a história é da diretoria. */
  playerId: string;
  otherId?: string;
  openedAbsWeek: number;
  /** Próxima cena, ou null enquanto espera uma conta fechar. */
  scene: string | null;
  /** Semana em que a cena, ou o final sorteado, pode sair. */
  dueAbsWeek: number;
  /** Carta da cena que espera resposta. */
  asked?: string;
  /** Espera da promessa ou da meta que a última resposta criou. */
  wait?: { on: 'PLEDGE' | 'GOAL'; refId: string; kept: string; broken: string };
  /** O rating médio que ele tem que fazer nos mapas desde a semana `since`. */
  check?: { rating: number; since: number; good: string; bad: string };
  /** Espera o próximo jogo contra este clube, até a semana `until`. */
  duel?: { clubId: string; until: number; won: string; lost: string };
  /** Já cobrou a promessa que está para vencer. */
  warned?: boolean;
  /** Final já sorteado, que sai na semana marcada. */
  ending?: string;
  /** O que foi respondido, na ordem: "ABRE.LIVRE". */
  path: string[];
  facts: StoryParams;
  status: 'ATIVA' | 'FIM';
  endedAbsWeek?: number;
}

/** A carta de uma cena ou de um final. O texto sai na tela, no idioma de agora. */
export interface StoryLetter {
  arcId: string;
  kind: ArcKind;
  scene: string;
  /** Final: conta como acabou, sem pedir resposta. */
  end?: 'BOM' | 'RUIM';
  params: StoryParams;
  /** O que o técnico já disse a esta pessoa e como terminou. */
  recall?: Pick<SaidLine, 'kind' | 'scene' | 'choice' | 'absWeek' | 'outcome'>;
  /** Quem saiu do clube antes da resposta: a conversa acabou ali. */
  gone?: 'SELF' | 'OTHER' | 'LINEUP';
  /** Resposta dada, quem reagiu a ela e o que ela fez. `bench` é o nick de quem saiu do banco. */
  reply?: { choice: string; reactions: Reaction[]; deeds: Deed[]; silent?: boolean; bench?: string };
  /** Só no final: o que ele deixou, com a conta que a promessa ou a meta já tinha cobrado ao fechar. */
  deeds?: Deed[];
}
/** `trait` diz por que quem não estava na conversa reagiu. */
export interface Reaction { playerId: string; nick: string; delta: number; trait?: Trait }

/** O que o técnico disse, para ser cobrado depois. */
export interface SaidLine {
  id: string;
  absWeek: number;
  arcId: string;
  playerId: string;
  kind: ArcKind;
  scene: string;
  /** SILENCIO quando a carta ficou sem resposta. */
  choice: string;
  /** Como terminou, quando já terminou. */
  outcome?: 'CUMPRIU' | 'QUEBROU';
}
