/**
 * Motor de partida ao vivo.
 *
 * Cada round é decidido por duelos entre jogadores posicionados no mapa. Placar, economia,
 * estatísticas e radar saem dos MESMOS duelos, então o que a UI anima é exatamente o que
 * aconteceu. Um `LiveMatchState` nunca é mutado: cada chamada devolve uma nova partida.
 */
import { MAP_LABELS, MAP_POOL } from '../types';
import { average, clamp, round1 } from './dynamics';
import { MAP_GEOMETRY, distance, pointAlong, shortestPath } from './mapGeometry';
import { createRng, hashSeed } from './rng';
import type { Rng } from './rng';
import type {
  BestOf, BuyType, FMPlayer, KillEvent, LiveMatchState, LivePlayerState, LiveScoreboardRow, LiveTeamState, MapGeometry,
  MapId, MapSummary, MatchResult, MatchSquad, RadarFrame, RadarUtility, RoundEndReason, RoundLog, RoundPhase, Side, SiteId,
  TacticalPlan, TeamSlot, TimeoutCallType, TimeoutEffect, TimeoutResult, VetoState, VetoStep, WeaponId,
} from './types';

export { MAP_GEOMETRY } from './mapGeometry';

export const FRAMES_PER_ROUND = 8;
export const TIMEOUTS_PER_MAP = 2;
export const TIMEOUT_DURATION = 3;
const REGULATION_HALF = 12;
const LOSS_BONUS = [1400, 1900, 2400, 2900, 3400] as const;
const MAX_MONEY = 16_000;
/** Quanto maior, menos a diferença técnica decide um duelo isolado. */
const DUEL_SCALE = 40;

const otherSlot = (slot: TeamSlot): TeamSlot => (slot === 0 ? 1 : 0);
const otherSide = (side: Side): Side => (side === 'CT' ? 'T' : 'CT');

export const DEFAULT_PLAN: TacticalPlan = {
  name: 'Padrão da casa', pace: 'default', siteFocus: 'balanced', ctSetup: 'default',
  utilityUsage: 60, antiStratTargetId: null, ecoPolicy: 'balanced',
};

/** Identidade tática dos times da IA: estável por organização, para o jogador poder estudar o rival. */
export function planForTeam(teamId: string, opponent: readonly FMPlayer[]): TacticalPlan {
  const rng = createRng(hashSeed('plan', teamId));
  const star = [...opponent].sort((a, b) => b.ovr - a.ovr)[0];
  return {
    name: 'Livro do adversário',
    pace: rng.pick(['explosive', 'default', 'default', 'slow'] as const),
    siteFocus: rng.pick(['A', 'B', 'mid', 'balanced', 'balanced'] as const),
    ctSetup: rng.pick(['default', 'default', 'aggressive', 'stack_a', 'stack_b', 'retake'] as const),
    utilityUsage: rng.int(45, 80),
    antiStratTargetId: star && rng.chance(0.4) ? star.id : null,
    ecoPolicy: rng.pick(['disciplined', 'balanced', 'balanced', 'gambler'] as const),
  };
}

// ───────────────────────── Veto ─────────────────────────

const VETO_ORDER: Record<BestOf, [TeamSlot | null, VetoStep['action']][]> = {
  1: [[0, 'ban'], [1, 'ban'], [0, 'ban'], [1, 'ban'], [0, 'ban'], [1, 'ban'], [null, 'decider']],
  3: [[0, 'ban'], [1, 'ban'], [0, 'pick'], [1, 'pick'], [0, 'ban'], [1, 'ban'], [null, 'decider']],
  5: [[0, 'ban'], [1, 'ban'], [0, 'pick'], [1, 'pick'], [0, 'pick'], [1, 'pick'], [null, 'decider']],
};

/** O slot 0 começa o veto. Passe os ids invertidos para o adversário começar. */
export function createVeto(bestOf: BestOf, teamIds: [string, string]): VetoState {
  return {
    bestOf, teamIds, current: 0, remaining: [...MAP_POOL], maps: [], done: false,
    steps: VETO_ORDER[bestOf].map(([slot, action]) => ({ slot, action, map: null })),
  };
}

/** Aplica o ban ou pick do passo atual. O decider é resolvido sozinho. Mapa inválido devolve o mesmo veto. */
export function applyVetoStep(veto: VetoState, map: MapId): VetoState {
  if (veto.done || !veto.remaining.includes(map)) return veto;
  const steps = veto.steps.map((step) => ({ ...step }));
  const maps = [...veto.maps];
  let remaining = veto.remaining.filter((m) => m !== map);
  let current = veto.current;
  steps[current].map = map;
  if (steps[current].action === 'pick') maps.push({ map, pickedBy: steps[current].slot });
  current++;
  if (steps[current]?.action === 'decider') {
    steps[current].map = remaining[0];
    maps.push({ map: remaining[0], pickedBy: null });
    remaining = [];
    current++;
  }
  return { ...veto, steps, maps, remaining, current, done: current >= steps.length };
}

/** Melhor escolha para quem está na vez: bane onde a desvantagem é maior, escolhe onde a vantagem é maior. */
export function suggestVetoMap(veto: VetoState, squads: [MatchSquad, MatchSquad]): MapId | null {
  const step = veto.steps[veto.current];
  if (veto.done || !step || step.slot === null) return null;
  const own = squads[step.slot].team.mapMastery;
  const rival = squads[otherSlot(step.slot)].team.mapMastery;
  const ranked = [...veto.remaining].sort((a, b) => own[b] - rival[b] - (own[a] - rival[a]));
  return step.action === 'pick' ? ranked[0] : ranked[ranked.length - 1];
}

/** Completa os passos que faltam. Com `onlySlot`, joga só pelo time indicado e devolve a vez ao outro. */
export function autoCompleteVeto(veto: VetoState, squads: [MatchSquad, MatchSquad], onlySlot?: TeamSlot): VetoState {
  let next = veto;
  while (!next.done && (onlySlot === undefined || next.steps[next.current].slot === onlySlot)) {
    const map = suggestVetoMap(next, squads);
    if (map === null) break;
    next = applyVetoStep(next, map);
  }
  return next;
}

// ───────────────────────── Economia ─────────────────────────

const WEAPONS: Record<WeaponId, { price: number; power: number; reward: number }> = {
  glock: { price: 0, power: 0, reward: 300 },
  usp: { price: 0, power: 2, reward: 300 },
  p250: { price: 300, power: 5, reward: 300 },
  deagle: { price: 700, power: 10, reward: 300 },
  mac10: { price: 1050, power: 13, reward: 600 },
  mp9: { price: 1250, power: 14, reward: 600 },
  galil: { price: 1800, power: 21, reward: 300 },
  famas: { price: 1950, power: 21, reward: 300 },
  ak47: { price: 2700, power: 28, reward: 300 },
  m4a1s: { price: 2900, power: 27, reward: 300 },
  awp: { price: 4750, power: 30, reward: 100 },
};
const ARMOR_PRICE = 1000;
const ARMOR_POWER = 7;

