// Campeonatos da carreira: quem entra, a edição da semana, o próximo jogo do clube e a história. As regras de cada formato ficam em formats.ts.
import { getActiveTournamentForWeek, getCalendarWeek, homeRegion, isCashCup, isSundayCup, MAJOR_FIELD, opensTwoWeeks, planFor, SEASON_CALENDAR, stepsBelowUsual } from '../../data/tournaments.ts';
import type { FormatId, Tournament } from '../../data/tournaments.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { SwissStanding } from '../immersion/pickemBoard.ts';
import {
  championOf, currentStage, finalOf, FORMATS, isAlive, loserOf, nodesOf, outcomeOf, partOfNode, pendingNode, placeBands, placeOf, playOut, settleNode, stageTeams, swissTable,
} from './formats.ts';
import type { FixtureOutcome, StageKey, StageKind, StageStanding } from './formats.ts';
import { makeRng } from '../../../engine/rng.ts';
import { hashSeed } from '../career.ts';
import { absWeek, getUserClub, humansOf, isHuman, rungOf, seriesPoints, worldKey } from './shared.ts';
import type { FmBestOf, FmCareerState, FmCompetition, FmHonour, FmMatchRecord, FmNode } from './types.ts';

type Cycle = NonNullable<Tournament['majorCycle']>;
const EDITION_LIMIT = 12;
const HONOUR_LIMIT = 240;

export const isMajorId = (id: string) => /^t\d+-major-/.test(id);
export const majorIdOf = (season: number, cycle: Cycle) => `t${season}-major-${cycle}`;
/** As duas semanas do mesmo evento têm um id só. */
export const competitionIdOf = (season: number, t: Pick<Tournament, 'id' | 'kind' | 'majorCycle' | 'opensAt'>) =>
  (t.kind === 'MAJOR' && t.majorCycle ? majorIdOf(season, t.majorCycle) : `t${season}-${t.opensAt ?? t.id}`);

/** Em que semana do evento o calendário está: a dos playoffs, quando ele tem duas. */
const partOf = (t: Tournament): 0 | 1 => (t.opensAt || t.majorStage === 'LEGENDS' ? 1 : 0);
const saltOf = worldKey;

/** Só edição com formato. A de um save antigo não tem chave para seguir. */
const findEdition = (state: FmCareerState, id: string) => state.competitions?.find((c) => c.id === id && c.formatId);

const honourOf = (state: FmCareerState, edition: FmCompetition): FmHonour => {
  const place = placeOf(edition, state.userClubId);
  const event = ALL_EVENTS.find(({ t }) => t.id === edition.eventIds[0])!.t;
  const places = state.humanClubIds && Object.fromEntries(state.humanClubIds.flatMap((id) => {
    const at = placeOf(edition, id);
    return at ? [[id, at] as const] : [];
  }));
  return {
    id: edition.id, season: edition.season, week: state.week, tournamentId: event.id, name: event.name,
    championId: championOf(edition)!, runnerUpId: loserOf(finalOf(edition)!)!, ...(places && { places }), ...(place && { place }),
  };
};

function saveEdition(state: FmCareerState, edition: FmCompetition): FmCareerState {
  const next = { ...state, competitions: [edition, ...(state.competitions ?? []).filter((c) => c.id !== edition.id)].slice(0, EDITION_LIMIT) };
  if (edition.phase !== 'CLOSED' || state.honours?.some((h) => h.id === edition.id)) return next;
  // Passando do limite, ficam os Majors e as taças do clube: é a história que não pode sumir.
  const kept = [honourOf(state, edition), ...(state.honours ?? [])].filter((h, i) => i < HONOUR_LIMIT || isMajorId(h.id) || h.place?.[1] === 1);
  return { ...next, honours: kept };
}

