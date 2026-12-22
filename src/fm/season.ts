/**
 * Estrutura da temporada: calendário de 18 semanas, formação dos torneios, partidas da IA e
 * o que cada fase rende ao usuário. Todas as funções alteram o rascunho recebido.
 *
 * Regra de design: perder nunca trava a carreira. Quem falha em uma fase cai na chave
 * alternativa (Série B da liga ou Challenger Cup) e segue jogando.
 */
import {
  SEASON_WEEKS, bookMoney, bumpPlayer, bumpTeam, newId, quickSeries, refreshRanking, teamStrength, userRoster, userTeam, vrsSwing,
} from './dynamics';
import { pushPost } from './feed';
import type { Rng } from './rng';
import {
  closeRound, createRoundRobin, createSingleElim, createSwiss, currentFixtures, entryOf, recordFixture, standings,
} from './tournament';
import type { TournamentSetup } from './tournament';
import type { CalendarEvent, CareerState, FMTeam, Region, SeasonGoal, StageId, StageOutcome, TournamentState } from './types';

/** Onde se busca adversário quando a região não tem times suficientes. */
const NEIGHBOURS: Record<Region, Region[]> = {
  SA: ['NA', 'EU'], NA: ['SA', 'EU'], EU: ['CIS'], CIS: ['EU'], ASIA: ['CIS', 'EU'],
};

const STAKES: Record<StageId, number> = {
  open_qualifier: 0.6, regional_league: 0.9, bootcamp: 0, rmr: 1.2, major_prep: 0,
  major_swiss: 1.6, major_playoffs: 2, challenger_cup: 0.7,
};

export const STAGE_LABELS: Record<StageId, string> = {
  open_qualifier: 'Open Qualifier', regional_league: 'Liga Regional', bootcamp: 'Bootcamp', rmr: 'RMR',
  major_prep: 'Semana de mídia do Major', major_swiss: 'Major · Fase Suíça', major_playoffs: 'Major · Playoffs',
  challenger_cup: 'Challenger Cup',
};

const GOAL_ORDER: SeasonGoal[] = ['regional_league', 'rmr', 'major', 'major_playoffs', 'major_title'];
export const GOAL_LABELS: Record<SeasonGoal, string> = {
  regional_league: 'Chegar à Série A da Liga Regional', rmr: 'Classificar para o RMR', major: 'Classificar para o Major',
  major_playoffs: 'Chegar aos playoffs do Major', major_title: 'Ganhar o Major',
};

export function buildCalendar(region: Region): CalendarEvent[] {
  const event = (week: number, stage: StageId, title: string, description: string, rounds: number[] = [], isLan = false, where: Region = region): CalendarEvent =>
    ({ week, stage, title, description, rounds, isLan, region: where, status: week === 1 ? 'current' : 'upcoming' });
  return [
    event(1, 'open_qualifier', 'Open Qualifier · Rodada 1', 'Oito times, duas vitórias classificam. Online e sem perdão.', [1]),
    event(2, 'open_qualifier', 'Open Qualifier · Rodada 2', 'Quem está 1-0 joga pela vaga. Quem está 0-1 joga pela vida.', [2]),
    event(3, 'open_qualifier', 'Open Qualifier · Rodada decisiva', 'MD3 para quem ficou 1-1.', [3]),
    ...[1, 2, 3, 4, 5].map((round) =>
      event(round + 3, 'regional_league', `Liga Regional · Rodada ${round}`, 'Pontos corridos em MD3. A tabela não mente.', [round])),
    event(9, 'bootcamp', 'Janela de bootcamp', 'Uma semana sem jogos oficiais. Casa ou Europa?'),
    event(10, 'rmr', 'RMR · Rodada 1', 'LAN. Oito times, quatro vagas no Major.', [1], true),
    event(11, 'rmr', 'RMR · Rodada 2', 'A segunda rodada separa candidato de turista.', [2], true),
    event(12, 'rmr', 'RMR · Rodada decisiva', 'Uma MD3 vale o ano inteiro.', [3], true),
    event(13, 'major_prep', 'Semana de mídia', 'Fotos, entrevistas e os últimos treinos antes do palco.', [], false, 'EU'),
    event(14, 'major_swiss', 'Major · Rodadas 1 e 2', 'Dezesseis times. Três vitórias avançam, três derrotas mandam para casa.', [1, 2], true, 'EU'),
    event(15, 'major_swiss', 'Major · Rodadas 3 e 4', 'O meio da tabela vira guerra.', [3, 4], true, 'EU'),
    event(16, 'major_swiss', 'Major · Rodada 5', 'Os últimos três ingressos para a arena.', [5], true, 'EU'),
    event(17, 'major_playoffs', 'Major · Quartas e semifinais', 'Arena lotada. MD3 nas quartas, MD3 na semi.', [1, 2], true, 'EU'),
    event(18, 'major_playoffs', 'Major · Grande final', 'MD5. Um troféu. Um nome na história.', [3], true, 'EU'),
  ];
}

