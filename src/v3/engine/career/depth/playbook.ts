// O livro de jogadas de cada mapa e o plano anti-strat contra o próximo adversário.
import { MAP_IDS, MAP_UNIT_POSITIONS } from '../../../data/maps.ts';
import { PLAY_ROLES, playById, playSpots, playsOf } from '../../../data/plays.ts';
import type { Play, PlayKind } from '../../../data/plays.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import type { MapId, PlayerRole, PlayRow, Side } from '../../../types.ts';
import { ATTR, clamp, decimalText, mapDisplayName } from '../../career.ts';
import { findPath, laneMetres } from '../../liveMatch.ts';
import { castPlay, OWNER_SLOT } from '../../plays.ts';
import { lightestZone, readHeatmap, usualDefense } from '../demo.ts';
import { analyzeDemo, demoSessionsLeft, getHiddenVices, getRevealedVices, spendDemoSession } from '../depthMechanics.ts';
import { stampPrep } from '../diary.ts';
import { chosenAnswer } from '../prepCards.ts';
import { absWeek, getUserClub, pushNews, startersOf } from '../shared.ts';
import type { FmCareerState, MapZone, OpponentHeatmap } from '../types.ts';
import { getStaffAttributes } from './staff.ts';
import { getDepth, hash01, pct, round1, withDepth } from './state.ts';
import type { AntiEcoProtocol, AntiStratPlan, MapPlaybook, MapPlaybookChange, OldPlaybook, PistolProtocol, PlayMoves } from './types.ts';

// ─── Catálogo ────────────────────────────────────────────────────────────────

export const PISTOL_PROTOCOLS: Record<PistolProtocol, string> = {
  EXECUCAO_RAPIDA: 'Velocidade em bloco', DEFAULT_ESPACADO: 'Espaçado, sem trocar de graça', STACK_SURPRESA: 'Aposta em um lado',
};
export const ANTI_ECO_PROTOCOLS: Record<AntiEcoProtocol, string> = {
  DISTANCIA: 'Jogar longe', AGRESSIVO: 'Caçar cedo', UTILITARIA_PESADA: 'Gastar granada',
};

/** Quantas jogadas de cada lado cabem no livro, e quantas o assistente leva. */
export const BOOK_SIZE: Record<Side, { min: number; max: number; usual: number }> = { TR: { min: 2, max: 6, usual: 4 }, CT: { min: 2, max: 5, usual: 3 } };
const SIDES: Side[] = ['TR', 'CT'];
const usualPlays = (mapId: MapId): Record<Side, string[]> =>
  ({ TR: playsOf(mapId, 'TR').slice(0, BOOK_SIZE.TR.usual).map((p) => p.id), CT: playsOf(mapId, 'CT').slice(0, BOOK_SIZE.CT.usual).map((p) => p.id) });

// ─── Livro ───────────────────────────────────────────────────────────────────

/** Domínio de uma jogada que o time nunca ensaiou, e quanto o mapa em que o clube já joga bem ajuda. */
const UNKNOWN = 20;
/** Quanto uma jogada do livro começa acima ou abaixo da média do mapa. A soma do livro dá zero. */
const UNEVEN = 24;
/** Mapa que o clube já joga bem começa mais dominado. */
const mapLevel = ({ mapWinrates }: RealClub, mapId: MapId): number => clamp(50 + (mapWinrates[mapId] - 55) * 0.5, 35, 65);

/** Com que domínio o clube chega em cada jogada do mapa. `level` é a média do livro do assistente. */
function startMastery(club: RealClub, mapId: MapId, level = mapLevel(club, mapId)): Record<string, number> {
  const usual = usualPlays(mapId);
  const book = [...usual.TR, ...usual.CT];
  const roll = (id: string) => hash01(`${club.id}-${id}-dominio`);
  const middle = book.reduce((sum, id) => sum + roll(id), 0) / book.length;
  return Object.fromEntries(SIDES.flatMap((side) => playsOf(mapId, side)).map(({ id }) =>
    [id, Math.round(book.includes(id) ? level + (roll(id) - middle) * UNEVEN : UNKNOWN + (roll(id) - 0.5) * 12)]));
}