export interface WeekEvent {
  edition: FmCompetition;
  tournament: Tournament;
  /** Semana dos playoffs de um evento que começou na anterior. */
  second: boolean;
  /** Só acaba na semana que vem. */
  continues: boolean;
}
const readEvents = (state: FmCareerState): WeekEvent[] => getCalendarWeek(state.week).tournaments.flatMap((tournament) => {
  const edition = tournament.kind === 'PAUSA' ? undefined : findEdition(state, competitionIdOf(state.season, tournament));
  return edition ? [{ edition, tournament, second: partOf(tournament) === 1, continues: opensTwoWeeks(tournament) }] : [];
});
const readings = new WeakMap<FmCareerState, WeekEvent[]>();
/** Eventos com chave no calendário desta semana. O que veio da semana passada já conta, antes mesmo de os playoffs abrirem. */
export function weekEvents(state: FmCareerState): WeekEvent[] {
  // Toda porta do mercado pergunta isto, e a lista pergunta por jogador: uma leitura por save.
  let events = readings.get(state);
  if (!events) readings.set(state, (events = readEvents(state)));
  return events;
}
/** Edições em jogo nesta semana do calendário. */
const weekEditions = (state: FmCareerState): WeekEvent[] => weekEvents(state).filter(({ edition, tournament }) => edition.eventIds.includes(tournament.id));

// ─── Inscritos ───────────────────────────────────────────────────────────────

/** Convidados do próximo Major pelo ranking de hoje. */
export const majorInvites = (state: Pick<FmCareerState, 'clubs'>): string[] =>
  [...state.clubs].sort((a, b) => a.vrsRank - b.vrsRank).slice(0, MAJOR_FIELD).map((c) => c.id);

/** No Major a posição na chave é a do ranking. Nos outros há sorteio por potes: sem ele, os mesmos times abririam todo evento. */
function drawPots(state: FmCareerState, t: Tournament, ranked: RealClub[]): RealClub[] {
  if (t.kind === 'MAJOR') return ranked;
  // Potes de quatro não misturam quem entra direto na segunda fase (os oito primeiros) com quem começa na primeira.
  const pot = t.tier === 3 ? ranked.length / 2 : Math.min(4, ranked.length / 4);
  const rng = makeRng(hashSeed(`${saltOf(state)}-potes-${state.season}-${t.id}`));
  return ranked.map((c, i) => ({ c, at: Math.floor(i / pot) + rng() })).sort((a, b) => a.at - b.at).map(({ c }) => c);
}

/** Degraus de folga na escolha: sem ela, os mesmos vizinhos de ranking jogariam todo evento juntos. */
const FIELD_MIX = 8;
/** Quem troca o padrão por um evento menor joga com quem não entrou no maior: por degrau do circuito, os inscritos miram tantos pontos de ranking abaixo do clube. */
const STEP_DOWN = 220;
/** Pontos de ranking que valem um degrau de folga. */
const RUNG_POINTS = 12;

