// Contrato da carreira FM. Sem cartas, packs ou raridades: isso é do Ultimate Team.
import type { AcademyProspect, RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import type { BrazilMilestone, CalendarState, MajorStage, VenueThemeId } from '../../data/tournaments.ts';
import type { FormResult, LiveMatchState, MapId, NewsItem, PlayerRole, Side, VetoState } from '../../types.ts';

export type { AcademyProspect, MajorStage };
export type CareerMode = 'GLOBAL' | 'BRASIL_MAJOR';

// ─── Comissão e base ─────────────────────────────────────────────────────────

export type StaffRole = 'ASSISTENTE_TATICO' | 'ANALISTA_DEMO' | 'PSICOLOGO' | 'OLHEIRO_CHEFE';

export interface StaffMember {
  role: StaffRole;
  name: string;
  /** 1..5. Quem não foi contratado não aparece na lista. */
  level: number;
  salaryK: number;
}

export interface ScoutingMission {
  id: string;
  region: RegionId;
  weeksLeft: number;
  costK: number;
}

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
  | 'PATROCINIO' | 'PREMIACAO' | 'STICKERS' | 'FOLHA' | 'COMISSAO' | 'TRANSFERENCIA' | 'BOOTCAMP' | 'OLHEIRO';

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

// ─── Preparação ──────────────────────────────────────────────────────────────

export type FmTrainingFocus = 'MAPA' | 'UTILITARIO' | 'RETAKE' | 'ANTI_ECO' | 'DESCANSO';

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
  /** Pontos percentuais por round. */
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

// ─── Caixa de entrada ────────────────────────────────────────────────────────

export type InboxSender = 'DIRETORIA' | 'JOGADOR' | 'OLHEIRO' | 'IMPRENSA';

export interface InboxChoice {
  id: string;
  label: string;
  moraleDelta: number;
  chemistryDelta: number;
  boardDelta: number;
  responseSummary: string;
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
}

// ─── Partidas ────────────────────────────────────────────────────────────────

export interface FmMatchRecord {
  id: string;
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
  /** false quando o assistente comandou porque a semana virou sem jogo. */
  playedLive: boolean;
}

export interface FmCareerState extends CalendarState {
  careerMode: CareerMode;
  season: number;
  /** 1..26. */
  week: number;
  userClubId: string;
  /** Todos os clubes, inclusive o do usuário, em ordem de VRS. */
  clubs: RealClub[];
  freeAgents: RealPlayer[];
  staff: StaffMember[];
  /** Prospectos já revelados. */
  academy: AcademyProspect[];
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
  liveMatch: LiveMatchState | null;
  /** Mais recente primeiro. */
  news: NewsItem[];
  /** Mais recente primeiro. */
  inbox: InboxMessage[];
  /** Mais recente primeiro. */
  matchHistory: FmMatchRecord[];
  /** Numeração de notícias, lançamentos, mensagens e negociações. */
  nextSerial: number;
}

export interface CustomClubInput {
  name: string;
  tag: string;
  region: RegionId;
  primaryColor: string;
  secondaryColor: string;
}

export interface CreateFmCareerOptions {
  careerMode?: CareerMode;
  customClub?: CustomClubInput;
}

export type { PlayerRole };
