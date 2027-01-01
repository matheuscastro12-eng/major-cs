// Mundo vivo da carreira de técnico: liga portal, diretoria, profundidade e imersão à partida, à semana e ao save.
import { getActiveTournamentForWeek, getCalendarWeek, SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { dormantCrest, dormantOrg } from '../../data/dormantOrgs.ts';
import { RATINGS_REV, rebaseRated, rebaseRoster } from '../../data/ratingsRebase.ts';
import { GC_PLAYERS, getAllRealPlayers, getClubById, STAND_INS } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { LiveMatchState } from '../../types.ts';
import { clamp, decimalText } from '../career.ts';
import { zebraSpoils } from '../planRead.ts';
import {
  answerInterview, buildCoverage, buildWorldRanking, createHltvPortal, expireInterviews, getStatLeaders, getStatTable, interviewTopicFor, isInField,
  isNotableMatch, keepReport, publishArticle, publishCircuitRound, publishMatch, readMatchDrama, resetSeasonTallies, rollRankingWeek,
  shiftFans, simulateStatLines, tallyStatLines, keepBoards, looseId, reportLine, SHOWN_RESULTS,
} from '../hltv/hltvEngine.ts';
import type { HltvCoverage, HltvLeaderboard, HltvMetric, HltvRankingRow, HltvReport, HltvResult, HltvStatTable, MatchStory } from '../hltv/hltvEngine.ts';
import type { MatchTable, Rerun } from '../hltv/newsroom.ts';
import { advancePhoneWeek, answerPhoneMessage, createBackstagePhone, markPhoneRead, phoneMoves, pressureMoraleShift, reactToMatch } from '../immersion/backstagePhone.ts';
import type { BackstagePhone, PhoneContext, PhoneEffects, PhoneFact, PhoneReply } from '../immersion/backstagePhone.ts';
import { archiveCovers, recordHallMatch, savePlays } from '../immersion/fragmovie.ts';
import type { HallOfFameState } from '../immersion/fragmovie.ts';
import { addGraffiti, clutchSizeOf, detectGraffiti } from '../immersion/graffiti.ts';
import type { CareerGraffiti } from '../immersion/graffiti.ts';
import { createImmersion } from '../immersion/immersion.ts';
import type { ImmersionState } from '../immersion/immersion.ts';
import { computeMatchPickem, recordPickem } from '../immersion/pickemArena.ts';
import type { MatchPickem } from '../immersion/pickemArena.ts';
import { equipSticker, unlockMajorStickers } from '../immersion/stickers.ts';
import type { StickerSlot } from '../immersion/stickers.ts';
import { nextMajor, settleBoards } from '../immersion/pickemBoard.ts';
import type { PickemBoard, PickemWorld } from '../immersion/pickemBoard.ts';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import { openAcademies } from './academy/desk.ts';
import { advanceBoardWeek, createBoardroom, freshGoalText, isSplitStart, orgMoraleShift, recordBoardMatch, reviewBoardMonth } from './board.ts';
import {
  clubMetaEdge, createDemoRoom, createLegacyStaff, createMeta, expireComms, leakComms, legacyCoachSkill, maybeLeakComms,
  playerMetaDelta, rollMetaPatch, tacticalMetaEdge, trackAlumni,
} from './depthMechanics.ts';
import { openTaunt, rivalryHeat, shiftRivalry } from './depth/press.ts';
import { KEPT_INSIDE, makePlayerPromise, PROMISE_CATALOG } from './depth/lockerRoom.ts';
import { getPlayerKnowledge, raiseKnowledge } from './depth/scouting.ts';
import { bondLevel, bondNotes, bondOf, shiftBonds } from './story/people.ts';
import { isStale, noteSaid, openThread, phoneTexts, sceneOf } from './phone/phone.ts';
import type { NetScene } from './phone/phone.ts';
import type { StoryFacts } from './phone/types.ts';
import { canRunSchedule } from './depth/staff.ts';
import { deskLock } from './depth/window.ts';
import { quickMatchReport, seriesLines } from './quickMatch.ts';
import { upgradeBooks } from './depth/playbook.ts';
import { withKills } from './scoreboard.ts';
import { findPlayer, getDepth, hydrateDepth, withDepth } from './depth/state.ts';
import { currentFixtureNode, fixtureStakes, hasOwnBracket, pickemField, pickemStarted, standingsForBoard, weekResults } from './competition.ts';
import type { FixtureNode } from './competition.ts';
import { fileCupWeek, looseBoard, nodeBoard, nodeLines } from './cupRun.ts';
import { noteHistory } from './history.ts';
import { specOf } from './formats.ts';
import { CLOSING_DAY, firstDayOf, getDiary, hydrateDiary, MATCH_DAY } from './diary.ts';
import { debutOf, reigningOf, tellChampions, tellRun } from './news.ts';
import {
  absWeek, benchOf, drawKey, getUserClub, isBuilding, lineupStrength, mean, ownFuture, pushInbox, rngFor, shiftBoard, startersOf, updateUserPlayers, vrsExpectation, winProbability,
} from './shared.ts';
import type { FmCareerState, FmMapResult, FmMatchRecord, FmQuickMatch, FmStar } from './types.ts';

// ─── Contexto ────────────────────────────────────────────────────────────────

const starOf = (club: RealClub) => [...startersOf(club)].sort((a, b) => b.overall - a.overall)[0];

/** Por quantas semanas uma saída ou uma promessa quebrada ainda rende boato. */
const NEWS_WEEKS = 2;
/** O que há de verdade no save para virar conversa. */
function phoneFacts(state: FmCareerState): PhoneFact[] {
  const club = getUserClub(state);
  const facts: PhoneFact[] = [];
  const depth = getDepth(state);
  const recent = (week: number) => absWeek(state) - week <= NEWS_WEEKS;
  // As mensagens valem para a semana. Com a mesa fechada nela, ninguém cobra reforço nem contrato.
  const closed = !!deskLock(state, undefined, 0);
  const weakest = [...startersOf(club)].sort((a, b) => a.overall - b.overall)[0];
  // Quem jogou com o técnico e gosta dele pede para vir junto.
  const [fan] = Object.entries(depth.former ?? {}).filter(([id, f]) => bondLevel(f.bond) !== 'NEUTRO' && f.bond > 50 && !club.players.some((p) => p.id === id)).sort(([, a], [, b]) => b.bond - a.bond);
  const home = fan && !closed ? findPlayer(state, fan[0]) : null;
  if (home) facts.push({ kind: 'ANTIGO', nick: home.player.nick, playerId: home.player.id, clubName: home.club?.name ?? 'livre no mercado' });
  for (const p of club.players) {
    const broke = bondNotes(state, p.id).find((n) => n.code === 'QUEBROU' && !KEPT_INSIDE.has(n.about));
    if (broke && recent(broke.absWeek)) facts.push({ kind: 'PALAVRA', nick: p.nick });
  }
  // Saída de ontem. Quem ficou no clube que o técnico deixou não saiu de lugar nenhum.
  const [gone] = Object.values(depth.former ?? {}).filter((f) => f.clubName === club.name && recent(f.absWeek));
  if (gone) facts.push({ kind: 'SAIDA', nick: gone.nick });
  const target = [...state.freeAgents].filter((p) => p.role === weakest?.role).sort((a, b) => b.overall - a.overall)[0]
    ?? [...state.freeAgents].sort((a, b) => b.overall - a.overall)[0];
  if (target && !closed) facts.push({ kind: 'ALVO', nick: target.nick, clubName: 'livre no mercado' });
  const expiring = club.players.find((p) => !p.loan && p.contractMonths > 0 && p.contractMonths <= 6);
  if (expiring && !closed) facts.push({ kind: 'CONTRATO', nick: expiring.nick, playerId: expiring.id, months: expiring.contractMonths });
  const sad = [...startersOf(club), ...benchOf(club)].find((p) => p.morale < 55);
  if (sad) facts.push({ kind: 'MORAL', nick: sad.nick, playerId: sad.id });
  return facts;
}

function phoneContext(state: FmCareerState): PhoneContext {
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId);
  return {
    season: state.season, week: state.week, protagonist: getUserClub(state).name, seed: `${drawKey(state)}-tecnico`,
    rival: rival ? { name: rival.name, star: starOf(rival).nick } : null, facts: phoneFacts(state), stale: isStale(state),
  };
}

