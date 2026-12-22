/**
 * Controlador da carreira. Fluxo que a UI segue:
 *
 *   createNewCareer → [ prepareMatch → veto/partida ao vivo → completeMatchAndUpdateCareer ]* → advanceWeek → ...
 *
 * Uma semana pode ter mais de uma partida (o Major tem dias duplos): depois de cada resultado,
 * olhe `pendingFixture` de novo. `advanceWeek` com partida pendente deixa o auxiliar comandar.
 */
import { MAP_POOL } from '../types';
import {
  EMPTY_STATS, ROLE_LABELS, SEASON_WEEKS, SKILL_KEYS, adjustRelationship, bookMoney, bumpPlayer, bumpTeam, buildSquad,
  chemistryTarget, clamp, mapWinProbability, money, pairsOf, refreshFinances, refreshPlayer, refreshRanking, seasonRating, teamStrength,
  userRoster, userStarters, userTeam,
} from './dynamics';
import { pushPost } from './feed';
import { advanceAcademy, advanceScouting, aiTransferRumble, ensureUserFive } from './market';
import { buildSeriesResult, mapLabel, planForTeam, simulateSeries } from './matchEngine';
import { featuresFor, FREE_TIER } from './monetization';
import { generateWeeklyEvents, openPressConference, reactOnFeed, stageStory } from './narrative';
import { createRng, encodeSeed } from './rng';
import type { Rng } from './rng';
import { GOAL_LABELS, finishLabel, goalReached, meetsGoal, openWeek, playWorldWeek, recordUserResult, startSeason } from './season';
import { resolveStorage } from './storage';
import type { StorageLike } from './storage';
import type {
  BestOf, BootcampOptions, CareerState, FMPlayer, Fixture, MatchResult, MatchSquad, PlayerRole, ProTierState, SaveSlotMeta,
  ShareCardData, ShareCardKind, TacticalPlan, TrainingPlan,
} from './types';
import type { ActionResult } from './market';
import { TWIST_LABELS, scenarioById } from './worldGen';

export { createNewCareer, SCENARIOS } from './worldGen';
export { buildSeriesResult };

function withDraft(state: CareerState, work: (draft: CareerState, rng: Rng) => void): CareerState {
  const draft = structuredClone(state);
  const rng = createRng(draft.rngState);
  work(draft, rng);
  draft.rngState = rng.state();
  return draft;
}

const refuse = (state: CareerState, message: string): ActionResult => ({ state, ok: false, message });

// ───────────────────────── Partida ─────────────────────────

export interface MatchBriefing {
  fixture: Fixture;
  squads: [MatchSquad, MatchSquad];
  bestOf: BestOf;
  isLan: boolean;
  /** Livro tático que o adversário vai usar: dá para o usuário estudar antes. */
  opponentPlan: TacticalPlan;
  /** Chance estimada de vencer um mapa, 0 a 1. */
  mapOdds: number;
}

/** Tudo que a tela de pré-jogo, o veto e `createLiveMatch` precisam. O jetlag já entra como fadiga. */
export function prepareMatch(state: CareerState): MatchBriefing | null {
  const fixture = state.pendingFixture;
  if (!fixture) return null;
  const [own, rival] = fixture.teamIds.map((id) => buildSquad(state, id));
  const tired = own.players.map((p) => ({ ...p, fatigue: clamp(p.fatigue + state.jetlag * 0.35) }));
  return {
    fixture, bestOf: fixture.bestOf, isLan: fixture.isLan, squads: [{ team: own.team, players: tired }, rival],
    opponentPlan: planForTeam(rival.team.id, own.players),
    mapOdds: mapWinProbability(teamStrength(own.team, state.players), teamStrength(rival.team, state.players)),
  };
}

