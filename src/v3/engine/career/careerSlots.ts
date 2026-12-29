// As vagas de carreira deste aparelho. A vaga 1 é a chave de sempre: quem já tinha uma carreira a encontra lá, sem mudar nada de
// lugar. Cada vaga tem o próprio save, a própria cópia do que não abriu e a própria ficha, e nenhuma função mexe em duas.
import type { RealClub } from '../../data/realTeams.ts';
import { pack, isPacked, unpack } from '../pack.ts';
import { asideKey } from '../storage.ts';
import type { SaveStorage } from '../storage.ts';
import { getDiary } from './diary.ts';
import { careerTitles, FM_SAVE_KEY, getUserClub, hasUnreadCareer, loadFmCareer, openFmCareer, saveFmCareer } from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';

export const SLOTS = [1, 2, 3, 4, 5] as const;
export type SlotNo = (typeof SLOTS)[number];
export interface SlotDisk extends SaveStorage {
  removeItem(key: string): void;
}

export const slotKey = (n: SlotNo): string => (n === 1 ? FM_SAVE_KEY : `${FM_SAVE_KEY}-${n}`);
const cardKey = (n: SlotNo) => `${slotKey(n)}-ficha`;
/** Qual vaga abre. A da aba vem antes: recarregar uma aba não a leva para a carreira que outra abriu depois. */
export const OPEN_KEY = `${FM_SAVE_KEY}-aberta`;
export const NAME_MAX = 32;

/** O que a lista mostra sem abrir o save. */
export interface SlotCard {
  /** Nome que a pessoa deu. Sem ele, vale o do clube. */
  label?: string;
  club: Pick<RealClub, 'id' | 'name' | 'tag' | 'primaryColor' | 'secondaryColor' | 'logoUrl'> & Partial<Pick<RealClub, 'accentColor' | 'crest'>>;
  season: number;
  week: number;
  day: number;
  rank: number;
  balanceK: number;
  titles: number;
  brazil: boolean;
  /** Há uma partida aberta. */
  live: boolean;
  /** Última vez que a carreira foi aberta ou mudou, no relógio deste aparelho. null: gravado antes de a ficha existir. */
  at: number | null;
}
export type SlotStatus = 'empty' | 'save' | 'unread';
export interface SlotInfo {
  n: SlotNo;
  status: SlotStatus;
  card: SlotCard | null;
}

function shelf(kind: 'localStorage' | 'sessionStorage'): SlotDisk | null {
  try {
    return (globalThis as Partial<Record<typeof kind, SlotDisk>>)[kind] ?? null;
  } catch {
    // Navegador com armazenamento bloqueado.
    return null;
  }
}
const NONE: SlotDisk = { getItem: () => null, setItem: () => { throw new Error('sem armazenamento'); }, removeItem() {} };
export const localDisk = (): SlotDisk => shelf('localStorage') ?? NONE;

const get = (disk: SaveStorage, key: string): string | null => {
  try {
    return disk.getItem(key);
  } catch {
    return null;
  }
};
const put = (disk: SaveStorage, key: string, text: string): boolean => {
  try {
    disk.setItem(key, text);
    return true;
  } catch {
    return false;
  }
};
const drop = (disk: SlotDisk, key: string) => {
  try {
    disk.removeItem(key);
  } catch {
    // Armazenamento bloqueado: não há o que tirar.
  }
};

/** Como o save vai para o disco. Inteira, uma carreira passa de um milhão de letras em duas temporadas, e o navegador só guarda alguns. */
const small = (text: string): string => {
  const packed = pack(text);
  return packed.length < text.length ? packed : text;
};

/** A vaga vista como se fosse a única: o resto do motor lê e grava sem saber que há outras. */
export function slotStorage(n: SlotNo, disk: SaveStorage = localDisk()): SaveStorage {
  const real = (key: string) => (key === FM_SAVE_KEY ? slotKey(n) : key === asideKey(FM_SAVE_KEY) ? asideKey(slotKey(n)) : key);
  return {
    getItem: (key) => {
      const text = disk.getItem(real(key));
      return text && unpack(text);
    },
    setItem: (key, value) => disk.setItem(real(key), small(value)),
  };
}

// ─── Ficha ───────────────────────────────────────────────────────────────────