/** `entrants`: os clubes com técnico inscritos aqui. Eles têm lugar garantido, e os outros com técnico não entram. */
function pickField(state: FmCareerState, t: Tournament, entrants: readonly string[]): FmCompetition['field'] {
  const { size } = FORMATS[t.format!];
  const mine = state.clubs.filter((c) => entrants.includes(c.id));
  const user = mine[0] ?? state.clubs.find((c) => c.id === state.userClubId)!;
  const near = (c: RealClub) => Math.min(...(mine.length ? mine : [user]).map((x) => Math.abs(rungOf(c.vrsRank) - rungOf(x.vrsRank))));
  const busy = new Set(weekEditions(state).flatMap(({ edition }) => edition.field.map((f) => f.clubId).filter((id) => isAlive(edition, id))));
  const invited = t.majorCycle && state.majorInvites?.cycle === t.majorCycle ? state.majorInvites.clubIds : null;
  // Quem ganhou a vaga num qualificatório entra antes do ranking.
  const spots = new Set((state.spots ?? []).filter((x) => x.season === state.season && x.tournamentId === t.id).map((x) => x.clubId));
  const home = t.tier !== 3 ? t.regions : state.humanClubIds && mine.length ? mine.map((c) => c.region) : [homeRegion(state)];
  const rng = makeRng(hashSeed(`${saltOf(state)}-convites-${state.season}-${t.id}`));
  // Só o evento que o técnico pôs no lugar do padrão, ou a copa em que ele entrou no domingo. O qualificatório fica como é: nele está quem quer subir.
  const picked = isSundayCup(state) || planFor(state, state.week)?.tournamentId === t.id;
  const steps = mine.length && picked && t.tier > 1 && t.kind !== 'QUALIFICATORIO' ? stepsBelowUsual(state, t) : 0;
  const cost = (c: RealClub): number => {
    if (invited) return (invited.includes(c.id) ? 0 : 1000) + c.vrsRank;
    if (spots.has(c.id)) return -1;
    if (t.tier === 1) return c.vrsRank;
    // Fora do Tier 1: quem não está em outro evento, da região e da faixa do torneio, perto do clube no ranking.
    const outside = c.vrsRank < t.minVrsRank || c.vrsRank > t.maxVrsRank;
    if (steps) {
      const away = home.length && !home.includes(c.region);
      // A copa da semana é aberta a todas as regiões: a nossa vem antes, e quem está acima de nós foi ao evento maior.
      return (busy.has(c.id) ? 4000 : 0) + (away ? (isCashCup(t) ? FIELD_MIX : 400) : 0) + (c.vrsPoints > user.vrsPoints ? 200 : 0) + (outside ? 100 : 0)
        + Math.abs(user.vrsPoints - STEP_DOWN * steps - c.vrsPoints) / RUNG_POINTS + rng() * FIELD_MIX;
    }
    return (busy.has(c.id) ? 4000 : 0) + (home.length && !home.includes(c.region) ? 400 : 0) + (outside ? 100 : 0)
      + near(c) + rng() * FIELD_MIX;
  };
  const rivals = state.clubs.filter((c) => c.id !== user.id && !isHuman(state, c.id)).map((c) => ({ c, cost: cost(c) })).sort((a, b) => a.cost - b.cost || a.c.vrsRank - b.c.vrsRank);
  const ranked = [...mine, ...rivals.map(({ c }) => c)].slice(0, size)
    .sort((a, b) => b.vrsPoints - a.vrsPoints || a.vrsRank - b.vrsRank);
  return drawPots(state, t, ranked)
    .map((c, i) => ({ clubId: c.id, seed: i + 1, points: c.vrsPoints }));
}

// ─── Semana ──────────────────────────────────────────────────────────────────

function newEdition(state: FmCareerState, t: Tournament, entrants: readonly string[]): FmCompetition {
  const id = competitionIdOf(state.season, t);
  return {
    id, season: state.season, eventIds: ALL_EVENTS.filter((e) => e.week <= state.week && competitionIdOf(state.season, e.t) === id).map((e) => e.t.id),
    ...(t.majorCycle && { cycle: t.majorCycle }), formatId: t.format!, field: pickField(state, t, entrants), nodes: [], phase: 'ENTRY',
  };
}

function openEvent(state: FmCareerState, t: Tournament, entrants: readonly string[]): FmCareerState {
  const salt = saltOf(state);
  const part = partOf(t);
  const userIn = entrants.length > 0;
  const running = part ? findEdition(state, competitionIdOf(state.season, t)) : undefined;
  if (running && (!userIn || entrants.some((id) => isAlive(running, id)))) {
    const edition = running.eventIds.includes(t.id) ? running : { ...running, eventIds: [...running.eventIds, t.id] };
    return saveEdition(state, userIn ? playOut(edition, entrants, part, salt) : edition);
  }
  let edition = newEdition(state, t, entrants);
  if (!part) return saveEdition(state, userIn ? playOut(edition, entrants, 0, salt) : playOut(edition, null, -1, salt));
  // Save que chegou aos playoffs sem a chave da primeira semana: ela é contada agora, com o clube classificado.
  for (edition = playOut(edition, userIn ? entrants : null, 0, salt); userIn;) {
    const me = entrants.find((id) => pendingNode(edition, id));
    const node = me && pendingNode(edition, me);
    if (!node || partOfNode(edition, node) > 0) break;
    edition = playOut(settleNode(edition, node.id, { winnerId: me, origin: 'SUMMARY' }), entrants, 0, salt);
  }
  return saveEdition(state, userIn ? playOut(edition, entrants, 1, salt) : edition);
}

