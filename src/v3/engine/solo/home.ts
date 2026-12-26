// Jogar em casa: a arena do país do jogador torce por ele. É o que faz o país escolhido na criação pesar na partida.
import { SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { VenueThemeId } from '../../data/tournaments.ts';
import type { VenueContext } from '../../types.ts';
import type { SoloPlayer } from './types.ts';

/** O país de cada sede. O circuito online não tem arquibancada. */
const COUNTRY: Record<Exclude<VenueThemeId, 'bootcamp'>, string> = {
  rio: 'BR', katowice: 'PL', cologne: 'DE', copenhagen: 'DK', austin: 'US', shanghai: 'CN', budapest: 'HU', riyadh: 'SA', malta: 'MT',
  cluj: 'RO', astana: 'KZ', belgrade: 'RS', gaia: 'PT', buenosAires: 'AR',
};
export const isHomeVenue = (nation: string, venue: VenueThemeId): boolean => venue !== 'bootcamp' && COUNTRY[venue] === nation;

/** Pontos de acerto que a arena tira de cada momento de quem vem de fora. */
export const STAGE_PRESSURE = { BAIXA: 0, MEDIA: 1, ALTA: 4, MAXIMA: 7 };
/** A parte que vira empurrão em casa ou com Pulso de Palco. Com os dois, ela vale em dobro. */
export const STAGE_PUSH = 0.5;
/** O que a arena soma (ou tira) no acerto de cada momento deste jogador. */
export function stagePoints(player: Pick<SoloPlayer, 'nationality' | 'perks'>, at: Pick<VenueContext, 'venueId' | 'pressure'> | undefined): number {
  if (!at) return 0;
  const weight = STAGE_PRESSURE[at.pressure],
    pushes = Number(isHomeVenue(player.nationality, at.venueId)) + Number(player.perks.includes('PULSO_PALCO'));
  return pushes ? weight * STAGE_PUSH * pushes : 0 - weight;
}

export interface HomeEvent {
  name: string;
  week: number;
  /** Quanto a torcida soma nele, e quanto a mesma arena tira de quem vem de fora. */
  push: number;
  toll: number;
}
/** Os torneios de arena cheia no país dele, do que mais pesa ao que menos pesa. As duas semanas de um mesmo evento contam uma vez. */
export function homeEvents(nation: string): HomeEvent[] {
  const found = new Map<string, HomeEvent>();
  for (const { week, tournaments } of SEASON_CALENDAR)
    for (const { name, venue, pressure } of tournaments) {
      const toll = STAGE_PRESSURE[pressure];
      if (toll >= STAGE_PRESSURE.ALTA && isHomeVenue(nation, venue) && !found.has(name)) found.set(name, { name, week, push: toll * STAGE_PUSH, toll });
    }
  return [...found.values()].sort((a, b) => b.toll - a.toll || a.week - b.week);
}