// ───────────── Campo de cada torneio ─────────────

const byRank = (a: FMTeam, b: FMTeam): number => a.worldRank - b.worldRank;

/** Times da região (e vizinhas, se faltar) em ordem de ranking, sem o usuário. */
function regionalPool(state: CareerState, minimum: number): FMTeam[] {
  const region = userTeam(state).region;
  const rivals = Object.values(state.teams).filter((t) => t.id !== state.userTeamId);
  const pool = rivals.filter((t) => t.region === region).sort(byRank);
  for (const neighbour of NEIGHBOURS[region]) {
    if (pool.length >= minimum) break;
    pool.push(...rivals.filter((t) => t.region === neighbour).sort(byRank).slice(-(minimum - pool.length)));
  }
  if (pool.length < minimum) {
    pool.push(...rivals.filter((t) => !pool.includes(t)).sort(byRank).slice(0, minimum - pool.length));
  }
  return pool.sort(byRank);
}

const seeded = (state: CareerState, ids: string[]): string[] =>
  [...ids].sort((a, b) => state.teams[a].worldRank - state.teams[b].worldRank);

function setup(state: CareerState, stage: StageId, name: string, teamIds: string[], prizePool: number, isLan: boolean): TournamentSetup {
  return { id: newId(state, 'trn'), name, stage, teamIds: seeded(state, teamIds), prizePool, isLan, userTeamId: state.userTeamId };
}

function challengerCup(state: CareerState, rng: Rng): TournamentState {
  const busy = new Set(state.worldMajor?.entries.map((e) => e.teamId) ?? []);
  const pool = regionalPool(state, 14).filter((t) => !busy.has(t.id));
  const field = rng.shuffle(pool.slice(-12)).slice(0, 7).map((t) => t.id);
  return createSingleElim(setup(state, 'challenger_cup', 'Challenger Cup', [state.userTeamId, ...field], 60_000, false));
}

function rmrField(state: CareerState, rng: Rng, includeUser: boolean): string[] {
  const pool = regionalPool(state, 10).slice(0, 10).map((t) => t.id);
  return includeUser ? [state.userTeamId, ...rng.shuffle(pool).slice(0, 7)] : pool.slice(0, 8);
}

/** Vagas do Major: classificados do RMR do usuário e os melhores do ranking no resto do mundo. */
function majorField(state: CareerState, rmr: TournamentState | null): string[] {
  const qualified = rmr?.entries.filter((e) => e.status === 'advanced').map((e) => e.teamId) ?? [];
  const eliminated = new Set(rmr?.entries.filter((e) => e.status === 'eliminated').map((e) => e.teamId) ?? []);
  const blocked = (id: string): boolean => qualified.includes(id) || eliminated.has(id) || id === state.userTeamId;
  return [...qualified, ...state.rankingIds.filter((id) => !blocked(id))].slice(0, 16);
}

// ───────────── Partidas da IA e pontos VRS ─────────────

export function applyVrs(state: CareerState, winnerId: string, loserId: string, stakes: number): void {
  const winner = state.teams[winnerId];
  const loser = state.teams[loserId];
  const swing = vrsSwing(winner.vrsPoints, loser.vrsPoints, stakes);
  winner.vrsPoints += swing;
  loser.vrsPoints = Math.max(20, loser.vrsPoints - Math.round(swing * 0.8));
}

function playAiRound(state: CareerState, t: TournamentState, rng: Rng): void {
  for (const match of currentFixtures(t)) {
    if (match.winnerId !== null || match.isUserMatch) continue;
    const [a, b] = match.teamIds;
    const result = quickSeries(
      teamStrength(state.teams[a], state.players), teamStrength(state.teams[b], state.players), match.bestOf, rng,
    );
    recordFixture(t, match.id, result.winner, result.mapScore);
    applyVrs(state, match.teamIds[result.winner], match.teamIds[1 - result.winner], STAKES[t.stage]);
  }
  closeRound(t, state.userTeamId, rng);
}

