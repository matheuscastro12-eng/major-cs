// Calendário anual de CS2 em 26 semanas, temas de arena e a trilha "Jornada Brasil → Major".
import type { ClubTier, RegionId } from './realTeams.ts';
import type { VenueContext } from '../types.ts';

export type VenueThemeId =
  | 'rio' | 'katowice' | 'cologne' | 'copenhagen' | 'austin' | 'shanghai' | 'riyadh' | 'malta' | 'bootcamp';

export interface VenueTheme {
  id: VenueThemeId;
  city: string;
  arena: string;
  eventTag: string;
  accent: string;
  accentSoft: string;
  atmosphere: string;
}

export const VENUE_THEMES: Record<VenueThemeId, VenueTheme> = {
  rio: { id: 'rio', city: 'Rio de Janeiro', arena: 'Farmasi Arena', eventTag: 'IEM Rio', accent: '#F2B441', accentSoft: '#1F8A5B', atmosphere: 'Ouro quente e esmeralda. A torcida canta do aquecimento ao último round.' },
  katowice: { id: 'katowice', city: 'Katowice', arena: 'Spodek Arena', eventTag: 'IEM Katowice', accent: '#7FA6C9', accentSoft: '#C9D3DC', atmosphere: 'Azul-aço e cromo gelado. O disco do Spodek no inverno polonês.' },
  cologne: { id: 'cologne', city: 'Colônia', arena: 'Lanxess Arena', eventTag: 'IEM Cologne', accent: '#C2273D', accentSoft: '#8D949C', atmosphere: 'Carmim e aço. A Catedral do Counter-Strike com a casa cheia.' },
  copenhagen: { id: 'copenhagen', city: 'Copenhague', arena: 'Royal Arena', eventTag: 'BLAST Copenhagen', accent: '#3D7FD9', accentSoft: '#CFE3F2', atmosphere: 'Azul nórdico e gelo. Público técnico, barulho na hora certa.' },
  austin: { id: 'austin', city: 'Austin', arena: 'Moody Center', eventTag: 'Major Austin', accent: '#C9713A', accentSoft: '#E8B65A', atmosphere: 'Cobre do deserto e âmbar. Major em solo texano.' },
  shanghai: { id: 'shanghai', city: 'Xangai', arena: 'Oriental Sports Center', eventTag: 'Major Shanghai', accent: '#C4242B', accentSoft: '#D9B25A', atmosphere: 'Vermelho-laca e dourado. Bastões de luz em toda a arquibancada.' },
  riyadh: { id: 'riyadh', city: 'Riad', arena: 'Boulevard City', eventTag: 'EWC Riyadh', accent: '#D6B36A', accentSoft: '#2A2622', atmosphere: 'Ouro-areia e ônix. A maior premiação do ano.' },
  malta: { id: 'malta', city: 'St. Julian’s', arena: 'Estúdio ESL Malta', eventTag: 'ESL Pro League', accent: '#2C8FB8', accentSoft: '#E3D9C3', atmosphere: 'Azul-mediterrâneo e calcário. Estúdio fechado, série longa.' },
  bootcamp: { id: 'bootcamp', city: 'Online', arena: 'Estúdio Técnico', eventTag: 'Circuito Online', accent: '#8A93A0', accentSoft: '#2A2F36', atmosphere: 'Sala escura, fone fechado e cinco cadeiras. Só o servidor importa.' },
};

/** Sede com palco pronto em public/art/arena (scripts/bake-arena.ts) e gente na arquibancada: tem entrada e cerimônia. */
export const hasStage = (venue?: VenueContext): venue is VenueContext =>
  !!venue && venue.crowdSize >= 1000 && venue.venueId !== 'bootcamp';

export type TournamentKind =
  | 'LIGA' | 'CUP' | 'QUALIFICATORIO' | 'LAN' | 'RMR' | 'MAJOR' | 'PAUSA';
export type MajorStage = 'CHALLENGERS' | 'LEGENDS' | 'CHAMPIONS';
export type ArenaPressure = 'BAIXA' | 'MEDIA' | 'ALTA' | 'MAXIMA';