/** (rascunho) */
function absorbStats(player: FMPlayer, result: MatchResult): void {
  const lines = result.maps.flatMap((m) => m.scoreboard.filter((r) => r.playerId === player.id));
  if (lines.length === 0) return;
  const stats = player.seasonStats;
  const total = stats.maps + lines.length;
  const blend = (old: number, added: number[]): number =>
    Math.round(((old * stats.maps + added.reduce((s, v) => s + v, 0)) / total) * 10) / 10;
  stats.adr = blend(stats.adr, lines.map((l) => l.adr));
  stats.kast = blend(stats.kast, lines.map((l) => l.kast));
  stats.kills += lines.reduce((s, l) => s + l.kills, 0);
  stats.deaths += lines.reduce((s, l) => s + l.deaths, 0);
  stats.ratingSum = Math.round((stats.ratingSum + lines.reduce((s, l) => s + l.rating, 0)) * 100) / 100;
  stats.maps = total;
  if (result.mvpId === player.id) stats.mvps++;
}

/** (rascunho) Tudo que uma partida muda na carreira. */
function settleMatch(state: CareerState, result: MatchResult, rng: Rng): void {
  const fixture = state.pendingFixture as Fixture;
  const team = userTeam(state);
  const rival = state.teams[fixture.teamIds[1]];
  const won = result.winner === 0;
  const expected = mapWinProbability(teamStrength(team, state.players), teamStrength(rival, state.players));
  const upset = won && (expected < 0.35 || (expected < 0.45 && rival.worldRank <= team.worldRank - 25));
  const rankBefore = team.worldRank;

  for (const row of result.scoreboard) {
    const player = state.players[row.playerId];
    if (!player) continue;
    absorbStats(player, result);
    bumpPlayer(player, 'form', (row.rating - 1) * 16);
    if (row.slot === 1) continue;
    // Derrota esperada dói menos; vitória improvável vale mais.
    const swing = won ? 4 + (1 - expected) * 6 : -3 - expected * 6;
    const personal = won ? 0 : (row.rating < 0.85 ? -2 : 0) - (player.ego - 60) * 0.03;
    bumpPlayer(player, 'morale', swing + personal);
    bumpPlayer(player, 'fatigue', result.maps.length * (result.isLan ? 4.2 : 3));
  }
  for (const [a, b] of pairsOf(userStarters(state))) adjustRelationship(state.players, a.id, b.id, won ? 2 : rng.chance(0.25) ? -4 : 0);
  for (const { map } of result.maps) team.mapMastery[map] = clamp(team.mapMastery[map] + (won ? 1.2 : 0.8));
  bumpTeam(team, 'chemistry', won ? 1.5 : -1);
  bumpTeam(team, 'fanHype', won ? 1 + (1 - expected) * 5 : -0.5 - expected * 3);
  bumpTeam(team, 'boardConfidence', won ? 1 + (1 - expected) * 4 : -1 - expected * 5);
  bookMoney(state, `Bilheteria e mídia: ${fixture.label}`, (won ? 900 : 400) * (1 + team.fanHype / 25) * (result.isLan ? 2 : 1));

  state.history.unshift({
    season: state.season, week: state.week, stage: fixture.stage, label: fixture.label, opponentId: rival.id, won, mapsWon: result.mapsWon,
    mapScores: result.maps.map((m) => ({ map: m.map, score: m.score })), mvpId: result.mvpId,
  });
  recordUserResult(state, result.winner, result.mapsWon, rng);
  refreshRanking(state);
  reactOnFeed(state, { kind: 'match', result, upset }, rng);
  if (team.worldRank < rankBefore) reactOnFeed(state, { kind: 'ranking', from: rankBefore, to: team.worldRank }, rng);
  openPressConference(state, won, upset, rng);
  const streak = state.history.findIndex((m) => m.won);
  if (!won && (streak === -1 ? state.history.length : streak) % 4 === 0) reactOnFeed(state, { kind: 'crisis', reason: 'losing_streak' }, rng);
  checkSacking(state, rng);
}

