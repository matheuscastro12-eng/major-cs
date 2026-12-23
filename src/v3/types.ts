// Contrato de dados da Cabine V3. A UI só depende deste arquivo, de data/ e de engine/.
import type { ArenaPressure, VenueThemeId } from './data/tournaments.ts';
import type { SoloMatchTrack } from './engine/solo/types.ts';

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

/** Visão entre pontos dos corredores, gravada por scripts/bake-sight3d.ts e lida por engine/sight.ts. */
export interface MapSight {
  /** Amostras em cada corredor "Origem|Destino", na ordem dos bits. */
  lanes: Record<string, number>;
  /** Base64, um bit por par: já se veem. */
  clear: string;
  /** Base64, um bit por par: se veem se cada um abrir poucos passos. */
  open: string;
}

/** Dois jogadores que vão se encontrar: abrem o ângulo e trocam tiro. */
export interface LiveContact {
  /** Índices de units. */
  tr: number;
  ct: number;
  /** Segundos até a próxima troca. */
  in: number;
  /** Trocas que ainda cabem neste contato. */
  left: number;
  /** Tiro às cegas: o contato já nasceu com smoke no meio. */
  smoked?: boolean;
}

export interface MapMeta {
  map: string;
  displayName: string;
  vertices: number;
  triangles: number;
  hasLowerRadar: boolean;
  /** Existe <mapa>_visual.glb, gerado por scripts/optimize-source2-map.ts. */
  visual?: boolean;
  /** Sem a tabela, o combate olha só a distância. */
  sight?: MapSight;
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

export type VetoFormat = 'BO1' | 'BO3' | 'BO5';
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

/** Estilos que uma carta do Ultimate Team leva para a partida. Efeitos em engine/playStyles.ts. */
export type PlayStyleId = 'ONE_TAPPER' | 'ICE_VEINS' | 'SMOKE_CRIMINAL' | 'IGL_MASTERMIND' | 'FLASH_ARCHITECT' | 'CLUTCH_MINISTER';

/** Entrosamento de um lado, em pontos percentuais por situação de duelo. */
export interface TeamworkBonus {
  tradeKillBonus: number;
  flashAssistBonus: number;
  /** Último vivo contra dois ou mais. */
  clutchBonus?: number;
}

export type EmotionalState = 'ON_FIRE' | 'FOCO' | 'TENSO' | 'TILTADO';

/** Acumulado da partida, base do resumo HLTV. */
export interface UnitMatchStats {
  damage: number;
  headshots: number;
  /** Rounds com abate, assistência, sobrevivência ou troca. */
  kastRounds: number;
  openingKills: number;
  openingDeaths: number;
  /** Rounds com dois abates ou mais. */
  multiKillRounds: number;
  clutchesWon: number;
  /** Rounds seguidos morrendo sem abate. */
  deathStreak: number;
  /** Só aparecem depois do primeiro: partidas antigas não têm estes campos. */
  flashAssists?: number;
  awpKills?: number;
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
  /** Dia bom ou ruim nesta partida, em pontos de skill. */
  form?: number;
  /** Sem idade, a pressão da arena é neutra para o jogador. */
  age?: number;
  /** Quanto um golpe ruim pesa no humor. Sem ele, 1. */
  tiltFactor?: number;
  /** Pesam conforme a situação do duelo. Sem eles, só o skill conta. */
  attributes?: PlayerAttributes;
  /** -100 (tiltado) a +100 (pegando fogo). */
  tilt: number;
  emotionalState: EmotionalState;
  stats: UnitMatchStats;
  playStyles?: PlayStyleId[];
}

export type CtSetup = '2-1-2' | '1-3-1' | 'AGGRESSIVE_INFO' | 'RETAKE_HEAVY';
export type TrSetup = 'DEFAULT_CONTROL' | 'FAST_EXEC' | 'SPLIT_MID' | 'LURK_PRESSURE';

/** O que o técnico preparou para um mapa e o time leva para dentro do servidor. */
export interface TeamBoard {
  /** Só os lados que o técnico mexeu: jogador → landmark. Nos outros o IGL varia como nas demos. */
  spots?: Partial<Record<Side, Record<string, string>>>;
  ctSetup?: CtSetup;
  trSetup?: TrSetup;
  /** Dono de cada bomb. */
  anchors?: { A: string | null; B: string | null };
  /** Proficiências treinadas, 0..100. */
  drills?: { utility: number; retake: number; antiEco: number };
  /** O que o time trabalhou para esta partida, com a vantagem em logit quando a situação aparece. */
  focus?: { topic: MatchTopic; logit: number };
}

export type CoachTimeoutSpeech = 'ACALMAR' | 'COBRAR' | 'MOTIVAR' | 'AJUSTE_FRIO';
export type LiveQuickCall = 'ROTACIONAR' | 'FAKE' | 'SEGURAR_BOMB' | 'SAVE';
/** FULL compra completo ou guarda; FORCE gasta o que tiver; ECO não compra. */
export type BuyType = 'FULL' | 'FORCE' | 'ECO';

/** Forma de jogar do time inteiro. */
export type TeamStyle = 'PADRAO' | 'AGRESSIVO' | 'LENTO' | 'ANTI_STRAT';
export type CoachEconomy = 'AGRESSIVA' | 'EQUILIBRADA' | 'CONSERVADORA';
export interface CoachPlan { style: TeamStyle; economy: CoachEconomy }
export type CoachDecisionKind = 'SEQUENCIA' | 'PISTOL_PERDIDO' | 'INTERVALO' | 'POINT_CONTRA' | 'POINT_NOSSO' | 'ESTRELA';
export type CoachChoice =
  | 'ESFRIAR' | 'VIRAR_CHAVE' | 'COBRAR' | 'FORCAR' | 'GUARDAR' | 'DEIXAR_IGL' | 'DETALHE' | 'CONTROLE' | 'GRUPO'
  | 'SIMPLES' | 'TUDO_OU_NADA' | 'SURPRESA' | 'FECHAR' | 'PRESSAO' | 'ACALMAR' | 'CONVERSAR' | 'PROTEGER' | 'CONFIAR';
/** O jogo pede uma decisão ao técnico entre dois rounds. */
export interface CoachDecision {
  kind: CoachDecisionKind;
  /** Round que acabou de terminar. */
  round: number;
  /** Jogador em questão, quando a decisão é sobre um só. */
  unitId?: string;
}
/** O banco do usuário na partida contra a casa. Ausente na carreira solo, no PvP e em partida salva antes dele. */
export interface CoachState {
  plans: Record<Side, CoachPlan>;
  rivalStyle: TeamStyle;
  /** Primeiro round do rival com o estilo atual. */
  rivalSince: number;
  /** Ordem de compra do próximo round. null = conforme a postura. */
  buy: BuyType | null;
  /** Pontos percentuais por round deixados pelas decisões. */
  boosts: { pp: number; from: number; until: number }[];
  /** Rounds vencidos e perdidos com cada estilo. */
  record: Partial<Record<TeamStyle, [number, number]>>;
  log: { round: number; kind: CoachDecisionKind; choice: CoachChoice; by: 'TECNICO' | 'ASSISTENTE'; pp: number; failed: boolean }[];
  /** Esperando resposta agora. Sem resposta até o round começar, decide o assistente. */
  pending: CoachDecision | null;
  /** Já escolhida, espera o fim do round sair da tela. */
  due: CoachDecision | null;
  lastRound: number;
}

/** Decisões tomadas antes do round. Lado sem ordem compra como a IA. */
export interface RoundOrders {
  buy?: Partial<Record<Side, BuyType>>;
  /** Execução do TR. Sem ela, vale o plano do usuário ou um sorteio. */
  trPlanId?: string | null;
}

export interface VenueContext {
  venueId: VenueThemeId;
  arenaLabel: string;
  city: string;
  crowdSize: number;
  pressure: ArenaPressure;
  /** Nome do campeonato, sem a fase. */
  event?: string;
  /** Mata-mata ou jogo que vale a taça. */
  stakes?: 'PLAYOFF' | 'FINAL';
  major?: boolean;
  /** Série de mais de um mapa: qual é este e quantos cada lado já levou. */
  series?: { bestOf: number; map: number; user: number; opponent: number };
}

export interface LiveComm {
  id: string;
  round: number;
  clock: string;
  speaker: 'CASTER' | 'IGL' | 'TORCIDA';
  text: string;
}

export interface RoundKill {
  /** Segundos desde o começo do round. */
  t: number;
  killerId: string;
  victimId: string;
  assistId: string | null;
  weapon: WeaponId;
  headshot: boolean;
  /** A vítima foi vingada em até 5 segundos. */
  traded: boolean;
}

/** Instantâneo do round. units segue a ordem de LiveMatchState.units: [x, y, z, hp], hp 0 = morto. */
export interface ReplayFrame {
  t: number;
  units: [x: number, y: number, z: number, hp: number][];
}

export type HighlightKind = '3K' | '4K' | 'ACE' | 'CLUTCH';

export interface HighlightClip {
  id: string;
  round: number;
  mapId: MapId;
  kind: HighlightKind;
  /** Pronto para exibir: "ACE de donk". */
  label: string;
  playerId: string;
  nick: string;
  /** Lado do jogador naquele round. */
  side: Side;
  /** Lado de cada unidade naquele round, na ordem dos frames. */
  unitSides: Side[];
  kills: RoundKill[];
  /** Em ordem de tempo, um por segundo e um em cada abate. */
  frames: ReplayFrame[];
}

export type MatchFeatKind = 'NOSCOPE' | 'DEFUSE_NINJA';

/** Lance que só o mini-game sabe contar: a simulação não registra noscope nem quem desarmou. */
export interface MatchFeat {
  round: number;
  kind: MatchFeatKind;
  playerId: string;
  nick: string;
  /** Bomb do defuse. */
  site?: 'A' | 'B';
  /** Onde o jogador estava, em coordenadas da cena. */
  at?: [x: number, y: number, z: number];
}

export type RoundPhase = 'setup' | 'execute' | 'postplant' | 'ended';
export type RoundEndReason = 'ELIMINACAO' | 'BOMBA' | 'DEFUSE' | 'TEMPO';

export interface RoundResult {
  round: number;
  winner: 'USER' | 'OPPONENT';
  winnerSide: Side;
  reason: RoundEndReason;
  /** O que o round teve. Ausente em save antigo. */
  facts?: RoundFacts;
}

export interface RoundFacts {
  /** Lado do usuário. */
  side: Side;
  /** Bomb atacado. */
  site: 'A' | 'B';
  planted: boolean;
  /** Primeiro abate do round. */
  opener?: { killerId: string; victimId: string; mine: boolean };
  /** Mortes do usuário, e quantas foram vingadas. */
  fallen: number;
  avenged: number;
  /** Lado de pistola na mão contra compra cheia. */
  eco?: Side;
}

/** Situações em que uma partida se decide. SITE_A e SITE_B: defesa daquele bomb antes do plant. */
export type MatchTopic = 'RETAKE' | 'POSTPLANT' | 'EXECUTE' | 'SITE_A' | 'SITE_B' | 'OPENING' | 'TRADES' | 'ANTI_ECO';
export interface TopicTally { won: number; total: number }
export type TopicTallies = Partial<Record<MatchTopic, TopicTally>>;

export interface LiveMatchState {
  replayFrame?: ReplayFrame;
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
  /** Contatos abertos. A cena posiciona os dois antes do tiro. */
  contacts?: LiveContact[];
  finished: boolean;
  winner?: 'USER' | 'OPPONENT';

