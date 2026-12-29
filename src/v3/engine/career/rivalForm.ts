// O outro time também vive a temporada: treina toda semana, se entrosa e chega ao fim do ano mais pronto do que começou.
// Sem isto só o clube do jogador crescia, e o ano ficava mais fácil a cada mês.
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId } from '../../types.ts';
import { clamp } from '../career.ts';
import { absWeek, getUserClub, mean, startersOf } from './shared.ts';
import type { FmCareerState, FmMatchRecord } from './types.ts';

/** Semanas até um rival estar tão entrosado e treinado quanto a estrutura dele deixa. */
const SETTLED_WEEKS = 24;
/** Quanto da rotina de um clube de ponta cada divisão sustenta. */
const ROUTINE: Record<RealClub['tier'], number> = { 1: 1, 2: 0.85, 3: 0.65 };
/** Entrosamento do começo da temporada e o que o ano soma a ele, na mesma escala do nosso. */
const START_CHEMISTRY = 62;
const YEAR_CHEMISTRY = 34;

/** Do começo da carreira até a rotina cheia, 0..1. */
export const rivalRoutine = (state: FmCareerState, opponent: Pick<RealClub, 'tier'>): number =>
  Math.min(1, (absWeek(state) - 1) / SETTLED_WEEKS) * ROUTINE[opponent.tier];

/** Moral e entrosamento deles, em pontos de força e com os mesmos pesos dos nossos. */
export const rivalMood = (state: FmCareerState, opponent: RealClub): number =>
  (mean(startersOf(opponent).map((p) => p.morale)) - 70) * 0.04 + (START_CHEMISTRY + YEAR_CHEMISTRY * rivalRoutine(state, opponent) - 60) * 0.04;

// ─── O time a ser batido ─────────────────────────────────────────────────────

/** Jogos que o circuito ainda tem na cabeça. */
const TAPE_MATCHES = 30;
/** Com menos jogos que isto ninguém montou dossiê nenhum. */
const TAPE_MIN = 8;
/** Aproveitamento em que começam a estudar o time, e o que falta dele até o estudo completo. */
const HUNT_FROM = 0.55, HUNT_SPAN = 0.35;
/** Até aqui no ranking todo rival estuda o time inteiro; daqui a HUNT_SAFE isso some. Time pequeno em boa fase não vira alvo. */
const HUNT_TOP = 5, HUNT_SAFE = 30;
/** O estudo completo, em pontos de força. */
const HUNT_MAX = 9;
/** Mapa que o time quase não mostrou guarda parte da surpresa: com MAP_TAPE jogos nele, não sobra nada. */
const MAP_FRESH = 0.6, MAP_TAPE = 6;

export interface Hunt {
  /** Quanto eles entram melhor preparados neste mapa, em pontos de força. */
  strength: number;
  won: number;
  matches: number;
  /** Vezes que o time mostrou este mapa nesses jogos. */
  shown: number;
}
interface Tape { won: number; matches: number; maps: Partial<Record<MapId, number>> }
const tapes = new WeakMap<readonly FmMatchRecord[], Tape>();
function tapeOf(history: readonly FmMatchRecord[]): Tape {
  let tape = tapes.get(history);
  if (!tape) {
    const recent = history.slice(0, TAPE_MATCHES), maps: Tape['maps'] = {};
    for (const m of recent) for (const { mapId } of m.maps ?? [m]) maps[mapId] = (maps[mapId] ?? 0) + 1;
    tapes.set(history, (tape = { won: recent.filter((m) => m.result === 'V').length, matches: recent.length, maps }));
  }
  return tape;
}

/** Quem ganha sempre vira o time que todo mundo estuda: os rivais chegam com mais preparo contra ele, e menos nos mapas que ele pouco mostrou. */
export function huntOf(state: FmCareerState, map: MapId): Hunt {
  const { won, matches, maps } = tapeOf(state.matchHistory);
  const shown = maps[map] ?? 0;
  if (matches < TAPE_MIN) return { strength: 0, won, matches, shown };
  const form = clamp((won / matches - HUNT_FROM) / HUNT_SPAN, 0, 1);
  const fame = clamp((HUNT_SAFE - getUserClub(state).vrsRank) / (HUNT_SAFE - HUNT_TOP), 0, 1);
  const tape = MAP_FRESH + (1 - MAP_FRESH) * Math.min(1, shown / MAP_TAPE);
  return { strength: HUNT_MAX * form * fame * tape * Math.min(1, matches / TAPE_MATCHES), won, matches, shown };
}
