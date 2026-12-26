// Mundo vivo da carreira solo: portal, celular, stickers, grafite e Hall da Fama ligados à partida, à semana e ao save.
import { ALL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub } from '../../data/realTeams.ts';
import { getActiveTournamentForWeek, getCalendarWeek, SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { LiveMatchState } from '../../types.ts';
import { makeRng } from '../../../engine/rng.ts';
import { clamp, decimalText, hashSeed } from '../career.ts';
import { lineupStrength, vrsExpectation, winProbability } from '../career/shared.ts';
import {
  answerInterview, buildCoverage, buildWorldRanking, createHltvPortal, expireInterviews, getStatLeaders, getStatTable, interviewTopicFor, isInField,
  openInterview, publishArticle, publishCircuitRound, publishMatch, readMatchDrama, resetSeasonTallies, rollRankingWeek, shiftFans,
  simulateStatLines, tallyStatLines,
} from '../hltv/hltvEngine.ts';
import type {
  HltvCoverage, HltvExtraPlayer, HltvLeaderboard, HltvMetric, HltvRankingRow, HltvResult, HltvStatLine, HltvStatTable, MatchStory,
} from '../hltv/hltvEngine.ts';
import type { Rerun } from '../hltv/newsroom.ts';
import { advancePhoneWeek, markPhoneRead, phoneMoves, reactToMatch, shiftPhone } from '../immersion/backstagePhone.ts';
import type { PhoneContext, PhoneEffects, PhoneFact, PhoneOwner } from '../immersion/backstagePhone.ts';
import { archiveCovers, recordHallMatch } from '../immersion/fragmovie.ts';
import type { HallOfFameState } from '../immersion/fragmovie.ts';
import { addGraffiti, clutchSizeOf, detectGraffiti } from '../immersion/graffiti.ts';
import type { CareerGraffiti } from '../immersion/graffiti.ts';
import { settleBoards } from '../immersion/pickemBoard.ts';
import type { PickemBoard, PickemWorld } from '../immersion/pickemBoard.ts';
import { createImmersion } from '../immersion/immersion.ts';
import type { ImmersionState } from '../immersion/immersion.ts';
import { computeMatchPickem, recordPickem } from '../immersion/pickemArena.ts';
import type { MatchPickem } from '../immersion/pickemArena.ts';
import { equipSticker, unlockMajorStickers } from '../immersion/stickers.ts';
import type { StickerSlot } from '../immersion/stickers.ts';
import { computeHltvPostMatchSummary } from '../liveMatch.ts';
import type { SoloCareerState, SoloEffects, SoloFixture } from './types.ts';

const weekOf = (s: Pick<SoloCareerState, 'season' | 'week'>) => (s.season - 1) * SEASON_CALENDAR.length + s.week;
const rngFor = (s: SoloCareerState, topic: string) => makeRng(hashSeed(`${s.seed}-${weekOf(s)}-${topic}`));

/** Clubes reais com o ranking deste save. Em save antigo, também os que já saíram do circuito. */
export function getSoloClubs(state: Pick<SoloCareerState, 'clubs'>): RealClub[] {
  const standing = new Map(state.clubs.map((c) => [c.id, c]));
  return ALL_CLUBS.flatMap((c) => {
    const now = standing.get(c.id);
    return now ? [{ ...c, ...now }] : [];
  }).sort((a, b) => a.vrsRank - b.vrsRank);
}

const homeOf = (state: Pick<SoloCareerState, 'clubs' | 'contract'>) => getSoloClubs(state).find((c) => c.id === state.contract?.clubId) ?? null;

const withImmersion = (state: SoloCareerState, change: Partial<ImmersionState>): SoloCareerState =>
  ({ ...state, immersion: { ...state.immersion, ...change } });

const withCovers = (state: SoloCareerState): SoloCareerState => withImmersion(state, { hall: archiveCovers(state.immersion.hall, state.hltv.articles) });

function phoneContext(state: SoloCareerState, facts: PhoneFact[], rivalId: string | null): PhoneContext {
  const rival = getSoloClubs(state).find((c) => c.id === rivalId);
  return {
    season: state.season, week: state.week, protagonist: state.player.nick, seed: `${state.seed}-solo`, facts,
    rival: rival ? { name: rival.name, star: rival.players[0].nick } : null,
  };
}

// ─── Criação e migração ──────────────────────────────────────────────────────

export type CoreSoloCareer = Omit<SoloCareerState, 'hltv' | 'immersion'> & Partial<Pick<SoloCareerState, 'hltv' | 'immersion'>>;

/** Camisas, taças e rivalidades de um save antigo: o histórico já tem tudo, menos os replays. */
function replayHistory(hall: HallOfFameState, state: CoreSoloCareer): HallOfFameState {
  const clubs = getSoloClubs(state);
  return [...state.history].reverse().reduce((h, r) => recordHallMatch(h, {
    season: r.season, week: r.week, tournamentName: r.fixture.tournamentName, major: r.fixture.tournamentKind === 'MAJOR', trophy: r.trophy,
    won: r.result === 'V', rating: r.rating, scoreUser: r.scoreUser, scoreOpponent: r.scoreOpponent, playerIds: [],
    club: clubs.find((c) => c.id === r.clubId) ?? null,
    opponent: r.fixture.kind === 'OFICIAL' ? { id: r.fixture.opponentId, name: r.fixture.opponentName } : null,
  }), hall);
}

/** Preenche só o que falta. Save completo volta na mesma referência. */
export function migrateSoloCareer(saved: CoreSoloCareer, facts: (state: SoloCareerState) => PhoneFact[]): SoloCareerState {
  if (saved.hltv && saved.immersion) return saved as SoloCareerState;
  const core = saved as SoloCareerState;
  const club = homeOf(core);
  const world = createImmersion({
    phone: phoneContext(core, facts(core), null), signature: core.player.nick, color: club?.primaryColor ?? '#FF6A1A', club,
  });
  return withCovers(syncMajorStickers({
    ...core,
    hltv: saved.hltv ?? createHltvPortal({
      season: core.season, week: core.week, absWeek: weekOf(core), clubs: getSoloClubs(core), userClubId: club?.id ?? null, protagonist: core.player.nick,
    }),
    immersion: saved.immersion ?? { ...world, hall: replayHistory(world.hall, core) },
  }));
}

/** Clube com vaga no Major: o autógrafo do jogador sai nas três versões. */
function syncMajorStickers(state: SoloCareerState): SoloCareerState {
  const cycle = state.majorRun?.cycle ?? state.majorSpot;
  const club = homeOf(state);
  if (!cycle || !club) return state;
  const name = SEASON_CALENDAR.flatMap((w) => w.tournaments).find((t) => t.kind === 'MAJOR' && t.majorCycle === cycle)?.name ?? 'Major';
  const stickers = unlockMajorStickers(
    state.immersion.stickers, { season: state.season, majorLabel: name, clubColor: club.primaryColor }, [state.player.nick], state.majorRun?.stage ?? 'CHALLENGERS',
  );
  return stickers === state.immersion.stickers ? state : withImmersion(state, { stickers });
}

// ─── Partida ─────────────────────────────────────────────────────────────────

/** Palpite do mundo. Mix e academia não têm aposta: 50 a 50. */
export function getSoloMatchPickem(state: SoloCareerState, fixture: SoloFixture): MatchPickem {
  const clubs = getSoloClubs(state);
  const club = homeOf(state);
  const rival = clubs.find((c) => c.id === fixture.opponentId);
  const chance = fixture.kind === 'OFICIAL' && club && rival
    ? (winProbability(lineupStrength(club) - lineupStrength(rival)) + vrsExpectation(club.vrsPoints - rival.vrsPoints)) / 2 : 0.5;
  return computeMatchPickem(chance, `${state.seed}-${weekOf(state)}-${fixture.opponentId}`, fixture.crowdSize);
}

/** O que já se repetiu na temporada, com este clube, contra este rival e neste campeonato. A solo não tem chave: eliminação ela não sabe contar. */
function rerunOf({ history }: SoloCareerState): Rerun {
  const [now] = history;
  const same = history.filter((r) => r.season === now.season && r.result === now.result && r.clubId === now.clubId);
  const met = same.filter((r) => r.fixture.opponentId === now.fixture.opponentId);
  return {
    beat: met.length, out: 1, finals: met.filter((r) => r.fixture.phase === 'FINAL').length,
    titles: same.filter((r) => r.trophy && r.fixture.tournamentName === now.fixture.tournamentName).length,
  };
}

/** Espalha a partida pelo mundo. before é o save na hora do jogo; next já tem o resultado em history[0]. */
export function spreadSoloMatch(before: SoloCareerState, next: SoloCareerState, match?: LiveMatchState): SoloCareerState {
  const [record] = next.history;
  const { fixture } = record;
  const { player } = before;
  const won = record.result === 'V';
  const official = fixture.kind === 'OFICIAL';
  const clubs = getSoloClubs(before);
  const club = homeOf(before);
  const rival = clubs.find((c) => c.id === fixture.opponentId);
  const when = { season: before.season, week: before.week };
  const score = `${record.scoreUser}–${record.scoreOpponent}`;
  const pickem = getSoloMatchPickem(before, fixture);
  let { hltv } = next;
  let upset = false;
  let comeback = false;

  if (official && club && rival) {
    const after = getSoloClubs(next).find((c) => c.id === club.id);
    const summary = match ? computeHltvPostMatchSummary(match) : null;
    const rng = rngFor(before, 'numeros');
    const starters = (c: RealClub) => c.players.filter((p) => p.isStarter);
    const lines: HltvStatLine[] = summary
      ? summary.players.map((p) => ({ playerId: p.id, rating: p.rating, adr: p.adr, kast: p.kast, impact: p.impact, clutches: p.clutchesWon }))
      : [
        { playerId: player.id, rating: record.rating, adr: record.adr, kast: record.kast, impact: record.impact, clutches: 0 },
        ...simulateStatLines(starters(club).filter((p) => p.role !== player.role), won, rng), ...simulateStatLines(starters(rival), !won, rng),
      ];
    const clutch = (match?.highlights ?? []).filter((h) => h.kind === 'CLUTCH').sort((a, b) => clutchSizeOf(b) - clutchSizeOf(a))[0];
    const ace = match?.highlights?.find((h) => h.kind === 'ACE');
    const story: MatchStory = {
      ...when, matchId: record.id, tournamentName: fixture.tournamentName, mapId: record.mapId, lan: fixture.lan, major: fixture.tournamentKind === 'MAJOR',
      trophy: record.trophy, scoreUser: record.scoreUser, scoreOpponent: record.scoreOpponent, crowdPct: pickem.userPct,
      user: { clubId: club.id, name: club.name, rank: club.vrsRank }, opponent: { clubId: rival.id, name: rival.name, rank: rival.vrsRank },
      ...(match ? { roundLog: match.roundLog } : {}),
      ...(record.mvp ? { mvp: { nick: player.nick, rating: record.rating, mine: true, kills: record.kills, deaths: record.deaths, adr: record.adr } }
        : summary ? { mvp: { nick: summary.mvp.nick, rating: summary.mvp.rating, mine: false, kills: summary.mvp.kills, deaths: summary.mvp.deaths, adr: summary.mvp.adr } } : {}),
      athlete: { nick: player.nick, rating: record.rating }, ...(before.word && { said: { by: player.nick, quote: before.word.replace(/[“”]/g, '') } }),
      table: {
        ...(fixture.phase === 'FINAL' && { round: 'F' as const }), vrsDelta: (after?.vrsPoints ?? club.vrsPoints) - club.vrsPoints, rankTo: after?.vrsRank ?? club.vrsRank, rerun: rerunOf(next),
      },
      ...(clutch ? { clutch: { nick: clutch.nick, against: clutchSizeOf(clutch), mine: clutch.playerId === player.id } } : {}),
      ...(ace ? { ace: { nick: ace.nick, mine: ace.playerId === player.id } } : {}),
    };
    const drama = readMatchDrama(story);
    upset = drama.upset !== null;
    comeback = drama.comebackFrom > 0;
    hltv = publishMatch(tallyStatLines(hltv, lines), story);
    hltv = shiftFans(hltv, (won ? 1 : -1) + clamp(Math.round((record.rating - 1) * 8), -4, 6) + (record.trophy ? 10 : 0));
    hltv = openInterview(hltv, { ...when, absWeek: weekOf(before), topic: interviewTopicFor(story), teamName: club.name, rivalName: rival.name, score });
  } else if (record.rating >= 1.3) {
    hltv = publishArticle(hltv, when, {
      kind: 'EDITORIAL', weight: 1, clubIds: [], matchId: record.id, headline: `Anote o nome: ${player.nick}`,
      others: [`${player.nick} pede passagem: rating ${decimalText(record.rating)}`],
      lead: `Rating ${decimalText(record.rating)} em ${fixture.tournamentName}. ${player.age} anos${player.city ? `, ${player.city}` : ''}.`, paragraphs: [],
    }, 'BOM');
  }

  const { immersion } = next;
  const fresh = match && official ? detectGraffiti(match, {
    ...when, majorName: fixture.tournamentName, playoffs: fixture.majorStage === 'LEGENDS', color: club?.primaryColor ?? '#FF6A1A', playerIds: [player.id],
  }) : [];
  return withCovers(syncMajorStickers(withImmersion({ ...next, hltv }, {
    graffiti: addGraffiti(immersion.graffiti, fresh),
    phone: reactToMatch(immersion.phone, {
      ...when, protagonist: player.nick, opponentName: fixture.opponentName, won, upset, comeback, major: fixture.tournamentKind === 'MAJOR', score,
    }, record.id),
    pickem: official ? recordPickem(immersion.pickem, { ...when, matchId: record.id, opponentName: fixture.opponentName, userPct: pickem.userPct, won }) : immersion.pickem,
    hall: recordHallMatch(immersion.hall, {
      ...when, tournamentName: fixture.tournamentName, major: fixture.tournamentKind === 'MAJOR', trophy: record.trophy, won, rating: record.rating,
      scoreUser: record.scoreUser, scoreOpponent: record.scoreOpponent, club, match, playerIds: [player.id],
      opponent: official ? { id: fixture.opponentId, name: fixture.opponentName } : null,
    }),
  })));
}

// ─── Virada da semana ────────────────────────────────────────────────────────

export type SoloPairing = { aId: string; bId: string; aWon: boolean };

/** Rodada do circuito. state ainda está na semana que terminou. */
export function spreadSoloCircuit(state: SoloCareerState, pairings: SoloPairing[]): SoloCareerState {
  if (!pairings.length) return state;
  const clubs = getSoloClubs(state);
  const club = (id: string) => clubs.find((c) => c.id === id)!;
  const events = getCalendarWeek(state.week).tournaments.filter((t) => t.kind !== 'PAUSA').sort((a, b) => a.tier - b.tier);
  const rng = rngFor(state, 'placares');
  const results = pairings.map(({ aId, bId, aWon }): HltvResult => {
    const loser = 3 + Math.floor(rng() * 9);
    const event = events.find((t) => isInField(t, club(aId)) && isInField(t, club(bId)));
    return { aId, bId, scoreA: aWon ? 13 : loser, scoreB: aWon ? loser : 13, eventName: event?.name ?? 'Circuito online' };
  });
  const lines = pairings.flatMap(({ aId, bId, aWon }) => [[aId, aWon], [bId, !aWon]] as const)
    .flatMap(([id, won]) => simulateStatLines(club(id).players.filter((p) => p.isStarter), won, rng));
  return { ...state, hltv: publishCircuitRound(tallyStatLines(state.hltv, lines), state, results, clubs, state.contract?.clubId ?? null) };
}

/** O que o Pick'Em do Major lê da carreira. */
export const soloPickemWorld = (state: SoloCareerState): PickemWorld => ({
  season: state.season, week: state.week, majorSpot: state.majorSpot, majorRun: state.majorRun, clubs: getSoloClubs(state),
  userClubId: state.contract?.clubId ?? null, seed: String(state.seed), playedThisWeek: state.lastMatchAbsWeek === weekOf(state),
});

function settlePickem(state: SoloCareerState): ImmersionState['pickem'] {
  const { pickem } = state.immersion;
  const boards = settleBoards(pickem.boards ?? [], soloPickemWorld(state));
  return boards === pickem.boards || !boards.length ? pickem : { ...pickem, boards };
}

export const setSoloPickem = (state: SoloCareerState, boards: PickemBoard[]): SoloCareerState =>
  withImmersion(state, { pickem: { ...state.immersion.pickem, boards } });

export const readSoloPhone = (state: SoloCareerState, messageId: string): SoloCareerState =>
  withImmersion(state, { phone: markPhoneRead(state.immersion.phone, messageId) });

/** Tinta escolhida pelo usuário depois de um lance marcante. O mesmo lance só pinta uma vez. */
export const addSoloGraffiti = (state: SoloCareerState, graffiti: CareerGraffiti): SoloCareerState =>
  withImmersion(state, { graffiti: addGraffiti(state.immersion.graffiti, [graffiti]) });

/** Semana nova. state já está nela; endedSeason é a temporada da semana que acabou. */
export function advanceSoloWorld(state: SoloCareerState, endedSeason: number, facts: PhoneFact[], rivalId: string | null): SoloCareerState {
  let hltv = expireInterviews(rollRankingWeek(state.hltv, state, getSoloClubs(state), state.contract?.clubId ?? null), weekOf(state));
  if (state.season > endedSeason) hltv = resetSeasonTallies(hltv);
  const next = withImmersion({ ...state, hltv }, {
    phone: advancePhoneWeek(state.immersion.phone, phoneContext(state, facts, rivalId)), pickem: settlePickem(state),
  });
  return withCovers(syncMajorStickers(next));
}

// ─── Respostas e telas ───────────────────────────────────────────────────────

type ApplyEffects = (state: SoloCareerState, effects: SoloEffects) => SoloCareerState;

/** Resposta que banca o resultado: a frase fica com o atleta, e o próximo jogo cobra. */
const BOLD = ['responder', 'promessa', 'provocar', 'talento'];
export const isBoldAnswer = (answerId: string): boolean => BOLD.includes(answerId);

/** Torcida vira seguidor; a diretoria, na solo, é o coach. O que se diz do time chega ao vestiário. */
export function answerInterviewWith(state: SoloCareerState, interviewId: string, optionId: string, apply: ApplyEffects): SoloCareerState {
  const { portal, effects } = answerInterview(state.hltv, state, interviewId, optionId);
  if (!effects) return state;
  const quote = state.hltv.interviews.find((i) => i.id === interviewId)?.options.find((o) => o.id === optionId)?.quote;
  return apply({ ...state, hltv: portal, ...(isBoldAnswer(optionId) && { word: `“${quote}”` }) }, {
    morale: effects.morale, chemistry: state.contract ? effects.morale : 0, coachTrust: effects.board, followers: Math.round(effects.fans * (10 + state.followers * 0.002)),
  });
}

const phoneOwner = ({ player, mediaHype }: SoloCareerState): PhoneOwner => ({ morale: player.morale, hype: mediaHype });

/** O celular é do próprio atleta: a pressão que ele escolhe pesa o dobro da que se divide num elenco. */
const OWN_PRESSURE = 2;
/** O agente fala de mercado, e o coach lê a resposta. */
const COACH_READS: Partial<Record<string, number>> = { foco: 3, aparecer: -4 };

function findReply(state: SoloCareerState, messageId: string, replyId: string) {
  const message = state.immersion.phone.messages.find((m) => m.id === messageId);
  const reply = message?.replies.find((r) => r.id === replyId);
  if (!message || !reply) return null;
  const trust = message.from === 'AGENTE' && state.contract ? COACH_READS[replyId] : undefined;
  return { message, reply, effects: { ...reply.effects, pressure: reply.effects.pressure * OWN_PRESSURE, ...(trust && { trust }) } as PhoneEffects };
}

/** O que a resposta no celular mexe se for dada agora, já com os limites. */
export function previewSoloPhone(state: SoloCareerState, messageId: string, replyId: string): PhoneEffects {
  const found = findReply(state, messageId, replyId);
  if (!found) return { morale: 0, pressure: 0, hype: 0 };
  const { effects } = found;
  const trust = clamp(Math.round(state.coachTrust + (effects.trust ?? 0)), 0, 100) - state.coachTrust;
  return { ...phoneMoves(state.immersion.phone, effects, phoneOwner(state)), ...(trust && { trust }) };
}

export function answerPhoneWith(state: SoloCareerState, messageId: string, replyId: string, apply: ApplyEffects): SoloCareerState {
  const found = findReply(state, messageId, replyId);
  if (!found || found.message.answeredId) return state;
  const { effects, reply } = found;
  const moved = previewSoloPhone(state, messageId, replyId);
  const phone = shiftPhone(state.immersion.phone, effects.pressure, effects.hype);
  const answered = { ...phone, messages: phone.messages.map((m) => (m.id === messageId ? { ...m, read: true, answeredId: replyId, moved } : m)) };
  return apply(
    { ...withImmersion(state, { phone: answered }), ...(isBoldAnswer(replyId) && { word: reply.label }) },
    { morale: effects.morale, hype: effects.hype, coachTrust: effects.trust },
  );
}

export function equipSoloSticker(state: SoloCareerState, slot: StickerSlot, stickerId: string | null): SoloCareerState {
  const stickers = equipSticker(state.immersion.stickers, slot, stickerId);
  return stickers === state.immersion.stickers ? state : withImmersion(state, { stickers });
}

export const getSoloWorldRanking = (state: SoloCareerState): HltvRankingRow[] =>
  buildWorldRanking(state.hltv, getSoloClubs(state), state.contract?.clubId ?? null);

/** O atleta como linha das listas. Só entra com mapas oficiais; sem eles a linha fica zerada e não aparece. */
function selfLine(state: SoloCareerState): HltvExtraPlayer[] {
  const { player, seasonStats: s } = state;
  if (!state.hltv.tallies[player.id]) return [];
  const club = homeOf(state);
  const rating = s.maps ? s.plainRatingSum / s.maps : 0;
  return [{
    id: player.id, nick: player.nick, nationality: player.nationality, clubId: club?.id ?? null, clubName: club?.name ?? 'Sem clube',
    attributes: player.attributes, stats: { rating, adr: rating * 76, kast: rating ? 50 + rating * 21 : 0, impact: rating },
  }];
}
export const getSoloStatLeaders = (state: SoloCareerState, metric: HltvMetric, limit = 10): HltvLeaderboard =>
  getStatLeaders(state.hltv, getSoloClubs(state), metric, homeOf(state)?.id ?? null, limit, selfLine(state));
/** Todos os titulares do circuito com os cinco números, e o atleta quando já jogou. */
export const getSoloStatTable = (state: SoloCareerState): HltvStatTable => getStatTable(state.hltv, getSoloClubs(state), homeOf(state)?.id ?? null, selfLine(state));

/** Evento de duas semanas: segue nele quem venceu a primeira. undefined fora da segunda semana. */
export function soloAliveIn(state: SoloCareerState): string | null | undefined {
  const opensAt = getCalendarWeek(state.week).tournaments.find((t) => t.opensAt)?.opensAt;
  const [last] = state.history;
  return opensAt && (last?.season === state.season && last.fixture.tournamentId === opensAt && last.result === 'V' ? opensAt : null);
}

export function getSoloCoverage(state: SoloCareerState, fixture: SoloFixture | null): HltvCoverage {
  const played = state.lastMatchAbsWeek === weekOf(state) ? state.history[0] : null;
  const clubId = state.contract?.clubId ?? null;
  const tournament = clubId ? getActiveTournamentForWeek({
    week: state.week, userClubId: clubId, careerMode: 'GLOBAL', clubs: state.clubs, majorSpot: state.majorSpot, majorRun: state.majorRun, aliveIn: soloAliveIn(state),
  }) : null;
  const shown = played?.fixture ?? fixture;
  return buildCoverage(state.hltv, {
    tournaments: getCalendarWeek(state.week).tournaments, clubs: getSoloClubs(state), userClubId: clubId,
    userTournament: shown ? { id: shown.tournamentId, name: shown.tournamentName } : tournament,
    opponentName: fixture?.opponentName ?? null, liveMatch: state.liveMatch,
    finished: played && { scoreUser: played.scoreUser, scoreOpponent: played.scoreOpponent, opponentName: played.fixture.opponentName },
  });
}