/** Clube novo, celular novo. */
export const freshPhone = (state: FmCareerState): FmCareerState => withImmersion(state, { phone: createBackstagePhone(phoneContext(state)) });

const withImmersion = (state: FmCareerState, change: Partial<ImmersionState>): FmCareerState =>
  ({ ...state, immersion: { ...state.immersion, ...change } });

// ─── Criação e migração ──────────────────────────────────────────────────────

/** Save sem o mundo vivo: carreira nova por dentro, ou arquivo gravado antes dele existir. */
export type CoreFmCareer = Omit<FmCareerState, LivingField> & Partial<Pick<FmCareerState, LivingField>>;
type LivingField = 'hltv' | 'boardroom' | 'demoRoom' | 'meta' | 'comms' | 'legacy' | 'immersion';

/** Camisa, taças e rivalidades de um save antigo, pelo histórico. Sem rating por partida gravado, vale a média da carreira. */
function replayHistory(hall: HallOfFameState, state: FmCareerState): HallOfFameState {
  const club = getUserClub(state);
  const rating = mean(startersOf(club).map((p) => p.stats.rating));
  const played = [...state.matchHistory].reverse().reduce((h, m) => recordHallMatch(h, {
    season: m.season, week: m.week, tournamentName: m.tournamentName, major: false, trophy: false, won: m.result === 'V', rating, club,
    scoreUser: m.scoreUser, scoreOpponent: m.scoreOpponent, opponent: { id: m.opponentId, name: m.opponentName }, playerIds: [],
  }), hall);
  const trophies = state.majorStickers.history.filter((h) => h.stage === 'CHAMPIONS').map((h) => `${h.majorName} T${h.season}`).reverse();
  return trophies.length ? { ...played, jerseys: played.jerseys.map((j) => (j.clubId === club.id ? { ...j, trophies } : j)) } : played;
}

/**
 * Preenche só o que falta, com conteúdo desde a primeira tela. Save completo volta na mesma referência. Não mexe em
 * caixa, moral, confiança nem numeração do que já existia.
 */
export function migrateFmCareer(old: CoreFmCareer): FmCareerState {
  const saved = withCrests(withGcPlayers(withStandIns(freshRatings(old))));
  const { hltv, boardroom, demoRoom, meta, comms, legacy, immersion } = saved;
  if (hltv && boardroom && demoRoom && meta && comms && legacy && immersion) return noteHistory(openAcademies(hydrateDiary(upgradeBooks(hydrateDepth(freshGoalText(saved as FmCareerState))), canRunSchedule)));
  const core = saved as FmCareerState;
  const club = getUserClub(core);
  const star = starOf(club);
  const world = createImmersion({ phone: phoneContext(core), signature: star?.nick ?? club.tag, color: club.primaryColor, club });
  let next: FmCareerState = {
    ...core,
    // No Manager a imprensa fala com o técnico só na coletiva.
    hltv: hltv ?? { ...createHltvPortal({
      season: core.season, week: core.week, absWeek: absWeek(core), clubs: core.clubs, userClubId: core.userClubId, protagonist: club.name,
      // Carreira nova abre na segunda-feira.
      ...(absWeek(core) === 1 && { day: 0 }), debutOf: (id) => debutOf(core, id, 0),
    }), interviews: [] },
    boardroom: boardroom ?? createBoardroom(core),
    demoRoom: demoRoom ?? createDemoRoom(),
    meta: meta ?? createMeta(core.season, core.week),
    comms: comms ?? [],
    legacy: legacy ?? createLegacyStaff(),
    immersion: immersion ?? { ...world, hall: replayHistory(world.hall, core) },
  };
  if (!comms) next = leakComms(next, 'abertura', 'LIDERANCA');
  next = trackAlumni(next);
  // Carreira antiga já no Major, ou com vaga, recebe os stickers que teria ganhado.
  return openAcademies(hydrateDiary(upgradeBooks(hydrateDepth(withCovers(syncMajorStickers(freshGoalText(next))))), canRunSchedule));
}

