// Calendário anual de CS2 em 26 semanas, temas de arena e a trilha "Jornada Brasil → Major".
import type { ClubTier, RegionId } from './realTeams.ts';
import type { TrainingBlock } from '../engine/career/depth/types.ts';
import type { VenueContext } from '../types.ts';

export type VenueThemeId =
  | 'rio' | 'katowice' | 'cologne' | 'copenhagen' | 'austin' | 'shanghai' | 'budapest' | 'riyadh' | 'malta'
  | 'cluj' | 'astana' | 'belgrade' | 'gaia' | 'buenosAires' | 'bootcamp';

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
  katowice: { id: 'katowice', city: 'Cracóvia', arena: 'TAURON Arena', eventTag: 'IEM Kraków', accent: '#7FA6C9', accentSoft: '#C9D3DC', atmosphere: 'Azul-aço e cromo gelado. A maior arena da Polônia, no inverno.' },
  cologne: { id: 'cologne', city: 'Colônia', arena: 'Lanxess Arena', eventTag: 'IEM Cologne', accent: '#C2273D', accentSoft: '#8D949C', atmosphere: 'Carmim e aço. A Catedral do Counter-Strike com a casa cheia.' },
  copenhagen: { id: 'copenhagen', city: 'Copenhague', arena: 'Royal Arena', eventTag: 'BLAST Copenhagen', accent: '#3D7FD9', accentSoft: '#CFE3F2', atmosphere: 'Azul nórdico e gelo. Público técnico, barulho na hora certa.' },
  austin: { id: 'austin', city: 'Austin', arena: 'Moody Center', eventTag: 'Major Austin', accent: '#C9713A', accentSoft: '#E8B65A', atmosphere: 'Cobre do deserto e âmbar. Major em solo texano.' },
  shanghai: { id: 'shanghai', city: 'Xangai', arena: 'Oriental Sports Center', eventTag: 'Major Shanghai', accent: '#C4242B', accentSoft: '#D9B25A', atmosphere: 'Vermelho-laca e dourado. Bastões de luz em toda a arquibancada.' },
  budapest: { id: 'budapest', city: 'Budapeste', arena: 'MVM Dome', eventTag: 'Major Budapest', accent: '#B5483A', accentSoft: '#4F8A68', atmosphere: 'Tijolo e verde-garrafa. A cúpula nova da cidade, no fim do ano.' },
  riyadh: { id: 'riyadh', city: 'Riad', arena: 'Boulevard City', eventTag: 'EWC Riyadh', accent: '#D6B36A', accentSoft: '#2A2622', atmosphere: 'Ouro-areia e ônix. A maior premiação do ano.' },
  malta: { id: 'malta', city: 'St. Julian’s', arena: 'Estúdio ESL Malta', eventTag: 'ESL Pro League', accent: '#2C8FB8', accentSoft: '#E3D9C3', atmosphere: 'Azul-mediterrâneo e calcário. Estúdio fechado, série longa.' },
  cluj: { id: 'cluj', city: 'Cluj-Napoca', arena: 'BT Arena', eventTag: 'PGL Cluj-Napoca', accent: '#3E9A78', accentSoft: '#D08A5B', atmosphere: 'Verde-pinheiro e cobre. A PGL em casa, com a Transilvânia na arquibancada.' },
  astana: { id: 'astana', city: 'Astana', arena: 'Barys Arena', eventTag: 'PGL Astana', accent: '#4F9FC2', accentSoft: '#E0BE5A', atmosphere: 'Turquesa e ouro. A arena do hóquei troca o gelo pelo palco.' },
  belgrade: { id: 'belgrade', city: 'Belgrado', arena: 'Belgrade Arena', eventTag: 'PGL Belgrade', accent: '#C24A4A', accentSoft: '#A9B1BA', atmosphere: 'Vermelho e aço. Torcida dos Bálcãs, barulho do primeiro ao último round.' },
  gaia: { id: 'gaia', city: 'Vila Nova de Gaia', arena: 'SAW Esports Arena', eventTag: 'CCT Global Finals', accent: '#3D86A8', accentSoft: '#B0566A', atmosphere: 'Azul de azulejo e vinho. Arena pequena, a torcida a dois passos do palco.' },
  buenosAires: { id: 'buenosAires', city: 'Buenos Aires', arena: 'Movistar Arena', eventTag: 'FiReLEAGUE', accent: '#5E9FD0', accentSoft: '#E6C15C', atmosphere: 'Celeste e branco. A arquibancada pula antes do primeiro pistol.' },
  bootcamp: { id: 'bootcamp', city: 'Online', arena: 'Estúdio Técnico', eventTag: 'Circuito Online', accent: '#8A93A0', accentSoft: '#2A2F36', atmosphere: 'Sala escura, fone fechado e cinco cadeiras. Só o servidor importa.' },
};