/** Os donos de sempre: quem segura cada bomb pela função, na jogada que abre o livro de CT. */
function usualOwners(state: FmCareerState, mapId: MapId): MapPlaybook['ctAnchors'] {
  const men = Object.entries(castPlay(playsOf(mapId, 'CT')[0], startersOf(getUserClub(state))));
  const at = (slot: PlayerRole) => men.find(([, s]) => s === slot)?.[0] ?? null;
  return { A: at(OWNER_SLOT.A), B: at(OWNER_SLOT.B) };
}

const defaultPlaybook = (state: FmCareerState, mapId: MapId): MapPlaybook => ({
  mapId, plays: usualPlays(mapId), mastery: startMastery(getUserClub(state), mapId), ctAnchors: usualOwners(state, mapId),
  pistol: { CT: 'DEFAULT_ESPACADO', TR: 'EXECUCAO_RAPIDA' }, antiEco: 'DISTANCIA', familiarity: 0,
});

/** Domínio de uma jogada do mapa. */
export const levelOf = (book: Pick<MapPlaybook, 'mastery'>, playId: string): number => book.mastery[playId] ?? UNKNOWN;
const averageLevel = (book: Pick<MapPlaybook, 'plays' | 'mastery'>): number => {
  const all = [...book.plays.TR, ...book.plays.CT];
  return round1(all.reduce((sum, id) => sum + levelOf(book, id), 0) / Math.max(1, all.length));
};

/** Livro do mapa. O bomb de quem não é mais titular fica com quem entrou: sempre há um dono, e nunca o mesmo nos dois. */
export function getMapPlaybook(state: FmCareerState, mapId: MapId): MapPlaybook {
  const book = getDepth(state).playbooks[mapId] ?? defaultPlaybook(state, mapId);
  const team = startersOf(getUserClub(state)).map((p) => p.id);
  const keep = (id: string | null) => (id && team.includes(id) ? id : null);
  let [A, B] = [keep(book.ctAnchors.A), keep(book.ctAnchors.B)];
  if (!A || !B) {
    const usual = usualOwners(state, mapId);
    const heir = (first: string | null, taken: string | null) => [first, usual.A, usual.B, ...team].find((id) => id && id !== taken) ?? null;
    A ??= heir(usual.A, B);
    B ??= heir(usual.B, A);
  }
  return { ...book, ctAnchors: { A, B }, familiarity: averageLevel(book) };
}
export const getPlaybooks = (state: FmCareerState): MapPlaybook[] => MAP_IDS.map((id) => getMapPlaybook(state, id));

const savePlaybook = (state: FmCareerState, book: MapPlaybook): FmCareerState =>
  withDepth(state, { playbooks: { ...getDepth(state).playbooks, [book.mapId]: { ...book, familiarity: averageLevel(book) } } });
const decide = (state: FmCareerState, book: MapPlaybook): FmCareerState => stampPrep(savePlaybook(state, book), `book-${book.mapId}`);

/** Muda o dono de um bomb, o pistol ou o jogo contra eco. Âncoras precisam ser titulares diferentes. */
export function setMapPlaybook(state: FmCareerState, mapId: MapId, change: MapPlaybookChange): FmCareerState {
  const current = getMapPlaybook(state, mapId);
  const next: MapPlaybook = { ...current, ...change, ctAnchors: { ...current.ctAnchors, ...change.ctAnchors }, pistol: { ...current.pistol, ...change.pistol } };
  const starters = startersOf(getUserClub(state)).map((p) => p.id);
  const { A, B } = next.ctAnchors;
  if ((A && !starters.includes(A)) || (B && !starters.includes(B)) || (A && A === B)) return state;
  const same = A === current.ctAnchors.A && B === current.ctAnchors.B && next.antiEco === current.antiEco && SIDES.every((side) => next.pistol[side] === current.pistol[side]);
  return same ? state : decide(state, next);
}

// ─── Jogadas ─────────────────────────────────────────────────────────────────

/** Põe a jogada no livro do mapa, ou tira. Livro no limite devolve o mesmo estado. */
export function togglePlay(state: FmCareerState, playId: string): FmCareerState {
  const play = playById(playId);
  if (!play) return state;
  const book = getMapPlaybook(state, play.mapId);
  const mine = book.plays[play.side];
  const next = mine.includes(playId) ? mine.filter((id) => id !== playId) : [...mine, playId];
  const { min, max } = BOOK_SIZE[play.side];
  return next.length < min || next.length > max ? state : decide(state, { ...book, plays: { ...book.plays, [play.side]: next } });
}