/** O escudo é o do jogo de hoje, não o do dia em que a carreira começou: clube que ganhou (ou perdeu) arquivo depois vem em dia. */
function withCrests(saved: CoreFmCareer): CoreFmCareer {
  const now = (c: RealClub) => {
    // Escudo desenhado pela pessoa fica.
    if (c.crest) return c;
    const base = getClubById(c.id), dormant = dormantOrg(c.id);
    const logoUrl = dormant ? dormantCrest(c.id) : base?.logoUrl;
    return (base || dormant) && logoUrl !== c.logoUrl ? { ...c, logoUrl } : c;
  };
  const clubs = saved.clubs.map(now);
  return clubs.some((c, i) => c !== saved.clubs[i]) ? { ...saved, clubs } : saved;
}

/** Save de antes da nota por estatística de verdade: os elencos vêm para a base nova uma vez só. */
function freshRatings(saved: CoreFmCareer): CoreFmCareer {
  if ((saved.ratingsRev ?? 0) >= RATINGS_REV) return saved;
  return {
    ...saved, ratingsRev: RATINGS_REV,
    clubs: saved.clubs.map((c) => ({ ...c, players: rebaseRoster(c.players) })), freeAgents: saved.freeAgents.map((p) => rebaseRated(p, p.id)),
  };
}

/** Carreira que já corria quando os da Gamers Club chegaram: eles entram no mercado uma vez só, com a idade que têm nesta temporada. */
function withGcPlayers(saved: CoreFmCareer): CoreFmCareer {
  if (saved.gcIn) return saved;
  const known = new Set([...saved.freeAgents, ...saved.academy, ...saved.clubs.flatMap((c) => c.players)].map((p) => p.id));
  const fresh = GC_PLAYERS.filter((p) => !known.has(p.id)).map((p) => ({ ...structuredClone(saved.seed ? ownFuture(p, saved.seed) : p), age: p.age + saved.season - 1 }));
  return { ...saved, gcIn: true, freeAgents: [...saved.freeAgents, ...fresh] };
}

const standInOf = new Map(getAllRealPlayers().map((p) => [p.id, p]));

/** Save de antes da troca ainda tem o nome de quem era menor de idade: entra o do jovem fictício, com a mesma vaga e o mesmo contrato. */
function withStandIns(saved: CoreFmCareer): CoreFmCareer {
  const swap = (p: RealPlayer): RealPlayer => {
    const now = STAND_INS[p.id] ? standInOf.get(STAND_INS[p.id]) : undefined;
    return !now || p.nick === now.nick ? p : { ...p, nick: now.nick, name: undefined, nationality: now.nationality, age: now.age };
  };
  const old = (p: RealPlayer) => swap(p) !== p;
  if (!saved.freeAgents.some(old) && !saved.clubs.some((c) => c.players.some(old))) return saved;
  return {
    ...saved, freeAgents: saved.freeAgents.map(swap),
    clubs: saved.clubs.map((c) => (c.players.some(old) ? { ...c, players: c.players.map(swap) } : c)),
  };
}

const withCovers = (state: FmCareerState): FmCareerState => withImmersion(state, { hall: archiveCovers(state.immersion.hall, state.hltv.articles.filter((a) => a.clubIds?.includes(state.userClubId))) });

const majorNameOf = (cycle: Tournament['majorCycle']) =>
  SEASON_CALENDAR.flatMap((w) => w.tournaments).find((t) => t.kind === 'MAJOR' && t.majorCycle === cycle)?.name ?? 'Major';

/** Vaga garantida ou campanha em andamento libera os autógrafos. Repetir não duplica. */
function syncMajorStickers(state: FmCareerState): FmCareerState {
  const cycle = state.majorRun?.cycle ?? state.majorSpot;
  if (!cycle) return state;
  const club = getUserClub(state);
  const star = starOf(club);
  const nicks = [star, ...startersOf(club).filter((p) => p.id !== star.id)].map((p) => p.nick);
  const stickers = unlockMajorStickers(
    state.immersion.stickers, { season: state.season, majorLabel: majorNameOf(cycle), clubColor: club.primaryColor }, nicks, state.majorRun?.stage ?? 'CHALLENGERS',
  );
  return stickers === state.immersion.stickers ? state : withImmersion(state, { stickers });
}

// ─── Antes da partida ────────────────────────────────────────────────────────

/** Moral que a rede e a diretoria tiram ou dão no começo da partida. */
export const livingMoraleShift = (state: FmCareerState) => pressureMoraleShift(state.immersion.phone) + orgMoraleShift(state);

/** Força além do elenco: técnico ex-jogador e fundamento que o patch valoriza. */
export const livingSkillBonus = (state: FmCareerState) => legacyCoachSkill(state) + tacticalMetaEdge(state);

/** O que o patch dá aos dois elencos, em pontos de força. */
export const metaStrengthGap = (state: FmCareerState, opponent: RealClub): number =>
  clubMetaEdge(getUserClub(state), state.meta.current) - clubMetaEdge(opponent, state.meta.current);

