// Corrida do Top 20 da HLTV e do MVP do Major. Os rivais são os titulares reais dos clubes de elite.
import { weightedIndex } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { FORMER_CLUBS, REAL_CLUBS } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import { opensTwoWeeks } from '../../data/tournaments.ts';
import type { Tournament } from '../../data/tournaments.ts';
import { clamp } from '../career.ts';
import type {
  HltvRaceEntry, HltvRaceTally, HltvRaceView, HltvRival, MajorMvpEntry, SoloCareerState, SoloClubStanding, SoloMatchRecord,
} from './types.ts';

const RACE_SIZE = 70;
/** Quanto uma partida vale na corrida, pelo nível do campeonato. */
const TIER_WEIGHT = { 1: 1, 2: 0.75, 3: 0.5 } as const;

const round2 = (v: number) => Math.round(v * 100) / 100;

export const emptyTally = (): HltvRaceTally => ({
  weeks: 0, weight: 0, ratingSum: 0, impactSum: 0, trophyPoints: 0, mvps: 0, majorWeeks: 0, majorRatingSum: 0,
});

const STARTERS: { player: RealPlayer; club: RealClub }[] = REAL_CLUBS
  .flatMap((club) => club.players.filter((p) => p.isStarter).map((player) => ({ player, club })))
  .sort((a, b) => b.player.overall - a.player.overall || a.player.id.localeCompare(b.player.id))
  .slice(0, RACE_SIZE);
/** Todo mundo que um save pode citar, inclusive de clube que já saiu do circuito. */
const BY_ID = new Map([...FORMER_CLUBS, ...REAL_CLUBS].flatMap((club) => club.players.map((player) => [player.id, { player, club }] as const)));

export const createRace = (): HltvRival[] => STARTERS.map(({ player }) => ({ playerId: player.id, ...emptyTally() }));

/** A corrida de um save antigo: quem não existe mais sai, e entra o próximo da fila com a conta zerada. */
export function repairRace(race: HltvRival[]): HltvRival[] {
  const known = race.filter((r) => BY_ID.has(r.playerId));
  if (known.length === race.length) return race;
  const inside = new Set(known.map((r) => r.playerId));
  return [...known, ...createRace().filter((r) => !inside.has(r.playerId))].slice(0, Math.max(race.length, known.length));
}

/** Soma uma semana de jogo. O Major pesa mais em tudo. */
export function tallyWeek<T extends HltvRaceTally>(
  tally: T, tournament: Pick<Tournament, 'tier' | 'kind'>, rating: number, impact: number,
): T {
  const major = tournament.kind === 'MAJOR';
  const weight = TIER_WEIGHT[tournament.tier] * (major ? 1.6 : 1);
  return {
    ...tally,
    weeks: tally.weeks + 1, weight: tally.weight + weight,
    ratingSum: tally.ratingSum + rating * weight, impactSum: tally.impactSum + impact * weight,
    majorWeeks: tally.majorWeeks + Number(major), majorRatingSum: tally.majorRatingSum + (major ? rating : 0),
  };
}

export const trophyPointsFor = (t: Pick<Tournament, 'tier' | 'kind' | 'lan'>): number =>
  (t.kind === 'MAJOR' ? 12 : t.tier === 1 ? 6 : t.tier === 2 ? 2 : 0.5) * (t.lan ? 1 : 0.6);

export interface RivalWeek {
  race: HltvRival[];
  /** Campeonato de elite da semana, se houve. */
  event: Tournament | null;
  /** Clube campeão. null em semana sem título (primeira semana de evento longo, pausa). */
  championId: string | null;
  mvpId: string | null;
}

/** Resultado do usuário no evento de elite da semana, quando ele estava lá. */
export interface UserEliteRun {
  playerId: string;
  clubId: string;
  champion: boolean;
  /** Da semana, ou a média da campanha no Major. */
  rating: number;
}

/** Uma semana dos rivais: ratings, campeão e MVP. O campeão sai do sorteio pesado pelo ranking se não for o usuário. */
export function advanceRivals(
  race: HltvRival[], tournaments: Tournament[], clubs: SoloClubStanding[], user: UserEliteRun | null, rng: Rng,
): RivalWeek {
  const event = tournaments.find((t) => t.kind === 'MAJOR') ?? tournaments.find((t) => t.tier === 1 && t.kind !== 'PAUSA') ?? null;
  if (!event) return { race, event: null, championId: null, mvpId: null };
  const invited = new Set(clubs.filter((c) => c.vrsRank <= 20).map((c) => c.id));
  const weekRating = new Map<string, number>();
  const played = race.map((r) => {
    const { player, club } = BY_ID.get(r.playerId)!;
    const rating = clamp(player.stats.rating + (rng() + rng() + rng() - 1.5) * 0.28, 0.6, 1.75);
    weekRating.set(r.playerId, rating);
    // Quem não é convidado joga um evento menor, que vale menos.
    return tallyWeek(r, invited.has(club.id) ? event : { tier: 2, kind: 'LIGA' }, rating, clamp(player.stats.impact + (rng() - 0.5) * 0.3, 0.5, 1.9));
  });
  if (opensTwoWeeks(event)) return { race: played, event, championId: null, mvpId: null };

  // Quem perdeu a partida da semana não pode ser campeão.
  const field = clubs.filter((c) => c.vrsRank <= 16 && c.id !== user?.clubId);
  const championId = user?.champion ? user.clubId : field[weightedIndex(rng, field.map((c) => 1.35 ** (16 - c.vrsRank)))].id;
  const winners = played.filter((r) => BY_ID.get(r.playerId)!.club.id === championId);
  const campaign = (r: HltvRival) => (event.kind === 'MAJOR' && r.majorWeeks ? r.majorRatingSum / r.majorWeeks : weekRating.get(r.playerId)!);
  const [best] = [...winners].sort((a, b) => campaign(b) - campaign(a));
  const userIsMvp = !!user?.champion && (!best || user.rating >= campaign(best));
  const points = trophyPointsFor(event);
  return {
    event, championId, mvpId: userIsMvp ? user!.playerId : best?.playerId ?? null,
    race: played.map((r) => (winners.includes(r)
      ? { ...r, trophyPoints: r.trophyPoints + points, mvps: r.mvps + Number(r === best && !userIsMvp) } : r)),
  };
}