/** Mexer num homem da jogada: o time desaprende um pouco dela. */
export const MOVE_COST = 6;
const FLOOR = 10;
const afterCost = (level: number): number => Math.max(Math.min(FLOOR, level), level - MOVE_COST);

/** Quem joga em cada posição desta jogada hoje. */
export function playCast(state: FmCareerState, play: Play, book = getMapPlaybook(state, play.mapId)): Record<PlayerRole, string> {
  const men = castPlay(play, startersOf(getUserClub(state)), book.moves?.[play.id]?.who, book.ctAnchors);
  return Object.fromEntries(Object.entries(men).map(([id, slot]) => [slot, id])) as Record<PlayerRole, string>;
}

const walked = (mapId: MapId, from: string, to: string): number => {
  let [at, metres] = [from, 0];
  for (const next of findPath(mapId, from, to)) {
    metres += laneMetres(mapId, at, next);
    at = next;
  }
  return metres;
};
const halves = new Map<string, string[]>();
/** Onde dá para pôr alguém antes de a jogada sair: a metade do mapa que é do lado dele, e onde uma jogada do lado já põe gente. O TR não espera dentro do bomb. */
export function sideSpots(mapId: MapId, side: Side): string[] {
  const key = `${mapId} ${side}`;
  const known = halves.get(key);
  if (known) return known;
  const { siteA, siteB } = MAP_UNIT_POSITIONS[mapId];
  const never = ['TSpawn', 'CTSpawn', ...(side === 'TR' ? [siteA, siteB] : [])];
  const used = new Set(playsOf(mapId, side).flatMap((p) => Object.values(p.men).map(([first]) => first)));
  const list = playSpots(mapId).filter((id) => used.has(id)
    || (!never.includes(id) && (walked(mapId, 'TSpawn', id) < walked(mapId, 'CTSpawn', id)) === (side === 'TR')));
  halves.set(key, list);
  return list;
}

/** Troca quem joga numa posição, ou o lugar em que ela espera. Quem estava nela vai para a posição do outro. */
export function movePlay(state: FmCareerState, playId: string, slot: PlayerRole, to: { who?: string; spot?: string }): FmCareerState {
  const play = playById(playId);
  if (!play) return state;
  const book = getMapPlaybook(state, play.mapId);
  const now = book.moves?.[playId] ?? {};
  const cast = playCast(state, play, book);
  const old = to.who === undefined ? undefined : PLAY_ROLES.find((r) => cast[r] === to.who);
  if (to.who !== undefined && (!old || old === slot)) return state;
  if (to.spot !== undefined && (to.spot === (now.spots?.[slot] ?? play.men[slot][0]) || !sideSpots(play.mapId, play.side).includes(to.spot))) return state;
  const moves: PlayMoves = {
    ...now,
    ...(old && { who: { ...cast, [slot]: to.who, [old]: cast[slot] } }),
    ...(to.spot !== undefined && { spots: { ...now.spots, [slot]: to.spot } }),
  };
  return decide(state, { ...book, moves: { ...book.moves, [playId]: moves }, mastery: { ...book.mastery, [playId]: afterCost(levelOf(book, playId)) } });
}

/** A jogada volta ao desenho da casa. */
export function resetPlay(state: FmCareerState, playId: string): FmCareerState {
  const play = playById(playId);
  const book = play && getMapPlaybook(state, play.mapId);
  if (!book?.moves?.[playId]) return state;
  return decide(state, { ...book, moves: Object.fromEntries(Object.entries(book.moves).filter(([id]) => id !== playId)) });
}

/** O livro deste mapa é o que o assistente montaria? */
export function isUsualBook(state: FmCareerState, mapId: MapId): boolean {
  const book = getMapPlaybook(state, mapId);
  const base = usualBook(state, mapId);
  return !Object.keys(book.moves ?? {}).length && SIDES.every((side) => book.plays[side].length === base.plays[side].length && base.plays[side].every((id) => book.plays[side].includes(id)) && book.pistol[side] === base.pistol[side])
    && book.antiEco === base.antiEco && book.ctAnchors.A === base.ctAnchors.A && book.ctAnchors.B === base.ctAnchors.B;
}
const usualBook = (state: FmCareerState, mapId: MapId): MapPlaybook => getMapPlaybook({ ...state, depth: { ...getDepth(state), playbooks: {} } }, mapId);

