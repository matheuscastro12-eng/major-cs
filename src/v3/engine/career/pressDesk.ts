// A mesa do portal na carreira de técnico: agenda e resultados das chaves, negócios dos dois lados e os campeonatos do ano.
import { FREE_AGENT_CLUB_ID } from '../../data/realTeams.ts';
import { getActiveTournamentForWeek, getEligibleTournamentsForClub, homeRegion, planFor, SEASON_CALENDAR } from '../../data/tournaments.ts';
import { absOf, findMatch, looseResults, rankAt, seasonEvents } from '../hltv/desk.ts';
import type { EventNews, PortalDeal, PortalDesk, PortalMatch, PortalSide } from '../hltv/desk.ts';
import { sumReport } from '../hltv/hltvEngine.ts';
import { halvesOf, matchSheet } from '../hltv/pages.ts';
import type { MatchSheet } from '../hltv/pages.ts';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import { likelyEvent } from './balance.ts';
import { boardOf } from './cupRun.ts';
import { competitionIdOf, parseCompetitionId } from './competition.ts';
import { getDepth } from './depth/state.ts';
import { championOf, finalOf, loserOf, partOfNode, placeOf, specOf } from './formats.ts';
import { reportOf } from './living.ts';
import { absWeek, getUserClub } from './shared.ts';
import type { FmCareerState } from './types.ts';

const TOURNAMENTS = new Map(SEASON_CALENDAR.flatMap((w) => w.tournaments.map((t) => [t.id, t] as const)));

function matchesOf(state: FmCareerState): Pick<PortalDesk, 'agenda' | 'results'> {
  const now = absWeek(state);
  const me = state.userClubId;
  const clubs = new Map(state.clubs.map((c) => [c.id, c]));
  const side = (id: string, abs: number, open: boolean): PortalSide => {
    const club = clubs.get(id);
    return { clubId: id, name: club?.name ?? id, tag: club?.tag ?? id.slice(0, 4).toUpperCase(), rank: open ? club?.vrsRank ?? null : rankAt(state.hltv, now, abs, id) };
  };
  const agenda: PortalMatch[] = [];
  const results: PortalMatch[] = [];
  const nodeOf = new Map<string, Pick<PortalMatch, 'stage' | 'nodeId'>>();
  const live = state.liveMatch && !state.liveMatch.finished ? state.liveMatch : null;

  for (const edition of state.competitions ?? []) {
    const parsed = edition.formatId ? parseCompetitionId(state, edition.id) : null;
    if (!parsed) continue;
    // Da última rodada para a primeira: resultado se lê do mais novo.
    for (const node of [...edition.nodes].reverse()) {
      const [a, b] = node.slots;
      if (!a || !b) continue;
      const spec = specOf(edition)!.stages[node.stage ?? 0];
      const stage = { key: spec.key, kind: spec.kind, round: node.round };
      // O placar do nosso jogo está no histórico, com mapa e dia.
      if (node.matchId) { nodeOf.set(node.matchId, { stage, nodeId: node.id }); continue; }
      const { week, t } = parsed.events[partOfNode(edition, node)] ?? parsed.events.at(-1)!;
      const abs = absOf({ season: parsed.season, week });
      const mine = a === me || b === me;
      const flip = b === me;
      const open = !node.winnerId;
      if (open && abs < now) continue;
      const onAir = open && mine && abs === now ? live : null;
      const score = onAir ? [getUserScore(onAir), getOpponentScore(onAir)] as [number, number] : node.score ? (flip ? [node.score[1], node.score[0]] as [number, number] : node.score) : null;
      (open ? agenda : results).push({
        id: node.id, absWeek: abs, status: onAir ? 'AO_VIVO' : open ? 'AGENDA' : 'FIM', stage, bestOf: node.bestOf ?? 1, mine, score,
        event: { name: t.name, tier: t.tier, major: t.kind === 'MAJOR', competitionId: edition.id },
        sides: flip ? [side(b, abs, open), side(a, abs, open)] : [side(a, abs, open), side(b, abs, open)],
        won: open ? null : (node.winnerId === a) !== flip ? 0 : 1,
      });
    }
  }
  for (const m of state.matchHistory) {
    const abs = absOf(m);
    const t = TOURNAMENTS.get(m.tournamentId);
    results.push({
      id: m.id, absWeek: abs, ...(m.day !== undefined && { day: m.day }), status: 'FIM', stage: null, ...nodeOf.get(m.id), bestOf: m.bestOf ?? 1, mine: true,
      event: { name: m.tournamentName, tier: t?.tier ?? 3, major: t?.kind === 'MAJOR', competitionId: t ? competitionIdOf(m.season, t) : null },
      sides: [side(me, abs, false), { ...side(m.opponentId, abs, false), name: clubs.get(m.opponentId)?.name ?? m.opponentName }],
      score: [m.scoreUser, m.scoreOpponent], won: m.result === 'V' ? 0 : 1,
    });
  }
  // Semana sem chave no save: o adversário marcado ainda é uma partida da agenda.
  if (state.nextOpponentId && state.lastMatchAbsWeek !== now && !agenda.some((m) => m.mine)) {
    const t = getActiveTournamentForWeek(state);
    if (t) agenda.push({
      id: `agenda-${now}`, absWeek: now, status: live ? 'AO_VIVO' : 'AGENDA', stage: null, bestOf: 1, mine: true, won: null, loose: true,
      score: live ? [getUserScore(live), getOpponentScore(live)] : null,
      event: { name: t.name, tier: t.tier, major: t.kind === 'MAJOR', competitionId: competitionIdOf(state.season, t) },
      sides: [side(me, now, true), side(state.nextOpponentId, now, true)],
    });
  }
  results.push(...looseResults(state.hltv, (id) => side(id, state.hltv.closedWeek ?? now, false), results));
  return {
    agenda: agenda.sort((a, b) => a.absWeek - b.absWeek || Number(b.mine) - Number(a.mine)),
    results: results.sort((a, b) => b.absWeek - a.absWeek || Number(b.mine) - Number(a.mine)),
  };
}

