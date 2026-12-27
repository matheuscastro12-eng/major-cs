// Contrato da carreira solo "Rumo ao Estrelato". Nada de cartas ou packs aqui: isso é do Ultimate Team.
import type { ClubTier, RegionId } from '../../data/realTeams.ts';
import type { ArenaPressure, MajorStage, Tournament, TournamentKind, VenueThemeId } from '../../data/tournaments.ts';
import type {
  FormResult, LiveMatchState, MapId, NewsItem, PlayerAttributes, PlayerRole,
} from '../../types.ts';
import type { HltvPortal } from '../hltv/hltvEngine.ts';
import type { ImmersionState } from '../immersion/immersion.ts';
import type { StyleRead } from '../teamStyle.ts';
import type { SoloGlory, SoloSeasonPage } from './glory/types.ts';
import type { SoloLife } from './life/types.ts';

// ─── Jogador ─────────────────────────────────────────────────────────────────

export type SoloArchetype = 'FRIO_CLUTCH' | 'AGRO_ENTRY' | 'AWP_IMPACTO' | 'CEREBRO_IGL' | 'ANCORA_MURO';

export type SkinTone = 'CLARA' | 'ROSADA' | 'MEDIA' | 'DOURADA' | 'MORENA' | 'PARDA' | 'ESCURA' | 'NEGRA';
export type HairStyle =
  | 'RASPADO' | 'CURTO' | 'TOPETE' | 'FRANJA' | 'CACHEADO' | 'MOICANO' | 'LONGO' | 'DEGRADE' | 'ESPETADO' | 'PENTEADO' | 'REPARTIDO' | 'CRESPO'
  | 'COQUE' | 'BONE';
export type HairColor = 'PRETO' | 'CASTANHO' | 'CASTANHO_CLARO' | 'LOIRO' | 'RUIVO' | 'PLATINADO' | 'AZUL';
export type FacialHair = 'NENHUM' | 'BIGODE' | 'CAVANHAQUE' | 'BARBA_CURTA' | 'BARBA_CHEIA';
export type HeadsetStyle = 'CLASSICO' | 'ESTUDIO' | 'NEON' | 'PALCO' | 'SEM_HEADSET';

/** Tudo o que o retrato com camisa precisa para desenhar o jogador. */
export interface SoloAppearance {
  skinTone: SkinTone;
  hairStyle: HairStyle;
  hairColor: HairColor;
  facialHair: FacialHair;
  headsetStyle: HeadsetStyle;
  /** O rosto escolhido na criação, de 0 a FACE_COUNT - 1. Sem ele, ninguém escolheu aparência: o retrato continua saindo do nick. */
  face?: number;
}

export type SoloPerkId =
  | 'GELADO_1VX' | 'PRIMEIRO_ABATE' | 'LEITURA_TIMING' | 'PULSO_PALCO' | 'MESTRE_UTILITARIA'
  | 'ECO_LETAL' | 'MURO_BOMB' | 'VOZ_DO_TIME' | 'ROTINA_CAMPEAO' | 'LENDA_VIVA';

export interface SoloPlayer {
  /** Sempre SOLO_PLAYER_ID: é também o id da unidade na partida 3D. */
  id: string;
  nick: string;
  age: number;
  /** ISO de duas letras. */
  nationality: string;
  /** Só em save antigo, que a pedia na criação. */
  city?: string;
  region: RegionId;
  role: PlayerRole;
  archetype: SoloArchetype;
  appearance: SoloAppearance;
  /** Sem os bônus de perk. Use getSoloAttributes para o valor em jogo. */
  attributes: PlayerAttributes;
  /** 0..1: quanto falta para cada atributo subir um ponto. */
  progress: number[];
  overall: number;
  potential: number;
  perks: SoloPerkId[];
  morale: number;
  fatigue: number;
}

export interface CreateSoloInput {
  nick: string;
  /** 16..19. */
  age: number;
  nationality?: string;
  city?: string;
  role: PlayerRole;
  archetype: SoloArchetype;
  appearance?: Partial<SoloAppearance>;
  /** MIX começa sem clube. ACADEMIA entra na base de um clube Tier 3 da região. */
  startPath?: 'MIX' | 'ACADEMIA';
  seed?: number;
}

// ─── Clube e mercado ─────────────────────────────────────────────────────────

export type SoloRolePromise = 'ACADEMIA' | 'RESERVA' | 'ROTACAO' | 'TITULAR' | 'ESTRELA';

export interface SoloContract {
  clubId: string;
  rolePromise: SoloRolePromise;
  /** Milhares de USD por mês. */
  salaryK: number;
  monthsLeft: number;
}