const sidearm = (side: Side): WeaponId => (side === 'T' ? 'glock' : 'usp');
const rifle = (side: Side): WeaponId => (side === 'T' ? 'ak47' : 'm4a1s');
const cheapRifle = (side: Side): WeaponId => (side === 'T' ? 'galil' : 'famas');
const smg = (side: Side): WeaponId => (side === 'T' ? 'mac10' : 'mp9');
const isPrimary = (weapon: WeaponId): boolean => WEAPONS[weapon].price >= 1050;

/** Lado do slot 0. Troca a cada metade; entre o tempo normal e a prorrogação (e entre OTs) não há troca. */
export function sideForRound(startSide: Side, round: number): Side {
  if (round <= REGULATION_HALF) return startSide;
  if (round <= REGULATION_HALF * 2) return otherSide(startSide);
  const index = round - REGULATION_HALF * 2 - 1;
  const overtime = Math.floor(index / 6);
  const secondHalf = index % 6 >= 3;
  return (overtime % 2 === 0) !== secondHalf ? otherSide(startSide) : startSide;
}

/** Rounds necessários para fechar o mapa: 13 no tempo normal; 16, 19, 22... nas prorrogações. */
export const roundsToWin = (overtimes: number): number => (overtimes === 0 ? 13 : 13 + overtimes * 3);

const isPistolRound = (round: number): boolean => round === 1 || round === REGULATION_HALF + 1;
const isLastRoundOfHalf = (round: number): boolean =>
  round <= 24 ? round % REGULATION_HALF === 0 : (round - 24) % 3 === 0;

function decideBuy(team: LiveTeamState, slot: TeamSlot, match: LiveMatchState, round: number): BuyType {
  if (isPistolRound(round)) return 'pistol';
  const wealth = average(team.players.map((p) => p.money + (isPrimary(p.weapon) ? WEAPONS[p.weapon].price : 0)));
  if (wealth >= 3900) return 'full';
  if (match.effects.some((e) => e.slot === slot && e.type === 'force_gamble')) return 'force';
  const facingMatchPoint = match.score[otherSlot(slot)] === roundsToWin(match.overtimes) - 1;
  if (facingMatchPoint || isLastRoundOfHalf(round)) return 'force';
  const threshold = team.plan.ecoPolicy === 'gambler' ? 1700 : team.plan.ecoPolicy === 'balanced' ? 2700 : 3500;
  return wealth >= threshold ? 'force' : 'eco';
}

/** Compra individual, com drop do companheiro mais rico em round de full buy. */
function buyFor(team: LiveTeamState, side: Side, buy: BuyType): LivePlayerState[] {
  const awper = [...team.squad].sort((a, b) => b.awp + (b.role === 'AWP' ? 20 : 0) - a.awp - (a.role === 'AWP' ? 20 : 0))[0].id;
  const players = team.players.map((p) => ({ ...p }));
  const purchase = (p: LivePlayerState, weapon: WeaponId, budget: number): boolean => {
    if (WEAPONS[weapon].price > budget || WEAPONS[weapon].power <= WEAPONS[p.weapon].power) return false;
    p.money -= WEAPONS[weapon].price;
    p.weapon = weapon;
    return true;
  };
  for (const p of players) {
    if (buy === 'pistol') {
      p.armor = p.money >= 650;
      if (p.armor) p.money -= 650;
      continue;
    }
    if (buy === 'eco') {
      if (p.money >= 2300) purchase(p, 'p250', p.money);
      continue;
    }
    const wantsArmor = !p.armor && p.money >= ARMOR_PRICE + 300;
    const budget = p.money - (wantsArmor ? ARMOR_PRICE : 0);
    if (!isPrimary(p.weapon) || (p.playerId === awper && p.weapon !== 'awp')) {
      if (!(p.playerId === awper && buy === 'full' && purchase(p, 'awp', budget)) && !isPrimary(p.weapon)) {
        if (!purchase(p, rifle(side), budget) && !purchase(p, cheapRifle(side), budget) && !purchase(p, smg(side), budget)) {
          purchase(p, 'deagle', budget);
        }
      }
    }
    if (wantsArmor && p.money >= ARMOR_PRICE) {
      p.armor = true;
      p.money -= ARMOR_PRICE;
    }
  }
  if (buy === 'full') {
    for (const p of players.filter((candidate) => !isPrimary(candidate.weapon))) {
      const donor = [...players].sort((a, b) => b.money - a.money)[0];
      if (donor.money < WEAPONS[rifle(side)].price) break;
      donor.money -= WEAPONS[rifle(side)].price;
      p.weapon = rifle(side);
    }
  }
  return players;
}

const equipmentValue = (players: readonly LivePlayerState[]): number =>
  players.reduce((sum, p) => sum + WEAPONS[p.weapon].price + (p.armor ? ARMOR_PRICE : 0), 0);

// ───────────────────────── Estatística ─────────────────────────

/**
 * Aproximação do Rating 2.1 a partir da regressão pública do 2.0 (a fórmula da HLTV é fechada).
 * O termo constante foi recalibrado para a média da simulação ficar em 1.00.
 */
export function rating21(row: Pick<LiveScoreboardRow, 'rounds' | 'kills' | 'deaths' | 'assists' | 'damage' | 'kastRounds'>): number {
  if (row.rounds === 0) return 0;
  const kpr = row.kills / row.rounds;
  const apr = row.assists / row.rounds;
  const impact = 2.13 * kpr + 0.42 * apr - 0.41;
  const rating =
    0.0073 * ((row.kastRounds / row.rounds) * 100) + 0.3591 * kpr - 0.5329 * (row.deaths / row.rounds) +
    0.2372 * impact + 0.0032 * (row.damage / row.rounds) + 0.045;
  return Math.max(0, Math.round(rating * 100) / 100);
}

/** (rascunho) */
function refreshRow(row: LiveScoreboardRow): void {
  row.adr = row.rounds ? round1(row.damage / row.rounds) : 0;
  row.kast = row.rounds ? round1((row.kastRounds / row.rounds) * 100) : 0;
  row.hsPct = row.kills ? round1((row.headshots / row.kills) * 100) : 0;
  row.rating = rating21(row);
}

function newRow(p: FMPlayer, slot: TeamSlot): LiveScoreboardRow {
  return {
    playerId: p.id, nick: p.nick, photoUrl: p.photoUrl, country: p.country, role: p.role, slot,
    rounds: 0, kills: 0, deaths: 0, assists: 0, headshots: 0, damage: 0, kastRounds: 0,
    openingKills: 0, openingDeaths: 0, clutches: 0, multiKills: 0, adr: 0, kast: 0, hsPct: 0, rating: 0,
  };
}

