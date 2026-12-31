// Contrato dos seis sistemas de profundidade da carreira. Tudo mora em FmCareerState.depth e passa por JSON.
import type { Play } from '../../../data/plays.ts';
import type { BenchReason } from '../../../data/marketNow.ts';
import type { MapId, PlayerRole, Side } from '../../../types.ts';
import type { MapZone, StaffRole } from '../types.ts';
import type { ChemState } from '../chem/types.ts';
import type { ScrimReport, ScrimRoom, ScrimSetup } from '../scrim/types.ts';
import type { StartStory } from '../start/types.ts';
import type { SaidLine, StoryArc, StoryEffect } from '../story/types.ts';

// ─── 1. Olheiros ─────────────────────────────────────────────────────────────

/** [mínimo, máximo] que contém o valor real; iguais quando é exato. null = desconhecido ("?"). */
export type ScoutedRange = [min: number, max: number] | null;
export type KnowledgeLevel = 'DESCONHECIDO' | 'PARCIAL' | 'AVANCADO' | 'COMPLETO';

export interface PersonalityTraits {
  /** 0..100: abaixo de 50 sente a arena, acima cresce nela. */
  lanClutch: number;
  /** 0..100: baixo tilta fácil, alto é frio. */
  tiltResilience: number;
  /** 0..100: baixo é indisciplinado, alto é profissional. */
  workEthic: number;
  /** 0..99: teto real. Pode ficar acima ou abaixo do potencial publicado. */
  hiddenPotential: number;
}
export type TraitKey = keyof PersonalityTraits;

export interface ScoutedPlayerView {
  playerId: string;
  /** 0..100. */
  knowledge: number;
  level: KnowledgeLevel;
  overall: ScoutedRange;
  potential: ScoutedRange;
  /** Mesma ordem de PlayerAttributes. */
  attributes: ScoutedRange[];
  /** null enquanto o traço não foi observado. */
  traits: Record<TraitKey, number | null>;
  /** Frase curta de cada traço de personalidade já observado. */
  traitLabels: Partial<Record<Exclude<TraitKey, 'hiddenPotential'>, string>>;
}
/** O que uma lista de nomes mostra; o resto só sai para quem abre a ficha. */
export type ScoutedLevels = Pick<ScoutedPlayerView, 'knowledge' | 'level' | 'overall' | 'potential'>;

export type ScoutCircuit =
  | 'FPL' | 'FACEIT' | 'REGIONAL_SA' | 'REGIONAL_EU' | 'REGIONAL_NA' | 'REGIONAL_CIS' | 'REGIONAL_ASIA';

export interface ScoutAssignment {
  id: string;
  kind: 'CIRCUITO' | 'JOGADOR';
  circuit?: ScoutCircuit;
  playerId?: string;
  startedAbsWeek: number;
  /** null em missão de jogador: termina com 100 de conhecimento. */
  weeksLeft: number | null;
  costK: number;
  /** Jogadores observados até agora. */
  seenIds: string[];
}

// ─── 2. Vestiário ────────────────────────────────────────────────────────────

export type SquadRank = 'LIDER' | 'VETERANO' | 'TITULAR' | 'NOVATO';
export type LanguageCode =
  | 'pt' | 'es' | 'en' | 'ru' | 'fr' | 'de' | 'da' | 'sv' | 'fi' | 'pl' | 'cs' | 'hu' | 'ro' | 'bg' | 'sr' | 'sq' | 'tr' | 'zh' | 'mn' | 'ar' | 'outra';

export type PlayerPromiseKind =
  | 'TITULAR_AWP' | 'TITULAR_FIXO' | 'VAGA_MAJOR' | 'TREINO_INDIVIDUAL' | 'AUMENTO_SALARIAL' | 'SEM_BANCO'
  /** Só nascem numa conversa: teto de chamadas do banco por mapa, renovar, liberar se vier proposta boa, voltar ao time e dias de folga. */
  | 'CHAMADA_LIVRE' | 'RENOVAR' | 'LIBERAR' | 'VOLTA' | 'FOLGA'
  /** Dita na análise do elenco. Só entra no registro quando é quebrada: enquanto vale, mora em FirstDay.word. */
  | 'FICAR';
export type PlayerPromiseStatus = 'ATIVA' | 'CUMPRIDA' | 'QUEBRADA' /** O jogador saiu do clube. */ | 'CANCELADA';

