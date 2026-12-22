/**
 * Road to Major v2 — contrato de tipos da engine FM.
 *
 * Convenções que valem para todos os módulos de `src/fm`:
 * - Todo estado é dado puro e serializável em JSON (sem funções, Date, Map ou undefined solto).
 * - Funções públicas são puras: recebem um estado e devolvem outro, sem mutar o original.
 * - A aleatoriedade vem do `rngState` gravado no próprio estado: mesma seed + mesmas decisões = mesma carreira.
 * - Dinheiro é inteiro em dólares. Atributos vão de 1 a 99. Barras (moral, química, hype...) vão de 0 a 100.
 * - `FMTeam.rosterIds`: os 5 primeiros são titulares, o resto é banco (máximo de 7).
 */
import type { MapId } from '../types';

export type { MapId };

// ───────────────────────── Básicos ─────────────────────────

export type Region = 'SA' | 'EU' | 'CIS' | 'NA' | 'ASIA';
export type PlayerRole = 'IGL' | 'AWP' | 'Entry' | 'Lurker' | 'Support' | 'StarRifler';
export type TeamTier = 1 | 2 | 3;
/** Intervalo [mínimo, máximo], usado sempre que a informação está sob névoa de guerra. */
export type Range = [number, number];

export type SkillKey =
  | 'aim' | 'reflex' | 'spray' | 'utility' | 'gameSense' | 'clutch' | 'entry' | 'awp' | 'igl' | 'composure';
export type PersonalityKey = 'tiltResistance' | 'ego' | 'loyalty' | 'professionalism' | 'ambition';
/** Os 16 atributos: 10 técnicos/mentais, 5 de personalidade e o potencial. */
export type AttributeKey = SkillKey | PersonalityKey | 'potential';
export type PlayerAttributes = Record<AttributeKey, number>;

// ───────────────────────── Jogador e time ─────────────────────────

export interface PlayerContract {
  /** Salário mensal em dólares. */
  salary: number;
  /** Multa rescisória: quem pagar, leva para a mesa de negociação. */
  buyout: number;
  /** Última temporada coberta pelo contrato. */
  endSeason: number;
  promisedRole: PlayerRole;
  /** Bônus pago se o time conquistar o Major. */
  majorBonus: number;
}

export interface PlayerSeasonStats {
  maps: number;
  kills: number;
  deaths: number;
  /** Médias da temporada, já ponderadas por mapa. */
  adr: number;
  kast: number;
  /** Soma dos ratings por mapa. Média = ratingSum / maps. */
  ratingSum: number;
  mvps: number;
}

export interface FMPlayer extends PlayerAttributes {
  id: string;
  nick: string;
  realName: string;
  /** ISO-3166 alpha-2 minúsculo. */
  country: string;
  region: Region;
  age: number;
  /** Idade em que o jogador atinge o auge; depois dela os reflexos caem. */
  peakAge: number;
  /** null quando não há foto: a UI desenha a silhueta. */
  photoUrl: string | null;
  role: PlayerRole;
  secondaryRole: PlayerRole;
  /** Overall ponderado pela função atual. */
  ovr: number;
  form: number;
  morale: number;
  fatigue: number;
  contract: PlayerContract;
  /** playerId → afinidade, de -100 (inimizade) a 100 (dupla inseparável). */
  relationships: Record<string, number>;
  traits: string[];
  seasonStats: PlayerSeasonStats;
}

export interface Sponsor {
  id: string;
  name: string;
  category: 'peripherals' | 'energy' | 'apparel' | 'telecom' | 'fintech' | 'hardware';
  monthly: number;
  endSeason: number;
  /** Hype mínimo de torcida exigido em contrato. */
  minFanHype: number;
  /** 0 a 100. Em 0 o patrocinador rompe. */
  patience: number;
}

export interface Trophy {
  id: string;
  name: string;
  season: number;
  tier: 'major' | 'rmr' | 'league' | 'minor';
}

export interface FMTeam {
  id: string;
  name: string;
  tag: string;
  country: string;
  region: Region;
  logoUrl: string;
  colors: [string, string];
  tier: TeamTier;
  vrsPoints: number;
  worldRank: number;
  budget: number;
  monthlyIncome: number;
  monthlyBurn: number;
  boardConfidence: number;
  fanHype: number;
  chemistry: number;
  coachName: string;
  rosterIds: string[];
  academyIds: string[];
  /** Domínio de cada mapa, 0 a 100. */
  mapMastery: Record<MapId, number>;
  sponsors: Sponsor[];
  trophies: Trophy[];
  isUser?: boolean;
}