export interface Tournament {
  id: string;
  name: string;
  tier: ClubTier;
  kind: TournamentKind;
  venue: VenueThemeId;
  /** Vazio = aberto a todas as regiões. */
  regions: RegionId[];
  /** Pior posição no VRS que ainda recebe convite. */
  maxVrsRank: number;
  /** Melhor posição que ainda disputa: times do topo não jogam a base do circuito. */
  minVrsRank: number;
  prizePoolK: number;
  /** Peso dos pontos de VRS em jogo. */
  vrsWeight: number;
  lan: boolean;
  crowdSize: number;
  pressure: ArenaPressure;
  /** RMR e Major do mesmo ciclo compartilham o id. */
  majorCycle?: 'austin' | 'shanghai' | 'budapest';
  /** Fase disputada nesta semana do Major. */
  majorStage?: 'CHALLENGERS' | 'LEGENDS';
}

export interface CalendarWeek {
  week: number;
  label: string;
  tournaments: Tournament[];
}

type Template = Omit<Tournament, 'id'>;

const event = (
  name: string, tier: ClubTier, kind: TournamentKind, venue: VenueThemeId, prizePoolK: number, crowdSize: number,
  extra: Partial<Template> = {},
): Template => ({
  name, tier, kind, venue, prizePoolK, crowdSize,
  regions: [],
  maxVrsRank: { 1: 16, 2: 30, 3: 99 }[tier],
  minVrsRank: { 1: 1, 2: 8, 3: 16 }[tier],
  vrsWeight: { 1: 1.6, 2: 1.2, 3: 0.8 }[tier],
  lan: crowdSize > 0,
  pressure: crowdSize >= 14000 ? 'MAXIMA' : crowdSize >= 5000 ? 'ALTA' : crowdSize > 0 ? 'MEDIA' : 'BAIXA',
  ...extra,
});

const SA: RegionId[] = ['BR/SA'];

const T3 = {
  gc: event('GC Série A', 3, 'LIGA', 'bootcamp', 40, 0, { regions: SA }),
  dust2: event('Liga Dust2 Brasil', 3, 'LIGA', 'bootcamp', 35, 0, { regions: SA }),
  cctSa: event('CCT South America', 3, 'LIGA', 'bootcamp', 50, 0, { regions: SA }),
  cctEu: event('CCT Europe', 3, 'LIGA', 'bootcamp', 50, 0, { regions: ['EU', 'CIS'] }),
  cbcs: event('CBCS', 3, 'CUP', 'bootcamp', 60, 0, { regions: SA }),
  fire: event('FiReLEAGUE', 3, 'LAN', 'bootcamp', 70, 1500, { regions: SA }),
  eclSa: event('ESL Challenger League SA', 3, 'LIGA', 'bootcamp', 50, 0, { regions: SA }),
  eclEu: event('ESL Challenger League EU', 3, 'LIGA', 'bootcamp', 60, 0, { regions: ['EU', 'CIS'] }),
  eclNa: event('ESL Challenger League NA', 3, 'LIGA', 'bootcamp', 50, 0, { regions: ['NA'] }),
  cash: event('Cash Cup', 3, 'CUP', 'bootcamp', 12, 0, { vrsWeight: 0.5 }),
  open: event('Open Qualifier', 3, 'QUALIFICATORIO', 'bootcamp', 8, 0, { vrsWeight: 0.7 }),
};
const T2 = {
  eclMalta: event('ESL Challenger LAN Malta', 2, 'LAN', 'malta', 100, 1800),
  eclCph: event('ESL Challenger LAN Copenhagen', 2, 'LAN', 'copenhagen', 100, 2500),
  thunderpick: event('Thunderpick World Championship', 2, 'LIGA', 'bootcamp', 250, 0),
  elisa: event('Elisa Masters', 2, 'LAN', 'copenhagen', 200, 4000),
  closed: event('Closed Qualifier', 2, 'QUALIFICATORIO', 'bootcamp', 30, 0),
};
const T1 = {
  katowice: event('IEM Katowice', 1, 'LAN', 'katowice', 1000, 11500),
  cologne: event('IEM Cologne', 1, 'LAN', 'cologne', 1000, 16000),
  rio: event('IEM Rio', 1, 'LAN', 'rio', 1000, 15000),
  blast: event('BLAST Premier Copenhagen', 1, 'LAN', 'copenhagen', 425, 12000),
  epl: event('ESL Pro League Malta', 1, 'LAN', 'malta', 750, 1200, { maxVrsRank: 20 }),
  ewc: event('Esports World Cup Riyadh', 1, 'LAN', 'riyadh', 1250, 8000),
};
const BREAK = event('Player Break', 1, 'PAUSA', 'bootcamp', 0, 0, { maxVrsRank: 99, vrsWeight: 0 });