/** Melhor da partida: o maior rating do lado vencedor, a não ser que um perdedor tenha carregado (0,25 acima). */
export function pickMvp(rows: readonly LiveScoreboardRow[], winner: TeamSlot): string {
  const score = (row: LiveScoreboardRow): number => row.rating + (row.slot === winner ? 0.25 : 0) + row.clutches * 0.01;
  return [...rows].sort((a, b) => score(b) - score(a) || b.kills - a.kills)[0].playerId;
}

// ───────────────────────── Criação ─────────────────────────

const freshPlayer = (id: string, side: Side, tilt: number, cash: number): LivePlayerState => ({
  playerId: id, money: cash, weapon: sidearm(side), armor: false, tilt,
});

function createTeam(squad: MatchSquad, mapId: MapId, plan: TacticalPlan, side: Side): LiveTeamState {
  if (squad.players.length !== 5) throw new Error(`${squad.team.name} precisa de 5 titulares, tem ${squad.players.length}.`);
  return {
    teamId: squad.team.id, name: squad.team.name, tag: squad.team.tag, logoUrl: squad.team.logoUrl, coachName: squad.team.coachName,
    squad: squad.players, chemistry: squad.team.chemistry, mapMastery: squad.team.mapMastery[mapId], plan,
    // Quem entra com moral baixa já começa o mapa mais perto do tilt.
    players: squad.players.map((p) => freshPlayer(p.id, side, clamp(30 - p.morale * 0.3), 800)),
    lossCount: 1, timeoutsLeft: TIMEOUTS_PER_MAP, losingStreak: 0, siteHistory: { A: 0, B: 0 },
  };
}

export function createLiveMatch(
  userTeam: MatchSquad, oppTeam: MatchSquad, mapId: MapId, plan: TacticalPlan, rng: Rng, isLan = false,
  oppPlan: TacticalPlan = planForTeam(oppTeam.team.id, userTeam.players),
): LiveMatchState {
  const rngState = Math.floor(rng.next() * 0x100000000);
  const startSide: Side = rng.chance(0.5) ? 'CT' : 'T';
  return {
    id: `${userTeam.team.id}-${oppTeam.team.id}-${mapId}-${rngState.toString(36)}`,
    mapId, isLan, status: 'live', rngState, score: [0, 0], startSide, currentSide: startSide, roundNumber: 1, overtimes: 0,
    teams: [createTeam(userTeam, mapId, plan, startSide), createTeam(oppTeam, mapId, oppPlan, otherSide(startSide))],
    effects: [], timeouts: [], rounds: [], winner: null, mvpId: null,
    scoreboard: [...userTeam.players.map((p) => newRow(p, 0)), ...oppTeam.players.map((p) => newRow(p, 1))],
  };
}

/** Troca o plano no meio da partida. Vale a partir do próximo round. */
export function setLivePlan(match: LiveMatchState, plan: TacticalPlan, slot: TeamSlot = 0): LiveMatchState {
  if (match.status === 'finished') return match;
  return { ...match, teams: replaceTeam(match.teams, slot, { ...match.teams[slot], plan }) };
}

function replaceTeam(teams: [LiveTeamState, LiveTeamState], slot: TeamSlot, team: LiveTeamState): [LiveTeamState, LiveTeamState] {
  return slot === 0 ? [team, teams[1]] : [teams[0], team];
}

// ───────────────────────── Timeout tático ─────────────────────────

const SPEECHES: Record<TimeoutCallType, string[]> = {
  calm_tilt: [
    'Respira. O round passado já morreu. Quero ouvir comunicação limpa e ninguém caçando kill sozinho.',
    'Olha pra mim: a gente treinou isso cem vezes. Bebe água, abaixa o ombro e joga o próximo.',
    'Zero discussão agora. Quem errou sabe que errou. A partir daqui é um round de cada vez.',
  ],
  anti_strat: [
    '{star} tá repetindo o mesmo ângulo. Flash por cima, dois juntos na troca, e acabou a festa.',
    'Eles só jogam em volta de {star}. Tira {star} do round nos primeiros 30 segundos e o resto se perde.',
    'Já sei o que {star} faz depois do primeiro contato. Dobra a posição e espera.',
  ],
  pace_switch: [
    'Eles já leram o nosso relógio. Vira a chave: muda o ritmo e deixa eles rodarem errado.',
    'Chega de ser previsível. Mesma tela, outro tempo. Quero ver a defesa deles adivinhando.',
    'Esquece o padrão. Agora a gente dita quando o round acontece.',
  ],
  force_gamble: [
    'Compra tudo. Hoje a gente não economiza, hoje a gente vira esse jogo na marra!',
    'Dane-se a economia: arma na mão, todo mundo junto, e que tenham coragem de segurar.',
    'É all-in. Se der certo, o dinheiro deles acaba e o mapa é nosso.',
  ],
};

const starOf = (match: LiveMatchState, slot: TeamSlot): LiveScoreboardRow =>
  match.scoreboard.filter((row) => row.slot === slot).sort((a, b) => b.rating - a.rating || b.kills - a.kills)[0];

/**
 * Pausa tática: no máximo 2 por mapa, uma por round, com efeito nos próximos 3 rounds.
 * Quando recusada, `match` volta intacto e `message` explica o motivo.
 */
export function callTacticalTimeout(match: LiveMatchState, type: TimeoutCallType, slot: TeamSlot = 0): TimeoutResult {
  const team = match.teams[slot];
  if (match.status === 'finished') return { match, accepted: false, message: 'A partida já acabou.' };
  if (team.timeoutsLeft === 0) return { match, accepted: false, message: 'Sem pausas restantes neste mapa.' };
  if (match.timeouts.some((t) => t.slot === slot && t.beforeRound === match.roundNumber)) {
    return { match, accepted: false, message: 'O time já pausou antes deste round.' };
  }

  const rng = createRng(match.rngState);
  const target = type === 'anti_strat' ? starOf(match, otherSlot(slot)) : null;
  const speech = rng.pick(SPEECHES[type]).replaceAll('{star}', target?.nick ?? 'a estrela deles');
  const relief = type === 'calm_tilt' ? 30 : 6;
  const next: LiveTeamState = {
    ...team,
    timeoutsLeft: team.timeoutsLeft - 1,
    players: team.players.map((p) => ({ ...p, tilt: clamp(p.tilt - relief) })),
    // Mudar o ritmo apaga o que o adversário tinha lido.
    siteHistory: type === 'pace_switch' ? { A: 0, B: 0 } : team.siteHistory,
  };
  const effect: TimeoutEffect = { type, slot, roundsLeft: TIMEOUT_DURATION, targetId: target?.playerId ?? null };
  return {
    accepted: true,
    message: speech,
    match: {
      ...match,
      rngState: rng.state(),
      teams: replaceTeam(match.teams, slot, next),
      effects: [...match.effects.filter((e) => !(e.slot === slot && e.type === type)), effect],
      timeouts: [...match.timeouts, { slot, type, beforeRound: match.roundNumber, coachName: team.coachName, speech }],
    },
  };
}

