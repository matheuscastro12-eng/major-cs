// Contrato do Ultimate Team. Não divide save, moeda nem elenco com as carreiras.
import type { CardRarity, CoachOpening, LiveMatchState, MapId, PlayerAttributes, PlayerRole, PlayerStats, PlayStyleId, TeamStyle } from '../../types.ts';
import type { ArenaCredentials } from './arena.ts';
import type { ArenaTablesState } from './arenaTables.ts';
import type { UtCapsuleId } from './capsules.ts';
import type { MajorHistoryEntry, MajorKind, MajorPlayoff } from './majorField.ts';
import type { UtCardEvo } from './cardEvo.ts';
import type { UtCardLog } from './cardLog.ts';
import type { UtEquippedCosmetics } from './cosmetics.ts';
import type { UtDraft } from './draft.ts';
import type { UtEvolutions } from './evolution.ts';
import type { SquadBattlesWeek } from './featuredBattles.ts';
import type { RivalsWeek } from './rivals.ts';
import type { DebutTrailState, UtObjectivesState } from './objectives.ts';
import type { PackPace } from './pacing.ts';
import type { SeasonPassState } from './seasonPass.ts';
import type { WeekendMajorRun, WeekendMajorTrophy } from './weekendMajor.ts';
import type { SwissRun } from './swiss.ts';

/** As quatro raridades das cartas antigas, mais as lendas. */
export type UtRarity = CardRarity | 'LENDA';
export type UtDivision =
  | 'DIV_10' | 'DIV_9' | 'DIV_8' | 'DIV_7' | 'DIV_6' | 'DIV_5' | 'DIV_4' | 'DIV_3' | 'DIV_2' | 'DIV_1' | 'ELITE';

export type UtIconEdition = 'ICON' | 'LEGEND';
/** Edições fora do catálogo de packs: só saem em prêmio e no Draft. */
export type UtEdition = UtIconEdition | 'TOTW' | 'MAJOR_MVP';

/** Uma carta possível. O servidor reconstrói qualquer carta a partir do id do modelo. */
export interface UtCardTemplate {
  templateId: string;
  playerId: string;
  nick: string;
  nationality: string;
  realClubId: string;
  realClubName: string;
  role: PlayerRole;
  age: number;
  overall: number;
  rarity: UtRarity;
  attributes: PlayerAttributes;
  stats: PlayerStats;
  edition?: UtEdition;
  /** "coldzera 2016", "Major MVP". */
  editionTitle?: string;
  /** Só ícones e lendas. */
  era?: string;
  bio?: string;
  /** Efeito real na partida. Descrições em PLAY_STYLES. */
  playStyles?: PlayStyleId[];
}

export interface UtCard extends UtCardTemplate {
  /** Único por cópia: "<templateId>~<número>". */
  id: string;
  /** Pronto para exibir: "#014/250". */
  serial: string;
  quickSellCoins: number;
  /** Prêmio de DME e carta inicial não vão a leilão nem viram moeda. */
  untradeable?: boolean;
  /** Só para exibir, preenchidos por withFire. A partida confere a semana sozinha e ignora estes campos. */
  isOnFire?: boolean;
  fireBoost?: number;
  totwWeek?: string;
  fireReason?: string;
  /** Trilha EVO da carta. O ganho de overall já está em overall e attributes. */
  evo?: UtCardEvo;
  /** O que esta cópia já fez em partida, e de onde saem os selos dela. */
  log?: UtCardLog;
}

export type UtSquad = Record<PlayerRole, string | null>;

// ─── Química ─────────────────────────────────────────────────────────────────

export interface UtChemistry {
  /** 0..33. */
  total: number;
  /** 0..6 por carta. */
  perPlayer: Record<string, number>;
  /** A soma das quatro parcelas é o total. */
  breakdown: {
    nationalityLinks: number;
    clubLinks: number;
    /** +1 por carta na função certa, já descontado o improviso. */
    positionPoints: number;
    /** +3 com as cinco funções cobertas. */
    roleBonus: number;
  };
  /** Pontos de overall somados a cada carta dentro da partida. */
  attributeBoost: Record<string, number>;
}

// ─── Packs e DMEs ────────────────────────────────────────────────────────────