/** Recebe o resultado da partida pendente. Resultado de outra partida é erro de programação e lança. */
export function completeMatchAndUpdateCareer(state: CareerState, result: MatchResult): CareerState {
  const fixture = state.pendingFixture;
  if (!fixture) throw new Error('Não há partida pendente.');
  if (fixture.id !== result.fixtureId || fixture.teamIds.join() !== result.teamIds.join()) {
    throw new Error('O resultado não corresponde à partida pendente.');
  }
  return withDraft(state, (draft, rng) => settleMatch(draft, result, rng));
}

function autoPlay(state: CareerState, rng: Rng): MatchResult | null {
  const briefing = prepareMatch(state);
  if (!briefing) return null;
  return simulateSeries(briefing.fixture.id, briefing.squads, briefing.bestOf, state.plan, rng, briefing.isLan);
}

/** O auxiliar comanda a partida pendente. Devolve também o resultado, para a tela de resumo. */
export function simulatePendingMatch(state: CareerState): { state: CareerState; result: MatchResult | null } {
  let result: MatchResult | null = null;
  const next = withDraft(state, (draft, rng) => {
    result = autoPlay(draft, rng);
    if (result) settleMatch(draft, result, rng);
  });
  return { state: result ? next : state, result };
}

// ───────────────────────── Semana ─────────────────────────

/** (rascunho) */
function checkSacking(state: CareerState, rng: Rng): void {
  const team = userTeam(state);
  const bankrupt = team.budget < -3 * Math.max(8_000, team.monthlyBurn);
  if (state.status !== 'active' || (team.boardConfidence > 0 && !bankrupt)) return;
  state.status = 'fired';
  state.pendingFixture = null;
  reactOnFeed(state, { kind: 'crisis', reason: 'fired' }, rng);
}

/** (rascunho) Salários, patrocínio e a paciência de quem paga a conta. */
function runEconomy(state: CareerState, rng: Rng): void {
  const team = userTeam(state);
  const wasSolvent = team.budget >= 0;
  refreshFinances(team, state.players);
  bookMoney(state, 'Patrocínio e receitas da semana', team.monthlyIncome / 4);
  bookMoney(state, 'Folha e operação da semana', -team.monthlyBurn / 4);
  for (const sponsor of team.sponsors) {
    sponsor.patience = clamp(sponsor.patience + (team.fanHype < sponsor.minFanHype ? -7 : 1.5));
  }
  for (const lost of team.sponsors.filter((s) => s.patience === 0)) {
    pushPost(state, { outlet: 'InsideCS', sentiment: 'negative', weight: 2, text: `${lost.name} encerra o patrocínio ao ${team.name}.` });
  }
  team.sponsors = team.sponsors.filter((s) => s.patience > 0);
  if (team.budget < 0) {
    bumpTeam(team, 'boardConfidence', -5);
    for (const player of userRoster(state)) bumpPlayer(player, 'morale', -3);
    if (wasSolvent) reactOnFeed(state, { kind: 'crisis', reason: 'broke' }, rng);
  }
  refreshFinances(team, state.players);
}

const TRAINING = {
  rest: { fatigue: -14, focus: 0, growth: 0.4 }, normal: { fatigue: -3, focus: 1.2, growth: 1 }, hard: { fatigue: 5, focus: 2.6, growth: 1.7 },
} as const;

/** (rascunho) Evolui quem ainda cresce e desgasta quem já passou do auge. */
function developPlayer(player: FMPlayer, chance: number, rng: Rng): void {
  if (player.age < player.peakAge + 1 && player.ovr < player.potential) {
    if (rng.chance(chance * (player.professionalism / 65))) {
      for (const key of rng.shuffle(SKILL_KEYS).slice(0, 5)) player[key] = clamp(player[key] + rng.int(1, 2), 1, 99);
      refreshPlayer(player);
    }
  } else if (player.age > player.peakAge + 4 && rng.chance(chance * 0.5)) {
    player.reflex = clamp(player.reflex - 1, 1, 99);
    player.aim = clamp(player.aim - (rng.chance(0.5) ? 1 : 0), 1, 99);
    // O tempo tira da mão e devolve na cabeça.
    if (rng.chance(0.5)) player.gameSense = clamp(player.gameSense + 1, 1, 99);
    refreshPlayer(player);
  }
}