export interface PlayerPromise {
  id: string;
  playerId: string;
  playerNick: string;
  kind: PlayerPromiseKind;
  madeAbsWeek: number;
  weeks: number;
  /** Última semana que ainda conta. */
  deadlineAbsWeek: number;
  /** Semanas como titular, sessões individuais, salário em mil ou 1 pela vaga no Major. */
  target: number;
  progress: number;
  /** O jogador já lembrou que o prazo está no fim. */
  reminded?: boolean;
  /** Semanas já avaliadas. */
  evaluatedWeeks: number;
  /** Vaga de Major que já existia quando a promessa foi feita. */
  baselineSpot: string | null;
  status: PlayerPromiseStatus;
  closedAbsWeek: number | null;
  /** História que cobra esta promessa: quem fecha a conta é ela. */
  arcId?: string;
  /** FOLGA: os treinos que viraram descanso para cumprir. Voltam à agenda no fim. */
  swapped?: { day: number; block: TrainingBlock }[];
}

/** O que mexeu na relação de um jogador com o técnico. */
export type BondWhy = 'BANCO' | 'TITULAR' | 'CUMPRIU' | 'QUEBROU' | 'AMIGO' | 'FICOU' | 'CONVERSA' | 'CELULAR' | 'FUNCAO';
export interface BondNote {
  code: BondWhy;
  by: number;
  absWeek: number;
  /** O tipo da promessa, a história da conversa ou o nick de quem foi enganado. */
  about?: string;
}

/** Quem já jogou com o técnico e saiu, ou ficou num clube que ele deixou. */
export interface FormerPlayer {
  nick: string;
  /** O clube em que os dois trabalharam. */
  clubName: string;
  /** Relação no dia em que se separaram, e o que a conversa de depois mexeu. */
  bond: number;
  absWeek: number;
}

export interface PairChemistry {
  aId: string;
  bId: string;
  /** 0..100. 50 é neutro. */
  affinity: number;
  /** Encaixe das funções, 0,6..1,4. */
  synergy: number;
  label: string;
  /** Pontos percentuais. Podem ser negativos. */
  tradeKillBonus: number;
  flashAssistBonus: number;
}

export interface SocialGroup {
  id: string;
  label: string;
  memberIds: string[];
  /** Afinidade média do grupo. */
  affinity: number;
}

export interface LockerRoomMember {
  playerId: string;
  nick: string;
  rank: SquadRank;
  /** 0..100. */
  influence: number;
  tenureWeeks: number;
  nativeLanguage: LanguageCode;
  /** 100 para quem já fala o idioma do time. */
  languageAdaptation: number;
  morale: number;
  groupId: string | null;
}

export interface LockerRoomSnapshot {
  teamLanguage: LanguageCode;
  members: LockerRoomMember[];
  leaders: string[];
  groups: SocialGroup[];
  /** As dez duplas titulares, da mais para a menos entrosada. */
  pairs: PairChemistry[];
  tradeKillBonus: number;
  flashAssistBonus: number;
  /** 0..100: comunicação dos titulares, já com o idioma. */
  communication: number;
  /** 0..100. */
  cohesion: number;
  mood: 'UNIDO' | 'ESTAVEL' | 'DIVIDIDO' | 'EM_CRISE';
  promises: PlayerPromise[];
}

// ─── 3. Livro de táticas ─────────────────────────────────────────────────────

export type PistolProtocol = 'EXECUCAO_RAPIDA' | 'DEFAULT_ESPACADO' | 'STACK_SURPRESA';
export type AntiEcoProtocol = 'DISTANCIA' | 'AGRESSIVO' | 'UTILITARIA_PESADA';

/** O que o técnico mexeu numa jogada: quem joga em cada posição e o lugar em que ela espera. */
export interface PlayMoves { who?: Partial<Record<PlayerRole, string>>; spots?: Partial<Record<PlayerRole, string>> }
/** Rounds em que a jogada saiu e quantos o time ganhou: na carreira inteira e no último jogo em que ela apareceu. */
export interface PlayTally { total: number; won: number; last: { total: number; won: number; asked?: number; out?: number; late?: number } }

export interface MapPlaybook {
  mapId: MapId;
  /** As jogadas que o time leva para o mapa, por lado. */
  plays: Record<Side, string[]>;
  /** Domínio de cada jogada do mapa, 0..100, no livro ou fora dele. */
  mastery: Record<string, number>;
  /** Só as jogadas em que o técnico mexeu. */
  moves?: Record<string, PlayMoves>;
  /** Vezes que os rivais viram cada jogada há pouco. Cai com as semanas. */
  seen?: Record<string, number>;
  tally?: Record<string, PlayTally>;
  /** Âncora de cada bomb. null = sem dono. */
  ctAnchors: { A: string | null; B: string | null };
  pistol: Record<Side, PistolProtocol>;
  antiEco: AntiEcoProtocol;
  /** 0..100: a média do domínio das jogadas do livro. 50 é neutro na partida. */
  familiarity: number;
}
export type MapPlaybookChange = Partial<Pick<MapPlaybook, 'ctAnchors' | 'pistol' | 'antiEco'>>;