/** Devolve o mapa ao assistente: as jogadas, os homens, os donos e o jogo barato. O domínio de cada jogada fica. */
export function resetBook(state: FmCareerState, mapId: MapId): FmCareerState {
  if (isUsualBook(state, mapId)) return state;
  const { mastery, seen, tally } = getMapPlaybook(state, mapId);
  return decide(state, { ...usualBook(state, mapId), mastery, ...(seen && { seen }), ...(tally && { tally }) });
}

// ─── Domínio ─────────────────────────────────────────────────────────────────

/** Quem ensina bem acelera. Perto do teto, cada treino acrescenta menos. */
const learn = (state: FmCareerState, level: number, amount: number): number =>
  round1(pct(level + amount * (1 + getStaffAttributes(state).tatica / 200) * (1 - level / 120)));

/** Um treino de uma jogada só. */
export function learnPlay(state: FmCareerState, playId: string, amount: number): FmCareerState {
  const play = playById(playId);
  if (!play) return state;
  const book = getMapPlaybook(state, play.mapId);
  return savePlaybook(state, { ...book, mastery: { ...book.mastery, [playId]: learn(state, levelOf(book, playId), amount) } });
}
/** O mais que uma jogada aprende numa scrim, por menor que seja o livro. */
const SCRIM_CAP = 9;
/** Treino do livro inteiro do mapa: o tempo se divide entre as jogadas que ele tem. */
export function learnBook(state: FmCareerState, mapId: MapId, total: number): FmCareerState {
  const book = getMapPlaybook(state, mapId);
  const all = [...book.plays.TR, ...book.plays.CT];
  const each = Math.min(SCRIM_CAP, total / all.length);
  return savePlaybook(state, { ...book, mastery: { ...book.mastery, ...Object.fromEntries(all.map((id) => [id, learn(state, levelOf(book, id), each)])) } });
}
/** A jogada de TR do livro que mais precisa de treino: é o que o assistente ensaia quando ninguém escolhe. */
export const weakestPlay = (state: FmCareerState, mapId: MapId): string => {
  const book = getMapPlaybook(state, mapId);
  return book.plays.TR.reduce((a, b) => (levelOf(book, b) < levelOf(book, a) ? b : a));
};

/** O livro dos sete mapas de uma vez. */
export const shiftBooks = (state: FmCareerState, by: number): FmCareerState => withDepth(state, {
  playbooks: Object.fromEntries(MAP_IDS.map((id) => {
    const book = getMapPlaybook(state, id);
    const mine = new Set([...book.plays.TR, ...book.plays.CT]);
    const mastery = Object.fromEntries(Object.entries(book.mastery).map(([play, level]) => [play, mine.has(play) ? round1(pct(level + by)) : level]));
    return [id, { ...book, mastery, familiarity: averageLevel({ ...book, mastery }) }];
  })),
});

/** O que cada vez em campo ensina. */
const LIVE_LESSON = 1.2;
/** Depois do mapa: cada jogada que saiu ensina um pouco, entra na conta de rounds ganhos e fica na demo que os próximos vão ver. */
export function creditPlays(state: FmCareerState, mapId: MapId, calls: readonly (Pick<PlayRow, 'id' | 'total' | 'won'> & Partial<PlayRow>)[]): FmCareerState {
  const mine = calls.filter(({ id, total }) => total > 0 && playById(id)?.mapId === mapId);
  if (!mine.length) return state;
  const book = getMapPlaybook(state, mapId);
  const [mastery, seen, tally] = [{ ...book.mastery }, { ...book.seen }, { ...book.tally }];
  for (const { id, total, won, asked, out, late } of mine) {
    mastery[id] = learn(state, levelOf(book, id), LIVE_LESSON * total);
    seen[id] = round1((seen[id] ?? 0) + total);
    tally[id] = { total: (tally[id]?.total ?? 0) + total, won: (tally[id]?.won ?? 0) + won, last: { total, won, ...(asked && { asked, out, ...(late && { late }) }) } };
  }
  return savePlaybook(state, { ...book, mastery, seen, tally });
}