/** Sede sem imagem própria em public/art/arena usa o palco mais parecido; título online sobe a taça no estúdio. */
const STAGE_ART: Partial<Record<VenueThemeId, VenueThemeId>> = {
  bootcamp: 'malta', cluj: 'budapest', astana: 'katowice', belgrade: 'cologne', gaia: 'malta', buenosAires: 'copenhagen',
};
export const stageArt = (venue: VenueThemeId): VenueThemeId => STAGE_ART[venue] ?? venue;

/** Sede com palco pronto em public/art/arena (scripts/bake-arena.ts) e gente na arquibancada: tem entrada dos times. */
export const hasStage = (venue?: VenueContext): venue is VenueContext =>
  !!venue && venue.crowdSize >= 1000 && venue.venueId !== 'bootcamp';

/** Em português, "na IEM" e "da Liga": liga, copa e a marca do organizador são femininas. Os outros não: "no Major", "do CCT". */
export const FEMININE_EVENTS = ['BLAST', 'Cash Cup', 'ESL', 'Elisa', 'Esports World Cup', 'FiReLEAGUE', 'GC Série A', 'IEM', 'Ladder', 'Liga', 'PGL'];
export const isFeminineEvent = (name: string): boolean => FEMININE_EVENTS.some((brand) => name.startsWith(brand));

export type TournamentKind =
  | 'LIGA' | 'CUP' | 'QUALIFICATORIO' | 'LAN' | 'MAJOR' | 'PAUSA';
/** Como o campeonato é disputado. As regras de cada um ficam em engine/career/formats.ts. */
export type FormatId =
  | 'MAJOR' | 'MASTERS_24' | 'MASTERS_16' | 'RIVALS_8' | 'PRO_LEAGUE' | 'WORLD_CUP' | 'SWISS_16' | 'GSL_16' | 'GSL_8' | 'CUP_16' | 'CUP_8';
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
  /** Ausente só na pausa. */
  format?: FormatId;
  /** Segunda semana de um evento: id da semana em que ele começou. Só joga quem segue vivo. */
  opensAt?: string;
  /** As duas semanas do mesmo Major compartilham o ciclo. */
  majorCycle?: 'austin' | 'shanghai' | 'budapest';
  /** Fase disputada nesta semana do Major: as três suíças ou o mata-mata. */
  majorStage?: 'CHALLENGERS' | 'LEGENDS';
}

export interface CalendarWeek {
  week: number;
  label: string;
  tournaments: Tournament[];
  /** No fim desta semana o ranking VRS fecha os convites deste Major. */
  cutFor?: NonNullable<Tournament['majorCycle']>;
}

/** O que é só de uma edição. */
type Edition = Pick<Tournament, 'name'> & Partial<Pick<Tournament, 'venue' | 'crowdSize' | 'pressure'>>;
type Template = Omit<Tournament, 'id' | 'opensAt'> & {
  secondWeek?: true;
  /** O nome que o evento tinha: o id de todo save sai dele. */
  key?: string;
  /** Evento que volta no mesmo ano: o nome que a n-ésima edição mostra, contando de 1. O id continua saindo de `name`, porque mora no save. */
  edition?: (n: number) => Edition;
};

