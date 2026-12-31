// Contrato de dados da Cabine V3. A UI só depende deste arquivo, de data/ e de engine/.
import type { CrestLook } from './data/crest.ts';
import type { Play } from './data/plays.ts';
import type { ArenaPressure, VenueThemeId } from './data/tournaments.ts';
import type { DemoLog } from './engine/cs/demo.ts';
import type { Sim, Stage } from './engine/cs/state.ts';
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
  /** O mundo da engine (engine/cs), quando está carregado: com ele a partida anda e atira no mapa de verdade. */
  stage?: Stage;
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
export type LethalNade = Extract<UtilityId, 'molotov' | 'he'>;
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
  /** O escudo que a pessoa desenhou. */
  crest?: CrestLook;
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
  /** A arma na mão de quem matou. */
  weapon: WeaponId;
  /** Quando quem matou foi a granada, e não a arma. */
  nade?: LethalNade;
  /** Quem matou foi a explosão da C4: ninguém leva o abate. */
  bomb?: true;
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
/** O entrosamento da carreira: além da média, o de cada dupla. Chave "id|id", em ordem alfabética. */
export interface CareerTeamwork extends TeamworkBonus {
  /** Pontos percentuais de troca de cada dupla. */
  duos?: Record<string, number>;
  /** Pontos de clareza que a química soma à chamada, por jogador, de -6 a 6. */
  hear?: Record<string, number>;
  /** Trocas de abate feitas entre os dois neste mapa. */
  trades?: Record<string, number>;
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
  /** Pé do jogador nas unidades da cena, quando a engine está no comando. Sem ela, vale o corredor. */
  pos?: { x: number; y: number; z: number };
  /** Metros a pé dele até cada bomb, contornando parede, quando a engine está no comando. Sem ela, vale o corredor. */
  siteM?: { A: number; B: number };
  /** Corre da explosão para este callout. */
  fleeing?: string;
  /** Contra gente: ninguém do time de quem assiste o tem à vista agora, e o lugar dele é desconhecido. */
  unseen?: boolean;
}

/** Quanto o time sabe de uma jogada: crua erra o tempo e perde granada; ensaiada sai como o combinado; afiada entra junto. */
export type PlayMastery = 'RAW' | 'DRILLED' | 'SHARP';

/** Uma jogada do livro, como o time a leva para o mapa. O que ela é está em data/plays.ts. */
export interface BoardPlay {
  id: string;
  mastery: PlayMastery;
  /** Quanto o IGL a chama a mais do que as outras do mesmo lado. Sem ele, 1. */
  weight?: number;
  /** Quem joga em cada posição, quando o técnico trocou. */
  who?: Partial<Record<PlayerRole, string>>;
  /** Onde cada posição espera, quando o técnico arrastou. */
  spots?: Partial<Record<PlayerRole, string>>;
}

export type PlayBeat = 'EARLY' | 'DOOR' | 'OUT' | 'BACK' | `DOOR${number}`;

/**
 * Como a jogada saiu em campo. `asked` e `out`: as granadas dela cuja hora chegou, e as que foram para o lugar. `late`: de TR,
 * quantos segundos depois do primeiro o último saiu. `dropped`: o banco mandou outra coisa no meio, e ela não terminou.
 */
export interface PlayRun { mastery: PlayMastery; asked: number; out: number; late?: number; dropped?: true }
/** O que uma jogada fez num mapa: rounds, granadas, saídas com alguém atrasado e, na carreira, o domínio antes e depois. */
export interface PlayRow { id: string; mastery?: PlayMastery; total: number; won: number; asked: number; out: number; late: number; from?: number; to?: number }