export function cardOfCareer(s: FmCareerState, at: number | null): SlotCard {
  const { id, name, tag, primaryColor, secondaryColor, accentColor, crest, logoUrl, vrsRank, balanceK } = getUserClub(s);
  return {
    ...(s.saveName && { label: s.saveName }), club: { id, name, tag, primaryColor, secondaryColor, ...(logoUrl && { logoUrl }), ...(crest && { accentColor, crest }) },
    season: s.season, week: s.week, day: getDiary(s).day, rank: vrsRank, balanceK,
    titles: careerTitles(s), brazil: s.careerMode === 'BRASIL_MAJOR', live: !!s.liveMatch, at,
  };
}
/** size é o tamanho do texto gravado: se outro jogo (uma versão anterior, a nuvem) trocou o save, a ficha não vale mais. */
type Filed = SlotCard & { size: number };
function fileCard(n: SlotNo, card: SlotCard, disk: SaveStorage): void {
  // Sem espaço para a ficha, a lista abre o save para mostrar.
  put(disk, cardKey(n), JSON.stringify({ ...card, size: get(disk, slotKey(n))?.length ?? 0 } satisfies Filed));
}
function filedCard(n: SlotNo, disk: SaveStorage, size: number): SlotCard | null {
  try {
    const { size: was, ...card } = JSON.parse(get(disk, cardKey(n)) ?? 'null') as Filed;
    return was === size && !!card.club?.id && card.season > 0 ? card : null;
  } catch {
    return null;
  }
}

// ─── Ler, gravar, estacionar e apagar ────────────────────────────────────────

const hasText = (n: SlotNo, disk: SaveStorage) => {
  const text = get(disk, slotKey(n));
  return !!text && text !== 'null';
};

export const openSlot = (n: SlotNo, disk: SaveStorage = localDisk()): FmCareerState | null => openFmCareer(slotStorage(n, disk));

/** Grava o save e, com ele, a ficha. */
export function saveSlot(n: SlotNo, state: FmCareerState, disk: SaveStorage = localDisk(), at = Date.now()): boolean {
  if (!saveFmCareer(state, slotStorage(n, disk))) return false;
  fileCard(n, cardOfCareer(state, at), disk);
  return true;
}

/** Anota na ficha que esta carreira foi aberta agora. */
export const stampSlot = (n: SlotNo, state: FmCareerState, disk: SaveStorage = localDisk()): void => fileCard(n, cardOfCareer(state, Date.now()), disk);

export function slotInfo(n: SlotNo, disk: SaveStorage = localDisk()): SlotInfo {
  const text = get(disk, slotKey(n));
  if (!text || text === 'null') return { n, status: 'empty', card: null };
  const filed = filedCard(n, disk, text.length);
  if (filed) return { n, status: 'save', card: filed };
  const state = loadFmCareer(slotStorage(n, disk));
  if (!state) return { n, status: 'unread', card: null };
  const card = cardOfCareer(state, null);
  fileCard(n, card, disk);
  return { n, status: 'save', card };
}
export const listSlots = (disk: SaveStorage = localDisk()): SlotInfo[] => SLOTS.map((n) => slotInfo(n, disk));

/** Compacta o que as versões anteriores gravaram inteiro: as carreiras e as cópias das que não abriram. O menor sempre cabe no lugar do maior. */
export function shrinkSlots(disk: SaveStorage = localDisk()): void {
  for (const n of SLOTS) for (const key of [slotKey(n), asideKey(slotKey(n))]) {
    const text = get(disk, key);
    if (!text || isPacked(text)) continue;
    const less = small(text), card = key === slotKey(n) ? filedCard(n, disk, text.length) : null;
    if (less === text || unpack(less) !== text || !put(disk, key, less)) continue;
    if (card) fileCard(n, card, disk);
  }
}

/** Texto que chegou de fora (a conta) para esta vaga. */
export function putSlotText(n: SlotNo, text: string, disk: SaveStorage = localDisk()): boolean {
  if (!put(disk, slotKey(n), small(text))) return false;
  const state = loadFmCareer(slotStorage(n, disk));
  if (state) fileCard(n, cardOfCareer(state, Date.now()), disk);
  return true;
}
export const slotText = (n: SlotNo, disk: SaveStorage = localDisk()): string | null => {
  const text = get(disk, slotKey(n));
  return text && unpack(text);
};

/** Tira a carreira da vaga. A cópia de um save que não abriu é outra coisa, e fica. */
export function clearSlot(n: SlotNo, disk: SlotDisk = localDisk()): void {
  drop(disk, slotKey(n));
  drop(disk, cardKey(n));
}