export type UtPackId = 'BRONZE' | 'OURO_RMR' | 'MAJOR_FOIL' | 'LENDAS_BR';

export interface UtPack {
  id: UtPackId;
  name: string;
  description: string;
  price: number;
  /** 3 a 5. */
  cards: number;
  /** Chance por carta. Soma exatamente 1. */
  odds: Record<UtRarity, number>;
  /** Só cartas desta nacionalidade. */
  nationality?: string;
  /** Peso próprio do sorteio dentro da raridade, nas primeiras semanas do clube (pacing.ts). */
  pull?: number;
}

export interface UtSbc {
  id: string;
  name: string;
  description: string;
  /** Média do elenco enviado. */
  minOverall: number;
  minChemistry: number;
  /** Quantas cartas precisam cumprir, juntas, todos os requisitos abaixo. */
  requiredMinPlayers: number;
  requiredNationality?: string;
  /** Desta raridade para cima. */
  requiredRarity?: UtRarity;
  requiredClubIds?: string[];
  requiredMaxAge?: number;
  maxCompletions: number;
  reward: { coins: number; packId?: UtPackId; templateId?: string };
}

export interface UtSbcEvaluation {
  valid: boolean;
  /** O que falta, pronto para exibir. Vazio quando valid. */
  reasons: string[];
  avgOverall: number;
  chemistry: number;
}

// ─── Leilão ──────────────────────────────────────────────────────────────────

export interface UtListing {
  id: string;
  card: UtCard;
  startBid: number;
  /** 0 = sem lances. */
  currentBid: number;
  buyNowPrice: number;
  sellerName: string;
  /** No relógio do mercado (UtMarket.clockSec). */
  expiresAtSec: number;
  isUserListing: boolean;
  /** O lance atual é do usuário: as moedas dele estão retidas. */
  userIsHighBidder: boolean;
  bidCount?: number;
}

export interface UtMarket {
  clockSec: number;
  listings: UtListing[];
  rngState: number;
  /** Vendas fechadas por modelo de carta, da mais antiga para a mais nova. */
  sales?: Record<string, UtPricePoint[]>;
  /** O que aconteceu com os anúncios e lances do usuário, do mais novo ao mais antigo. */
  log?: UtAuctionEvent[];
  /** Hora real até onde o mercado já andou. */
  syncedAt?: number;
}

export interface UtPricePoint {
  label: string;
  price: number;
}

export type UtAuctionEventKind = 'VENDIDA' | 'NAO_VENDIDA' | 'ARREMATADA' | 'LANCE_SUPERADO';

export interface UtAuctionEvent {
  kind: UtAuctionEventKind;
  listingId: string;
  nick: string;
  /** Entrada de moedas do usuário: venda líquida ou lance devolvido. */
  coins: number;
}

// ─── Squad Battles ───────────────────────────────────────────────────────────

export type UtDifficulty = 'AMADOR' | 'PRO' | 'LENDARIO' | 'ULTIMATE';

export interface UtSquadBattle {
  id: string;
  difficulty: UtDifficulty;
  clubName: string;
  clubTag: string;
  primaryColor: string;
  squad: UtCard[];
  avgOverall: number;
  chemistry: number;
  rewardCoins: number;
  rewardPoints: number;
  result: 'V' | 'D' | null;
}

// ─── Save ────────────────────────────────────────────────────────────────────

export interface UtMatchRecord {
  id: string;
  mode: 'PVP' | 'SQUAD_BATTLE' | 'ARENA' | 'SUICO' | 'RIVALS' | 'WEEKEND_MAJOR' | 'DRAFT';
  opponentName: string;
  mapId: MapId;
  scoreUser: number;
  scoreOpponent: number;
  result: 'V' | 'D';
  coins: number;
  points: number;
  eloDelta: number;
  /** Vitória ou derrota por abandono. */
  forfeit: boolean;
  /** Vitória por desistência que não valeu. */
  voided?: boolean;
  /** Só contra a casa: o que o técnico valeu. `style` e `work` são rounds ganhos e jogados. */
  bench?: CoachOpening & { mine: TeamStyle; style: [won: number, played: number]; work: [won: number, played: number] };
}