/** Palpite do mundo para a partida: só o que é público, sem o que foi descoberto na demo. */
function matchPickem(state: FmCareerState, opponent: RealClub, crowdSize: number): MatchPickem {
  const user = getUserClub(state);
  const chance = (winProbability(lineupStrength(user) - lineupStrength(opponent)) + vrsExpectation(user.vrsPoints - opponent.vrsPoints)) / 2;
  return computeMatchPickem(chance, `${drawKey(state)}-${absWeek(state)}-${opponent.id}`, crowdSize);
}

/** Pick'Em da partida da semana, ou null sem adversário. */
export function getFmMatchPickem(state: FmCareerState): MatchPickem | null {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  return opponent ? matchPickem(state, opponent, getActiveTournamentForWeek(state)?.crowdSize ?? 0) : null;
}

// ─── Depois da partida ───────────────────────────────────────────────────────

/** O que o mapa ao vivo deixa para a história, mesmo com a série aberta: tinta no chão e lances guardados. */
export function keepMapMoments(state: FmCareerState, tournament: Tournament, fixture: FixtureNode | null, match: LiveMatchState): FmCareerState {
  const user = getUserClub(state);
  const playerIds = startersOf(user).map((p) => p.id);
  const { immersion } = state;
  const playoffs = fixture ? !!specOf(fixture.edition)!.stages[fixture.node.stage ?? 0].key.match(/PLAYOFFS|BRACKET/) : tournament.majorStage === 'LEGENDS';
  const fresh = detectGraffiti(match, { season: state.season, week: state.week, majorName: tournament.name, playoffs, color: user.primaryColor, playerIds });
  return withImmersion(state, {
    graffiti: addGraffiti(immersion.graffiti, fresh),
    hall: savePlays(immersion.hall, {
      season: state.season, week: state.week, tournamentName: tournament.name, major: tournament.kind === 'MAJOR', trophy: false, won: match.winner === 'USER',
      scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match), playerIds, match,
    }),
  });
}

const MIN_CLUTCH = 2;
/** O maior lance de um jogador nosso num mapa ao vivo: o clutch mais difícil e, sem um grande, o ace. */
export function starOfMap(state: FmCareerState, match: LiveMatchState): Pick<FmMapResult, 'star'> {
  const mine = new Set(startersOf(getUserClub(state)).map((p) => p.id));
  const best = (match.highlights ?? []).filter((h) => mine.has(h.playerId)).map((h): FmStar | null => {
    const against = clutchSizeOf(h);
    const who = { playerId: h.playerId, nick: h.nick };
    return h.kind === 'ACE' ? { ...who, feat: 'ACE', n: 5 } : against >= MIN_CLUTCH ? { ...who, feat: 'CLUTCH', n: against } : null;
  }).filter((x) => x !== null).sort(byFeat);
  return best.length ? { star: best[0] } : {};
}
/** Três contra um vale mais que o ace, e o ace mais que dois contra um. */
const greatness = ({ feat, n }: FmStar) => (feat === 'CLUTCH' ? n : feat === 'ACE' ? 2.5 : 0);
const byFeat = (a: FmStar, b: FmStar) => greatness(b) - greatness(a);

/** A tabela do jogo, do tamanho que cabe guardar por algumas semanas. */
export function reportOf(m: FmQuickMatch): HltvReport {
  const rounds = (m.maps ?? [m]).reduce((sum, x) => sum + x.rounds.length, 0);
  return {
    matchId: m.matchId, mvpId: m.mvpId, ...(!m.maps && { rounds: m.rounds, ...(m.start && { start: m.start }) }),
    lines: withKills(m.lines, (l) => l.mine, rounds).map((l) => reportLine(l, l.mine)),
    ...(m.maps?.every((x) => x.lines) && {
      maps: m.maps.map((x) => withKills(x.lines!, (l) => l.mine, x.rounds.length).map((l) => reportLine(l, l.mine))),
    }),
  };
}

/** Mata-mata antes da final, pelo endereço do jogo na chave. */
const LAST_CHANCE = /-(?:r16|qf|sf)-\d+$/;
/** O que já se repetiu na temporada contra este rival e neste campeonato. Pede o jogo de hoje já no histórico. */
function rerunOf({ matchHistory }: FmCareerState): Rerun {
  const [now] = matchHistory;
  const same = matchHistory.filter((m) => m.season === now.season && m.result === now.result);
  const met = same.filter((m) => m.opponentId === now.opponentId);
  const isFinal = (m: FmMatchRecord) => !!m.place && m.place[1] <= 2;
  return {
    beat: met.length, finals: met.filter(isFinal).length, titles: same.filter((m) => m.place?.[1] === 1 && m.tournamentName === now.tournamentName).length,
    // Quem perde sabe que acabou pela colocação; quem vence, pela rodada.
    out: met.filter((m) => !isFinal(m) && (m.result === 'D' ? !!m.place : LAST_CHANCE.test(m.nodeId ?? ''))).length,
  };
}

/** O que o jogo mexeu no campeonato: a rodada, o destino do clube e quem vem agora. before ainda tem o jogo por fazer. */
function matchTable(before: FmCareerState, next: FmCareerState, record: FmMatchRecord): MatchTable {
  const open = currentFixtureNode(before);
  const stakes = open && fixtureStakes(before);
  const ahead = open && currentFixtureNode(next);
  const rival = ahead && next.clubs.find((c) => c.id === ahead.opponentId);
  return {
    ...(open && { round: open.node.round }), ...(stakes && { outcome: record.result === 'V' ? stakes.win : stakes.lose }),
    ...(open && specOf(open.edition)!.stages[(open.node.stage ?? 0) + 1]?.key === 'PLAYOFFS' && { toPlayoffs: true as const }),
    ...(rival && { next: { name: rival.name, rank: rival.vrsRank } }), ...(record.place && { place: record.place, prizeK: record.prizeK }),
    vrsDelta: record.vrsDelta, rankTo: getUserClub(next).vrsRank, rerun: rerunOf(next),
  };
}