function playOut(state: CareerState, t: TournamentState, rng: Rng): void {
  while (!t.finished) playAiRound(state, t, rng);
}

/** Circuito paralelo: o resto do mundo também joga e o ranking respira. */
export function playWorldWeek(state: CareerState, rng: Rng): void {
  const busy = new Set([...(state.tournament?.entries ?? []), ...(state.worldMajor?.entries ?? [])].map((e) => e.teamId));
  const idle = state.rankingIds.filter((id) => !busy.has(id) && id !== state.userTeamId);
  for (let i = 0; i + 1 < idle.length; i += 2) {
    if (!rng.chance(0.45)) continue;
    // Vizinhos de ranking se enfrentam, como em qualquer circuito online.
    const [a, b] = [idle[i], idle[i + 1]];
    const result = quickSeries(teamStrength(state.teams[a], state.players), teamStrength(state.teams[b], state.players), 3, rng);
    applyVrs(state, [a, b][result.winner], [a, b][1 - result.winner], 0.5);
  }
}

// ───────────── Ciclo das fases ─────────────

function openStage(state: CareerState, stage: StageId, rng: Rng): void {
  const user = state.userTeamId;
  const outcomes = state.stageOutcomes;
  switch (stage) {
    case 'open_qualifier': {
      const rivals = rng.shuffle(regionalPool(state, 9).slice(-9)).slice(0, 7).map((t) => t.id);
      state.tournament = createSwiss(setup(state, stage, 'Open Qualifier', [user, ...rivals], 15_000, false), 2);
      break;
    }
    case 'regional_league': {
      const topFlight = outcomes.open_qualifier === 'advanced';
      const pool = regionalPool(state, 12);
      const rivals = rng.shuffle(topFlight ? pool.slice(0, 9) : pool.slice(-9)).slice(0, 5).map((t) => t.id);
      const name = topFlight ? 'Liga Regional · Série A' : 'Liga Regional · Série B';
      // Série A leva quatro ao RMR. Pela Série B passam só dois: o caminho longo existe, mas cobra caro.
      state.tournament = createRoundRobin(setup(state, stage, name, [user, ...rivals], topFlight ? 80_000 : 25_000, false), topFlight ? 4 : 2, 3);
      break;
    }
    case 'rmr': {
      if (outcomes.regional_league === 'advanced') {
        state.tournament = createSwiss(setup(state, stage, 'RMR', rmrField(state, rng, true), 150_000, true), 2);
      } else {
        outcomes.rmr = 'skipped';
        state.tournament = challengerCup(state, rng);
        outcomes.challenger_cup = 'pending';
      }
      break;
    }
    case 'major_swiss': {
      let rmr = state.tournament?.stage === 'rmr' ? state.tournament : null;
      if (rmr === null) {
        rmr = createSwiss(setup(state, 'rmr', 'RMR', rmrField(state, rng, false), 0, true), 2);
        playOut(state, rmr, rng);
      }
      const major = createSwiss(setup(state, stage, `Major ${state.season}`, majorField(state, rmr), 1_250_000, true), 3);
      if (entryOf(major, user)) {
        state.tournament = major;
      } else {
        outcomes.major_swiss = 'skipped';
        outcomes.major_playoffs = 'skipped';
        state.worldMajor = major;
        state.tournament = null;
      }
      break;
    }
    case 'major_playoffs': {
      const swiss = state.worldMajor ?? state.tournament;
      if (!swiss) return;
      const field = standings(swiss).filter((e) => e.status === 'advanced').map((e) => e.teamId);
      const playoffs = createSingleElim({ ...setup(state, stage, `Major ${state.season} · Playoffs`, field, 1_250_000, true), teamIds: field });
      if (field.includes(user)) {
        state.tournament = playoffs;
      } else {
        if (outcomes.major_playoffs === undefined) outcomes.major_playoffs = 'skipped';
        state.worldMajor = playoffs;
      }
      break;
    }
    default:
      break;
  }
  if (outcomes[stage] === undefined) outcomes[stage] = 'pending';
}

/** Semanas da Challenger Cup de consolação durante o Major: 15, 16 e 17. */
function consolationRounds(state: CareerState): number[] {
  if (state.tournament?.stage !== 'challenger_cup') return [];
  if (state.stageOutcomes.major_swiss === 'skipped') return [state.week - 14];
  return [state.week - 9];
}

