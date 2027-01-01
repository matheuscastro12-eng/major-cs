// Peças comuns da carreira FM. Tudo puro: recebe estado, devolve estado novo.
import { makeRng } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { createYouthPlayer, FREE_AGENT_CLUB_ID, marketBuyoutK, PLAYER_ROLES } from '../../data/realTeams.ts';
import type { ClubTier, RealClub, RealPlayer } from '../../data/realTeams.ts';
import { SEASON_WEEKS } from '../../data/tournaments.ts';
import type { BrazilMilestone } from '../../data/tournaments.ts';
import type { ClubInfo, NewsItem, PlayerAttributes } from '../../types.ts';
import { clamp, hashSeed } from '../career.ts';
import { sponsorK } from './base/rules.ts';
import type { ChemWhy } from './chem/types.ts';
import type { BoardStatus, FmCareerState, FmLedgerCategory, InboxMessage, LegacyRole, StaffRole } from './types.ts';

export const MAX_ROSTER = 8;

/** Rótulo no meio da frase: só a inicial desce, e sigla fica como está ("AWP", "VRS"). */
export const lowerFirst = (text: string) => (/^\p{Lu}(?!\p{Lu})/u.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

export const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);
export const absWeek = (s: Pick<FmCareerState, 'season' | 'week'>) => (s.season - 1) * SEASON_WEEKS + s.week;
/** Semana da temporada, a partir da contada desde o começo da carreira. */
export const weekOfYear = (abs: number): number => ((abs - 1) % SEASON_WEEKS) + 1;
/** Promessas que este jogador já viu quebrar: a palavra seguinte vale menos, e o contrato custa mais. */
export const brokenPromises = (state: FmCareerState, playerId: string): number =>
  (state.depth?.promises ?? []).filter((p) => p.playerId === playerId && p.status === 'QUEBRADA').length;

/** O começo da semente de todo sorteio desta carreira. Save de antes da semente própria sorteia só pelo clube: o futuro dele não muda. */
export const drawKey = (s: Pick<FmCareerState, 'seed' | 'userClubId'>): string => (s.seed ? `${s.seed}-${s.userClubId}` : s.userClubId);
/** O mesmo para o sorteio que já tem dono, como um rival ou um jogador. */
export const drawPrefix = ({ seed }: Pick<FmCareerState, 'seed'>): string => (seed ? `${seed}-` : '');

/** Mesmo save, mesma semana e mesmo assunto: mesmo sorteio. */
export const rngFor = (s: FmCareerState, topic: string): Rng => makeRng(hashSeed(`${drawKey(s)}-${absWeek(s)}-${topic}`));

const ours = new WeakMap<FmCareerState, RealClub>();
/** O estado nunca muda no lugar, então cada um procura o clube na lista uma vez só. */
export function getUserClub(state: FmCareerState): RealClub {
  const known = ours.get(state);
  if (known) return known;
  const club = state.clubs.find((c) => c.id === state.userClubId);
  if (!club) throw new Error(`Clube do usuário fora do save: ${state.userClubId}`);
  ours.set(state, club);
  return club;
}

const rolls = new WeakMap<readonly RealClub[], Map<string, RealClub>>();
/** O clube pelo id. A lista também nunca muda no lugar: quem pergunta por mil jogadores não a percorre mil vezes. */
export function clubById({ clubs }: Pick<FmCareerState, 'clubs'>, id: string): RealClub | undefined {
  let roll = rolls.get(clubs);
  if (!roll) rolls.set(clubs, (roll = new Map(clubs.map((c) => [c.id, c]))));
  return roll.get(id);
}

/** O clube do usuário ainda não tem os cinco: sem jogo, sem treino e sem cobrança por resultado. */
export const isBuilding = (state: Pick<FmCareerState, 'clubs' | 'userClubId'>): boolean => !!clubById(state, state.userClubId)?.building;

export const startersOf = (club: RealClub) => club.players.filter((p) => p.isStarter);
export const benchOf = (club: RealClub) => club.players.filter((p) => !p.isStarter);

export function updateClub(state: FmCareerState, id: string, change: (club: RealClub) => RealClub): FmCareerState {
  return { ...state, clubs: state.clubs.map((c) => (c.id === id ? change(c) : c)) };
}

export const updateUserPlayers = (state: FmCareerState, change: (p: RealPlayer) => RealPlayer): FmCareerState =>
  updateClub(state, state.userClubId, (c) => ({ ...c, players: c.players.map(change) }));