/** Parte do que se mostra num treino que chega às demos dos outros. */
const GOSSIP = 0.25;
/** As jogadas que saíram num treino ficam um pouco menos novas para todo mundo. */
export function showPlays(state: FmCareerState, mapId: MapId, shown: Record<string, number>): FmCareerState {
  if (!Object.keys(shown).length) return state;
  const book = getMapPlaybook(state, mapId);
  const seen = { ...book.seen };
  for (const [id, times] of Object.entries(shown)) seen[id] = round1((seen[id] ?? 0) + times * GOSSIP);
  return savePlaybook(state, { ...book, seen });
}

/** Parte do que o time aprendeu além do que já sabia que se perde numa semana, e quanto da demo ainda interessa na seguinte. */
const RUST = 0.05;
const REMEMBERED = 0.6;
/** Fim da semana: o que não se treina enferruja, e o que ninguém viu há tempo volta a ser novidade. */
export function rustPlays(state: FmCareerState): FmCareerState {
  const { playbooks } = getDepth(state);
  const saved = MAP_IDS.filter((id) => playbooks[id]);
  if (!saved.length) return state;
  const club = getUserClub(state);
  return withDepth(state, {
    playbooks: { ...playbooks, ...Object.fromEntries(saved.map((id) => {
      const book = playbooks[id]!;
      const start = startMastery(club, id);
      const mastery = Object.fromEntries(Object.entries(book.mastery).map(([play, level]) => [play, level > (start[play] ?? level) ? round1(level - (level - start[play]) * RUST) : level]));
      const seen = Object.fromEntries(Object.entries(book.seen ?? {}).map(([play, times]) => [play, round1(times * REMEMBERED)]).filter(([, times]) => Number(times) > 0));
      return [id, { ...book, mastery, ...(book.seen && { seen }), familiarity: averageLevel({ ...book, mastery }) }];
    })) },
  });
}

// ─── Save antigo ─────────────────────────────────────────────────────────────

/** A jogada que faz o que o esquema antigo fazia. */
const OLD_KIND: Record<OldPlaybook['ctSetup'] | OldPlaybook['trSetup'], PlayKind> = {
  '2-1-2': 'HOLD', '1-3-1': 'HOLD', AGGRESSIVE_INFO: 'PUSH', RETAKE_HEAVY: 'RETAKE',
  DEFAULT_CONTROL: 'DEFAULT', FAST_EXEC: 'EXEC', SPLIT_MID: 'SPLIT', LURK_PRESSURE: 'SPLIT',
};
/** O que o time já jogava ele sabe um pouco mais que o resto. */
const OLD_HABIT = 6;

/** O livro de um esquema por lado vira livro de jogadas, com a mesma familiaridade, e a prancheta salva vai para a jogada que mais se parece com ela. */
export function upgradeBooks(state: FmCareerState): FmCareerState {
  const saved = getDepth(state).playbooks as Partial<Record<MapId, MapPlaybook | OldPlaybook>>;
  const boards = state.tactics?.byMap ?? {};
  const isOld = (book: MapPlaybook | OldPlaybook | undefined): book is OldPlaybook => !!book && !('plays' in book);
  const old = MAP_IDS.filter((id) => isOld(saved[id]) || SIDES.some((side) => boards[id]?.[side]?.assignments));
  if (!old.length) return state;
  const club = getUserClub(state);
  const pairOf = ({ ctAnchors: { A, B } }: OldPlaybook) => [A, B].sort().join();
  const pairs = old.flatMap((id) => { const had = saved[id]; return isOld(had) ? [pairOf(had)] : []; });
  /**
   * O padrão de antes era a mesma dupla em todo mapa, o lurker num bomb e a âncora no outro. A função de um deles pode ter mudado
   * desde então: a dupla que se repete, sem decisão marcada neste mapa, ainda é a do padrão, e recebe os donos de hoje.
   */
  const ownersOf = (had: OldPlaybook) => {
    const usual = usualOwners(state, had.mapId), pair = pairOf(had);
    const untouched = state.prepDays?.[`book-${had.mapId}`] === undefined && pairs.filter((p) => p === pair).length > 1;
    return untouched || pair === [usual.A, usual.B].sort().join() ? usual : had.ctAnchors;
  };
  const books = Object.fromEntries(old.map((id) => {
    const had = saved[id];
    const plays = usualPlays(id);
    let book = isOld(had) ? { ...defaultPlaybook(state, id), ctAnchors: ownersOf(had), pistol: had.pistol, antiEco: had.antiEco } : had ?? defaultPlaybook(state, id);
    if (isOld(had)) {
      const mastery = startMastery(club, id, had.familiarity);
      for (const [side, setup] of [['TR', had.trSetup], ['CT', had.ctSetup]] as const) {
        const known = plays[side].find((play) => playById(play)!.kind === OLD_KIND[setup]);
        if (known) mastery[known] = Math.round(pct(mastery[known] + OLD_HABIT));
      }
      book = { ...book, mastery };
    }
    for (const side of SIDES) book = withOldBoard(state, book, side, boards[id]?.[side]?.assignments);
    return [id, { ...book, familiarity: averageLevel(book) }];
  }));
  const byMap = Object.fromEntries(Object.entries(boards).map(([id, sides]) => [id, Object.fromEntries(Object.entries(sides).map(([side, { pace }]) => [side, { pace }]))]));
  return { ...withDepth(state, { playbooks: { ...getDepth(state).playbooks, ...books } }), ...(state.tactics && { tactics: { ...state.tactics, byMap } }) };
}