/** Média puxada para baixo com poucas semanas jogadas: um mês bom não é um ano bom. */
function toEntry(
  t: HltvRaceTally, who: Pick<HltvRaceEntry, 'playerId' | 'nick' | 'nationality' | 'clubId' | 'isUser'>, seasonWeek: number,
): HltvRaceEntry {
  const rating = t.weight ? t.ratingSum / t.weight : 0;
  const impact = t.weight ? t.impactSum / t.weight : 0;
  const presence = clamp(t.weight / Math.max(3, seasonWeek * 0.75), 0, 1);
  const performance = Math.max(0, (rating - 0.85) * 130 + (impact - 0.85) * 40);
  return {
    ...who, rank: 0, rating: round2(rating), impact: round2(impact), trophyPoints: round2(t.trophyPoints), mvps: t.mvps,
    score: round2(performance * presence + t.trophyPoints + t.mvps * 5),
  };
}

const byScore = (a: HltvRaceEntry, b: HltvRaceEntry) => b.score - a.score || Number(b.isUser) - Number(a.isUser);

/** Ao vivo: muda a cada semana com o rating, o impacto e os títulos da temporada. Sem jogo ainda, a lista sai dos números de carreira. */
export function computeHltvRace(state: SoloCareerState): HltvRaceView {
  const basis = state.race.some((r) => r.weeks) ? 'TEMPORADA' : 'CARREIRA';
  const mine = toEntry(state.seasonStats, {
    playerId: state.player.id, nick: state.player.nick, nationality: state.player.nationality,
    clubId: state.contract?.clubId ?? null, isUser: true,
  }, state.week);
  const eligible = state.seasonStats.weeks >= Math.max(2, Math.floor(state.week * 0.3));
  const rivals = state.race.map((r) => {
    const { player, club } = BY_ID.get(r.playerId)!;
    const tally = basis === 'TEMPORADA' ? r : tallyWeek(r, { tier: 1, kind: 'LIGA' }, player.stats.rating, player.stats.impact);
    return toEntry(tally, { playerId: player.id, nick: player.nick, nationality: player.nationality, clubId: club.id, isUser: false }, state.week);
  });
  // Sem temporada para contar, a ordem é a do número que a lista mostra.
  const order = basis === 'TEMPORADA' ? byScore : (a: HltvRaceEntry, b: HltvRaceEntry) => b.rating - a.rating || byScore(a, b);
  const ranked = (eligible ? [...rivals, mine] : rivals).sort(order).map((e, i) => ({ ...e, rank: i + 1 }));
  const user = ranked.find((e) => e.isUser)
    ?? { ...mine, rank: rivals.filter((r) => r.score > mine.score).length + 1 };
  const top20 = ranked.slice(0, 20);
  return { basis, top20, user, eligible, gapToTop20: eligible && user.rank <= 20 ? 0 : round2(Math.max(0, top20[19].score - user.score)) };
}

/** Os dez melhores do Major que está valendo. Vazia antes do primeiro Major da temporada. */
export function computeMajorMvpRace(state: SoloCareerState): MajorMvpEntry[] {
  const entries = state.race.filter((r) => r.majorWeeks).map((r) => {
    const { player, club } = BY_ID.get(r.playerId)!;
    return { playerId: player.id, nick: player.nick, clubId: club.id, rating: r.majorRatingSum / r.majorWeeks, isUser: false };
  });
  const { seasonStats: mine, player, contract } = state;
  if (mine.majorWeeks) {
    entries.push({ playerId: player.id, nick: player.nick, clubId: contract?.clubId ?? '', rating: mine.majorRatingSum / mine.majorWeeks, isUser: true });
  }
  return entries.sort((a, b) => b.rating - a.rating).slice(0, 10).map((e, i) => ({ ...e, rank: i + 1, rating: round2(e.rating) }));
}

/** Rating que rende menção de EVP num mata-mata de Tier 1 ou 2. */
export const EVP_AT = 1.3;
/** O jogo da semana valeu EVP: foi longe, jogou muito e o MVP foi de outra pessoa. No Major, vale a campanha. Um por campeonato e temporada. */
export function isSoloEvp(state: SoloCareerState, r: SoloMatchRecord | undefined, mvpId: string | null): boolean {
  if (!r?.clubId || r.fixture.kind !== 'OFICIAL' || r.fixture.tier > 2 || r.fixture.phase === 'GRUPOS' || mvpId === state.player.id) return false;
  const { majorWeeks, majorRatingSum } = state.seasonStats;
  const rating = r.fixture.tournamentKind === 'MAJOR' && majorWeeks ? majorRatingSum / majorWeeks : r.rating;
  return rating >= EVP_AT && !state.awards.some((a) => a.kind === 'EVP_EVENTO' && a.season === state.season && a.label === r.fixture.tournamentName);
}