/** (rascunho) */
function runTraining(state: CareerState, rng: Rng): void {
  const team = userTeam(state);
  const load = TRAINING[state.training.intensity];
  if (state.training.mapFocus) team.mapMastery[state.training.mapFocus] = clamp(team.mapMastery[state.training.mapFocus] + load.focus);
  for (const map of MAP_POOL) {
    // Mapa que não se treina enferruja, mais rápido quanto mais alto estava.
    if (map !== state.training.mapFocus) team.mapMastery[map] = clamp(team.mapMastery[map] - Math.max(0, team.mapMastery[map] - 45) * 0.008);
  }
  for (const player of userRoster(state)) {
    // Quanto mais cansado, mais o descanso rende: a fadiga estabiliza em vez de explodir.
    bumpPlayer(player, 'fatigue', load.fatigue - player.fatigue * 0.1 - (player.age <= 21 ? 1.5 : 0) + Math.max(0, player.age - 30) * 0.5);
    bumpPlayer(player, 'morale', (60 - player.morale) * 0.06);
    bumpPlayer(player, 'form', (50 - player.form) * 0.08);
    developPlayer(player, 0.07 * load.growth, rng);
  }
  const roster = userRoster(state);
  if (roster.length >= 2) {
    const [a, b] = rng.pick(pairsOf(roster));
    adjustRelationship(state.players, a.id, b.id, rng.int(-4, 5));
  }
  bumpTeam(team, 'chemistry', (chemistryTarget(userStarters(state)) - team.chemistry) * 0.12);
  // Hype sem novidade esfria; torcida desanimada também não fica no zero para sempre.
  bumpTeam(team, 'fanHype', (42 - team.fanHype) * 0.05);
  state.jetlag = Math.round(state.jetlag * 0.55);
}

/** (rascunho) */
function closeSeason(state: CareerState): void {
  const team = userTeam(state);
  const scenario = scenarioById(state.scenarioId);
  const reached = meetsGoal(state, scenario.goal);
  const matches = state.history.filter((m) => m.season === state.season);
  bumpTeam(team, 'boardConfidence', reached ? 18 : -18);
  state.seasons.push({
    season: state.season, finish: finishLabel(state), wins: matches.filter((m) => m.won).length, losses: matches.filter((m) => !m.won).length,
    finalRank: team.worldRank, majorChampionId: state.majorChampionId, goalReached: reached,
  });
  for (const event of state.calendar) if (event.status === 'current') event.status = 'done';
  state.status = 'season_over';
  pushPost(state, {
    outlet: 'Dust2BR', sentiment: reached ? 'positive' : 'neutral', weight: 3,
    text: `Balanço da temporada: ${team.name} termina em #${team.worldRank}. Resultado: ${finishLabel(state)}.`,
  });
}

/** (rascunho) Virada de ano: idade, evolução, contratos vencidos e ranking que esfria. */
function rollOverSeason(state: CareerState, rng: Rng): void {
  state.season++;
  const team = userTeam(state);
  for (const player of Object.values(state.players)) {
    player.age++;
    player.seasonStats = { ...EMPTY_STATS };
    player.fatigue = 8;
    player.form = 50;
    developPlayer(player, 0.6, rng);
    if (player.age <= player.peakAge) developPlayer(player, 0.6, rng);
  }
  for (const club of Object.values(state.teams)) {
    club.vrsPoints = Math.round(club.vrsPoints * 0.88 + 100);
    if (club.isUser) continue;
    for (const id of club.rosterIds) {
      const contract = state.players[id].contract;
      if (contract.endSeason < state.season) contract.endSeason = state.season + rng.int(0, 2);
    }
  }
  for (const id of team.rosterIds.filter((playerId) => state.players[playerId].contract.endSeason < state.season)) {
    team.rosterIds = team.rosterIds.filter((playerId) => playerId !== id);
    state.freeAgentIds.push(id);
    pushPost(state, { outlet: 'HLTV', sentiment: 'negative', weight: 3, text: `Fim de contrato: ${state.players[id].nick} deixa o ${team.name} de graça.` });
  }
  const graduates = new Set(state.academy.filter((a) => state.players[a.playerId].age >= 20).map((a) => a.playerId));
  state.academy = state.academy.filter((a) => !graduates.has(a.playerId));
  team.academyIds = team.academyIds.filter((id) => !graduates.has(id));
  state.freeAgentIds = [...state.freeAgentIds, ...graduates].filter((id) => state.players[id].age <= 38);
  team.sponsors = team.sponsors.filter((s) => s.endSeason >= state.season);
  state.negotiations = [];
  state.followUps = [];
  state.jetlag = 0;
  state.week = 1;
  ensureUserFive(state, rng);
  refreshFinances(team, state.players);
  startSeason(state, rng);
  generateWeeklyEvents(state, rng, 1);
  stageStory(state, 'kickoff', null, rng);
}

