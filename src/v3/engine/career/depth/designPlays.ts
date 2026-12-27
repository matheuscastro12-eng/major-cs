// O que o técnico faz com as jogadas: desenha uma, copia, muda, tira de circulação e traz de volta. O livro, o treino e a
// partida tratam a dele como outra qualquer; daqui sai só o que muda no save.
import { isOwnPlay, PLAY_ROLES } from '../../../data/plays.ts';
import type { Play } from '../../../data/plays.ts';
import type { MapId, Side } from '../../../types.ts';
import { changeOf, fitPlay, OWN_LIMIT, studyPlay } from '../../playDesign.ts';
import { playWay } from '../../plays.ts';
import type { FmCareerState } from '../types.ts';
import { droppedPlays, livePlay, ownPlays, playOf } from './ownPlays.ts';
import { BOOK_SIZE, decide, DESIGN_LEVEL, getMapPlaybook, levelOf } from './playbook.ts';
import { getDepth, round1, withDepth } from './state.ts';
import type { MapPlaybook, TrainingBlock, WeekBlocks } from './types.ts';

/** Apagadas do técnico que o save ainda guarda: dá para trazer de volta, e o histórico cita o nome delas. */
const KEPT_DROPPED = 12;

/** Quantas o técnico ainda pode desenhar neste lado do mapa. */
export const designsLeft = (state: FmCareerState, mapId: MapId, side: Side): number =>
  OWN_LIMIT - ownPlays(state).filter((p) => p.mapId === mapId && p.side === side && livePlay(state, p.id)).length;
/** O id que a próxima jogada desenhada neste mapa vai ter. */
export const nextDesignId = (state: FmCareerState, mapId: MapId): string => `own-${mapId.replace('de_', '')}-${state.nextSerial}`;

/** A jogada como o time a joga hoje, com quem o técnico arrastou no mapa: é daqui que a cópia e a mudança partem. */
export function drawnNow(state: FmCareerState, play: Play): Play {
  const spots = getMapPlaybook(state, play.mapId).moves?.[play.id]?.spots;
  return fitPlay({ ...play, men: Object.fromEntries(PLAY_ROLES.map((role) => [role, playWay(play, role, spots)])) as Play['men'] });
}

/** Do que o time sabia da jogada, o que sobra depois da mudança. Trocar tudo é aprender do zero; mexer pouco custa pouco, e nunca nada. */
const LOST = { span: 1.2, least: 3 } as const;
export function levelAfter(level: number, change: number): number {
  if (!change) return level;
  const known = Math.max(0, level - DESIGN_LEVEL);
  return round1(Math.max(Math.min(level, DESIGN_LEVEL), level - Math.max(LOST.least, known * Math.min(1, change * LOST.span))));
}

const without = <T>(map: Record<string, T> | undefined, ids: readonly string[]) => map && Object.fromEntries(Object.entries(map).filter(([id]) => !ids.includes(id)));

/** Os dias que ensaiam uma jogada seguem com a que entrou no lugar dela. Sem outra, voltam à mais crua do livro. */
function retarget(state: FmCareerState, from: string, to?: string): FmCareerState {
  const swap = (block: TrainingBlock): TrainingBlock => {
    if (block.scrim?.playId === from && to) return { ...block, scrim: { ...block.scrim, playId: to } };
    if (block.playId !== from) return block;
    const next = { ...block, playId: to };
    if (!to) delete next.playId;
    return next;
  };
  const all = (blocks: WeekBlocks) => blocks.map(swap) as WeekBlocks;
  const { schedule, scrimRoom } = getDepth(state), plan = state.workPlan?.schedule;
  return withDepth(plan ? { ...state, workPlan: { ...state.workPlan!, schedule: { ...plan, blocks: all(plan.blocks) } } } : state, {
    schedule: { ...schedule, blocks: all(schedule.blocks), ...(schedule.back && { back: schedule.back.map((b) => ({ ...b, block: swap(b.block) })) }) }, ...(scrimRoom && { scrimRoom: { ...scrimRoom, dates: scrimRoom.dates.map((d) => ({ ...d, before: swap(d.before) })) } }),
  });
}

/** De onde o desenho parte: a jogada que ele muda, a que ele copia, ou nenhuma. */
export interface DesignBase { edit?: string; copy?: string }

/** Com que domínio este desenho entra. */
export function designLevel(state: FmCareerState, draft: Play, { edit, copy }: DesignBase): number {
  const base = playOf(state, edit ?? copy);
  return base ? levelAfter(levelOf(getMapPlaybook(state, base.mapId), base.id), changeOf(drawnNow(state, base), draft)) : DESIGN_LEVEL;
}

/**
 * Guarda o desenho. Mudar uma da casa cria a cópia do técnico no lugar dela, e a original sai de circulação, à mão para voltar.
 * Desenho impossível ou lado no limite devolve o mesmo estado.
 */