export interface SoloOffer extends SoloContract {
  id: string;
  kind: 'PROPOSTA' | 'RENOVACAO';
  clubName: string;
  clubTag: string;
  tier: ClubTier;
  region: RegionId;
  country: string;
  /** 0..100, pelo ranking VRS. */
  prestige: number;
  /** Fora da região do jogador. */
  international: boolean;
  signingBonus: number;
  pitch: string;
  /** Última semana absoluta em que dá para responder. */
  expiresAbsWeek: number;
  /** Só dá para pedir mais uma vez. */
  negotiated: boolean;
}

export interface ScoutRequirement {
  id: 'MAPAS' | 'REPUTACAO' | 'ESPERA';
  /** Pronto para exibir. */
  label: string;
  done: boolean;
}

/** Um clube que acompanha o jogador. A regra é a mesma que gera a proposta de verdade. */
export interface ScoutRadarEntry {
  clubId: string;
  clubName: string;
  clubTag: string;
  tier: ClubTier;
  region: RegionId;
  vrsRank: number;
  /** 0..100. Em 100 o clube já toparia contratar. */
  interestPct: number;
  status: 'OBSERVANDO' | 'INTERESSADO' | 'PRONTO' | 'PROPOSTA';
  requirements: ScoutRequirement[];
  /** O primeiro requisito pendente, ou null quando só falta a proposta chegar. */
  missing: string | null;
  /** Reputação que falta para este clube, com uma casa. */
  gap: number;
  /** Partidas que o nível ainda quer ver. É a mesma conta para todos os clubes dele. */
  mapsLeft: number;
  /** Semanas até o mercado voltar a olhar para quem acabou de assinar, iguais para todos. */
  wait: number;
}

export interface SoloClubStanding {
  id: string;
  vrsPoints: number;
  vrsRank: number;
  tier: ClubTier;
  region: RegionId;
  form: FormResult[];
}

// ─── Rotina ──────────────────────────────────────────────────────────────────

export type SoloAction = 'DM_AIM' | 'ESTUDO_DEMO' | 'TREINO_TATICO' | 'DESCANSO_MENTAL' | 'STREAM';

/** O que o dinheiro do atleta compra. */
export type SoloBuyId = 'FISIO' | 'AULA' | 'EQUIPAMENTO' | 'CASA';

export interface SoloSponsor {
  id: string;
  name: string;
  minFollowers: number;
  /** USD. */
  weeklyIncome: number;
}

export interface SoloEffects {
  coachTrust?: number;
  chemistry?: number;
  hype?: number;
  morale?: number;
  fatigue?: number;
  /** USD. */
  wealth?: number;
  followers?: number;
  xp?: number;
}

export interface SoloEventChoice {
  id: string;
  label: string;
  effects: SoloEffects;
  outcome: string;
}

export interface SoloLifeEvent {
  id: string;
  title: string;
  body: string;
  /** Só aparece para quem já tem clube. */
  needsClub?: boolean;
  minFollowers?: number;
  choices: SoloEventChoice[];
}

// ─── Recibos ─────────────────────────────────────────────────────────────────

/** Medidores que a tela mostra. ATRIBUTO usa `at`; OFERTA_* são os números da proposta, não os do jogador. */
export type SoloGauge =
  | 'ATRIBUTO' | 'OVR' | 'DINHEIRO' | 'SALARIO' | 'XP' | 'MORAL' | 'COACH' | 'QUIMICA' | 'HYPE' | 'SEGUIDORES' | 'ELO' | 'RANKING' | 'FADIGA' | 'PRESSAO'
  | 'OFERTA_SALARIO' | 'OFERTA_LUVAS';

export interface SoloReceiptRow {
  gauge: SoloGauge;
  /** Índice de PlayerAttributes. O valor vem com a fração do próximo ponto: 75,4. */
  at?: number;
  /** Ausente quando não havia valor antes: coach de clube novo. */
  from?: number;
  to: number;
}