/** O livro de antes das jogadas: um esquema por lado e uma familiaridade só. */
export interface OldPlaybook extends Pick<MapPlaybook, 'mapId' | 'ctAnchors' | 'pistol' | 'antiEco' | 'familiarity'> {
  ctSetup: '2-1-2' | '1-3-1' | 'AGGRESSIVE_INFO' | 'RETAKE_HEAVY';
  trSetup: 'DEFAULT_CONTROL' | 'FAST_EXEC' | 'SPLIT_MID' | 'LURK_PRESSURE';
}

export interface AntiStratPlan {
  id: string;
  opponentId: string;
  opponentName: string;
  mapId: MapId;
  /** Lado em que o plano rende mais. */
  side: Side;
  zone: MapZone;
  label: string;
  description: string;
  /** O que o rival faz bem. */
  strengths: string[];
  /** O que dá para explorar. */
  tendencies: string[];
  preparedAbsWeek: number;
  status: 'ATIVO' | 'CONSUMIDO' | 'EXPIRADO';
}

// ─── 4. Comissão, agenda e condição ──────────────────────────────────────────

/** 0..100. */
export interface StaffAttributes {
  tatica: number;
  analise: number;
  psicologia: number;
  scouting: number;
  /** Só em save antigo: não muda nada, então não aparece nem entra no preço. */
  disciplina?: number;
}

export interface StaffCandidate {
  id: string;
  name: string;
  role: StaffRole;
  /** 1..5. */
  level: number;
  attributes: StaffAttributes;
  salaryK: number;
  signingFeeK: number;
}

export interface StaffMarket { refreshedAbsWeek: number; candidates: StaffCandidate[] }

export type TrainingBlockKind = 'SCRIM' | 'UTILITARIO' | 'DEMO_REVIEW' | 'AIM_DM' | 'BOOTCAMP' | 'RETAKE' | 'DESCANSO' | 'MEDIA_DAY';

export interface TrainingBlock {
  kind: TrainingBlockKind;
  /** SCRIM e UTILITARIO. Sem ele, vale o mapa selecionado. */
  mapId?: MapId;
  /** SCRIM: clube real do circuito. */
  opponentId?: string;
  /** AIM_DM e UTILITARIO: atenção individual para um jogador. */
  playerId?: string;
  /** UTILITARIO: a jogada do mapa que o dia ensaia. Sem ela, a menos dominada do livro. */
  playId?: string;
  /** UTILITARIO: a chamada do meio do round que o dia ensaia, no lugar da jogada. */
  callId?: string;
  /** SCRIM combinada no grupo: o que se treina, e como. */
  scrim?: ScrimSetup;
}
export type WeekBlocks = [TrainingBlock, TrainingBlock, TrainingBlock, TrainingBlock, TrainingBlock];

export interface WeeklySchedule {
  /** Segunda a sexta. */
  blocks: WeekBlocks;
  /** false até o treinador montar a agenda: enquanto isso ela não roda sozinha. */
  active: boolean;
  lastRunAbsWeek: number | null;
  /** O treino que saiu numa resposta de um dia só: volta na segunda. */
  back?: { day: number; block: TrainingBlock }[];
}

export interface ScrimResult {
  id: string;
  absWeek: number;
  opponentId: string;
  opponentName: string;
  mapId: MapId;
  roundsUser: number;
  roundsOpponent: number;
  /** O TAB e o que ficou. Só os mais recentes guardam. */
  report?: ScrimReport;
}

/** O que não cabe em RealPlayer: fadiga continua lá. */
export interface StoredCondition { burnoutRisk: number; jetlag: number }
export interface PlayerCondition extends StoredCondition {
  playerId: string;
  fatigue: number;
  status: 'OK' | 'ATENCAO' | 'BURNOUT';
  /** Pontos tirados de cada atributo enquanto durar. */
  aimPenalty: number;
  consistencyPenalty: number;
  reflexPenalty: number;
}

// ─── 5. Mercado ──────────────────────────────────────────────────────────────

export interface PlayerTrial {
  id: string;
  playerId: string;
  playerNick: string;
  /** 'free-agent' ou o clube dono. O jogador continua registrado lá. */
  fromClubId: string;
  startedAbsWeek: number;
  weeksLeft: number;
  status: 'EM_TESTE' | 'CONCLUIDO';
}

/** O prospecto continua em state.academy: aqui fica só onde ele está jogando. */
export interface AcademyLoan {
  id: string;
  prospectId: string;
  prospectNick: string;
  clubId: string;
  clubName: string;
  weeksTotal: number;
  weeksLeft: number;
  startOverall: number;
  /** Taxa recebida. Volta em parte se ele for chamado antes. */
  feeK?: number;
}