// ───────────────────────── Cenários ─────────────────────────

export type ScenarioId =
  | 'open_qualifier' | 'fallen_giant' | 'br_last_dance'
  | 'club_title_race' | 'club_rebuild'
  | 'weekly_challenge' | 'pro_bankrupt_giant' | 'pro_historic_2016';

/** Até onde a diretoria espera que o time chegue na temporada. */
export type SeasonGoal = 'regional_league' | 'rmr' | 'major' | 'major_playoffs' | 'major_title';

export interface ScenarioDef {
  id: ScenarioId;
  title: string;
  tagline: string;
  description: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  requiresPro: boolean;
  /** Se o jogador pode batizar a organização. */
  customOrg: boolean;
  /** Se o jogador escolhe qual dos 80 clubes reais vai comandar. */
  pickClub?: boolean;
  defaultOrgName: string;
  defaultOrgTag: string;
  goal: SeasonGoal;
  startingBudget: number;
  startingBoardConfidence: number;
  startingFanHype: number;
  startSeason: number;
  objectives: string[];
}

/** Regra especial do Desafio Semanal, igual para todos que jogam a mesma seed. */
export type WeeklyTwist = 'no_transfers' | 'half_budget' | 'hot_heads' | 'glass_cannon' | 'jetlag_hell' | 'fan_pressure';

// ───────────────────────── Narrativa ─────────────────────────

export type EventCategory =
  | 'dressing_room' | 'press' | 'transfer_leak' | 'sponsor' | 'board' | 'bootcamp' | 'lan_drama' | 'academy';
export type Urgency = 'low' | 'medium' | 'high' | 'critical';

export type TeamMeter = 'chemistry' | 'fanHype' | 'boardConfidence';
export type PlayerMeter = 'morale' | 'form' | 'fatigue';

/** Consequência declarativa de uma escolha. A UI pode mostrar; só a engine aplica. */
export type EventEffect =
  | { kind: 'player'; playerId: string; meter: PlayerMeter; delta: number }
  | { kind: 'squad'; meter: PlayerMeter; delta: number }
  | { kind: 'team'; meter: TeamMeter; delta: number }
  | { kind: 'budget'; delta: number }
  | { kind: 'relationship'; a: string; b: string; delta: number }
  | { kind: 'attribute'; playerId: string; key: AttributeKey; delta: number }
  | { kind: 'mapMastery'; map: MapId | 'all'; delta: number }
  | { kind: 'role'; playerId: string; role: PlayerRole }
  | { kind: 'salary'; playerId: string; multiplier: number }
  | { kind: 'extend'; playerId: string; seasons: number }
  | { kind: 'sponsorPatience'; sponsorId: string; delta: number }
  | { kind: 'sponsorSign'; sponsor: Sponsor }
  | { kind: 'sponsorDrop'; sponsorId: string }
  | { kind: 'sell'; playerId: string; toTeamId: string; fee: number }
  | { kind: 'promote'; prospectId: string }
  | { kind: 'jetlag'; delta: number }
  | { kind: 'followUp'; templateId: string; inWeeks: number; subjectId: string | null };

export interface EventGamble {
  /** Probabilidade de sucesso, 0 a 1. Mostre ao jogador: risco honesto é mais divertido. */
  chance: number;
  success: EventEffect[];
  successText: string;
  failure: EventEffect[];
  failureText: string;
}

export interface EventChoice {
  id: string;
  label: string;
  /** Dica curta da consequência provável. */
  hint: string;
  effects: EventEffect[];
  gamble: EventGamble | null;
  outcome: string;
  /** Texto que vaza para o feed quando a escolha vira notícia. */
  socialText: string | null;
}

export interface InboxEvent {
  id: string;
  /** Molde de origem, usado para cooldown e encadeamento. */
  templateId: string;
  season: number;
  week: number;
  category: EventCategory;
  title: string;
  headline: string;
  body: string;
  senderName: string;
  senderRole: string;
  urgency: Urgency;
  choices: EventChoice[];
  /** Jogador no centro da história, se houver. */
  subjectId: string | null;
  /** Última semana para responder. Depois disso o silêncio vira resposta. */
  expiresWeek: number;
  resolvedChoiceId?: string;
  outcomeSummary?: string;
}

export type SocialOutlet = 'HLTV' | 'X' | 'Dust2BR' | 'InsideCS';

