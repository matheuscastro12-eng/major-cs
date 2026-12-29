// Clube autoritativo do Road to Ultimate no Postgres (rtm_ult_clubs e rtm_ult_matches).
// Autentica pela sessão oficial de rtm_accounts (server/session.ts), valida propriedade de cartas,
// reconstrói bônus de EVO pelo catálogo, rola packs e Draft no servidor e grava resultados oficiais
// de Rivals, Weekend Major, Draft, Objetivos e Trilha de Estreia.
import { randomBytes, randomInt } from 'node:crypto';
import { makeRng, shuffle } from '../src/engine/rng.ts';
import { PLAYER_ROLES } from '../src/v3/data/realTeams.ts';
import { applyEvoToCard, recordEvoMatchProgress } from '../src/v3/engine/ut/cardEvo.ts';
import {
  averageOverall, cardFromId, computeUtChemistry, createUtCard, PRINT_RUN, squadProblem, UT_CARD_CATALOG,
} from '../src/v3/engine/ut/cards.ts';
import { computeCsChemistry, findCoach } from '../src/v3/engine/ut/chemistry.ts';
import { DIVISION_THRESHOLDS, UT_DIVISIONS } from '../src/v3/engine/ut/divisions.ts';
import { DRAFT_CHOICES, DRAFT_ENTRY_COINS, DRAFT_REWARDS } from '../src/v3/engine/ut/draft.ts';
import type { UtEvolutions } from '../src/v3/engine/ut/evolution.ts';
import type { SquadBattlesWeek } from '../src/v3/engine/ut/featuredBattles.ts';
import type { DebutStepId } from '../src/v3/engine/ut/objectives.ts';
import { isMapOver } from '../src/v3/engine/overtime.ts';
import type { OnlineClub, OnlineOpponent, VoidedReason } from '../src/v3/engine/ut/protocol.ts';
import { verifyOnlineClub } from '../src/v3/engine/ut/pvp.ts';
import type { VerifiedClub } from '../src/v3/engine/ut/pvp.ts';
import { RIVALS_STREAK_FROM, RIVALS_STREAK_MULTIPLIER } from '../src/v3/engine/ut/rivals.ts';
import type { RivalsWeek } from '../src/v3/engine/ut/rivals.ts';
import { recordPassMatch } from '../src/v3/engine/ut/seasonPass.ts';
import type { SeasonPassState } from '../src/v3/engine/ut/seasonPass.ts';
import { starterCards, starterCores } from '../src/v3/engine/ut/starters.ts';
import { getUtPack, rollPack } from '../src/v3/engine/ut/store.ts';
import { swissWindow } from '../src/v3/engine/ut/swiss.ts';
import { weekOf } from '../src/v3/engine/ut/totw.ts';
import { coachesOf } from '../src/v3/engine/ut/coaching.ts';
import type { UtCapsuleId } from '../src/v3/engine/ut/capsules.ts';
import type { UtEquippedCosmetics } from '../src/v3/engine/ut/cosmetics.ts';
import type { UtCard, UtDivision, UtMarket, UtPackId, UtSquadBattle } from '../src/v3/engine/ut/types.ts';
import { WEEKEND_MAJOR_MATCHES, WEEKEND_QUALIFY_POINTS, weekendMajorTier } from '../src/v3/engine/ut/weekendMajor.ts';
import { clubToUtState, executeAuthoritativeEconomyAction, utStateToClubPatch } from './ut-economy.ts';
import { grantReward } from '../src/v3/engine/ut/rewards.ts';
import type { SbLedger } from './ut-battles.ts';
import { judgeForfeit, LOOKBACK_MS, markReview } from './ut-fairplay.ts';
import type { PairForfeit, ReviewMark, ReviewReason } from './ut-fairplay.ts';
import type { RateSql } from './rate-limit.ts';
import { sessionEmail } from './session.js';

export type UtQueueMode = 'rivals' | 'weekend' | 'draft';
export type UtOnlineMatchMode = UtQueueMode | 'friendly' | 'practice';

export interface OwnedCardRecord {
  id: string;
  templateId: string;
  untradeable?: boolean;
  evo?: {
    trackId: string;
    stage: number;
    progress?: number[];
    completed?: boolean;
    baseOverall?: number;
  } | null;
}

export interface ServerWeekendState {
  week: string;
  wins: number;
  losses: number;
  played: number;
  claimed: boolean;
  results: ('VITORIA' | 'DERROTA')[];
}

export interface ServerDraftState {
  active: boolean;
  round: number;
  wins: number;
  losses: number;
  squad: string[];
  claimed: boolean;
}

export type ServerDraftOffers = Record<string, string[]>;

export interface ServerWeeklyTargets {
  week: string;
  wins: number;
  matches: number;
  points: number;
}

export interface ServerProgressionState {
  day?: string;
  week?: string;
  dailyClaimed?: string[];
  weeklyClaimed?: string[];
  milestoneClaimed?: string[];
  dailyProgress?: Record<string, number>;
  weeklyProgress?: Record<string, number>;
  debutClaimed?: DebutStepId[];
  packsOpened?: number;
  marketMoves?: number;
  battlesPlayed?: number;
  rivalsPlayed?: number;
  totalWins?: number;
  passXp?: number;
  unopenedPacks?: Partial<Record<UtPackId, number>>;
}

export interface ServerEconomyState extends SbLedger {
  /** Desistências fora do comum: aviso para uma pessoa olhar. Nunca sai para o navegador. */
  review?: ReviewMark;
  market?: UtMarket;
  completedSbcs?: Record<string, number>;
  unopenedCapsules?: Partial<Record<UtCapsuleId, number>>;
  unlockedCosmetics?: string[];
  equippedCosmetics?: UtEquippedCosmetics;
  unlockedCoaches?: string[];
  evoTickets?: number;
  seasonPass?: SeasonPassState;
  featuredBattles?: SquadBattlesWeek;
  squadBattles?: UtSquadBattle[];
  battleRotation?: number;
  evolutions?: UtEvolutions & { cardIds: Record<string, string> };
  rivalsCheckpoints?: UtDivision[];
  rivalsWeek?: RivalsWeek;
  totwPaid?: string[];
  packDealDay?: string;
  watchlist?: string[];
  nextSerial?: number;
  firstPack?: boolean;
  record?: { wins: number; losses: number };
  /** Partidas juntos de cada dupla, para o entrosamento da simulação no servidor. */
  pairGames?: Record<string, number>;
}

export interface AuthoritativeClubSnapshot {
  email: string;
  clubName: string;
  clubTag: string;
  coachId: string | null;
  coins: number;
  elo: number;
  division: UtDivision;
  rivalsPoints: number;
  rivalsStreak: number;
  rivalsBestStreak: number;
  ownedCards: OwnedCardRecord[];
  activeSquad: string[];
  weekendState: ServerWeekendState | null;
  draftState: ServerDraftState | null;
  draftOffers: ServerDraftOffers | null;
  weeklyTargets: ServerWeeklyTargets | null;
  progressionState: ServerProgressionState;
  economyState: ServerEconomyState;
  version: number;
}

export interface AuthoritativeMatchUpdate {
  elo: number;
  division: UtDivision;
  rivalsPoints: number;
  rivalsStreak: number;
  coins: number;
  weekendState: ServerWeekendState | null;
  draftState: ServerDraftState | null;
  passXpAwarded?: number;
  coinsAwarded: number;
  /** A vitória por desistência não valeu. */
  voided?: VoidedReason;
}

/** Teto de moedas no primeiro bootstrap (alinha com STARTING_COINS de utEngine.ts). */
export const STARTER_COINS_CAP = 85_000;
/** Máximo de cartas aceitas do cliente no primeiro bootstrap (todas precisam ser BASE <= 80 OVR). */
const MAX_OWNED_BOOTSTRAP = 12;
const MAX_STARTER_OVR = 80;
const MAX_CARD_ID = 80;

const cleanText = (value: unknown, max: number): string => (typeof value === 'string'
  ? [...value].filter((c) => c >= ' ' && c !== '\u007f').join('').trim().slice(0, max)
  : '');

const errorCode = (e: unknown): string => String((e as { code?: string; cause?: { code?: string } })?.code
  ?? (e as { cause?: { code?: string } })?.cause?.code ?? '');

