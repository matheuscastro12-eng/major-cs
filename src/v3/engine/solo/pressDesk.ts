// A mesa do portal na carreira solo. O mundo dela não guarda chave nem mercado: há os jogos do atleta, a última rodada e o calendário.
import { getCalendarWeek, getEligibleTournamentsForClub, SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { absOf, looseResults, rankAt, seasonEvents } from '../hltv/desk.ts';
import type { EventNews, PortalDesk, PortalMatch, PortalSide } from '../hltv/desk.ts';
import { getSoloClubs } from './living.ts';
import type { SoloCareerState, SoloFixture } from './types.ts';

const TOURNAMENTS = new Map(SEASON_CALENDAR.flatMap((w) => w.tournaments.map((t) => [t.id, t] as const)));
/** As duas semanas do mesmo evento são um campeonato só. */
export const soloEventId = (season: number, t: Pick<Tournament, 'id' | 'majorCycle' | 'opensAt'>) => `s${season}-${t.majorCycle ?? t.opensAt ?? t.id}`;

function build(state: SoloCareerState, fixture: SoloFixture | null): PortalDesk {
  const now = absOf(state);
  const list = getSoloClubs(state);
  const clubs = new Map<string, RealClub>(list.map((c) => [c.id, c]));
  const side = (id: string, abs: number, open = false): PortalSide => {
    const club = clubs.get(id);
    return { clubId: id, name: club?.name ?? id, tag: club?.tag ?? id.slice(0, 4).toUpperCase(), rank: open ? club?.vrsRank ?? null : rankAt(state.hltv, now, abs, id) };
  };
  const eventOf = (f: SoloFixture, season: number): PortalMatch['event'] => {
    const t = TOURNAMENTS.get(f.tournamentId);
    return { name: f.tournamentName, tier: f.tier, major: f.tournamentKind === 'MAJOR', competitionId: t ? soloEventId(season, t) : null };
  };
  const me = state.contract?.clubId ?? null;
  // Mix e academia não são notícia: o portal só cobre jogo oficial.
  const official = state.history.filter((r) => r.fixture.kind === 'OFICIAL' && r.clubId);
  const results = official.map((r): PortalMatch => {
    const abs = absOf(r);
    return {
      id: r.id, absWeek: abs, status: 'FIM', stage: null, bestOf: 1, mine: true, event: eventOf(r.fixture, r.season), score: [r.scoreUser, r.scoreOpponent], won: r.result === 'V' ? 0 : 1,
      sides: [side(r.clubId!, abs), { ...side(r.fixture.opponentId, abs), name: clubs.get(r.fixture.opponentId)?.name ?? r.fixture.opponentName }],
    };
  });
  const pending = me && fixture?.kind === 'OFICIAL' && state.lastMatchAbsWeek !== now ? fixture : null;
  const agenda: PortalMatch[] = pending ? [{
    id: `agenda-${now}`, absWeek: now, status: state.liveMatch && !state.liveMatch.finished ? 'AO_VIVO' : 'AGENDA', stage: null, bestOf: 1, mine: true, score: null, won: null,
    loose: true, event: eventOf(pending, state.season), sides: [side(me!, now, true), side(pending.opponentId, now, true)],
  }] : [];
  results.push(...looseResults(state.hltv, (id) => side(id, state.hltv.closedWeek ?? now), results));

  const user = me ? clubs.get(me) : undefined;
  const news = [...new Map(official.filter((r) => r.season === state.season).reverse().flatMap((r): [string, EventNews][] => {
    const t = TOURNAMENTS.get(r.fixture.tournamentId);
    if (!t) return [];
    const id = soloEventId(r.season, t);
    return [[id, { id, mine: true, ...(r.trophy && { champion: r.clubId, runnerUp: r.fixture.opponentId, place: [1, 1] as [number, number] }) }]];
  })).values()];
  const current = pending ? TOURNAMENTS.get(pending.tournamentId) : getCalendarWeek(state.week).tournaments.find((t) => official.some((r) => r.season === state.season && r.fixture.tournamentId === t.id));
  return {
    absWeek: now, agenda, deals: [], results: results.sort((a, b) => b.absWeek - a.absWeek || Number(b.mine) - Number(a.mine)),
    events: seasonEvents({
      week: state.week, clubs: list, clubId: me, news, idOf: (t) => soloEventId(state.season, t), mineNow: current ? soloEventId(state.season, current) : null,
      ahead: (week) => (user && getEligibleTournamentsForClub(user.tier, user.vrsRank, week, false, user.region)[0]?.id) || null,
    }),
  };
}

const desks = new WeakMap<SoloCareerState, PortalDesk>();
export function getSoloDesk(state: SoloCareerState, fixture: SoloFixture | null): PortalDesk {
  let desk = desks.get(state);
  if (!desk) desks.set(state, (desk = build(state, fixture)));
  return desk;
}

/** Sem carreira nenhuma: o calendário da primeira semana, com os inscritos pelo ranking. */
export const previewDesk = (clubs: RealClub[]): PortalDesk => ({
  absWeek: 1, agenda: [], results: [], deals: [],
  events: seasonEvents({ week: 1, clubs, clubId: null, news: [], idOf: (t) => soloEventId(1, t), mineNow: null, ahead: () => null }),
});
