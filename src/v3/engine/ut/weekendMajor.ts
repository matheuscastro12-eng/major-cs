// Weekend Major: quinze partidas fechadas de sexta a segunda, contra a casa. O suíço online de 3 vitórias fica em swiss.ts.
import { makeRng, pick, shuffle } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { clamp, hashSeed } from '../career.ts';
import { BOT_CLUBS, buildBotSquad } from './bots.ts';
import { squadProblem } from './cards.ts';
import { chemistryContext, getActiveSquad } from './club.ts';
import { buildUtMatch, playUtMatch, refuseMatch, settleUtMatch } from './matchFlow.ts';
import type { UtMatchResult, UtRival } from './matchFlow.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { swissWindow } from './swiss.ts';
import type { UtCard, UtResult, UtState } from './types.ts';

export const WEEKEND_MAJOR_MATCHES = 15;
/** Pontos mínimos no Division Rivals para classificar ao Weekend Major da semana (estilo EA FC Champs). */
export const WEEKEND_QUALIFY_POINTS = 150;
export const isWeekendQualified = (state: Pick<UtState, 'rivalsPoints' | 'weekendMajor'>, now = Date.now()): boolean =>
  state.weekendMajor?.week === swissWindow(now).week || (state.rivalsPoints ?? 0) >= WEEKEND_QUALIFY_POINTS;
/** Por vitória. */
export const WEEKEND_MAJOR_WIN = { coins: 2_000, points: 10 };

export type WeekendMajorTier = 'CONTENDER' | 'CHALLENGER' | 'LEGENDS' | 'CHAMPIONS';

export interface WeekendMajorTierInfo {
  tier: WeekendMajorTier;
  label: string;
  minWins: number;
  reward: UtReward;
  trophy: boolean;
}

/** Do menor para o maior. */
export const WEEKEND_MAJOR_TIERS: WeekendMajorTierInfo[] = [
  { tier: 'CONTENDER', label: 'Contender', minWins: 0, reward: { coins: 4_000, packs: { BRONZE: 1 } }, trophy: false },
  { tier: 'CHALLENGER', label: 'Challenger', minWins: 5, reward: { coins: 10_000, packs: { OURO_RMR: 2 } }, trophy: true },
  { tier: 'LEGENDS', label: 'Legends', minWins: 9, reward: { coins: 20_000, packs: { MAJOR_FOIL: 1 }, draw: 'MAJOR_MVP', cosmeticIds: ['luva-legends'] }, trophy: true },
  {
    tier: 'CHAMPIONS', label: 'Champions', minWins: 13, trophy: true,
    reward: { coins: 35_000, packs: { MAJOR_FOIL: 2 }, draw: 'ICONE', cosmeticIds: ['luva-legends', 'sticker-champions-ouro', 'faca-ouro'] },
  },
];
export const weekendMajorTier = (wins: number): WeekendMajorTierInfo => WEEKEND_MAJOR_TIERS.findLast((t) => wins >= t.minWins)!;

export interface WeekendMajorRun {
  /** Data da sexta-feira. */
  week: string;
  closesAt: number;
  wins: number;
  losses: number;
  results: { matchId: string; opponentName: string; mapId: MapId; won: boolean; scoreUser: number; scoreOpponent: number }[];
  claimed: boolean;
}

export interface WeekendMajorTrophy {
  id: string;
  label: string;
  tier: WeekendMajorTier;
  week: string;
  wins: number;
  losses: number;
}

const isOver = (run: WeekendMajorRun, now: number) => run.results.length >= WEEKEND_MAJOR_MATCHES || now >= run.closesAt;

/** Abre a campanha do fim de semana. Uma por semana. */
export function startWeekendMajor(state: UtState, now = Date.now()): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  const slot = swissWindow(now);
  if (!slot.open) return refuse('O Weekend Major abre na sexta ao meio-dia.');
  const old = state.weekendMajor;
  if (old?.week === slot.week) return refuse(old.claimed ? 'Você já jogou o Weekend Major deste fim de semana.' : 'A campanha deste fim de semana já começou.');
  if (old && !old.claimed && old.results.length) return refuse('Resgate o prêmio do fim de semana passado primeiro.');
  if (squadProblem(getActiveSquad(state))) return refuse('Complete o quinteto primeiro.');
  return {
    state: { ...state, weekendMajor: { week: slot.week, closesAt: slot.closesAt, wins: 0, losses: 0, results: [], claimed: false } }, ok: true,
    message: `Weekend Major aberto: ${WEEKEND_MAJOR_MATCHES} partidas até segunda, às 3h.`,
  };
}

/** O clube com a campanha deste fim de semana aberta, para ler o próximo rival antes de começar. */
export function enterWeekend(state: UtState, now = Date.now()): UtState {
  return state.weekendMajor?.week === swissWindow(now).week ? state : startWeekendMajor(state, now).state;
}

