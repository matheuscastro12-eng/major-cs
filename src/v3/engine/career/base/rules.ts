// A sede do clube: onde ele mora hoje, o que isso custa por mês e o que muda no patrocínio, na bilheteria e no treino.
// A origem (club.region, bandeira e torcida) nunca muda. Só dado e conta: quem mexe no save é move.ts.
import { REAL_CLUBS, regionOfNation } from '../../../data/realTeams.ts';
import type { RealPlayer, RegionId } from '../../../data/realTeams.ts';
import { homeRegion, SEASON_WEEKS } from '../../../data/tournaments.ts';
import type { VenueThemeId } from '../../../data/tournaments.ts';
import type { FmCareerState } from '../types.ts';

export type BaseCity = 'budapest' | 'malta' | 'cologne' | 'austin' | 'rio' | 'shanghai';
/** Uma cidade, ou o país de origem. */
export type BasePlace = BaseCity | 'HOME';

export interface CityOffer {
  id: BaseCity;
  region: RegionId;
  /** ISO do país. */
  country: string;
  venue: VenueThemeId;
  /** Semanas até o visto sair e o clube chegar. */
  weeks: number;
  /** Mudança: parte fixa, em mil, e quantas folhas de um mês ela leva. */
  moveK: number;
  movePayrolls: number;
  /** Conta do mês: parte fixa, em mil, e parte da folha. */
  rentK: number;
  rentShare: number;
  /** O que a cidade soma ao nível de treino da região. */
  training: number;
}
/** Só cidade com imagem própria em public/art/arena. */
export const CITIES: readonly CityOffer[] = [
  { id: 'budapest', region: 'EU', country: 'HU', venue: 'budapest', weeks: 2, moveK: 45, movePayrolls: 0.6, rentK: 5, rentShare: 0.05, training: 0 },
  { id: 'malta', region: 'EU', country: 'MT', venue: 'malta', weeks: 1, moveK: 70, movePayrolls: 0.8, rentK: 7, rentShare: 0.08, training: 0 },
  { id: 'cologne', region: 'EU', country: 'DE', venue: 'cologne', weeks: 2, moveK: 80, movePayrolls: 1.2, rentK: 9, rentShare: 0.12, training: 0.008 },
  { id: 'austin', region: 'NA', country: 'US', venue: 'austin', weeks: 4, moveK: 80, movePayrolls: 1.2, rentK: 9, rentShare: 0.12, training: 0 },
  { id: 'rio', region: 'BR/SA', country: 'BR', venue: 'rio', weeks: 2, moveK: 40, movePayrolls: 0.6, rentK: 4, rentShare: 0.04, training: 0 },
  { id: 'shanghai', region: 'ASIA', country: 'CN', venue: 'shanghai', weeks: 3, moveK: 60, movePayrolls: 0.9, rentK: 6, rentShare: 0.08, training: 0 },
];
export const cityOffer = (id: BasePlace): CityOffer | null => CITIES.find((c) => c.id === id) ?? null;

/** Voltar é mais barato que ir, e não tem conta de casa nova. */
export const RETURN = { weeks: 1, moveK: 25, movePayrolls: 0.4 } as const;

export interface ClubBase {
  city: BasePlace;
  region: RegionId;
  /** Semana absoluta em que o clube chegou. */
  since: number;
  /** O clube nasceu aqui: não há patrocinador nem torcida para trás. */
  born?: true;
  /** Semanas que ainda faltam para cada um se adaptar. */
  adapting?: Record<string, number>;
  /** Regiões em que cada um já morou com o clube. */
  lived?: Record<string, RegionId[]>;
  /** Semanas que uma conversa tirou da adaptação de cada um, até a chegada. */
  eased?: Record<string, number>;
  /** A mudança assinada, até a chegada. */
  move?: { city: BasePlace; region: RegionId; asked: number; arrives: number };
  /** O que já virou notícia desde a chegada. */
  told?: ('VITORIA' | 'TITULO')[];
}

const userClub = (state: FmCareerState) => state.clubs.find((c) => c.id === state.userClubId)!;
/** O clube mora fora da região de origem? */
export const isAway = (state: FmCareerState): boolean => !!state.base && homeRegion(state) !== userClub(state).region;
const now = (state: FmCareerState) => (state.season - 1) * SEASON_WEEKS + state.week;

// ─── Patrocínio ──────────────────────────────────────────────────────────────

/** O que o mercado de cada região paga a mais, em pontos percentuais. */
const SPONSOR_MARKET: Record<RegionId, number> = { 'BR/SA': 0, CIS: 0, ASIA: 4, EU: 5, NA: 10 };
/** Semanas em que o patrocinador de antes já reduziu e o de agora ainda não chegou, e quanto isso tira. */
export const SPONSOR_GAP = { weeks: 12, away: -10, home: -4 } as const;
/** Quanto a sede muda no patrocínio de hoje, em pontos percentuais. */
export function sponsorShift(state: FmCareerState): number {
  const { base } = state;
  if (!base) return 0;
  const away = isAway(state);
  if (!base.born && now(state) - base.since < SPONSOR_GAP.weeks) return away ? SPONSOR_GAP.away : base.city === 'HOME' ? SPONSOR_GAP.home : 0;
  return SPONSOR_MARKET[base.region] - SPONSOR_MARKET[userClub(state).region];
}
export const sponsorK = (state: FmCareerState): number => {
  const { monthlySponsorK } = userClub(state), shift = sponsorShift(state);
  return shift ? Math.round(monthlySponsorK * (1 + shift / 100)) : monthlySponsorK;
};