export interface SocialPost {
  id: string;
  handle: string;
  authorName: string;
  verified: boolean;
  outlet: SocialOutlet;
  text: string;
  likes: number;
  reposts: number;
  /** ISO 8601 no calendário do jogo (nunca o relógio real). */
  timestamp: string;
  sentiment: 'positive' | 'neutral' | 'negative';
}

export interface ScheduledFollowUp {
  templateId: string;
  dueWeek: number;
  subjectId: string | null;
}

// ───────────────────────── Partida ao vivo ─────────────────────────

export type Side = 'CT' | 'T';
/** 0 = time do usuário (ou mandante), 1 = adversário. */
export type TeamSlot = 0 | 1;
export type SiteId = 'A' | 'B';
export type BestOf = 1 | 3 | 5;

export interface MatchSquad {
  team: FMTeam;
  /** Exatamente 5 titulares. */
  players: FMPlayer[];
}

export interface TacticalPlan {
  name: string;
  /** Ritmo do lado T. */
  pace: 'explosive' | 'default' | 'slow';
  siteFocus: 'A' | 'B' | 'mid' | 'balanced';
  /** Postura do lado CT. */
  ctSetup: 'default' | 'aggressive' | 'stack_a' | 'stack_b' | 'retake';
  /** Investimento em granadas, 0 a 100. */
  utilityUsage: number;
  /** Estrela rival que o time estudou. Ela rende menos; as outras ganham espaço. */
  antiStratTargetId: string | null;
  ecoPolicy: 'disciplined' | 'balanced' | 'gambler';
}

export type TimeoutCallType = 'calm_tilt' | 'anti_strat' | 'pace_switch' | 'force_gamble';

export interface TimeoutEffect {
  type: TimeoutCallType;
  slot: TeamSlot;
  roundsLeft: number;
  /** Só no anti_strat: quem está sendo caçado. */
  targetId: string | null;
}

export interface TimeoutLog {
  slot: TeamSlot;
  type: TimeoutCallType;
  /** Chamado antes deste round. */
  beforeRound: number;
  coachName: string;
  speech: string;
}

export interface TimeoutResult {
  match: LiveMatchState;
  accepted: boolean;
  /** Explicação para a UI quando recusado, ou o discurso do técnico quando aceito. */
  message: string;
}

export interface VetoStep {
  slot: TeamSlot | null;
  action: 'ban' | 'pick' | 'decider';
  map: MapId | null;
}

export interface VetoState {
  bestOf: BestOf;
  teamIds: [string, string];
  steps: VetoStep[];
  /** Índice do próximo passo. Igual a steps.length quando terminou. */
  current: number;
  remaining: MapId[];
  /** Mapas a jogar, em ordem. pickedBy null = decider. */
  maps: { map: MapId; pickedBy: TeamSlot | null }[];
  done: boolean;
}

export interface MapNode {
  id: string;
  label: string;
  x: number;
  y: number;
  kind: 'spawn_ct' | 'spawn_t' | 'site' | 'mid' | 'connector' | 'lane';
  /** Raio da área caminhável, para a UI desenhar o piso. */
  radius: number;
  /** Só a Nuke usa: andar de baixo. */
  level: 'upper' | 'lower';
}

export interface MapLink {
  from: string;
  to: string;
  /** Largura do corredor em unidades do radar. */
  width: number;
}

/**
 * Mapa tático em coordenadas 0..100 (origem no canto superior esquerdo, y para baixo).
 * Desenho sugerido: links como traços grossos, nodes como círculos e sites destacados por cima.
 */
export interface MapGeometry {
  id: MapId;
  label: string;
  nodes: Record<string, MapNode>;
  links: MapLink[];
  spawns: { CT: string; T: string };
  sites: Record<SiteId, string>;
  mid: string;
  /** Caminhos do T até cada objetivo, como listas de ids de nodes vizinhos. */
  tRoutes: Record<SiteId, string[][]>;
  /** Posições de defesa do CT por região do mapa. */
  ctHolds: Record<SiteId | 'mid', string[]>;
  /** Vantagem do lado CT em pontos percentuais de round (negativo favorece o T). */
  ctBias: number;
}

export type WeaponId =
  | 'glock' | 'usp' | 'p250' | 'deagle' | 'mac10' | 'mp9' | 'galil' | 'famas' | 'ak47' | 'm4a1s' | 'awp';