/**
 * Fecha a semana atual e abre a próxima. Depois da semana 18 a carreira fica em `season_over`
 * (hora do balanço e do card); a chamada seguinte começa a próxima temporada.
 */
export function advanceWeek(state: CareerState): CareerState {
  if (state.status === 'fired') return state;
  return withDraft(state, (draft, rng) => {
    if (draft.status === 'season_over') {
      rollOverSeason(draft, rng);
      return;
    }
    while (draft.pendingFixture && draft.status === 'active') {
      const result = autoPlay(draft, rng);
      if (result) settleMatch(draft, result, rng);
    }
    if (draft.status !== 'active') return;

    runEconomy(draft, rng);
    runTraining(draft, rng);
    advanceAcademy(draft, rng);
    advanceScouting(draft, rng);
    playWorldWeek(draft, rng);
    if (rng.chance([1, 2, 3, 9, 13].includes(draft.week) ? 0.55 : 0.15)) aiTransferRumble(draft, rng);
    refreshRanking(draft);
    checkSacking(draft, rng);
    if (draft.status !== 'active') return;

    if (draft.week === SEASON_WEEKS) {
      closeSeason(draft);
      checkSacking(draft, rng);
      return;
    }
    draft.week++;
    // Quem vem de fora chega ao Major com o fuso trocado.
    if (draft.week === 14 && userTeam(draft).region !== 'EU') draft.jetlag = clamp(draft.jetlag + 30);
    openWeek(draft, rng);
    generateWeeklyEvents(draft, rng);
  });
}

// ───────────────────────── Decisões do técnico ─────────────────────────

export function updateTacticalPlan(state: CareerState, changes: Partial<TacticalPlan>): CareerState {
  return { ...state, plan: { ...state.plan, ...changes, utilityUsage: clamp(changes.utilityUsage ?? state.plan.utilityUsage) } };
}

export function updateTraining(state: CareerState, changes: Partial<TrainingPlan>): CareerState {
  return { ...state, training: { ...state.training, ...changes } };
}

/** Muda a função em jogo. O contrato continua prometendo a antiga: quebrar promessa gera história. */
export function setPlayerRole(state: CareerState, playerId: string, role: PlayerRole): ActionResult {
  const player = state.players[playerId];
  if (!player || !userTeam(state).rosterIds.includes(playerId)) return refuse(state, 'Esse jogador não é do seu elenco.');
  if (player.role === role) return refuse(state, `${player.nick} já é ${ROLE_LABELS[role]}.`);
  const next = withDraft(state, (draft) => {
    const target = draft.players[playerId];
    const natural = role === target.contract.promisedRole;
    bumpPlayer(target, 'morale', natural ? 5 : role === target.secondaryRole ? -3 : -9);
    target.role = role;
    refreshPlayer(target);
    bumpTeam(userTeam(draft), 'chemistry', natural ? 1 : -3);
  });
  return { state: next, ok: true, message: `${player.nick} passa a jogar como ${ROLE_LABELS[role]} (${player.ovr} → ${next.players[playerId].ovr}).` };
}

