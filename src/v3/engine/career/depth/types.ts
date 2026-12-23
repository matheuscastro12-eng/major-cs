// Contrato dos seis sistemas de profundidade da carreira. Tudo mora em FmCareerState.depth e passa por JSON.
import type { CtSetup, TrSetup, MapId, Side } from '../../../types.ts';
import type { MapZone, StaffRole } from '../types.ts';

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
export type LanguageCode = 'pt' | 'es' | 'en' | 'ru' | 'fr' | 'de' | 'da' | 'sv' | 'pl' | 'tr' | 'zh' | 'mn' | 'ar' | 'outra';

export type PlayerPromiseKind =
  | 'TITULAR_AWP' | 'TITULAR_FIXO' | 'VAGA_MAJOR' | 'TREINO_INDIVIDUAL' | 'AUMENTO_SALARIAL' | 'SEM_BANCO';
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

export type { CtSetup, TrSetup };
export type PistolProtocol = 'EXECUCAO_RAPIDA' | 'DEFAULT_ESPACADO' | 'STACK_SURPRESA';
export type AntiEcoProtocol = 'DISTANCIA' | 'AGRESSIVO' | 'UTILITARIA_PESADA';

export interface MapPlaybook {
  mapId: MapId;
  ctSetup: CtSetup;
  /** Âncora de cada bomb. null = sem dono. */
  ctAnchors: { A: string | null; B: string | null };
  trSetup: TrSetup;
  pistol: Record<Side, PistolProtocol>;
  antiEco: AntiEcoProtocol;
  /** 0..100. 50 é neutro na partida. */
  familiarity: number;
}
export type MapPlaybookChange = Partial<Omit<MapPlaybook, 'mapId' | 'familiarity'>>;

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
  /** Pontos percentuais por round em cada lado. */
  bonusPct: Record<Side, number>;
  preparedAbsWeek: number;
  status: 'ATIVO' | 'CONSUMIDO' | 'EXPIRADO';
}

/** Pontos percentuais do livro em cada situação da partida. */
export interface PlaybookMods { ct: number; tr: number; pistol: number; antiEco: number }

// ─── 4. Comissão, agenda e condição ──────────────────────────────────────────

/** 0..100. */
export interface StaffAttributes { tatica: number; analise: number; psicologia: number; scouting: number; disciplina: number }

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
}
export type WeekBlocks = [TrainingBlock, TrainingBlock, TrainingBlock, TrainingBlock, TrainingBlock];

export interface WeeklySchedule {
  /** Segunda a sexta. */
  blocks: WeekBlocks;
  /** false até o treinador montar a agenda: enquanto isso ela não roda sozinha. */
  active: boolean;
  lastRunAbsWeek: number | null;
}

export interface ScrimResult {
  id: string;
  absWeek: number;
  opponentId: string;
  opponentName: string;
  mapId: MapId;
  roundsUser: number;
  roundsOpponent: number;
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

// ─── 6. Imprensa e pressão ───────────────────────────────────────────────────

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
}

// ─── Estado ──────────────────────────────────────────────────────────────────

export interface FmDepthState {
  /** Só quem foi observado. Os outros têm o conhecimento de base: leia com getPlayerKnowledge. */
  knowledge: Record<string, number>;
  scouts: ScoutAssignment[];

  /** Semana absoluta em que cada um chegou. Pode ser negativa para quem já estava no clube. */
  joinedAbsWeek: Record<string, number>;
  languageAdaptation: Record<string, number>;
  /** Chave de pairKey(a, b). */
  pairAffinity: Record<string, number>;
  /** Mais recente primeiro. */
  promises: PlayerPromise[];

  playbooks: Partial<Record<MapId, MapPlaybook>>;
  /** Mais recente primeiro; no máximo um ATIVO. */
  antiStratPlans: AntiStratPlan[];

  staffMarket: StaffMarket;
  schedule: WeeklySchedule;
  scrims: ScrimResult[];
  condition: Record<string, StoredCondition>;
  /** Fuso em que o time está, em horas de UTC. */
  timezone: number;

  trials: PlayerTrial[];
  academyLoans: AcademyLoan[];
  clauses: Record<string, ContractClauses>;
  biddingWars: TransferBiddingWar[];
  /** Último Major cujo bônus já foi pago. */
  paidMajorKey: string | null;

  /** Mais recente primeiro. */
  press: PressConference[];
  clubRivalries: Record<string, ClubRivalry>;
}