const KIND = { COMPRA: 'COMPRA', TROCA: 'TROCA', EMPRESTIMO: 'EMPRESTIMO', AGENTE_LIVRE: 'LIVRE' } as const;

/** Os negócios do circuito e os nossos. A venda vem da notícia que ela gerou. */
function dealsOf(state: FmCareerState): PortalDeal[] {
  const club = getUserClub(state);
  const me = { clubId: club.id, name: club.name };
  const nameOf = (id: string) => state.clubs.find((c) => c.id === id)?.name ?? id;
  const free = (id: string, name: string) => ({ clubId: id === FREE_AGENT_CLUB_ID ? null : id, name });
  return [
    // O que a imprensa ainda não contou não está no portal.
    ...getDepth(state).moves.flatMap((m): PortalDeal[] => (m.status === 'NOSSO' || (m.told === 0 && m.status !== 'FECHADO') ? [] : [{
      id: m.id, absWeek: m.status === 'RUMOR' ? m.openedAbsWeek : m.dueAbsWeek, status: m.status, kind: m.back ? 'TROCA' : m.reason === 'LIVRE' ? 'LIVRE' : 'COMPRA',
      player: { id: m.playerId, nick: m.playerNick }, from: free(m.fromClubId, m.fromName), to: { clubId: m.toClubId, name: m.toName }, priceK: m.priceK, mine: null,
      out: { id: m.outId, nick: m.outNick, back: m.back }, reason: m.reason, ...(m.status === 'RUMOR' && { trust: m.firm ? 'APURACAO' as const : 'BOATO' as const }), ...(m.cold && { cold: m.cold }),
    }])),
    ...state.negotiations.flatMap((n): PortalDeal[] => (n.status !== 'ACEITA' || n.kind === 'RENOVACAO' ? [] : [{
      id: n.id, absWeek: absOf(n), status: 'FECHADO', kind: KIND[n.kind], player: { id: n.playerId, nick: n.playerNick }, from: free(n.clubId, n.clubName), to: me,
      priceK: n.kind === 'AGENTE_LIVRE' ? 0 : n.offeredK, mine: 'ENTROU', out: null, reason: null,
    }])),
    ...state.hltv.articles.flatMap((a): PortalDeal[] => (a.fact?.kind !== 'NEGOCIO' || a.fact.from !== club.id || a.fact.rumor || a.date ? [] : [{
      id: a.id, absWeek: absOf(a), status: 'FECHADO', kind: 'COMPRA', player: { id: a.fact.playerId, nick: a.star?.nick ?? a.fact.playerId }, from: me,
      to: { clubId: a.fact.to, name: nameOf(a.fact.to) }, priceK: a.fact.priceK, mine: 'SAIU', out: null, reason: null,
    }])),
  ].sort((a, b) => b.absWeek - a.absWeek || Number(!!b.mine) - Number(!!a.mine) || b.priceK - a.priceK);
}

