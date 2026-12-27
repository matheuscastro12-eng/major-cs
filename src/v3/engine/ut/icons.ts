// Ícones e lendas: cartas históricas com era, bio e PlayStyle. Só dados; cards.ts monta os modelos.
import type { MapId, PlayerRole, PlayStyleId } from '../../types.ts';
import type { UtIconEdition } from './types.ts';

export interface IconRow {
  id: string;
  edition: UtIconEdition;
  /** Nome da edição na carta. */
  title: string;
  nick: string;
  nationality: string;
  role: PlayerRole;
  overall: number;
  age: number;
  /** Quem já tem carta LENDA usa o mesmo jogador, para não entrar duas vezes no quinteto. */
  playerId?: string;
  clubId: string;
  clubName: string;
  era: string;
  bio: string;
  playStyles: PlayStyleId[];
  maps: MapId[];
}

export const ICON_ROWS: IconRow[] = [
  {
    id: 'icon-fallen-prime', edition: 'ICON', title: 'FalleN Prime', nick: 'FalleN', nationality: 'BR', role: 'AWP', overall: 96, age: 25, playerId: 'lenda-fallen',
    clubId: 'sk-2016', clubName: 'SK 2016', era: '2016', bio: 'O Professor: capitão e AWP nos dois Majors de 2016.',
    playStyles: ['IGL_MASTERMIND', 'ICE_VEINS'], maps: ['de_mirage', 'de_inferno', 'de_train'],
  },
  {
    id: 'icon-coldzera-2016', edition: 'ICON', title: 'coldzera 2016', nick: 'coldzera', nationality: 'BR', role: 'LURKER', overall: 98, age: 21, playerId: 'lenda-coldzera',
    clubId: 'sk-2016', clubName: 'SK 2016', era: '2016', bio: 'MVP dos dois Majors do ano e número 1 do mundo.',
    playStyles: ['CLUTCH_MINISTER', 'ICE_VEINS'], maps: ['de_mirage', 'de_train', 'de_inferno'],
  },
  {
    id: 'icon-s1mple-2021', edition: 'ICON', title: 's1mple 2021', nick: 's1mple', nationality: 'UA', role: 'AWP', overall: 99, age: 24, playerId: 'lenda-s1mple',
    clubId: 'navi-2021', clubName: 'NAVI 2021', era: '2021', bio: 'Campeão e MVP em Estocolmo sem perder um mapa sequer.',
    playStyles: ['ICE_VEINS', 'ONE_TAPPER'], maps: ['de_mirage', 'de_nuke', 'de_ancient'],
  },
  {
    id: 'icon-dev1ce-2018', edition: 'ICON', title: 'dev1ce Astralis 2018', nick: 'dev1ce', nationality: 'DK', role: 'AWP', overall: 97, age: 23, playerId: 'lenda-dev1ce',
    clubId: 'astralis-2018', clubName: 'Astralis 2018', era: '2018', bio: 'MVP do Major de Londres, no time que mudou o uso de utilitária.',
    playStyles: ['ICE_VEINS'], maps: ['de_nuke', 'de_inferno', 'de_dust2'],
  },
  {
    id: 'icon-gla1ve-2018', edition: 'LEGEND', title: 'gla1ve Astralis 2018', nick: 'gla1ve', nationality: 'DK', role: 'IGL', overall: 95, age: 23, playerId: 'lenda-gla1ve',
    clubId: 'astralis-2018', clubName: 'Astralis 2018', era: '2018', bio: 'O cérebro da era Astralis, campeão em Londres.',
    playStyles: ['IGL_MASTERMIND', 'FLASH_ARCHITECT'], maps: ['de_nuke', 'de_inferno', 'de_train'],
  },
  {
    id: 'icon-olofmeister-2015', edition: 'LEGEND', title: 'olofmeister 2015', nick: 'olofmeister', nationality: 'SE', role: 'ENTRY', overall: 96, age: 23, playerId: 'lenda-olofmeister',
    clubId: 'fnatic-2015', clubName: 'fnatic 2015', era: '2015', bio: 'Número 1 do mundo e bicampeão de Major no mesmo ano.',
    playStyles: ['SMOKE_CRIMINAL', 'CLUTCH_MINISTER'], maps: ['de_inferno', 'de_mirage', 'de_dust2'],
  },
  {
    id: 'icon-niko-prime', edition: 'LEGEND', title: 'NiKo Prime', nick: 'NiKo', nationality: 'BA', role: 'LURKER', overall: 96, age: 20,
    clubId: 'faze-2017', clubName: 'FaZe 2017', era: '2017', bio: 'A mira mais temida do circuito no superteam da FaZe.',
    playStyles: ['ONE_TAPPER'], maps: ['de_mirage', 'de_inferno', 'de_dust2'],
  },
  {
    id: 'icon-zywoo-mvp', edition: 'ICON', title: 'ZywOo Major MVP', nick: 'ZywOo', nationality: 'FR', role: 'AWP', overall: 98, age: 22,
    clubId: 'vitality-2023', clubName: 'Vitality 2023', era: '2023', bio: 'Campeão e MVP do Major de Paris, em casa.',
    playStyles: ['ICE_VEINS', 'CLUTCH_MINISTER'], maps: ['de_mirage', 'de_nuke', 'de_anubis'],
  },
];
