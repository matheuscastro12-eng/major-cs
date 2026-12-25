import type {
  CareerState, CardRarity, ClubInfo, FormResult, MapId, MarketPlayer, PlayerAttributes, PlayerCard,
  PlayerRole, PlayerStats, VetoFormat, VetoState,
} from '../types.ts';
import { MAP_IDS } from './maps.ts';

export const USER_CLUB_NAME = 'Brasa Esports';

/** Ordem: Mirage, Inferno, Dust2, Ancient, Anubis, Nuke, Train (a mesma de ACTIVE_DUTY_MAPS). */
type WinrateRow = [number, number, number, number, number, number, number];

function winrates(row: WinrateRow): Record<MapId, number> {
  return Object.fromEntries(MAP_IDS.map((id, i) => [id, row[i]])) as Record<MapId, number>;
}

const form = (s: string): FormResult[] => s.split('').map((c) => (c === 'V' ? 'V' : 'D'));

type ClubRow = [
  id: string, name: string, tag: string, rank: number, points: number, form: string,
  colors: [string, string, string], maps: WinrateRow,
];

function club([id, name, tag, vrsRank, vrsPoints, f, colors, maps]: ClubRow): ClubInfo {
  return {
    id, name, tag, region: 'Américas', vrsRank, vrsPoints, form: form(f),
    primaryColor: colors[0], secondaryColor: colors[1], accentColor: colors[2],
    mapWinrates: winrates(maps),
  };
}

const RIVALS: ClubRow[] = [
  ['atlas-union', 'Atlas Union', 'ATL', 2, 2095, 'VVVDV', ['#1F6FEB', '#0B1B33', '#F2F0EA'], [66, 63, 59, 52, 61, 70, 48]],
  ['vertice-sete', 'Vértice Sete', 'V7', 1, 2210, 'VVVVD', ['#D4AF37', '#141414', '#F2F0EA'], [71, 68, 62, 65, 58, 60, 55]],
  ['lince-club', 'Lince Club', 'LNC', 3, 1930, 'VDVVV', ['#C8372D', '#1B0F0E', '#FFD9A0'], [57, 72, 64, 49, 62, 53, 58]],
  ['nordic-five', 'Nordic Five', 'NOR', 5, 1795, 'VDVVD', ['#4C8DFF', '#0B0D11', '#F2F0EA'], [54, 71, 51, 76, 42, 66, 57]],
  ['delta-sul', 'Delta Sul', 'DLS', 6, 1704, 'DVVDV', ['#3CCB7F', '#0C1F16', '#F2F0EA'], [60, 55, 67, 47, 59, 44, 52]],
  ['aurora-ix', 'Aurora IX', 'AIX', 7, 1618, 'VDDVV', ['#E11D74', '#1D0A14', '#F2F0EA'], [52, 58, 49, 61, 66, 50, 45]],
  ['cobalto', 'Cobalto', 'CBT', 8, 1547, 'DVDVV', ['#2557A7', '#0A1322', '#9AC1FF'], [49, 61, 56, 54, 47, 63, 50]],
  ['pampa-stack', 'Pampa Stack', 'PMP', 9, 1476, 'VVDDV', ['#7FB069', '#141C10', '#E9E3D3'], [58, 46, 60, 43, 55, 48, 57]],
  ['mare-alta', 'Maré Alta', 'MAR', 10, 1398, 'DDVVD', ['#18A999', '#08201D', '#F2F0EA'], [55, 50, 47, 57, 60, 41, 44]],
  ['noventa-graus', 'Noventa Graus', '90G', 11, 1322, 'VDVDD', ['#FF9F1C', '#241604', '#F2F0EA'], [47, 53, 58, 45, 51, 46, 60]],
  ['serra-alta', 'Serra Alta GG', 'SAG', 12, 1251, 'DVDDV', ['#8D6A9F', '#170F1C', '#F2F0EA'], [51, 48, 45, 52, 44, 55, 42]],
  ['condor-andino', 'Condor Andino', 'CDR', 13, 1187, 'DDVDV', ['#B0723A', '#1C1107', '#F2F0EA'], [44, 56, 50, 41, 53, 47, 49]],
  ['fronteira', 'Fronteira', 'FRT', 14, 1106, 'VDDDV', ['#BFC3C9', '#17191C', '#E23B32'], [50, 42, 53, 48, 46, 40, 51]],
  ['tundra-sur', 'Tundra Sur', 'TDS', 15, 1034, 'DDDVD', ['#6CC4E8', '#0B1A21', '#F2F0EA'], [42, 47, 44, 50, 41, 52, 43]],
  ['cais-13', 'Cais 13', 'C13', 16, 968, 'DVDDD', ['#E9E3D3', '#1F3D32', '#D95D1E'], [46, 40, 48, 39, 49, 38, 45]],
];

