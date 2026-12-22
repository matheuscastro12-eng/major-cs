// Contrato de dados da Cabine V3. A UI só depende deste arquivo, de data/ e de engine/.

export type MapId =
  | 'de_mirage'
  | 'de_inferno'
  | 'de_dust2'
  | 'de_ancient'
  | 'de_anubis'
  | 'de_nuke'
  | 'de_train';

/** x/y/z em coordenadas Three.js (Y para cima); rx/ry normalizados 0..1 no PNG do radar. */
export interface Landmark {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
}

export interface MapMeta {
  map: string;
  displayName: string;
  vertices: number;
  triangles: number;
  hasLowerRadar: boolean;
  bounds: { min: number[]; max: number[] };
  radarTransform: {
    pos_x: number;
    pos_y: number;
    scale: number;
    rotate: boolean;
    z0: number;
    threeScale: number;
  };
  calloutNames: string[];
  landmarks: Record<string, Landmark>;
}

export interface TacticalPlan {
  id: string;
  name: string;
  mapId: MapId;
  /** Cada rota é uma sequência de landmarks. */
  routes: string[][];
  smokes: string[];
  flash: string;
  molly: string;
  note: string;
  impactLabel: string;
  /** Pontos percentuais: 8 = +8% de probabilidade de round. */
  winProbBonus: number;
  moraleBonus: number;
  /** Pares [posição atual, rotação]. */
  ctRotations?: [string, string][];
}

export type PlayerRole = 'IGL' | 'AWP' | 'ENTRY' | 'LURKER' | 'ANCHOR';
export type CardRarity = 'MAJOR FOIL' | 'MVP EVENTO' | 'DESTAQUE' | 'BASE';
export type WeaponId =
  | 'AK-47'
  | 'M4A1-S'
  | 'M4A4'
  | 'AWP'
  | 'Desert Eagle'
  | 'USP-S'
  | 'Glock-18'
  | 'MP9'
  | 'FAMAS'
  | 'Galil'
  | 'SSG 08';
export type UtilityId = 'smoke' | 'flash' | 'molotov' | 'he';
export type Side = 'TR' | 'CT';
export type FormResult = 'V' | 'D';

/** [Aim, Reflexo, Posicionamento, Utilitario, Clutch, Comunicacao, Lideranca, Consistencia, Mental] */
export type PlayerAttributes = [
  number, number, number, number, number, number, number, number, number,
];

export interface PlayerStats {
  rating: number;
  adr: number;
  /** Percentual, 74 = 74%. */
  kast: number;
  impact: number;
}

export interface PlayerCard {
  id: string;
  nick: string;
  role: PlayerRole;
  overall: number;
  rarity: CardRarity;
  /** Pronto para exibir: "#014/250". */
  serial: string;
  attributes: PlayerAttributes;
  /** Salário mensal em milhares de USD. Carta de coleção sem contrato = 0. */
  salaryK: number;
  /** "MM/AA", ou "—" para carta sem contrato. */
  contractEnd: string;
  buyoutK: number;
  stats: PlayerStats;
  fatigue: number;
  morale: number;
  form: FormResult[];
  clubName: string;
  nationality: string;
  isStarter: boolean;
}

export interface MarketPlayer {
  id: string;
  nick: string;
  overall: number;
  role: PlayerRole;
  clubName: string;
  buyoutK: number;
  salaryK: number;
  age: number;
  rating: number;
  rarity: CardRarity;
  offerSent?: boolean;
  offeredAmountK?: number;
}

export interface ClubInfo {
  id: string;
  name: string;
  tag: string;
  region: string;
  vrsRank: number;
  vrsPoints: number;
  /** Mais recente por último. */
  form: FormResult[];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  mapWinrates: Record<MapId, number>;
}

export type VetoFormat = 'BO1' | 'BO3';
export type VetoAction = 'BAN' | 'PICK' | 'DECIDER';

export interface VetoStep {
  mapId: MapId;
  action: VetoAction;
  /** TR = clube do usuário, CT = adversário, SYS = mapa que sobrou. */
  by: Side | 'SYS';
}

export interface VetoState {
  format: VetoFormat;
  steps: VetoStep[];
  available: MapId[];
  pickedMaps: MapId[];
  completed: boolean;
  nextTurn: 'USER' | 'AI';
}

export type LedgerCategory = 'PATROCINIO' | 'PREMIACAO' | 'FOLHA' | 'TRANSFERENCIA' | 'PACK';

export interface LedgerEntry {
  id: string;
  week: number;
  label: string;
  /** Positivo = entrada, negativo = saída. */
  amountK: number;
  category: LedgerCategory;
}

export interface EconomyState {
  balanceK: number;
  monthlyPayrollK: number;
  /** Receita mensal de patrocínio. */
  sponsorIncomeK: number;
  prizePoolWonK: number;
  /** Mais recente primeiro. */
  ledger: LedgerEntry[];
}

export type NewsCategory = 'Mercado' | 'Olheiro' | 'Circuito' | 'Equipe';

export interface NewsItem {
  id: string;
  category: NewsCategory;
  time: string;
  title: string;
  body: string;
  actionTag?: string;
}

