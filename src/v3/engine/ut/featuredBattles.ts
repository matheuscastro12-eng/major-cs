// Squad Battles em destaque: elencos temáticos, dificuldade à escolha e ranking semanal contra os clubes da casa.
// Os quatro adversários calibrados pelo quinteto (state.squadBattles) continuam em utEngine.ts.
import { makeRng, shuffle } from '../../../engine/rng.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { hashSeed } from '../career.ts';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import { BOT_CLUBS } from './bots.ts';
import { createUtCard, getUtTemplate } from './cards.ts';
import { chemistryContext, getActiveSquad } from './club.ts';
import { buildUtMatch, playUtMatch, refuseMatch, settleUtMatch } from './matchFlow.ts';
import type { UtMatchResult, UtRival } from './matchFlow.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { nextWeekReset, weekOf } from './totw.ts';
import type { UtCard, UtResult, UtState } from './types.ts';

export type FeaturedDifficulty = 'AMADOR' | 'PROFISSIONAL' | 'ELITE' | 'MAJOR';

export interface FeaturedDifficultyInfo {
  id: FeaturedDifficulty;
  label: string;
  /** Overall médio com que o elenco joga. As cartas mostradas não mudam. */
  level: number;
  /** Multiplica pontos e moedas. */
  multiplier: number;
}
export const FEATURED_DIFFICULTIES: FeaturedDifficultyInfo[] = [
  { id: 'AMADOR', label: 'Amador', level: 70, multiplier: 1 }, { id: 'PROFISSIONAL', label: 'Profissional', level: 79, multiplier: 1.6 },
  { id: 'ELITE', label: 'Elite', level: 88, multiplier: 2.4 }, { id: 'MAJOR', label: 'Major', level: 96, multiplier: 3.2 },
];

export interface FeaturedSquad {
  id: string;
  name: string;
  tag: string;
  color: string;
  description: string;
  templateIds: string[];
}
export const FEATURED_SQUADS: FeaturedSquad[] = [
  { id: 'selecao-br', name: 'Seleção BR do Major', tag: 'BRA', color: '#1D9E63', description: 'Os cinco brasileiros que a torcida escalaria.', templateIds: ['foil-furia-fallen', 'destaque-mibr-nqz', 'foil-mibr-insani', 'foil-furia-kscerato', 'foil-legacy-latto'] },
  { id: 'awp-caos', name: 'Quinteto AWP Caos', tag: 'AWP', color: '#4F5E34', description: 'Cinco AWPers e nenhuma economia.', templateIds: ['base-vitality-zywoo', 'base-falcons-m0nesy', 'base-spirit-sh1ro', 'base-mongolz-910', 'base-furia-molodoy'] },
  { id: 'dream-team-eu', name: 'Dream Team EU', tag: 'EUR', color: '#2F5FD0', description: 'O superteam que ninguém consegue pagar.', templateIds: ['base-mouz-xertion', 'foil-vitality-zywoo', 'foil-vitality-flamez', 'foil-vitality-ropz', 'base-vitality-mezii'] },
  { id: 'lendas-2016', name: 'Lendas 2016', tag: '2016', color: '#C9A24B', description: 'A geração que parou o Brasil, com reforços da época.', templateIds: ['lenda-fallen', 'lenda-kennys', 'lenda-olofmeister', 'lenda-coldzera', 'lenda-taco'] },
  { id: 'muralha-cis', name: 'Muralha do Leste', tag: 'CIS', color: '#8FA3B8', description: 'Mira pesada e pouca conversa.', templateIds: ['base-spirit-magixx', 'foil-spirit-sh1ro', 'foil-spirit-donk', 'base-spirit-tn1r', 'base-navi-b1t'] },
  { id: 'rota-da-seda', name: 'Rota da Seda', tag: 'MNG', color: '#D9342B', description: 'A Mongólia inteira num quinteto só.', templateIds: ['base-mongolz-blitz', 'foil-mongolz-910', 'base-mongolz-cobrazera', 'base-mongolz-nin9', 'base-mongolz-techno4k'] },
];
export const FEATURED_PER_ROTATION = 4;

export interface SquadBattlesWeek {
  week: string;
  points: number;
  wins: number;
  losses: number;
  claimed: boolean;
  /** Cresce a cada troca de elencos. */
  rotation: number;
  /** Dia da última troca. */
  day: string;
  squadIds: string[];
  /** O que já foi jogado nesta rotação. */
  played: Record<string, { difficulty: FeaturedDifficulty; won: boolean; points: number }>;
}

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