/** O lado do jogo que um plano de evolução trabalha. */
export type GrowTopic = 'MIRA' | 'UTILITARIA' | 'CLUTCH' | 'LIDERANCA';
/** Plano de evolução de um jogador do elenco. `done` e `weeks` em semanas de trabalho. */
export interface GrowPlan { playerId: string; topic: GrowTopic; weeks: number; done: number; startedAbsWeek: number }
/** Treino para jogar em outra função. Prazo, queda e risco ficam como foram ditos no começo. */
export interface RolePlan {
  playerId: string;
  from: PlayerRole;
  to: PlayerRole;
  weeks: number;
  done: number;
  /** Pontos de força a menos em campo no começo. */
  dip: number;
  /** Chance de não dar certo, em %. */
  risk: number;
  startedAbsWeek: number;
}
/** Um treino de função que chegou ao fim. ok: a função mudou. */
export interface RoleMove { playerId: string; from: PlayerRole; to: PlayerRole; absWeek: number; ok: boolean }

/** Trabalho individual com um prospecto, um por vez. */
export interface AcademyFocus {
  prospectId: string;
  /** Overall na largada e quantos pontos o trabalho rende até o fim. */
  from: number;
  gain: number;
  costK: number;
  weeksLeft: number;
  startedAbsWeek: number;
}

export interface ContractClauses {
  /** Pago uma vez por Major disputado. */
  majorBonusK: number;
  /** 0..30: parte da premiação de cada partida. */
  prizeSharePct: number;
  /** Multa fixa: um rival que pague leva o jogador. 0 = sem cláusula. */
  releaseClauseK: number;
  /** 0..50: desconto no salário enquanto estiver no banco. */
  benchSalaryCutPct: number;
}

export interface ContractOffer {
  salaryK: number;
  months: number;
  clauses?: Partial<ContractClauses>;
}

export interface BiddingRival {
  clubId: string;
  clubName: string;
  bidK: number;
  /** Até onde a org vai. Não mostre na tela. */
  maxK: number;
  active: boolean;
}

export interface TransferBiddingWar {
  id: string;
  playerId: string;
  playerNick: string;
  sellerClubId: string;
  sellerName: string;
  askK: number;
  userBidK: number;
  clauses: ContractClauses;
  rivals: BiddingRival[];
  round: number;
  deadlineAbsWeek: number;
  status: 'ABERTA' | 'VENCIDA' | 'PERDIDA' | 'DESISTIU';
  /** Mais recente primeiro. */
  log: string[];
}

export type BiddingResponse =
  | { action: 'COBRIR'; bidK: number }
  | { action: 'MELHORAR_CLAUSULAS'; clauses: Partial<ContractClauses> }
  | { action: 'DESISTIR' };

/** Por que o negócio entre dois clubes existe. */
export type MoveReason = 'REFORCO' | 'CRISE' | 'FIM_CONTRATO' | 'SEM_ESPACO' | 'DEGRAU' | 'LIVRE' | 'APOSTA' | 'FORA_DOS_PLANOS';

/** O que um clube já avisou sobre alguém do elenco dele, e desde quando (AAAA-MM-DD). */
export interface ShelfNote { clubId: string; since: string; reason: BenchReason }

/** Por que um negócio dos outros parou no meio: o preço pesou no caixa, o vendedor não tem quem pôr no lugar, ele não quis descer, ou não quis quem iria na troca. */
export type ColdCause = 'CAIXA' | 'SUBSTITUTO' | 'FICA' | 'INVERSO';

/** Negócio dos outros: nasce rumor, no meio do caminho anda ou esfria, e vira fato na semana marcada se ninguém atravessar. */
export interface MarketMove {
  id: string;
  playerId: string;
  playerNick: string;
  /** 'free-agent' para quem está livre. */
  fromClubId: string;
  fromName: string;
  toClubId: string;
  toName: string;
  priceK: number;
  /** Titular do comprador que perde a vaga. */
  outId: string;
  outNick: string;
  /** Ele vai junto, no caminho inverso. */
  back: boolean;
  reason: MoveReason;
  openedAbsWeek: number;
  dueAbsWeek: number;
  /** NOSSO: o jogador assinou com o clube do usuário antes. */
  status: 'RUMOR' | 'FECHADO' | 'MELOU' | 'NOSSO';
  /** Os dois lados se acertaram: falta só a data. */
  firm?: true;
  /** Por que não saiu, quando esfriou antes da data. */
  cold?: ColdCause;
  /** Quantos capítulos o portal já contou. Sem isto, a imprensa não acompanha o negócio. */
  told?: number;
  /** Corre só nas curtas da semana: nenhum dos clubes é dos que a capa acompanha. */
  quiet?: true;
}

// ─── 6. Mesa de negociação ───────────────────────────────────────────────────