// ─── Bilheteria ──────────────────────────────────────────────────────────────

/** Loja e bilheteria de quem mora longe da torcida: começa nesta parte, e cada vitória devolve um ponto. */
export const GATE_AWAY = 60;
/** Quanto da loja e da bilheteria fica, em %. */
export function gatePct(state: FmCareerState): number {
  if (!isAway(state)) return 100;
  const { since } = state.base!;
  let wins = 0;
  for (const m of state.matchHistory) {
    if (now({ ...state, season: m.season, week: m.week }) < since) break;
    wins += Number(m.result === 'V');
  }
  return Math.min(100, GATE_AWAY + wins);
}

// ─── Conta da casa ───────────────────────────────────────────────────────────

const payrollK = (state: FmCareerState) => userClub(state).players.reduce((s, p) => s + p.salaryK, 0);
/** O que a sede custa por mês, em mil. Quem mora onde nasceu não paga nada a mais. */
export const rentK = (state: FmCareerState): number => (state.base ? rentAt(state, state.base.city) : 0);
/** O que esta sede custaria por mês com o elenco de hoje. */
export function rentAt(state: FmCareerState, place: BasePlace): number {
  const city = cityOffer(place);
  return city ? Math.round(city.rentK + payrollK(state) * city.rentShare) : 0;
}
export function moveCostK(state: FmCareerState, place: BasePlace): number {
  const { moveK, movePayrolls } = cityOffer(place) ?? RETURN;
  return Math.round(moveK + payrollK(state) * movePayrolls);
}

// ─── Treino ──────────────────────────────────────────────────────────────────

/** O nível de quem está por perto para treinar, somado à chance semanal de subir um ponto. */
const TRAINING: Record<RegionId, number> = { 'BR/SA': 0, ASIA: 0, NA: 0.006, CIS: 0.012, EU: 0.016 };
/** Quanto a sede soma à chance de subir. Só conta a diferença para a região de origem. */
export const trainingEdge = (state: FmCareerState): number =>
  (isAway(state) ? TRAINING[state.base!.region] - TRAINING[userClub(state).region] + (cityOffer(state.base!.city)?.training ?? 0) : 0);

// ─── Adaptação ───────────────────────────────────────────────────────────────

/** O que uma semana longe tira de quem ainda não se adaptou, e o entrosamento que a chegada custa por titular nessa situação. */
export const HOMESICK = { morale: -2, burnout: 1.5, chemistry: -1 } as const;
export type AdaptReason = 'ORIGEM' | 'MOROU' | 'FORA_ANTES' | 'VETERANO' | 'GRUPO' | 'LONGE';
const ADAPT_WEEKS = 8;
const CLOSE_GROUP = 75;
let startRegion: Map<string, RegionId> | null = null;
/** Região do clube em que ele estava quando o mundo do jogo começa. */
const startedIn = (id: string) => (startRegion ??= new Map(REAL_CLUBS.flatMap((c) => c.players.map((p) => [p.id, c.region] as const)))).get(id);

/** Semanas até ele se sentir em casa na região, e por quê. Só entram a origem, a idade, o tempo que já viveu fora e o grupo. */
export function adaptation(state: FmCareerState, p: RealPlayer, region: RegionId): { weeks: number; why: AdaptReason[] } {
  const born = regionOfNation(p.nationality);
  if (born === region) return { weeks: 0, why: ['ORIGEM'] };
  const places = [startedIn(p.id), ...(state.base?.lived?.[p.id] ?? [])];
  if (places.includes(region)) return { weeks: 0, why: ['MOROU'] };
  const why: AdaptReason[] = [];
  let weeks = ADAPT_WEEKS;
  if (places.some((r) => r && r !== born)) { weeks -= 2; why.push('FORA_ANTES'); }
  if (p.age >= 27) { weeks -= 1; why.push('VETERANO'); }
  if (state.chemistry >= CLOSE_GROUP) { weeks -= 1; why.push('GRUPO'); }
  return { weeks, why: why.length ? why : ['LONGE'] };
}

/** Uma conversa encurtou a adaptação: na viagem ela espera a chegada; já instalado, vale na hora. */
export function easeMove(state: FmCareerState, playerId: string, weeks: number): FmCareerState {
  const { base } = state;
  if (!base) return state;
  if (base.move) return { ...state, base: { ...base, eased: { ...base.eased, [playerId]: weeks } } };
  const left = base.adapting?.[playerId];
  return left ? { ...state, base: { ...base, adapting: { ...base.adapting, [playerId]: Math.max(1, left - weeks) } } } : state;
}