/** Os eventos do Tier 1 da semana abrem antes: quem está neles não entra em mais nenhum. */
const openTopEvents = (state: FmCareerState, except: readonly (string | null | undefined)[]): FmCareerState =>
  getCalendarWeek(state.week).tournaments.filter((t) => t.format && t.tier === 1 && !except.includes(t.id)).reduce((s, t) => openEvent(s, t, []), state);

/** Um evento como ele abriria na semana do save com o clube inscrito: quem entra e em que pote, sem nenhum jogo. */
export const draftEdition = (state: FmCareerState, t: Tournament): FmCompetition => newEdition(openTopEvents(state, [t.id]), t, [state.userClubId]);

/** Evento de duas semanas que chegou à segunda: o clube segue nele? undefined quando não há chave para dizer. */
function aliveIn(state: FmCareerState): string | null | undefined {
  const second = getCalendarWeek(state.week).tournaments.find((t) => t.opensAt);
  const edition = second && findEdition(state, competitionIdOf(state.season, second));
  return edition ? (isAlive(edition, state.userClubId) ? second!.opensAt! : null) : undefined;
}

/** Semana nova: inscreve o clube, abre ou continua o evento dele e os do Tier 1, e define o primeiro adversário. */
export function prepareCompetition(input: FmCareerState): FmCareerState {
  const free: FmCareerState = { ...input, entry: null, aliveIn: aliveIn(input) };
  const tournament = getActiveTournamentForWeek(free);
  const entered: FmCareerState = { ...free, entry: { week: input.week, tournamentId: tournament?.id ?? null, rank: getUserClub(input).vrsRank } };
  if (input.humanClubIds) return meetRival(openRoomEvents(entered, input.roomEntries ?? firstEntries(input)));
  const others = openTopEvents(entered, [tournament?.id]);
  const state = tournament ? openEvent(others, tournament, [input.userClubId]) : others;
  return meetRival(state);
}
const meetRival = (state: FmCareerState): FmCareerState => ({ ...state, nextOpponentId: currentFixtureNode(state)?.opponentId ?? null });

/** O evento em que o clube deste estado começa a semana. */
export const entryOf = (state: FmCareerState): string | null => getActiveTournamentForWeek({ ...state, entry: null, aliveIn: aliveIn(state) })?.id ?? null;
/** Sala nova: ninguém tem história, e o evento de cada técnico sai só do ranking. */
const firstEntries = (state: FmCareerState): Record<string, string | null> => Object.fromEntries(humansOf(state).map((id) => [id, entryOf({ ...state, userClubId: id })]));

/** A semana da sala abre uma vez só: o Tier 1 em que não há técnico e, na ordem dos assentos, o evento de cada um. Quem chama lê sempre as mesmas chaves. */
function openRoomEvents(state: FmCareerState, entries: Record<string, string | null>): FmCareerState {
  const { tournaments } = getCalendarWeek(state.week);
  const humans = humansOf(state);
  return [...new Set(humans.map((id) => entries[id]))].reduce((s, eventId) => {
    const t = tournaments.find((x) => x.id === eventId);
    return t ? openEvent(s, t, humans.filter((id) => entries[id] === eventId)) : s;
  }, openTopEvents(state, Object.values(entries)));
}

/** O clube que caiu no sábado entra na copa de domingo: a inscrição da semana passa para ela, e a chave abre com ele dentro. */
export function enterSunday(state: FmCareerState, cup: Tournament, subs: NonNullable<FmCareerState['entry']>['subs']): FmCareerState {
  const entry = { ...state.entry!, tournamentId: cup.id, saturday: state.entry!.tournamentId!, ...(subs?.length && { subs }) };
  const opened = openEvent({ ...state, entry, lastMatchAbsWeek: null }, cup, [state.userClubId]);
  return { ...opened, nextOpponentId: currentFixtureNode(opened)?.opponentId ?? null };
}
/** A mesma chave, sem abrir nada no save. */
export const draftSunday = (state: FmCareerState, cup: Tournament): FmCompetition =>
  newEdition({ ...state, entry: { ...state.entry!, tournamentId: cup.id, saturday: state.entry!.tournamentId! } }, cup, [state.userClubId]);