  // Estado interno da simulação.
  roundPhase: RoundPhase;
  /** Relógio em que o TR sai do setup para a execução. */
  executeAtClockSec: number;
  /** A execução já começou, mas as granadas esperam o time chegar perto do bomb. */
  utilityPending?: boolean;
  /** Plano que o lado TR executa neste round (do usuário ou do adversário). */
  roundPlanId: string;
  targetSite: 'A' | 'B';
  /** Setup de CT sorteado das demos neste round, ex. "3A-1M-1B". Ausente em save antigo e na cena do round 14. */
  ctSetupLabel?: string | null;
  /** Strat de TR sorteada das demos, ex. "A rápido • split". null quando vale um plano escolhido ou uma chamada. */
  trStratLabel?: string | null;
  ctRotated: boolean;
  /** Valor de c4TimerSec em que o CT decide entre retomar e salvar. null = já decidiu. */
  retakeAtC4Sec: number | null;
  plantProgressSec: number;
  defuseProgressSec: number;
  /** Quem está com a mão na bomba. null = ninguém. */
  defuserId?: string | null;
  /** O CT soltou o defuse e segura o ângulo por estes segundos, esperando o TR que ouviu o clique. */
  defuseHoldSec?: number;
  /** Toques falsos já dados neste round. */
  defuseTaps?: number;
  /** O TR desistiu do round e guarda as armas. */
  trSaving?: boolean;
  /** Dois CTs saíram para caçar o TR que guardou a arma. */
  ctHunting?: boolean;
  /** A retomada parou de esperar os companheiros. */
  retakeGo?: boolean;
  /** Segundo do round em que cada lado para de respeitar a mira do outro e abre os ângulos. */
  braveAtSec?: Record<Side, number>;
  /** Zona do mapa que briga primeiro neste round: nas outras, os dois lados esperam mais. */
  firstZone?: 'A' | 'M' | 'B';
  /** Alguém já saiu para buscar a primeira briga, e quem foi. */
  firstFightSought?: boolean;
  /** Fila da execução: quem está esperando e quem já saiu. */
  queue?: { line: 'MARCH' | 'ENTRY'; waiting: string[]; gone: string[] };
  openerId?: string | null;
  /** Segundos até alguém trocar de posição enquanto o round está parado. */
  shuffleInSec?: number;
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

