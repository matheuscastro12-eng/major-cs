// O livro de chamadas do meio do round: de que lado é cada uma, quando dá para pedir e quando ela combina com o que está em campo.
import { MAP_LANES } from '../data/maps.ts';
import type { BookCall, LiveMatchState, LiveQuickCall, LiveUnit, MapId, Side } from '../types.ts';
import { LATE_ROUND_SECONDS, WEAPONS } from './liveMatch.ts';
import { near } from './roundRead.ts';
import { splitDoors } from './callPlays.ts';
import { ctHolds } from './tactics/demoPlaybooks.ts';

export type { BookCall } from '../types.ts';
/** `sites`: pede um bomb. `planted`: só com a C4 no chão; as outras, só antes. `men`: quantos vivos ela exige. `team`: move o time inteiro. */
export interface BookEntry { side: Side; sites?: true; planted?: true; men: number; team?: true }
export const CALL_BOOK: Readonly<Record<BookCall, BookEntry>> = {
  EXECUTAR: { side: 'TR', sites: true, men: 2, team: true },
  SPLIT: { side: 'TR', sites: true, men: 4, team: true },
  CONTATO: { side: 'TR', sites: true, men: 2, team: true },
  MEIO: { side: 'TR', men: 4 },
  PICK: { side: 'TR', men: 3 },
  LURK: { side: 'TR', men: 3 },
  POS_CRUZADO: { side: 'TR', planted: true, men: 2, team: true },
  JOGAR_BOMBA: { side: 'TR', planted: true, men: 1, team: true },
  AVANCO: { side: 'CT', men: 3 },
  CEDER: { side: 'CT', sites: true, men: 3 },
  INFO: { side: 'CT', men: 3 },
  ROTACAO_CEDO: { side: 'CT', men: 3 },
  CRUZADO: { side: 'CT', sites: true, men: 2 },
  DOBRAR_AWP: { side: 'CT', men: 2 },
  CACAR_ECO: { side: 'CT', men: 3 },
};
export const BOOK_CALLS = Object.keys(CALL_BOOK) as BookCall[];
/** As quatro de sempre, que também se treinam. Salvar não se ensaia. */
export const QUICK_FOUR = ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', 'SAVE'] as const;
export const DRILLED_CALLS: Record<Side, LiveQuickCall[]> = {
  TR: ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', ...BOOK_CALLS.filter((c) => CALL_BOOK[c].side === 'TR')],
  CT: ['ROTACIONAR', 'FAKE', 'SEGURAR_BOMB', ...BOOK_CALLS.filter((c) => CALL_BOOK[c].side === 'CT')],
};
export const isBookCall = (call: string): call is BookCall => call in CALL_BOOK;
/** O domínio é do lado: a mesma palavra de TR e de CT são dois treinos. As do livro já são de um lado só. */
export const drillKey = (side: Side, call: LiveQuickCall): string => (isBookCall(call) || call === 'SAVE' ? call : `${side}_${call}`);
export type DrillKey = BookCall | `${Side}_${'ROTACIONAR' | 'FAKE' | 'SEGURAR_BOMB'}`;
export const DRILL_KEYS: string[] = (['TR', 'CT'] as const).flatMap((side) => DRILLED_CALLS[side].map((call) => drillKey(side, call)));

export type BookBlocker = 'PHASE' | 'MEN' | 'TIME' | 'AWP' | 'MAP';
const living = (m: LiveMatchState, side: Side): LiveUnit[] => m.units.filter((u) => u.alive && u.side === side);
/** Mapa em que o meio não tem lugar para segurar não oferece a chamada dele. */
const hasMid = (mapId: MapId) => MAP_LANES[mapId].length > 0 && ctHolds(mapId, 'M').length > 0;

