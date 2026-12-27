// Os academies do circuito. Nome, escudo, técnico e os poucos jogadores reais vêm do JSON (scripts/v3-academies.mts);
// quem falta para fechar cinco é inventado aqui, sempre o mesmo para o mesmo clube, vaga e geração.
import { makeRng } from '../../engine/rng.ts';
import type { PlayerRole } from '../types.ts';
import file from './academies.json' with { type: 'json' };
import { ACADEMY_POOL_CLUB_ID, buildPlayer, getClubById, isRealPlayer, PLAYER_ROLES, REAL_CLUBS } from './realTeams.ts';
import type { AcademyProspect, RealClub, RegionId } from './realTeams.ts';

type RealRow = [nick: string, name: string, country: string, age: number, role: PlayerRole, overall: number, potential: number];
export interface AcademyInfo {
  name: string;
  /** Sempre fictício. */
  coach: string;
  /** Arquivo em public/logos. Sem ele, vale o escudo do clube. */
  logo?: string;
  /** Existe fora do jogo. */
  real?: true;
  players?: RealRow[];
}
const INFO = file as unknown as Record<string, AcademyInfo | undefined>;

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

const HOUSE_COACHES = ['Iago Serrano', 'Marta Olsen', 'Nico Vasquez', 'Irina Falk', 'Davi Lacerda', 'Noor Hansen'];
/** O academy de um clube. Clube criado pela pessoa ganha um com o nome dele. */
export const academyInfo = (club: Pick<RealClub, 'id' | 'name'>): AcademyInfo =>
  INFO[club.id] ?? { name: `${club.name} Academy`, coach: HOUSE_COACHES[hash(club.id) % HOUSE_COACHES.length] };

const PEOPLE = new Set(Object.values(INFO).flatMap((a) => a!.players ?? []).map(([nick]) => nick.toLowerCase()));
/** O nick é de um jogador de academy que existe. */
export const isRealProspect = (nick: string): boolean => PEOPLE.has(nick.toLowerCase());

/** Pedaços de nick por região: começo e fim. Nada aqui é nome de gente conhecida, e o teste confere. */
const NICKS: Record<RegionId, [start: string[], end: string[]]> = {
  'BR/SA': [['ca', 'ju', 'pi', 'ta', 'man', 'gua', 'ze', 'bru', 'cai', 'so', 'mo', 'per', 'xi', 'lu', 'ma', 'ri', 'to', 'va', 'je', 'co', 'pa', 'du', 'fi', 'ne', 'bor'], ['rolinha', 'quinho', 'tuba', 'neco', 'randu', 'zim', 'baru', 'tito', 'leza', 'dinho', 'rema', 'poka', 'vino', 'chuva', 'tinga', 'melo7', 'bika', 'nduba', 'rico9', 'loko']],
  EU: [['val', 'ner', 'kra', 'lun', 'sti', 'bor', 'ael', 'fjo', 'mor', 'rav', 'tel', 'ost', 'hal', 'dri', 'sor', 'vek', 'gri', 'lin', 'tor', 'mel', 'ark', 'jor', 'ske', 'wil', 'nor', 'eld', 'bry', 'kel', 'zan', 'hed'], ['drix', 'mund0', 'vyn', 'kast', 'rell', 'ovic', 'neth', 'sker', 'lune', 'gard', 'wick', 'taro', 'fenn', 'ryk', 'dahlq', 'mira', 'boska', 'tess', 'holm', 'varg', 'nixx', 'corin', 'zell', 'pike', 'rund']],
  CIS: [['mir', 'vol', 'sna', 'dro', 'zor', 'kal', 'bur', 'yas', 'ste', 'gro', 'tuk', 'len', 'ras', 'pol', 'vet', 'ard', 'kur', 'sel', 'tar', 'mak', 'bel', 'ozh', 'chu', 'ner'], ['ovey', 'gash', 'yniq', 'razhka', 'tor1k', 'nyak', 'zhar', 'lomka', 'viten', 'dyr', 'sokk', 'ursan', 'myak', 'tish', 'graka', 'vorsk', 'chok', 'lynn1k', 'pepel', 'domr', 'kovsh', 'bayt']],
  NA: [['bri', 'cal', 'wes', 'dus', 'har', 'fro', 'ran', 'sky', 'mil', 'gar', 'tex', 'cob', 'ash', 'lar', 'pre', 'oak', 'riv', 'ken'], ['strel', 'dawg', 'wickk', 'vance', 'fielder', 'mont', 'roost', 'lane7', 'berry', 'shaw', 'stock', 'harth', 'croft', 'dune', 'pepper', 'graham']],
  ASIA: [['tem', 'bay', 'shi', 'xiao', 'gan', 'mun', 'kir', 'hao', 'zhi', 'nar', 'wat', 'yun', 'alt', 'sen', 'dul', 'bon', 'lok', 'tsa'], ['gerel', 'lang7', 'moto', 'feng', 'chir', 'wen', 'zorig', 'bilg', 'ruma', 'jingq', 'dzul', 'kumo', 'saikh', 'tora', 'wong', 'roo5', 'dash', 'nami']],
};
/** De onde vem quem não é do país do clube. */
const LANDS: Record<RegionId, string[]> = {
  'BR/SA': ['BR', 'AR', 'CL', 'UY', 'BR'], EU: ['DE', 'PL', 'FR', 'SE', 'DK', 'ES', 'RO', 'FI', 'NL', 'SK', 'HU', 'LT'], CIS: ['RU', 'UA', 'KZ', 'BY', 'KZ'], NA: ['US', 'CA', 'US'], ASIA: ['MN', 'CN', 'AU', 'ID'],
};