export interface FixtureNode { edition: FmCompetition; tournament: Tournament; node: FmNode; opponentId: string; bestOf: FmBestOf }

/** Jogo do clube que a chave pede agora. null quando ele acabou a semana ou o save não tem a chave. */
export function currentFixtureNode(state: FmCareerState): FixtureNode | null {
  const tournament = getActiveTournamentForWeek(state);
  const edition = tournament && findEdition(state, competitionIdOf(state.season, tournament));
  if (!edition?.eventIds.includes(tournament!.id)) return null;
  const node = pendingNode(edition, state.userClubId);
  if (!node || partOfNode(edition, node) > partOf(tournament!)) return null;
  return { edition, tournament: tournament!, node, opponentId: node.slots.find((x) => x !== state.userClubId)!, bestOf: node.bestOf ?? 1 };
}

/** O que o jogo de agora vale: o destino do clube com vitória e com derrota. null sem chave. */
export function fixtureStakes(state: FmCareerState): { win: FixtureOutcome; lose: FixtureOutcome } | null {
  const open = currentFixtureNode(state);
  return open && { win: outcomeOf(open.edition, open.node, state.userClubId, true), lose: outcomeOf(open.edition, open.node, state.userClubId, false) };
}

/** O que o jogo de agora põe ou tira no ranking. null sem chave. */
export function fixturePoints(state: FmCareerState): { win: number; loss: number } | null {
  const open = currentFixtureNode(state);
  const rival = open && state.clubs.find((c) => c.id === open.opponentId);
  if (!rival) return null;
  const gap = getUserClub(state).vrsPoints - rival.vrsPoints;
  return { win: seriesPoints(open.tournament, gap, true), loss: seriesPoints(open.tournament, gap, false) };
}

/** Leva o resultado do clube para a chave e anda até o próximo jogo dele, o fim da semana ou a taça. */
export function recordCompetitionMatch(state: FmCareerState, fixture: FixtureNode, result: { matchId: string; won: boolean; scoreUser: number; scoreOpponent: number }): FmCareerState {
  const { edition, node, opponentId, tournament } = fixture;
  const score = [result.scoreUser, result.scoreOpponent] as [number, number];
  const settled = settleNode(edition, node.id, {
    winnerId: result.won ? state.userClubId : opponentId, matchId: result.matchId, origin: 'CAREER', score: node.slots[0] === state.userClubId ? score : [score[1], score[0]],
  });
  return saveEdition(state, playOut(settled, humansOf(state), partOf(tournament), saltOf(state)));
}

/** Na sala, a chave pode parar no jogo do amigo. Este clube ainda joga nesta semana quando ela andar? */
export function waitsForFriend(state: FmCareerState, { edition: { id }, tournament }: FixtureNode): boolean {
  const edition = state.humanClubIds && findEdition(state, id);
  if (!edition || pendingNode(edition, state.userClubId)) return false;
  // O resultado do amigo não decide se este clube joga, só contra quem: a prévia serve com qualquer um.
  const ahead = playOut(edition, state.userClubId, partOf(tournament), saltOf(state));
  const node = pendingNode(ahead, state.userClubId);
  return !!node && partOfNode(ahead, node) <= partOf(tournament);
}

/** Jogo que este técnico comandou: os números dele já entraram por outra porta. */
export const isOurGame = (state: FmCareerState, node: FmNode): boolean => node.origin === 'CAREER' && (!state.humanClubIds || node.slots.includes(state.userClubId));

/** Fim da semana: os eventos dela chegam ao campeão, ou aos playoffs que ficam para a próxima. */
export function closeCompetitions(state: FmCareerState): FmCareerState {
  return weekEditions(state).filter(({ edition }) => edition.phase !== 'CLOSED')
    .reduce((s, { edition, tournament }) => saveEdition(s, playOut(edition, null, partOf(tournament), saltOf(s))), state);
}