export function renameSlot(n: SlotNo, name: string, disk: SaveStorage = localDisk()): boolean {
  const state = loadFmCareer(slotStorage(n, disk));
  return !!state && saveSlot(n, named(state, name), disk, slotInfo(n, disk).card?.at ?? undefined);
}
/** Nome em branco devolve o do clube. */
export function named(state: FmCareerState, name: string): FmCareerState {
  const { saveName, ...rest } = state, label = name.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX);
  return label === (saveName ?? '') ? state : label ? { ...rest, saveName: label } : rest;
}

// ─── Qual está aberta ────────────────────────────────────────────────────────

const asSlot = (raw: string | null | undefined): SlotNo | null => SLOTS.find((n) => String(n) === raw) ?? null;

/** A vaga que esta aba abre: a última dela, a última do aparelho, a jogada há menos tempo ou a primeira ocupada. */
export function openedSlot(disk: SlotDisk = localDisk(), tab: SaveStorage | null = shelf('sessionStorage')): SlotNo {
  for (const n of [asSlot(tab && get(tab, OPEN_KEY)), asSlot(get(disk, OPEN_KEY))]) if (n && hasText(n, disk)) return n;
  const [recent] = listSlots(disk).filter((x) => x.status === 'save').sort((a, b) => (b.card?.at ?? 0) - (a.card?.at ?? 0) || a.n - b.n);
  return recent?.n ?? SLOTS.find((n) => hasText(n, disk)) ?? 1;
}
export function rememberSlot(n: SlotNo, disk: SaveStorage = localDisk(), tab: SaveStorage | null = shelf('sessionStorage')): void {
  put(disk, OPEN_KEY, String(n));
  if (tab) put(tab, OPEN_KEY, String(n));
}

/** Vagas com carreira que abre. A que não abre já tem cópia guardada: começar outra no lugar dela não perde nada. */
export const usedSlots = (disk: SaveStorage = localDisk()): SlotNo[] => listSlots(disk).filter((x) => x.status === 'save').map((x) => x.n);
/** Onde uma carreira nova entra. null: o plano não comporta mais uma. */
export function freeSlot(limit: number, disk: SaveStorage = localDisk()): SlotNo | null {
  const all = listSlots(disk);
  if (all.filter((x) => x.status === 'save').length >= limit) return null;
  return (all.find((x) => x.status === 'empty') ?? all.find((x) => x.status === 'unread'))?.n ?? null;
}

// ─── Cópia do save que não abriu ─────────────────────────────────────────────

export interface UnreadCopy {
  n: SlotNo;
  /** Tamanho em caracteres. */
  size: number;
}
export const unreadCopies = (disk: SaveStorage = localDisk()): UnreadCopy[] => SLOTS.flatMap((n) => {
  const size = get(disk, asideKey(slotKey(n)))?.length ?? 0;
  return size ? [{ n, size }] : [];
});
/** O texto como estava, para virar arquivo. */
export const copyText = (n: SlotNo, disk: SaveStorage = localDisk()): string => {
  const text = get(disk, asideKey(slotKey(n)));
  return text ? unpack(text) : '';
};
/**
 * Tenta abrir a cópia de novo. broken: este jogo ainda não a abre, e ela continua guardada. full: não há vaga para ela.
 * Ela volta para a própria vaga ou para a primeira livre, e nunca em cima de outra carreira.
 */
export function restoreCopy(n: SlotNo, limit: number, disk: SlotDisk = localDisk()): SlotNo | 'broken' | 'full' | 'space' {
  const text = copyText(n, disk), state = loadFmCareer({ getItem: () => text, setItem() {} });
  if (!state) return 'broken';
  const to = slotInfo(n, disk).status !== 'save' && usedSlots(disk).length < limit ? n : freeSlot(limit, disk);
  if (!to) return 'full';
  // Os dois juntos podem não caber: a cópia sai da frente e volta se não der.
  const aside = asideKey(slotKey(n)), was = get(disk, aside)!;
  drop(disk, aside);
  if (saveSlot(to, state, disk)) return to;
  put(disk, aside, was);
  return 'space';
}
/** Joga a cópia fora. O texto que não abre sai junto da vaga: sem isso, a cópia nasceria de novo ao recarregar. */
export function discardCopy(n: SlotNo, disk: SlotDisk = localDisk()): void {
  if (hasUnreadCareer(slotStorage(n, disk))) clearSlot(n, disk);
  drop(disk, asideKey(slotKey(n)));
}