type Cycle = NonNullable<Tournament['majorCycle']>;

function rmr(majorCycle: Cycle): Template[] {
  const base = { majorCycle, maxVrsRank: 36, minVrsRank: 1, vrsWeight: 1.5 };
  return [
    event('RMR Américas', 2, 'RMR', 'rio', 250, 6000, { ...base, regions: ['BR/SA', 'NA'] }),
    event('RMR Europa', 2, 'RMR', 'malta', 250, 1800, { ...base, regions: ['EU', 'CIS'] }),
    event('RMR Ásia', 2, 'RMR', 'shanghai', 250, 5000, { ...base, regions: ['ASIA'] }),
  ];
}

const MAJORS: Record<Cycle, [name: string, venue: VenueThemeId, crowd: number]> = {
  austin: ['Major Austin', 'austin', 15000],
  shanghai: ['Major Shanghai', 'shanghai', 18000],
  budapest: ['Major Budapest', 'katowice', 14000],
};

function major(majorCycle: Cycle, majorStage: 'CHALLENGERS' | 'LEGENDS'): Template {
  const [name, venue, crowd] = MAJORS[majorCycle];
  // Sem vaga pelo RMR, só o top 12 recebe convite direto.
  return event(name, 1, 'MAJOR', venue, 1250, crowd, { majorCycle, majorStage, maxVrsRank: 12, vrsWeight: 2.2 });
}

const WEEKS: [label: string, tournaments: Template[]][] = [
  ['Abertura em Copenhague', [T1.blast, T2.thunderpick, T3.cctSa, T3.cctEu, T3.eclNa, T3.cash]],
  ['Inverno em Katowice', [T1.katowice, T2.closed, T3.gc, T3.eclEu, T3.cash]],
  ['Playoffs no Spodek', [T1.katowice, T2.eclMalta, T3.dust2, T3.cctEu, T3.cash]],
  ['Copenhague', [T1.blast, T2.elisa, T3.eclSa, T3.eclEu, T3.eclNa, T3.cash]],
  ['Seletivas do RMR', [T1.epl, T2.closed, T3.open]],
  ['RMR de Austin', [...rmr('austin'), T3.open]],
  ['Pro League', [T1.epl, T2.eclCph, T3.cctSa, T3.cctEu, T3.cash]],
  ['Challengers • Major Austin', [major('austin', 'CHALLENGERS'), T2.thunderpick, T3.cbcs, T3.eclEu, T3.cash]],
  ['Legends • Major Austin', [major('austin', 'LEGENDS'), T2.closed, T3.cbcs, T3.cctEu, T3.cash]],
  ['Player Break', [BREAK]],
  ['Volta do circuito', [T1.epl, T2.elisa, T3.gc, T3.eclEu, T3.eclNa, T3.cash]],
  ['Rio de Janeiro', [T1.rio, T2.eclMalta, T3.fire, T3.cctEu, T3.cash]],
  ['Seletivas do RMR', [T1.blast, T2.closed, T3.open]],
  ['RMR de Xangai', [...rmr('shanghai'), T3.open]],
  ['Riad', [T1.ewc, T2.thunderpick, T3.dust2, T3.eclEu, T3.eclNa, T3.cash]],
  ['Final em Riad', [T1.ewc, T2.eclCph, T3.cctSa, T3.cctEu, T3.cash]],
  ['Challengers • Major Shanghai', [major('shanghai', 'CHALLENGERS'), T2.elisa, T3.eclSa, T3.eclEu, T3.cash]],
  ['Legends • Major Shanghai', [major('shanghai', 'LEGENDS'), T2.closed, T3.gc, T3.cctEu, T3.cash]],
  ['Player Break', [BREAK]],
  ['Colônia', [T1.cologne, T2.eclMalta, T3.cbcs, T3.eclEu, T3.eclNa, T3.cash]],
  ['Playoffs na Catedral', [T1.cologne, T2.thunderpick, T3.fire, T3.cctEu, T3.cash]],
  ['Seletivas do RMR', [T1.blast, T2.closed, T3.open]],
  ['RMR de Budapeste', [...rmr('budapest'), T3.open]],
  ['Pro League', [T1.epl, T2.elisa, T3.dust2, T3.eclEu, T3.cash]],
  ['Challengers • Major Budapest', [major('budapest', 'CHALLENGERS'), T2.eclCph, T3.cctSa, T3.cctEu, T3.cash]],
  ['Legends • Major Budapest', [major('budapest', 'LEGENDS'), T2.closed, T3.eclSa, T3.eclNa, T3.cash]],
];

