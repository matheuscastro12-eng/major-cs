// Organizações que já tiveram time e hoje não têm. Quem são, quando saíram e as fontes ficam em scripts/dormant-orgs.json.
import { boardExpectationFor, buildWinrates, CUSTOM_START_POINTS, getClubById, REAL_CLUBS } from './realTeams.ts';
import type { RealClub, RegionId } from './realTeams.ts';

/** Como a org volta: gigante adormecida, a que a torcida não esqueceu, a que tem conta para pagar e o projeto pequeno. */
export type ComebackTemper = 'GIGANTE' | 'SAUDADE' | 'DIVIDA' | 'PROJETO';

/** Até onde ela foi: 1 = título, 2 = final, 4 = semifinal, 8 = quartas, 0 = esteve lá. */
export type FeatPlace = 0 | 1 | 2 | 4 | 8;
export interface PastFeat { place: FeatPlace; event: string; year: number; major?: true }

/** O que o passado põe na mesa no dia da volta. */
export interface ComebackTerms {
  cashK: number;
  sponsorK: number;
  /** Torcida, 0..100. */
  fans: number;
  /** Confiança da diretoria, 0..100. */
  board: number;
  /** Posição que a diretoria pede em duas temporadas. */
  rank: number;
  /** O máximo que os donos põem do bolso para trazer uma line inteira. */
  backK: number;
  debt?: { monthK: number; months: number };
}
export const COMEBACK: Record<ComebackTemper, ComebackTerms> = {
  GIGANTE: { cashK: 1500, sponsorK: 104, fans: 72, board: 52, rank: 40, backK: 1300 },
  SAUDADE: { cashK: 640, sponsorK: 62, fans: 80, board: 62, rank: 60, backK: 600 },
  DIVIDA: { cashK: 760, sponsorK: 66, fans: 60, board: 58, rank: 60, backK: 400, debt: { monthK: 18, months: 12 } },
  PROJETO: { cashK: 280, sponsorK: 40, fans: 48, board: 72, rank: 75, backK: 350 },
};

export interface DormantOrg {
  id: string;
  name: string;
  tag: string;
  region: RegionId;
  country: string;
  colors: [primary: string, secondary: string, accent: string];
  temper: ComebackTemper;
  /** Ano em que o time saiu de cena. */
  left: number;
  /** O maior primeiro. */
  feats: PastFeat[];
}