/** Jogo que pede matéria mesmo no meio da semana: mata-mata sempre pede. */
const KNOCKOUT = new Set(['R16', 'QF', 'SF', 'F']);

/**
 * Tudo que uma série do usuário espalha pelo mundo. before é o save na hora do jogo; next, com placar, ranking e caixa
 * já aplicados. `match` só vem quando ela foi um mapa ao vivo: sem ele não há lances nem virada para contar. A rede fala
 * do último jogo da semana e do que fugiu do comum; a imprensa, também do mata-mata e da frase que o placar cobrou.
 */
export function spreadFmMatch(
  before: FmCareerState, next: FmCareerState, tournament: Tournament, opponent: RealClub, maps: FmMapResult[], { match, last }: { match?: LiveMatchState; last: boolean },
): FmCareerState {
  const record: FmMatchRecord = next.matchHistory[0];
  const user = getUserClub(before);
  const won = record.result === 'V';
  const mineIds = startersOf(user).map((p) => p.id);
  const isMine = (id: string) => mineIds.includes(id);
  const lines = seriesLines(maps);
  const report = quickMatchReport(before, next, lines, maps);
  const sheet = reportOf(report);
  next = { ...next, quickMatch: report, hltv: keepReport(next.hltv, sheet) };
  const teamRating = mean(lines.filter((l) => isMine(l.playerId)).map((l) => l.rating));
  const pickem = matchPickem(before, opponent, tournament.crowdSize);

  const best = sheet.lines.find(([id]) => id === sheet.mvpId);
  const highlights = match?.highlights ?? [];
  const clutch = highlights.filter((h) => h.kind === 'CLUTCH').sort((a, b) => clutchSizeOf(b) - clutchSizeOf(a))[0];
  const ace = highlights.find((h) => h.kind === 'ACE');
  // Lance de quem jogou ao vivo; sem ele, o melhor em campo da vitória.
  const [feat] = maps.flatMap((m) => m.star ?? []).sort(byFeat);
  const star: FmStar | undefined = feat ?? (won && best?.[2] ? { playerId: best[0], nick: best[1], feat: 'MVP', n: best[3] } : undefined);
  const trophy = won && (record.place ? record.place[1] === 1 : !record.nodeId && tournament.majorStage === 'LEGENDS');
  // A provocação vale para o primeiro encontro da semana com quem ela citou.
  const met = next.matchHistory.some((m) => m.id !== record.id && m.opponentId === opponent.id && m.season === record.season && m.week === record.week);
  const quote = met ? undefined : openTaunt(before, opponent.id);
  const table = matchTable(before, next, record);
  const story: MatchStory = {
    matchId: record.id, season: before.season, week: before.week, tournamentName: tournament.name, mapId: record.mapId, lan: tournament.lan,
    major: tournament.kind === 'MAJOR', trophy, scoreUser: record.scoreUser, scoreOpponent: record.scoreOpponent, crowdPct: pickem.userPct,
    ...(record.bestOf && { bestOf: record.bestOf }),
    user: { clubId: user.id, name: user.name, rank: user.vrsRank }, opponent: { clubId: opponent.id, name: opponent.name, rank: opponent.vrsRank },
    ...(match ? { roundLog: match.roundLog } : {}),
    ...(best && { mvp: { nick: best[1], mine: !!best[2], kills: best[3], deaths: best[5], adr: best[6], rating: best[8] }, star: { nick: best[1], clubId: best[2] ? user.id : opponent.id } }),
    table, ...(quote && { said: { quote } }),
    ...(clutch ? { clutch: { nick: clutch.nick, against: clutchSizeOf(clutch), mine: isMine(clutch.playerId) } } : {}),
    ...(ace ? { ace: { nick: ace.nick, mine: isMine(ace.playerId) } } : {}),
    ...(record.day !== undefined && { day: record.day }),
  };
  const drama = readMatchDrama(story);

  const news = last || drama.upset !== null || !!drama.comebackFrom;
  let hltv = maps.reduce((portal, m) => tallyStatLines(portal, m.lines ?? []), next.hltv);
  if (news || quote || (table.round && KNOCKOUT.has(table.round))) hltv = publishMatch(hltv, story);
  hltv = shiftFans(hltv, (won ? 1 : -1) + (drama.upset === 'AZARAO' ? 4 : drama.upset ? -3 : 0) + (drama.comebackFrom ? 2 : 0) + (trophy ? 12 : 0));

  // A zebra vale mais para a torcida também, e o resultado mostra quanto cada lado subiu.
  const zebra = zebraSpoils(record.upset, won);
  if (zebra.will) {
    hltv = shiftFans(hltv, zebra.fans);
    next = { ...next, quickMatch: { ...report, spoils: { board: next.board.confidence - before.board.confidence, fans: hltv.fanSupport - before.hltv.fanSupport, will: zebra.will } } };
  }

  const { immersion } = next;
  // Jogo que virou assunto: é por aí que a coletiva começa.
  const topic = isNotableMatch(story) && interviewTopicFor(story);
  const matchHistory = next.matchHistory.map((m) => (m.id === record.id ? { ...m, ...(topic && { topic }), ...(star && { star }) } : m));
  let state: FmCareerState = withImmersion({ ...next, hltv, matchHistory }, {
    ...(news && { phone: reactToMatch(immersion.phone, {
      season: before.season, week: before.week, protagonist: user.name, opponentName: opponent.name, won, upset: drama.upset !== null,
      comeback: drama.comebackFrom > 0, major: story.major, score: `${record.scoreUser}–${record.scoreOpponent}`,
      ...(trophy && { trophy: tournament.name, ...(next.matchHistory.slice(1).some((m) => m.place?.[1] === 1) && { oneMore: true as const }) }), ...(!won && record.place?.[0] === 2 && { lostFinal: true as const }), ...(star && { star }),
    }, record.id, isStale(before)) }),
    pickem: recordPickem(immersion.pickem, {
      matchId: record.id, season: before.season, week: before.week, opponentName: opponent.name, userPct: pickem.userPct, won,
    }),
    hall: recordHallMatch(immersion.hall, {
      season: before.season, week: before.week, tournamentName: tournament.name, major: story.major, trophy, won, rating: teamRating,
      scoreUser: record.scoreUser, scoreOpponent: record.scoreOpponent, club: user, opponent, playerIds: mineIds,
    }),
  });
  if (news) state = netAfter(immersion.phone, state, last && sceneOf(state, state.matchHistory[0], drama.upset !== null));
  state = recordBoardMatch(last ? tellRun(state) : state, record, tournament, teamRating);
  return withCovers(maybeLeakComms(syncMajorStickers(state)));
}

