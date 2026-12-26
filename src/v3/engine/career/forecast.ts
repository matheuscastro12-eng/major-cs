// O que um campeonato promete a quem ainda não se inscreveu: quem deve estar lá, até onde o clube vai e o que isso rende.
// A chave é jogada muitas vezes: nos jogos do clube vale a conta da partida, nos outros a do ranking. Nada aqui muda o save.
import { createVetoState } from '../../data/initialState.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { getCalendarWeek, SEASON_WEEKS } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { makeRng } from '../../../engine/rng.ts';
import { hashSeed } from '../career.ts';
import { finishVeto } from '../mapVeto.ts';
import { clubPrizeK, likelyEvent } from './balance.ts';
import { matchChance, seriesChance } from './chance.ts';
import { competitionIdOf, draftEdition, draftSunday } from './competition.ts';
import { homeAhead } from './depth/staff.ts';
import type { TrainingBlock } from './depth/types.ts';
import { firstExit, FORMATS, outcomeOf, pendingNode, placeOf, playOut, settleNode, winsNeeded } from './formats.ts';
import type { StageKind } from './formats.ts';
import { absWeek, getUserClub, mean, raceChance, seriesFatigue, seriesPoints, startersOf } from './shared.ts';
import type { FmBestOf, FmCareerState, FmCompetition } from './types.ts';
import { weekPlayed } from './weekWorth.ts';

/** Onde termina a campanha mais curta: no jogo de estreia, nos grupos ou na suíça. */
export type EarlyExit = 'DEBUT' | 'GROUPS' | 'SWISS';
const EXIT: Record<StageKind, EarlyExit> = { KNOCKOUT: 'DEBUT', SIX: 'DEBUT', SWISS: 'SWISS', DOUBLE16: 'GROUPS', DOUBLE8: 'GROUPS', GSL: 'GROUPS' };
/** O que uma série vale no ranking para quem a joga. */
export interface SeriesStakes { win: number; loss: number }

/** Um rival inscrito e a chance de ganhar um mapa dele, de 0 a 1. */
export interface EntrantOdds { clubId: string; chance: number }

export interface EventForecast {
  event: Tournament;
  /** Do mais difícil ao mais fácil. */
  rivals: EntrantOdds[];
  /** Chance de levantar a taça e de cair na primeira fase, de 0 a 1. */
  title: number;
  early: number;
  exit: EarlyExit;
  /** A campanha do meio: em metade das vezes o clube chega pelo menos até aqui. */
  likely: { place: [number, number]; prizeK: number };
  titlePrizeK: number;
  /** Médias da campanha inteira. O cansaço é o de cada titular. */
  mean: { prizeK: number; points: number; fatigue: number; wins: number };
  /** Uma vitória e uma derrota no ranking, na média dos inscritos. */
  series: SeriesStakes;
  /** Pontos de ranking, em média, com a taça e caindo na primeira fase. */
  titlePoints: number;
  earlyPoints: number;
}

/** Na chave curta cada jogo nosso abre os dois resultados, e poucos sorteios dos outros bastam. No suíço e na dupla eliminação os caminhos são demais: vai um por vez. */
const RUNS = { open: 24, drawn: 160 };
const DRAWN: ReadonlySet<StageKind> = new Set(['SWISS', 'DOUBLE16', 'DOUBLE8']);

interface Reading { ready: FmCareerState; chances: Map<string, number>; series: Map<string, SeriesOdds>; events: Map<string, EventForecast> }
const readings = new WeakMap<FmCareerState, Reading>();
function readingOf(state: FmCareerState): Reading {
  let reading = readings.get(state);
  // O time chega ao sábado com a semana de treino feita: sem ela a previsão sai seis pontos abaixo do que acontece.
  if (!reading) readings.set(state, (reading = { ready: { ...weekPlayed(state), nextOpponentId: null, upsetPlan: null }, chances: new Map(), series: new Map(), events: new Map() }));
  return reading;
}

const ONE_MAP = { bestOf: 1, user: 0, opponent: 0 } as const;
/** A chance de um mapa contra um clube, sem saber qual é o mapa. */
function mapChance({ ready, chances }: Reading, rival: RealClub): number {
  let chance = chances.get(rival.id);
  if (chance === undefined) chances.set(rival.id, (chance = seriesChance(ready, rival, ONE_MAP)));
  return chance;
}