/** Abre a semana atual: marca o calendário, inicia a fase se for nova e prepara a próxima partida. */
export function openWeek(state: CareerState, rng: Rng): void {
  const event = state.calendar[state.week - 1];
  const previous = state.calendar[state.week - 2];
  for (const item of state.calendar) {
    if (item.week === state.week) item.status = 'current';
    else if (item.week < state.week && item.status === 'current') {
      item.status = state.stageOutcomes[item.stage] === 'skipped' ? 'missed' : 'done';
    }
  }
  if (!previous || previous.stage !== event.stage) openStage(state, event.stage, rng);
  if (state.week === 15 && state.stageOutcomes.major_swiss === 'skipped') {
    state.tournament = challengerCup(state, rng);
    state.stageOutcomes.challenger_cup = 'pending';
  }
  primeFixture(state, rng);
}

/** Avança as partidas da IA até chegar em uma do usuário ou acabar o que há para jogar na semana. */
export function primeFixture(state: CareerState, rng: Rng): void {
  state.pendingFixture = null;
  const event = state.calendar[state.week - 1];

  const major = state.worldMajor;
  if (major && major.stage === event.stage) {
    while (!major.finished && event.rounds.includes(major.round)) playAiRound(state, major, rng);
    if (major.finished && major.stage === 'major_playoffs') crownMajor(state, major);
  }

  const t = state.tournament;
  if (!t) return;
  const rounds = t.stage === 'challenger_cup' ? consolationRounds(state) : t.stage === event.stage ? event.rounds : [];
  while (!t.finished && rounds.includes(t.round)) {
    const own = currentFixtures(t).find((f) => f.isUserMatch && f.winnerId === null);
    if (own) {
      state.pendingFixture = own;
      return;
    }
    playAiRound(state, t, rng);
    settleUserStage(state, t, rng);
  }
  if (t.finished && t.stage === 'major_playoffs') crownMajor(state, t);
}

/** Registra o resultado do usuário, fecha a rodada e prepara a próxima partida da semana. */
export function recordUserResult(state: CareerState, winner: 0 | 1, mapScore: [number, number], rng: Rng): void {
  const t = state.tournament;
  const own = state.pendingFixture;
  if (!t || !own) return;
  recordFixture(t, own.id, winner, mapScore);
  applyVrs(state, own.teamIds[winner], own.teamIds[1 - winner], STAKES[t.stage]);
  playAiRound(state, t, rng);
  settleUserStage(state, t, rng);
  primeFixture(state, rng);
}

function crownMajor(state: CareerState, t: TournamentState): void {
  if (state.majorChampionId !== null || t.championId === null) return;
  state.majorChampionId = t.championId;
  const champion = state.teams[t.championId];
  champion.trophies.push({ id: newId(state, 'tro'), name: `Major ${state.season}`, season: state.season, tier: 'major' });
  pushPost(state, {
    outlet: 'HLTV', sentiment: 'positive', weight: 5,
    text: `${champion.name} é campeão do Major ${state.season}! O troféu mais pesado do CS tem novo dono.`,
  });
}

interface StageReward {
  prize: number;
  board: number;
  hype: number;
  morale: number;
}

const REWARDS: Partial<Record<StageId, Partial<Record<StageOutcome, StageReward>>>> = {
  open_qualifier: {
    advanced: { prize: 5_000, board: 5, hype: 4, morale: 6 }, eliminated: { prize: 0, board: -8, hype: -4, morale: -6 },
  },
  regional_league: {
    advanced: { prize: 18_000, board: 7, hype: 6, morale: 6 }, champion: { prize: 40_000, board: 12, hype: 12, morale: 10 },
    eliminated: { prize: 4_000, board: -9, hype: -5, morale: -7 },
  },
  rmr: { advanced: { prize: 25_000, board: 14, hype: 14, morale: 12 }, eliminated: { prize: 8_000, board: -10, hype: -5, morale: -9 } },
  major_swiss: {
    advanced: { prize: 45_000, board: 12, hype: 14, morale: 10 }, eliminated: { prize: 15_000, board: -4, hype: 2, morale: -6 },
  },
  major_playoffs: {
    champion: { prize: 500_000, board: 40, hype: 40, morale: 30 }, eliminated: { prize: 80_000, board: 6, hype: 8, morale: -2 },
  },
  challenger_cup: {
    champion: { prize: 30_000, board: 8, hype: 6, morale: 10 }, eliminated: { prize: 3_000, board: -2, hype: 0, morale: -2 },
  },
};