/** Sem corte de ranking: qualquer clube da região entra. */
const OPEN_DOOR = 999;

const pressureOf = (crowdSize: number): ArenaPressure =>
  (crowdSize >= 14000 ? 'MAXIMA' : crowdSize >= 5000 ? 'ALTA' : crowdSize > 0 ? 'MEDIA' : 'BAIXA');

/** "Cash Cup 7", "CCT Europe Series 3". */
const numbered = (name: string) => ({ edition: (n: number): Edition => ({ name: `${name} ${n}` }) });
/** Cada edição com o nome dela, na ordem do ano. */
const named = (...names: string[]) => ({ edition: (n: number): Edition => ({ name: names[n - 1] }) });
/** Cada edição na cidade dela. */
const hosted = (...stops: [name: string, venue: VenueThemeId, crowdSize: number][]) => ({
  edition: (n: number): Edition => {
    const [name, venue, crowdSize] = stops[n - 1];
    return { name, venue, crowdSize, pressure: pressureOf(crowdSize) };
  },
});

const event = (
  name: string, tier: ClubTier, kind: TournamentKind, venue: VenueThemeId, prizePoolK: number, crowdSize: number, format?: FormatId,
  extra: Partial<Template> = {},
): Template => ({
  name, tier, kind, venue, prizePoolK, crowdSize, ...(format && { format }),
  regions: [],
  maxVrsRank: { 1: 16, 2: 36, 3: OPEN_DOOR }[tier],
  minVrsRank: { 1: 1, 2: 8, 3: 16 }[tier],
  vrsWeight: { 1: 1.6, 2: 1.2, 3: 0.8 }[tier],
  lan: crowdSize > 0,
  pressure: pressureOf(crowdSize),
  ...extra,
});

const SA: RegionId[] = ['BR/SA'];