function rotate(state: UtState, week: string, rotation: number): string[] {
  return shuffle(makeRng(hashSeed(`${state.seed}-destaque-${week}-${rotation}`)), FEATURED_SQUADS).slice(0, FEATURED_PER_ROTATION).map((s) => s.id);
}

export function getSquadBattlesWeek(state: UtState, now = Date.now()): SquadBattlesWeek {
  const week = weekOf(now);
  if (state.featuredBattles?.week === week) return state.featuredBattles;
  return { week, points: 0, wins: 0, losses: 0, claimed: false, rotation: 1, day: dayOf(now), squadIds: rotate(state, week, 1), played: {} };
}

/** As cartas de um elenco em destaque, para a tela e para a partida. */
export const featuredCards = (squad: FeaturedSquad): UtCard[] => squad.templateIds.map((id, i) => createUtCard(getUtTemplate(id)!, 1 + i, `fs${i}`));

/** O elenco em destaque como adversário, no overall da dificuldade. */
export const featuredRival = (squad: FeaturedSquad, level: number): UtRival =>
  ({ id: `fs-${squad.id}`, name: squad.name, tag: squad.tag, color: squad.color, squad: featuredCards(squad), level });

/** Os elencos desta rotação, com o resultado de quem já foi jogado. */
export function getFeaturedSquads(state: UtState, now = Date.now()): (FeaturedSquad & { played: SquadBattlesWeek['played'][string] | null })[] {
  const w = getSquadBattlesWeek(state, now);
  return w.squadIds.flatMap((id) => FEATURED_SQUADS.filter((s) => s.id === id).map((s) => ({ ...s, played: w.played[id] ?? null })));
}

// ─── Ranking ─────────────────────────────────────────────────────────────────

const LEAGUE_SIZE = 50;

export interface SquadBattlesRow {
  position: number;
  clubName: string;
  points: number;
  isUser: boolean;
}

/** Cinquenta clubes: o seu e quarenta e nove da casa, com pontuação fixa da semana. */
export function squadBattlesRanking(state: UtState, now = Date.now()): SquadBattlesRow[] {
  const w = getSquadBattlesWeek(state, now);
  const rng = makeRng(hashSeed(`ranking-sb-${w.week}`));
  const house = Array.from({ length: LEAGUE_SIZE - 1 }, (_, i) => ({
    clubName: `${BOT_CLUBS[i % BOT_CLUBS.length][0]}${i < BOT_CLUBS.length ? '' : ` ${Math.floor(i / BOT_CLUBS.length) + 1}`}`,
    points: Math.round(45_000 * ((LEAGUE_SIZE - 1 - i) / LEAGUE_SIZE) ** 2 * (0.92 + rng() * 0.16)) + 100, isUser: false,
  }));
  return [...house, { clubName: state.clubName, points: w.points, isUser: true }]
    .sort((a, b) => b.points - a.points || Number(b.isUser) - Number(a.isUser)).map((row, i) => ({ ...row, position: i + 1 }));
}

export interface SquadBattlesTier {
  maxPosition: number;
  label: string;
  reward: UtReward;
}

/** Prêmio por posição final na liga, do topo para baixo. */
export const SQUAD_BATTLES_REWARDS: SquadBattlesTier[] = [
  { maxPosition: 1, label: 'Elite 1', reward: { coins: 35_000, packs: { MAJOR_FOIL: 2 }, draw: 'TOTW' } },
  { maxPosition: 3, label: 'Elite 2', reward: { coins: 25_000, packs: { MAJOR_FOIL: 1 }, draw: 'TOTW' } },
  { maxPosition: 6, label: 'Elite 3', reward: { coins: 18_000, packs: { MAJOR_FOIL: 1 }, evoTickets: 1 } },
  { maxPosition: 10, label: 'Ouro 1', reward: { coins: 15_000, packs: { MAJOR_FOIL: 1 } } },
  { maxPosition: 15, label: 'Ouro 2', reward: { coins: 11_000, packs: { OURO_RMR: 2 } } },
  { maxPosition: 20, label: 'Ouro 3', reward: { coins: 9_000, packs: { OURO_RMR: 1, BRONZE: 1 } } },
  { maxPosition: 25, label: 'Prata 1', reward: { coins: 8_000, packs: { OURO_RMR: 1 } } },
  { maxPosition: 30, label: 'Prata 2', reward: { coins: 6_000, packs: { BRONZE: 2 } } },
  { maxPosition: 36, label: 'Prata 3', reward: { coins: 5_000, packs: { BRONZE: 2 } } },
  { maxPosition: 42, label: 'Bronze 1', reward: { coins: 4_000, packs: { BRONZE: 1 } } },
  { maxPosition: 47, label: 'Bronze 2', reward: { coins: 3_500, packs: { BRONZE: 1 } } },
  { maxPosition: LEAGUE_SIZE, label: 'Bronze 3', reward: { coins: 3_000, packs: { BRONZE: 1 } } },
];