export interface WeekResult { tournament: Tournament; edition: FmCompetition; node: FmNode }

/** Jogos decididos nesta semana do calendário. */
export const weekResults = (state: FmCareerState): WeekResult[] => weekEditions(state).flatMap(({ edition, tournament }) =>
  edition.nodes.filter((node) => node.winnerId && partOfNode(edition, node) === partOf(tournament)).map((node) => ({ tournament, edition, node })));

/** O evento desta semana tem chave própria: outros pares do circuito não podem levar o nome dele. */
export const hasOwnBracket = (state: FmCareerState, t: Tournament) => !!findEdition(state, competitionIdOf(state.season, t));

// ─── Pick'Em ─────────────────────────────────────────────────────────────────

/** Os 16 da primeira fase suíça do próximo Major: pela chave, pelos convites ou, antes do corte, pelo ranking de hoje. */
export function pickemField(state: FmCareerState, cycle: Cycle): string[] {
  const edition = findEdition(state, majorIdOf(state.season, cycle));
  if (edition) return stageTeams(edition, 0);
  const invited = state.majorInvites?.cycle === cycle ? state.majorInvites.clubIds : majorInvites(state);
  return [...state.clubs].sort((a, b) => a.vrsRank - b.vrsRank).filter((c) => invited.includes(c.id)).slice(16).map((c) => c.id);
}

/** A primeira fase já tem resultado: palpite não vale mais. */
export const pickemStarted = (state: FmCareerState, cycle: Cycle): boolean =>
  !!findEdition(state, majorIdOf(state.season, cycle))?.nodes.some((n) => n.winnerId);

/** Tabela da primeira fase para a cartela com os mesmos 16 clubes. null quando a cartela travou com outra lista. */
export function standingsForBoard(state: FmCareerState, season: number, cycle: Cycle, field: string[]): SwissStanding[] | null {
  const edition = findEdition(state, majorIdOf(season, cycle));
  if (!edition || currentStage(edition) === 0) return null;
  const teams = stageTeams(edition, 0);
  if (teams.length !== field.length || !field.every((id) => teams.includes(id))) return null;
  return swissTable(teams, nodesOf(edition.nodes, 0)).map(({ clubId, wins, losses }) => ({ clubId, wins, losses }));
}

// ─── Leitura ─────────────────────────────────────────────────────────────────

export type FmCampaignStatus =
  /** Confronto por jogar. */
  | 'UPCOMING'
  /** Vivo, à espera da semana dos playoffs. */
  | 'QUALIFIED'
  | 'ELIMINATED' | 'RUNNER_UP' | 'CHAMPION'
  /** Evento de save antigo, sem chave: só o resultado do jogo. */
  | 'WON' | 'LOST'
  /** O clube não disputou. */
  | 'ABSENT';

export interface FmStageView {
  key: StageKey;
  kind: StageKind;
  size: number;
  advance: number;
  /** Quem está na fase. Vazio enquanto ela não abriu. */
  teams: string[];
  nodes: FmNode[];
  /** Só no suíço. */
  table: StageStanding[] | null;
  done: boolean;
}

export interface FmCompetitionView {
  id: string;
  season: number;
  name: string;
  tournament: Tournament;
  formatId: FormatId;
  cycle: Cycle | null;
  /** false quando só o calendário fala do evento: ainda não abriu, ou o clube não tem a chave dele. */
  hasBracket: boolean;
  phase: FmCompetition['phase'];
  field: FmCompetition['field'];
  stages: FmStageView[];
  /** Fase em andamento, contando de 0. */
  stage: number;
  status: FmCampaignStatus;
  place: [number, number] | null;
  championId: string | null;
  runnerUpId: string | null;
  /** Jogo do clube mais adiante na edição, ou a final. */
  focusId: string | null;
  opponentId: string | null;
  /** Partidas do clube nesta edição, da primeira à última. */
  matches: FmMatchRecord[];
  /** Blocos de colocação, da taça à lanterna, com quem já caiu em cada um. */
  placings: { place: [number, number]; clubIds: string[] }[];
}