const T3 = {
  gc: event('GC Série A', 3, 'LIGA', 'bootcamp', 40, 0, 'GSL_8', { regions: SA, ...numbered('GC Série A Etapa') }),
  dust2: event('Liga Dust2 Brasil', 3, 'LIGA', 'bootcamp', 35, 0, 'GSL_8', { regions: SA, ...numbered('Liga Dust2 Brasil Etapa') }),
  cctSa: event('CCT South America', 3, 'LIGA', 'bootcamp', 50, 0, 'GSL_8', { regions: SA, ...numbered('CCT South America Series') }),
  cctEu: event('CCT Europe', 3, 'LIGA', 'bootcamp', 50, 0, 'GSL_8', { regions: ['EU', 'CIS'], ...numbered('CCT Europe Series') }),
  cbcs: event('CBCS', 3, 'CUP', 'bootcamp', 60, 0, 'CUP_8', { regions: SA, ...named('CBCS Elite League', 'CBCS Masters', 'CBCS Invitational') }),
  fire: event('FiReLEAGUE', 3, 'LAN', 'buenosAires', 70, 1500, 'GSL_8', { regions: SA, ...named('FiReLEAGUE Latin Power', 'FiReLEAGUE Buenos Aires') }),
  eclSa: event('ESL Challenger League SA', 3, 'LIGA', 'bootcamp', 50, 0, 'GSL_8', { regions: SA, ...numbered('ESL Challenger League SA Cup') }),
  eclEu: event('ESL Challenger League EU', 3, 'LIGA', 'bootcamp', 60, 0, 'GSL_8', { regions: ['EU', 'CIS'], ...numbered('ESL Challenger League EU Cup') }),
  eclNa: event('ESL Challenger League NA', 3, 'LIGA', 'bootcamp', 50, 0, 'GSL_8', { regions: ['NA'], ...numbered('ESL Challenger League NA Cup') }),
  eclAp: event('ESL Challenger League AP', 3, 'LIGA', 'bootcamp', 50, 0, 'GSL_8', { regions: ['ASIA'], ...numbered('ESL Challenger League AP Cup') }),
  cash: event('Cash Cup', 3, 'CUP', 'bootcamp', 12, 0, 'CUP_8', { vrsWeight: 0.5, ...numbered('Cash Cup') }),
  open: event('Open Qualifier', 3, 'QUALIFICATORIO', 'bootcamp', 8, 0, 'CUP_8', { vrsWeight: 0.7, ...numbered('Open Qualifier') }),
};
const T2 = {
  eclMalta: event('ESL Challenger LAN Malta', 2, 'LAN', 'malta', 100, 1800, 'GSL_8', numbered('ESL Challenger Malta')),
  eclCph: event('ESL Challenger LAN Copenhagen', 2, 'LAN', 'copenhagen', 100, 2500, 'GSL_8', numbered('ESL Challenger Copenhagen')),
  thunderpick: event('Thunderpick World Championship', 2, 'LIGA', 'bootcamp', 250, 0, 'GSL_16',
    named('Thunderpick Series 1', 'Thunderpick Series 2', 'Thunderpick Series 3', 'Thunderpick World Championship')),
  elisa: event('Elisa Masters', 2, 'LAN', 'copenhagen', 200, 4000, 'GSL_16',
    named('Elisa Invitational Spring', 'Elisa Invitational Summer', 'Elisa Invitational Fall', 'Elisa Masters')),
  cctFinals: event('CCT Global Finals', 2, 'LAN', 'gaia', 250, 300, 'GSL_16', numbered('CCT Global Finals')),
  closed: event('Closed Qualifier', 2, 'QUALIFICATORIO', 'bootcamp', 30, 0, 'CUP_8', numbered('Closed Qualifier')),
};
const T1 = {
  katowice: event('IEM Kraków', 1, 'LAN', 'katowice', 1000, 15000, 'MASTERS_24', { maxVrsRank: 24, key: 'IEM Katowice' }),
  cologne: event('IEM Cologne', 1, 'LAN', 'cologne', 1000, 16000, 'MASTERS_24', { maxVrsRank: 24 }),
  rio: event('IEM Rio', 1, 'LAN', 'rio', 1000, 15000, 'MASTERS_16'),
  blast: event('BLAST Open Copenhagen', 1, 'LAN', 'copenhagen', 425, 12000, 'MASTERS_16', named('BLAST Open Spring', 'BLAST Open Fall')),
  rivals: event('BLAST Rivals Copenhagen', 1, 'LAN', 'copenhagen', 350, 12000, 'RIVALS_8', { maxVrsRank: 8, ...named('BLAST Rivals Spring', 'BLAST Rivals Fall') }),
  pgl: event('PGL Masters', 1, 'LAN', 'cluj', 1250, 9000, 'SWISS_16',
    hosted(['PGL Cluj-Napoca', 'cluj', 9000], ['PGL Astana', 'astana', 10000], ['PGL Belgrade', 'belgrade', 12000])),
  epl: event('ESL Pro League Malta', 1, 'LAN', 'malta', 750, 1200, 'PRO_LEAGUE', { maxVrsRank: 24, ...numbered('ESL Pro League Stage') }),
  ewc: event('Esports World Cup Riyadh', 1, 'LAN', 'riyadh', 1250, 8000, 'WORLD_CUP'),
};
const BREAK = event('Player Break', 1, 'PAUSA', 'bootcamp', 0, 0, undefined, { maxVrsRank: OPEN_DOOR, vrsWeight: 0 });

type Cycle = NonNullable<Tournament['majorCycle']>;

/** Última semana antes do corte: tudo que é jogo ainda mexe na lista de convites. */
const CUT_WEEK = [T1.pgl, T2.cctFinals, T3.cctSa, T3.cctEu, T3.eclNa, T3.eclAp, T3.open];
const second = (t: Template): Template => ({ ...t, secondWeek: true });

/** Convites do Major, todos pelo ranking. */
export const MAJOR_FIELD = 32;