/** O que o celular ganhou agora: conta as frases que saíram e abre os comentários da postagem nova. */
function netAfter(before: BackstagePhone, state: FmCareerState, talk: { scene: NetScene; facts: StoryFacts } | false, day?: number): FmCareerState {
  const { posts, messages } = state.immersion.phone;
  const isNew = <T extends { id: string }>(list: T[], old: T[]) => list.slice(0, Math.max(0, list.findIndex((x) => x.id === old[0]?.id)));
  const fresh = isNew(posts, before.posts);
  const said = noteSaid(state, phoneTexts(fresh, isNew(messages, before.messages)));
  return talk && fresh.length ? openThread(said, talk.scene, talk.facts, day) : said;
}

// ─── Virada da semana ────────────────────────────────────────────────────────

export type RivalPairing = { aId: string; bId: string; aWon: boolean };

/** Placar e evento de cada jogo entre rivais. O vencedor é o da simulação; aqui só ganha forma. */
function toResults(state: FmCareerState, pairings: RivalPairing[]): HltvResult[] {
  const rng = rngFor(state, 'placares');
  const events = getCalendarWeek(state.week).tournaments.filter((t) => t.kind !== 'PAUSA' && !hasOwnBracket(state, t)).sort((a, b) => a.tier - b.tier);
  const club = (id: string) => state.clubs.find((c) => c.id === id)!;
  return pairings.map(({ aId, bId, aWon }) => {
    const loser = 3 + Math.floor(rng() * 9);
    const event = events.find((t) => isInField(t, club(aId)) && isInField(t, club(bId)));
    return { aId, bId, scoreA: aWon ? 13 : loser, scoreB: aWon ? loser : 13, eventName: event?.name ?? 'Circuito online' };
  });
}

/** Rodada dos rivais no portal: resultados, zebra e números. state ainda está na semana que terminou. */
export function spreadCircuitRound(state: FmCareerState, pairings: RivalPairing[]): FmCareerState {
  const rng = rngFor(state, 'numeros-rivais');
  const pairLines = pairings.map(({ aId, bId, aWon }) => ([[aId, aWon], [bId, !aWon]] as const).flatMap(([id, won]) =>
    simulateStatLines(startersOf(state.clubs.find((c) => c.id === id)!), won, rng)));
  const lines = pairLines.flat();
  const mine = state.matchHistory.filter((m) => m.season === state.season && m.week === state.week);
  const brackets = weekResults(state).filter(({ node }) => node.origin === 'SUMMARY');
  // Mapa de chave também entra nos números: sem ele, quem joga os maiores eventos sumia dos líderes da temporada.
  for (const game of brackets) lines.push(...nodeLines(state, game));
  // Dos eventos, o mata-mata: a fase de grupos inteira não cabe na lista.
  const finals = brackets.filter(({ node, edition }) => specOf(edition)!.stages[node.stage ?? 0].key.match(/PLAYOFFS|BRACKET/));
  const loose = toResults(state, pairings);
  const results: HltvResult[] = [
    ...mine.map((m) => ({ aId: state.userClubId, bId: m.opponentId, scoreA: m.scoreUser, scoreB: m.scoreOpponent, eventName: m.tournamentName, mine: true as const })),
    ...finals.reverse().map(({ node, tournament }) => ({ aId: node.slots[0]!, bId: node.slots[1]!, scoreA: node.score![0], scoreB: node.score![1], eventName: tournament.name })),
    ...loose,
  ];
  // Só os que o portal mostra. O endereço é o lugar na lista de resultados da semana.
  const from = results.length - loose.length;
  const boards = [
    ...brackets.map((game) => nodeBoard(state, game)),
    ...loose.slice(0, Math.max(0, SHOWN_RESULTS - from)).map((r, i) => looseBoard(state, looseId(absWeek(state), from + i), [r.aId, r.bId], [r.scoreA, r.scoreB], pairLines[i])),
  ];
  return tellChampions({ ...noteHistory(fileCupWeek(state)), hltv: publishCircuitRound(keepBoards(tallyStatLines(state.hltv, lines), boards), { season: state.season, week: state.week, day: CLOSING_DAY }, results, state.clubs, state.userClubId) });
}

/** O que o Pick'Em do Major lê da carreira. */
export const fmPickemWorld = (state: FmCareerState): PickemWorld => ({
  season: state.season, week: state.week, majorSpot: state.majorSpot, majorRun: state.majorRun, clubs: state.clubs, userClubId: state.userClubId,
  seed: drawKey(state),
  // Fora do Major, a tabela sai no sábado: a cartela fecha com ela.
  playedThisWeek: state.lastMatchAbsWeek === absWeek(state) || (getDiary(state).day >= MATCH_DAY && getActiveTournamentForWeek(state)?.kind !== 'MAJOR')
    || (!!nextMajor(state.week) && pickemStarted(state, nextMajor(state.week)!.cycle)),
  ...(nextMajor(state.week) && { field: pickemField(state, nextMajor(state.week)!.cycle) }),
});

