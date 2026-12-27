// O clube do jeito da pessoa: o escudo e as cores que ela escolheu, no lugar dos de sempre. Só aparência: nada aqui mexe em jogo.
import type { CrestLook } from '../../data/crest.ts';
import { dormantCrest, dormantOrg } from '../../data/dormantOrgs.ts';
import { getClubById } from '../../data/realTeams.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { FmCareerState } from './types.ts';

export interface ClubDress { primaryColor: string; secondaryColor: string; accentColor: string; crest: CrestLook }

function wear(state: FmCareerState, change: (club: RealClub) => RealClub): FmCareerState {
  const clubs = state.clubs.map((c) => (c.id === state.userClubId ? change(c) : c));
  const { primaryColor, secondaryColor } = clubs.find((c) => c.id === state.userClubId)!;
  const { hall } = state.immersion;
  // A camisa que o clube veste hoje também muda no hall e nos replays dele.
  const jerseys = hall.jerseys.map((j) => (j.clubId === state.userClubId ? { ...j, primaryColor, secondaryColor } : j));
  return { ...state, clubs, immersion: { ...state.immersion, hall: { ...hall, jerseys } } };
}

/** A logo que o clube já tinha antes da carreira. Ela não sai: quem dirige esse clube muda só as cores. */
export const ownLogo = (clubId: string): string | undefined => getClubById(clubId)?.logoUrl ?? (dormantOrg(clubId) ? dormantCrest(clubId) : undefined);

export const dressClub = (state: FmCareerState, { primaryColor, secondaryColor, accentColor, crest }: ClubDress): FmCareerState =>
  wear(state, (c) => ({ ...c, primaryColor, secondaryColor, accentColor, ...(ownLogo(c.id) ? { crest: undefined, logoUrl: ownLogo(c.id) } : { crest: { ...crest }, logoUrl: undefined }) }));

/** Clube que existia antes da carreira volta ao escudo e às cores dele. O criado pela pessoa perde só o desenho. */
export function undressClub(state: FmCareerState): FmCareerState {
  const base = getClubById(state.userClubId), org = dormantOrg(state.userClubId);
  return wear(state, (dressed) => {
    const c = { ...dressed, crest: undefined };
    return base ? { ...c, primaryColor: base.primaryColor, secondaryColor: base.secondaryColor, accentColor: base.accentColor, logoUrl: base.logoUrl }
    : org ? { ...c, primaryColor: org.colors[0], secondaryColor: org.colors[1], accentColor: org.colors[2], logoUrl: dormantCrest(c.id) } : c;
  });
}