const slug = (text: string) => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const SEASON_CALENDAR: CalendarWeek[] = WEEKS.map(([label, tournaments], i) => ({
  week: i + 1,
  label,
  tournaments: tournaments.map((t) => ({ ...t, id: `w${String(i + 1).padStart(2, '0')}-${slug(t.name)}` })),
}));

export const SEASON_WEEKS = SEASON_CALENDAR.length;

export interface BrazilMilestone {
  id: 'primeira-vitoria' | 'top-30' | 'bootcamp-europa' | 'rmr-americas' | 'vaga-major' | 'legends' | 'campeao';
  label: string;
}

export const BRAZIL_JOURNEY_MILESTONES: BrazilMilestone[] = [
  { id: 'primeira-vitoria', label: 'Vencer a primeira partida no circuito brasileiro' },
  { id: 'top-30', label: 'Entrar no top 30 do VRS' },
  { id: 'bootcamp-europa', label: 'Completar um bootcamp na Europa' },
  { id: 'rmr-americas', label: 'Disputar o RMR Américas' },
  { id: 'vaga-major', label: 'Garantir vaga no Major' },
  { id: 'legends', label: 'Chegar à fase Legends' },
  { id: 'campeao', label: 'Ser campeão do Major' },
];

export function getCalendarWeek(week: number): CalendarWeek {
  return SEASON_CALENDAR[(((week - 1) % SEASON_WEEKS) + SEASON_WEEKS) % SEASON_WEEKS];
}

const isOpenTo = (t: Tournament, region?: RegionId) => !t.regions.length || !region || t.regions.includes(region);

/**
 * Torneios que o clube pode jogar na semana, do mais importante para o menos.
 * Sem region, a Jornada Brasil assume BR/SA e os demais veem os eventos de todas as regiões.
 */
export function getEligibleTournamentsForClub(
  clubTier: ClubTier, vrsRank: number, week: number, isBrazilJourney = false, region?: RegionId,
): Tournament[] {
  const home = region ?? (isBrazilJourney ? 'BR/SA' : undefined);
  return getCalendarWeek(week).tournaments
    .filter((t) => isOpenTo(t, home) && vrsRank <= t.maxVrsRank
      // Um clube Tier 3 bem ranqueado continua podendo jogar o circuito de base.
      && (vrsRank >= t.minVrsRank || (t.tier === 3 && clubTier === 3)))
    .sort((a, b) => a.tier - b.tier || b.prizePoolK - a.prizePoolK);
}

/** O mínimo do save que o calendário lê. FmCareerState atende. */
export interface CalendarState {
  week: number;
  userClubId: string;
  careerMode: 'GLOBAL' | 'BRASIL_MAJOR';
  clubs: { id: string; tier: ClubTier; vrsRank: number; region: RegionId }[];
  /** Ciclo de Major com vaga garantida pelo RMR. */
  majorSpot: Tournament['majorCycle'] | null;
  /** Campanha no Major em andamento. */
  majorRun: { cycle: NonNullable<Tournament['majorCycle']>; stage: MajorStage; eliminated: boolean } | null;
}

/** Torneio que o clube do usuário disputa na semana, ou null na pausa. */
export function getActiveTournamentForWeek(state: CalendarState): Tournament | null {
  const club = state.clubs.find((c) => c.id === state.userClubId);
  if (!club) return null;
  const { tournaments } = getCalendarWeek(state.week);
  if (tournaments.some((t) => t.kind === 'PAUSA')) return null;
  const eligible = getEligibleTournamentsForClub(
    club.tier, club.vrsRank, state.week, state.careerMode === 'BRASIL_MAJOR', club.region,
  );
  const majorEvent = tournaments.find((t) => t.kind === 'MAJOR');
  if (majorEvent) {
    const inMajor = majorEvent.majorStage === 'CHALLENGERS'
      ? state.majorSpot === majorEvent.majorCycle || eligible.includes(majorEvent)
      // A segunda semana é só de quem passou pela primeira.
      : state.majorRun?.cycle === majorEvent.majorCycle && state.majorRun?.stage !== 'CHALLENGERS';
    if (inMajor) return majorEvent;
  }
  return eligible.find((t) => t.kind !== 'MAJOR') ?? null;
}