export type TableKind = 'COMPRA' | 'EMPRESTIMO' | 'LIVRE' | 'RENOVACAO' | 'VENDA';
/** Primeiro o clube, depois o jogador com o agente. */
export type TableStage = 'CLUBE' | 'JOGADOR';
/** Quem está do outro lado. O do clube sai do caixa, do ranking e da casa do jogador; o do jogador é o jeito da pessoa. */
export type DealTemper = 'DURO' | 'APRESSADO' | 'LEAL' | 'AMBICIOSO' | 'GANANCIOSO';
/** 0 ofensa, 1 frio, 2 morno, 3 quase, 4 fechado. */
export type TableHeat = 0 | 1 | 2 | 3 | 4;

/** O que um clube paga ao outro. */
export interface ClubTerms {
  cashK: number;
  /** Em três parcelas mensais. */
  laterK: number;
  swapId: string | null;
  /** Só se o clube do usuário for ao próximo Major. */
  goalBonusK: number;
  /** Parte de uma venda futura. */
  sellOnPct: number;
}
/** O que o clube oferece ao jogador. */
export interface PlayerTerms {
  salaryK: number;
  /** Luvas, pagas na assinatura. */
  signingK: number;
  months: number;
  /** 0 = sem multa. */
  releaseClauseK: number;
  promise: PlayerPromiseKind | null;
}
export type TableLever = keyof ClubTerms | keyof PlayerTerms;

export type TableCode =
  // Nossas jogadas.
  | 'OFERTA' | 'ACEITE' | 'BLEFE' | 'PRESSAO' | 'SAIDA'
  // Respostas do clube.
  | 'ACEITOU' | 'OFENSA' | 'QUASE' | 'PRECO' | 'QUER_A_VISTA' | 'QUER_JOGADOR' | 'QUER_REVENDA' | 'SEM_REPOSICAO' | 'RIVAL_NA_MESA'
  // Respostas do jogador.
  | 'QUER_SALARIO' | 'QUER_VAGA' | 'QUER_LUVAS' | 'QUER_PRAZO' | 'SALARIO_BAIXO'
  // A notícia chegou aos dois lados, e o preço subiu.
  | 'VAZOU'
  // Jogadas de risco e fim de conversa.
  | 'BLEFE_COLOU' | 'BLEFE_PEGO' | 'PRESSAO_FALHOU' | 'SEM_PACIENCIA' | 'LIGOU_DE_VOLTA' | 'RIVAL_LEVOU' | 'ESFRIOU';

export interface TableTurn {
  by: 'NOS' | 'ELES';
  stage: TableStage;
  /** Dia absoluto. */
  at: number;
  code: TableCode;
  club?: ClubTerms;
  player?: PlayerTerms;
  heat?: TableHeat;
  /** Nomes e valores que a fala cita. */
  data?: Record<string, string | number>;
}

/** O que a conversa provoca quando sai na imprensa: outro clube entra na disputa, o pedido sobe ou o titular da vaga pergunta como fica. */
export type LeakEffect = 'RIVAL' | 'PRECO' | 'VESTIARIO';

export interface NegotiationTable {
  id: string;
  kind: TableKind;
  stage: TableStage;
  playerId: string;
  playerNick: string;
  /** O outro clube: dono, ou comprador na venda. 'free-agent' para quem está livre. */
  clubId: string;
  clubName: string;
  temper: DealTemper;
  /** Propostas que eles ainda aceitam ouvir. */
  patience: number;
  /** Propostas já respondidas nesta fase. */
  round: number;
  /** O menor pacote que aceitam; na venda, o maior que pagam. Nunca mostre na tela. */
  limitK: number;
  /** O que pedem agora, na mesma conta. null até a primeira resposta. */
  askK: number | null;
  /** O maior pacote nosso que eles já recusaram nesta fase. */
  refusedK: number;
  /** Última proposta nossa e a contraproposta deles, de onde sai a rodada seguinte. */
  club: ClubTerms;
  player: PlayerTerms;
  counter: ClubTerms | PlayerTerms | null;
  used: ('BLEFE' | 'PRESSAO')[];
  turns: TableTurn[];
  openedDay: number;
  /** Último dia da conversa. */
  dueDay: number;
  /** ACORDO: falta assinar. LIGAM: saímos, mas eles voltam. */
  status: 'ABERTA' | 'ACORDO' | 'ASSINADA' | 'ROMPIDA' | 'SAIMOS' | 'LIGAM' | 'PERDIDA' | 'ESFRIOU';
  callbackDay?: number;
  /** Negócio de outro clube pelo mesmo jogador. */
  rivalMoveId?: string;
  /** O dia em que a conversa saiu na imprensa e o que isso provocou. */
  leak?: { day: number; effect: LeakEffect };
  /** Proposta recebida que virou mesa. */
  decisionId?: string;
  /** Dia em que a conversa parou por causa de um campeonato. O prazo volta a correr quando ela voltar. */
  heldSince?: number;
}