// ─── Registros ───────────────────────────────────────────────────────────────

export function pushNews(state: FmCareerState, item: Omit<NewsItem, 'id' | 'time'>): FmCareerState {
  const news: NewsItem = {
    id: `fn-${state.nextSerial}`, time: `T${state.season} • SEMANA ${String(state.week).padStart(2, '0')}`, ...item,
  };
  return { ...state, nextSerial: state.nextSerial + 1, news: [news, ...state.news].slice(0, 60) };
}

/** Folha, comissão e patrocínio são derivados do clube: recalcule depois de mexer no elenco. */
export function syncFinances(state: FmCareerState): FmCareerState {
  const club = getUserClub(state);
  return {
    ...state,
    finances: {
      ...state.finances,
      balanceK: club.balanceK,
      monthlyPayrollK: club.players.reduce((s, p) => s + p.salaryK, 0),
      monthlyStaffK: [...state.staff, ...state.legacy.hired].reduce((s, m) => s + m.salaryK, 0),
      monthlySponsorK: sponsorK(state),
    },
  };
}

/** Única porta de entrada e saída de dinheiro do usuário. */
export function book(state: FmCareerState, label: string, amountK: number, category: FmLedgerCategory): FmCareerState {
  const next = updateClub(state, state.userClubId, (c) => ({ ...c, balanceK: c.balanceK + amountK }));
  const { finances } = state;
  return syncFinances({
    ...next,
    nextSerial: state.nextSerial + 1,
    finances: {
      ...finances,
      prizeMoneyK: finances.prizeMoneyK + (category === 'PREMIACAO' ? amountK : 0),
      stickerMoneyK: finances.stickerMoneyK + (category === 'STICKERS' ? amountK : 0),
      ledger: [
        { id: `fl-${state.nextSerial}`, season: state.season, week: state.week, label, amountK, category },
        ...finances.ledger,
      ].slice(0, 120),
    },
  });
}

export type InboxDraft = Pick<InboxMessage, 'from' | 'senderName' | 'subject' | 'body' | 'choices' | 'playerId'>
  & Partial<Pick<InboxMessage, 'kind' | 'link' | 'opponentId' | 'mapId' | 'pressId' | 'decisionId' | 'story' | 'desk'>>;

const INBOX_LIMIT = 50;

export function pushInbox(state: FmCareerState, draft: InboxDraft): FmCareerState {
  const message: InboxMessage = {
    ...draft, id: `msg-${state.nextSerial}`, season: state.season, week: state.week, read: false, answered: false,
  };
  // Proposta ainda aberta não sai da caixa, por mais cartas que cheguem.
  const open = new Set((state.diary?.events ?? []).flatMap((e) => (e.ref.kind === 'SALE' && (e.status === 'OPEN' || e.status === 'DEFERRED') ? [e.ref.messageId] : [])));
  const inbox = [message, ...state.inbox];
  return { ...state, nextSerial: state.nextSerial + 1, inbox: inbox.filter((m, i) => i < INBOX_LIMIT || open.has(m.id)) };
}

function moodOf(confidence: number): BoardStatus['mood'] {
  return confidence >= 80 ? 'ENCANTADA' : confidence >= 55 ? 'SATISFEITA' : confidence >= 35 ? 'ATENTA' : 'IMPACIENTE';
}

export function shiftBoard(state: FmCareerState, delta: number): FmCareerState {
  const confidence = clamp(Math.round(state.board.confidence + delta), 0, 100);
  return { ...state, board: { ...state.board, confidence, mood: moodOf(confidence) } };
}

const CHEM_LOG = 60;
/** Põe no extrato o que já mudou no entrosamento. O mesmo motivo na mesma semana soma numa linha só. */
export function noteChemistry(state: FmCareerState, by: number, why: ChemWhy, about?: string): FmCareerState {
  const chem = state.depth?.chem;
  if (!by || !chem) return state;
  const now = absWeek(state);
  const same = chem.log.find((n) => n.absWeek === now && n.why === why && n.about === about);
  const log = same ? chem.log.flatMap((n) => (n !== same ? [n] : n.by + by ? [{ ...n, by: n.by + by }] : [])) : [{ absWeek: now, why, by, ...(about && { about }) }, ...chem.log].slice(0, CHEM_LOG);
  return { ...state, depth: { ...state.depth!, chem: { ...chem, log } } };
}
/** Única porta do entrosamento do time: muda o número e diz por quê. */
export function shiftChemistry(state: FmCareerState, delta: number, why: ChemWhy = 'CONVERSA', about?: string): FmCareerState {
  const chemistry = clamp(Math.round(state.chemistry + delta), 0, 100);
  return noteChemistry({ ...state, chemistry }, chemistry - state.chemistry, why, about);
}

