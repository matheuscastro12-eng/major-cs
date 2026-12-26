// Os Majors de CS que os clubes do jogo já tinham ganho antes da carreira começar, do mais novo ao mais antigo. Só o fato: evento, ano e clube.
// Conferido em 26/12/2026 na Wikipédia ("Counter-Strike Major Championships") e na lista de campeões da Strafe. Ficam de fora os quatro
// de organizações que não estão no circuito: LDLC (2014), SK Gaming (2016), Gambit (2017) e Cloud9 (2018).
import type { RealClub } from './realTeams.ts';

export interface RealMajor {
  event: string;
  year: number;
  clubId: string;
  /** Com que nome a mesma organização jogou. */
  as?: string;
  /** Vale só com este nome: no save antigo, o mesmo id é de outra organização. */
  only?: string;
}

export const REAL_MAJORS: RealMajor[] = [
  { event: 'PGL Singapore', year: 2026, clubId: 'furia' },
  { event: 'IEM Cologne', year: 2026, clubId: 'falcons' },
  { event: 'StarLadder Budapest', year: 2025, clubId: 'vitality' },
  { event: 'BLAST.tv Austin', year: 2025, clubId: 'vitality' },
  { event: 'Perfect World Shanghai', year: 2024, clubId: 'spirit' },
  { event: 'PGL Copenhagen', year: 2024, clubId: 'navi' },
  { event: 'BLAST.tv Paris', year: 2023, clubId: 'vitality' },
  // Nome neutro da Virtus.pro naquele ano.
  { event: 'IEM Rio', year: 2022, clubId: 'virtuspro', as: 'Outsiders' },
  { event: 'PGL Antwerp', year: 2022, clubId: 'faze' },
  { event: 'PGL Stockholm', year: 2021, clubId: 'navi' },
  { event: 'StarLadder Berlin', year: 2019, clubId: 'astralis' },
  { event: 'IEM Katowice', year: 2019, clubId: 'astralis' },
  { event: 'FACEIT London', year: 2018, clubId: 'astralis' },
  { event: 'ELEAGUE Atlanta', year: 2017, clubId: 'astralis' },
  { event: 'MLG Columbus', year: 2016, clubId: 'luminosity' },
  // A Envy de hoje é a mesma organização, no lugar que era da 3DMAX.
  { event: 'DreamHack Cluj-Napoca', year: 2015, clubId: '3dmax', as: 'Team EnVyUs', only: 'Envy' },
  { event: 'ESL One Cologne', year: 2015, clubId: 'fnatic' },
  { event: 'ESL One Katowice', year: 2015, clubId: 'fnatic' },
  { event: 'ESL One Cologne', year: 2014, clubId: 'nip' },
  { event: 'EMS One Katowice', year: 2014, clubId: 'virtuspro' },
  { event: 'DreamHack Winter', year: 2013, clubId: 'fnatic' },
];

export const realMajorsOf = ({ id, name }: Pick<RealClub, 'id' | 'name'>): RealMajor[] =>
  REAL_MAJORS.filter((m) => m.clubId === id && (!m.only || m.only === name));