type Row = [id: string, name: string, tag: string, region: RegionId, country: string, colors: DormantOrg['colors'], temper: ComebackTemper, left: number, feats: [place: FeatPlace, event: string, year: number, major?: true][]];
const ROWS: Row[] = [
  ['skgaming', 'SK Gaming', 'SK', 'EU', 'DE', ['#1c2f6b', '#0b1020', '#ffffff'], 'GIGANTE', 2018, [[1, 'ESL One Cologne', 2016, true]]],
  ['cloud9', 'Cloud9', 'C9', 'NA', 'US', ['#00aeef', '#0a1a26', '#ffffff'], 'GIGANTE', 2025, [[1, 'ELEAGUE Major Boston', 2018, true]]],
  ['optic', 'OpTic Gaming', 'OPTC', 'NA', 'US', ['#8dc63f', '#10160a', '#ffffff'], 'GIGANTE', 2019, [[1, 'ELEAGUE Season 2', 2016]]],
  ['evilgeniuses', 'Evil Geniuses', 'EG', 'NA', 'US', ['#0c2340', '#08111f', '#d7e0ea'], 'GIGANTE', 2023, [[1, 'ESL One New York', 2019]]],
  ['gambit', 'Gambit', 'GMB', 'CIS', 'RU', ['#d8232a', '#141414', '#ffffff'], 'SAUDADE', 2022, [[1, 'PGL Major Kraków', 2017, true], [1, 'Acer Predator Masters 3', 2016]]],
  ['ldlc', 'LDLC', 'LDLC', 'EU', 'FR', ['#0a6ebd', '#0c1622', '#ffffff'], 'SAUDADE', 2023, [[1, 'DreamHack Winter', 2014, true], [1, 'ESWC', 2015], [1, 'ESWC', 2017]]],
  ['immortals', 'Immortals', 'IMT', 'NA', 'US', ['#00a79d', '#0c1717', '#ffffff'], 'SAUDADE', 2018, [[2, 'PGL Major Kraków', 2017, true], [1, 'DreamHack Summer', 2016], [1, 'Northern Arena', 2016]]],
  ['north', 'North', 'NOR', 'EU', 'DK', ['#1d3c6e', '#0d1420', '#f0c04a'], 'SAUDADE', 2021, [[1, 'DreamHack Masters Stockholm', 2018]]],
  ['complexity', 'Complexity', 'COL', 'NA', 'US', ['#1f4e9e', '#0c1424', '#ffffff'], 'SAUDADE', 2025, [[2, 'IEM Sydney', 2023]]],
  ['hellraisers', 'HellRaisers', 'HR', 'CIS', 'UA', ['#e2231a', '#16100f', '#ffffff'], 'SAUDADE', 2022, [[8, 'FACEIT Major London', 2018, true]]],
  ['redcanids', 'RED Canids', 'RED', 'BR/SA', 'BR', ['#D50F25', '#15050A', '#FFFFFF'], 'SAUDADE', 2026, [[0, 'StarLadder Budapest Major', 2025, true], [0, 'IEM Rio', 2026]]],
  ['fluxo', 'Fluxo', 'FLX', 'BR/SA', 'BR', ['#8A2BE2', '#12081C', '#F2F0EA'], 'SAUDADE', 2026, [[1, 'BetBoom RUSH B! Summit Season 4', 2026]]],
  ['titan', 'Titan', 'TITAN', 'EU', 'FR', ['#1b5fa8', '#0b1420', '#ffffff'], 'SAUDADE', 2016, [[1, 'DreamHack Invitational', 2014], [1, 'Gamers Assembly', 2015]]],
  ['spacesoldiers', 'Space Soldiers', 'SPACE', 'EU', 'TR', ['#c9202c', '#140d0e', '#ffffff'], 'SAUDADE', 2018, [[1, 'DreamHack Open Austin', 2018], [2, 'WESG', 2017]]],
  ['ence', 'ENCE', 'ENCE', 'EU', 'FI', ['#F2F2F2', '#111315', '#3E8EDE'], 'DIVIDA', 2026, [[2, 'IEM Katowice Major', 2019, true]]],
  ['og', 'OG', 'OG', 'EU', 'DK', ['#0f2a4a', '#0a1018', '#e8ebf0'], 'DIVIDA', 2026, [[2, 'Flashpoint Season 2', 2020], [2, 'IEM Summer', 2021]]],
  ['cphflames', 'Copenhagen Flames', 'CPHF', 'EU', 'DK', ['#f26522', '#17100c', '#ffffff'], 'DIVIDA', 2023, [[8, 'PGL Major Antwerp', 2022, true], [0, 'PGL Major Stockholm', 2021, true]]],
  ['godsent', 'GODSENT', 'GOD', 'EU', 'SE', ['#c9a227', '#14120c', '#ffffff'], 'DIVIDA', 2025, [[1, 'Europe Minor', 2016], [0, 'PGL Major Stockholm', 2021, true]]],
  ['sprout', 'Sprout', 'SPR', 'EU', 'DE', ['#5bb947', '#0f170d', '#ffffff'], 'DIVIDA', 2024, [[0, 'IEM Rio Major', 2022, true], [0, 'ELEAGUE Major Boston', 2018, true]]],
  ['avangar', 'AVANGAR', 'AVG', 'CIS', 'KZ', ['#e5b217', '#15130b', '#ffffff'], 'PROJETO', 2019, [[2, 'StarLadder Berlin Major', 2019, true], [1, 'BLAST Pro Series Moscow', 2019]]],
  ['renegades', 'Renegades', 'RNG', 'ASIA', 'AU', ['#e4572e', '#141210', '#ffffff'], 'PROJETO', 2022, [[4, 'StarLadder Berlin Major', 2019, true], [1, 'IEM Fall Oceania', 2021]]],
  ['apeks', 'Apeks', 'APK', 'EU', 'NO', ['#e6007e', '#160a12', '#ffffff'], 'PROJETO', 2024, [[4, 'BLAST Paris Major', 2023, true]]],
  ['oddik', 'ODDIK', 'ODK', 'BR/SA', 'BR', ['#F26B21', '#170C06', '#FFFFFF'], 'PROJETO', 2026, [[2, 'FERJEE Esports Finals', 2025]]],
  ['keyd', 'Keyd Stars', 'KEYD', 'BR/SA', 'BR', ['#5d2e8c', '#110b18', '#ffffff'], 'PROJETO', 2026, [[1, 'CCT Season 3 South America Series #9', 2025], [2, 'CBCS Masters', 2025]]],
];
export const DORMANT_ORGS: DormantOrg[] = ROWS.map(([id, name, tag, region, country, colors, temper, left, feats]) => ({
  id, name, tag, region, country, colors, temper, left, feats: feats.map(([place, event, year, major]) => ({ place, event, year, ...(major && { major }) })),
}));
export const dormantOrg = (id: string | null | undefined): DormantOrg | undefined => DORMANT_ORGS.find((o) => o.id === id);

/** O escudo de verdade entra aqui, e só aqui: id da org → arquivo em public. Sem arquivo, vale o desenhado com a sigla e as cores. */
const CRESTS: Record<string, string> = {
  cloud9: '/logos/cloud9.png', apeks: '/logos/apeks.png', gambit: '/logos/gambit.jpg',
  ...Object.fromEntries(['skgaming', 'optic', 'evilgeniuses', 'ldlc', 'immortals', 'north', 'complexity', 'cphflames', 'godsent', 'sprout', 'renegades', 'titan', 'spacesoldiers'].map((id) => [id, `/logos/org-${id}.webp`])),
};
export const dormantCrest = (id: string): string | undefined => CRESTS[id] ?? getClubById(id)?.logoUrl;

/** O quanto a camisa pesa numa conversa, 0..14: o maior feito, que vale mais se foi num Major. */
export function prestigeOf({ feats: [best] }: DormantOrg): number {
  const base = best.place === 1 ? 9 : best.place === 2 ? 7 : best.place ? 5 : 3;
  return base + (best.major ? Math.round(base / 2) : 0);
}

/** A org de volta, no pé do ranking e sem ninguém no elenco. */
export function wakeOrg(org: DormantOrg): RealClub {
  const { cashK, sponsorK } = COMEBACK[org.temper];
  const rank = REAL_CLUBS.filter((c) => c.vrsPoints >= CUSTOM_START_POINTS).length + 1;
  const logoUrl = dormantCrest(org.id);
  return {
    id: org.id, name: org.name, tag: org.tag, tier: 3, region: org.region, country: org.country, ...(logoUrl && { logoUrl }),
    primaryColor: org.colors[0], secondaryColor: org.colors[1], accentColor: org.colors[2],
    vrsRank: rank, vrsPoints: CUSTOM_START_POINTS, balanceK: cashK, monthlySponsorK: sponsorK, boardExpectation: boardExpectationFor(rank, false),
    mapWinrates: buildWinrates(org.id, 70), form: [], rosterSource: 'HISTORICO', players: [], building: true,
  };
}