export interface RadarPlayerState {
  playerId: string;
  nick: string;
  slot: TeamSlot;
  side: Side;
  x: number;
  y: number;
  /** Direção da mira em graus, 0 = direita, sentido horário. */
  angle: number;
  alive: boolean;
  hp: number;
  weapon: WeaponId;
  hasBomb: boolean;
}

export interface RadarUtility {
  type: 'smoke' | 'flash' | 'molotov' | 'he';
  side: Side;
  x: number;
  y: number;
  radius: number;
}

export interface KillEvent {
  frame: number;
  killerId: string;
  victimId: string;
  assisterId: string | null;
  weapon: WeaponId;
  headshot: boolean;
  isOpening: boolean;
  /** Vingou um companheiro morto há instantes. */
  isTrade: boolean;
  killerX: number;
  killerY: number;
  victimX: number;
  victimY: number;
}

export type RoundPhase = 'freeze' | 'default' | 'contact' | 'execute' | 'plant' | 'postplant' | 'clutch' | 'end';

export interface RadarBombState {
  status: 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';
  x: number;
  y: number;
  site: SiteId | null;
}

export interface RadarFrame {
  index: number;
  phase: RoundPhase;
  /** Relógio de round mm:ss (ou da bomba, depois do plant). */
  clock: string;
  players: RadarPlayerState[];
  utility: RadarUtility[];
  bomb: RadarBombState;
  kills: KillEvent[];
}

export type BuyType = 'pistol' | 'eco' | 'force' | 'full';
export type RoundEndReason = 'elimination' | 'bomb_exploded' | 'bomb_defused' | 'time_expired';

export interface RoundLog {
  number: number;
  /** Lado do slot 0 neste round. */
  userSide: Side;
  winner: TeamSlot;
  winnerSide: Side;
  reason: RoundEndReason;
  /** Placar após o round. */
  score: [number, number];
  buys: [BuyType, BuyType];
  equipment: [number, number];
  site: SiteId | null;
  planted: boolean;
  kills: KillEvent[];
  clutch: { playerId: string; versus: number } | null;
  /** 8 keyframes para a UI interpolar. */
  frames: RadarFrame[];
  narration: string;
}

export interface LiveScoreboardRow {
  playerId: string;
  nick: string;
  photoUrl: string | null;
  country: string;
  role: PlayerRole;
  slot: TeamSlot;
  rounds: number;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  damage: number;
  kastRounds: number;
  openingKills: number;
  openingDeaths: number;
  clutches: number;
  multiKills: number;
  // Derivados, recalculados a cada round:
  adr: number;
  kast: number;
  hsPct: number;
  /** Aproximação pública do Rating 2.1 (ver `rating21`). */
  rating: number;
}

export interface LivePlayerState {
  playerId: string;
  money: number;
  weapon: WeaponId;
  armor: boolean;
  /** 0 = zen, 100 = tiltado. */
  tilt: number;
}

export interface LiveTeamState {
  teamId: string;
  name: string;
  tag: string;
  logoUrl: string;
  coachName: string;
  squad: FMPlayer[];
  chemistry: number;
  mapMastery: number;
  plan: TacticalPlan;
  players: LivePlayerState[];
  /** Derrotas acumuladas para o loss bonus (0 a 4). */
  lossCount: number;
  timeoutsLeft: number;
  /** Rounds perdidos em sequência. */
  losingStreak: number;
  /** Quantas vezes atacou cada bomb: o adversário aprende. */
  siteHistory: Record<SiteId, number>;
}

export interface LiveMatchState {
  id: string;
  mapId: MapId;
  isLan: boolean;
  status: 'live' | 'finished';
  rngState: number;
  score: [number, number];
  /** Lado inicial do slot 0. */
  startSide: Side;
  /** Lado do slot 0 no próximo round. */
  currentSide: Side;
  /** Número do próximo round, a partir de 1. */
  roundNumber: number;
  overtimes: number;
  teams: [LiveTeamState, LiveTeamState];
  effects: TimeoutEffect[];
  timeouts: TimeoutLog[];
  rounds: RoundLog[];
  scoreboard: LiveScoreboardRow[];
  winner: TeamSlot | null;
  mvpId: string | null;
}

export interface MapSummary {
  map: MapId;
  score: [number, number];
  overtimes: number;
  winner: TeamSlot;
  mvpId: string;
  scoreboard: LiveScoreboardRow[];
}

/** Resultado de uma série, sem os keyframes. É o que a carreira guarda. */
export interface MatchResult {
  fixtureId: string;
  teamIds: [string, string];
  bestOf: BestOf;
  isLan: boolean;
  mapsWon: [number, number];
  winner: TeamSlot;
  maps: MapSummary[];
  /** Estatística agregada da série. */
  scoreboard: LiveScoreboardRow[];
  mvpId: string;
}