export function completeMilestone(state: FmCareerState, id: BrazilMilestone['id']): FmCareerState {
  const milestone = state.brazilMilestones.find((m) => m.id === id);
  if (!milestone || milestone.completed) return state;
  return pushNews(
    { ...state, brazilMilestones: state.brazilMilestones.map((m) => (m.id === id ? { ...m, completed: true } : m)) },
    { category: 'Circuito', title: `Jornada Brasil: ${lowerFirst(milestone.label)}`, body: 'Mais um passo do caminho até o Major.' },
  );
}

/** Nível contratado, sem a ajuda dos ex-jogadores. É o que se paga para subir. */
export const hiredStaffLevel = (state: FmCareerState, role: StaffRole) => state.staff.find((m) => m.role === role)?.level ?? 0;

const LEGACY_OF: Partial<Record<StaffRole, LegacyRole>> = { ASSISTENTE_TATICO: 'TECNICO', ANALISTA_DEMO: 'ANALISTA', OLHEIRO_CHEFE: 'OLHEIRO' };

/** Nível em jogo, 0..5: o contratado mais metade do nível do ex-jogador da mesma área. */
export function staffLevel(state: FmCareerState, role: StaffRole): number {
  const legend = state.legacy.hired.find((m) => m.role === LEGACY_OF[role]);
  return Math.min(5, hiredStaffLevel(state, role) + Math.ceil((legend?.level ?? 0) / 2));
}

// ─── Elenco ──────────────────────────────────────────────────────────────────

/** Completa os cinco titulares: primeiro o banco, de preferência na função vaga; depois um jovem. */
export function ensureFiveStarters(club: RealClub, serial: string): RealClub {
  if (club.building) return club;
  let players = club.players;
  for (let i = 0; ; i++) {
    const starters = players.filter((p) => p.isStarter);
    if (starters.length >= 5) return players === club.players ? club : { ...club, players };
    const open = PLAYER_ROLES.find((r) => !starters.some((p) => p.role === r)) ?? 'ANCHOR';
    const [sub] = players.filter((p) => !p.isStarter)
      .sort((a, b) => Number(b.role === open) - Number(a.role === open) || b.overall - a.overall);
    players = sub
      ? players.map((p) => (p.id === sub.id ? { ...p, isStarter: true } : p))
      : [...players, createYouthPlayer(club.id, club.region, open, `${serial}-${i}`, true)];
  }
}

export function toFreeAgent(player: RealPlayer): RealPlayer {
  const free: RealPlayer = { ...player, clubId: FREE_AGENT_CLUB_ID, isStarter: false, contractMonths: 0, buyoutK: 0 };
  delete free.loan;
  return free;
}

/** Um ponto de overall a mais ou a menos, com três atributos acompanhando: os do treino que puxou, ou sorteados. */
export function changeOverall(player: RealPlayer, delta: 1 | -1, rng: Rng, trained?: readonly number[]): RealPlayer {
  const attributes = [...player.attributes] as PlayerAttributes;
  for (let i = 0; i < 3; i++) {
    const at = trained?.[i] ?? Math.floor(rng() * attributes.length);
    attributes[at] = clamp(attributes[at] + delta, 30, 99);
  }
  const overall = clamp(player.overall + delta, 55, 97);
  const potential = Math.max(overall, delta < 0 ? player.potential - 1 : player.potential);
  return {
    ...player, overall, potential, attributes,
    buyoutK: marketBuyoutK(overall, potential, player.contractMonths, player.salaryK),
  };
}

export const ageGrowthFactor = (age: number) => (age <= 19 ? 1.5 : age <= 22 ? 1 : age <= 25 ? 0.5 : 0.15);

// ─── Força e ranking ─────────────────────────────────────────────────────────

export const lineupStrength = (club: RealClub) => mean(startersOf(club).map((p) => p.overall));

/** Força do time do usuário na escala de overall: titulares ajustados por entrosamento, moral, fadiga e funções vagas. */
export function computeFmTeamRating(state: FmCareerState): number {
  const { squad, roles, chemistry, morale, fatigue } = teamRatingParts(state);
  return Math.round(clamp(squad + roles + chemistry + morale + fatigue, 1, 99) * 10) / 10;
}