/** Técnico da IA: pausa quando a sequência negativa aperta. */
function maybeAiTimeout(match: LiveMatchState, slot: TeamSlot): LiveMatchState {
  const team = match.teams[slot];
  if (team.losingStreak < 4 || team.timeoutsLeft === 0) return match;
  if (match.timeouts.some((t) => t.slot === slot && match.roundNumber - t.beforeRound < 4)) return match;
  const tilt = average(team.players.map((p) => p.tilt));
  const star = starOf(match, otherSlot(slot));
  const type: TimeoutCallType = tilt > 45 ? 'calm_tilt' : star.rating > 1.35 ? 'anti_strat' : 'pace_switch';
  return callTacticalTimeout(match, type, slot).match;
}

// ───────────────────────── Round ─────────────────────────

interface Fighter {
  player: FMPlayer;
  live: LivePlayerState;
  row: LiveScoreboardRow;
  slot: TeamSlot;
  side: Side;
  alive: boolean;
  hp: number;
  /** Dano recebido por agressor, para dar assistência a quem machucou. */
  hurtBy: Record<string, number>;
  route: { x: number; y: number }[];
  routeFrom: number;
  routeTo: number;
  jitter: { x: number; y: number };
  pos: { x: number; y: number };
  angle: number;
  hasBomb: boolean;
  kills: number;
  contributed: boolean;
}

const PACE_TIMING: Record<TacticalPlan['pace'], { execute: number; arrive: number }> = {
  explosive: { execute: 3, arrive: 3 }, default: { execute: 4, arrive: 4 }, slow: { execute: 5, arrive: 5 },
};

/** Vantagem do T no confronto ritmo × postura do CT: é o pedra-papel-tesoura do plano tático. */
const PACE_VS_SETUP: Record<TacticalPlan['pace'], Record<TacticalPlan['ctSetup'], number>> = {
  explosive: { default: 0.5, aggressive: -2, stack_a: 0, stack_b: 0, retake: 2.5 },
  default: { default: 0, aggressive: 0, stack_a: 0.5, stack_b: 0.5, retake: 0 },
  slow: { default: 0.5, aggressive: 2.5, stack_a: 1, stack_b: 1, retake: -2 },
};

function chooseSite(team: LiveTeamState, rng: Rng): SiteId {
  const lean = team.plan.siteFocus === 'A' ? 0.76 : team.plan.siteFocus === 'B' ? 0.24 : 0.5;
  return rng.chance(lean) ? 'A' : 'B';
}

/** Quanto o CT já aprendeu sobre a bomba preferida do ataque: 0 a 4 pontos. */
export function siteReadPenalty(history: Record<SiteId, number>, site: SiteId): number {
  const total = history.A + history.B;
  if (total < 3) return 0;
  return clamp((history[site] / total - 0.55) * 11, 0, 4);
}

function ctAssignments(setup: TacticalPlan['ctSetup']): (SiteId | 'mid')[] {
  if (setup === 'stack_a') return ['A', 'A', 'A', 'mid', 'B'];
  if (setup === 'stack_b') return ['B', 'B', 'B', 'mid', 'A'];
  return ['A', 'A', 'mid', 'B', 'B'];
}

const inBounds = (value: number): number => round1(clamp(value, 1, 99));

function positionAt(fighter: Fighter, frame: number): { x: number; y: number } {
  const span = Math.max(1, fighter.routeTo - fighter.routeFrom);
  const point = pointAlong(fighter.route, (frame - fighter.routeFrom) / span);
  return { x: inBounds(point.x + fighter.jitter.x), y: inBounds(point.y + fighter.jitter.y) };
}

function nearestNode(geometry: MapGeometry, pos: { x: number; y: number }): string {
  return Object.values(geometry.nodes).reduce((best, node) => (distance(node, pos) < distance(best, pos) ? node : best)).id;
}

/** (rascunho) Muda o destino a partir da posição atual, andando pelos corredores. */
function sendTo(fighter: Fighter, geometry: MapGeometry, nodeId: string, frame: number, arrive: number): void {
  const path = shortestPath(geometry, nearestNode(geometry, fighter.pos), nodeId).map((id) => geometry.nodes[id]);
  const start = { x: fighter.pos.x - fighter.jitter.x, y: fighter.pos.y - fighter.jitter.y };
  fighter.route = [start, ...path];
  fighter.routeFrom = frame;
  fighter.routeTo = Math.max(frame + 1, arrive);
}