// ───────────────────────── Mercado ─────────────────────────

export interface Scout {
  id: string;
  name: string;
  region: Region;
  /** 1 a 99: quanto maior, mais rápido a névoa baixa. */
  skill: number;
  weeklyCost: number;
  /** Observando agora. null = disponível. */
  assignment: { kind: 'region'; region: Region } | { kind: 'player'; playerId: string } | null;
}

export interface ScoutReport {
  playerId: string;
  region: Region;
  scoutId: string;
  weeksObserved: number;
  /** 1 = só ouvimos falar. 0 = sabemos tudo. */
  uncertainty: number;
  ovrRange: Range;
  potentialRange: Range;
  attributeRanges: Record<SkillKey, Range>;
  /** null até a névoa baixar o suficiente para ler a pessoa. */
  personality: Record<PersonalityKey, number> | null;
  revealedTraits: string[];
  verdict: string;
}

export interface ContractOffer {
  salary: number;
  buyout: number;
  majorBonus: number;
  promisedRole: PlayerRole;
  /** Duração em temporadas, 1 a 3. */
  seasons: number;
}

export interface NegotiationLogEntry {
  speaker: 'club' | 'player';
  text: string;
}

export interface NegotiationSession {
  id: string;
  playerId: string;
  /** null para free agent. */
  fromTeamId: string | null;
  kind: 'transfer' | 'free_agent' | 'renewal';
  status: 'open' | 'accepted' | 'collapsed' | 'signed';
  /** Quanto o clube atual cobra. 0 para free agent e renovação. */
  transferFee: number;
  /** 0 a 100. Zerou, a conversa acabou. */
  patience: number;
  /** O que o agente está pedindo agora (vira a contraproposta). */
  demand: ContractOffer;
  lastOffer: ContractOffer | null;
  /** 0 a 100: satisfação com a última proposta. Aceita a partir de 60. */
  interest: number;
  rounds: number;
  log: NegotiationLogEntry[];
}

export interface AcademyProspect {
  /** Aponta para CareerState.players. */
  playerId: string;
  joinedSeason: number;
  joinedWeek: number;
  /** Potencial sob névoa: a UI nunca deve ler player.potential diretamente aqui. */
  potentialRange: Range;
  uncertainty: number;
  /** 0 a 100: pronto para o time principal. */
  readiness: number;
}

// ───────────────────────── Calendário e torneios ─────────────────────────

export type StageId =
  | 'open_qualifier' | 'regional_league' | 'bootcamp' | 'rmr' | 'major_prep'
  | 'major_swiss' | 'major_playoffs' | 'challenger_cup';

export interface CalendarEvent {
  week: number;
  stage: StageId;
  title: string;
  description: string;
  /** Rodadas do torneio disputadas nesta semana. */
  rounds: number[];
  isLan: boolean;
  region: Region;
  status: 'upcoming' | 'current' | 'done' | 'missed';
}

export interface TournamentEntry {
  teamId: string;
  wins: number;
  losses: number;
  /** Saldo de mapas, critério de desempate. */
  mapDiff: number;
  status: 'alive' | 'advanced' | 'eliminated';
  opponents: string[];
}

export interface Fixture {
  id: string;
  stage: StageId;
  round: number;
  label: string;
  teamIds: [string, string];
  bestOf: BestOf;
  isLan: boolean;
  isUserMatch: boolean;
  /** null enquanto não foi jogada. */
  winnerId: string | null;
  mapScore: [number, number] | null;
}

export interface TournamentState {
  id: string;
  name: string;
  stage: StageId;
  format: 'swiss' | 'round_robin' | 'single_elim';
  round: number;
  totalRounds: number;
  /** Suíço: vitórias para avançar e derrotas para cair. 0 nos outros formatos. */
  winsToAdvance: number;
  lossesToExit: number;
  /** Pontos corridos: quantos avançam. */
  advanceCount: number;
  entries: TournamentEntry[];
  fixtures: Fixture[];
  finished: boolean;
  championId: string | null;
  prizePool: number;
}

export type StageOutcome = 'pending' | 'advanced' | 'eliminated' | 'champion' | 'skipped';

export interface TrainingPlan {
  intensity: 'rest' | 'normal' | 'hard';
  mapFocus: MapId | null;
}