/** Padrão de CT de antes, com homem parado na base, na ordem das funções. */
const FIRST_CT: Record<MapId, string[]> = {
  de_mirage: ['Jungle', 'SnipersNest', 'Stairs', 'CTSpawn', 'BombsiteB'],
  de_inferno: ['Library', 'Arch', 'Pit', 'Ruins', 'BombsiteB'],
  de_dust2: ['CTSpawn', 'MidDoors', 'ARamp', 'UnderA', 'BombsiteB'],
  de_ancient: ['CTSpawn', 'TopofMid', 'House', 'Alley', 'BombsiteB'],
  de_anubis: ['Heaven', 'TunnelStairs', 'Tunnel', 'PalaceInterior', 'BombsiteB'],
  de_nuke: ['Heaven', 'Garage', 'Hell', 'Ramp', 'BombsiteB'],
  de_train: ['CTSpawn', 'Tunnels', 'Connector', 'Entrance', 'BombsiteB'],
};

/**
 * As posições que o técnico deixou na prancheta deste lado, na jogada que abre o livro dele. Trocar só o ritmo já gravava as
 * cinco junto, na ordem das funções: quem ficou nelas nunca mexeu, e recebe o padrão de hoje. Quem foi vendido some da lista.
 */
function withOldBoard(state: FmCareerState, book: MapPlaybook, side: Side, spots: Record<string, string> | undefined): MapPlaybook {
  if (!spots) return book;
  const play = playById(book.plays[side][0])!;
  const team = startersOf(getUserClub(state)).filter((p) => spots[p.id]);
  const asWas = (list: readonly string[]) => { let from = 0; return Object.values(spots).every((spot) => (from = list.indexOf(spot, from) + 1) > 0); };
  const byRole = castPlay(play, startersOf(getUserClub(state)));
  const { ct, tr } = MAP_UNIT_POSITIONS[book.mapId];
  if ((side === 'TR' ? [tr] : [FIRST_CT[book.mapId], ct]).some(asWas) || team.every((p) => spots[p.id] === play.men[byRole[p.id]][0])) return book;
  const men = castPlay(play, startersOf(getUserClub(state)), undefined, book.ctAnchors);
  const moved = team.filter((p) => playSpots(book.mapId).includes(spots[p.id]) && spots[p.id] !== play.men[men[p.id]][0]);
  return moved.length ? { ...book, moves: { ...book.moves, [play.id]: { spots: Object.fromEntries(moved.map((p) => [men[p.id], spots[p.id]])) } } } : book;
}

// ─── Anti-strat ──────────────────────────────────────────────────────────────

const ZONE: Record<MapZone, string> = { A: 'bomb A', MID: 'meio', B: 'bomb B' };
const ranked = (rates: OpponentHeatmap['attackRates']) => (Object.entries(rates) as [MapZone, number][]).sort((a, b) => b[1] - a[1]);