export interface SquadBattlesStanding {
  position: number;
  points: number;
  tier: SquadBattlesTier;
  next: SquadBattlesTier | null;
  /** Pontos de quem segura a última vaga da faixa atual e da próxima. */
  floor: number;
  ceiling: number | null;
  toNext: number;
  claimed: boolean;
  resetsAt: number;
}

/** Faixa atual e quanto falta para a de cima. A pontuação da casa é fixa na semana, então a conta é exata. */
export function squadBattlesStanding(state: UtState, now = Date.now()): SquadBattlesStanding {
  const w = getSquadBattlesWeek(state, now);
  const ranking = squadBattlesRanking(state, now);
  const { position } = ranking.find((r) => r.isUser)!;
  const house = ranking.filter((r) => !r.isUser);
  const index = SQUAD_BATTLES_REWARDS.findIndex((t) => position <= t.maxPosition);
  const next = SQUAD_BATTLES_REWARDS[index - 1] ?? null;
  // Empate é do usuário: basta alcançar quem hoje ocupa a última vaga da faixa.
  const entry = (t: SquadBattlesTier) => house[t.maxPosition - 1]?.points ?? 0;
  const ceiling = next && entry(next);
  return {
    position, points: w.points, tier: SQUAD_BATTLES_REWARDS[index], next, floor: entry(SQUAD_BATTLES_REWARDS[index]), ceiling,
    toNext: ceiling === null ? 0 : Math.max(0, ceiling - w.points), claimed: w.claimed, resetsAt: nextWeekReset(now),
  };
}

function payWeek(state: UtState, w: SquadBattlesWeek, now: number) {
  const position = squadBattlesRanking({ ...state, featuredBattles: w }, Date.parse(`${w.day}T12:00:00Z`)).find((r) => r.isUser)!.position;
  const tier = SQUAD_BATTLES_REWARDS.find((r) => position <= r.maxPosition)!;
  return { position, tier, ...grantReward(state, tier.reward, `sb-${w.week}`, now) };
}

/** Semana nova: o prêmio esquecido da passada entra no clube. Na mesma semana, só garante que a rotação está no save. */
export function enterBattlesWeek(state: UtState, now: number): UtState {
  const old = state.featuredBattles;
  const paid = old && old.week !== weekOf(now) && !old.claimed && old.points > 0 ? payWeek(state, old, now).state : state;
  return { ...paid, featuredBattles: getSquadBattlesWeek(state, now) };
}

/** Os quatro adversários calibrados pontuam na mesma liga dos elencos em destaque. */
export function addSquadBattlePoints(state: UtState, points: number, won: boolean, now: number): UtState {
  const rolled = enterBattlesWeek(state, now);
  const w = rolled.featuredBattles!;
  return { ...rolled, featuredBattles: { ...w, points: w.points + points, wins: w.wins + Number(won), losses: w.losses + Number(!won) } };
}

/** Quatro elencos novos: uma vez por dia, ou assim que os quatro forem jogados. */
export function refreshFeaturedSquads(state: UtState, now = Date.now()): UtResult {
  const w = getSquadBattlesWeek(state, now);
  const spent = w.squadIds.every((id) => w.played[id]);
  if (!spent && w.day === dayOf(now)) return { state, ok: false, message: 'Jogue os quatro elencos ou volte amanhã.' };
  const rotation = w.rotation + 1;
  return {
    state: { ...enterBattlesWeek(state, now), featuredBattles: { ...w, rotation, day: dayOf(now), squadIds: rotate(state, w.week, rotation), played: {} } }, ok: true, message: 'Novos elencos em destaque.',
  };
}

/** O clube com elenco por jogar: quem já jogou os quatro entra na rotação seguinte. */
export const enterBattles = (state: UtState, now = Date.now()): UtState =>
  (getFeaturedSquads(state, now).some((s) => !s.played) ? state : refreshFeaturedSquads(state, now).state);

// ─── Partida ─────────────────────────────────────────────────────────────────

/** O id da partida sem o sorteio que o servidor põe depois do `#`: é por ele que o save acha a batalha. */
export const localId = (matchId: string): string => matchId.split('#')[0];

/**
 * A batalha dentro do id, sem a semente do save. A mesma conta em outro aparelho recebe a partida que já estava aberta no primeiro, com
 * a semente dele no nome.
 */
export const battleKey = (matchId: string): string => localId(matchId).replace(/^(fsb|ut)-\d+-/, '');