const BOOTCAMP = {
  light: { focus: 5, all: 1, fatigue: 5, chemistry: 3, morale: 3 },
  balanced: { focus: 9, all: 2, fatigue: 13, chemistry: 5, morale: 0 },
  brutal: { focus: 14, all: 3, fatigue: 25, chemistry: 3, morale: -7 },
} as const;
export const BOOTCAMP_COOLDOWN = 4;

export function bootcampCost(state: CareerState, options: Pick<BootcampOptions, 'location'>): number {
  const abroad = options.location === 'europe' && userTeam(state).region !== 'EU';
  return Math.round((Math.max(8_000, userTeam(state).monthlyBurn) * (abroad ? 0.6 : 0.18)) / 100) * 100;
}

/** Imersão. A Europa ensina mais, custa mais e bagunça o relógio de quem vem de longe. */
export function runBootcamp(state: CareerState, options: BootcampOptions): ActionResult {
  const team = userTeam(state);
  const cost = bootcampCost(state, options);
  if (state.status !== 'active') return refuse(state, 'A temporada não está em andamento.');
  if (state.pendingFixture) return refuse(state, 'Tem jogo oficial nesta semana. Jogue antes de viajar.');
  if (state.lastBootcampWeek !== null && state.week - state.lastBootcampWeek < BOOTCAMP_COOLDOWN) return refuse(state, 'O elenco ainda está se recuperando do último bootcamp.');
  if (team.budget < cost) return refuse(state, `O bootcamp custa ${money(cost)}.`);
  const next = withDraft(state, (draft, rng) => {
    const own = userTeam(draft);
    const abroad = options.location === 'europe' && own.region !== 'EU';
    const gain = BOOTCAMP[options.intensity];
    bookMoney(draft, abroad ? 'Bootcamp na Europa' : 'Bootcamp', -cost);
    for (const map of MAP_POOL) own.mapMastery[map] = clamp(own.mapMastery[map] + gain.all + (abroad ? 2 : 0));
    own.mapMastery[options.mapFocus] = clamp(own.mapMastery[options.mapFocus] + gain.focus);
    bumpTeam(own, 'chemistry', gain.chemistry);
    for (const player of userRoster(draft)) {
      bumpPlayer(player, 'fatigue', gain.fatigue);
      bumpPlayer(player, 'morale', gain.morale);
      bumpPlayer(player, 'form', abroad ? 7 : 4);
      developPlayer(player, options.intensity === 'brutal' ? 0.35 : 0.2, rng);
    }
    // Convivência forçada: aproxima uns, afasta outros.
    for (const [a, b] of pairsOf(userRoster(draft))) adjustRelationship(draft.players, a.id, b.id, rng.int(options.intensity === 'brutal' ? -12 : -4, 9));
    if (abroad) draft.jetlag = clamp(draft.jetlag + 30);
    draft.lastBootcampWeek = draft.week;
    refreshFinances(own, draft.players);
    pushPost(draft, { outlet: 'Dust2BR', sentiment: 'neutral', weight: 2, text: `${own.name} se fecha em bootcamp${abroad ? ' na Europa' : ''} com foco em ${mapLabel(options.mapFocus)}.` });
  });
  return { state: next, ok: true, message: `Bootcamp concluído. ${mapLabel(options.mapFocus)}: ${Math.round(team.mapMastery[options.mapFocus])} → ${Math.round(next.teams[next.userTeamId].mapMastery[options.mapFocus])}.` };
}

// ───────────────────────── Desafio semanal e cards ─────────────────────────

const GOAL_POINTS = { regional_league: 150, rmr: 350, major: 700, major_playoffs: 1200, major_title: 2500 } as const;