const angleTo = (from: { x: number; y: number }, to: { x: number; y: number }): number =>
  Math.round((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI + 360) % 360;

function clockLabel(frame: number, plantFrame: number | null): string {
  const seconds = plantFrame === null || frame <= plantFrame
    ? Math.round(115 - frame * (113 / (FRAMES_PER_ROUND - 1)))
    : Math.max(0, 40 - (frame - plantFrame) * 13);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Bônus coletivo do time neste round, em pontos de duelo. */
function teamEdge(match: LiveMatchState, slot: TeamSlot, side: Side, site: SiteId, buy: BuyType): number {
  const team = match.teams[slot];
  const rival = match.teams[otherSlot(slot)];
  const active = (type: TimeoutCallType): boolean => match.effects.some((e) => e.slot === slot && e.type === type);
  const caller = Math.max(...team.squad.map((p) => p.igl));
  const supportUtility = average(team.squad.map((p) => p.utility)) - 70;

  let edge = (team.chemistry - 55) * 0.07 + (team.mapMastery - 55) * 0.09 + (caller - 75) * 0.08;
  edge += (team.plan.utilityUsage / 100) * (1.5 + supportUtility * 0.08) * (buy === 'full' ? 1 : 0.4);
  // Granada custa dinheiro: quem gasta demais sem full buy chega cru no duelo.
  if (buy !== 'full' && team.plan.utilityUsage > 70) edge -= 1;
  if (side === 'T') {
    edge += PACE_VS_SETUP[team.plan.pace][rival.plan.ctSetup];
    edge -= siteReadPenalty(team.siteHistory, site);
    if (team.plan.siteFocus === 'mid') edge += (caller - 72) * 0.06;
    if (rival.plan.ctSetup === `stack_${site.toLowerCase()}`) edge -= 3;
    else if (rival.plan.ctSetup.startsWith('stack')) edge += 3.5;
  }
  if (active('pace_switch')) edge += 3;
  if (active('calm_tilt')) edge += 1;
  if (active('force_gamble') && buy === 'force') edge += 4;
  return edge;
}

function duelPower(match: LiveMatchState, f: Fighter, alone: boolean, opening: boolean): number {
  const p = f.player;
  let skill = p.aim * 0.34 + p.reflex * 0.22 + p.spray * 0.16 + p.gameSense * 0.16 + p.composure * 0.12;
  if (f.live.weapon === 'awp') skill = skill * 0.35 + p.awp * 0.65;
  if (opening && f.side === 'T') skill = skill * 0.65 + p.entry * 0.35;
  if (alone) skill = skill * 0.6 + p.clutch * 0.4;

  let power = skill + WEAPONS[f.live.weapon].power + (f.live.armor ? ARMOR_POWER : 0) - (100 - f.hp) * 0.09;
  power += (p.form - 50) * 0.06 + (p.morale - 60) * 0.04 - p.fatigue * 0.05 - f.live.tilt * 0.08;
  if (match.isLan) power += (p.composure - 70) * 0.08;

  const rival = match.teams[otherSlot(f.slot)];
  if (rival.plan.antiStratTargetId !== null && match.teams[f.slot].squad.some((s) => s.id === rival.plan.antiStratTargetId)) {
    // Foco total em uma estrela abre espaço para as outras.
    power += rival.plan.antiStratTargetId === p.id ? -5 : 0.8;
  }
  if (match.effects.some((e) => e.slot !== f.slot && e.type === 'anti_strat' && e.targetId === p.id)) power -= 8;
  return power;
}

export function simulateNextRound(input: LiveMatchState): LiveMatchState {
  if (input.status === 'finished') return input;
  const match = maybeAiTimeout(input, 1);
  const rng = createRng(match.rngState);
  const geometry = MAP_GEOMETRY[match.mapId];
  const round = match.roundNumber;
  const sides: [Side, Side] = [match.currentSide, otherSide(match.currentSide)];
  const tSlot: TeamSlot = sides[0] === 'T' ? 0 : 1;
  const ctSlot = otherSlot(tSlot);
  const attack = match.teams[tSlot];
  const defense = match.teams[ctSlot];
  const switched = match.effects.some((e) => e.slot === tSlot && e.type === 'pace_switch');
  const pace = !switched ? attack.plan.pace : attack.plan.pace === 'explosive' ? 'slow' : 'explosive';

  // ── Compra ──
  const buys: [BuyType, BuyType] = [decideBuy(match.teams[0], 0, match, round), decideBuy(match.teams[1], 1, match, round)];
  const loadouts = [buyFor(match.teams[0], sides[0], buys[0]), buyFor(match.teams[1], sides[1], buys[1])];
  const equipment: [number, number] = [equipmentValue(loadouts[0]), equipmentValue(loadouts[1])];

  // ── Plano do round ──
  const site = chooseSite(attack, rng);
  const siteNode = geometry.nodes[geometry.sites[site]];
  const execute = PACE_TIMING[pace].execute;
  const scoreboard = match.scoreboard.map((row) => ({ ...row }));
  const edges = [0, 1].map((slot) =>
    teamEdge(match, slot as TeamSlot, sides[slot], site, buys[slot]) + (slot === ctSlot ? 2 + geometry.ctBias * 0.6 : 0));
  const assignments = ctAssignments(defense.plan.ctSetup);
  const carrier = rng.int(0, 4);

  const fighters: Fighter[] = [0, 1].flatMap((slotIndex) => {
    const slot = slotIndex as TeamSlot;
    const side = sides[slot];
    const team = match.teams[slot];
    // Lurker abre pela outra bomba; o resto segue as rotas do alvo.
    const lurker = team.squad.findIndex((p) => p.role === 'Lurker');
    return team.squad.map((player, i): Fighter => {
      let nodeIds: string[];
      let arrive: number;
      if (side === 'T') {
        const lurking = i === lurker && i !== carrier && pace !== 'explosive';
        const routes = geometry.tRoutes[lurking ? (site === 'A' ? 'B' : 'A') : site];
        nodeIds = routes[team.plan.siteFocus === 'mid' ? Math.min(routes.length - 1, 1 + (i % 2)) : i % routes.length];
        if (lurking) nodeIds = nodeIds.slice(0, -1);
        arrive = PACE_TIMING[pace].arrive;
      } else {
        const holds = geometry.ctHolds[assignments[i]];
        const depth = team.plan.ctSetup === 'aggressive' ? holds.length - 1 : team.plan.ctSetup === 'retake' ? 1 : i;
        nodeIds = shortestPath(geometry, geometry.spawns.CT, holds[depth % holds.length]);
        arrive = 2;
      }
      const spawn = geometry.nodes[geometry.spawns[side]];
      const spread = { x: rng.float(-4.6, 4.6), y: rng.float(-4.6, 4.6) };
      return {
        player, slot, side, live: loadouts[slot][i], row: scoreboard.find((r) => r.playerId === player.id) as LiveScoreboardRow,
        alive: true, hp: 100, hurtBy: {}, route: nodeIds.map((id) => geometry.nodes[id]), routeFrom: 0, routeTo: arrive,
        jitter: spread, pos: { x: inBounds(spawn.x + spread.x), y: inBounds(spawn.y + spread.y) }, angle: 0,
        hasBomb: side === 'T' && i === carrier, kills: 0, contributed: false,
      };
    });
  });

  const aliveOn = (side: Side): Fighter[] => fighters.filter((f) => f.side === side && f.alive);
  const kills: KillEvent[] = [];
  let frameKills: KillEvent[] = [];
  let frame = 0;
  let plantFrame: number | null = null;
  let bombPos = { x: siteNode.x, y: siteNode.y };
  let reason: RoundEndReason | null = null;
  let winnerSide: Side = 'CT';
  let clutch: { fighter: Fighter; versus: number } | null = null;
  const tradedIds = new Set<string>();

  const registerKill = (killer: Fighter, victim: Fighter, isTrade: boolean): void => {
    const damage = victim.hp;
    killer.row.damage += damage;
    killer.row.kills++;
    killer.kills++;
    killer.contributed = true;
    killer.live.money = Math.min(MAX_MONEY, killer.live.money + WEAPONS[killer.live.weapon].reward);
    const hsChance = killer.live.weapon === 'awp' ? 0.08 : 0.47 + (killer.player.aim - 70) * 0.008;
    const headshot = rng.chance(hsChance);
    if (headshot) killer.row.headshots++;

    const mates = fighters.filter((f) => f.slot === killer.slot && f !== killer);
    const damager = mates.filter((f) => (victim.hurtBy[f.player.id] ?? 0) >= 25)
      .sort((a, b) => victim.hurtBy[b.player.id] - victim.hurtBy[a.player.id])[0];
    const flasher = mates.filter((f) => f.alive).sort((a, b) => b.player.utility - a.player.utility)[0];
    const assister = damager ?? (flasher && rng.chance(flasher.player.utility / 900) ? flasher : undefined);
    if (assister) {
      assister.row.assists++;
      assister.contributed = true;
    }

    victim.alive = false;
    victim.hp = 0;
    victim.row.deaths++;
    const event: KillEvent = {
      frame, killerId: killer.player.id, victimId: victim.player.id, assisterId: assister?.player.id ?? null,
      weapon: killer.live.weapon, headshot, isOpening: kills.length === 0, isTrade,
      killerX: killer.pos.x, killerY: killer.pos.y, victimX: victim.pos.x, victimY: victim.pos.y,
    };
    if (event.isOpening) {
      killer.row.openingKills++;
      victim.row.openingDeaths++;
    }
    // Quem morreu para o jogador abatido há pouco foi vingado: conta para o KAST.
    for (const past of kills) {
      if (past.killerId === victim.player.id && frame - past.frame <= 1) tradedIds.add(past.victimId);
    }
    kills.push(event);
    frameKills.push(event);
    victim.live.weapon = sidearm(victim.side);
    victim.live.armor = false;
    if (victim.hasBomb) {
      victim.hasBomb = false;
      const heir = aliveOn('T').sort((a, b) => distance(a.pos, victim.pos) - distance(b.pos, victim.pos))[0];
      if (heir) heir.hasBomb = true;
      else bombPos = { ...victim.pos };
    }
    const left = aliveOn(victim.side);
    if (left.length === 1 && clutch === null && aliveOn(killer.side).length > 0) {
      clutch = { fighter: left[0], versus: aliveOn(killer.side).length };
    }
  };

  const fight = (a: Fighter, b: Fighter, bonusA: number, isTrade: boolean): Fighter => {
    const opening = kills.length === 0;
    const mates = (f: Fighter): number => aliveOn(f.side).length;
    const powerA = duelPower(match, a, mates(a) === 1, opening) + edges[a.slot] + mates(a) * 1.3 + bonusA;
    const powerB = duelPower(match, b, mates(b) === 1, opening) + edges[b.slot] + mates(b) * 1.3;
    const aWins = rng.chance(1 / (1 + Math.exp(-(powerA - powerB) / DUEL_SCALE)));
    const [winner, loser] = aWins ? [a, b] : [b, a];
    // Todo duelo deixa marcas em quem sobrevive.
    const chip = Math.min(winner.hp - 1, rng.chance(0.55) ? rng.int(8, 62) : 0);
    winner.hp -= chip;
    loser.row.damage += chip;
    winner.hurtBy[loser.player.id] = (winner.hurtBy[loser.player.id] ?? 0) + chip;
    registerKill(winner, loser, isTrade);
    return winner;
  };

  const engage = (): void => {
    const attackers = aliveOn('T');
    const defenders = aliveOn('CT');
    if (attackers.length === 0 || defenders.length === 0) return;
    // Contato é questão de geografia: quanto mais perto, mais provável.
    const pairs = attackers.flatMap((t) => defenders.map((ct) => ({ t, ct, gap: distance(t.pos, ct.pos) })));
    const entryLead = (f: Fighter): number => (f.player.role === 'Entry' ? 1.6 : f.player.role === 'Support' || f.player.role === 'IGL' ? 0.85 : 1);
    const { t, ct } = pairs[rng.weighted(pairs.map((p) => (entryLead(p.t) * (p.ct.live.weapon === 'awp' ? 1.25 : 1)) / (p.gap + 6) ** 1.6))];
    const postplant = plantFrame !== null;
    const holderBonus = postplant ? 2.5 : defense.plan.ctSetup === 'aggressive' && frame < execute ? 1.5 : 0;
    const winner = postplant ? fight(t, ct, holderBonus, false) : fight(ct, t, holderBonus, false);
    const loser = winner === t ? ct : t;
    const avenger = aliveOn(loser.side).sort((a, b) => distance(a.pos, winner.pos) - distance(b.pos, winner.pos))[0];
    if (avenger && winner.alive) {
      const chance = 0.3 + (match.teams[loser.slot].chemistry - 50) * 0.003 + (distance(avenger.pos, winner.pos) < 22 ? 0.12 : -0.08);
      if (rng.chance(chance)) fight(avenger, winner, 5, true);
    }
  };

  const checkEnd = (): boolean => {
    const attackers = aliveOn('T').length;
    const defenders = aliveOn('CT').length;
    if (defenders === 0) {
      winnerSide = 'T';
      reason = plantFrame === null ? 'elimination' : 'bomb_exploded';
    } else if (attackers === 0) {
      winnerSide = 'CT';
      reason = plantFrame === null ? 'elimination' : 'bomb_defused';
    }
    return reason !== null;
  };

  const frames: RadarFrame[] = [];
  const utilityLevel = (slot: TeamSlot): number =>
    (match.teams[slot].plan.utilityUsage / 100) * (buys[slot] === 'full' ? 1 : buys[slot] === 'force' ? 0.6 : 0.25);

  const utilityAt = (): RadarUtility[] => {
    const list: RadarUtility[] = [];
    const drop = (type: RadarUtility['type'], side: Side, node: { x: number; y: number }, radius: number): void => {
      list.push({ type, side, radius, x: inBounds(node.x + rng.float(-3, 3)), y: inBounds(node.y + rng.float(-3, 3)) });
    };
    const around = geometry.ctHolds[site].map((id) => geometry.nodes[id]);
    if (frame === execute - 1 || frame === execute) {
      const smokes = Math.round(utilityLevel(tSlot) * 3);
      for (let i = 0; i < smokes; i++) drop('smoke', 'T', around[i % around.length], 5.5);
      if (rng.chance(utilityLevel(tSlot))) drop('flash', 'T', siteNode, 4);
      if (rng.chance(utilityLevel(tSlot) * 0.7)) drop('molotov', 'T', siteNode, 4.5);
    }
    if (frame === 2 && rng.chance(utilityLevel(ctSlot))) drop('smoke', 'CT', geometry.nodes[geometry.mid], 5.5);
    if (frame === execute && rng.chance(utilityLevel(ctSlot))) drop('molotov', 'CT', siteNode, 4.5);
    if (plantFrame !== null && frame > plantFrame && rng.chance(utilityLevel(ctSlot))) drop('smoke', 'CT', siteNode, 5.5);
    return list;
  };

  const phaseAt = (): RoundPhase => {
    if (frame === 0) return 'freeze';
    if (reason !== null) return 'end';
    if (plantFrame === frame) return 'plant';
    if (clutch !== null) return 'clutch';
    if (plantFrame !== null) return 'postplant';
    if (frame >= execute) return 'execute';
    return frameKills.length > 0 ? 'contact' : 'default';
  };

  // ── Os 8 keyframes ──
  for (frame = 0; frame < FRAMES_PER_ROUND; frame++) {
    frameKills = [];
    if (frame > 0 && reason === null) {
      if (frame === execute) {
        for (const ct of aliveOn('CT')) {
          const anchor = assignments[match.teams[ctSlot].squad.indexOf(ct.player)] === site;
          if (!anchor && rng.chance(0.75)) sendTo(ct, geometry, rng.pick(geometry.ctHolds[site]), frame - 1, frame + 2);
        }
      }
      if (frame === execute + 1) {
        for (const t of aliveOn('T')) if (distance(t.pos, siteNode) > 14) sendTo(t, geometry, siteNode.id, frame - 1, frame + 1);
      }
      if (plantFrame !== null && frame === plantFrame + 1) {
        for (const ct of aliveOn('CT')) sendTo(ct, geometry, siteNode.id, frame - 1, frame + 1);
      }
      for (const f of fighters) if (f.alive) f.pos = positionAt(f, frame);

      const isLast = frame === FRAMES_PER_ROUND - 1;
      let contacts = 0;
      if (frame >= 2 && frame < execute) contacts = rng.chance(defense.plan.ctSetup === 'aggressive' ? 0.75 : 0.45) ? 1 : 0;
      else if (frame === execute) contacts = rng.int(1, 3);
      else if (frame > execute) contacts = rng.int(1, 2);

      // Em desvantagem grande, o CT guarda as armas em vez de tentar o retake.
      const defenders = aliveOn('CT').length;
      const saving = plantFrame !== null && defenders > 0 && defenders <= 2 && aliveOn('T').length - defenders >= 2 && buys[ctSlot] !== 'pistol';
      if (saving && rng.chance(isLast ? 1 : 0.35)) contacts = 0;
      for (let i = 0; i < contacts && !checkEnd(); i++) engage();

      if (reason === null && !checkEnd() && plantFrame === null && frame >= execute) {
        const attackers = aliveOn('T');
        const planter = attackers.find((f) => f.hasBomb) ?? attackers[0];
        const control = 0.42 + (attackers.length - defenders) * 0.14 + (frame - execute) * 0.12;
        if (distance(planter.pos, siteNode) < 14 && rng.chance(control)) {
          plantFrame = frame;
          bombPos = { ...planter.pos };
          planter.hasBomb = false;
          planter.live.money = Math.min(MAX_MONEY, planter.live.money + 300);
        }
      }

      if (isLast && reason === null && !checkEnd()) {
        // Últimos segundos: ou alguém resolve, ou o relógio resolve.
        const bombDown = plantFrame !== null;
        const lateFights = saving ? 0 : bombDown ? 10 : rng.int(0, 1);
        for (let i = 0; i < lateFights && !checkEnd(); i++) engage();
        if (!checkEnd()) {
          winnerSide = bombDown ? 'T' : 'CT';
          reason = bombDown ? 'bomb_exploded' : 'time_expired';
        }
      }
    }

    for (const f of fighters) {
      if (!f.alive) continue;
      const foes = fighters.filter((o) => o.side !== f.side && (o.alive || frameKills.some((k) => k.victimId === o.player.id)));
      const nearest = foes.sort((a, b) => distance(a.pos, f.pos) - distance(b.pos, f.pos))[0];
      f.angle = nearest ? angleTo(f.pos, nearest.pos) : f.angle;
    }
    const bombCarrier = fighters.find((f) => f.hasBomb && f.alive);
    const ended = reason as RoundEndReason | null;
    frames.push({
      index: frame,
      phase: phaseAt(),
      clock: clockLabel(frame, plantFrame),
      players: fighters.map((f) => ({
        playerId: f.player.id, nick: f.player.nick, slot: f.slot, side: f.side, x: f.pos.x, y: f.pos.y, angle: f.angle,
        alive: f.alive, hp: Math.round(f.hp), weapon: f.live.weapon, hasBomb: f.hasBomb,
      })),
      utility: reason === null ? utilityAt() : [],
      bomb: {
        status: ended === 'bomb_defused' ? 'defused' : ended === 'bomb_exploded' ? 'exploded'
          : plantFrame !== null ? 'planted' : bombCarrier ? 'carried' : 'dropped',
        x: bombCarrier && plantFrame === null ? bombCarrier.pos.x : bombPos.x,
        y: bombCarrier && plantFrame === null ? bombCarrier.pos.y : bombPos.y,
        site: plantFrame !== null ? site : null,
      },
      kills: frameKills,
    });
  }

  // ── Fechamento ──
  const endReason = reason as RoundEndReason | null ?? 'time_expired';
  const winner: TeamSlot = winnerSide === 'T' ? tSlot : ctSlot;
  const finalClutch = clutch as { fighter: Fighter; versus: number } | null;
  const clutchWon = finalClutch !== null && finalClutch.fighter.slot === winner ? finalClutch : null;
  if (clutchWon) clutchWon.fighter.row.clutches++;
  for (const f of fighters) {
    f.row.rounds++;
    if (f.contributed || f.alive || tradedIds.has(f.player.id)) f.row.kastRounds++;
    if (f.kills >= 2) f.row.multiKills++;
    refreshRow(f.row);
  }

  const score: [number, number] = [match.score[0] + (winner === 0 ? 1 : 0), match.score[1] + (winner === 1 ? 1 : 0)];
  const overtimes = score[0] === score[1] && score[0] >= REGULATION_HALF && (score[0] - REGULATION_HALF) % 3 === 0
    ? (score[0] - REGULATION_HALF) / 3 + 1
    : match.overtimes;
  const finished = Math.max(...score) === roundsToWin(overtimes);
  const nextRound = round + 1;
  const nextSide = finished ? match.currentSide : sideForRound(match.startSide, nextRound);
  const halfReset = !finished && (nextRound === REGULATION_HALF + 1 || (nextRound > 24 && (nextRound - 25) % 3 === 0));

  const settle = (slot: TeamSlot): LiveTeamState => {
    const team = match.teams[slot];
    const won = slot === winner;
    const lossCount = clamp(team.lossCount + (won ? -1 : 1), 0, 4);
    const losingStreak = won ? 0 : team.losingStreak + 1;
    const gambled = match.effects.some((e) => e.slot === slot && e.type === 'force_gamble');
    const composed = match.effects.some((e) => e.slot === slot && e.type === 'calm_tilt');
    const winReward = endReason === 'bomb_exploded' || endReason === 'bomb_defused' ? 3500 : 3250;
    const players = loadouts[slot].map((live, i): LivePlayerState => {
      const fighter = fighters.find((f) => f.player.id === live.playerId) as Fighter;
      let income = won ? winReward : LOSS_BONUS[team.lossCount] + (slot === tSlot && plantFrame !== null ? 800 : 0);
      // Regra do CS: T que sobrevive sem plantar quando o tempo acaba não recebe nada.
      if (!won && slot === tSlot && endReason === 'time_expired' && fighter.alive) income = 0;
      const fragility = 1.35 - team.squad[i].tiltResistance / 100;
      const pressure = 5 + Math.min(losingStreak, 5) * 1.6 + (fighter.alive ? 0 : 2) + (gambled ? 5 : 0);
      const swing = won ? -7 - fighter.kills * 1.5 : pressure * fragility * (composed ? 0.35 : 1);
      const tilt = clamp(round1(live.tilt + swing));
      if (halfReset) return freshPlayer(live.playerId, slot === 0 ? nextSide : otherSide(nextSide), tilt, nextRound > 24 ? 12_500 : 800);
      return { ...live, tilt, money: Math.min(MAX_MONEY, live.money + income) };
    });
    const siteHistory = slot === tSlot ? { ...team.siteHistory, [site]: team.siteHistory[site] + 1 } : team.siteHistory;
    return { ...team, players, losingStreak, siteHistory, lossCount: halfReset ? 1 : lossCount };
  };

  const log: RoundLog = {
    number: round, userSide: sides[0], winner, winnerSide, reason: endReason, score, buys, equipment,
    site: plantFrame !== null ? site : null, planted: plantFrame !== null, kills,
    clutch: clutchWon ? { playerId: clutchWon.fighter.player.id, versus: clutchWon.versus } : null, frames, narration: '',
  };
  log.narration = narrate(match, log, fighters.find((f) => f.kills >= 4)?.player.nick ?? null, rng);

  return {
    ...match,
    rngState: rng.state(),
    score,
    overtimes,
    status: finished ? 'finished' : 'live',
    winner: finished ? winner : null,
    mvpId: finished ? pickMvp(scoreboard, winner) : null,
    currentSide: nextSide,
    roundNumber: nextRound,
    teams: [settle(0), settle(1)],
    effects: match.effects.map((e) => ({ ...e, roundsLeft: e.roundsLeft - 1 })).filter((e) => e.roundsLeft > 0),
    rounds: [...match.rounds, log],
    scoreboard,
  };
}

function narrate(match: LiveMatchState, log: RoundLog, monster: string | null, rng: Rng): string {
  const name = match.teams[log.winner].name;
  const loserBuy = log.buys[otherSlot(log.winner)];
  const winnerBuy = log.buys[log.winner];
  const nickOf = (id: string): string => match.scoreboard.find((row) => row.playerId === id)?.nick ?? '';
  if (log.clutch && log.clutch.versus >= 2) return `CLUTCH! ${nickOf(log.clutch.playerId)} vence o 1v${log.clutch.versus} e a arena vem abaixo.`;
  if (monster) return `${monster} atropela sozinho: round com 4 ou mais kills para ${name}.`;
  if (winnerBuy === 'eco' && loserBuy === 'full') return `Eco vencido! ${name} rouba um round que ninguém contava.`;
  if (log.buys[0] === 'pistol') return `Pistol na conta de ${name}. O dinheiro agora joga junto.`;
  const opening = log.kills[0];
  switch (log.reason) {
    case 'bomb_exploded': return rng.pick([`C4 na ${log.site} e boom: ${name} converte o ataque.`, `${name} planta na ${log.site}, segura o retake e pontua.`]);
    case 'bomb_defused': return rng.pick([`Retake perfeito na ${log.site}. ${name} desarma a bomba.`, `${name} recupera a ${log.site} no detalhe e defusa.`]);
    case 'time_expired': return `O relógio zera e ${name} segura sem deixar plantar.`;
    default: return opening ? `${nickOf(opening.killerId)} abre o round em cima de ${nickOf(opening.victimId)} e ${name} fecha.` : `${name} fecha o round.`;
  }
}

// ───────────────────────── Mapa e série completos ─────────────────────────

/** Joga até o fim sem intervenção do usuário. */
export function simulateToEnd(match: LiveMatchState): LiveMatchState {
  let current = match;
  for (let guard = 0; current.status === 'live'; guard++) {
    if (guard > 300) throw new Error('simulateToEnd: a partida não terminou em 300 rounds.');
    current = simulateNextRound(current);
  }
  return current;
}

function summarizeMap(match: LiveMatchState): MapSummary {
  if (match.winner === null || match.mvpId === null) throw new Error('Só é possível resumir um mapa encerrado.');
  return {
    map: match.mapId, score: match.score, overtimes: match.overtimes, winner: match.winner, mvpId: match.mvpId, scoreboard: match.scoreboard,
  };
}

/** Transforma os mapas jogados no resultado que `completeMatchAndUpdateCareer` consome. */
export function buildSeriesResult(fixtureId: string, bestOf: BestOf, matches: readonly LiveMatchState[]): MatchResult {
  const maps = matches.map(summarizeMap);
  const mapsWon: [number, number] = [maps.filter((m) => m.winner === 0).length, maps.filter((m) => m.winner === 1).length];
  if (Math.max(...mapsWon) !== Math.ceil(bestOf / 2)) throw new Error(`Série MD${bestOf} incompleta: ${mapsWon.join('x')}.`);
  const winner: TeamSlot = mapsWon[0] > mapsWon[1] ? 0 : 1;
  const scoreboard = maps[0].scoreboard.map((first) => {
    const total = { ...first };
    for (const map of maps.slice(1)) {
      const row = map.scoreboard.find((r) => r.playerId === first.playerId);
      if (!row) continue;
      for (const key of ['rounds', 'kills', 'deaths', 'assists', 'headshots', 'damage', 'kastRounds', 'openingKills', 'openingDeaths', 'clutches', 'multiKills'] as const) {
        total[key] += row[key];
      }
    }
    refreshRow(total);
    return total;
  });
  return {
    fixtureId, bestOf, mapsWon, winner, maps, scoreboard, isLan: matches[0].isLan,
    teamIds: [matches[0].teams[0].teamId, matches[0].teams[1].teamId], mvpId: pickMvp(scoreboard, winner),
  };
}

/** Série inteira no automático: veto, mapas e resultado. */
export function simulateSeries(
  fixtureId: string, squads: [MatchSquad, MatchSquad], bestOf: BestOf, plan: TacticalPlan, rng: Rng, isLan: boolean,
): MatchResult {
  const veto = autoCompleteVeto(createVeto(bestOf, [squads[0].team.id, squads[1].team.id]), squads);
  const needed = Math.ceil(bestOf / 2);
  const wins = [0, 0];
  const played: LiveMatchState[] = [];
  for (const { map } of veto.maps) {
    if (Math.max(...wins) === needed) break;
    const match = simulateToEnd(createLiveMatch(squads[0], squads[1], map, plan, rng, isLan));
    if (match.winner !== null) wins[match.winner]++;
    played.push(match);
  }
  return buildSeriesResult(fixtureId, bestOf, played);
}

export const mapLabel = (map: MapId): string => MAP_LABELS[map];