/** O que aconteceu junto e não é medidor. */
export interface SoloReceiptNote {
  code: 'PROPOSTA' | 'RENOVACAO' | 'VENCEU' | 'PROMOVIDO' | 'FIM_CONTRATO' | 'PATROCINIO' | 'DEGRAU' | 'PREMIO' | 'VAGA_MAJOR' | 'SALARIO' | 'PATROCINIOS' | 'FUNCAO' | 'JOGA' | 'BANCO'
    | 'SEM_MAJOR' | 'FORA_MAJOR' | 'MAJOR_JUNTO' | 'LEU_AGRESSIVO' | 'LEU_LENTO' | 'LEU_ANTI_STRAT' | 'LEU_PADRAO' | 'POR_QUE' | 'EQUIPAMENTO_VENCEU' | 'PALAVRA'
    | 'JOGO_OFICIAL' | 'JOGO_BASE' | 'JOGO_NENHUM' | 'RELACAO' | 'COMBINADO' | 'MEDIA';
  name?: string;
  value?: number;
  /** O rating médio que cumpre o combinado. `value` é em quantos jogos. */
  rating?: number;
  /** De onde saiu a leitura do adversário. */
  read?: Pick<StyleRead, 'style' | 'numbers'>;
}

/** Uma parcela da partida: o que a causou e quanto mexeu. */
export interface SoloReceiptCause {
  key: 'JOGO' | 'VITORIA' | 'DERROTA' | 'RATING' | 'MOMENTOS' | 'PREMIACAO' | 'TITULO' | 'APRENDIZADO' | 'DUELO_GANHO' | 'DUELO_PERDIDO' | 'PALAVRA_CUMPRIDA' | 'PALAVRA_COBRADA';
  /** O rating, os momentos certos ou o quanto cada habilidade andou. No duelo, o rating do rival. */
  value?: number;
  of?: number;
  /** O rival do duelo ou a frase dita, em pt-BR. */
  name?: string;
  rows: SoloReceiptRow[];
}

/**
 * De onde sai a chance do próximo jogo. TIMES: os cinco de cada lado. DELES: a semana de treino do adversário. As outras são
 * do atleta: o que ele treinou, o corpo, a cabeça e o que comprou.
 */
export type SoloChanceKey = 'TIMES' | 'MAPA' | 'QUIMICA' | 'MORAL' | 'FADIGA' | 'CELULAR' | 'MIRA' | 'ESTUDO' | 'TATICO' | 'EQUIPAMENTO' | 'DELES';
export interface SoloChance {
  mapId: MapId;
  /** 0..1. */
  chance: number;
  /** Pontos de chance de cada parcela, a partir de 50. A soma dá a chance. */
  parts: { key: SoloChanceKey; points: number }[];
}
/** Uma parcela da chance depois do jogo. Treino que vira ficha conta em quantos rounds valeu e quantos foram ganhos. */
export interface SoloWorkResult {
  key: SoloChanceKey;
  points: number;
  won?: number;
  total?: number;
}

/** Rendimento de uma sessão da rotina: exausto ou repetindo na mesma semana, rende menos. */
export interface SoloSession {
  yield: number;
  tired: boolean;
  repeated: boolean;
}

export interface SoloReceipt {
  n: number;
  season: number;
  week: number;
  kind: 'ROTINA' | 'DILEMA' | 'ENTREVISTA' | 'CELULAR' | 'NEGOCIOU_MELHOR' | 'NEGOCIOU_IGUAL' | 'NEGOCIOU_PERDEU' | 'RECUSOU' | 'ASSINOU' | 'RENOVOU' | 'PERK' | 'COMPRA' | 'PARTIDA' | 'SEMANA'
    | 'CENA' | 'CONVERSA' | 'COMBINADO' | 'FUNCAO';
  /** Clube, perk, dilema ou veículo, em pt-BR. */
  name?: string;
  /** Desfecho pronto do motor, em pt-BR. */
  note?: string;
  rows: SoloReceiptRow[];
  notes?: SoloReceiptNote[];
  action?: SoloAction;
  /** Quanto a sessão rendeu, de 0 a 1, e o que cortou. */
  session?: SoloSession;
  buy?: SoloBuyId;
  /** Chance da negociação que deu nisso, ou de vencer a partida antes de ela começar, de 0 a 1. */
  odds?: number;
  /** Pontos que esta decisão pôs na chance do jogo da semana. */
  points?: number;
  causes?: SoloReceiptCause[];
  /** O que o atleta levou para a partida e quanto rendeu. */
  work?: SoloWorkResult[];
  /** A partida, em history. */
  matchId?: string;
}

// ─── Momentos-chave ──────────────────────────────────────────────────────────

export type SoloMomentKind =
  | 'CLUTCH' | 'ENTRY' | 'RETAKE' | 'ECO_DEAGLE' | 'CALL_IGL' | 'PICK_AWP' | 'LURK' | 'ANCORA'
  | 'PISTOL' | 'MATCH_POINT' | 'PRORROGACAO';