/** A jogada que o time chamou neste round, e a posição de cada um nela. */
export interface PlayCall {
  id: string;
  side: Side;
  mastery: PlayMastery;
  /** Quanto ela vem se repetindo, de zero a três: soma um no round em que sai e vai sumindo nos outros. */
  times: number;
  /** Eles já esperam o time no bomb dela. */
  awaited?: true;
  /** Jogador → posição na jogada. */
  men: Record<string, PlayerRole>;
  /** O que dela já aconteceu: as granadas da largada, as da porta, quem avançou saiu e voltou. */
  done?: Partial<Record<PlayBeat, true>>;
  /** O banco mandou outra coisa no meio do round. */
  dropped?: true;
  /** Quem escolheu foi o banco, no intervalo. */
  picked?: true;
  /** O que a partida viu dela: as granadas que já voaram, até qual ela olhou, quantas já deviam ter saído, quando isso mudou e o atraso da saída. */
  seen?: { nades: number[]; last: number; asked: number; at: number; late?: number };
}

/** O que o técnico preparou para um mapa e o time leva para dentro do servidor. */
export interface TeamBoard {
  /** O livro do mapa, dos dois lados. O IGL sorteia entre as jogadas dele. */
  plays?: BoardPlay[];
  /** As jogadas deste mapa que o técnico desenhou: o id delas não está no catálogo da casa. */
  own?: Play[];
  /** Dono de cada bomb. */
  anchors?: { A: string | null; B: string | null };
  /** O que o time trabalhou para esta partida, com a vantagem em logit quando a situação aparece. */
  focus?: { topic: MatchTopic; logit: number };
  /** Quanto o time domina cada chamada do meio do round, de 0 a 100. Presente, até as quatro de sempre dependem de quem ouve. */
  drills?: Record<string, number>;
}

export type CoachTimeoutSpeech = 'ACALMAR' | 'COBRAR' | 'MOTIVAR' | 'AJUSTE_FRIO';
/** As do livro de chamadas: cada uma de um lado só, com treino próprio. */
export type BookCall =
  | 'EXECUTAR' | 'SPLIT' | 'CONTATO' | 'MEIO' | 'PICK' | 'LURK' | 'POS_CRUZADO' | 'JOGAR_BOMBA'
  | 'AVANCO' | 'CEDER' | 'INFO' | 'ROTACAO_CEDO' | 'CRUZADO' | 'DOBRAR_AWP' | 'CACAR_ECO';
