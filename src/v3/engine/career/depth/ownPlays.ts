// As jogadas que o técnico desenhou, dentro do save, e as que ele tirou de circulação. Quem precisa de uma jogada pelo id na
// carreira pergunta aqui: o catálogo da casa sozinho não conhece as dele.
import { findPlay, isOwnPlay, playsOf } from '../../../data/plays.ts';
import type { Play } from '../../../data/plays.ts';
import type { MapId, Side } from '../../../types.ts';
import type { FmCareerState } from '../types.ts';

/** O livro de um lado nunca fica com menos jogadas do que isto. */
export const FEWEST_PLAYS = 2;
const NONE: readonly never[] = [];
/** Todas as dele, com as apagadas junto: o histórico ainda cita o nome delas. */
export const ownPlays = (state: Pick<FmCareerState, 'depth'>): readonly Play[] => state.depth?.ownPlays ?? NONE;
/** Ids fora de circulação, da casa ou dele, da mais recente à mais antiga. */
export const droppedPlays = (state: Pick<FmCareerState, 'depth'>): readonly string[] => state.depth?.droppedPlays ?? NONE;

/** A jogada deste id, mesmo a apagada. */
export const playOf = (state: Pick<FmCareerState, 'depth'>, id: string | null | undefined): Play | undefined => findPlay(id, ownPlays(state));
/** A jogada deste id, se ainda dá para treinar e chamar. */
export const livePlay = (state: Pick<FmCareerState, 'depth'>, id: string | null | undefined): Play | undefined => (droppedPlays(state).includes(id!) ? undefined : playOf(state, id));

/** As jogadas de um lado do mapa que o time pode usar. A cópia de uma da casa que saiu entra no lugar dela; as outras do técnico vêm no fim. */
export function poolOf(state: Pick<FmCareerState, 'depth'>, mapId: MapId, side: Side): Play[] {
  const gone = droppedPlays(state);
  const mine = ownPlays(state).filter((p) => p.mapId === mapId && p.side === side && !gone.includes(p.id));
  const house = playsOf(mapId, side);
  if (!mine.length && !gone.length) return house;
  const heirs = new Map<string, Play>();
  for (const p of mine) if (p.from && gone.includes(p.from) && !isOwnPlay(p.from) && !heirs.has(p.from)) heirs.set(p.from, p);
  const taken = new Set(heirs.values());
  return [...house.flatMap((p) => (gone.includes(p.id) ? heirs.get(p.id) ?? [] : p)), ...mine.filter((p) => !taken.has(p))];
}