function settlePickem(state: FmCareerState): ImmersionState['pickem'] {
  const { pickem } = state.immersion;
  const before = pickem.boards ?? [];
  // Cartela com os mesmos 16 do torneio lê a tabela dele; com outra lista, simula a sua.
  const boards = settleBoards(before, fmPickemWorld(state)).map((b, i) =>
    (b === before[i] || !b.standings ? b : { ...b, standings: standingsForBoard(state, b.season, b.cycle, b.field) ?? b.standings }));
  return boards.every((b, i) => b === before[i]) ? pickem : { ...pickem, boards };
}

/** O patch novo, com o que ele muda para o quinteto. */
function tellPatch(state: FmCareerState): FmCareerState {
  const { current } = state.meta;
  const club = getUserClub(state);
  const edge = Math.round(clubMetaEdge(club, current) * 10) / 10;
  const deltas = startersOf(club).map((p) => ({ nick: p.nick, by: Math.round(playerMetaDelta(p, current) * 10) / 10 })).sort((a, b) => b.by - a.by);
  const [best, worst] = [deltas[0], deltas[deltas.length - 1]];
  return pushInbox(state, {
    from: 'TECNICO', senderName: state.staff.find((m) => m.role === 'ASSISTENTE_TATICO')?.name ?? 'Assistente técnico',
    subject: `Patch ${current.version}: ${current.title}`, link: 'DEMO', choices: [],
    body: [
      edge ? `Com o patch novo, o quinteto ${edge > 0 ? 'ganha' : 'perde'} ${decimalText(Math.abs(edge), 1)} de força.` : 'Com o patch novo, a força do quinteto fica igual.',
      ...(best?.by > 0 ? [`Quem mais ganha é ${best.nick}: ${decimalText(best.by, 1)} a mais.`] : []),
      ...(worst?.by < 0 ? [`Quem mais perde é ${worst.nick}: ${decimalText(-worst.by, 1)} a menos.`] : []),
    ].join(' '),
  });
}

/** Semana nova. state já está nela, com adversário definido; ended é a que acabou. */
export function advanceFmWorld(state: FmCareerState, ended: Pick<FmCareerState, 'season' | 'week'>, isNewMonth: boolean): FmCareerState {
  // O diário ainda está no domingo: o que sai aqui é de segunda.
  const monday = { season: state.season, week: state.week, day: 0 };
  let next: FmCareerState = {
    ...state, demoRoom: state.demoRoom.activeCounterId ? { ...state.demoRoom, activeCounterId: null } : state.demoRoom,
    hltv: expireInterviews(rollRankingWeek(state.hltv, monday, state.clubs, state.userClubId, reigningOf(state)), absWeek(state)),
  };
  if (next.season > ended.season) next = { ...next, hltv: resetSeasonTallies(next.hltv) };
  if (isSplitStart(next.week)) {
    const meta = rollMetaPatch(next.meta, drawKey(next), next.season, next.week);
    next = {
      ...next, meta,
      hltv: publishArticle(next.hltv, monday, {
        kind: 'META', weight: 2, clubIds: [], fact: { kind: 'PATCH', version: meta.current.version }, headline: `Patch ${meta.current.version}: ${meta.current.title}`,
        lead: meta.current.notes[0], paragraphs: meta.current.notes.slice(1),
      }),
    };
    if (!isBuilding(next)) next = tellPatch(next);
  }
  next = trackAlumni(expireComms(advanceBoardWeek(next)));
  if (isNewMonth) next = reviewBoardMonth(next);
  const { phone } = next.immersion;
  next = withImmersion(next, { phone: advancePhoneWeek(phone, phoneContext(next)), pickem: settlePickem(next) });
  const rival = next.clubs.find((c) => c.id === next.nextOpponentId);
  const [post] = next.immersion.phone.posts;
  // A semana já virou, mas o relógio ainda marca o domingo: o comentário nasce na segunda.
  next = netAfter(phone, next, post?.kind === 'TRETA' && rival ? { scene: 'RIVAL', facts: { rival: rival.name, rivalId: rival.id } } : { scene: 'ANY', facts: {} }, firstDayOf(absWeek(next)));
  return withCovers(syncMajorStickers(next));
}

// ─── Ações da tela ───────────────────────────────────────────────────────────

const shiftMorale = (state: FmCareerState, delta: number) =>
  updateUserPlayers(state, (p) => ({ ...p, morale: clamp(p.morale + delta, 0, 100) }));

/** Resposta na HLTV: moral do elenco, torcida e diretoria. */
export function answerFmInterview(state: FmCareerState, interviewId: string, optionId: string): FmCareerState {
  const { portal, effects } = answerInterview(state.hltv, state, interviewId, optionId);
  return effects ? shiftBoard(shiftMorale({ ...state, hltv: portal }, effects.morale), effects.board) : state;
}

/** Quanto uma provocação respondida esquenta a rivalidade. */
const TAUNT_HEAT = 8;
/** Provocação respondida vira print, e o print chega ao outro vestiário. */
function tauntedRival(state: FmCareerState, messageId: string, replyId: string): { club: RealClub; by: number } | null {
  const taunt = replyId === 'responder' ? state.immersion.phone.messages.find((m) => m.id === messageId && m.from === 'RIVAL') : undefined;
  const club = taunt && state.clubs.find((c) => taunt.senderName.endsWith(` ${c.name}`));
  return club ? { club, by: Math.min(TAUNT_HEAT, 100 - rivalryHeat(state, club.id)) } : null;
}

/** O que o agente conta de quem ele oferece: vale duas semanas de olheiro, de graça. */
const AGENT_WORD = 32;
/** Alvo que você mandou sondar, ou quem jogou com você e quer vir. Quem já assinou com outro clube não tem mais o que contar. */
function soundedTarget(state: FmCareerState, messageId: string, replyId: string): { id: string; by: number } | null {
  const offer = replyId === 'sondar' || replyId === 'chamar' ? state.immersion.phone.messages.find((m) => m.id === messageId) : undefined;
  const target = offer && (offer.playerId ? findPlayer(state, offer.playerId)?.player : state.freeAgents.find((p) => offer.body.startsWith(`${p.nick} (`)));
  return target && target.clubId !== state.userClubId ? { id: target.id, by: Math.min(AGENT_WORD, 100 - getPlayerKnowledge(state, target)) } : null;
}