/** A mesa do clube fechada por um campeonato. */
export interface ClosedDesk { closedDay: number; name: string }
/** Nome marcado com a mesa fechada. `toldDay` é o dia em que a carta com ele saiu. */
export interface QueuedTalk { playerId: string; toldDay?: number }
/** A carta do dia em que a mesa abre, em ids de jogador: quem estava marcado, as conversas que esperaram e os contratos que venceriam no torneio. */
export interface DeskLetter {
  /** Campeonato que fechou a nossa mesa. null quando só o clube dele estava em campo. */
  event: string | null;
  talks: string[];
  tables: string[];
  contracts: string[];
}

export type MemoryCode = 'FECHOU' | 'PAGOU_PEDIDO' | 'OFENDEU' | 'BLEFOU' | 'SAIU' | 'ULTIMATO' | 'DESISTIU' | 'PROMESSA';
/** Como o clube ou o jogador lembra da última conversa. */
export interface DealMemory {
  /** -100..100, esfria com as semanas. */
  score: number;
  code: MemoryCode;
  absWeek: number;
  playerNick: string;
}

/** Promessa que segurou o salário: quebrou, ele sobe para salaryK. */
export interface ContractRider { promiseId: string; salaryK: number }

/** O que ficou combinado na chegada de um jogador do elenco. Quem já estava na casa não tem. */
export interface PlayerTie {
  /** Tudo que custou trazer, em mil. */
  paidK: number;
  absWeek: number;
  /** Séries em que entrou em campo desde então. */
  series?: number;
  sellOn?: { clubId: string; clubName: string; pct: number };
  /** `after` é a campanha de Major que já corria na assinatura: essa não paga. */
  goalBonus?: { clubId: string; amountK: number; after?: string };
  /** Última semana de um empréstimo que já acabou. */
  loanEndAbsWeek?: number;
}

/** Parcelas de um negócio. Negativo quando é o outro clube que paga. `lastK` é a última, que fecha a conta. */
export interface ClubDebt { id: string; playerNick: string; clubId: string; perMonthK: number; lastK?: number; monthsLeft: number }

/** Quem vai ligar por um jogador nosso, e com quanto. */
export interface ComingOffer { playerId: string; buyerId: string; priceK: number }

/** Parte que é nossa numa venda futura de quem saiu. */
export interface SoldShare { playerNick: string; pct: number; absWeek: number }

/** Séries do time com ele em campo, ou antes dele. */
export interface ArrivalSpan { won: number; total: number }
/** A chegada de um jogador, da estreia ao veredito. */
export interface Arrival {
  id: string;
  kind: Exclude<TableKind, 'RENOVACAO' | 'VENDA'>;
  playerId: string;
  playerNick: string;
  fromName: string;
  absWeek: number;
  /** Taxa, parcelas, luvas e troca. */
  costK: number;
  salaryK: number;
  outNick: string | null;
  /** As últimas séries antes da chegada. */
  before: ArrivalSpan;
  since: ArrivalSpan & { ratingSum: number };
  debut?: { opponentName: string; won: boolean; rating: number };
  verdict?: 'VALEU' | 'NORMAL' | 'PESOU';
}

// ─── 7. Imprensa e pressão ───────────────────────────────────────────────────

export type PressTone = 'BLINDAR_ELENCO' | 'COBRAR_DESEMPENHO' | 'TRASH_TALK' | 'HUMILDE_PROFISSIONAL';

export interface PressAnswer {
  tone: PressTone;
  label: string;
  morale: number;
  chemistry: number;
  board: number;
  fans: number;
  /** Quanto a rivalidade com o adversário esquenta. */
  rivalry: number;
  outcome: string;
}

export interface PressConference {
  id: string;
  season: number;
  week: number;
  kind: 'POS_JOGO' | 'PRE_CLASSICO';
  opponentId: string;
  opponentName: string;
  question: string;
  answers: PressAnswer[];
  answeredTone: PressTone | null;
  /** O que a resposta mexeu de fato, já com os limites. Save antigo não tem: vale o que a resposta prometia. */
  moved?: Pick<PressAnswer, 'morale' | 'chemistry' | 'board' | 'fans' | 'rivalry'>;
  /** Provocação que o placar já cobrou. */
  settled?: boolean;
  /** A frase antiga que esta coletiva trouxe de volta, e o que ela custou ou rendeu. */
  recall?: PressRecall;
}

export interface PressRecall {
  label: string;
  season: number;
  week: number;
  /** O placar deu razão a ela. */
  kept: boolean;
  fans: number;
  board: number;
}

export interface ClubRivalry {
  clubId: string;
  /** 0..100. A partir de 45 é clássico. */
  heat: number;
  reason: string;
  lastAbsWeek: number;
  /** A carta "virou clássico" já saiu: esfriar e esquentar de novo não repete a novidade. */
  announced?: boolean;
  /** Quantas vezes o técnico provocou este clube na temporada. */
  taunts?: { season: number; times: number };
}