export type LiveQuickCall = 'ROTACIONAR' | 'FAKE' | 'SEGURAR_BOMB' | 'SAVE' | BookCall;
/** O que a chamada mandou cada um fazer. POST: vai a um posto e fica nele. */
export type CallDuty = 'GO' | 'BAIT' | 'HOLD' | 'SAVE' | 'POST';
/** Como ele recebeu a ordem: na hora, atrasado, no meio de um duelo, sem ouvir, ou de teimosia. */
export type CallMood = 'NOW' | 'LATE' | 'DUEL' | 'DEAF' | 'STUBBORN';
export interface CallOrder {
  unitId: string;
  duty: CallDuty;
  to: string;
  /** Quem obedece no próprio tempo: como recebeu, o segundo em que sai, e o caminho que ainda não começou. */
  mood?: CallMood;
  starts?: number;
  way?: string[];
  /** Não chegou a sair: o round mudou antes. */
  lost?: true;
  /** Para onde ele volta quando a saída acaba. */
  back?: string;
}
/** Uma chamada no meio do round e o que ela causou. Alimenta a tela, o desfecho do round e o resumo da partida. */
/** O que mudou no round para o jogo perguntar ao técnico. */
export type MomentKind = 'AHEAD' | 'BEHIND' | 'SEEN';
export interface MomentOption { call: LiveQuickCall; site?: 'A' | 'B' }
/** Uma pergunta do round. `pick`: a saída escolhida, ou null quando ficou com o IGL; ausente, ninguém respondeu. */
export interface LiveAsk {
  round: number;
  /** Segundos de round em que ela abriu e em que fecha sozinha. */
  at: number;
  until: number;
  kind: MomentKind;
  options: MomentOption[];
  us: number;
  them: number;
  pick?: number | null;
  callId?: string;
}
export interface CallRecord {
  id: string;
  round: number;
  /** Segundos de round em que ela saiu. */
  at: number;
  side: Side;
  call: LiveQuickCall;
  /** Bomb para onde o time vai ou que ele fecha, e o da isca, quando há. */
  site: 'A' | 'B' | null;
  decoy: 'A' | 'B' | null;
  planted: boolean;
  orders: CallOrder[];
  /** Segundo do round em que a isca vai à prova, quando ela foi, e quem acreditou nela. */
  baitAt?: number;
  testedAt: number | null;
  fooled: string[];
  /** Adversários perto do bomb na hora da chamada, e quando o time chegou. */
  foesThen: number;
  foesThere: number | null;
  arrivedAt: number | null;
  /** O outro lado percebeu a mudança neste instante. */
  noticedAt: number | null;
  /** Desfecho do round, e as armas que voltaram para casa no save. */
  won: boolean | null;
  saved: { guns: number; value: number } | null;
  /** O próprio time chamou: era o que tinha ensaiado na semana. */
  rehearsed?: boolean;
  /** O plano da pausa entrou no lugar dela. */
  dropped?: boolean;
  /** Em que passo a do livro está e desde quando, quem puxa e quem cobre, e o segundo em que ela acabou. */
  stage?: number;
  stageAt?: number;
  star?: string;
  mate?: string;
  doneAt?: number;
  /** Quanto o outro lado já conhecia esta chamada, de 0 a 1. */
  heat?: number;
  /** 1: chamada na hora certa. -1: na errada. */
  fit?: number;
  /** Abates e baixas do time entre a chamada e o fim do round. */
  swing?: { kills: number; deaths: number };
}
/** O que o técnico pediu a um jogador só, no meio do round. */
export type GuideDuty = 'AVANCA' | 'SEGURA' | 'APOIA';
export interface UnitGuide {
  unitId: string;
  duty: GuideDuty;
  round: number;
  /** Segundos de round em que ele começa a cumprir e até quando cumpre. */
  starts: number;
  until: number;
  /** Para onde ele foi por causa disto, e o lugar dele antes. */
  to?: string;
  back?: string;
  /** Abates dele quando recebeu. */
  kills: number;
  /** Acabou: matou, caiu cumprindo, ou cumpriu até o fim. */
  over?: 'KILL' | 'DEAD' | 'KEPT';
}
/** FULL compra completo ou guarda; FORCE gasta o que tiver; ECO não compra. */
/** HALF: gasta parte do dinheiro e guarda o resto para a compra cheia do round seguinte. */
export type BuyType = 'FULL' | 'FORCE' | 'HALF' | 'ECO';

/** A chamada que abre o round, dada no freeze-time (engine/openings.ts). */
export type TrOpening = 'DEFAULT' | 'VAI_A' | 'VAI_B' | 'SPLIT_A' | 'SPLIT_B' | 'RUSH_A' | 'RUSH_B' | 'MEIO';
export type CtOpening = 'DEFAULT' | 'STACK_A' | 'STACK_B' | 'MEIO' | 'AGRESSIVO' | 'RECUADO';
export type OpeningCall = TrOpening | CtOpening;

/** Forma de jogar do time inteiro. */
export type TeamStyle = 'PADRAO' | 'AGRESSIVO' | 'LENTO' | 'ANTI_STRAT';
/** O que dá a cara de um time: abrir o round, trocar kill ou machucar com granada. */
export type StyleHabit = 'OPENING' | 'TRADE' | 'NADE';
/** Por round, somando os cinco: primeiras kills, kills de troca e dano de granada, ao lado do normal para um quinteto assim. */
export type StyleNumbers = Record<StyleHabit, { value: number; usual: number }>;
export type CoachEconomy = 'AGRESSIVA' | 'EQUILIBRADA' | 'CONSERVADORA';
export interface CoachPlan { style: TeamStyle; economy: CoachEconomy }
export type CoachDecisionKind = 'SEQUENCIA' | 'PISTOL_PERDIDO' | 'INTERVALO' | 'POINT_CONTRA' | 'POINT_NOSSO' | 'ESTRELA' | 'APOSTA';
export type CoachChoice =
  | 'ESFRIAR' | 'VIRAR_CHAVE' | 'COBRAR' | 'FORCAR' | 'GUARDAR' | 'DEIXAR_IGL' | 'DETALHE' | 'CONTROLE' | 'GRUPO'
  | 'SIMPLES' | 'TUDO_OU_NADA' | 'SURPRESA' | 'FECHAR' | 'PRESSAO' | 'ACALMAR' | 'CONVERSAR' | 'PROTEGER' | 'CONFIAR'
  | 'LARGAR' | 'INSISTIR';