/** O dossiê do rival num mapa: por onde ele ataca, onde a defesa é leve e quem decide. O valor da resposta está na ficha. */
function readOpponent(state: FmCareerState, opponent: RealClub, mapId: MapId): Omit<AntiStratPlan, 'id' | 'preparedAbsWeek' | 'status'> {
  const map = readHeatmap(state, opponent, mapId);
  const [favorite, favoritePct] = ranked(map.attackRates)[0];
  const weak = lightestZone(mapId, map.defenseRates);
  const weakPct = map.defenseRates[weak];
  const usualPct = usualDefense(mapId)[weak];
  const vices = getRevealedVices(state, 'ADVERSARIO').filter((v) => v.mapId === null || v.mapId === mapId);
  const side: Side = favoritePct - 40 >= (usualPct - weakPct) * 1.5 ? 'CT' : 'TR';
  const star = [...startersOf(opponent)].sort((a, b) => b.overall - a.overall)[0];
  const bestMap = MAP_IDS.reduce((a, b) => (opponent.mapWinrates[b] > opponent.mapWinrates[a] ? b : a));
  return {
    opponentId: opponent.id, opponentName: opponent.name, mapId, side, zone: side === 'CT' ? favorite : weak,
    label: side === 'CT' ? `Travar o ${ZONE[favorite]} de CT` : `Explorar o ${ZONE[weak]} de TR`,
    description: side === 'CT'
      ? `Reforço cedo no ${ZONE[favorite]} e granada guardada para a entrada: é para lá que vão ${favoritePct}% dos ataques.`
      : `Só ${weakPct}% da defesa fica no ${ZONE[weak]}, e o normal neste mapa é ${usualPct}%. Mostrar presença no outro lado e entrar por ali.`,
    strengths: [
      `${star.nick} é o nome do time: ${star.role}, rating ${decimalText(star.stats.rating)}.`,
      `Ataque concentrado no ${ZONE[favorite]} (${favoritePct}%).`,
      `Melhor mapa: ${mapDisplayName(bestMap)}, ${opponent.mapWinrates[bestMap]}% de vitórias.`,
    ],
    tendencies: [
      `Defesa leve no ${ZONE[weak]} (${weakPct}%).`, `Força compra em ${map.forceBuyPct}% dos rounds depois do pistol.`, ...vices.map((v) => v.title),
    ],
  };
}

export const getActiveAntiStrat = (state: FmCareerState): AntiStratPlan | null => getDepth(state).antiStratPlans.find((p) => p.status === 'ATIVO') ?? null;

/** O plano contra este adversário, lido no mapa pedido: o estudo cobre a série inteira. */
export const antiStratFor = (state: FmCareerState, opponentId: string, mapId: MapId): AntiStratPlan | null => {
  const plan = getActiveAntiStrat(state);
  const opponent = plan?.opponentId === opponentId ? state.clubs.find((c) => c.id === opponentId) : undefined;
  return plan && opponent ? { ...plan, ...readOpponent(state, opponent, mapId) } : null;
};

/** Este adversário já foi estudado: a comissão sabe como ele joga. */
export const hasStudied = (state: FmCareerState, opponentId: string) => getActiveAntiStrat(state)?.opponentId === opponentId;

/** Ainda há o que aprender do próximo adversário nesta semana? */
export function canStudyRival(state: FmCareerState): boolean {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  return !!opponent && !state.liveMatch && state.lastMatchAbsWeek !== absWeek(state) && demoSessionsLeft(state) > 0
    && (!hasStudied(state, opponent.id) || getRevealedVices(state, 'ADVERSARIO').length < getHiddenVices(opponent, state.season, state).length);
}

/**
 * Uma sessão de estudo do próximo adversário: descobre um vício dele, monta o dossiê e deixa ensaiada a melhor resposta
 * que a comissão viu. A segunda sessão descobre outro vício. O que se descobre fica para os próximos encontros.
 */
export function studyRival(state: FmCareerState): FmCareerState {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent || !canStudyRival(state)) return state;
  const seen = analyzeDemo(state, 'ADVERSARIO');
  const read = seen === state ? { ...state, demoRoom: spendDemoSession(state) } : seen;
  if (hasStudied(read, opponent.id)) return read;
  const mapId = state.selectedMapId;
  const plan: AntiStratPlan = { ...readOpponent(read, opponent, mapId), id: `anti-${read.nextSerial}`, preparedAbsWeek: absWeek(read), status: 'ATIVO' };
  const old = getDepth(read).antiStratPlans.map((p) => (p.status === 'ATIVO' ? { ...p, status: 'EXPIRADO' as const } : p));
  const next = withDepth({ ...read, nextSerial: read.nextSerial + 1 }, { antiStratPlans: [plan, ...old].slice(0, 12) });
  const answer = chosenAnswer(next, opponent, mapId);
  return pushNews(next, { category: 'Equipe', title: `Resposta ensaiada contra ${opponent.name}: ${answer?.label ?? plan.label}`, body: `${mapDisplayName(mapId)}. ${answer?.text ?? plan.description}` });
}

