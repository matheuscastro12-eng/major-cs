// Contrato da carreira FM. Sem cartas, packs ou raridades: isso é do Ultimate Team.
import type { AcademyWorld } from './academy/types.ts';
import type { BenchedPlayer } from '../../data/marketNow.ts';
import type { AcademyProspect, RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import type { BrazilMilestone, CalendarState, FormatId, MajorStage, Tournament, VenueThemeId } from '../../data/tournaments.ts';
import type { FormResult, LiveMatchState, MapId, MatchOdds, MatchTopic, NewsItem, PlayerRole, PlayRow, PrepCard, RoundEndReason, Side, TeamStyle, TopicTallies, TopicTally, UpsetPath, VetoState, ViceKind, WeaponId } from '../../types.ts';
import type { HltvInterviewTopic, HltvPortal, HltvStatLine } from '../hltv/hltvEngine.ts';
import type { ImmersionState } from '../immersion/immersion.ts';
import type { PlanFacts } from '../planRead.ts';
import type { BaseCity, ClubBase } from './base/rules.ts';
import type { BlockGain } from './depth/blockGains.ts';
import type { DeskLetter, FmDepthState, PlayerPromiseKind, StaffAttributes, TrainingBlock, TrainingBlockKind, WeekBlocks } from './depth/types.ts';
import type { StoryLetter } from './story/types.ts';

export type { AcademyProspect, MajorStage };
export type * from './depth/types.ts';
export type * from './story/types.ts';
export type CareerMode = 'GLOBAL' | 'BRASIL_MAJOR';

// ─── Comissão e base ─────────────────────────────────────────────────────────

export type StaffRole = 'ASSISTENTE_TATICO' | 'ANALISTA_DEMO' | 'PSICOLOGO' | 'OLHEIRO_CHEFE';

export interface StaffMember {
  role: StaffRole;
  name: string;
  /** 1..5. Quem não foi contratado não aparece na lista. */
  level: number;
  salaryK: number;
  /** Contratado no mercado de comissão. Sem eles, valem os de getStaffAttributes. */
  attributes?: StaffAttributes;
}

export interface ScoutingMission {
  id: string;
  region: RegionId;
  weeksLeft: number;
  costK: number;
  /** Semana em que o técnico pediu para seguirem na região: voltam com um nome a mais, os de maior teto primeiro. */
  again?: number;
}

/** Ordem que o técnico dá respondendo uma carta da base. */
export type ScoutOrder =
  | { do: 'FOCUS' | 'PROMOTE'; prospectId: string }
  | { do: 'WATCH'; region: RegionId }
  | { do: 'KEEP' }
  | AcademyOrder;
/** Resposta de uma carta do academy: o id é o da proposta ou, em PLAY e WAIT, o do garoto. */
export interface AcademyOrder { do: 'ACADEMY'; act: 'ACCEPT' | 'REFUSE' | 'PLAY' | 'WAIT'; id: string }

// ─── Mercado ─────────────────────────────────────────────────────────────────

export type TransferOfferType = 'COMPRA' | 'TROCA' | 'EMPRESTIMO';

export interface TransferOffer {
  type: TransferOfferType;
  cashK: number;
  /** Obrigatório em TROCA. */
  swapPlayerId?: string;
}

export interface TransferNegotiation {
  id: string;
  season: number;
  week: number;
  kind: TransferOfferType | 'RENOVACAO' | 'AGENTE_LIVRE';
  playerId: string;
  playerNick: string;
  clubId: string;
  clubName: string;
  status: 'ACEITA' | 'CONTRAPROPOSTA' | 'RECUSADA';
  /** Dinheiro da proposta, ou salário mensal em renovação e agente livre. */
  offeredK: number;
  /** O que o outro lado pede. null quando não há conversa. */
  counterK: number | null;
  message: string;
}

// ─── Finanças ────────────────────────────────────────────────────────────────

export type FmLedgerCategory =
  | 'PATROCINIO' | 'PREMIACAO' | 'STICKERS' | 'FOLHA' | 'COMISSAO' | 'TRANSFERENCIA' | 'BOOTCAMP' | 'OLHEIRO'
  /** Bônus de meta de patrocinador. */
  | 'META'
  /** Loja e bilheteria. */
  | 'TORCIDA'
  /** Mudança e conta da sede fora do país de origem. */
  | 'SEDE';

export interface FmLedgerEntry {
  id: string;
  season: number;
  week: number;
  label: string;
  /** Positivo = entrada, negativo = saída. */
  amountK: number;
  category: FmLedgerCategory;
}

export interface FmFinanceState {
  /** Espelha userClub.balanceK. */
  balanceK: number;
  monthlyPayrollK: number;
  monthlyStaffK: number;
  monthlySponsorK: number;
  prizeMoneyK: number;
  stickerMoneyK: number;
  /** Mais recente primeiro. */
  ledger: FmLedgerEntry[];
}

export interface MajorStickerReport {
  stage: MajorStage;
  /** Receita acumulada para quem chega até a fase. */
  amountK: number;
  /** Estimativas para a tela; a receita não depende delas. */
  capsulesSold: number;
  playerShareK: number;
}

export interface MajorStickerState {
  totalK: number;
  /** Mais recente primeiro. */
  history: { season: number; majorName: string; stage: MajorStage; paidK: number }[];
}

export interface BoardStatus {
  /** 0..100. */
  confidence: number;
  expectation: string;
  mood: 'ENCANTADA' | 'SATISFEITA' | 'ATENTA' | 'IMPACIENTE';
}

export type DismissalRisk = 'SEGURO' | 'ATENCAO' | 'PRESSAO' | 'ULTIMATO';
export type SponsorGoalKind = 'TOP_VRS' | 'VITORIAS_LAN' | 'VITORIAS' | 'RATING_MEDIO'
  /** Só nascem do que o técnico prometeu ao conselho ou ao grupo. */
  | 'TITULOS' | 'JOVENS'
  /** Fechar os cinco titulares no prazo. Só de quem começou sem time. */
  | 'LINHA';

export interface SponsorGoal {
  id: string;
  season: number;
  sponsor: string;
  kind: SponsorGoalKind;
  /** Pronto para exibir. */
  label: string;
  target: number;
  /** Posição atual em TOP_VRS, vitórias somadas ou média de rating. */
  progress: number;
  /** Partidas que já entraram na conta. */
  samples: number;
  deadlineAbsWeek: number;
  rewardK: number;
  confidenceReward: number;
  confidencePenalty: number;
  status: 'ATIVA' | 'CUMPRIDA' | 'FALHOU';
  /** História que criou a meta e cobra o resultado. */
  arcId?: string;
  /** JOVENS: titulares de até 21 anos que a série precisa ter. */
  young?: number;
  /** Dinheiro que o conselho adiantou em troca desta meta, e a semana do pedido. Sem a meta, ele volta. */
  advance?: { k: number; abs: number };
}

export interface Ultimatum {
  startedAbsWeek: number;
  deadlineAbsWeek: number;
  winsNeeded: number;
  wins: number;
  /** Vale o cargo. Prazo de save antigo não prometia isso, e só o seguinte vale. */
  job?: true;
  /** Já foi esticado uma vez por falta de jogos. */
  extended?: true;
}

/** A demissão, enquanto o técnico não assina com outro clube. O save fica na segunda-feira em que ela saiu. */
export interface FmFiring {
  /** Séries do prazo que venceu. */
  wins: number;
  needed: number;
  series: number;
}
/** Uma passagem por um clube, do primeiro ao último dia. */
export interface FmStint {
  clubId: string;
  name: string;
  /** Semanas absolutas. */
  from: number;
  to: number;
  fromRank: number;
  toRank: number;
  wins: number;
  series: number;
  /** Nomes dos campeonatos vencidos. */
  titles: string[];
}

export interface BoardroomState {
  /** Mais recente primeiro. */
  goals: SponsorGoal[];
  /** Vitórias exigidas até o prazo. Enquanto existe, o mercado fica fechado. */
  ultimatum: Ultimatum | null;
  startRank: number;
  startAbsWeek: number;
  /** Onde a diretoria quer estar depois de uma temporada. */
  expectedRank: number;
  /** O que mexeu na confiança fora das partidas. Mais recente primeiro; save antigo não tem. */
  notes?: BoardNote[];
  /** Semanas seguidas com o pedido do ano cumprido. */
  inside?: number;
  /** O pedido do ano que veio antes da hora: o texto dele e a semana. O de agora, mais alto, só acrescenta. */
  met?: { ask: string; abs: number };
}

/** Como o pedido da diretoria fecha o ano. CORRE: ainda tem uma temporada pela frente. */
export type YearVerdict = 'CUMPRIU' | 'EM_PARTE' | 'NAO' | 'CORRE';

/** O que pesou na avaliação do mês. */
export type BoardWeight = 'POSICAO' | 'VITORIAS' | 'CAIXA';

/** Uma linha da conta da confiança: a avaliação do mês, o corte do Major, o mês fechado no vermelho, a meta de patrocínio, o que se disse pelo celular e o pedido do ano. */
export interface BoardNote {
  kind: 'MES' | 'VAGA' | 'CORTE' | 'VERMELHO' | 'CEDO' | 'META' | 'META_NAO' | 'CELULAR' | 'LINE' | Exclude<YearVerdict, 'CORRE'>;
  abs: number;
  /** Quanto a confiança andou de verdade: no teto e no chão ela anda menos do que a conta manda. */
  delta: number;
  rank: number;
  /** MES: a posição esperada para a data. CORTE: a do começo do ano. */
  against: number;
  wins: number;
  series: number;
  balanceK: number;
  /** Só na meta de patrocínio: quem pediu e o quê. */
  goal?: { sponsor: string; label: string };
  /** Só na avaliação que mudou alguma coisa. */
  weighed?: BoardWeight;
}

/** O ano que acabou e o que a diretoria pede para o próximo. Taças e Major a tela lê do histórico. */
export interface FmSeasonReview {
  season: number;
  fromRank: number;
  toRank: number;
  askedRank: number;
  nextRank: number;
  wins: number;
  series: number;
  prizeK: number;
  stickersK: number;
  /** Patrocínio por mês, antes e depois da renovação do ano. */
  sponsorK: [number, number];
  /** O pedido por escrito e como ele fechou. Balanço de save antigo só tem a posição. */
  ask?: string;
  verdict?: YearVerdict;
  /** Confiança antes e depois da virada. */
  trust?: [number, number];
  /** O pedido veio antes da hora: o maior, que entrou no lugar, e se ele também saiu. */
  early?: { ask: string; done: boolean };
  /** Do elenco que virou o ano: quem subiu de overall durante ele, e quem a idade derrubou na virada. */
  levels?: { up: FmLevelChange[]; down: FmLevelChange[] };
}
export interface FmLevelChange { playerId: string; nick: string; from: number; to: number }

// ─── Preparação ──────────────────────────────────────────────────────────────

export type FmTrainingFocus = 'MAPA' | 'UTILITARIO' | 'RETAKE' | 'MIRA' | 'ANTI_ECO' | 'DESCANSO';

export interface WeeklyPlan {
  focus: FmTrainingFocus;
  targetMapId: MapId | null;
  /** Semana absoluta do último treino. Há uma sessão por semana. */
  lastTrainedAbsWeek: number | null;
  /** 0..100: quanto o time rende em cada situação. Entra na força da partida. */
  proficiency: { utility: number; retake: number; antiEco: number };
}

export type MapZone = 'A' | 'MID' | 'B';

export interface HeatmapPoint {
  rx: number;
  ry: number;
  /** 0..1. */
  weight: number;
  side: Side;
  zone: MapZone;
}

export interface AntiStratOption {
  id: string;
  label: string;
  description: string;
  zone: MapZone;
  /** Pontos por round, na média do mapa inteiro. No momento certo ela vale mais: é a ficha que diz quanto. */
  bonusPct: number;
}

export interface OpponentHeatmap {
  opponentId: string;
  mapId: MapId;
  points: HeatmapPoint[];
  /** Percentuais que somam 100. */
  attackRates: Record<MapZone, number>;
  defenseRates: Record<MapZone, number>;
  /** Chance de forçar compra depois de perder o pistol. */
  forceBuyPct: number;
  /** Chance de stack ou rush em eco. */
  ecoRushPct: number;
  /** 0..100: quanto dá para confiar nos números. */
  confidencePct: number;
  options: AntiStratOption[];
}

export interface DemoReviewState extends OpponentHeatmap {
  selectedAntiStratId: string | null;
}

export interface EuropeBootcampState {
  activeWeeks: number;
  totalCompleted: number;
  cooldownWeeks: number;
  costK: number;
}

export type { ViceKind } from '../../types.ts';

export interface HiddenVice {
  id: string;
  clubId: string;
  kind: ViceKind;
  /** null = vale em qualquer mapa. */
  mapId: MapId | null;
  title: string;
  /** O que a demo mostra. */
  tell: string;
  counterLabel: string;
  counterPlan: string;
  /** Pontos por round na média do mapa, antes do analista. */
  bonusPct: number;
}

/** Só os ids: os vícios são recalculados do clube e da temporada. */
export interface DemoRoomState {
  revealed: string[];
  /** Vícios do próprio time já corrigidos. */
  corrected: string[];
  /** Contra-tática ensaiada para a partida da semana. */
  activeCounterId: string | null;
  sessionsAbsWeek: number;
  sessionsUsed: number;
}

export type MetaWeapon = Exclude<WeaponId, 'USP-S' | 'Glock-18'>;

export interface MetaPatch {
  id: string;
  version: string;
  season: number;
  week: number;
  title: string;
  notes: string[];
  /** Nota de cada arma, 0..100. */
  weapons: Record<MetaWeapon, number>;
  /** O que este patch mexeu. */
  weaponDeltas: Partial<Record<MetaWeapon, number>>;
  /** Pontos de força por função. Vale para todos os times. */
  roles: Partial<Record<PlayerRole, number>>;
  /** Peso extra de cada fundamento treinado. 0 = normal. */
  tactics: { utility: number; retake: number; antiEco: number };
  /** Índice de PlayerAttributes que o patch premia. */
  focus: number | null;
}

export interface MetaState {
  current: MetaPatch;
  /** Mais recente primeiro. */
  history: MetaPatch[];
}

export interface LeakedComms {
  id: string;
  season: number;
  week: number;
  tone: 'LIDERANCA' | 'TENSAO';
  title: string;
  lines: { speaker: string; text: string }[];
  choices: { id: string; label: string; morale: number; chemistry: number; board: number; outcome: string }[];
  status: 'ABERTA' | 'RESPONDIDA' | 'EXPIRADA';
  answeredId: string | null;
  expiresAbsWeek: number;
}

export type LegacyRole = 'TECNICO' | 'ANALISTA' | 'OLHEIRO';

export interface LegacyStaffMember {
  id: string;
  nick: string;
  nationality: string;
  role: LegacyRole;
  /** 1..5, pelo auge como jogador. */
  level: number;
  salaryK: number;
  formerClub: string;
  /** 0 = já estava aposentado quando a carreira começou. */
  retiredSeason: number;
  /** Já vestiu a camisa do clube do usuário. */
  alumni: boolean;
}

export interface LegacyStaffState {
  pool: LegacyStaffMember[];
  hired: LegacyStaffMember[];
  /** Quem já jogou no clube do usuário. */
  alumniIds: string[];
}

// ─── Caixa de entrada ────────────────────────────────────────────────────────

export type InboxSender = 'DIRETORIA' | 'JOGADOR' | 'OLHEIRO' | 'IMPRENSA' | 'TECNICO' | 'TORNEIO';

/** Destino interno de um recado. A interface resolve a rota; o motor nunca lê o assunto. */
export type InboxLink = 'FINANCAS' | 'TATICA' | 'DEMO' | 'CALENDARIO' | 'ELENCO' | 'MERCADO' | 'HLTV' | 'AGENDA' | 'SEDE' | 'ACADEMY';

/** Tipo do informe, quando a mensagem não pede decisão. */
export type InboxKind = 'PRE_JOGO' | 'SCOUT' | 'AGENDA' | 'SESSAO_LIVRE' | 'DEMO_PROPRIA';

export interface InboxChoice {
  id: string;
  label: string;
  moraleDelta: number;
  chemistryDelta: number;
  boardDelta: number;
  responseSummary: string;
  /** Escolher vira promessa com prazo. Só em mensagem com playerId. */
  promise?: PlayerPromiseKind;
  /** Carta da base: o que a resposta manda fazer. */
  scout?: ScoutOrder;
}

export interface InboxMessage {
  id: string;
  from: InboxSender;
  senderName: string;
  subject: string;
  body: string;
  season: number;
  week: number;
  read: boolean;
  answered: boolean;
  /** Vazio em mensagens só informativas. */
  choices: InboxChoice[];
  /** Com ele, a moral muda só para este jogador. Sem ele, para o elenco inteiro. */
  playerId?: string;
  /** responseSummary da escolha feita. */
  answerSummary?: string;
  kind?: InboxKind;
  link?: InboxLink;
  opponentId?: string;
  mapId?: MapId;
  /** Coletiva de depth.press: a resposta passa por answerPressConference. */
  pressId?: string;
  /** Proposta negociada em diary.events: a resposta passa por resolveDecision. */
  decisionId?: string;
  /** Conversa de uma história: a resposta passa por answerStory e o texto sai na tela. */
  story?: StoryLetter;
  /** A mesa reabriu: quem esperava por ela. */
  desk?: DeskLetter;
}

// ─── Prancheta do treinador ──────────────────────────────────────────────────

export type FmPace = TeamStyle;

export interface FmSidePlan {
  pace: FmPace;
  /** Save de antes das jogadas: titular → callout. Vai para o livro do mapa ao abrir. */
  assignments?: Record<string, string>;
}

export interface FmTactics {
  byMap: Partial<Record<MapId, Partial<Record<Side, FmSidePlan>>>>;
}

// ─── Partidas ────────────────────────────────────────────────────────────────

export interface FmQuickMatch {
  matchId: string;
  mvpId: string;
  /** Um caractere por round, U para o clube e O para o adversário. */
  rounds: string;
  start?: 'CT';
  /** Só na partida ao vivo: como cada round acabou, na mesma ordem. */
  reasons?: RoundEndReason[];
  lines: (HltvStatLine & { nick: string; mine: boolean })[];
  moraleDelta: number;
  /** Só na vitória de zebra: quanto a diretoria e a torcida subiram, e quanto cresceu a vontade de quem o mercado quer. */
  spoils?: { board: number; fans: number; will: number };
  /** Série: um por mapa, na ordem. `rounds` acima é o do último. */
  maps?: (Pick<FmMapResult, 'mapId' | 'rounds' | 'start' | 'reasons'> & { /** Relatório de save antigo não tem. */ lines?: FmQuickMatch['lines'] })[];
}

/** O lance que fica de uma partida, com dono: o clutch, o ace ou o melhor em campo na vitória. */
export interface FmStar {
  playerId: string;
  nick: string;
  feat: 'CLUTCH' | 'ACE' | 'MVP';
  /** Quantos ele enfrentou sozinho, ou os abates do melhor em campo. */
  n: number;
}

export interface FmMatchRecord {
  id: string;
  /** O que fez este jogo virar assunto, quando virou. */
  topic?: HltvInterviewTopic;
  /** Registro antigo não guarda. */
  star?: FmStar;
  season: number;
  week: number;
  tournamentId: string;
  tournamentName: string;
  venue: VenueThemeId;
  opponentId: string;
  opponentName: string;
  mapId: MapId;
  scoreUser: number;
  scoreOpponent: number;
  result: FormResult;
  prizeK: number;
  vrsDelta: number;
  /** Quanto a confiança da diretoria e a torcida andaram com o jogo, quando andaram. Registro antigo não guarda. */
  board?: number;
  fans?: number;
  /** O mesmo com a moral média dos titulares, na série inteira. */
  morale?: number;
  /** false quando o assistente comandou porque a semana virou sem jogo. */
  playedLive: boolean;
  /** Registro antigo não tem o dia. */
  day?: FmDay;
  /** Série de mais de um mapa: aí o placar acima é em mapas. */
  bestOf?: FmBestOf;
  maps?: FmMapResult[];
  /** Onde o jogo ficou no campeonato. */
  competitionId?: string;
  nodeId?: string;
  /** Colocação final, quando este foi o último jogo do clube no evento. */
  place?: [number, number];
  /** Aproveitamento em cada situação do jogo. */
  tallies?: TopicTallies;
  /** O que cada preparo rendeu, nos jogos recentes. */
  prep?: FmPrepReceipt[];
  /** O que cada jogada do livro fez, nos últimos jogos. */
  plays?: PlayRow[];
  /** Veredito do trabalho que foi testado nesta partida. */
  work?: FmWorkResult;
  /** Jogo em que o rival era favorito, ou em que o time levou um plano. */
  upset?: FmUpsetRecord;
}

// ─── O plano contra quem é favorito ──────────────────────────────────────────

/** Quando a jogada escondida sai. */
export type HiddenMoment = 'PISTOL' | 'LAST' | 'POINT';

/** O caminho escolhido para o confronto aberto. Sai do save quando ele acaba. */
export interface FmUpsetPlan {
  rivalId: string;
  path: UpsetPath;
  /** Dia da carreira em que foi escolhido: só o treino daí em diante ensaia o plano. */
  day: number;
  /** O que ele trocou na agenda: o treino de antes volta quando a pessoa muda de ideia ou o jogo acaba. */
  swaps: { day: number; before: TrainingBlock; kind: TrainingBlockKind }[];
  /** HIDDEN: em que hora ela sai. */
  moment?: HiddenMoment;
}

/** O jogo em que o rival entrou favorito, ou em que o time levou um plano: a chance no confronto e no que o plano deu. */
export interface FmUpsetRecord extends MatchOdds {
  plan?: PlanFacts;
}

// ─── Trabalho da semana ──────────────────────────────────────────────────────

/** Como a comissão responde a um problema: treino na agenda, mudança no livro ou conversa. */
export type FmWorkAnswer = 'DRILL' | 'BOARD' | 'TALK';

/** O que o time está corrigindo agora. Sai daqui quando uma partida testa a situação. */
export interface FmWorkPlan {
  topic: MatchTopic;
  answer: FmWorkAnswer;
  /** Aproveitamento na partida que abriu o assunto. */
  before: TopicTally;
  /** Casos já vistos com o trabalho valendo, enquanto não dá para um veredito. */
  after?: TopicTally;
  opponentId: string;
  /** Mapa do problema. Só a prancheta fica presa a ele. */
  mapId: MapId;
  openedAbsWeek: number;
  playerId?: string;
  /** Dias da agenda tomados pelo treino e o que havia neles. */
  schedule?: { days: number[]; blocks: WeekBlocks };
}

export interface FmWorkResult {
  topic: MatchTopic;
  answer: FmWorkAnswer;
  opponentId: string;
  before: TopicTally;
  after: TopicTally;
  verdict: 'BETTER' | 'SAME' | 'WORSE';
}

// ─── Diário ──────────────────────────────────────────────────────────────────

/** 0 = segunda, 4 = sexta, 5 = sábado de jogo, 6 = domingo de balanço. */
export type FmDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type FmEventState = 'OPEN' | 'DEFERRED' | 'RESOLVED' | 'EXPIRED' | 'VOID';
export type FmWorkday = 0 | 1 | 2 | 3 | 4;

/** Só a referência: a verdade da resposta fica no módulo de origem. */
export type DecisionRef =
  | { kind: 'SALE'; messageId: string; playerId: string; buyerId: string; priceK: number }
  | { kind: 'MORALE'; playerId: string; before: number; after: number; promiseId?: string }
  | { kind: 'DRAW'; tournamentId: string; opponentId: string }
  | { kind: 'TRAINING'; block: FmWorkday; cause: 'SCRIM' | 'FATIGUE' | 'DATE' }
  /** REST: a folga prometida que a agenda da semana não dá. */
  | { kind: 'MAIL' | 'COMMS' | 'PHONE' | 'INTERVIEW' | 'WAR' | 'TRIAL' | 'TABLE' | 'LINE' | 'REST'; sourceId: string }
  /** A mesa abriu com gente esperando. A carta traz os nomes. */
  | { kind: 'MARKET'; sourceId: string }
  /** Páginas para ler: a semana sem problema a atacar (partida), o corte do Major (edição) e o ano que acabou (temporada). */
  | { kind: 'WEEK' | 'CUT' | 'SEASON'; sourceId: string }
  | { kind: 'BOARD'; startedAbsWeek: number }
  | { kind: 'REVIEW'; sourceId: string; topic: MatchTopic; tally: TopicTally; playerId: string }
  | { kind: 'CONTRACT'; playerId: string };

export interface FmDecision {
  id: string;
  ref: DecisionRef;
  /** Dias absolutos, como todos os prazos do diário. */
  openedDay: number;
  dueDay?: number;
  wakeDay?: number;
  /** Dia em que parou de correr porque a mesa fechou. */
  heldSince?: number;
  status: FmEventState;
  /** Código semântico: DECLINED, DISMISSED... A tela traduz. */
  outcome?: string;
}

export interface FmDiaryNote { at: number; code: string; refId?: string; delta?: number }
/** Um jogador do clube que subiu de nível: o overall novo e o treino da semana que mais puxou. */
export interface FmGrowth { weekAbs: number; playerId: string; overall: number; by?: TrainingBlockKind; /** Na sessão individual dele. */ solo?: true; /** Veio do fim do plano de evolução. */ plan?: true }

export interface FmDiary {
  version: 1;
  day: FmDay;
  /** Último dia absoluto cuja abertura já foi processada. */
  enteredThrough: number;
  events: FmDecision[];
  cooldownUntil: Record<string, number>;
  /**
   * `gains`: o que cada dia feito mudou, para a agenda e o resumo dos dias mostrarem. `worth`: o que ele mexeu na força
   * fora do assunto treinado (cansaço, moral, mapa, duplas).
   */
  weekTraining?: {
    weekAbs: number; doneMask: number; applied: TrainingBlock[]; gains?: Partial<Record<FmDay, BlockGain[]>>; worth?: Partial<Record<FmWorkday, number>>;
  };
  /** Save antigo que jogou antes de rodar a agenda: o lote roda uma vez no fechamento. */
  legacyBatchDue?: boolean;
  moraleArmed: Record<string, boolean>;
  lastMorale: Record<string, number>;
  /** Mais recente primeiro. */
  log: FmDiaryNote[];
}

// ─── Competição ──────────────────────────────────────────────────────────────

export type FmBestOf = 1 | 3 | 5;
/** Rodada do suíço, jogo do grupo (GSL ou dupla eliminação) ou fase do mata-mata. */
export type FmRound =
  | 'R1' | 'R2' | 'R3' | 'R4' | 'R5'
  | 'OPEN' | 'WINNERS' | 'ELIM' | 'DECIDER'
  | 'UB1' | 'UB2' | 'UBF' | 'LB1' | 'LB2' | 'LBF'
  | 'R16' | 'QF' | 'SF' | 'F';

export interface FmNode {
  id: string;
  /** Fase do formato, contando de 0, e a ordem do jogo dentro dela. */
  stage?: number;
  step?: number;
  group?: string;
  round: FmRound;
  bestOf?: FmBestOf;
  slots: [string | null, string | null];
  /** Nós de onde saem os dois lados. Vencedor, menos onde `loserOf` diz o contrário. */
  from?: [string | null, string | null];
  loserOf?: [boolean, boolean];
  winnerId?: string;
  /** Mapas da série, ou rounds quando é um mapa só, na ordem de `slots`. */
  score?: [number, number];
  /** FmMatchRecord com o placar. */
  matchId?: string;
  origin: 'SUMMARY' | 'CAREER';
}

export interface FmCompetition {
  id: string;
  season: number;
  eventIds: string[];
  cycle?: NonNullable<Tournament['majorCycle']>;
  /** Edição de save antigo não tem: só fica o que ela já mostrava. */
  formatId?: FormatId;
  /** Inscritos, do melhor ao pior seed. */
  field: { clubId: string; seed: number; points: number }[];
  nodes: FmNode[];
  phase: 'ENTRY' | 'SWISS' | 'PLAYOFF' | 'CLOSED';
}

/** Campeonato encerrado, para a história da carreira. */
export interface FmHonour {
  id: string;
  season: number;
  week: number;
  tournamentId: string;
  name: string;
  championId: string;
  runnerUpId: string;
  /** Colocação do clube do usuário. Sem ela, ele não disputou. */
  place?: [number, number];
}

/** Soma do jogador no campeonato: nick, clube, mapas, rating, ADR, KAST, clutches, abates, assistências, mortes e abates na cabeça. */
export type FmCupRow = [string, string, number, number, number, number, number, number, number, number, number];
/** O melhor mapa de um jogador do clube no campeonato. */
export interface FmCupBest { mapId: MapId; opponentId: string; rating: number; kills?: number; deaths?: number }
/** Os números de um campeonato que o clube jogou. */
export interface FmCupRun {
  /** Edição do evento (FmCompetition.id). */
  id: string;
  season: number;
  rows: Record<string, FmCupRow>;
  /** Só jogadores do clube. */
  best: Record<string, FmCupBest>;
  /** O campeão saiu e a conta fechou. */
  done?: true;
  /** A pessoa já abriu ou pulou o balanço. */
  seen?: true;
  mvpId?: string;
  /** Copa online de domingo: o balanço dela fica na página do torneio, sem abrir sozinho. */
  side?: true;
  /** Save que atualizou no meio do evento: faltam os primeiros jogos. */
  partial?: true;
  /** Evento antigo: só o clube e os primeiros do ranking. */
  slim?: true;
}

/** Um campeonato que o clube terminou, resumido para sempre. O balanço inteiro só existe para os últimos (cupRuns). */
export interface FmChapter {
  /** Edição do evento. */
  id: string;
  season: number;
  week: number;
  name: string;
  venue: VenueThemeId;
  major?: true;
  clubId: string;
  clubName: string;
  /** null: o save não guardou onde a campanha parou. */
  place: [number, number] | null;
  /** Séries e mapas, vencidos e perdidos. */
  series: [number, number];
  maps: [number, number];
  /** Quem levou o título, quando foi outro. */
  champion?: string;
  /** Os do clube, da melhor nota à pior. */
  five: { id: string; nick: string; maps: number; rating: number; kills: number }[];
  /** O melhor do evento era do clube. */
  mvp?: string;
}

/** Um mapa da série da carreira. */
export interface FmMapResult {
  mapId: MapId;
  scoreUser: number;
  scoreOpponent: number;
  playedLive: boolean;
  /** "UOUU…": quem venceu cada round. */
  rounds: string;
  /** O clube começou de CT. Sem ele, de TR: é também o caso de todo mapa gravado antes do sorteio de lado. */
  start?: 'CT';
  reasons?: RoundEndReason[];
  tallies?: TopicTallies;
  /** O que cada preparo rendeu neste mapa. Só na série em andamento: o registro guarda a soma. */
  prep?: FmPrepReceipt[];
  /** O que cada jogada fez neste mapa. Só na série em andamento, como o preparo. */
  plays?: PlayRow[];
  /** Só na série em andamento e no último relatório: o histórico guarda o placar. */
  lines?: HltvStatLine[];
  /** Com o jogo sem controle: a aposta pegou neste mapa. */
  hit?: boolean;
  /** O maior lance de um jogador nosso, quando o mapa foi ao vivo. */
  star?: FmStar;
}

/** Uma ficha do preparo depois do jogo: rounds em que valeu e quantos o time ganhou. */
export interface FmPrepReceipt extends Pick<PrepCard, 'id' | 'source' | 'when' | 'side' | 'pp' | 'label' | 'play'> {
  /** Dia da carreira em que a pessoa decidiu. */
  day?: number;
  total: number;
  won: number;
}

/** Série em andamento: os mapas já jogados do confronto aberto. */
export interface FmSeries {
  fixtureKey: string;
  bestOf: FmBestOf;
  maps: FmMapResult[];
  /** A moral média dos titulares antes do primeiro mapa. */
  moraleFrom?: number;
  /** No confronto, antes do primeiro mapa. */
  odds?: MatchOdds;
}

export interface FmCareerState extends CalendarState {
  /** Entra na semente das partidas 3D. Save antigo não tem, e segue como era. */
  matchSalt?: string;
  /**
   * Semente da carreira: entra em todos os outros sorteios (jogos simulados, chaves, rivais, mercado, histórias). Nasce com a
   * carreira e nunca muda. Save sem ela segue sorteando só pelo clube: nenhuma versão pode completá-la depois.
   */
  seed?: string;
  /** Nome que a pessoa deu a este save. */
  saveName?: string;
  /** Versão das notas dos jogadores reais neste save (ratingsRebase.ts). */
  ratingsRev?: number;
  /** Os jogadores da Gamers Club já entraram no mercado deste save. */
  gcIn?: true;
  careerMode: CareerMode;
  season: number;
  /** 1..26. */
  week: number;
  userClubId: string;
  /** Todos os clubes, inclusive o do usuário, em ordem de VRS. */
  clubs: RealClub[];
  freeAgents: RealPlayer[];
  staff: StaffMember[];
  /** O academy do clube: quem os olheiros revelaram e quem é da casa. */
  academy: AcademyProspect[];
  /** A liga dos academies e a mesa do nosso. Save antigo ganha em openAcademies. */
  academies?: AcademyWorld;
  scoutingMissions: ScoutingMission[];
  /** Mais recente primeiro. A resposta de cada proposta entra aqui. */
  negotiations: TransferNegotiation[];
  finances: FmFinanceState;
  majorStickers: MajorStickerState;
  board: BoardStatus;
  /** Entrosamento, 0..100. */
  chemistry: number;
  weeklyPlan: WeeklyPlan;
  demoReview: DemoReviewState | null;
  activeVenuePreview: VenueThemeId | null;
  europeBootcamp: EuropeBootcampState;
  /** Vazio no modo GLOBAL. */
  brazilMilestones: (BrazilMilestone & { completed: boolean })[];
  /** null na pausa ou sem torneio na semana. */
  nextOpponentId: string | null;
  /** Semana absoluta da última partida do usuário. */
  lastMatchAbsWeek: number | null;
  veto: VetoState;
  selectedMapId: MapId;
  /** O que o clube mostrou em cada mapa até o confronto abrir: é com isso que os dois lados fazem o veto. Save antigo usa o de hoje. */
  shownRates?: Record<MapId, number>;
  liveMatch: LiveMatchState | null;
  /** Mais recente primeiro. */
  news: NewsItem[];
  /** Mais recente primeiro. */
  inbox: InboxMessage[];
  /** Mais recente primeiro. */
  matchHistory: FmMatchRecord[];
  /** Só o último mapa tem relatório detalhado, fora do histórico de 200 jogos. */
  quickMatch?: FmQuickMatch;
  /** Numeração de notícias, lançamentos, mensagens e negociações. */
  nextSerial: number;

  // Mundo vivo. Save antigo ganha estes campos em migrateFmCareer.
  hltv: HltvPortal;
  boardroom: BoardroomState;
  demoRoom: DemoRoomState;
  meta: MetaState;
  /** Mais recente primeiro. */
  comms: LeakedComms[];
  legacy: LegacyStaffState;
  immersion: ImmersionState;
  /** Onde o clube mora. Sem ela, onde nasceu. */
  base?: ClubBase;
  /** Última semana absoluta em que a diretoria escreveu sobre a sede. */
  baseHint?: number;
  /** Planos de prancheta. Save antigo não tem. */
  tactics?: FmTactics;
  /** Olheiros, vestiário, livro de táticas, agenda, mercado e imprensa. Ler com getDepth. */
  depth?: FmDepthState;
  /** Dia da semana, decisões e registro dos dias. Ler com getDiary. */
  diary?: FmDiary;
  /** Problema da última partida que o time está corrigindo. */
  workPlan?: FmWorkPlan | null;
  /** Dia em que a pessoa decidiu cada preparo: resposta, livro de cada mapa e ritmo de cada lado. */
  prepDays?: Record<string, number>;
  /** Mais recente primeiro. */
  grown?: FmGrowth[];
  /** Mais recente primeiro: os campeonatos do clube e os principais do circuito. */
  competitions?: FmCompetition[];
  /** Mais recente primeiro. */
  honours?: FmHonour[];
  /** Números por campeonato, do mais recente ao mais antigo. Ler com cupRun.ts. */
  cupRuns?: FmCupRun[];
  /** Todos os campeonatos da carreira, do mais recente ao primeiro, em todos os clubes. Ler com history.ts. */
  history?: FmChapter[];
  /** O último ano fechado. Save antigo ganha na próxima virada. */
  seasonReview?: FmSeasonReview;
  /** null entre séries. */
  series?: FmSeries | null;
  /** O plano para ganhar do favorito desta semana. */
  upsetPlan?: FmUpsetPlan | null;
  /** Quando o técnico chegou a este clube, e em que posição o encontrou. Sem ele, está aqui desde o começo. */
  job?: { since: number; fromRank: number };
  /** Passagens encerradas, da mais recente à mais antiga. */
  past?: FmStint[];
  /** Presente do dia da demissão até a assinatura com outro clube. */
  fired?: FmFiring;
  /** Carreira que começou sem time: a montagem e, depois dela, o que já foi reconquistado. */
  rebuild?: FmRebuild;
}

/** Quem veio montar o time, na ordem em que assinou. */
export interface FmFounder {
  id: string;
  nick: string;
  nation: string;
  overall: number;
  /** Clube de onde saiu. null: estava livre ou veio da base. */
  from: string | null;
  week: number;
}
export type ComebackMark = 'TOPO' | 'MAJOR' | 'AUGE';
export interface FmRebuild {
  /** null: org criada do zero, sem passado. */
  orgId: string | null;
  /** Semanas absolutas: a abertura e a última para fechar os cinco. */
  since: number;
  due: number;
  signed: FmFounder[];
  /** Mesas que já viraram notícia: aberta ou rompida. */
  told: string[];
  /** Semana em que a linha fechou. Sem ela, a montagem ainda corre. */
  done?: number;
  /** A notícia da estreia já saiu. */
  debut?: true;
  /** Frases da torcida que já saíram. */
  said?: string[];
  marks?: ComebackMark[];
  /** O que os donos puseram para trazer uma line inteira. Com isso a meta sobe. */
  backedK?: number;
}

export interface CustomClubInput {
  name: string;
  tag: string;
  region: RegionId;
  primaryColor: string;
  secondaryColor: string;
  /** Onde ele nasce morando. Sem ela, no país de origem. */
  base?: BaseCity;
  /** Nasce sem jogador nenhum: a pessoa monta a linha. */
  empty?: boolean;
}

export interface CreateFmCareerOptions {
  careerMode?: CareerMode;
  customClub?: CustomClubInput;
  /** Org que já teve time e volta sem ninguém (dormantOrgs.ts). O primeiro argumento é ignorado. */
  dormantOrg?: string;
  /** Semente da carreira nova (newCareerSeed). Sem ela, duas carreiras iguais vivem o mesmo ano. */
  seed?: string;
  /** Sorteio só das partidas 3D, como nos saves de antes da semente. Com semente, é ela. */
  matchSalt?: string;
  /** Quem os clubes já deixaram de lado. Sem ela, a lista de hoje. */
  marketNow?: readonly BenchedPlayer[];
}

export type { PlayerRole };