/** O jogo pede uma decisão ao técnico entre dois rounds. */
export interface CoachDecision {
  kind: CoachDecisionKind;
  /** Round que acabou de terminar. */
  round: number;
  /** Jogador em questão, quando a decisão é sobre um só. */
  unitId?: string;
}
/** Como a partida do Ultimate abriu: é o que o recibo conta no fim. */
export interface CoachOpening {
  coachId: string | null;
  /** O estilo do rival no primeiro round. */
  rival: TeamStyle;
  /** Chance de ganhar o mapa antes do primeiro round, 0..1. */
  chance: number;
  /** Pontos desta chance que são do técnico, contra jogar sem nenhum. */
  points: number;
}

/** O banco do usuário na partida contra a casa. Ausente na carreira solo, no PvP e em partida salva antes dele. */
export interface CoachState {
  plans: Record<Side, CoachPlan>;
  rivalStyle: TeamStyle;
  /** Os números de onde saiu o estilo do primeiro round. null quando ele veio da ficha. Ausente em partida salva antes disto. */
  rivalNumbers?: StyleNumbers | null;
  /** Primeiro round do rival com o estilo atual. */
  rivalSince: number;
  /** Ordem de compra do próximo round. null = conforme a postura. */
  buy: BuyType | null;
  /** Jogada do livro que o banco escolheu para o próximo round de armas. Sem ela, o IGL decide. */
  play?: string | null;
  /** Pontos percentuais por round deixados pelas decisões. */
  boosts: { pp: number; from: number; until: number; choice?: CoachChoice }[];
  /** Rounds vencidos e perdidos com cada estilo. */
  record: Partial<Record<TeamStyle, [number, number]>>;
  log: { round: number; kind: CoachDecisionKind; choice: CoachChoice; by: 'TECNICO' | 'ASSISTENTE'; pp: number; failed: boolean }[];
  /** Esperando resposta agora. Sem resposta até o round começar, decide o assistente. */
  pending: CoachDecision | null;
  /** Já escolhida, espera o fim do round sair da tela. */
  due: CoachDecision | null;
  lastRound: number;
  /** Só no Ultimate. */
  opening?: CoachOpening;
}

/** Decisões tomadas antes do round. Lado sem ordem compra como a IA. */
export interface RoundOrders {
  buy?: Partial<Record<Side, BuyType>>;
  /** Execução do TR. Sem ela, vale o plano do usuário ou um sorteio. */
  trPlanId?: string | null;
  /** Forma de jogar de cada lado, para o ritmo do round. Sem ela, a do banco ou o padrão. */
  styles?: Partial<Record<Side, TeamStyle>>;
  /** A chamada de abertura de cada lado. Passa na frente do plano e do sorteio. */
  openings?: { TR?: TrOpening; CT?: CtOpening };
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
  /** O relógio da tela quando a fala saiu. Ele recomeça no plant: para medir idade, use `at`. */
  clock: string;
  /** Segundos desde o começo do round. Fala de save antigo não tem. */
  at?: number;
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
  /** O round como a engine o viveu, 30 quadros por segundo. Não entra no save: sem ele o replay sai de `frames`. */
  demo?: DemoLog | null;
  /** Replay da transmissão: a câmera fica de fora, com quem fez e quem caiu no quadro. Sem isto, é pelos olhos de quem fez. */
  outside?: true;
  /** Segundos de jogo por segundo de tela. Sem isto, 1. */
  rate?: number;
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
  /** Lado que entrou de arma barata contra compra cheia, na eco ou no force. */
  eco?: Side;
  /** A jogada que o time chamou, e se quem escolheu foi o banco. */
  play?: string;
  picked?: true;
  /** Como ela saiu. Ausente sem o 3D e quando o banco mandou outra coisa no meio. */
  run?: PlayRun;
  /** O bomb em que eles esperavam o nosso ataque com gente a mais, e quantos estavam lá. */
  waited?: { site: 'A' | 'B'; men: number };
}