/** Pontuação comparável entre amigos que jogam a mesma seed. */
export function challengeScore(state: CareerState): number {
  const season = state.seasons[0]?.season ?? state.season;
  const matches = state.history.filter((m) => m.season === season);
  const reached = goalReached(state);
  const mapDiff = matches.reduce((sum, m) => sum + m.mapsWon[0] - m.mapsWon[1], 0);
  return Math.max(0, Math.round(
    (reached ? GOAL_POINTS[reached] : 0) + matches.filter((m) => m.won).length * 40 + mapDiff * 10 + userTeam(state).fanHype * 2 + userTeam(state).boardConfidence,
  ));
}

export function exportShareCardData(state: CareerState, kind: ShareCardKind): ShareCardData {
  const team = userTeam(state);
  const roster = userRoster(state);
  const played = roster.filter((p) => p.seasonStats.maps > 0);
  const star = [...(played.length > 0 ? played : roster)].sort((a, b) => seasonRating(b) - seasonRating(a) || b.ovr - a.ovr)[0];
  const season = state.history.filter((m) => m.season === state.season);
  const record = `${season.filter((m) => m.won).length}V ${season.filter((m) => !m.won).length}D`;
  const code = encodeSeed(state.seed);
  const base = {
    kind, teamName: team.name, teamTag: team.tag, logoUrl: team.logoUrl, colors: team.colors, seedCode: code,
    hero: star ? {
      nick: star.nick, photoUrl: star.photoUrl, statLabel: star.seasonStats.maps > 0 ? 'Rating' : 'Overall',
      statValue: star.seasonStats.maps > 0 ? seasonRating(star).toFixed(2) : String(star.ovr),
    } : null,
    stats: [
      { label: 'Campanha', value: record }, { label: 'Ranking mundial', value: `#${team.worldRank}` },
      { label: 'Torcida', value: `${Math.round(team.fanHype)}/100` },
    ],
  };
  const tags = ['RoadToMajor', 'CS2'];
  switch (kind) {
    case 'major_champion': {
      const won = state.majorChampionId === team.id;
      return {
        ...base, kicker: `MAJOR ${state.season}`, headline: won ? `${team.name} é campeão do Major` : `${finishLabel(state)}`,
        subline: star ? `${star.nick} liderou com ${base.hero?.statValue} de rating. ${state.managerName} no comando.` : `${state.managerName} no comando.`,
        shareText: won ? `Levei ${team.name} ao título do Major ${state.season}. Tenta fazer melhor com a mesma seed: ${code}` : `Minha campanha com ${team.name}: ${finishLabel(state)}. Seed ${code}`,
        hashtags: [...tags, 'Major'],
      };
    }
    case 'locker_room_drama': {
      const drama = state.inbox.find((e) => ['dressing_room', 'bootcamp', 'lan_drama', 'transfer_leak'].includes(e.category));
      return {
        ...base, kicker: 'BASTIDORES', headline: drama?.headline ?? `Clima tranquilo no ${team.name}. Por enquanto.`,
        subline: drama?.outcomeSummary ?? drama?.body ?? 'Nenhuma crise no radar.',
        shareText: `O vestiário do ${team.name} está assim. O que você faria no meu lugar?`, hashtags: [...tags, 'DramaNoVestiário'],
      };
    }
    case 'sacked':
      return {
        ...base, kicker: 'OFICIAL', headline: state.status === 'fired' ? `${state.managerName} está fora do ${team.name}` : `${state.managerName} balança no ${team.name}`,
        subline: `Semana ${state.week} da temporada ${state.season}. Diretoria: ${Math.round(team.boardConfidence)}/100. Caixa: ${money(team.budget)}.`,
        shareText: state.status === 'fired' ? `Fui demitido do ${team.name} na semana ${state.week}. Quem aguenta mais? Seed ${code}` : `Minha cadeira no ${team.name} está pegando fogo. Seed ${code}`,
        hashtags: [...tags, 'Demitido'],
      };
    case 'weekly_challenge': {
      const score = challengeScore(state);
      const twist = state.twist ? TWIST_LABELS[state.twist] : null;
      return {
        ...base, kicker: 'DESAFIO SEMANAL', headline: `${score.toLocaleString('pt-BR')} pontos com ${team.name}`,
        subline: twist ? `Regra da semana: ${twist.title}. ${twist.description}` : finishLabel(state),
        stats: [{ label: 'Pontuação', value: score.toLocaleString('pt-BR') }, ...base.stats],
        shareText: `Fiz ${score.toLocaleString('pt-BR')} pontos no Desafio Semanal com ${team.name}. Mesma seed para todos: ${code}`,
        hashtags: [...tags, 'DesafioSemanal'],
      };
    }
    case 'breaking_news': {
      const top = [...state.feed].filter((p) => p.outlet !== 'X').sort((a, b) => b.likes - a.likes)[0];
      return {
        ...base, kicker: 'ÚLTIMA HORA', headline: top?.text ?? `${state.managerName} assume ${team.name}`,
        subline: `Temporada ${state.season}, semana ${state.week}. Objetivo: ${GOAL_LABELS[scenarioById(state.scenarioId).goal]}.`,
        shareText: `Aconteceu na minha carreira: ${top?.text ?? team.name} Seed ${code}`, hashtags: tags,
      };
    }
  }
}