export function saveDesign(state: FmCareerState, draft: Play, base: DesignBase = {}): FmCareerState {
  const source = playOf(state, base.edit ?? base.copy);
  const mine = base.edit && isOwnPlay(base.edit) ? livePlay(state, base.edit) : undefined;
  if ((base.edit || base.copy) && (!source || source.mapId !== draft.mapId || source.side !== draft.side)) return state;
  if (base.edit && !livePlay(state, base.edit)) return state;
  if ((!mine && designsLeft(state, draft.mapId, draft.side) <= 0) || studyPlay(draft).blocked) return state;
  const id = mine?.id ?? nextDesignId(state, draft.mapId), from = mine ? mine.from : source && (source.from ?? source.id);
  const drawn = { ...draft };
  delete drawn.from;
  const play: Play = { ...drawn, id, name: draft.name.trim(), ...(from && { from }) };
  const book = getMapPlaybook(state, play.mapId), list = book.plays[play.side];
  const change = source ? changeOf(drawnNow(state, source), play) : 1;
  const old = source?.id ?? '', who = book.moves?.[old]?.who;
  // Quem joga em cada posição continua; o lugar arrastado agora é do desenho. O que a demo mostrou e a conta dos rounds valem só para o que ficou igual.
  const [seen, tally] = [book.seen?.[old], book.tally?.[old]];
  const slot = base.edit ? list.map((p) => (p === base.edit ? id : p)) : list.length < BOOK_SIZE[play.side].max ? [...list, id] : list;
  const next: MapPlaybook = {
    ...book, plays: { ...book.plays, [play.side]: slot }, mastery: { ...book.mastery, [id]: designLevel(state, draft, base) },
    moves: { ...without(book.moves, [id]), ...(who && { [id]: { who } }) },
    seen: { ...without(book.seen, [id]), ...(base.edit && seen && change < 1 && { [id]: round1(seen * (1 - change)) }) },
    tally: { ...without(book.tally, [id]), ...(base.edit && tally && change <= 0.5 && { [id]: tally }) },
  };
  const saved = withDepth(mine ? state : { ...state, nextSerial: state.nextSerial + 1 }, {
    ownPlays: mine ? ownPlays(state).map((p) => (p.id === id ? play : p)) : [...ownPlays(state), play],
    ...(base.edit && !mine && { droppedPlays: [base.edit, ...droppedPlays(state)] }),
  });
  return decide(forgetOld(base.edit && !mine ? retarget(saved, base.edit, id) : saved), next);
}

/** As apagadas há mais tempo somem de vez, com o que o livro guardava delas. */
function forgetOld(state: FmCareerState): FmCareerState {
  const old = droppedPlays(state).filter(isOwnPlay).slice(KEPT_DROPPED);
  if (!old.length) return state;
  const books = Object.fromEntries(Object.entries(state.depth!.playbooks).map(([id, book]) => [id, book && {
    ...book, mastery: without(book.mastery, old)!, ...(book.moves && { moves: without(book.moves, old) }), ...(book.seen && { seen: without(book.seen, old) }), ...(book.tally && { tally: without(book.tally, old) }),
  }]));
  return withDepth(state, { ownPlays: ownPlays(state).filter((p) => !old.includes(p.id)), droppedPlays: droppedPlays(state).filter((id) => !old.includes(id)), playbooks: books });
}

/** O livro do lado está no mínimo: esta não pode sair agora. */
export function isLastPlay(state: FmCareerState, playId: string): boolean {
  const play = livePlay(state, playId), list = play && getMapPlaybook(state, play.mapId).plays[play.side];
  return !!list?.includes(playId) && list.length <= BOOK_SIZE[play!.side].min;
}

/** Tira a jogada do livro e de circulação. Domínio, contas e ajustes ficam guardados para quando ela voltar. */
export function dropPlay(state: FmCareerState, playId: string): FmCareerState {
  const play = livePlay(state, playId);
  if (!play || isLastPlay(state, playId)) return state;
  const book = getMapPlaybook(state, play.mapId);
  const plays = { ...book.plays, [play.side]: book.plays[play.side].filter((id) => id !== playId) };
  return decide(forgetOld(withDepth(retarget(state, playId), { droppedPlays: [playId, ...droppedPlays(state)] })), { ...book, plays });
}

/** As que o técnico tirou de circulação neste lado do mapa, da mais recente à mais antiga. */
export const droppedOf = (state: FmCareerState, mapId: MapId, side: Side): Play[] =>
  droppedPlays(state).flatMap((id) => { const play = playOf(state, id); return play?.mapId === mapId && play.side === side ? play : []; });
export const canRestore = (state: FmCareerState, playId: string): boolean => {
  const play = playOf(state, playId);
  return !!play && droppedPlays(state).includes(playId) && (!isOwnPlay(playId) || designsLeft(state, play.mapId, play.side) > 0);
};

/** Devolve a jogada ao mapa, com o que o time já sabia dela. O livro segue como está: quem quer ela nele a põe. */
export function restorePlay(state: FmCareerState, playId: string): FmCareerState {
  if (!canRestore(state, playId)) return state;
  return withDepth(state, { droppedPlays: droppedPlays(state).filter((id) => id !== playId) });
}

/** A jogada da casa que esta cópia substituiu, se ela está fora de circulação. */
export function originalOf(state: FmCareerState, playId: string): Play | undefined {
  const from = isOwnPlay(playId) ? playOf(state, playId)?.from : undefined;
  return from && droppedPlays(state).includes(from) ? playOf(state, from) : undefined;
}
/** A original volta ao lugar da cópia, e a cópia sai de circulação. */
export function backToOriginal(state: FmCareerState, playId: string): FmCareerState {
  const play = livePlay(state, playId), original = originalOf(state, playId);
  if (!play || !original || !canRestore(state, original.id)) return state;
  const book = getMapPlaybook(state, play.mapId);
  const swapped = book.plays[play.side].map((id) => (id === playId ? original.id : id));
  const next = withDepth(retarget(state, playId, original.id), { droppedPlays: [playId, ...droppedPlays(state).filter((id) => id !== original.id)] });
  return decide(forgetOld(next), { ...book, plays: { ...book.plays, [play.side]: swapped } });
}