const MAJORS: Record<Cycle, [name: string, venue: VenueThemeId, crowd: number]> = {
  austin: ['Major Austin', 'austin', 15000],
  shanghai: ['Major Shanghai', 'shanghai', 18000],
  budapest: ['Major Budapest', 'budapest', 14000],
};

function major(majorCycle: Cycle, majorStage: 'CHALLENGERS' | 'LEGENDS'): Template {
  const [name, venue, crowd] = MAJORS[majorCycle];
  return event(name, 1, 'MAJOR', venue, 1250, crowd, 'MAJOR', { majorCycle, majorStage, maxVrsRank: MAJOR_FIELD, vrsWeight: 2.2 });
}

const WEEKS: [label: string, tournaments: Template[], cutFor?: Cycle][] = [
  ['Abertura em Copenhague', [T1.blast, T2.thunderpick, T3.cctSa, T3.cctEu, T3.eclNa, T3.eclAp, T3.cash]],
  ['Inverno em Cracóvia', [T1.katowice, T2.closed, T3.gc, T3.eclEu, T3.cash]],
  ['Playoffs na TAURON Arena', [second(T1.katowice), T2.eclMalta, T3.dust2, T3.cctEu, T3.cash]],
  ['Copenhague', [T1.rivals, T2.elisa, T3.eclSa, T3.eclEu, T3.eclNa, T3.eclAp, T3.cash]],
  ['Reta final do VRS', [T1.epl, T2.closed, T3.open]],
  ['Corte do VRS • Major Austin', CUT_WEEK, 'austin'],
  ['Pro League', [T1.epl, T2.eclCph, T3.cctSa, T3.cctEu, T3.cash]],
  ['Fases suíças • Major Austin', [major('austin', 'CHALLENGERS'), T2.thunderpick, T3.cbcs, T3.eclEu, T3.cash]],
  ['Playoffs • Major Austin', [major('austin', 'LEGENDS'), T2.closed, T3.cbcs, T3.cctEu, T3.cash]],
  ['Player Break', [BREAK]],
  ['Volta do circuito', [T1.epl, T2.elisa, T3.gc, T3.eclEu, T3.eclNa, T3.eclAp, T3.cash]],
  ['Rio de Janeiro', [T1.rio, T2.eclMalta, T3.fire, T3.cctEu, T3.cash]],
  ['Reta final do VRS', [T1.blast, T2.closed, T3.open]],
  ['Corte do VRS • Major Shanghai', CUT_WEEK, 'shanghai'],
  ['Riad', [T1.ewc, T2.thunderpick, T3.dust2, T3.eclEu, T3.eclNa, T3.eclAp, T3.cash]],
  ['Final em Riad', [second(T1.ewc), T2.eclCph, T3.cctSa, T3.cctEu, T3.cash]],
  ['Fases suíças • Major Shanghai', [major('shanghai', 'CHALLENGERS'), T2.elisa, T3.eclSa, T3.eclEu, T3.cash]],
  ['Playoffs • Major Shanghai', [major('shanghai', 'LEGENDS'), T2.closed, T3.gc, T3.cctEu, T3.cash]],
  ['Player Break', [BREAK]],
  ['Colônia', [T1.cologne, T2.eclMalta, T3.cbcs, T3.eclEu, T3.eclNa, T3.eclAp, T3.cash]],
  ['Playoffs na Catedral', [second(T1.cologne), T2.thunderpick, T3.fire, T3.cctEu, T3.cash]],
  ['Reta final do VRS', [T1.rivals, T2.closed, T3.open]],
  ['Corte do VRS • Major Budapest', CUT_WEEK, 'budapest'],
  ['Pro League', [T1.epl, T2.elisa, T3.dust2, T3.eclEu, T3.cash]],
  ['Fases suíças • Major Budapest', [major('budapest', 'CHALLENGERS'), T2.eclCph, T3.cctSa, T3.cctEu, T3.cash]],
  ['Playoffs • Major Budapest', [major('budapest', 'LEGENDS'), T2.closed, T3.eclSa, T3.eclNa, T3.eclAp, T3.cash]],
];