const parseJson = <T>(raw: unknown, fallback: T): T => {
  if (raw == null) return fallback;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) as T; } catch { return fallback; }
  }
  return raw as T;
};

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
const baseTemplateOf = (id: string): string => id.split('~')[0] ?? id;
const cardFromTemplateOrId = (id: string): UtCard | null => cardFromId(id.includes('~') ? id : `${id}~1`);

function cryptoSeed(): number {
  return randomBytes(4).readUInt32BE(0) || 1;
}

function divisionForPoints(points: number): UtDivision {
  let div: UtDivision = 'DIV_10';
  for (let i = 0; i < UT_DIVISIONS.length; i++) {
    if (points >= (DIVISION_THRESHOLDS[i] ?? Infinity)) div = UT_DIVISIONS[i];
  }
  return div;
}

/** Reconstrói uma carta possuída a partir do catálogo e aplica as etapas de EVO gravadas no Postgres. */
export function reconstructOwnedCard(record: OwnedCardRecord): UtCard | null {
  if (!record || typeof record.templateId !== 'string' || record.templateId.length > MAX_CARD_ID) return null;
  const base = cardFromTemplateOrId(record.templateId);
  if (!base) return null;
  const withId: UtCard = {
    ...base,
    id: typeof record.id === 'string' && record.id.length <= MAX_CARD_ID ? record.id : base.id,
    ...(record.untradeable ? { untradeable: true, quickSellCoins: 0 } : {}),
  };
  if (!record.evo) return withId;
  const applied = applyEvoToCard(withId, record.evo);
  return {
    ...applied,
    evo: {
      trackId: record.evo.trackId,
      stage: record.evo.stage,
      progress: Array.isArray(record.evo.progress) ? [...record.evo.progress] : [],
      completed: Boolean(record.evo.completed),
      baseOverall: record.evo.baseOverall ?? base.overall,
    },
  };
}

function normalizeProgression(raw: ServerProgressionState | null | undefined, now: number): Required<ServerProgressionState> {
  const day = dayOf(now);
  const week = weekOf(now);
  const prev = raw ?? {};
  const sameDay = prev.day === day;
  const sameWeek = prev.week === week;
  return {
    day,
    week,
    dailyClaimed: sameDay && Array.isArray(prev.dailyClaimed) ? [...prev.dailyClaimed] : [],
    weeklyClaimed: sameWeek && Array.isArray(prev.weeklyClaimed) ? [...prev.weeklyClaimed] : [],
    milestoneClaimed: Array.isArray(prev.milestoneClaimed) ? [...prev.milestoneClaimed] : [],
    dailyProgress: sameDay && prev.dailyProgress ? { ...prev.dailyProgress } : {},
    weeklyProgress: sameWeek && prev.weeklyProgress ? { ...prev.weeklyProgress } : {},
    debutClaimed: Array.isArray(prev.debutClaimed) ? [...prev.debutClaimed] : [],
    packsOpened: Math.max(0, Math.round(Number(prev.packsOpened) || 0)),
    marketMoves: Math.max(0, Math.round(Number(prev.marketMoves) || 0)),
    battlesPlayed: Math.max(0, Math.round(Number(prev.battlesPlayed) || 0)),
    rivalsPlayed: Math.max(0, Math.round(Number(prev.rivalsPlayed) || 0)),
    totalWins: Math.max(0, Math.round(Number(prev.totalWins) || 0)),
    passXp: Math.max(0, Math.round(Number(prev.passXp) || 0)),
    unopenedPacks: prev.unopenedPacks && typeof prev.unopenedPacks === 'object' ? { ...prev.unopenedPacks } : {},
  };
}

function rowToSnapshot(row: Record<string, unknown>): AuthoritativeClubSnapshot {
  const elo = Number.isFinite(Number(row.elo)) ? Math.max(0, Math.min(4000, Math.round(Number(row.elo)))) : 1000;
  const rawDiv = String(row.division ?? '') as UtDivision;
  const rivalsPoints = Math.max(0, Math.round(Number(row.rivals_points) || 0));
  const division = UT_DIVISIONS.includes(rawDiv) ? rawDiv : divisionForPoints(rivalsPoints);
  return {
    email: String(row.email),
    clubName: cleanText(row.club_name, 24) || 'Meu Clube',
    clubTag: cleanText(row.club_tag, 5).toUpperCase() || 'CLB',
    coachId: findCoach(typeof row.coach_id === 'string' ? row.coach_id : null)?.id ?? null,
    coins: Math.max(0, Math.round(Number(row.coins) || 0)),
    elo,
    division,
    rivalsPoints,
    rivalsStreak: Math.max(0, Math.round(Number(row.rivals_streak) || 0)),
    rivalsBestStreak: Math.max(0, Math.round(Number(row.rivals_best_streak) || 0)),
    ownedCards: parseJson<OwnedCardRecord[]>(row.owned_cards, []),
    activeSquad: parseJson<string[]>(row.active_squad, []),
    weekendState: parseJson<ServerWeekendState | null>(row.weekend_state, null),
    draftState: parseJson<ServerDraftState | null>(row.draft_state, null),
    draftOffers: parseJson<ServerDraftOffers | null>(row.draft_offers, null),
    weeklyTargets: parseJson<ServerWeeklyTargets | null>(row.weekly_targets, null),
    progressionState: parseJson<ServerProgressionState>(row.progression_state, {}),
    economyState: parseJson<ServerEconomyState>(row.economy_state, {}),
    version: Math.max(1, Math.round(Number(row.version) || 1)),
  };
}

/** Resolve o e-mail autenticado a partir do token da conta (rtm_accounts). */
export async function authenticateUtToken(sql: RateSql, token: unknown): Promise<string | null> {
  if (typeof token !== 'string' || !token.trim()) return null;
  return sessionEmail(sql, token.trim());
}

/** Carrega o clube autoritativo do Postgres. Retorna null se não existir ou se a tabela ainda não foi migrada. */
export async function loadAuthoritativeClub(sql: RateSql, email: string): Promise<AuthoritativeClubSnapshot | null> {
  try {
    const rows = await sql`SELECT * FROM rtm_ult_clubs WHERE email = ${email} LIMIT 1`;
    return rows.length ? rowToSnapshot(rows[0]) : null;
  } catch (error) {
    if (errorCode(error) === '42P01') return null;
    throw error;
  }
}


/** Persiste alterações no clube com concorrência otimista (WHERE version = expectedVersion) para impedir race conditions e double-pay. */
export async function updateClubColumnsAtomic(
  sql: RateSql,
  email: string,
  expectedVersion: number,
  patch: {
    coins: number;
    ownedCards: OwnedCardRecord[];
    activeSquad: string[];
    coachId: string | null;
    progressionState: ServerProgressionState;
    economyState: ServerEconomyState;
    weekendState?: ServerWeekendState | null;
  },
): Promise<AuthoritativeClubSnapshot | null> {
  try {
    const rows = patch.weekendState !== undefined
      ? await sql`
          UPDATE rtm_ult_clubs
             SET coins = ${patch.coins},
                 owned_cards = ${JSON.stringify(patch.ownedCards)}::jsonb,
                 active_squad = ${JSON.stringify(patch.activeSquad)}::jsonb,
                 coach_id = ${patch.coachId},
                 weekend_state = ${patch.weekendState ? JSON.stringify(patch.weekendState) : null}::jsonb,
                 progression_state = ${JSON.stringify(patch.progressionState)}::jsonb,
                 economy_state = ${JSON.stringify(patch.economyState)}::jsonb,
                 version = version + 1,
                 updated_at = now()
           WHERE email = ${email} AND version = ${expectedVersion}
           RETURNING *`
      : await sql`
          UPDATE rtm_ult_clubs
             SET coins = ${patch.coins},
                 owned_cards = ${JSON.stringify(patch.ownedCards)}::jsonb,
                 active_squad = ${JSON.stringify(patch.activeSquad)}::jsonb,
                 coach_id = ${patch.coachId},
                 progression_state = ${JSON.stringify(patch.progressionState)}::jsonb,
                 economy_state = ${JSON.stringify(patch.economyState)}::jsonb,
                 version = version + 1,
                 updated_at = now()
           WHERE email = ${email} AND version = ${expectedVersion}
           RETURNING *`;
    return rows.length ? rowToSnapshot(rows[0]) : null;
  } catch (error) {
    if (errorCode(error) === '42703') {
      const rows = await sql`
        UPDATE rtm_ult_clubs
           SET coins = ${patch.coins},
               owned_cards = ${JSON.stringify(patch.ownedCards)}::jsonb,
               active_squad = ${JSON.stringify(patch.activeSquad)}::jsonb,
               coach_id = ${patch.coachId},
               version = version + 1,
               updated_at = now()
         WHERE email = ${email} AND version = ${expectedVersion}
         RETURNING *`;
      return rows.length ? rowToSnapshot(rows[0]) : null;
    }
    throw error;
  }
}