export interface WeekendMajorFixture {
  matchId: string;
  /** 1..15. */
  game: number;
  mapId: MapId;
  rival: UtRival;
}

/** Próxima partida, com adversário e mapa já definidos, ou null. Quem vence mais encontra gente mais forte. */
export function weekendMajorFixture(state: UtState, now = Date.now()): WeekendMajorFixture | null {
  const run = state.weekendMajor;
  if (!run || run.claimed || isOver(run, now)) return null;
  const game = run.results.length + 1;
  const matchId = `wm-${state.seed}-${run.week}-${game}`;
  const rng = makeRng(hashSeed(matchId));
  const [name, tag, color] = shuffle(rng, BOT_CLUBS)[0];
  const squad = buildBotSquad(clamp(76 + run.wins * 1.2, 76, 93), rng, `wm${game}x`);
  return { matchId, game, mapId: pick(rng, MAP_IDS), rival: { id: `wm-${game}`, name, tag, color, squad } };
}

/** Partida para assistir no 3D, no mapa do veto ou, sem ele, no do sorteio. Guarde em state.liveMatch e feche com finishUtMatch. */
export function createWeekendMajorMatch(state: UtState, now = Date.now(), vetoed?: MapId): LiveMatchState | null {
  const next = weekendMajorFixture(state, now);
  return next && buildUtMatch({
    id: next.matchId, mapId: vetoed ?? next.mapId, stageLabel: `WEEKEND MAJOR • ${next.game}/${WEEKEND_MAJOR_MATCHES}`, squad: getActiveSquad(state),
    context: chemistryContext(state), rival: next.rival, elo: state.elo, now,
  });
}

export function finishWeekendMajorMatch(state: UtState, match: LiveMatchState, now = Date.now()): UtMatchResult {
  const run = state.weekendMajor;
  // Quem entrou antes de fechar pode terminar depois.
  if (!run || run.claimed || !match.finished || match.id !== `wm-${state.seed}-${run.week}-${run.results.length + 1}` || run.results.length >= WEEKEND_MAJOR_MATCHES) {
    return refuseMatch(state, 'Esta partida não é da sua campanha.');
  }
  const won = match.winner === 'USER';
  const settled = settleUtMatch(state, match, 'WEEKEND_MAJOR', won ? WEEKEND_MAJOR_WIN : { coins: 700, points: 2 }, now);
  const { opponentName, mapId, scoreUser, scoreOpponent } = settled.record;
  const next: WeekendMajorRun = {
    ...run, wins: run.wins + Number(won), losses: run.losses + Number(!won),
    results: [...run.results, { matchId: match.id, opponentName, mapId, won, scoreUser, scoreOpponent }],
  };
  return { ...settled, state: { ...settled.state, weekendMajor: next }, message: `${settled.message} Campanha ${next.wins}-${next.losses}.` };
}

/** meta é o do mapa de weekendMajorFixture. */
export const playWeekendMajorMatch = (state: UtState, meta: MapMeta, now = Date.now()): UtMatchResult =>
  playUtMatch(state, createWeekendMajorMatch(state, now), meta, (s, m) => finishWeekendMajorMatch(s, m, now));

/** Fecha a campanha: depois das quinze partidas ou do fim do prazo. trophy vai para o perfil, como no suíço. */
export function claimWeekendMajorReward(state: UtState, now = Date.now()): UtResult<{ cards: UtCard[]; tier: WeekendMajorTier | null; trophy: string | null }> {
  const refuse = (message: string) => ({ state, ok: false, message, cards: [], tier: null, trophy: null });
  const run = state.weekendMajor;
  if (!run || !run.results.length) return refuse('Você ainda não jogou o Weekend Major.');
  if (run.claimed) return refuse('Prêmio já resgatado.');
  if (state.liveMatch) return refuse('Termine a partida em andamento antes.');
  if (!isOver(run, now)) return refuse(`Ainda restam ${WEEKEND_MAJOR_MATCHES - run.results.length} partidas.`);
  const info = weekendMajorTier(run.wins);
  const granted = grantReward({ ...state, weekendMajor: { ...run, claimed: true } }, info.reward, `wm-${run.week}`, now);
  // Não começa com "Major": no perfil, esse prefixo abre a conquista do Major de verdade.
  const label = `${info.label} • Weekend Major ${run.week}`;
  const trophies = granted.state.weekendMajorTrophies ?? [];
  return {
    ok: true, cards: granted.cards, tier: info.tier, trophy: info.trophy ? label : null, message: `${info.label} com ${run.wins}-${run.losses}: ${describeReward(info.reward)}.`,
    state: info.trophy ? {
      ...granted.state, weekendMajorTrophies: [{ id: `wm-${run.week}`, label, tier: info.tier, week: run.week, wins: run.wins, losses: run.losses }, ...trophies],
    } : granted.state,
  };
}