const squadPrefix = (w: SquadBattlesWeek) => `${w.week}-${w.rotation}-`;

/** Partida para assistir no 3D. Guarde em state.liveMatch e feche com finishUtMatch. null se o elenco já foi jogado. */
export function createFeaturedMatch(state: UtState, squadId: string, difficulty: FeaturedDifficulty, mapId: MapId, now = Date.now(), id?: string): LiveMatchState | null {
  const w = getSquadBattlesWeek(state, now);
  const featured = getFeaturedSquads(state, now).find((s) => s.id === squadId);
  const info = FEATURED_DIFFICULTIES.find((d) => d.id === difficulty);
  if (!featured || featured.played || !info) return null;
  return buildUtMatch({
    id: id ?? `fsb-${state.seed}-${squadPrefix(w)}${squadId}.${difficulty}`, mapId, stageLabel: `SQUAD BATTLES • ${info.label.toUpperCase()}`, squad: getActiveSquad(state),
    context: chemistryContext(state), rival: featuredRival(featured, info.level), elo: state.elo, now,
  });
}

/** Vitória vale mil pontos, cada round de saldo soma quarenta, e a dificuldade multiplica tudo. */
export const featuredPoints = (won: boolean, scoreUser: number, scoreOpponent: number, multiplier: number): number =>
  Math.round((won ? 1_000 + (scoreUser - scoreOpponent) * 40 : 200 + scoreUser * 20) * multiplier);

/** O que a vitória paga: moedas, e pontos na liga na conta de um 13 a 7. */
export const featuredPay = (multiplier: number) => ({ coins: Math.round(900 * multiplier), points: featuredPoints(true, 13, 7, multiplier) });

export function finishFeaturedMatch(state: UtState, match: LiveMatchState, now = Date.now()): UtMatchResult {
  // A partida pode ter começado antes da virada da semana: vale a semana do save.
  const key = battleKey(match.id), w = state.featuredBattles && key.startsWith(squadPrefix(state.featuredBattles)) ? state.featuredBattles : getSquadBattlesWeek(state, now);
  const prefix = squadPrefix(w);
  const [squadId, level] = key.slice(prefix.length).split('.');
  const info = FEATURED_DIFFICULTIES.find((d) => d.id === level);
  if (!key.startsWith(prefix) || !match.finished || !info || !w.squadIds.includes(squadId) || w.played[squadId]) return refuseMatch(state, 'Esta partida não vale pontos.');
  const won = match.winner === 'USER';
  const points = featuredPoints(won, getUserScore(match), getOpponentScore(match), info.multiplier);
  const settled = settleUtMatch(state, match, 'SQUAD_BATTLE', { coins: won ? featuredPay(info.multiplier).coins : Math.round(500 * info.multiplier), points: won ? Math.round(5 * info.multiplier) : 1 }, now);
  const next: SquadBattlesWeek = {
    ...w, points: w.points + points, wins: w.wins + Number(won), losses: w.losses + Number(!won), played: { ...w.played, [squadId]: { difficulty: info.id, won, points } },
  };
  // Se a semana virou no meio, enterBattlesWeek paga a antiga já com esta partida na próxima ação.
  const base = w.week === state.featuredBattles?.week ? settled.state : enterBattlesWeek(settled.state, now);
  return { ...settled, state: { ...base, featuredBattles: next }, message: `${settled.message} ${points.toLocaleString('pt-BR')} pontos no ranking.` };
}

export const playSquadBattleMatch = (state: UtState, squadId: string, difficulty: FeaturedDifficulty, meta: MapMeta, now = Date.now()): UtMatchResult =>
  playUtMatch(state, createFeaturedMatch(state, squadId, difficulty, meta.map as MapId, now), meta, (s, m) => finishFeaturedMatch(s, m, now));

/** Fecha a semana na posição atual. Quem esquecer recebe sozinho quando a semana virar. */
export function claimSquadBattlesReward(state: UtState, now = Date.now()): UtResult<{ cards: UtCard[]; position: number | null }> {
  const refuse = (message: string) => ({ state, ok: false, message, cards: [], position: null });
  const w = getSquadBattlesWeek(state, now);
  if (w.claimed) return refuse('O prêmio desta semana já foi resgatado.');
  if (!w.points) return refuse('Jogue ao menos um elenco em destaque nesta semana.');
  const paid = payWeek(state, w, now);
  return {
    state: { ...paid.state, featuredBattles: { ...w, claimed: true } }, ok: true, cards: paid.cards, position: paid.position,
    message: `${paid.position}º lugar, ${paid.tier.label}: ${describeReward(paid.tier.reward)}.`,
  };
}