/** Título do Ultimate Team. Nunca sai do clube. */
export interface UtTrophy {
  id: string;
  label: string;
  /** Fim de semana em que foi ganho. */
  week: string;
}

/** O que o clube guarda da conta na Arena. O servidor é quem manda no ELO. */
export interface UtArenaState {
  credentials: ArenaCredentials;
  elo: number;
  /** Última defesa offline já paga. */
  defenseSeq: number;
}

export interface UtState {
  version: 1;
  /** Versão das notas dos jogadores reais nas cartas (ratingsRebase.ts). */
  ratingsRev?: number;
  seed: number;
  clubName: string;
  clubTag: string;
  utCoins: number;
  rivalsPoints: number;
  division: UtDivision;
  elo: number;
  record: { wins: number; losses: number };
  activeSquad: UtSquad;
  clubCards: UtCard[];
  /** Packs ganhos que já chegaram, abertos antes de gastar moedas. */
  unopenedPacks: Partial<Record<UtPackId, number>>;
  /** O Pack Bronze de boas-vindas ainda está fechado: ele traz alguém para o quinteto (packs.ts). */
  firstPack?: boolean;
  completedSbcs: Record<string, number>;
  /** Idade do clube, packs abertos hoje e packs ganhos a caminho. */
  packPace?: PackPace;
  market: UtMarket;
  squadBattles: UtSquadBattle[];
  battleRotation: number;
  liveMatch: LiveMatchState | null;
  /** Mais recente primeiro. */
  history: UtMatchRecord[];
  nextSerial: number;

  // Campos novos são opcionais: saves da primeira versão continuam abrindo.
  unopenedCapsules?: Partial<Record<UtCapsuleId, number>>;
  /** cardIds liga cada trilha à cópia da carta que evolui. */
  evolutions?: UtEvolutions & { cardIds: Record<string, string> };
  arena?: UtArenaState;
  swiss?: SwissRun;
  trophies?: UtTrophy[];
  /** Moldura do ranking. */
  rankingFrame?: string;
  /** Id de UT_COACHES. */
  coachId?: string;
  /** Semanas em que o desafio da Seleção da Semana já foi pago. */
  totwPaid?: string[];
  /** Desafio Suíço de treino, contra os clubes da casa. Não paga nada. */
  practiceSwiss?: SwissRun;
  /** Carta cujo adesivo vai colado na arma. */
  stickerCardId?: string;
  /** Partidas online que cada dupla jogou junta: "idA|idB". */
  pairGames?: Record<string, number>;

  rivalsWeek?: RivalsWeek;
  weekendMajor?: WeekendMajorRun;
  /** Permanentes. */
  weekendMajorTrophies?: WeekendMajorTrophy[];
  draft?: UtDraft;
  featuredBattles?: SquadBattlesWeek;
  seasonPass?: SeasonPassState;
  /** Ids de UT_COSMETICS. */
  unlockedCosmetics?: string[];
  equippedCosmetics?: UtEquippedCosmetics;
  /** Ids de UT_SPECIAL_COACHES. */
  unlockedCoaches?: string[];

  /** Checkpoints da escada do Rivals já resgatados. */
  rivalsCheckpoints?: UtDivision[];
  /** Pagam a entrada numa trilha EVO no lugar das moedas. */
  evoTickets?: number;
  /** Modelos de carta favoritados no mercado. */
  watchlist?: string[];
  /** Dia em que a oferta do dia da loja foi usada. */
  packDealDay?: string;
  arenaTables?: ArenaTablesState;
  /** Mata-mata depois do suíço: o valendo prêmio e o de treino. */
  majorPlayoffs?: Partial<Record<MajorKind, MajorPlayoff>>;
  /** Campanhas encerradas, da mais nova para a mais antiga. */
  majorHistory?: MajorHistoryEntry[];
  /** Trilha de Estreia do Clube (primeiros 5 marcos guiados). */
  debutTrail?: DebutTrailState;
  /** Central Unificada de Objetivos (diários, semanais e marcos). */
  objectives?: UtObjectivesState;
}

/** Toda ação do UT responde assim. Com ok = false, state é a mesma referência recebida. */
export type UtResult<T = unknown> = { state: UtState; ok: boolean; message: string } & T;