/** Situações em que uma partida se decide. SITE_A e SITE_B: defesa daquele bomb antes do plant. */
export type MatchTopic = 'RETAKE' | 'POSTPLANT' | 'EXECUTE' | 'SITE_A' | 'SITE_B' | 'OPENING' | 'TRADES' | 'ANTI_ECO';
export interface TopicTally { won: number; total: number }
export type TopicTallies = Partial<Record<MatchTopic, TopicTally>>;

/**
 * De onde veio um preparo: a leitura do rival, um costume dele, o livro, a prancheta, o treino, o estilo, o banco ou uma
 * dupla. RIVAL: o que eles treinaram. PLAN: o plano para ganhar de quem é favorito.
 */
export type PrepSource = 'STUDY' | 'HABIT' | 'BOOK' | 'BOARD' | 'TRAINING' | 'STYLE' | 'BENCH' | 'DUO' | 'PEOPLE' | 'RIVAL' | 'PLAN';
/**
 * Quando ele vale. FORCE: o rival forçou a compra. AWP: a AWP deles está viva. PAUSE: round jogado logo depois de uma
 * pausa. FAKE e SPLIT: a jogada saiu. DEFEND: de CT, eles entrando. HIT_A e HIT_B: nossa entrada naquele bomb. TRADED:
 * a gente acabou de abater, e eles vêm vingar. PLAY: o round em que o time chama a jogada da ficha. STAR: contra o jogador
 * deles que o plano marca. LAST: o último round de cada metade. POINT: um dos lados a um round do mapa. MOVE: os rounds em
 * que o time joga o que o plano combinou. Os assuntos de MatchTopic valem enquanto a situação acontece.
 */
export type PrepWhen =
  | 'ALWAYS' | 'PLAY' | Side | 'PISTOL' | 'FORCE' | 'AWP' | 'PAUSE' | 'FAKE' | 'SPLIT' | 'DEFEND' | 'HIT_A' | 'HIT_B' | 'TRADED' | 'STAR' | 'LAST' | 'POINT' | 'MOVE' | MatchTopic;

/**
 * Os caminhos para ganhar de quem é favorito. CHAOS: tirar o jogo do controle. STAR: marcar o craque deles. HOME: levar
 * para o mapa ensaiado. VICE: punir um costume deles. HIDDEN: a jogada que eles nunca viram.
 */
export type UpsetPath = 'CHAOS' | 'STAR' | 'HOME' | 'VICE' | 'HIDDEN';
/**
 * O que o time combina para um round por causa do plano. SET é a jogada ensaiada no mapa: a do livro, quando ele sorteou uma.
 * De TR: RUSH corre, SLOW entra no fim do relógio. De CT: STACK aposta num bomb, PUSH avança cedo. HIDDEN é a jogada
 * guardada, dos dois lados.
 */