/** Uma série contra um clube: a chance de levá-la e a média por mapa. */
interface SeriesOdds { win: number; map: number }
/** Nos mapas que o assistente tiraria do veto, como no dia do jogo. A média dos sete sai mais baixa: ninguém joga o próprio pior mapa. */
function seriesOdds({ ready, series }: Reading, rival: RealClub, bestOf: FmBestOf): SeriesOdds {
  const key = `${bestOf}-${rival.id}`;
  let odds = series.get(key);
  if (!odds) {
    const maps = finishVeto(createVetoState(`BO${bestOf}`), getUserClub(ready), rival).pickedMaps.map((map) => matchChance(ready, rival, map).chance);
    series.set(key, (odds = { win: raceChance(maps, winsNeeded(bestOf)), map: mean(maps) }));
  }
  return odds;
}

/** Cansaço médio de uma série: pesa cada número de mapas pela chance de ela ir até lá. */
function seriesLoad(event: Tournament, bestOf: FmBestOf, chance: number, sunday: boolean, won = 0, lost = 0): number {
  if (Math.max(won, lost) === winsNeeded(bestOf)) return seriesFatigue(event, won + lost, sunday);
  return chance * seriesLoad(event, bestOf, chance, sunday, won + 1, lost) + (1 - chance) * seriesLoad(event, bestOf, chance, sunday, won, lost + 1);
}

interface Campaign { weight: number; place: [number, number]; points: number; fatigue: number; wins: number }

/** As campanhas possíveis de uma edição ainda sem jogos, cada uma com o seu peso. */
function campaigns(edition: FmCompetition, event: Tournament, me: string, oddsOf: (clubId: string, bestOf: FmBestOf) => SeriesOdds, sunday: boolean): Campaign[] {
  const points = new Map(edition.field.map((f) => [f.clubId, f.points]));
  const { stages } = FORMATS[edition.formatId!];
  const runs = stages.some((s) => DRAWN.has(s.kind)) ? RUNS.drawn : RUNS.open;
  const out: Campaign[] = [];
  for (let run = 0; run < runs; run++) {
    // Sementes próprias: a previsão nunca repete o sorteio que o save vai usar.
    const salt = `previsao-${run}`;
    const rng = makeRng(hashSeed(`${salt}-${edition.id}-${me}`));
    const walk = (now: FmCompetition, weight: number, gainedSoFar: number, tired: number, wins: number): void => {
      const node = pendingNode(now, me)!;
      const rival = node.slots.find((id) => id !== me)!;
      const bestOf = node.bestOf ?? 1;
      const odds = oddsOf(rival, bestOf);
      const fatigue = tired + seriesLoad(event, bestOf, odds.map, sunday);
      const go = (win: boolean, share: number) => {
        const settled = settleNode(now, node.id, { winnerId: win ? me : rival, origin: 'SUMMARY' });
        const gained = gainedSoFar + seriesPoints(event, points.get(me)! - points.get(rival)!, win);
        const { kind } = outcomeOf(now, node, me, win);
        if (kind === 'OUT' || kind === 'TITLE') out.push({ weight: share, place: placeOf(settled, me)!, points: gained, fatigue, wins: wins + Number(win) });
        else walk(playOut(settled, me, 1, salt), share, gained, fatigue, wins + Number(win));
      };
      if (DRAWN.has(stages[node.stage ?? 0].kind)) return go(rng() < odds.win, weight);
      go(true, weight * odds.win);
      go(false, weight * (1 - odds.win));
    };
    walk(playOut(edition, me, 1, salt), 1 / runs, 0, 0, 0);
  }
  return out;
}

/** A chave de um evento que ainda não abriu, com o ranking de hoje. */
function draftOf(state: FmCareerState, event: Tournament, at: { season: number; week: number }): FmCompetition {
  // A semana de mentira passa pelo mesmo sorteio de inscritos do motor, antes de abrir qualquer evento dela.
  const opened = new Set(getCalendarWeek(at.week).tournaments.filter((t) => !t.opensAt).map((t) => competitionIdOf(at.season, t)));
  return draftEdition({
    ...state, ...at, entry: null, plans: [{ ...at, tournamentId: event.id }], competitions: state.competitions?.filter((c) => !opened.has(c.id)),
  }, event);
}
function stakesIn({ field }: FmCompetition, event: Tournament, me: string): SeriesStakes {
  const { points } = field.find((f) => f.clubId === me)!;
  const rivals = field.filter((f) => f.clubId !== me);
  const at = (won: boolean) => Math.round(mean(rivals.map((r) => seriesPoints(event, points - r.points, won))));
  return { win: at(true), loss: at(false) };
}