// ─── A análise do elenco ─────────────────────────────────────────────────────

/** O que a pessoa decidiu de um jogador: fica, vai para a vitrine, ou o clube procura outro para a função. */
export type SquadCall = 'FICA' | 'VENDA' | 'OUTRO';

/** A análise que abre a carreira e que o Elenco deixa refazer. */
export interface FirstDay {
  /** Dia absoluto em que o técnico chegou. Sem ele, o primeiro da carreira. */
  from?: number;
  /** Dia absoluto da última decisão. null enquanto ninguém decidiu. */
  day: number | null;
  /** Pulou a análise ao assumir o clube. */
  skipped?: true;
  /** A resposta de cada um, na última vez. */
  calls: Record<string, SquadCall>;
  /** Os cinco titulares daquele dia. */
  starters: string[];
  /** Quem ouviu "fica", com a palavra ainda valendo. */
  word: string[];
  /** Última semana absoluta em que a palavra e a busca valem. */
  until: number;
  /** Já fechou com os cinco: isso rende uma vez por carreira. */
  closed?: true;
  /** Funções em que o olheiro já trabalhou por causa da análise, até o fim do prazo. */
  scouted: PlayerRole[];
  /** A última palavra quebrada. */
  broke?: { nick: string; sold: boolean };
  /** A imprensa já perguntou. */
  asked?: true;
}

// ─── Estado ──────────────────────────────────────────────────────────────────

// ─── A line inteira ──────────────────────────────────────────────────────────

/** O que se oferece ao clube pelo pacote. As parcelas caem uma por mês. */
export interface LineTerms { cashK: number; laterK: number; swapIds: string[]; /** O assistente deles vem junto. */ coach: boolean }
/** O que acontece com quem já estava no nosso elenco. */
export type SquadFate = 'FICA' | 'VENDE' | 'RESCINDE';
export type LineSeatCode = 'OFERTA' | 'ABERTURA' | 'TOPOU' | 'PEDE' | 'FINAL' | 'NAO_QUER' | 'CANSOU' | 'AMIGO' | 'FORA' | 'SAIU';
export interface LineSeat {
  playerId: string;
  nick: string;
  status: 'FALTA' | 'TOPOU' | 'NAO';
  /** O que oferecemos por último ou, com ele de acordo, o que vale. */
  terms: PlayerTerms | null;
  counter: PlayerTerms | null;
  round: number;
  heat?: TableHeat;
  code: LineSeatCode;
}
export type LineTurnCode = 'OFERTA' | 'CONTRA' | 'ULTIMA' | 'FECHOU' | 'CHAMOU' | 'RIVAL' | 'VAZOU' | 'SUBIU' | 'FIRME';
export interface LineTurn { at: number; by: 'NOS' | 'ELES'; code: LineTurnCode; heat?: TableHeat; terms?: LineTerms; name?: string; valueK?: number }
export type LineStatus = 'ABERTA' | 'ASSINADA' | 'SAIMOS' | 'ESFRIOU' | 'PERDIDA' | 'RIVAL';
/** Conversa por um time inteiro, ou pelo núcleo dele. */
export interface LineDeal {
  id: string;
  /** VENDA: a line é a nossa e quem oferece é o outro clube. */
  side: 'COMPRA' | 'VENDA';
  origin: 'NOSSA' | 'CRISE' | 'RELAMPAGO' | 'DELES';
  clubId: string;
  clubName: string;
  playerIds: string[];
  /** O que cada um pesa no preço do pacote, em mil. */
  parts: Record<string, number>;
  reasons: LineReason[];
  stage: 'CLUBE' | 'JOGADORES';
  status: LineStatus;
  temper: DealTemper;
  /** O menor pacote que o clube aceita. Na venda, o que o comprador paga por cima do time dele. */
  limitK: number;
  askK: number;
  patience: number;
  round: number;
  terms: LineTerms;
  counter: LineTerms | null;
  seats: LineSeat[];
  captainId?: string;
  /** Só fecham juntos. */
  duo?: [string, string];
  fates: Record<string, SquadFate>;
  rival?: { clubId: string; name: string; bidK: number };
  openedDay: number;
  dueDay: number;
  heldSince?: number;
  leaked?: true;
  turns: LineTurn[];
  /** Quantos vieram, depois da assinatura. */
  came?: number;
  closedDay?: number;
}
export type LineReasonCode =
  | 'QUIMICA' | 'CAIXA' | 'FASE_RUIM' | 'FASE_BOA' | 'CONTRATOS' | 'TOPO' | 'RIVALIDADE' | 'ORCAMENTO' | 'REMONTAR' | 'JANELA' | 'MEMORIA_BOA' | 'MEMORIA_RUIM' | 'CRISE' | 'RELAMPAGO';