export interface PlanMove { kind: 'RUSH' | 'SLOW' | 'SET' | 'STACK' | 'PUSH' | 'HIDDEN'; site?: 'A' | 'B' }
/** O plano que o técnico levou para esta partida. */
export interface LivePlan {
  path: UpsetPath;
  /** STAR: quem é marcado, quem marca e o rating que ele costuma fazer. */
  starId?: string;
  markerId?: string;
  usual?: number;
  /** CHAOS: a aposta pegou neste mapa, e quanto ela vale por round quando pega. A tela só conta depois que o jogo mostra. */
  hit?: boolean;
  gain?: number;
  /** Round em que o time entendeu no que o plano deu. */
  told?: number;
  /** Round em que o técnico trocou de ideia: dali em diante o plano não vale. */
  dropped?: number;
  /** O combinado deste round. null: ele é jogado como sempre. */
  move?: PlanMove | null;
  /** Os combinados que o IGL já anunciou. */
  shown?: PlanMove['kind'][];
  /** Dias de treino que ensaiaram o plano, de quantos ele pedia. */
  rehearsed?: { done: number; of: number };
}
/** A chance antes do primeiro round, em %, e a que seria sem o plano. */
export interface MatchOdds { chance: number; without: number }
/** O que o placar fez com o favorito: SHAKEN sentiu, PAUSE parou o jogo, FIGHT brigou, CALM se achou de novo. */
export interface NerveEvent {
  round: number;
  kind: 'SHAKEN' | 'PAUSE' | 'FIGHT' | 'CALM';
  /** FIGHT: os dois que discutiram. */
  ids?: string[];
}
/** A cabeça de quem entrou favorito. */
export interface Nerves {
  /** Pressão: 100 é o time em pedaços; negativo, o placar é deles e eles jogam soltos. */
  level: number;
  log: NerveEvent[];
}
/** Uma coisa que o jogador fez antes da partida, com o momento em que ela aparece em campo. */
/** Os costumes que uma demo revela. */
export type ViceKind =
  | 'ROTACIONA_CEDO' | 'FORCA_ECO' | 'AWP_REPETE' | 'EXECUCAO_REPETIDA' | 'ENTRADA_SEM_FLASH' | 'PAUSA_PREVISIVEL'
  | 'LURK_TARDIO' | 'RETAKE_EM_FILA' | 'MEIO_ABANDONADO';

/** Um motivo de a jogada render mais, ou menos, contra este adversário. */
export interface PlayEdge { of: 'LIGHT' | 'LEAN' | 'HABIT' | 'STYLE'; pp: number; site?: 'A' | 'B'; habit?: ViceKind; style?: TeamStyle }

export interface PrepCard {
  id: string;
  source: PrepSource;
  when: PrepWhen;
  /** Restringe a um lado. */
  side?: Side;
  /** Pontos percentuais nos rounds em que vale. Negativo quando o que foi feito atrapalha. */
  pp: number;
  /** O nome do que foi feito, em pt-BR do dicionário. */
  label: string;
  /** Parte dos rounds do mapa em que vale contra este adversário, quando se sabe melhor do que a média do momento. */
  share?: number;
  /** Vantagem por duelo já medida, no lugar da conta do pp. 0 = o efeito é contado em outra parte da partida. */
  logit?: number;
  /** A jogada do livro de que a ficha fala, com `when` PLAY. */
  play?: string;
  /** Quanto do pp é a repetição, na média das vezes em que a jogada sai. No round vale a conta daquela vez. */
  repeat?: number;
  /** O que mais pesa na jogada contra este adversário: a defesa, o costume ou o estilo deles. */
  edge?: PlayEdge;
  /** Ninguém estudou: a tela só mostra depois que aconteceu em campo. */
  secret?: true;
  /** Rounds em que valeu e quantos deles foram ganhos. A partida preenche. */
  rounds?: number[];
  won?: number;
}
/** Costume de um time que aparece em campo, estudado ou não. */
export type RivalHabit =
  | 'ROTACIONA_CEDO' | 'FORCA_ECO' | 'AWP_REPETE' | 'EXECUCAO_REPETIDA' | 'ENTRADA_SEM_FLASH' | 'PAUSA_PREVISIVEL'
  | 'LURK_TARDIO' | 'RETAKE_EM_FILA' | 'MEIO_ABANDONADO';
/** Compra do time na régua das demos. */
export type TeamBuy = 'pistol' | 'eco' | 'force' | 'gun';