/** Assim que o destino do usuário na fase está decidido, paga prêmio e ajusta diretoria, torcida e moral. */
function settleUserStage(state: CareerState, t: TournamentState, rng: Rng): void {
  const entry = entryOf(t, state.userTeamId);
  if (!entry || entry.status === 'alive' || state.stageOutcomes[t.stage] !== 'pending') return;
  const wonTitle = t.championId === state.userTeamId && t.format !== 'swiss';
  const outcome: StageOutcome = wonTitle ? 'champion' : entry.status === 'advanced' ? 'advanced' : 'eliminated';
  // O campeão da liga também avança: guardamos 'advanced' para o resto do calendário e premiamos como título.
  state.stageOutcomes[t.stage] = outcome === 'champion' && t.stage === 'regional_league' ? 'advanced' : outcome;
  const reward = REWARDS[t.stage]?.[outcome];
  if (!reward) return;

  const team = userTeam(state);
  const secondDivision = t.name.endsWith('Série B');
  bookMoney(state, `Premiação: ${t.name}`, secondDivision ? reward.prize * 0.4 : reward.prize);
  bumpTeam(team, 'boardConfidence', reward.board);
  bumpTeam(team, 'fanHype', reward.hype);
  for (const player of userRoster(state)) bumpPlayer(player, 'morale', reward.morale);

  if (outcome === 'champion') {
    if (t.stage !== 'major_playoffs') {
      const tier = t.stage === 'regional_league' ? 'league' : 'minor';
      team.trophies.push({ id: newId(state, 'tro'), name: `${t.name} ${state.season}`, season: state.season, tier });
    } else {
      const bonuses = userRoster(state).reduce((sum, p) => sum + p.contract.majorBonus, 0);
      bookMoney(state, 'Bônus de contrato pelo Major', -bonuses);
    }
  }
  if (outcome !== 'champion' || t.stage !== 'major_playoffs') {
    const text = outcome === 'eliminated'
      ? rng.pick([`${team.name} está fora: campanha encerrada em ${STAGE_LABELS[t.stage]}.`, `Fim da linha para ${team.name} em ${STAGE_LABELS[t.stage]}. E agora?`])
      : rng.pick([`${team.name} passa por ${STAGE_LABELS[t.stage]} e segue vivo na estrada para o Major.`, `Classificado! ${team.name} resolve em ${STAGE_LABELS[t.stage]}.`]);
    pushPost(state, { outlet: 'HLTV', sentiment: outcome === 'eliminated' ? 'negative' : 'positive', weight: 3, text });
  }
}

// ───────────── Balanço da temporada ─────────────

/** Fase mais alta alcançada, na escala dos objetivos da diretoria. null = nem a Série A. */
export function goalReached(state: CareerState): SeasonGoal | null {
  const o = state.stageOutcomes;
  if (o.major_playoffs === 'champion') return 'major_title';
  if (o.major_swiss === 'advanced') return 'major_playoffs';
  if (o.rmr === 'advanced') return 'major';
  if (o.regional_league === 'advanced') return 'rmr';
  if (o.open_qualifier === 'advanced') return 'regional_league';
  return null;
}

export function meetsGoal(state: CareerState, goal: SeasonGoal): boolean {
  const reached = goalReached(state);
  return reached !== null && GOAL_ORDER.indexOf(reached) >= GOAL_ORDER.indexOf(goal);
}

export function finishLabel(state: CareerState): string {
  const o = state.stageOutcomes;
  if (o.major_playoffs === 'champion') return 'Campeão do Major';
  if (o.major_playoffs === 'eliminated') return 'Playoffs do Major';
  if (o.major_swiss === 'eliminated') return 'Fase suíça do Major';
  if (o.rmr === 'eliminated') return 'Parou no RMR';
  if (o.challenger_cup === 'champion') return 'Campeão da Challenger Cup';
  if (o.regional_league === 'eliminated') return 'Parou na Liga Regional';
  return 'Em andamento';
}

/** Zera o que é da temporada e abre a semana 1. */
export function startSeason(state: CareerState, rng: Rng): void {
  state.week = 1;
  state.status = 'active';
  state.calendar = buildCalendar(userTeam(state).region);
  state.stageOutcomes = {};
  state.tournament = null;
  state.worldMajor = null;
  state.majorChampionId = null;
  state.lastBootcampWeek = null;
  refreshRanking(state);
  openWeek(state, rng);
}

export { SEASON_WEEKS };