export interface BootcampOptions {
  location: 'home' | 'europe';
  intensity: 'light' | 'balanced' | 'brutal';
  mapFocus: MapId;
}

export interface MatchHistoryEntry {
  season: number;
  week: number;
  stage: StageId;
  label: string;
  opponentId: string;
  won: boolean;
  mapsWon: [number, number];
  mapScores: { map: MapId; score: [number, number] }[];
  mvpId: string;
}

export interface SeasonSummary {
  season: number;
  finish: string;
  wins: number;
  losses: number;
  finalRank: number;
  majorChampionId: string | null;
  goalReached: boolean;
}

export interface FinanceEntry {
  season: number;
  week: number;
  label: string;
  amount: number;
}

export interface CareerState {
  version: 2;
  seed: number;
  rngState: number;
  /** Contador para ids determinísticos. */
  nextId: number;
  scenarioId: ScenarioId;
  twist: WeeklyTwist | null;
  managerName: string;
  status: 'active' | 'fired' | 'season_over';
  season: number;
  week: number;
  userTeamId: string;
  teams: Record<string, FMTeam>;
  players: Record<string, FMPlayer>;
  /** Times ordenados pelo ranking mundial. */
  rankingIds: string[];
  freeAgentIds: string[];
  calendar: CalendarEvent[];
  /** Torneio que o usuário disputa agora (ou acabou de disputar). */
  tournament: TournamentState | null;
  /** O Major rolando sem o usuário, para ele acompanhar pela TV. null quando o usuário está nele. */
  worldMajor: TournamentState | null;
  /** Como o usuário saiu de cada fase da temporada. */
  stageOutcomes: Partial<Record<StageId, StageOutcome>>;
  /** Partida do usuário esperando ser jogada. */
  pendingFixture: Fixture | null;
  plan: TacticalPlan;
  training: TrainingPlan;
  /** 0 a 100. Vira fadiga em partida e baixa com o tempo. */
  jetlag: number;
  lastBootcampWeek: number | null;
  inbox: InboxEvent[];
  followUps: ScheduledFollowUp[];
  feed: SocialPost[];
  scouts: Scout[];
  reports: Record<string, ScoutReport>;
  negotiations: NegotiationSession[];
  academy: AcademyProspect[];
  history: MatchHistoryEntry[];
  finances: FinanceEntry[];
  seasons: SeasonSummary[];
  majorChampionId: string | null;
}

export interface CreateCareerOptions {
  scenarioId: ScenarioId;
  customOrgName?: string;
  customOrgTag?: string;
  managerName: string;
  seed?: number;
  /** Clube real a comandar. Só vale nos cenários com `pickClub`; sem ele, a engine sorteia um. */
  teamId?: string;
}

// ───────────────────────── Compartilhamento, planos e saves ─────────────────────────

export type ShareCardKind = 'breaking_news' | 'major_champion' | 'locker_room_drama' | 'sacked' | 'weekly_challenge';

/** Tudo que o canvas da UI precisa para desenhar o PNG. */
export interface ShareCardData {
  kind: ShareCardKind;
  kicker: string;
  headline: string;
  subline: string;
  teamName: string;
  teamTag: string;
  logoUrl: string;
  colors: [string, string];
  hero: { nick: string; photoUrl: string | null; statLabel: string; statValue: string } | null;
  stats: { label: string; value: string }[];
  /** Código que recria o mesmo mundo para quem recebe o card. */
  seedCode: string;
  shareText: string;
  hashtags: string[];
}

export type PlanId = 'free' | 'pro_monthly' | 'founder_lifetime';

export interface FeatureFlags {
  maxSaveSlots: number;
  unlockedScenarios: ScenarioId[];
  advancedScouting: boolean;
  databaseEditor: boolean;
  rankedWeekly: boolean;
  cloudSaves: boolean;
  orgCosmetics: boolean;
}

export interface PlanDef {
  id: PlanId;
  name: string;
  priceBRL: number;
  billing: 'none' | 'monthly' | 'one_time';
  pitch: string;
  perks: string[];
  features: FeatureFlags;
}

export interface ProTierState {
  plan: PlanId;
  /** Nesta etapa não existe cobrança: só 'default' ou 'preview' local. */
  source: 'default' | 'preview';
}

export interface SaveSlotMeta {
  slotId: string;
  label: string;
  scenarioId: ScenarioId;
  managerName: string;
  teamName: string;
  teamTag: string;
  season: number;
  week: number;
  worldRank: number;
  savedAt: string;
}