const ALL_EVENTS = SEASON_CALENDAR.flatMap((w) => w.tournaments.map((t) => ({ week: w.week, t })));

/** Identidade de um torneio pela rota. null para id fora do calendário ou temporada que não chegou. */
export function parseCompetitionId(state: FmCareerState, id: string): { season: number; events: { week: number; t: Tournament }[] } | null {
  const [, season, rest] = /^t(\d{1,4})-(.+)$/.exec(id) ?? [];
  if (!rest || Number(season) < 1 || Number(season) > state.season) return null;
  const events = ALL_EVENTS.filter(({ t }) => t.kind !== 'PAUSA' && competitionIdOf(Number(season), t) === id);
  return events.length ? { season: Number(season), events } : null;
}

export function getCompetitionView(state: FmCareerState, id: string): FmCompetitionView | null {
  const parsed = parseCompetitionId(state, id);
  if (!parsed) return null;
  const { season, events } = parsed;
  const me = state.userClubId;
  const current = events.findLast((e) => season < state.season || e.week <= state.week) ?? events[0];
  const ids = new Set(events.map((e) => e.t.id));
  const matches = state.matchHistory.filter((m) => m.season === season && ids.has(m.tournamentId)).reverse();
  const last = matches.at(-1) ?? null;
  const edition = findEdition(state, id);
  const active = season === state.season ? getActiveTournamentForWeek(state) : null;
  const upcoming = !!active && ids.has(active.id) && state.lastMatchAbsWeek !== absWeek(state) && state.nextOpponentId !== null;
  const honour = state.honours?.find((h) => h.id === id);
  const place = (edition ? placeOf(edition, me) : honour?.place) ?? null;
  const status: FmCampaignStatus = upcoming ? 'UPCOMING'
    : place ? (place[1] === 1 ? 'CHAMPION' : place[1] === 2 ? 'RUNNER_UP' : 'ELIMINATED')
      : edition && isAlive(edition, me) ? 'QUALIFIED'
        : last ? (last.result === 'V' ? 'WON' : 'LOST') : 'ABSENT';
  const formatId = edition?.formatId ?? events[0].t.format!;
  const mine = edition?.nodes.filter((n) => n.slots.includes(me)) ?? [];
  return {
    id, season, name: events[0].t.name, tournament: current.t, formatId, cycle: events[0].t.majorCycle ?? null, hasBracket: !!edition, status, place, matches,
    phase: edition?.phase ?? (last || honour ? 'CLOSED' : 'ENTRY'), field: edition?.field ?? [], stage: edition ? currentStage(edition) : 0,
    championId: (edition && championOf(edition)) ?? honour?.championId ?? null,
    runnerUpId: (edition && finalOf(edition) && loserOf(finalOf(edition)!)) ?? honour?.runnerUpId ?? null,
    focusId: mine.at(-1)?.id ?? (edition && finalOf(edition)?.id) ?? null,
    opponentId: upcoming ? state.nextOpponentId : last?.opponentId ?? null,
    placings: placeBands(formatId).map((band) => ({
      place: band, clubIds: edition ? edition.field.map((f) => f.clubId).filter((c) => placeOf(edition, c)?.[0] === band[0]) : [],
    })),
    stages: FORMATS[formatId].stages.map((spec, i): FmStageView => {
      const nodes = edition ? nodesOf(edition.nodes, i) : [];
      const teams = nodes.length ? stageTeams(edition!, i) : [];
      return {
        key: spec.key, kind: spec.kind, size: spec.size, advance: spec.advance, teams, nodes,
        table: spec.kind === 'SWISS' && teams.length ? swissTable(teams, nodes) : null,
        done: nodes.length > 0 && (i < currentStage(edition!) || edition!.phase === 'CLOSED'),
      };
    }),
  };
}

/** Torneio que a Visão Geral mostra: o da semana. null na pausa ou sem convite. */
export function currentCompetitionId(state: FmCareerState): string | null {
  const active = getActiveTournamentForWeek(state);
  return active && state.nextOpponentId ? competitionIdOf(state.season, active) : null;
}