/** Por que este lance pesa mais que os outros. */
export type SoloStake = 'FINAL_MAJOR' | 'FINAL' | 'RIVAL' | 'MAJOR' | 'ESTREIA' | 'ARENA';
export type SoloRisk = 'BAIXO' | 'MEDIO' | 'ALTO';

export interface SoloMomentChoice {
  id: string;
  label: string;
  description: string;
  risk: SoloRisk;
  /** 5..95, já com atributos, perks, humor, cansaço e arena. É a chance usada na resolução. */
  successPct: number;
  /** Pronto para exibir. */
  reward: string;
  penalty: string;
  /** Índices de PlayerAttributes que pesam na escolha. */
  attributes: number[];
}

export interface SoloKeyMoment {
  id: string;
  kind: SoloMomentKind;
  round: number;
  title: string;
  situation: string;
  /** Adversários vivos. */
  enemiesAlive: number;
  /** Sugestão para o relógio da tela. A engine não cobra o tempo. */
  timeLimitSec: number;
  /** Sempre três. */
  choices: SoloMomentChoice[];
  stake?: SoloStake;
}

export interface SoloMomentResult {
  momentId: string;
  kind: SoloMomentKind;
  round: number;
  choiceId: string;
  choiceLabel: string;
  success: boolean;
  kills: number;
  died: boolean;
  callout: string;
  tiltDelta: number;
  coachTrustDelta: number;
  hypeDelta: number;
  xp: number;
  /** Chance usada, já com a nota do mini-game, e o número sorteado, 0..100: abaixo da chance deu certo. */
  chance?: number;
  roll?: number;
  /** Adversários vivos quando a cena abriu. */
  enemies?: number;
}

/** Fica em LiveMatchState.solo e sobrevive a cada tick. */
export interface SoloMatchTrack {
  playerId: string;
  absWeek: number;
  fixture: SoloFixture;
  /** Momento esperando a escolha. A partida fica pausada enquanto houver um. */
  pending: SoloKeyMoment | null;
  resolved: SoloMomentResult[];
  /** O rival de geração, quando está do outro lado. */
  rivalId?: string;
  /** A primeira partida oficial da carreira. */
  debut?: boolean;
}

// ─── Partidas ────────────────────────────────────────────────────────────────

export type SoloFixtureKind = 'MIX' | 'ACADEMIA' | 'OFICIAL';
export type SoloPhase = 'GRUPOS' | 'QUARTAS' | 'SEMIFINAL' | 'FINAL';

export interface SoloFixture {
  kind: SoloFixtureKind;
  tournamentId: string;
  tournamentName: string;
  tournamentKind: TournamentKind;
  /** Peso do nível: 1 é a elite. */
  tier: ClubTier;
  phase: SoloPhase;
  stageLabel: string;
  venue: VenueThemeId;
  lan: boolean;
  crowdSize: number;
  pressure: ArenaPressure;
  vrsWeight: number;
  prizePoolK: number;
  opponentId: string;
  opponentName: string;
  majorCycle?: Tournament['majorCycle'];
  majorStage?: Tournament['majorStage'];
  /** O rival de geração está do outro lado. */
  duel?: boolean;
}

export interface SoloMatchRecord {
  id: string;
  season: number;
  week: number;
  fixture: SoloFixture;
  clubId: string | null;
  mapId: MapId;
  scoreUser: number;
  scoreOpponent: number;
  result: FormResult;
  kills: number;
  deaths: number;
  adr: number;
  kast: number;
  impact: number;
  rating: number;
  mvp: boolean;
  trophy: boolean;
  moments: SoloMomentResult[];
  playedLive: boolean;
  /** Contra o rival de geração: vence quem fecha com o rating maior. */
  duel?: { nick: string; rating: number; won: boolean };
}

// ─── Corrida HLTV ────────────────────────────────────────────────────────────

export interface HltvRaceTally {
  /** Semanas com partida. */
  weeks: number;
  /** Somas ponderadas pelo nível do campeonato. */
  weight: number;
  ratingSum: number;
  impactSum: number;
  /** Pontos de título, já com o peso do campeonato. */
  trophyPoints: number;
  mvps: number;
  majorWeeks: number;
  majorRatingSum: number;
}

export interface HltvRival extends HltvRaceTally {
  playerId: string;
}

export interface HltvRaceEntry {
  rank: number;
  playerId: string;
  nick: string;
  nationality: string;
  clubId: string | null;
  rating: number;
  impact: number;
  trophyPoints: number;
  mvps: number;
  score: number;
  isUser: boolean;
}