// ───────────────────────── Saves ─────────────────────────

const INDEX_KEY = 'rtm2:slots';
const slotKey = (slotId: string): string => `rtm2:slot:${slotId}`;

export interface SaveOptions {
  label?: string;
  tier?: ProTierState;
  storage?: StorageLike;
}

export interface SaveResult {
  ok: boolean;
  message: string;
}

export function listSaveSlots(storage?: StorageLike): SaveSlotMeta[] {
  try {
    const parsed: unknown = JSON.parse(resolveStorage(storage).getItem(INDEX_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as SaveSlotMeta[]).filter((m) => typeof m?.slotId === 'string') : [];
  } catch {
    return [];
  }
}

/** Salva no slot. Slot existente é sobrescrito; slot novo respeita o limite do plano. */
export function saveCareerToSlot(slotId: string, state: CareerState, options: SaveOptions = {}): SaveResult {
  const storage = resolveStorage(options.storage);
  const slots = listSaveSlots(storage);
  const limit = featuresFor(options.tier ?? FREE_TIER).maxSaveSlots;
  if (!slots.some((s) => s.slotId === slotId) && slots.length >= limit) {
    return { ok: false, message: `Seu plano guarda ${limit} carreiras. Apague uma ou libere mais espaço com o Pro Manager.` };
  }
  const team = userTeam(state);
  const meta: SaveSlotMeta = {
    slotId, label: options.label ?? `${team.name} · ${state.season}`, scenarioId: state.scenarioId, managerName: state.managerName,
    teamName: team.name, teamTag: team.tag, season: state.season, week: state.week, worldRank: team.worldRank, savedAt: new Date().toISOString(),
  };
  try {
    storage.setItem(slotKey(slotId), JSON.stringify(state));
    storage.setItem(INDEX_KEY, JSON.stringify([meta, ...slots.filter((s) => s.slotId !== slotId)]));
    return { ok: true, message: 'Carreira salva.' };
  } catch {
    return { ok: false, message: 'O navegador está sem espaço para salvar. Apague uma carreira antiga.' };
  }
}

/** Devolve null para slot vazio, corrompido ou de uma versão que esta engine não entende. */
export function loadCareerFromSlot(slotId: string, storage?: StorageLike): CareerState | null {
  try {
    const parsed = JSON.parse(resolveStorage(storage).getItem(slotKey(slotId)) ?? 'null') as CareerState | null;
    return parsed?.version === 2 && parsed.teams?.[parsed.userTeamId] ? parsed : null;
  } catch {
    return null;
  }
}

export function deleteSaveSlot(slotId: string, storage?: StorageLike): void {
  const target = resolveStorage(storage);
  target.removeItem(slotKey(slotId));
  target.setItem(INDEX_KEY, JSON.stringify(listSaveSlots(target).filter((s) => s.slotId !== slotId)));
}