/** Gera 10 cartas iniciais legítimas no servidor caso o cliente não envie um kit inicial válido. */
function generateServerStarterKit(): { ownedCards: OwnedCardRecord[]; activeSquad: string[]; coachId: string | null } {
  const rng = makeRng(cryptoSeed());
  const cores = starterCores(cryptoSeed());
  const core = cores[0];
  if (!core) {
    const fallback = PLAYER_ROLES.map((role, i) => {
      const tpl = UT_CARD_CATALOG.find((c) => c.rarity === 'BASE' && c.role === role && c.overall <= MAX_STARTER_OVR)!;
      return { id: `${tpl.templateId}~s${i + 1}`, templateId: tpl.templateId, untradeable: true };
    });
    return { ownedCards: fallback, activeSquad: fallback.map((c) => c.id), coachId: null };
  }
  const templates = starterCards(core, rng);
  const ownedCards = templates.map((t, i) => ({ id: `${t.templateId}~s${i + 1}`, templateId: t.templateId, untradeable: true }));
  return { ownedCards, activeSquad: ownedCards.slice(0, 5).map((c) => c.id), coachId: core.coach.id };
}

/**
 * Sanitiza cartas no primeiro bootstrap: só aceita cartas iniciais legítimas (raridade BASE e overall <= 80).
 * Cartas de raridade alta (DESTAQUE, MVP EVENTO, MAJOR FOIL, LENDA) são rejeitadas para impedir injeção.
 */