/** As parcelas da força do time, em pontos: o quinteto, função sem dono, entrosamento, moral e cansaço. */
export function teamRatingParts(state: FmCareerState): Record<'squad' | 'roles' | 'chemistry' | 'morale' | 'fatigue', number> {
  const starters = startersOf(getUserClub(state));
  return {
    squad: mean(starters.map((p) => p.overall)),
    roles: PLAYER_ROLES.filter((r) => !starters.some((p) => p.role === r)).length * -1.5,
    chemistry: (state.chemistry - 60) * 0.04,
    morale: (mean(starters.map((p) => p.morale)) - 70) * 0.04,
    fatigue: -Math.max(0, mean(starters.map((p) => p.fatigue)) - 30) * 0.06,
  };
}

export const winProbability = (strengthGap: number) => 1 / (1 + Math.exp(-strengthGap / 6));
/** Um mapa entre dois outros clubes, só pelo elenco. Medido em 1.089 jogos reais de 2026: a mesma distância decide menos do que na conta da partida do usuário. */
export const circuitChance = (a: RealClub, b: RealClub) => winProbability((lineupStrength(a) - lineupStrength(b)) * 0.75);
/** Chance de chegar primeiro a `need` mapas, com a chance de cada mapa da série e os já ganhos e perdidos. */
export function raceChance(maps: readonly number[], need: number, won = 0, lost = 0): number {
  if (won >= need || lost >= need) return Number(won >= need);
  const p = maps[won + lost];
  return p * raceChance(maps, need, won + 1, lost) + (1 - p) * raceChance(maps, need, won, lost + 1);
}
/** Expectativa pelo ranking. Um ponto de força equivale a cerca de 70 pontos de VRS. */
export const vrsExpectation = (pointsGap: number) => 1 / (1 + Math.exp(-pointsGap / 420));
/** Por série do usuário. A semana tem de uma a seis delas. */
const USER_VRS_K = 30;
/** Pontos de ranking que uma série do usuário rende num evento, contra um rival `pointsGap` pontos abaixo. */
export const seriesPoints = (event: { vrsWeight: number }, pointsGap: number, won: boolean): number =>
  Math.round(USER_VRS_K * event.vrsWeight * (Number(won) - vrsExpectation(pointsGap)));
/** Jogar no domingo, depois do sábado de campeonato, cansa em dobro. */
const SECOND_DAY = 2;
/** Cansaço que uma série deixa em cada titular. Um clube de topo joga perto de 200 mapas por temporada: a carga por mapa é pequena, a do calendário cheio não. */
export const seriesFatigue = (event: { lan: boolean }, maps: number, sunday = false): number => Math.round(maps * (event.lan ? 1.2 : 0.9) * (sunday ? SECOND_DAY : 1));

export const tierForRank = (rank: number): ClubTier => (rank <= 16 ? 1 : rank <= 36 ? 2 : 3);
/**
 * A posição em degraus, para medir distância entre dois clubes. Do 40º para baixo a tabela é apertada: cinco posições
 * lá valem uma no topo.
 */
export const rungOf = (rank: number): number => (rank <= 40 ? rank : 40 + (rank - 40) * 0.2);

export function rankClubs(clubs: RealClub[]): RealClub[] {
  return [...clubs]
    .sort((a, b) => b.vrsPoints - a.vrsPoints || a.vrsRank - b.vrsRank)
    .map((c, i) => ({ ...c, vrsRank: i + 1, tier: tierForRank(i + 1) }));
}

/** Clube real no formato que a partida ao vivo e os componentes de escudo já usam. */
export function toClubInfo(club: RealClub): ClubInfo {
  const { id, name, tag, region, vrsRank, vrsPoints, form, primaryColor, secondaryColor, accentColor, crest, mapWinrates } = club;
  return { id, name, tag, region, vrsRank, vrsPoints, form, primaryColor, secondaryColor, accentColor, ...(crest && { crest }), mapWinrates };
}

/** Até esta idade ninguém sabe ao certo onde o jogador chega. */
const UNWRITTEN_AGE = 22;
/** O teto de cada jovem muda um pouco de uma carreira para outra: quem já jogou uma não sabe de cor quem vai explodir na próxima. */
export const ownFuture = <P extends Pick<RealPlayer, 'id' | 'age' | 'overall' | 'potential'>>(p: P, seed: string): P =>
  (p.age > UNWRITTEN_AGE ? p : { ...p, potential: clamp(p.potential + Math.round((makeRng(hashSeed(`${seed}-teto-${p.id}`))() - 0.5) * 8), p.overall, 99) });