/** A conversa era sobre um jogador: é ele quem sente a resposta. Já com os limites, e com a promessa só se ela cabe agora. */
function oneTouched(state: FmCareerState, messageId: string, reply: PhoneReply): NonNullable<PhoneEffects['one']> | null {
  const playerId = state.immersion.phone.messages.find((m) => m.id === messageId)?.playerId;
  const { one } = reply.effects;
  if (!playerId || !one) return null;
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  if (!player && !getDepth(state).former?.[playerId]) return null;
  const by = (now: number, delta: number) => clamp(Math.round(now + delta), 0, 100) - now;
  const promises = !!player && !!one.weeks && makePlayerPromise(state, playerId, 'RENOVAR') !== state;
  return {
    nick: one.nick, bond: by(bondOf(state, playerId), one.bond), morale: player ? by(player.morale, one.morale) : 0,
    ...(promises && { weeks: PROMISE_CATALOG.RENOVAR.weeks }),
  };
}

/** O que uma resposta do celular mexe se for dada agora. */
export function previewFmPhone(state: FmCareerState, messageId: string, reply: PhoneReply): PhoneEffects {
  const rival = tauntedRival(state, messageId, reply.id);
  const target = soundedTarget(state, messageId, reply.id);
  const one = oneTouched(state, messageId, reply);
  return { ...phoneMoves(state.immersion.phone, reply.effects), ...(rival && { rivalry: rival.by }), ...(target && { scouted: target.by }), ...(one && { one }) };
}

/** Resposta no celular: moral do elenco, pressão, hype, a rivalidade na provocação e, na conversa sobre um jogador, o que ele sente. */
export function answerFmPhone(state: FmCareerState, messageId: string, replyId: string): FmCareerState {
  const { phone, effects } = answerPhoneMessage(state.immersion.phone, messageId, replyId);
  if (!effects) return state;
  const message = state.immersion.phone.messages.find((m) => m.id === messageId)!;
  const moved = previewFmPhone(state, messageId, message.replies.find((r) => r.id === replyId)!);
  const rival = tauntedRival(state, messageId, replyId);
  const target = soundedTarget(state, messageId, replyId);
  const messages = phone.messages.map((m) => (m.id === messageId ? { ...m, moved } : m));
  let next = shiftMorale(withImmersion(state, { phone: { ...phone, messages } }), effects.morale);
  if (target) next = raiseKnowledge(next, { [target.id]: target.by });
  if (moved.one) next = touchOne(next, message.playerId!, moved.one);
  return rival ? shiftRivalry(next, rival.club.id, TAUNT_HEAT, `Resposta à torcida de ${rival.club.name} no celular.`) : next;
}

function touchOne(state: FmCareerState, playerId: string, { morale, bond, weeks }: NonNullable<PhoneEffects['one']>): FmCareerState {
  const former = getDepth(state).former ?? {};
  if (!getUserClub(state).players.some((p) => p.id === playerId)) return withDepth(state, { former: { ...former, [playerId]: { ...former[playerId], bond: former[playerId].bond + bond } } });
  const next = shiftBonds(updateUserPlayers(state, (p) => (p.id === playerId ? { ...p, morale: p.morale + morale } : p)), { [playerId]: bond }, { code: 'CELULAR' });
  return weeks ? makePlayerPromise(next, playerId, 'RENOVAR') : next;
}

export const setFmPickem = (state: FmCareerState, boards: PickemBoard[]): FmCareerState =>
  withImmersion(state, { pickem: { ...state.immersion.pickem, boards } });

export const readFmPhone = (state: FmCareerState, messageId: string): FmCareerState =>
  withImmersion(state, { phone: markPhoneRead(state.immersion.phone, messageId) });

/** Tinta escolhida pelo usuário depois de um lance marcante. O mesmo lance só pinta uma vez. */
export const addFmGraffiti = (state: FmCareerState, graffiti: CareerGraffiti): FmCareerState =>
  withImmersion(state, { graffiti: addGraffiti(state.immersion.graffiti, [graffiti]) });

export function equipFmSticker(state: FmCareerState, slot: StickerSlot, stickerId: string | null): FmCareerState {
  const stickers = equipSticker(state.immersion.stickers, slot, stickerId);
  return stickers === state.immersion.stickers ? state : withImmersion(state, { stickers });
}

export const getFmWorldRanking = (state: FmCareerState): HltvRankingRow[] => buildWorldRanking(state.hltv, state.clubs, state.userClubId);

export const getFmStatLeaders = (state: FmCareerState, metric: HltvMetric, limit = 10): HltvLeaderboard =>
  getStatLeaders(state.hltv, state.clubs, metric, state.userClubId, limit);
/** Todos os titulares do circuito com os cinco números. */
export const getFmStatTable = (state: FmCareerState): HltvStatTable => getStatTable(state.hltv, state.clubs, state.userClubId);

export function getFmCoverage(state: FmCareerState): HltvCoverage {
  const tournament = getActiveTournamentForWeek(state);
  const played = state.lastMatchAbsWeek === absWeek(state) ? state.matchHistory[0] : null;
  return buildCoverage(state.hltv, {
    tournaments: getCalendarWeek(state.week).tournaments, clubs: state.clubs, userClubId: state.userClubId,
    // Depois do jogo, o torneio é o da partida: a queda no Major já tirou o clube do próximo.
    userTournament: played ? { id: played.tournamentId, name: played.tournamentName } : tournament,
    opponentName: state.clubs.find((c) => c.id === state.nextOpponentId)?.name ?? null, liveMatch: state.liveMatch, finished: played,
  });
}