export interface HltvRaceView {
  /** Antes do primeiro campeonato de elite da temporada valem os números de carreira. */
  basis: 'TEMPORADA' | 'CARREIRA';
  top20: HltvRaceEntry[];
  user: HltvRaceEntry;
  /** Precisa de presença em campeonato oficial para entrar na lista. */
  eligible: boolean;
  /** Pontos que faltam para o 20º lugar. 0 quando já está dentro. */
  gapToTop20: number;
}

export interface MajorMvpEntry {
  rank: number;
  playerId: string;
  nick: string;
  clubId: string | null;
  rating: number;
  isUser: boolean;
}

export interface SoloAward {
  season: number;
  week: number;
  kind: 'TROFEU' | 'MVP_MAJOR' | 'MVP_EVENTO' | 'EVP_EVENTO' | 'HLTV_TOP20';
  label: string;
  /** Posição no Top 20. */
  rank?: number;
}

// ─── Save ────────────────────────────────────────────────────────────────────

export interface SoloSeasonStats extends HltvRaceTally {
  maps: number;
  wins: number;
  kills: number;
  deaths: number;
  /** Rating simples, sem peso de campeonato. */
  plainRatingSum: number;
}

export interface SoloCareerStats {
  maps: number;
  wins: number;
  kills: number;
  deaths: number;
  ratingSum: number;
  bestRating: number;
  momentsWon: number;
  momentsPlayed: number;
}

/** Prospecto da mesma geração: sobe junto e serve de régua. */
export interface SoloNemesis {
  playerId: string;
  nick: string;
  nationality: string;
  overall: number;
  clubId: string | null;
}

export interface SoloCareerState {
  version: 1;
  seed: number;
  season: number;
  /** 1..26. */
  week: number;
  player: SoloPlayer;
  contract: SoloContract | null;
  /** Semana absoluta da última assinatura. */
  signedAbsWeek: number | null;
  /** ELO da ladder. Importa até o primeiro contrato. */
  elo: number;
  /** 0..100. */
  coachTrust: number;
  chemistry: number;
  mediaHype: number;
  /** USD. */
  wealth: number;
  followers: number;
  sponsors: string[];
  /** Total ganho na carreira. O saldo é xp - xpSpent. */
  xp: number;
  xpSpent: number;
  /** Até duas por semana. */
  weekActions: SoloAction[];
  /** Sessões inteiras de cada treino nesta semana: exausto ou repetindo, a sessão vale uma parte. */
  weekWork?: Partial<Record<SoloAction, number>>;
  /** Semana absoluta da última compra de cada coisa. */
  buys?: Partial<Record<SoloBuyId, number>>;
  offers: SoloOffer[];
  pendingEvent: SoloLifeEvent | null;
  clubs: SoloClubStanding[];
  majorSpot: Tournament['majorCycle'] | null;
  /** Clubes convidados no último corte do ranking. */
  majorInvites?: { cycle: NonNullable<Tournament['majorCycle']>; clubIds: string[] };
  majorRun: { cycle: NonNullable<Tournament['majorCycle']>; stage: MajorStage; eliminated: boolean } | null;
  seasonStats: SoloSeasonStats;
  careerStats: SoloCareerStats;
  race: HltvRival[];
  /** Nome do Major que está valendo na corrida de MVP. */
  majorName: string | null;
  nemesis: SoloNemesis;
  /** Placar dos encontros com o rival de geração. */
  duels?: { won: number; lost: number };
  /** O que o atleta disse em público e o próximo jogo cobra, em pt-BR. */
  word?: string | null;
  awards: SoloAward[];
  /** Degraus da escada já alcançados. */
  milestones: string[];
  lastMatchAbsWeek: number | null;
  liveMatch: LiveMatchState | null;
  /** Mais recente primeiro. */
  history: SoloMatchRecord[];
  /** Mais recente primeiro. */
  news: NewsItem[];
  /** O que cada ação mexeu, da mais recente para a mais antiga. Save antigo começa sem nenhum. */
  receipts?: SoloReceipt[];
  /** Gente, cenas e combinados fora do servidor. Save antigo começa sem nada. */
  life?: SoloLife;
  /** Uma página por temporada fechada, da mais antiga para a mais nova. Save antigo a reconstrói do histórico. */
  seasons?: SoloSeasonPage[];
  /** Feitos e passagens por clube, que o histórico curto não guarda. */
  glory?: SoloGlory;
  nextSerial: number;

  // Mundo vivo. Save antigo ganha estes campos em loadSoloCareer.
  hltv: HltvPortal;
  immersion: ImmersionState;
}