const slug = (text: string) => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const eventId = (week: number, name: string) => `w${String(week).padStart(2, '0')}-${slug(name)}`;
/** O evento de que este campeonato é uma edição: o nome muda a cada uma, e o resto do id é o mesmo em toda temporada e em todo save. */
export const seriesOf = (id: string) => id.slice('w00-'.length);

/** Edições já abertas no ano, por evento. A segunda semana é da mesma edição. */
const held = new Map<string, number>();

export const SEASON_CALENDAR: CalendarWeek[] = WEEKS.map(([label, tournaments, cutFor], i) => ({
  week: i + 1,
  label,
  ...(cutFor && { cutFor }),
  tournaments: tournaments.map(({ secondWeek, edition, key, ...t }) => {
    const n = (held.get(t.name) ?? 0) + Number(!secondWeek);
    held.set(t.name, n);
    return { ...t, ...edition?.(n), id: eventId(i + 1, key ?? t.name), ...(secondWeek && { opensAt: eventId(i, key ?? t.name) }) };
  }),
}));

export const SEASON_WEEKS = SEASON_CALENDAR.length;

const SECOND_WEEKS = new Set(SEASON_CALENDAR.flatMap((w) => w.tournaments.flatMap((t) => t.opensAt ?? [])));
/** Primeira semana de um evento que só tem campeão na seguinte. */
export const opensTwoWeeks = (t: Tournament): boolean => t.majorStage === 'CHALLENGERS' || SECOND_WEEKS.has(t.id);

export interface BrazilMilestone {
  id: 'primeira-vitoria' | 'top-30' | 'bootcamp-europa' | 'rmr-americas' | 'vaga-major' | 'legends' | 'campeao';
  label: string;
}

export const BRAZIL_JOURNEY_MILESTONES: BrazilMilestone[] = [
  { id: 'primeira-vitoria', label: 'Vencer a primeira partida no circuito brasileiro' },
  { id: 'top-30', label: 'Entrar no top 30 do VRS' },
  { id: 'bootcamp-europa', label: 'Completar um bootcamp na Europa' },
  { id: 'rmr-americas', label: 'Disputar um torneio Tier 1' },
  { id: 'vaga-major', label: 'Garantir vaga no Major' },
  { id: 'legends', label: 'Chegar aos playoffs do Major' },
  { id: 'campeao', label: 'Ser campeão do Major' },
];

export function getCalendarWeek(week: number): CalendarWeek {
  return SEASON_CALENDAR[(((week - 1) % SEASON_WEEKS) + SEASON_WEEKS) % SEASON_WEEKS];
}

const isOpenTo = (t: Tournament, region?: RegionId) => !t.regions.length || !region || t.regions.includes(region);
/** Do mais importante para o menos. */
const byWorth = (a: Tournament, b: Tournament) => a.tier - b.tier || b.prizePoolK - a.prizePoolK;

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
    .sort(byWorth);
}

/** Lugar num evento, ganho pela colocação num qualificatório. */
export interface EventSpot {
  clubId: string;
  /** Quando e onde ele vale. */
  season: number;
  week: number;
  tournamentId: string;
  /** O qualificatório que o deu, e a colocação nele. */
  from: { tournamentId: string; name: string; season: number; week: number; place: 1 | 2 };
}

/** A escolha do técnico para uma semana, no lugar do evento que o calendário daria. Sem torneio, a semana é de treino, em casa. */
export interface EventPlan {
  season: number;
  week: number;
  tournamentId: string | null;
  /** O que o padrão daria em média, medido na segunda-feira em que a inscrição fechou. */
  usual?: { tournamentId: string; prizeK: number; points: number };
  /** O treino do sábado em casa: ele ainda vale no jogo da semana seguinte. */
  work?: TrainingBlock;
}