/** Por que esta chamada não sai agora, ou null. */
export function bookBlocker(m: LiveMatchState, side: Side, call: BookCall, site?: 'A' | 'B'): BookBlocker | null {
  const entry = CALL_BOOK[call], team = living(m, side);
  if (m.finished || m.roundPhase === 'ended' || entry.side !== side || (m.c4State === 'planted') !== (entry.planted === true) || m.c4State === 'defused' || m.c4State === 'exploded') return 'PHASE';
  if (team.length < entry.men) return 'MEN';
  if (call === 'MEIO' && !hasMid(m.mapId)) return 'MAP';
  if (call === 'SPLIT' && site && splitDoors(m.mapId, site).length < 2) return 'MAP';
  if (call === 'DOBRAR_AWP' && !team.some((u) => u.weapon === 'AWP')) return 'AWP';
  // A defesa já rodou: não há mais o que adiantar, nem quem segure o outro bomb.
  if (m.ctRotated && (call === 'ROTACAO_CEDO' || call === 'DOBRAR_AWP' || ((call === 'CRUZADO' || call === 'CEDER') && site && site !== m.targetSite))) return 'TIME';
  if (['MEIO', 'PICK', 'LURK', 'SPLIT'].includes(call) && (m.roundPhase !== 'setup' || m.roundClockSec < LATE_ROUND_SECONDS + 10)) return 'TIME';
  if (['AVANCO', 'INFO', 'CACAR_ECO'].includes(call) && (m.roundPhase !== 'setup' || m.roundClockSec < 25)) return 'TIME';
  return null;
}

const rifles = (m: LiveMatchState, side: Side) => living(m, side).filter((u) => WEAPONS[u.weapon].price >= 1700).length;

/** Combina com o que está em campo agora? Contra gente a tela não conta onde o rival está, então ninguém opina. */
export function bookSuits(m: LiveMatchState, side: Side, call: BookCall, site?: 'A' | 'B'): 'good' | 'flat' | 'bad' {
  if (m.tape) return 'flat';
  const foes: Side = side === 'TR' ? 'CT' : 'TR';
  const [us, them] = [living(m, side).length, living(m, foes).length];
  const [ours, theirs] = site ? [near(m, side, site), near(m, foes, site)] : [0, 0];
  const pick = (good: boolean, bad: boolean) => (bad ? 'bad' : good ? 'good' : 'flat');
  switch (call) {
    case 'EXECUTAR': return pick(theirs <= 1 && us >= 3, theirs >= 3 || us < them - 1);
    case 'SPLIT': return pick(theirs === 2 && us >= them, theirs >= 4 || us < them);
    case 'CONTATO': return pick(theirs <= 1, theirs >= 3);
    case 'MEIO': return pick(us >= them && m.roundClockSec > 70, us < them || m.roundClockSec < 60);
    case 'PICK': return pick(us >= them && rifles(m, 'TR') >= 3, us < them || rifles(m, 'TR') < 2);
    case 'LURK': return pick(near(m, 'CT', m.targetSite) >= 3, m.roundClockSec < 55 || us < them);
    case 'POS_CRUZADO': return pick(us >= them, us < them - 1);
    case 'JOGAR_BOMBA': return pick(m.c4TimerSec < 25 || us < them, us > them && m.c4TimerSec > 30);
    case 'AVANCO': return pick(us >= them && m.roundElapsedSec < 30, us < them || rifles(m, 'CT') < 2);
    case 'CEDER': return pick(theirs >= 2 && theirs > ours, (theirs > 0 && theirs <= ours) || !living(m, 'CT').some((u) => u.hasKit));
    case 'INFO': return pick(near(m, 'TR', 'A') < 2 && near(m, 'TR', 'B') < 2, near(m, 'TR', 'A') >= 3 || near(m, 'TR', 'B') >= 3);
    case 'ROTACAO_CEDO': return pick(near(m, 'TR', 'A') >= 3 || near(m, 'TR', 'B') >= 3, near(m, 'TR', 'A') <= 2 && near(m, 'TR', 'B') <= 2 && m.roundElapsedSec > 40);
    case 'CRUZADO': return pick(theirs >= 2 && ours >= 2, theirs === 0 && near(m, 'TR', site === 'A' ? 'B' : 'A') >= 3);
    case 'DOBRAR_AWP': return pick(us >= them && rifles(m, 'TR') >= 3, us < them);
    case 'CACAR_ECO': return pick(rifles(m, 'TR') <= 1 && rifles(m, 'CT') >= 3, rifles(m, 'TR') >= 3 || us < them);
  }
}

export interface BookChoice { id: string; call: BookCall; site?: 'A' | 'B' }
/** As escolhas do livro para este lado agora: uma por bomb nas que pedem bomb. A que não existe neste mapa ou neste momento fica de fora. */
export const bookChoices = (m: LiveMatchState, side: Side): BookChoice[] =>
  BOOK_CALLS.flatMap((call): BookChoice[] => (CALL_BOOK[call].sites ? (['A', 'B'] as const).map((site) => ({ id: `${call}_${site}`, call, site })) : [{ id: call, call }]))
    .filter(({ call, site }) => !['PHASE', 'MAP'].includes(bookBlocker(m, side, call, site) ?? ''));