/** Fecha o plano ativo: gasto na partida contra o rival, vencido se a semana passou. */
export function closeAntiStrat(state: FmCareerState, status: 'CONSUMIDO' | 'EXPIRADO', opponentId?: string): FmCareerState {
  const plan = getActiveAntiStrat(state);
  if (!plan || (opponentId && plan.opponentId !== opponentId)) return state;
  return withDepth(state, { antiStratPlans: getDepth(state).antiStratPlans.map((p) => (p.id === plan.id ? { ...p, status } : p)) });
}

// ─── Na partida ──────────────────────────────────────────────────────────────

/** Cada ponto de domínio do livro, em pontos por round, no que não é jogada: o pistol e o round contra eco. */
const FAMILIARITY_PP = 0.05;

export interface CheapValues { pistol: Record<Side, number>; antiEco: number }

/** Quanto o jogo barato rende contra este adversário neste mapa: o pistol de cada lado e os rounds contra eco, em pontos neles. */
export function cheapValues(state: FmCareerState, opponent: RealClub, mapId: MapId): CheapValues {
  const book = getMapPlaybook(state, mapId);
  const known = (book.familiarity - 50) * FAMILIARITY_PP;
  const { utility, retake } = state.weeklyPlan.proficiency;
  const starters = startersOf(getUserClub(state));
  const entry = starters.find((p) => p.role === 'ENTRY')?.overall ?? 0;
  const team = starters.reduce((s, p) => s + p.overall, 0) / Math.max(1, starters.length);
  // Apostar em um lado só com a leitura deles na mão; correr em bloco com um entry que abre; espaçar com retomada treinada.
  // São dois rounds por mapa: para a escolha pesar, ela vale o dobro das outras do livro.
  const protocol: Record<PistolProtocol, number> = {
    EXECUCAO_RAPIDA: clamp(2 + (entry - team) * 0.8, -2, 6), DEFAULT_ESPACADO: clamp(2 + (retake - 50) * 0.1, 0, 6), STACK_SURPRESA: hasStudied(state, opponent.id) ? 6 : -2,
  };
  // Contra entry forte, eco de perto é perigosa: jogar longe rende. Contra os outros, caçar cedo.
  const strong = (startersOf(opponent).find((p) => p.role === 'ENTRY')?.overall ?? 75) >= 84;
  const eco: Record<AntiEcoProtocol, number> = { DISTANCIA: strong ? 2.5 : 0.5, AGRESSIVO: strong ? -1.5 : 2, UTILITARIA_PESADA: clamp((utility - 50) * 0.08, 0, 3) };
  return { pistol: { CT: round1(known + protocol[book.pistol.CT]), TR: round1(known + protocol[book.pistol.TR]) }, antiEco: round1(known + eco[book.antiEco]) };
}

/** Atributos que seguram um bomb: é a mesma conta do duelo de quem espera. */
const holdOf = ({ attributes }: RealPlayer): number => attributes[ATTR.POSICIONAMENTO] * 0.65 + attributes[ATTR.AIM] * 0.35;
/** Diferença de nota que vale um ponto, o máximo que um dono dá ou tira, e o que o de sempre já rende na média dos 160 clubes: ele vale zero. */
const OWNER_SPAN = 4;
const OWNER_MAX = 3;
const OWNER_USUAL = { A: 0.4, B: 0.1 } as const;
/** O que o dono de cada bomb rende nos rounds em que eles entram ali, contra pôr qualquer outro. */
export function ownerValues(state: FmCareerState, mapId: MapId, anchors = getMapPlaybook(state, mapId).ctAnchors): Record<'A' | 'B', number> {
  const starters = startersOf(getUserClub(state));
  const usual = starters.reduce((sum, p) => sum + holdOf(p), 0) / Math.max(1, starters.length);
  const of = (site: 'A' | 'B') => {
    const owner = starters.find((p) => p.id === anchors[site]);
    return owner ? round1(clamp((holdOf(owner) - usual) / OWNER_SPAN - OWNER_USUAL[site], -OWNER_MAX, OWNER_MAX)) : -1;
  };
  return { A: of('A'), B: of('B') };
}