export interface LineReason { code: LineReasonCode; pct: number }

export interface FmDepthState {
  /** Só quem foi observado. Os outros têm o conhecimento de base: leia com getPlayerKnowledge. */
  knowledge: Record<string, number>;
  scouts: ScoutAssignment[];

  /** Semana absoluta em que cada um chegou. Pode ser negativa para quem já estava no clube. */
  joinedAbsWeek: Record<string, number>;
  languageAdaptation: Record<string, number>;
  /** Chave de pairKey(a, b). */
  pairAffinity: Record<string, number>;
  /** Extrato da química e atividades fora do jogo. Save antigo ganha na primeira virada de semana. */
  chem?: ChemState;
  /** Mais recente primeiro. */
  promises: PlayerPromise[];

  playbooks: Partial<Record<MapId, MapPlaybook>>;
  /** Jogadas que o técnico desenhou. Save antigo não tem: ler com ownPlays.ts. */
  ownPlays?: Play[];
  /** Ids que saíram de circulação, da mais recente à mais antiga. */
  droppedPlays?: string[];
  /** Domínio de cada chamada do meio do round, de 0 a 100. Só as que já mudaram: leia com callLevel. */
  callDrills?: Record<string, number>;
  /** Mais recente primeiro; no máximo um ATIVO. */
  antiStratPlans: AntiStratPlan[];

  staffMarket: StaffMarket;
  schedule: WeeklySchedule;
  scrims: ScrimResult[];
  /** Grupos de treino. Nasce na primeira semana que os usa. */
  scrimRoom?: ScrimRoom;
  condition: Record<string, StoredCondition>;
  /** Fuso em que o time está, em horas de UTC. */
  timezone: number;

  trials: PlayerTrial[];
  academyLoans: AcademyLoan[];
  academyFocus?: AcademyFocus;
  growPlans?: GrowPlan[];
  /** Treinos de função em curso. Save antigo não tem. */
  rolePlans?: RolePlan[];
  /** Os que terminaram, do mais recente ao mais antigo. */
  roleMoves?: RoleMove[];
  clauses: Record<string, ContractClauses>;
  biddingWars: TransferBiddingWar[];
  /** Negócios entre os outros clubes, mais recente primeiro. */
  moves: MarketMove[];
  /** Mais recente primeiro. */
  tables: NegotiationTable[];
  /** Por clube ou jogador. */
  dealMemory: Record<string, DealMemory>;
  /** Por jogador do elenco. */
  ties: Record<string, PlayerTie>;
  riders: Record<string, ContractRider>;
  debts: ClubDebt[];
  soldShares: Record<string, SoldShare>;
  /** Mais recente primeiro. */
  arrivals: Arrival[];
  /** Propostas combinadas numa conversa, à espera de o mercado abrir. */
  comingOffers: ComingOffer[];
  /** Jogadores na vitrine e a semana em que entraram nela. */
  listed: Record<string, number>;
  /** Presente enquanto a mesa está fechada. */
  desk?: ClosedDesk;
  /** Com quem falar quando a mesa abrir. */
  deskQueue: QueuedTalk[];
  /** Contrato que venceria com a mesa fechada e a última semana em que ele espera. */
  heldContracts: Record<string, number>;
  /** Quem os clubes já tinham deixado de lado quando a carreira começou. */
  shelf: Record<string, ShelfNote>;
  /** Último Major cujo bônus já foi pago. */
  paidMajorKey: string | null;
  /** Ausente em save que ainda não passou pela análise do elenco. */
  firstDay?: FirstDay;
  /** A história das primeiras semanas (../start). Só em carreira nascida depois dela. */
  start?: StartStory;
  /** Mais recente primeiro. Ausente em quem nunca conversou por uma line inteira. */
  lineDeals?: LineDeal[];

  /** Mais recente primeiro. */
  press: PressConference[];
  clubRivalries: Record<string, ClubRivalry>;

  // Histórias do elenco (../story).
  /** Relação de cada jogador com o técnico, 0..100. Só quem já mudou: ler com bondOf. */
  bonds: Record<string, number>;
  /** Por que cada relação está assim, do mais novo ao mais velho. Save antigo não tem. */
  bondLog?: Record<string, BondNote[]>;
  /** Por jogador. Save antigo não tem: ler com formerOf. */
  former?: Record<string, FormerPlayer>;
  effects: StoryEffect[];
  /** Mais recente primeiro. */
  arcs: StoryArc[];
  /** Mais recente primeiro. */
  said: SaidLine[];
  /** Rating de cada jogador do elenco nos últimos mapas, do mais novo ao mais velho. */
  ratings: Record<string, [absWeek: number, rating: number][]>;
}