/** Cinco nicks fictícios por clube. */
export const OPPONENT_LINEUPS: Record<string, string[]> = {
  'nordic-five': ['halm', 'soren', 'frosty', 'vynn', 'skoll'],
  'atlas-union': ['marlo', 'dexx', 'priv', 'kaneco', 'otto'],
  'vertice-sete': ['heptz', 'nilo', 'crvo', 'zaya', 'bront'],
  'lince-club': ['felin', 'garra', 'umbr', 'tacho', 'silk'],
  'delta-sul': ['guasca', 'rinn', 'pampz', 'trevo', 'nauta'],
  'aurora-ix': ['boreal', 'lumi', 'nyx9', 'prisma', 'eos'],
  cobalto: ['azurr', 'ion', 'blau', 'kobz', 'neri'],
  'pampa-stack': ['minuano', 'chimas', 'teco', 'zorzal', 'gaudz'],
  'mare-alta': ['recife', 'sal', 'corvina', 'onda', 'mangue'],
  'noventa-graus': ['angulo', 'reto', 'vetor', 'grau', 'eixo'],
  'serra-alta': ['cume', 'neblina', 'penha', 'trilha', 'gruta'],
  'condor-andino': ['cusco', 'inti', 'salar', 'puna', 'quena'],
  fronteira: ['marco', 'aduana', 'ponte', 'limes', 'passe'],
  'tundra-sur': ['glaciar', 'viento', 'ushua', 'ñire', 'lenga'],
  'cais-13': ['doca', 'estiva', 'guinz', 'farol', 'lastro'],
};

type PlayerRow = [
  id: string, nick: string, role: PlayerRole, overall: number, rarity: CardRarity, serial: string,
  attributes: PlayerAttributes, salaryK: number, contractEnd: string, buyoutK: number,
  stats: PlayerStats, fatigue: number, morale: number, form: string,
];

const ROSTER: PlayerRow[] = [
  ['vulko', 'vulko', 'IGL', 89, 'MAJOR FOIL', '#014/250', [83, 85, 91, 94, 88, 96, 98, 86, 92], 32, '12/28', 890, { rating: 1.14, adr: 76.2, kast: 74, impact: 1.09 }, 24, 88, 'VVDVV'],
  ['nox', 'nox', 'AWP', 91, 'MVP EVENTO', '#021/250', [97, 96, 92, 84, 94, 83, 74, 91, 90], 42, '06/29', 1200, { rating: 1.31, adr: 89.4, kast: 78, impact: 1.42 }, 26, 90, 'VVVVV'],
  ['k4io', 'k4io', 'ENTRY', 86, 'DESTAQUE', '#087/250', [92, 95, 80, 78, 83, 86, 77, 83, 84], 26, '03/28', 560, { rating: 1.18, adr: 84.3, kast: 71, impact: 1.26 }, 30, 84, 'VVDVD'],
  ['brix', 'brix', 'LURKER', 85, 'DESTAQUE', '#103/250', [86, 83, 95, 81, 92, 82, 74, 85, 88], 23, '12/27', 490, { rating: 1.12, adr: 77.5, kast: 75, impact: 1.08 }, 36, 80, 'DVDVV'],
  ['terra', 'terra', 'ANCHOR', 84, 'BASE', '#192/250', [84, 82, 90, 88, 86, 87, 80, 89, 86], 21, '09/28', 415, { rating: 1.09, adr: 71.8, kast: 77, impact: 1.02 }, 24, 88, 'VVDVV'],
];

function player(row: PlayerRow): PlayerCard {
  const [id, nick, role, overall, rarity, serial, attributes, salaryK, contractEnd, buyoutK, stats, fatigue, morale, f] = row;
  return {
    id, nick, role, overall, rarity, serial, attributes, salaryK, contractEnd, buyoutK, stats,
    fatigue, morale, form: form(f), clubName: USER_CLUB_NAME, nationality: 'BR', isStarter: true,
  };
}

/** Carta que sai no primeiro pack. Recompensa de coleção, sem contrato. */
export const FAISCA_CARD: PlayerCard = {
  id: 'faisca', nick: 'faísca', role: 'ENTRY', overall: 94, rarity: 'MAJOR FOIL', serial: '#001/250',
  attributes: [98, 97, 91, 89, 95, 94, 85, 91, 90],
  salaryK: 0, contractEnd: '—', buyoutK: 0,
  stats: { rating: 1.36, adr: 92.7, kast: 76, impact: 1.51 },
  fatigue: 10, morale: 92, form: form('VVVVV'),
  clubName: USER_CLUB_NAME, nationality: 'BR', isStarter: false,
};