/** O mínimo do save que o calendário lê. FmCareerState atende. */
export interface CalendarState {
  /** Só quem guarda vagas de qualificatório precisa dizer a temporada. */
  season?: number;
  week: number;
  userClubId: string;
  careerMode: 'GLOBAL' | 'BRASIL_MAJOR';
  clubs: { id: string; tier: ClubTier; vrsRank: number; region: RegionId }[];
  /** Ciclo de Major com convite garantido no corte do VRS. */
  majorSpot: Tournament['majorCycle'] | null;
  /** Campanha no Major em andamento. */
  majorRun: { cycle: NonNullable<Tournament['majorCycle']>; stage: MajorStage; eliminated: boolean } | null;
  /** Quem foi convidado para o próximo Major. Antes do corte, vale o ranking do dia. */
  majorInvites?: { cycle: NonNullable<Tournament['majorCycle']>; clubIds: string[] } | null;
  /** Torneio que o clube já está disputando nesta semana: o ranking muda, a inscrição não. `rank` é a posição com que ele entrou. */
  entry?: {
    week: number; tournamentId: string | null; rank?: number;
    /** Só de quem caiu no sábado e entrou na copa de domingo: o evento de sábado. O torneio em curso passa a ser a copa. */
    saturday?: string;
    /** Na copa de domingo, cada reserva em campo e o titular que ele poupa. */
    subs?: { in: string; out: string }[];
  } | null;
  /** Evento de duas semanas em que o clube segue vivo. `undefined` = quem lê não acompanha chave. */
  aliveIn?: string | null;
  /** Vagas de qualificatório ainda por usar, do clube e dos rivais. */
  spots?: EventSpot[];
  /** Semanas em que o técnico trocou o evento ou ficou em casa. Fora delas vale o padrão. */
  plans?: EventPlan[];
  /** Onde o clube mora, quando já se mudou. Sem ela, na região de origem. */
  base?: { region: RegionId };
  /** Semanas, contadas desde o começo da carreira, em que o clube jogou um evento abaixo do nível dele. Só as que ainda fecham a porta do próximo. */
  dips?: number[];
}

/** A região em que o clube do save mora: a da sede, ou a de origem. É ela que abre evento, marca o fuso e diz quem está perto. */
export const homeRegion = (state: Pick<CalendarState, 'base' | 'userClubId'> & { clubs: { id: string; region: RegionId }[] }): RegionId =>
  state.base?.region ?? state.clubs.find((c) => c.id === state.userClubId)!.region;

/** A vaga de qualificatório que o clube do save tem para uma semana da temporada em curso. */
export const spotFor = (state: CalendarState, week: number): EventSpot | undefined =>
  state.spots?.find((x) => x.clubId === state.userClubId && x.season === state.season && x.week === week);

/** Tudo que o clube do save pode jogar numa semana: o que o ranking abre e o evento da vaga ganha em qualificatório. */
export function getOpenEventsForWeek(state: CalendarState, week: number): Tournament[] {
  const club = state.clubs.find((c) => c.id === state.userClubId);
  if (!club) return [];
  const byRank = getEligibleTournamentsForClub(club.tier, club.vrsRank, week, state.careerMode === 'BRASIL_MAJOR', homeRegion(state));
  const spot = spotFor(state, week);
  const won = spot && getCalendarWeek(week).tournaments.find((t) => t.id === spot.tournamentId);
  return won && !byRank.includes(won) ? [...byRank, won].sort(byWorth) : byRank;
}

/** Os eventos em que o clube pode se inscrever numa semana, do mais forte ao mais fraco: o primeiro é o padrão. O Major é por convite, e a segunda semana de um evento é de quem passou pela primeira. */
export const getEntryEventsForWeek = (state: CalendarState, week: number): Tournament[] =>
  getOpenEventsForWeek(state, week).filter((t) => t.kind !== 'PAUSA' && t.kind !== 'MAJOR' && !t.opensAt);

/** O que o técnico escolheu para uma semana da temporada em curso. undefined = vale o padrão. */
export const planFor = (state: CalendarState, week: number): EventPlan | undefined =>
  state.plans?.find((x) => x.season === state.season && x.week === week);