/** A previsão de um evento numa semana, com o ranking e o time de hoje. */
export function forecastEvent(state: FmCareerState, event: Tournament, at: { season: number; week: number }): EventForecast {
  const reading = readingOf(state);
  const key = `${at.season}-${event.id}`;
  const known = reading.events.get(key);
  if (known) return known;
  const forecast = foresee(state, reading, event, draftOf(state, event, at));
  reading.events.set(key, forecast);
  return forecast;
}

/** A previsão da copa de hoje para quem caiu no sábado, com o time que vai a campo. */
export const forecastSunday = (state: FmCareerState, event: Tournament): EventForecast => foresee(state, readingOf(state), event, draftSunday(state, event), true);

function foresee(state: FmCareerState, reading: Reading, event: Tournament, edition: FmCompetition, sunday = false): EventForecast {
  const me = state.userClubId;
  const clubs = new Map(state.clubs.map((c) => [c.id, c]));
  const chanceOf = (clubId: string) => mapChance(reading, clubs.get(clubId)!);
  const list = campaigns(edition, event, me, (clubId, bestOf) => seriesOdds(reading, clubs.get(clubId)!, bestOf), sunday);
  const share = (of: Campaign[]) => of.reduce((sum, c) => sum + c.weight, 0);
  const average = (of: Campaign[], value: (c: Campaign) => number) => (of.length ? of.reduce((sum, c) => sum + c.weight * value(c), 0) / share(of) : 0);
  const { kind, place: [worst] } = firstExit(edition, me);
  const champion = list.filter((c) => c.place[1] === 1), early = list.filter((c) => c.place[0] === worst);
  const ranked = [...list].sort((a, b) => a.place[0] - b.place[0]);
  let reached = 0;
  const { place } = ranked.find((c) => (reached += c.weight) >= 0.5) ?? ranked.at(-1)!;
  return {
    event, title: share(champion), early: share(early), exit: EXIT[kind], series: stakesIn(edition, event, me), likely: { place, prizeK: clubPrizeK(event, place) }, titlePrizeK: clubPrizeK(event, [1, 1]),
    rivals: edition.field.filter((f) => f.clubId !== me).map(({ clubId }) => ({ clubId, chance: chanceOf(clubId) })).sort((a, b) => a.chance - b.chance),
    mean: {
      prizeK: average(list, (c) => clubPrizeK(event, c.place)), points: average(list, (c) => c.points), fatigue: average(list, (c) => c.fatigue), wins: average(list, (c) => c.wins),
    },
    titlePoints: average(champion, (c) => c.points), earlyPoints: average(early, (c) => c.points),
  };
}

/** O que ficar em casa muda com o time de hoje. */
export interface HomeForecast {
  block: TrainingBlock;
  /** O que ele soma à chance de um mapa no jogo da semana seguinte, de 0 a 1, contra o rival do meio do evento trocado. */
  lift: number;
  chemistry: number;
  /** Cansaço médio dos titulares. */
  fatigue: number;
}
export function forecastHome(state: FmCareerState, { rivals }: Pick<EventForecast, 'rivals'>): HomeForecast {
  const reading = readingOf(state);
  const { block, after } = homeAhead(reading.ready);
  const club = state.clubs.find((c) => c.id === rivals[Math.floor(rivals.length / 2)].clubId)!;
  const tired = (s: FmCareerState) => mean(startersOf(getUserClub(s)).map((p) => p.fatigue));
  return {
    block, lift: seriesChance(after, club, ONE_MAP) - mapChance(reading, club), chemistry: after.chemistry - reading.ready.chemistry, fatigue: tired(after) - tired(reading.ready),
  };
}

/** Quanto vale uma vitória hoje: a do evento desta semana ou, com ela jogada, a do próximo em que o clube entra. null sem evento à vista. */
export function nextStakes(state: FmCareerState): SeriesStakes | null {
  const from = state.week + Number(state.lastMatchAbsWeek === absWeek(state));
  for (let week = from; week <= Math.min(SEASON_WEEKS, from + 4); week++) {
    const event = likelyEvent(state, week);
    if (event && event.kind !== 'MAJOR' && !event.opensAt) return stakesIn(draftOf(state, event, { season: state.season, week }), event, state.userClubId);
  }
  return null;
}

/** A inscrição de uma semana não muda a previsão de nenhum evento: o save novo herda as contas já feitas. */
export function carryForecasts(from: FmCareerState, to: FmCareerState): FmCareerState {
  const reading = readings.get(from);
  if (reading) readings.set(to, reading);
  return to;
}

/** A nossa posição entre os inscritos pela chance contra cada um: 1 = ninguém ali é favorito contra o clube. */
export const seedAmong = ({ rivals }: Pick<EventForecast, 'rivals'>): number => rivals.filter((r) => r.chance < 0.5).length + 1;