/** O round que chega pela rede, no PvP. Só o cliente tem (engine/ut/onlineClient.ts). */
export interface LiveTape {
  log: DemoLog;
  /** Unidades da cena por metro. */
  metre: number;
  /** Segundo do round que a tela mostra na hora `now`, em ms de performance.now(). */
  at(now: number): number;
}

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
  /** O clube começou o mapa de CT. */
  start?: 'CT';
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
  /** O bomb em que a defesa já espera o ataque, que entrou nele duas vezes seguidas. `men`: quantos ela pôs lá, com um a mais. */
  expected?: { site: 'A' | 'B'; men?: number } | null;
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
  teamwork?: CareerTeamwork;
  /** O mesmo para o adversário. Só o Ultimate Team preenche. */
  rivalTeamwork?: TeamworkBonus;
  /** Livro de táticas do usuário neste mapa, em pontos percentuais por situação. */
  playbook?: { ct: number; tr: number; pistol: number; antiEco: number };
  /** Prancheta, livro e treino do usuário neste mapa. */
  board?: TeamBoard;
  /** O que a semana deixou pronto, uma ficha por coisa feita. */
  prep?: PrepCard[];
  /** Fichas que já valeram neste round. */
  prepSeen?: string[];
  /** O plano para ganhar do favorito, quando o técnico escolheu um. */
  plan?: LivePlan;
  /** Só existe quando o rival entrou favorito. */
  nerves?: Nerves;
  /** Neste mapa. Ausente fora da carreira. */
  odds?: MatchOdds;
  /** Costumes do rival neste mapa. `known`: o estudo mostrou, e a tela pode avisar. */
  rivalHabits?: { kind: RivalHabit; known: boolean }[];
  /**
   * O jeito do rival neste mapa, o mesmo que o estudo mostra: a parte dos ataques no A, onde ele defende com menos gente
   * que os outros times, com que frequência força depois de perder o pistol e corre junto na eco.
   */
  rivalLean?: { attackA: number; light: 'A' | 'M' | 'B'; force: number; rush: number };
  /** A jogada que o time do usuário chamou neste round. Nula no pistol, na eco e com plano escolhido na pausa. */
  play?: PlayCall | null;
  /** O que cada lado comprou neste round. */
  roundBuy?: Record<Side, TeamBuy>;
  /** Forma da jogada do TR neste round, quando ela saiu das demos. */
  trShape?: 'grouped' | 'split' | 'default' | 'late' | null;
  /** Último round jogado logo depois de uma pausa, e quantas pausas já houve. */
  pauseRound?: number;
  pauses?: number;
  /** 0 = sem psicólogo. */
  psychologistLevel: number;
  /** Pontos percentuais da fala do coach enquanto coachSpeechRounds > 0. */
  coachSpeechBonus: number;
  coachSpeechRounds: number;
  /** Pontos percentuais a favor do usuário só no round atual (momentos-chave da carreira solo). */
  roundBonus?: number;
  lastSpeechRound: number | null;
  lastSpeech?: CoachTimeoutSpeech;
  coach?: CoachState;
  /** A última chamada do round, de qualquer lado. O que cada time ainda cumpre está em callInForce (calls.ts). */
  quickCall: { side: Side; call: LiveQuickCall } | null;
  /** Todas as chamadas da partida, na ordem. */
  calls?: CallRecord[];
  /** As perguntas que o round fez ao técnico neste mapa. */
  asks?: LiveAsk[];
  /** A última orientação de cada jogador. */
  guides?: UnitGuide[];
  /** O CT ainda não sabe que o TR mudou de bomb: a rotação dele espera ver ou ouvir alguém. */
  hushed?: boolean;
  /** Relógio em que o CT percebeu a mudança. */
  noticedClockSec?: number | null;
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
  /** O round na engine (engine/cs). null até o primeiro passo dele. */
  sim?: Sim | null;
  /** Tempo recebido que ainda não fechou um passo da engine. */
  lagSec?: number;
  /** Contra gente o round roda no servidor e chega gravado. */
  tape?: LiveTape;
  /** Squad Battles com conta: o registro com que o servidor refaz a partida (engine/proof.ts). */
  proof?: import('./engine/proof.ts').MatchProof;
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