function eventsOf(state: FmCareerState) {
  const me = state.userClubId;
  const user = getUserClub(state);
  const open = (state.competitions ?? []).filter((e) => e.formatId && e.season === state.season).map((e): EventNews => ({
    id: e.id, champion: championOf(e), runnerUp: finalOf(e) && loserOf(finalOf(e)!), place: placeOf(e, me), mine: e.field.some((f) => f.clubId === me), field: e.field.map((f) => f.clubId),
  }));
  const past = (state.honours ?? []).filter((h) => h.season === state.season && !open.some((e) => e.id === h.id))
    .map((h): EventNews => ({ id: h.id, champion: h.championId, runnerUp: h.runnerUpId, place: h.place ?? null, mine: !!h.place }));
  const active = getActiveTournamentForWeek(state);
  return seasonEvents({
    week: state.week, clubs: state.clubs, clubId: me, news: [...open, ...past], idOf: (t) => competitionIdOf(state.season, t),
    mineNow: active && competitionIdOf(state.season, active),
    // Semana em que o técnico trocou de evento ou ficou em casa: vale a escolha dele.
    ahead: (week) => (planFor(state, week) ? likelyEvent(state, week) : getEligibleTournamentsForClub(user.tier, user.vrsRank, week, state.careerMode === 'BRASIL_MAJOR', homeRegion(state))[0])?.id ?? null,
  });
}

const desks = new WeakMap<FmCareerState, PortalDesk>();
/** Uma mesa por save: a carreira inteira desenha com ela, e a conta é feita uma vez. */
export function getFmDesk(state: FmCareerState): PortalDesk {
  let desk = desks.get(state);
  if (!desk) desks.set(state, (desk = { absWeek: absWeek(state), ...matchesOf(state), deals: dealsOf(state), events: eventsOf(state) }));
  return desk;
}

/** Uma partida por inteiro. Da nossa o save guarda os mapas e o que ela valeu e, das últimas, a tabela. */
export function getFmMatch(state: FmCareerState, id: string): MatchSheet | null {
  const world = { desk: getFmDesk(state), portal: state.hltv };
  const match = findMatch(world.desk, id);
  const record = match?.mine && state.matchHistory.find((m) => m.id === match.id);
  if (!match) return null;
  if (!record) {
    const board = match.status === 'FIM' ? boardOf(state, match.id) : null;
    if (!board) return matchSheet(match, world);
    const lines = sumReport(board.maps.map((m) => m.lines));
    return matchSheet(match, world, {
      maps: board.maps.map((m) => ({ ...m, halves: null })), lines,
      mvpId: lines.filter((l) => l[2] === (match.won === 0 ? 1 : 0)).reduce((a, b) => (b[8] > a[8] ? b : a))[0],
    });
  }
  const report = state.hltv.reports?.find((r) => r.matchId === record.id) ?? (state.quickMatch?.matchId === record.id ? reportOf(state.quickMatch) : undefined);
  const maps = record.maps ?? [{ ...record, rounds: report?.rounds ?? '', start: report?.start }];
  return matchSheet(match, world, {
    maps: maps.map((m, i) => ({ mapId: m.mapId, score: [m.scoreUser, m.scoreOpponent], halves: halvesOf(m.rounds ?? '', m.start), ...(report?.maps?.[i] && { lines: report.maps[i] }) })),
    lines: report?.lines ?? [], mvpId: report?.mvpId ?? null, prizeK: record.prizeK, vrsDelta: record.vrsDelta,
  });
}