export interface KillFeedEvent {
  id: string;
  round: number;
  clock: string;
  killer: string;
  killerSide: Side;
  victim: string;
  victimSide: Side;
  weapon: WeaponId;
  headshot: boolean;
  wallbang: boolean;
  throughSmoke: boolean;
}

export interface LiveUnit {
  id: string;
  nick: string;
  side: Side;
  role: PlayerRole;
  hp: number;
  alive: boolean;
  weapon: WeaponId;
  armor: 'none' | 'kevlar' | 'helmet';
  hasKit: boolean;
  hasC4: boolean;
  money: number;
  utilities: UtilityId[];
  kills: number;
  deaths: number;
  assists: number;
  originLandmark: string;
  targetLandmark: string;
  /** 0..1 entre originLandmark e targetLandmark. 1 = parado no destino. */
  progress: number;
  /** Landmarks que ainda faltam depois de targetLandmark. */
  route: string[];
  /** Força no duelo, 0..100. */
  skill: number;
}

export type RoundPhase = 'setup' | 'execute' | 'postplant' | 'ended';
export type RoundEndReason = 'ELIMINACAO' | 'BOMBA' | 'DEFUSE' | 'TEMPO';

export interface RoundResult {
  round: number;
  winner: 'USER' | 'OPPONENT';
  winnerSide: Side;
  reason: RoundEndReason;
}

export interface LiveMatchState {
  id: string;
  mapId: MapId;
  opponent: ClubInfo;
  stageLabel: string;
  round: number;
  /** Placar de quem está no lado TR agora. Troca junto com userSide no intervalo. */
  scoreTR: number;
  scoreCT: number;
  userSide: Side;
  roundClockSec: number;
  c4State: 'carried' | 'planted' | 'defused' | 'exploded';
  c4Site?: 'A' | 'B';
  c4TimerSec: number;
  paused: boolean;
  speed: 1 | 2 | 4;
  cameraMode: 'tactical' | 'broadcast';
  activePlanId: string | null;
  activeCalloutLabel: string | null;
  /** Pontos percentuais do plano ativo, sempre a favor do usuário. */
  tacticalBonus: number;
  /** Ordem estável durante a partida: 0..4 usuário, 5..9 adversário. Filtre por side. */
  units: LiveUnit[];
  /** Mais recente primeiro. */
  killFeed: KillFeedEvent[];
  activeSmokes: string[];
  activeMolotov: string | null;
  /** Pares [atirador, alvo], índices de units. */
  activeTracers: [number, number][];
  finished: boolean;
  winner?: 'USER' | 'OPPONENT';

  // Estado interno da simulação.
  roundPhase: RoundPhase;
  /** Relógio em que o TR sai do setup para a execução. */
  executeAtClockSec: number;
  /** Plano que o lado TR executa neste round (do usuário ou do adversário). */
  roundPlanId: string;
  targetSite: 'A' | 'B';
  ctRotated: boolean;
  /** Valor de c4TimerSec em que o CT decide entre retomar e salvar. null = já decidiu. */
  retakeAtC4Sec: number | null;
  plantProgressSec: number;
  defuseProgressSec: number;
  smokeTimerSec: number;
  molotovTimerSec: number;
  tracerTimerSec: number;
  /** Segundos até o próximo round quando roundPhase = 'ended'. */
  intermissionSec: number;
  userLossStreak: number;
  opponentLossStreak: number;
  userMorale: number;
  /** Round do último timeout, para a moral só subir uma vez por round. */
  lastTimeoutRound: number | null;
  roundLog: RoundResult[];
  rngState: number;
}

export type CircuitStage = 'VRS' | 'RMR' | 'MAJOR';
export type TrainingFocus = 'AIM' | 'TATICA' | 'UTILITARIO' | 'DESCANSO';

export interface IncomingOffer {
  id: string;
  playerId: string;
  playerNick: string;
  fromClub: string;
  amountK: number;
  deadlineHours: number;
}

export interface MatchRecord {
  id: string;
  week: number;
  stage: CircuitStage;
  opponentId: string;
  opponentName: string;
  mapId: MapId;
  scoreUser: number;
  scoreOpponent: number;
  result: FormResult;
  prizeK: number;
}

export interface CareerState {
  week: number;
  stage: CircuitStage;
  stageWins: number;
  stageLosses: number;
  userClub: ClubInfo;
  /** 15 clubes. Com o do usuário, 16 no ranking VRS. */
  rivalClubs: ClubInfo[];
  nextOpponentId: string;
  roster: PlayerCard[];
  collection: PlayerCard[];
  unopenedPacks: number;
  market: MarketPlayer[];
  incomingOffer: IncomingOffer | null;
  /** Mais recente primeiro. */
  news: NewsItem[];
  economy: EconomyState;
  veto: VetoState;
  trainingFocus: TrainingFocus;
  /** Semana do último treino. Há uma sessão por semana. */
  lastTrainingWeek: number | null;
  selectedMapId: MapId;
  liveMatch: LiveMatchState | null;
  /** Mais recente primeiro. */
  history: MatchRecord[];
}