  // Psicologia, comunicação e replay.
  venueContext?: VenueContext;
  /** Mais recente primeiro. */
  liveComms: LiveComm[];
  /** Pontos percentuais do anti-strat, na mesma escala de tacticalBonus. */
  antiStratBonus: number;
  antiStratLabel: string | null;
  /** Entrosamento do usuário. A carreira de técnico e o Ultimate Team preenchem. */
  teamwork?: TeamworkBonus;
  /** O mesmo para o adversário. Só o Ultimate Team preenche. */
  rivalTeamwork?: TeamworkBonus;
  /** Livro de táticas do usuário neste mapa, em pontos percentuais por situação. */
  playbook?: { ct: number; tr: number; pistol: number; antiEco: number };
  /** Prancheta, livro e treino do usuário neste mapa. */
  board?: TeamBoard;
  /** 0 = sem psicólogo. */
  psychologistLevel: number;
  /** Pontos percentuais da fala do coach enquanto coachSpeechRounds > 0. */
  coachSpeechBonus: number;
  coachSpeechRounds: number;
  /** Pontos percentuais a favor do usuário só no round atual (momentos-chave da carreira solo). */
  roundBonus?: number;
  lastSpeechRound: number | null;
  coach?: CoachState;
  /** Chamada rápida em vigor neste round. */
  quickCall: { side: Side; call: LiveQuickCall } | null;
  /** Jogador sozinho contra dois ou mais. */
  clutch: { unitId: string; against: number } | null;
  /** Lado em eco contra compra cheia neste round. */
  ecoSide: Side | null;
  roundKills: RoundKill[];
  roundElapsedSec: number;
  replayBuffer: ReplayFrame[];
  /** Mais recente primeiro. */
  highlights: HighlightClip[];
  commSeq: number;
  /** Lances de mini-game dignos de grafite. */
  feats?: MatchFeat[];
  /** Rounds em que o mini-game de clutch já foi oferecido, na carreira de técnico e nos Squad Battles. */
  minigameRounds?: number[];
  /** Só na carreira solo: quem é o jogador e quais momentos-chave já aconteceram. */
  solo?: SoloMatchTrack;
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