type MarketRow = [string, number, PlayerRole, string, number, number, number, number, CardRarity];

const MARKET: MarketPlayer[] = ([
  ['ziro', 88, 'AWP', 'Atlas Union', 630, 34, 19, 1.24, 'MVP EVENTO'],
  ['ryzz', 83, 'ENTRY', 'Delta Sul', 310, 18, 20, 1.13, 'DESTAQUE'],
  ['takoN', 85, 'IGL', 'Lince Club', 450, 25, 27, 1.05, 'DESTAQUE'],
  ['voltZ', 81, 'ANCHOR', 'Aurora IX', 220, 14, 22, 1.04, 'BASE'],
  ['mirra', 86, 'LURKER', 'Vértice Sete', 520, 28, 23, 1.17, 'DESTAQUE'],
  ['sable', 84, 'AWP', 'Cobalto', 395, 22, 21, 1.15, 'DESTAQUE'],
  ['krono', 79, 'ENTRY', 'Pampa Stack', 140, 9, 18, 1.08, 'BASE'],
  ['duno', 77, 'ANCHOR', 'Cais 13', 95, 7, 19, 1.01, 'BASE'],
] satisfies MarketRow[]).map(([nick, overall, role, clubName, buyoutK, salaryK, age, rating, rarity]) => ({
  id: `mkt-${nick.toLowerCase()}`, nick, overall, role, clubName, buyoutK, salaryK, age, rating, rarity,
}));

export function createVetoState(format: VetoFormat): VetoState {
  return { format, steps: [], available: [...MAP_IDS], pickedMaps: [], completed: false, nextTurn: 'USER' };
}

/** Estado novo a cada chamada; nada é compartilhado entre carreiras. */
export function createInitialCareerState(): CareerState {
  return structuredClone<CareerState>({
    week: 7,
    stage: 'RMR',
    stageWins: 0,
    stageLosses: 0,
    userClub: club(['brasa-esports', USER_CLUB_NAME, 'BRS', 4, 1842, 'VVDVV', ['#FF6A1A', '#151922', '#F2F0EA'], [78, 49, 68, 58, 73, 44, 61]]),
    rivalClubs: RIVALS.map(club).sort((a, b) => a.vrsRank - b.vrsRank),
    nextOpponentId: 'nordic-five',
    roster: ROSTER.map(player),
    collection: [],
    unopenedPacks: 2,
    market: MARKET,
    incomingOffer: {
      id: 'offer-k4io', playerId: 'k4io', playerNick: 'k4io', fromClub: 'Atlas Union', amountK: 420, deadlineHours: 48,
    },
    news: [
      { id: 'n-offer', category: 'Mercado', time: '09:42', title: 'Oferta de buyout por k4io', body: 'A Atlas Union ofereceu $ 420.000 pelo nosso entry. Prazo de resposta de 48h.', actionTag: 'RESPONDER OFERTA' },
      { id: 'n-ziro', category: 'Olheiro', time: '08:15', title: 'Novo talento no radar', body: 'O AWPer ziro fechou a seletiva com 1.24 de rating em 12 mapas.', actionTag: 'VER MERCADO' },
      { id: 'n-packs', category: 'Circuito', time: '08:00', title: 'Dois packs do RMR liberados', body: 'A vaga no RMR Américas rendeu dois packs de recompensa.', actionTag: 'ABRIR PACK' },
      { id: 'n-vrs', category: 'Circuito', time: 'ONTEM', title: 'Brasa sobe para #4 no VRS', body: 'Com mais 82 pontos, a equipe confirma presença no RMR Américas.' },
      { id: 'n-brix', category: 'Equipe', time: 'SEG • 16:30', title: 'Descanso para brix', body: 'Desconforto no pulso direito. Treino reduzido até as quartas de final.' },
    ],
    economy: {
      balanceK: 1420,
      monthlyPayrollK: 144,
      sponsorIncomeK: 180,
      prizePoolWonK: 310,
      ledger: [
        { id: 'l-06-sponsor', week: 6, label: 'Cota semanal de patrocínio', amountK: 45, category: 'PATROCINIO' },
        { id: 'l-06-payroll', week: 6, label: 'Folha semanal do elenco', amountK: -36, category: 'FOLHA' },
        { id: 'l-05-prize', week: 5, label: 'Premiação da seletiva VRS', amountK: 110, category: 'PREMIACAO' },
      ],
    },
    veto: createVetoState('BO3'),
    trainingFocus: 'UTILITARIO',
    lastTrainingWeek: null,
    selectedMapId: 'de_mirage',
    liveMatch: null,
    history: [],
  });
}