/** A semana em que o técnico escolheu ficar em casa. Pausa e semana sem evento aberto não contam: ali ninguém escolheu. */
export const isHomeWeek = (state: CalendarState): boolean => planFor(state, state.week)?.tournamentId === null && !getActiveTournamentForWeek(state);

/** A copa online de toda semana, o degrau de baixo do circuito. */
export const isCashCup = (t: Tournament): boolean => seriesOf(t.id) === 'cash-cup';
/** Degraus do topo do circuito até o evento: o Tier 1 é 0, a base é 2 e a copa da semana é 3. */
const circuitStep = (t: Tournament): number => t.tier - 1 + Number(isCashCup(t));
/** Quantos degraus o evento escolhido fica abaixo do que o ranking daria. Vaga de qualificatório não conta: ela abre uma porta a mais, e a de sempre continua do mesmo tamanho. */
export function stepsBelowUsual(state: CalendarState, t: Tournament, week = state.week): number {
  const [usual] = getEntryEventsForWeek({ ...state, spots: [] }, week);
  return usual ? Math.max(0, circuitStep(t) - circuitStep(usual)) : 0;
}
/** Evento da base do circuito abaixo do que o ranking daria: ali o clube entra sobrando. Trocar o Tier 1 pelo Tier 2 é escolha de quem ainda não chegou lá, e fica livre. */
export const isDip = (state: CalendarState, t: Tournament, week = state.week): boolean => t.tier === 3 && stepsBelowUsual(state, t, week) > 0;

/** O clube caiu no sábado e voltou a jogar na copa de domingo. */
export const isSundayCup = (state: CalendarState): boolean => state.entry?.week === state.week && !!state.entry.saturday;
/** O evento de sábado. Para quem está na copa de domingo, o torneio em curso já é outro. */
export const getSaturdayEvent = (state: CalendarState): Tournament | null =>
  (isSundayCup(state) ? getCalendarWeek(state.week).tournaments.find((t) => t.id === state.entry!.saturday) ?? null : getActiveTournamentForWeek(state));

/** Torneio que o clube do usuário disputa na semana, ou null na pausa e na semana em casa. */
export function getActiveTournamentForWeek(state: CalendarState): Tournament | null {
  const club = state.clubs.find((c) => c.id === state.userClubId);
  if (!club) return null;
  const { tournaments } = getCalendarWeek(state.week);
  if (tournaments.some((t) => t.kind === 'PAUSA')) return null;
  if (state.entry?.week === state.week) return tournaments.find((t) => t.id === state.entry!.tournamentId) ?? null;
  const eligible = getOpenEventsForWeek(state, state.week);
  const majorEvent = tournaments.find((t) => t.kind === 'MAJOR');
  if (majorEvent) {
    const invited = state.majorInvites?.cycle === majorEvent.majorCycle ? state.majorInvites!.clubIds.includes(club.id)
      : state.majorSpot === majorEvent.majorCycle || eligible.includes(majorEvent);
    const inMajor = majorEvent.majorStage === 'CHALLENGERS' ? invited
      // A segunda semana é só de quem passou pela primeira.
      : state.majorRun?.cycle === majorEvent.majorCycle && state.majorRun?.stage !== 'CHALLENGERS';
    if (inMajor) return majorEvent;
  }
  // Quem passou da primeira semana joga a segunda, onde quer que o ranking o tenha deixado.
  const second = tournaments.find((t) => t.opensAt && t.opensAt === state.aliveIn);
  if (second) return second;
  const open = eligible.filter((t) => t.kind !== 'MAJOR' && (!t.opensAt || state.aliveIn === undefined || state.aliveIn === t.opensAt));
  const plan = planFor(state, state.week);
  // Escolha que o ranking não deixa mais cumprir: volta o padrão.
  return plan?.tournamentId === null ? null : open.find((t) => t.id === plan?.tournamentId) ?? open[0] ?? null;
}