function sanitizeStarterOwnedCards(input: unknown): OwnedCardRecord[] {
  if (!Array.isArray(input)) return [];
  const out: OwnedCardRecord[] = [];
  const seen = new Set<string>();
  const seenPlayers = new Set<string>();
  for (const item of input.slice(0, MAX_OWNED_BOOTSTRAP)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<OwnedCardRecord>;
    const templateId = typeof raw.templateId === 'string' ? raw.templateId.slice(0, MAX_CARD_ID) : '';
    if (!templateId) continue;
    const card = cardFromTemplateOrId(templateId);
    if (!card || card.rarity !== 'BASE' || card.overall > MAX_STARTER_OVR) continue;
    if (seenPlayers.has(card.playerId)) continue;
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, MAX_CARD_ID) : `${templateId}#${out.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    seenPlayers.add(card.playerId);
    // No bootstrap inicial nenhuma EVO vem pronta do cliente: EVOs só avançam no servidor.
    out.push({ id, templateId, untradeable: true });
  }
  return out;
}

/** Inicializa o clube no Postgres na primeira sincronização da conta (nunca sobrescreve ELO/moedas/cartas existentes). */
export async function bootstrapAuthoritativeClub(
  sql: RateSql,
  email: string,
  input: {
    clubName?: unknown;
    clubTag?: unknown;
    coachId?: unknown;
    coins?: unknown;
    ownedCards?: unknown;
    activeSquad?: unknown;
  },
): Promise<AuthoritativeClubSnapshot> {
  const existing = await loadAuthoritativeClub(sql, email);
  if (existing) return existing;

  const clubName = cleanText(input.clubName, 24) || 'Meu Clube';
  const clubTag = cleanText(input.clubTag, 5).toUpperCase() || 'CLB';
  const rawCoins = Number(input.coins);
  const coins = Number.isFinite(rawCoins)
    ? Math.max(0, Math.min(STARTER_COINS_CAP, Math.round(rawCoins)))
    : STARTER_COINS_CAP;

  let ownedCards = sanitizeStarterOwnedCards(input.ownedCards);
  let coachId = coachFor(input.coachId, {});
  let activeSquad: string[];

  if (ownedCards.length < 5) {
    const kit = generateServerStarterKit();
    ownedCards = kit.ownedCards;
    activeSquad = kit.activeSquad;
    coachId = coachId ?? kit.coachId;
  } else {
    const ownedIds = new Set(ownedCards.map((c) => c.id));
    const rawSquad = Array.isArray(input.activeSquad) ? input.activeSquad.filter((id): id is string => typeof id === 'string') : [];
    activeSquad = rawSquad.filter((id) => ownedIds.has(id)).slice(0, 5);
    if (activeSquad.length < 5) activeSquad = ownedCards.slice(0, 5).map((c) => c.id);
  }

  const [row] = await sql`
    INSERT INTO rtm_ult_clubs (email, club_name, club_tag, coach_id, coins, elo, division, owned_cards, active_squad)
    VALUES (${email}, ${clubName}, ${clubTag}, ${coachId}, ${coins}, 1000, 'DIV_10', ${JSON.stringify(ownedCards)}::jsonb, ${JSON.stringify(activeSquad)}::jsonb)
    ON CONFLICT (email) DO NOTHING
    RETURNING *`;
  if (row) return rowToSnapshot(row);
  const loaded = await loadAuthoritativeClub(sql, email);
  if (!loaded) throw new Error('Falha ao carregar clube autoritativo.');
  return loaded;
}

/** Cinco cartas do clube que formam um quinteto válido, ou o motivo da recusa. Aceita o id da carta ou o do modelo dela. */
export function pickSquad(club: Pick<AuthoritativeClubSnapshot, 'ownedCards'>, wanted: unknown): { ok: true; ids: string[] } | { ok: false; code: string; message: string } {
  if (!Array.isArray(wanted) || wanted.length !== 5) return { ok: false, code: 'BAD_SQUAD', message: 'O quinteto titular precisa de exatamente 5 cartas.' };
  const byId = new Map(club.ownedCards.map((c) => [c.id, c]));
  const byTemplate = new Map(club.ownedCards.map((c) => [c.templateId, c]));
  const picked: UtCard[] = [];
  const ids: string[] = [];
  for (const rawId of wanted) {
    if (typeof rawId !== 'string') return { ok: false, code: 'BAD_SQUAD', message: 'Carta inválida no quinteto.' };
    const record = byId.get(rawId) ?? byTemplate.get(baseTemplateOf(rawId));
    if (!record) return { ok: false, code: 'UNOWNED_CARD', message: 'Elenco recusado: há carta que não pertence ao clube desta conta.' };
    const card = reconstructOwnedCard(record);
    if (!card) return { ok: false, code: 'BAD_SQUAD', message: 'Carta fora do catálogo.' };
    picked.push(card);
    ids.push(record.id);
  }
  const problem = squadProblem(picked);
  return problem ? { ok: false, code: 'BAD_SQUAD', message: problem } : { ok: true, ids };
}

/** O técnico pedido, se o clube pode usá-lo: os especiais só assinam por DME. */
const coachFor = (coachId: unknown, eco: ServerEconomyState): string | null =>
  coachesOf(eco).find((c) => c.id === coachId)?.id ?? null;

/** Atualiza apenas metadados e a escalação titular usando exclusivamente cartas que pertencem à conta no Postgres. */
export async function updateAuthoritativeLineup(
  sql: RateSql,
  email: string,
  input: { clubName?: unknown; clubTag?: unknown; coachId?: unknown; activeSquad: unknown },
  now = Date.now(),
): Promise<{ ok: true; club: AuthoritativeClubSnapshot } | { ok: false; code: string; message: string }> {
  const club = await loadAuthoritativeClub(sql, email);
  if (!club) return { ok: false, code: 'NO_CLUB', message: 'Clube ainda não inicializado nesta conta.' };
  const squad = pickSquad(club, input.activeSquad);
  if (!squad.ok) return squad;
  const { ids } = squad;

  const clubName = cleanText(input.clubName, 24) || club.clubName;
  const clubTag = cleanText(input.clubTag, 5).toUpperCase() || club.clubTag;
  const coachId = input.coachId === undefined ? club.coachId : coachFor(input.coachId, club.economyState);

  const prog = normalizeProgression(club.progressionState, now);
  prog.dailyProgress.clubAction = (prog.dailyProgress.clubAction ?? 0) + 1;
  try {
    const [updated] = await sql`
      UPDATE rtm_ult_clubs
         SET club_name = ${clubName},
             club_tag = ${clubTag},
             coach_id = ${coachId},
             active_squad = ${JSON.stringify(ids)}::jsonb,
             progression_state = ${JSON.stringify(prog)}::jsonb,
             version = version + 1,
             updated_at = now()
       WHERE email = ${email} AND version = ${club.version}
       RETURNING *`;
    if (!updated) return { ok: false, code: 'CONFLICT', message: 'Elenco atualizado por outra requisição. Tente novamente.' };
    return { ok: true, club: rowToSnapshot(updated) };
  } catch (error) {
    if (errorCode(error) === '42703') {
      const [updated] = await sql`
        UPDATE rtm_ult_clubs
           SET club_name = ${clubName},
               club_tag = ${clubTag},
               coach_id = ${coachId},
               active_squad = ${JSON.stringify(ids)}::jsonb,
               version = version + 1,
               updated_at = now()
         WHERE email = ${email} AND version = ${club.version}
         RETURNING *`;
      if (!updated) return { ok: false, code: 'CONFLICT', message: 'Elenco atualizado por outra requisição. Tente novamente.' };
      return { ok: true, club: rowToSnapshot(updated) };
    }
    throw error;
  }
}

/** Sorteia no servidor as 4 opções por função do UT Draft e salva em draft_offers para impedir escolha arbitrária. */
export async function rollAuthoritativeDraft(
  sql: RateSql,
  email: string,
): Promise<{ ok: true; club: AuthoritativeClubSnapshot; offers: ServerDraftOffers } | { ok: false; code: string; message: string }> {
  const club = await loadAuthoritativeClub(sql, email);
  if (!club) return { ok: false, code: 'NO_CLUB', message: 'Clube ainda não inicializado nesta conta.' };
  if (club.draftState?.active) return { ok: false, code: 'DRAFT_ACTIVE', message: 'Já existe uma campanha de UT Draft em andamento.' };
  // Impede reroll gratuito para farmar cartas melhores: mantém as mesmas ofertas até serem usadas.
  if (club.draftOffers && PLAYER_ROLES.every((r) => Array.isArray(club.draftOffers?.[r]) && club.draftOffers[r].length > 0)) {
    return { ok: true, club, offers: club.draftOffers };
  }
  if (club.coins < DRAFT_ENTRY_COINS) {
    return { ok: false, code: 'LOW_COINS', message: `Faltam ${DRAFT_ENTRY_COINS - club.coins} moedas para entrar no UT Draft.` };
  }
  const rng = makeRng(cryptoSeed());
  const usedPlayers = new Set<string>();
  const offers: ServerDraftOffers = {};
  for (const role of PLAYER_ROLES) {
    const pool = shuffle(rng, UT_CARD_CATALOG.filter((c) => c.role === role && !usedPlayers.has(c.playerId)));
    const picks: string[] = [];
    for (const c of pool) {
      if (usedPlayers.has(c.playerId)) continue;
      usedPlayers.add(c.playerId);
      picks.push(c.templateId);
      if (picks.length >= DRAFT_CHOICES) break;
    }
    offers[role] = picks;
  }
  try {
    const [updated] = await sql`
      UPDATE rtm_ult_clubs
         SET draft_offers = ${JSON.stringify(offers)}::jsonb,
             version = version + 1,
             updated_at = now()
       WHERE email = ${email} AND version = ${club.version}
       RETURNING *`;
    if (!updated) return { ok: false, code: 'CONFLICT', message: 'Ofertas atualizadas por outra requisição. Tente novamente.' };
    return { ok: true, club: rowToSnapshot(updated), offers };
  } catch (error) {
    if (errorCode(error) === '42703') {
      return { ok: true, club: { ...club, draftOffers: offers }, offers };
    }
    throw error;
  }
}

/** Inicia uma campanha de UT Draft Online no servidor, validando contra draft_offers (quando presente) e descontando a taxa. */
export async function startAuthoritativeDraft(
  sql: RateSql,
  email: string,
  squadTemplateIds: unknown,
): Promise<{ ok: true; club: AuthoritativeClubSnapshot } | { ok: false; code: string; message: string }> {
  const club = await loadAuthoritativeClub(sql, email);
  if (!club) return { ok: false, code: 'NO_CLUB', message: 'Clube ainda não inicializado nesta conta.' };
  if (club.draftState?.active) return { ok: false, code: 'DRAFT_ACTIVE', message: 'Já existe uma campanha de UT Draft em andamento.' };
  if (!club.draftOffers || !PLAYER_ROLES.every((r) => Array.isArray(club.draftOffers?.[r]) && club.draftOffers[r].length > 0)) {
    return { ok: false, code: 'NO_OFFERS', message: 'Sorteie as cartas do UT Draft no servidor antes de confirmar o elenco.' };
  }
  if (!Array.isArray(squadTemplateIds) || squadTemplateIds.length !== 5) {
    return { ok: false, code: 'BAD_SQUAD', message: 'O elenco do UT Draft precisa de 5 cartas válidas.' };
  }
  const cards: UtCard[] = [];
  const cleanIds: string[] = [];
  for (const id of squadTemplateIds) {
    if (typeof id !== 'string' || id.length > MAX_CARD_ID) return { ok: false, code: 'BAD_SQUAD', message: 'Carta inválida no Draft.' };
    const card = cardFromTemplateOrId(id);
    if (!card) return { ok: false, code: 'BAD_SQUAD', message: 'Carta do Draft fora do catálogo.' };
    // Se o servidor sorteou ofertas, cada carta precisa estar na oferta da sua função.
    if (club.draftOffers) {
      const roleOffers = club.draftOffers[card.role];
      if (!Array.isArray(roleOffers) || !roleOffers.includes(card.templateId)) {
        return { ok: false, code: 'BAD_SQUAD', message: 'Elenco recusado: escolha apenas cartas sorteadas pelo servidor neste UT Draft.' };
      }
    }
    cards.push(card);
    cleanIds.push(card.templateId);
  }
  const problem = squadProblem(cards);
  if (problem) return { ok: false, code: 'BAD_SQUAD', message: problem };
  if (club.coins < DRAFT_ENTRY_COINS) {
    return { ok: false, code: 'LOW_COINS', message: `Faltam ${DRAFT_ENTRY_COINS - club.coins} moedas para entrar no UT Draft.` };
  }
  const draftState: ServerDraftState = { active: true, round: 0, wins: 0, losses: 0, squad: cleanIds, claimed: false };
  try {
    const [updated] = await sql`
      UPDATE rtm_ult_clubs
         SET coins = coins - ${DRAFT_ENTRY_COINS},
             draft_state = ${JSON.stringify(draftState)}::jsonb,
             draft_offers = NULL,
             version = version + 1,
             updated_at = now()
       WHERE email = ${email} AND coins >= ${DRAFT_ENTRY_COINS} AND version = ${club.version}
       RETURNING *`;
    if (!updated) return { ok: false, code: 'LOW_COINS', message: 'Saldo insuficiente para iniciar o UT Draft.' };
    return { ok: true, club: rowToSnapshot(updated) };
  } catch (error) {
    if (errorCode(error) === '42703') {
      const [updated] = await sql`
        UPDATE rtm_ult_clubs
           SET coins = coins - ${DRAFT_ENTRY_COINS},
               draft_state = ${JSON.stringify(draftState)}::jsonb,
               version = version + 1,
               updated_at = now()
         WHERE email = ${email} AND coins >= ${DRAFT_ENTRY_COINS} AND version = ${club.version}
         RETURNING *`;
      if (!updated) return { ok: false, code: 'LOW_COINS', message: 'Saldo insuficiente para iniciar o UT Draft.' };
      return { ok: true, club: rowToSnapshot(updated) };
    }
    throw error;
  }
}

/** Abre um pacote no servidor (consome pack grátis se houver ou desconta moedas), sorteia cartas e salva em owned_cards. */
export async function openAuthoritativePack(
  sql: RateSql,
  email: string,
  packIdRaw: unknown,
  now = Date.now(),
): Promise<{ ok: true; club: AuthoritativeClubSnapshot; cards: UtCard[]; usedFreePack: boolean } | { ok: false; code: string; message: string }> {
  const club = await loadAuthoritativeClub(sql, email);
  if (!club) return { ok: false, code: 'NO_CLUB', message: 'Clube ainda não inicializado nesta conta.' };
  const packId = String(packIdRaw ?? '') as UtPackId;
  const pack = getUtPack(packId);
  if (!pack) return { ok: false, code: 'BAD_PACK', message: 'Pacote desconhecido.' };

  const prog = normalizeProgression(club.progressionState, now);
  const freeOwned = Math.max(0, Math.round(Number(prog.unopenedPacks[packId] ?? 0)));
  const cost = freeOwned > 0 ? 0 : pack.price;
  if (cost > 0 && club.coins < cost) {
    return { ok: false, code: 'LOW_COINS', message: `Faltam ${cost - club.coins} moedas para abrir ${pack.name}.` };
  }

  const rng = makeRng(cryptoSeed());
  const templates = rollPack(pack, rng);
  const baseSerial = club.ownedCards.length + 1;
  const cards = templates.map((t, i) => {
    const serial = baseSerial + i;
    const print = 1 + randomInt(PRINT_RUN[t.rarity]);
    return createUtCard(t, print, serial, false);
  });
  const newRecords: OwnedCardRecord[] = cards.map((c) => ({ id: c.id, templateId: c.templateId }));
  const nextOwned = [...club.ownedCards, ...newRecords];
  if (freeOwned > 0) prog.unopenedPacks[packId] = freeOwned - 1;
  prog.packsOpened += 1;
  prog.dailyProgress.clubAction = (prog.dailyProgress.clubAction ?? 0) + 1;

  try {
    const [updated] = await sql`
      UPDATE rtm_ult_clubs
         SET coins = coins - ${cost},
             owned_cards = ${JSON.stringify(nextOwned)}::jsonb,
             progression_state = ${JSON.stringify(prog)}::jsonb,
             version = version + 1,
             updated_at = now()
       WHERE email = ${email} AND coins >= ${cost} AND version = ${club.version}
       RETURNING *`;
    if (!updated) return { ok: false, code: 'LOW_COINS', message: 'Saldo insuficiente para abrir o pacote.' };
    return { ok: true, club: rowToSnapshot(updated), cards, usedFreePack: freeOwned > 0 };
  } catch (error) {
    if (errorCode(error) === '42703') {
      const [updated] = await sql`
        UPDATE rtm_ult_clubs
           SET coins = coins - ${cost},
               owned_cards = ${JSON.stringify(nextOwned)}::jsonb,
               version = version + 1,
               updated_at = now()
         WHERE email = ${email} AND coins >= ${cost} AND version = ${club.version}
         RETURNING *`;
      if (!updated) return { ok: false, code: 'LOW_COINS', message: 'Saldo insuficiente para abrir o pacote.' };
      return { ok: true, club: rowToSnapshot(updated), cards, usedFreePack: freeOwned > 0 };
    }
    throw error;
  }
}

/** Venda rápida autoritativa de cartas que pertencem à conta e não estão no quinteto titular. */
export async function quickSellAuthoritativeCards(
  sql: RateSql,
  email: string,
  cardIdsRaw: unknown,
): Promise<{ ok: true; club: AuthoritativeClubSnapshot; coinsAwarded: number } | { ok: false; code: string; message: string }> {
  const club = await loadAuthoritativeClub(sql, email);
  if (!club) return { ok: false, code: 'NO_CLUB', message: 'Clube ainda não inicializado nesta conta.' };
  if (!Array.isArray(cardIdsRaw) || !cardIdsRaw.length || cardIdsRaw.length > 20) {
    return { ok: false, code: 'BAD_CARDS', message: 'Selecione ao menos uma carta válida para venda rápida.' };
  }
  const activeSet = new Set(club.activeSquad);
  const sellSet = new Set(cardIdsRaw.filter((id): id is string => typeof id === 'string'));
  let coinsAwarded = 0;
  const remaining: OwnedCardRecord[] = [];
  let soldCount = 0;
  for (const record of club.ownedCards) {
    if (sellSet.has(record.id)) {
      if (activeSet.has(record.id)) {
        return { ok: false, code: 'IN_ACTIVE_SQUAD', message: 'Tire a carta do quinteto titular antes de vendê-la.' };
      }
      if (record.untradeable) return { ok: false, code: 'UNTRADEABLE', message: 'Carta intransferível não vira moeda.' };
      const card = reconstructOwnedCard(record);
      if (card) coinsAwarded += card.quickSellCoins;
      soldCount += 1;
    } else {
      remaining.push(record);
    }
  }
  if (soldCount === 0) return { ok: false, code: 'NOT_FOUND', message: 'Nenhuma carta elegível encontrada no clube.' };
  const [updated] = await sql`
    UPDATE rtm_ult_clubs
       SET coins = coins + ${coinsAwarded},
           owned_cards = ${JSON.stringify(remaining)}::jsonb,
           version = version + 1,
           updated_at = now()
     WHERE email = ${email} AND version = ${club.version}
     RETURNING *`;
  if (!updated) return { ok: false, code: 'CONFLICT', message: 'Venda rápida em conflito com outra ação. Tente novamente.' };
  return { ok: true, club: rowToSnapshot(updated), coinsAwarded };
}

/** Resgata um objetivo da Central de Objetivos validando conclusão real no servidor e atomicidade por version. */
export async function claimAuthoritativeObjective(
  sql: RateSql,
  email: string,
  objectiveIdRaw: unknown,
  now = Date.now(),
): Promise<{ ok: true; club: AuthoritativeClubSnapshot; coinsAwarded: number; xpAwarded: number } | { ok: false; code: string; message: string }> {
  const res = await executeAuthoritativeEconomyAction(sql, email, 'claim-objective', { objectiveId: String(objectiveIdRaw ?? '') }, now);
  if (!res.ok) return res;
  return { ok: true, club: res.club, coinsAwarded: res.coinsAwarded ?? 0, xpAwarded: res.xpAwarded ?? 0 };
}

/** Resgata todos os objetivos concluídos e pendentes em uma única chamada atômica no servidor. */
export async function claimAllAuthoritativeObjectives(
  sql: RateSql,
  email: string,
  now = Date.now(),
): Promise<{ ok: true; club: AuthoritativeClubSnapshot; coinsAwarded: number; xpAwarded: number } | { ok: false; code: string; message: string }> {
  const res = await executeAuthoritativeEconomyAction(sql, email, 'claim-all-objectives', {}, now);
  if (!res.ok) return res;
  return { ok: true, club: res.club, coinsAwarded: res.coinsAwarded ?? 0, xpAwarded: res.xpAwarded ?? 0 };
}

/** Resgata um passo da Trilha de Estreia validando conclusão real no servidor e atomicidade por version. */
export async function claimAuthoritativeDebutStep(
  sql: RateSql,
  email: string,
  stepIdRaw: unknown,
  now = Date.now(),
): Promise<{ ok: true; club: AuthoritativeClubSnapshot; coinsAwarded: number; xpAwarded: number } | { ok: false; code: string; message: string }> {
  const res = await executeAuthoritativeEconomyAction(sql, email, 'claim-debut', { stepId: String(stepIdRaw ?? '') as DebutStepId }, now);
  if (!res.ok) return res;
  return { ok: true, club: res.club, coinsAwarded: res.coinsAwarded ?? 0, xpAwarded: res.xpAwarded ?? 0 };
}

/** Resgata a recompensa em moedas e pacotes da Weekend Major ou do UT Draft diretamente no servidor. */
export async function claimAuthoritativeReward(
  sql: RateSql,
  email: string,
  kind: 'weekend' | 'draft',
  now = Date.now(),
): Promise<{ ok: true; club: AuthoritativeClubSnapshot; coinsAwarded: number } | { ok: false; code: string; message: string }> {
  const club = await loadAuthoritativeClub(sql, email);
  if (!club) return { ok: false, code: 'NO_CLUB', message: 'Clube ainda não inicializado nesta conta.' };

  // O prêmio inteiro (moedas, packs, cápsulas, tickets EVO, cosméticos, coach e carta sorteada) sai do grantReward do engine.
  let reward;
  let weekendState: ServerWeekendState | null | undefined;
  let draftState: ServerDraftState | null = club.draftState;
  if (kind === 'weekend') {
    const w = club.weekendState;
    if (!w || w.played === 0 || w.claimed) return { ok: false, code: 'NOTHING_TO_CLAIM', message: 'Nenhum prêmio de Weekend Major disponível.' };
    reward = weekendMajorTier(w.wins).reward;
    weekendState = { ...w, claimed: true };
  } else {
    const d = club.draftState;
    if (!d || d.claimed || (d.active && d.losses === 0 && d.round < 4)) {
      return { ok: false, code: 'NOTHING_TO_CLAIM', message: 'Nenhum prêmio de UT Draft disponível.' };
    }
    reward = DRAFT_REWARDS[Math.max(0, Math.min(4, d.wins))] ?? DRAFT_REWARDS[0];
    draftState = { ...d, active: false, claimed: true };
  }
  const coinsAwarded = reward.coins ?? 0;
  const granted = grantReward(clubToUtState(club, now), reward, `${kind}-${kind === 'weekend' ? club.weekendState!.week : club.draftState!.wins}`, now);
  const patch = utStateToClubPatch(granted.state, club, weekendState !== undefined ? { weekendState } : undefined);
  try {
    const rows = await sql`
      UPDATE rtm_ult_clubs
         SET coins = ${patch.coins},
             owned_cards = ${JSON.stringify(patch.ownedCards)}::jsonb,
             progression_state = ${JSON.stringify(patch.progressionState)}::jsonb,
             economy_state = ${JSON.stringify(patch.economyState)}::jsonb,
             weekend_state = ${(weekendState ?? club.weekendState) ? JSON.stringify(weekendState ?? club.weekendState) : null}::jsonb,
             draft_state = ${draftState ? JSON.stringify(draftState) : null}::jsonb,
             version = version + 1,
             updated_at = now()
       WHERE email = ${email} AND version = ${club.version}
       RETURNING *`;
    if (!rows.length) return { ok: false, code: 'CONFLICT', message: 'Prêmio já processado em outra requisição.' };
    return { ok: true, club: rowToSnapshot(rows[0]), coinsAwarded };
  } catch (error) {
    if (errorCode(error) !== '42703') throw error;
    // Sem a migration de progressão: mantém o comportamento antigo (moedas e packs).
    const prog = normalizeProgression(club.progressionState, now);
    for (const [packKey, qty] of Object.entries(reward.packs ?? {})) {
      const k = packKey as UtPackId;
      prog.unopenedPacks[k] = (prog.unopenedPacks[k] ?? 0) + (qty ?? 0);
    }
    const rows = kind === 'weekend'
      ? await sql`
          UPDATE rtm_ult_clubs
             SET coins = coins + ${coinsAwarded},
                 weekend_state = ${JSON.stringify(weekendState)}::jsonb,
                 version = version + 1,
                 updated_at = now()
           WHERE email = ${email} AND version = ${club.version}
           RETURNING *`
      : await sql`
          UPDATE rtm_ult_clubs
             SET coins = coins + ${coinsAwarded},
                 draft_state = ${JSON.stringify(draftState)}::jsonb,
                 version = version + 1,
                 updated_at = now()
           WHERE email = ${email} AND version = ${club.version}
           RETURNING *`;
    if (!rows.length) return { ok: false, code: 'CONFLICT', message: 'Prêmio já processado em outra requisição.' };
    return { ok: true, club: rowToSnapshot(rows[0]), coinsAwarded };
  }
}

export type ResolveClubResult =
  | { ok: true; club: VerifiedClub; email: string | null; matchForm: number; authoritative: boolean }
  | { ok: false; code: 'BAD_SQUAD' | 'NOT_ALLOWED'; message: string };

/**
 * Resolve o clube que entra numa partida online.
 * Quando a conta está autenticada e possui clube em rtm_ult_clubs:
 * - Recusa qualquer carta fora de owned_cards (ou fora do elenco sorteado no Draft);
 * - Reconstrói os bônus de EVO a partir do registro autoritativo do Postgres;
 * - Impõe o ELO e a divisão reais do Postgres (ignorando valores forjados pelo navegador);
 * - Valida janela e limite de partidas na Weekend Major e campanha ativa no UT Draft.
 * Quando requireAuthForRanked é true (produção em api/ut-online.ts), modos ranqueados (rivals/weekend/draft)
 * exigem conta autenticada + clube inicializado, bloqueando fallback de convidado.
 */
export async function resolveOnlineClub(
  sql: RateSql,
  input: {
    token?: unknown;
    requestedClub: unknown;
    mode: UtOnlineMatchMode;
    now?: number;
    enforceWeekendWindow?: boolean;
    requireAuthForRanked?: boolean;
  },
): Promise<ResolveClubResult> {
  const email = await authenticateUtToken(sql, input.token);
  const now = input.now ?? Date.now();
  const isRankedQueue = input.mode === 'rivals' || input.mode === 'weekend' || input.mode === 'draft';

  if (input.requireAuthForRanked && isRankedQueue && !email) {
    return { ok: false, code: 'NOT_ALLOWED', message: 'Entre na sua conta para disputar partidas ranqueadas no Ultimate.' };
  }

  if (email) {
    const serverClub = await loadAuthoritativeClub(sql, email);
    if (serverClub) {
      const req = (input.requestedClub ?? {}) as Partial<OnlineClub>;
      const reqSquad = Array.isArray(req.squad) ? req.squad : [];

      if (input.mode === 'weekend') {
        const slot = swissWindow(now);
        if (input.enforceWeekendWindow !== false && !slot.open) {
          return { ok: false, code: 'NOT_ALLOWED', message: 'A Weekend Major está fechada agora. Volte na janela de sexta a domingo.' };
        }
        const sameWeek = serverClub.weekendState?.week === slot.week ? serverClub.weekendState : null;
        if (!sameWeek && serverClub.rivalsPoints < WEEKEND_QUALIFY_POINTS) {
          return {
            ok: false,
            code: 'NOT_ALLOWED',
            message: `Classifique-se no Division Rivals (${WEEKEND_QUALIFY_POINTS} pts) para entrar na Weekend Major. Você tem ${serverClub.rivalsPoints} pts.`,
          };
        }
        if (sameWeek && sameWeek.played >= WEEKEND_MAJOR_MATCHES) {
          return { ok: false, code: 'NOT_ALLOWED', message: `Você já disputou todas as ${WEEKEND_MAJOR_MATCHES} partidas da Weekend Major desta semana.` };
        }
      }

      if (input.mode === 'draft') {
        const d = serverClub.draftState;
        if (!d || !d.active || d.losses > 0 || d.round >= 4) {
          return { ok: false, code: 'NOT_ALLOWED', message: 'Inicie uma campanha de UT Draft antes de entrar na fila do Draft.' };
        }
        const allowed = new Set(d.squad);
        const idsToUse = reqSquad.length === 5 ? reqSquad : d.squad;
        const draftCards: UtCard[] = [];
        for (const rawId of idsToUse) {
          if (typeof rawId !== 'string') return { ok: false, code: 'BAD_SQUAD', message: 'Elenco inválido para o UT Draft.' };
          const tpl = baseTemplateOf(rawId);
          if (!allowed.has(tpl)) return { ok: false, code: 'BAD_SQUAD', message: 'Elenco recusado: use apenas as 5 cartas sorteadas neste UT Draft.' };
          const card = cardFromTemplateOrId(tpl);
          if (!card) return { ok: false, code: 'BAD_SQUAD', message: 'Carta do Draft fora do catálogo.' };
          draftCards.push(card);
        }
        if (squadProblem(draftCards)) return { ok: false, code: 'BAD_SQUAD', message: 'Quinteto inválido no UT Draft.' };
        const profile: OnlineOpponent = {
          clubName: serverClub.clubName,
          clubTag: serverClub.clubTag,
          elo: serverClub.elo,
          division: serverClub.division,
          avgOverall: averageOverall(draftCards),
          chemistry: computeUtChemistry(draftCards).total,
          csChemistry: computeCsChemistry(draftCards, { coachId: serverClub.coachId }).total,
        };
        return { ok: true, club: { squad: draftCards, coachId: serverClub.coachId, profile }, email, matchForm: d.round, authoritative: true };
      }

      // Rivals, Weekend Major, Friendly ou Practice com clube autoritativo:
      // TODAS as 5 cartas precisam pertencer a serverClub.ownedCards, e seus bônus de EVO vêm do Postgres.
      const byId = new Map(serverClub.ownedCards.map((c) => [c.id, c]));
      const byTemplate = new Map(serverClub.ownedCards.map((c) => [c.templateId, c]));
      const chosenIds = reqSquad.length === 5 ? reqSquad : serverClub.activeSquad;
      if (chosenIds.length !== 5) {
        return { ok: false, code: 'BAD_SQUAD', message: 'Quinteto inválido: são cinco cartas de jogadores diferentes.' };
      }
      const ownedCards: UtCard[] = [];
      for (const rawId of chosenIds) {
        if (typeof rawId !== 'string' || rawId.length > MAX_CARD_ID) {
          return { ok: false, code: 'BAD_SQUAD', message: 'Carta inválida no elenco.' };
        }
        const record = byId.get(rawId) ?? byTemplate.get(baseTemplateOf(rawId));
        if (!record) {
          return { ok: false, code: 'BAD_SQUAD', message: 'Elenco recusado: há carta que não pertence ao clube desta conta.' };
        }
        const reconstructed = reconstructOwnedCard(record);
        if (!reconstructed) {
          return { ok: false, code: 'BAD_SQUAD', message: 'Carta fora do catálogo.' };
        }
        ownedCards.push(reconstructed);
      }
      if (squadProblem(ownedCards)) {
        return { ok: false, code: 'BAD_SQUAD', message: 'Quinteto inválido: são cinco cartas de jogadores diferentes.' };
      }
      const profile: OnlineOpponent = {
        clubName: serverClub.clubName,
        clubTag: serverClub.clubTag,
        elo: serverClub.elo,
        division: serverClub.division,
        avgOverall: averageOverall(ownedCards),
        chemistry: computeUtChemistry(ownedCards).total,
        csChemistry: computeCsChemistry(ownedCards, { coachId: serverClub.coachId }).total,
      };
      const slot = swissWindow(now);
      const sameWeek = serverClub.weekendState?.week === slot.week ? serverClub.weekendState : null;
      const matchForm = input.mode === 'weekend' ? (sameWeek ? sameWeek.wins - sameWeek.losses : 0) : 0;
      return { ok: true, club: { squad: ownedCards, coachId: serverClub.coachId, profile }, email, matchForm, authoritative: true };
    }

    if (input.requireAuthForRanked && isRankedQueue) {
      return { ok: false, code: 'NOT_ALLOWED', message: 'Sincronize seu clube antes de entrar na fila ranqueada.' };
    }
  }

  // Fallback para amistoso/treino ou testes locais sem requireAuthForRanked.
  const verified = verifyOnlineClub(input.requestedClub);
  if (!verified) return { ok: false, code: 'BAD_SQUAD', message: 'Quinteto inválido: são cinco cartas de jogadores diferentes.' };
  return { ok: true, club: verified, email, matchForm: 0, authoritative: false };
}

export interface RecordOnlineMatchInput {
  matchId: string;
  mode: UtOnlineMatchMode;
  roomCode: string;
  mapId: string | null;
  now?: number;
  /** Acabou porque alguém saiu ou caiu sem voltar. */
  forfeit?: boolean;
  seats: [
    { email: string | null; score: number; won: boolean; eloDelta: number; coins: number; points: number },
    { email: string | null; score: number; won: boolean; eloDelta: number; coins: number; points: number },
  ];
}

/** Desistências ranqueadas entre as duas contas. Placar que não fecha o mapa é de quem saiu no meio. */
async function pairForfeits(sql: RateSql, a: string, b: string, matchId: string, now: number): Promise<PairForfeit[]> {
  try {
    const rows = await sql`
      SELECT mode, winner_email, score_a, score_b, (extract(epoch FROM created_at) * 1000)::float8 AS at
        FROM rtm_ult_matches
       WHERE ((email_a = ${a} AND email_b = ${b}) OR (email_a = ${b} AND email_b = ${a}))
         AND mode IN ('rivals', 'weekend', 'draft') AND match_id <> ${matchId} AND winner_email IS NOT NULL
         AND created_at > ${new Date(now - LOOKBACK_MS).toISOString()}
       ORDER BY created_at DESC LIMIT 200`;
    return rows.filter((r) => !isMapOver(Number(r.score_a), Number(r.score_b))).map((r) => ({ winner: String(r.winner_email), at: Number(r.at), draft: r.mode === 'draft' }));
  } catch (error) {
    if (errorCode(error) === '42P01') return [];
    throw error;
  }
}

/**
 * Grava o resultado oficial de uma partida online no Postgres (idempotente por matchId).
 * Atualiza ELO, divisão, pontos, sequência, moedas, progresso de Weekend Major / Draft e Objetivos diretamente no servidor.
 */
export async function recordOnlineMatchResult(
  sql: RateSql,
  input: RecordOnlineMatchInput,
): Promise<[AuthoritativeMatchUpdate | null, AuthoritativeMatchUpdate | null]> {
  if (input.mode === 'friendly' || input.mode === 'practice') return [null, null];
  const [a, b] = input.seats;
  if (!a.email && !b.email) return [null, null];
  const now = input.now ?? Date.now();
  const slot = swissWindow(now);
  const winnerEmail = a.won ? a.email : b.won ? b.email : null;

  let voided: VoidedReason | undefined, review: ReviewReason[] = [];
  if (input.forfeit && winnerEmail) {
    const past = a.email && b.email ? await pairForfeits(sql, a.email, b.email, input.matchId, now) : [];
    ({ voided, review } = judgeForfeit(winnerEmail, a.score + b.score, now, past, input.mode === 'draft'));
  }
  /** Quem saiu perde como sempre. Quem ganhou de um par repetido não leva nem as moedas. */
  const paidTo = (seat: RecordOnlineMatchInput['seats'][number]) => {
    const empty = !!voided && seat.won, rated = input.mode === 'rivals' && !empty;
    return {
      empty,
      eloDelta: rated ? seat.eloDelta : 0,
      points: rated ? seat.points : 0,
      coins: empty && voided === 'REPEAT' ? 0 : Math.max(0, Math.round(seat.coins)),
    };
  };
  const paidA = paidTo(a), paidB = paidTo(b);

  try {
    const inserted = await sql`
      INSERT INTO rtm_ult_matches (
        match_id, mode, room_code, email_a, email_b, score_a, score_b, winner_email, map_id,
        elo_delta_a, elo_delta_b, coins_a, coins_b, points_a, points_b, created_at
      ) VALUES (
        ${input.matchId}, ${input.mode}, ${input.roomCode}, ${a.email}, ${b.email}, ${a.score}, ${b.score}, ${winnerEmail}, ${input.mapId},
        ${paidA.eloDelta}, ${paidB.eloDelta}, ${paidA.coins}, ${paidB.coins}, ${paidA.points}, ${paidB.points}, ${new Date(now).toISOString()}
      )
      ON CONFLICT (match_id) DO NOTHING
      RETURNING match_id`;
    if (!inserted.length) return [null, null];
  } catch (error) {
    if (errorCode(error) === '42P01') return [null, null];
    throw error;
  }

  async function applyToSeat(
    seat: RecordOnlineMatchInput['seats'][number],
    { empty, eloDelta, coins: coinsDelta, points: basePoints }: ReturnType<typeof paidTo>,
  ): Promise<AuthoritativeMatchUpdate | null> {
    if (!seat.email) return null;

    // Quem saiu, ou caiu e não voltou: perde como sempre, e a partida não rende passe, missões, metas nem EVO.
    const quit = !!input.forfeit && !seat.won;
    const passMode = input.mode === 'weekend' ? 'WEEKEND_MAJOR' : input.mode === 'draft' ? 'DRAFT' : 'RIVALS';

    // Concorrência otimista com retry (até 5 tentativas) para não sobrescrever ações simultâneas de economia/loja.
    for (let attempt = 0; attempt < 5; attempt++) {
      const club = await loadAuthoritativeClub(sql, seat.email);
      if (!club) return null;
      const marked = review.length ? { review: markReview(club.economyState.review, review, input.matchId, now) } : {};

      // Vitória anulada: entram só as moedas. Campanha, sequência, metas, passe e EVO ficam como estavam.
      if (empty) {
        const { elo, division, rivalsPoints, rivalsStreak, weekendState, draftState } = club, coins = club.coins + coinsDelta;
        const rows = await sql`
          UPDATE rtm_ult_clubs
             SET coins = ${coins}, economy_state = ${JSON.stringify({ ...club.economyState, ...marked })}::jsonb,
                 version = version + 1, updated_at = now()
           WHERE email = ${seat.email} AND version = ${club.version}
           RETURNING version`;
        if (!rows.length) continue;
        return { elo, division, rivalsPoints, rivalsStreak, coins, weekendState, draftState, coinsAwarded: coinsDelta, voided };
      }

      let elo = club.elo;
      let division = club.division;
      let rivalsPoints = club.rivalsPoints;
      let rivalsStreak = club.rivalsStreak;
      let rivalsBestStreak = club.rivalsBestStreak;
      let weekendState = club.weekendState;
      let draftState = club.draftState;
      const coins = club.coins + coinsDelta;

      const prog = normalizeProgression(club.progressionState, now);
      if (!quit) prog.dailyProgress.matches = (prog.dailyProgress.matches ?? 0) + 1;
      if (seat.won) {
        prog.dailyProgress.wins = (prog.dailyProgress.wins ?? 0) + 1;
        prog.totalWins += 1;
      }

      if (input.mode === 'rivals') {
        elo = Math.max(0, Math.min(4000, club.elo + eloDelta));
        rivalsStreak = seat.won ? club.rivalsStreak + 1 : 0;
        rivalsBestStreak = Math.max(club.rivalsBestStreak, rivalsStreak);
        const streakMult = seat.won && rivalsStreak >= RIVALS_STREAK_FROM ? RIVALS_STREAK_MULTIPLIER : 1;
        const gained = seat.won ? basePoints * streakMult : basePoints;
        rivalsPoints = Math.max(0, club.rivalsPoints + gained);
        division = divisionForPoints(rivalsPoints);
        if (!quit) prog.rivalsPlayed += 1;
        if (seat.won) prog.weeklyProgress.rivalsWins = (prog.weeklyProgress.rivalsWins ?? 0) + 1;
      } else if (input.mode === 'weekend') {
        const prev = club.weekendState?.week === slot.week
          ? club.weekendState
          : { week: slot.week, wins: 0, losses: 0, played: 0, claimed: false, results: [] as ('VITORIA' | 'DERROTA')[] };
        if (prev.played < WEEKEND_MAJOR_MATCHES) {
          weekendState = {
            ...prev,
            wins: prev.wins + (seat.won ? 1 : 0),
            losses: prev.losses + (seat.won ? 0 : 1),
            played: prev.played + 1,
            results: [...prev.results, seat.won ? 'VITORIA' : 'DERROTA'],
          };
        }
      } else if (input.mode === 'draft' && club.draftState?.active) {
        const nextWins = club.draftState.wins + (seat.won ? 1 : 0);
        const nextLosses = club.draftState.losses + (seat.won ? 0 : 1);
        const nextRound = seat.won ? club.draftState.round + 1 : club.draftState.round;
        const finished = !seat.won || nextWins >= 4;
        draftState = {
          ...club.draftState,
          active: !finished,
          round: nextRound,
          wins: nextWins,
          losses: nextLosses,
        };
      }

      const prevTargets = club.weeklyTargets?.week === slot.week
        ? club.weeklyTargets
        : { week: slot.week, wins: 0, matches: 0, points: 0 };
      const weeklyTargets: ServerWeeklyTargets | null = quit ? club.weeklyTargets : {
        week: slot.week,
        wins: prevTargets.wins + (seat.won ? 1 : 0),
        matches: prevTargets.matches + 1,
        points: prevTargets.points + Math.max(0, basePoints),
      };

      const utForMatch = clubToUtState(club, now);
      const matchLines = club.activeSquad.map((cardId) => ({
        cardId,
        kills: seat.won ? 18 : 12,
        entryKills: seat.won ? 3 : 1,
        clutches: seat.won ? 1 : 0,
        flashAssists: 2,
        headshots: seat.won ? 8 : 5,
        awpKills: 2,
      }));

      // Credita XP do Passe de Temporada e missões de partida autoritativamente no servidor.
      const prevPassXp = utForMatch.seasonPass?.xp ?? prog.passXp ?? 0;
      const passAfter = quit ? utForMatch : recordPassMatch(utForMatch, passMode, {
        matchId: input.matchId,
        mapId: (input.mapId ?? 'de_mirage') as import('../src/v3/types.ts').MapId,
        won: seat.won,
        lines: matchLines,
      }, now);
      const nextPass = passAfter.seasonPass;
      const nextPassXp = Math.max(prevPassXp, nextPass?.xp ?? prevPassXp);
      const passXpAwarded = Math.max(0, nextPassXp - prevPassXp);
      prog.passXp = Math.max(prog.passXp ?? 0, nextPassXp);
      const nextEconomyState: ServerEconomyState = {
        ...club.economyState,
        ...(nextPass ? { seasonPass: nextPass } : {}),
        ...marked,
      };

      // Avança EVOs ativas das cartas titulares em partidas online do clube (Rivals / Weekend Major).
      let nextOwnedCards = club.ownedCards;
      if (!quit && input.mode !== 'draft' && club.ownedCards.some((oc) => oc.evo && !oc.evo.completed)) {
        const evoAfter = recordEvoMatchProgress(utForMatch, {
          matchId: input.matchId,
          mapId: (input.mapId ?? 'de_mirage') as import('../src/v3/types.ts').MapId,
          won: seat.won,
          lines: matchLines,
        }).state;
        const byId = new Map(evoAfter.clubCards.map((card) => [card.id, card]));
        nextOwnedCards = club.ownedCards.map((oc) => {
          const updatedCard = byId.get(oc.id);
          if (!updatedCard?.evo) return oc;
          return {
            ...oc,
            evo: {
              trackId: updatedCard.evo.trackId,
              stage: updatedCard.evo.stage,
              progress: updatedCard.evo.progress,
              completed: updatedCard.evo.completed,
              baseOverall: updatedCard.evo.baseOverall,
            },
          };
        });
      }

      let updatedRows: Record<string, unknown>[];
      try {
        updatedRows = await sql`
          UPDATE rtm_ult_clubs
             SET coins = ${coins},
                 owned_cards = ${JSON.stringify(nextOwnedCards)}::jsonb,
                 elo = ${elo},
                 division = ${division},
                 rivals_points = ${rivalsPoints},
                 rivals_streak = ${rivalsStreak},
                 rivals_best_streak = ${rivalsBestStreak},
                 weekend_state = ${weekendState ? JSON.stringify(weekendState) : null}::jsonb,
                 draft_state = ${draftState ? JSON.stringify(draftState) : null}::jsonb,
                 weekly_targets = ${weeklyTargets ? JSON.stringify(weeklyTargets) : null}::jsonb,
                 progression_state = ${JSON.stringify(prog)}::jsonb,
                 economy_state = ${JSON.stringify(nextEconomyState)}::jsonb,
                 version = version + 1,
                 updated_at = now()
           WHERE email = ${seat.email} AND version = ${club.version}
           RETURNING version`;
      } catch (error) {
        if (errorCode(error) === '42703') {
          updatedRows = await sql`
            UPDATE rtm_ult_clubs
               SET coins = ${coins},
                   elo = ${elo},
                   division = ${division},
                   rivals_points = ${rivalsPoints},
                   rivals_streak = ${rivalsStreak},
                   rivals_best_streak = ${rivalsBestStreak},
                   weekend_state = ${weekendState ? JSON.stringify(weekendState) : null}::jsonb,
                   draft_state = ${draftState ? JSON.stringify(draftState) : null}::jsonb,
                   weekly_targets = ${weeklyTargets ? JSON.stringify(weeklyTargets) : null}::jsonb,
                   version = version + 1,
                   updated_at = now()
             WHERE email = ${seat.email} AND version = ${club.version}
             RETURNING version`;
        } else {
          throw error;
        }
      }

      if (updatedRows.length > 0) {
        return { elo, division, rivalsPoints, rivalsStreak, coins, weekendState, draftState, passXpAwarded, coinsAwarded: coinsDelta };
      }
    }
    return null;
  }

  return [
    await applyToSeat(a, paidA),
    await applyToSeat(b, paidB),
  ];
}