export const ACADEMY_SIZE = 5;
/** Quem já fez esta idade não joga mais em academy de rival. Jogador real fica até subir. */
export const LEAVES_AT = 20;
/** Nível de largada pela posição do clube, e o quanto pode variar. */
const levelAt = (rank: number): number => (rank <= 16 ? 67 : rank <= 36 ? 66 : rank <= 90 ? 64 : 62);

type Home = Pick<RealClub, 'id' | 'name' | 'region' | 'country'>;
/** A posição do clube no circuito de abertura: o garoto não muda quando o clube sobe ou cai. */
const openingRank = (club: Home): number => getClubById(club.id)?.vrsRank ?? 150;
const realRow = (club: Home, slot: number, gen: number): RealRow | undefined => (gen === 0 ? academyInfo(club).players?.[slot] : undefined);
export const kidId = (clubId: string, slot: number, gen: number): string => `ac-${clubId}-${slot}${gen ? `-${gen}` : ''}`;
/** Clube, vaga e geração de quem nasceu num academy. null: veio de outro lugar. */
export function originOf(id: string): { clubId: string; slot: number; gen: number } | null {
  const m = /^ac-(.+?)-(\d)(?:-(\d+))?$/.exec(id);
  return m ? { clubId: m[1], slot: Number(m[2]), gen: Number(m[3] ?? 0) } : null;
}

/** A função de cada vaga: as que os reais não cobrem, na ordem de sempre. */
function roleAt(club: Home, slot: number): PlayerRole {
  const known = (academyInfo(club).players ?? []).map((r) => r[4]);
  return known[slot] ?? PLAYER_ROLES.filter((r) => !known.includes(r))[slot - known.length];
}

const places = new Map<RegionId, Map<string, number>>();
/** O lugar do clube na fila de nicks da região. Clube criado pela pessoa entra depois de todos. */
function placeIn(club: Home): [place: number, count: number] {
  let list = places.get(club.region);
  if (!list) places.set(club.region, (list = new Map(REAL_CLUBS.filter((c) => c.region === club.region).map((c) => c.id).sort().map((id, i) => [id, i]))));
  return [list.get(club.id) ?? list.size, list.size + 1];
}
/** Anda pelos pedaços da região sem repetir: dois garotos só dividem o nick depois que todos já saíram. */
function nickAt(club: Home, slot: number, gen: number): string {
  const [start, end] = NICKS[club.region], total = start.length * end.length, [place, count] = placeIn(club);
  for (let turn = gen; ; turn += 3) {
    const at = ((turn * count + place) * ACADEMY_SIZE + slot) * 211 % total, nick = start[at % start.length] + end[Math.floor(at / start.length)];
    if (!isRealPlayer(nick) && !isRealProspect(nick)) return nick;
  }
}

const made = new Map<string, AcademyProspect>();
/**
 * Quem ocupa a vaga, com o nível de quando chegou. `cover` é quem se chama às pressas quando o time fica com menos de
 * cinco: joga, mas não é negócio.
 */
export function kidAt(club: Home, slot: number, gen = 0, cover = false): AcademyProspect {
  const id = kidId(club.id, slot, gen), key = `${id}:${club.region}:${cover}`;
  const known = made.get(key);
  if (known) return known;
  const row = realRow(club, slot, gen), rng = makeRng(hash(`${id}-garoto`)), role = roleAt(club, slot);
  let kid: AcademyProspect;
  if (row) {
    const [nick, name, nationality, age, , overall, potential] = row;
    kid = { ...buildPlayer({ id, nick, name, nationality, age, role, overall, potential, clubId: ACADEMY_POOL_CLUB_ID, isStarter: false, contractMonths: 0, academy: true }), region: club.region };
  } else {
    const nick = nickAt(club, slot, gen);
    const lands = LANDS[club.region], overall = levelAt(openingRank(club)) + (cover ? -2 : 0) + Math.floor(rng() * (cover ? 3 : 6));
    // Uma joia a cada doze. O resto vai de reserva de Tier 3 a titular de Tier 2.
    const potential = rng() < 1 / 12 && !cover ? 87 + Math.floor(rng() * 7) : cover ? 70 + Math.floor(rng() * 7) : 74 + Math.floor(rng() * 12);
    kid = {
      ...buildPlayer({
        id, nick, nationality: rng() < 0.7 ? club.country : lands[Math.floor(rng() * lands.length)], age: 16 + Math.floor(rng() * (gen ? 2 : 4)), role, overall, potential,
        clubId: ACADEMY_POOL_CLUB_ID, isStarter: false, contractMonths: 0, academy: true,
      }), region: club.region,
    };
  }
  made.set(key, kid);
  return kid;
}
