// A análise do elenco: cada titular contra o nível que a meta pede, o que o analista aponta e o que a pessoa decide de
// cada um. Abre toda carreira nova, antes da Visão Geral. Quem já tem save encontra a mesma análise no Elenco.
import { MAP_IDS } from '../../data/maps.ts';
import { PLAYER_ROLES, REAL_CLUBS, yearGoal } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { MapId, PlayerRole } from '../../types.ts';
import { attributeEdge, SITUATION_WEIGHTS } from '../roleplay.ts';
import type { Situation } from '../roleplay.ts';
import { rivalChance } from './chance.ts';
import { weekEvents } from './competition.ts';
import { monthEnd } from './depth/desk.ts';
import { askFirstPress } from './depth/press.ts';
import { marketTargets } from './depth/radar.ts';
import type { MarketTarget } from './depth/radar.ts';
import { raiseKnowledge } from './depth/scouting.ts';
import { canList, isListed, LISTED_PRICE, listingClubs, listingMorale, listPlayer, unlistPlayer } from './depth/selling.ts';
import { closeInherited, hasLeft, inheritedNote } from './depth/shelf.ts';
import { huntsOf, STAY, stayUntil } from './depth/squadCalls.ts';
import { getDepth, withDepth } from './depth/state.ts';
import { opensLater } from './depth/table.ts';
import type { FirstDay, SquadCall } from './depth/types.ts';
import { saleValueK } from './depth/valuation.ts';
import { getMarketWindow } from './depth/window.ts';
import { absDay, addNote, getDiary, MATCH_DAY } from './diary.ts';
import { absWeek, benchOf, getUserClub, mean, pushNews, rungOf, shiftBoard, shiftChemistry, startersOf, updateUserPlayers } from './shared.ts';
import type { FmCareerState } from './types.ts';

// ─── A escolha ───────────────────────────────────────────────────────────────

/** Clubes a até dois degraus da meta: são eles que dizem o nível que ela pede. */
const BAND = 2;
const lineupNear = (clubs: readonly RealClub[], goal: number, except: string): RealPlayer[] =>
  clubs.filter((c) => c.id !== except && Math.abs(rungOf(c.vrsRank) - rungOf(goal)) <= BAND).flatMap(startersOf);
const levelOf = (players: readonly RealPlayer[]) => mean(players.map((p) => p.overall));

/** Do mais fácil ao mais difícil: o time contra o que a meta pede. */
export const DIFFICULTIES = ['FACIL', 'MEDIA', 'DIFICIL', 'MUITO_DIFICIL'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
/** Medido nos 160 clubes, a chance numa série contra quem está na faixa da meta: 56%, 45%, 37% e 30%. */
export function difficultyOf({ ours, asked }: SquadReport['level']): Difficulty {
  const room = ours - asked;
  return room >= 1 ? 'FACIL' : room >= -1 ? 'MEDIA' : room >= -3 ? 'DIFICIL' : 'MUITO_DIFICIL';
}

/** O que se compara entre clubes antes de assumir um. */
export interface ClubOffer {
  club: RealClub;
  /** A posição que a diretoria vai pedir para o ano. */
  goal: number;
  /** Pontos de nível dos titulares acima ou abaixo do que ela pede. */
  room: number;
  difficulty: Difficulty;
}
/** Todos os clubes, na ordem do ranking. */
export const clubOffers = (clubs: readonly RealClub[] = REAL_CLUBS): ClubOffer[] =>
  [...clubs].sort((a, b) => a.vrsRank - b.vrsRank).map((club) => {
    const goal = yearGoal(club.vrsRank);
    const level = { ours: levelOf(startersOf(club)), asked: levelOf(lineupNear(clubs, goal, club.id)) };
    return { club, goal, room: level.ours - level.asked, difficulty: difficultyOf(level) };
  });
/** A Jornada Brasil é a subida: clube daqui e de fora da elite. */
export const canJourney = (club: RealClub): boolean => club.region === 'BR/SA' && club.tier > 1;

// ─── Entrada ─────────────────────────────────────────────────────────────────

/** Carreira nova, ou clube novo: a análise abre antes da Visão Geral. */
export const openFirstDay = (state: FmCareerState): FmCareerState =>
  withDepth(state, { firstDay: { ...(absDay(state) && { from: absDay(state) }), day: null, calls: {}, starters: [], word: [], until: 0, scouted: [] } });
/** A análise espera a pessoa? Só em quem acabou de chegar e ainda não passou por ela, e só até o primeiro jogo. */
export function firstDayWaits(state: FmCareerState): boolean {
  const first = getDepth(state).firstDay;
  return !!first && first.day === null && !first.skipped && absDay(state) < (first.from ?? 0) + MATCH_DAY;
}
/** Sai sem decidir: nada muda, e a análise fica no Elenco. */
export const skipFirstDay = (state: FmCareerState): FmCareerState =>
  (firstDayWaits(state) ? withDepth(state, { firstDay: { ...getDepth(state).firstDay!, skipped: true } }) : state);

// ─── A leitura ───────────────────────────────────────────────────────────────

/** A posição que a diretoria pede para o ano. */
export const goalRank = (state: FmCareerState): number => Math.max(1, state.boardroom.expectedRank);
const goalLineup = (state: FmCareerState): RealPlayer[] => lineupNear(state.clubs, goalRank(state), state.userClubId);

export interface SquadRead {
  player: RealPlayer;
  /** Média de quem joga na função dele nos clubes da faixa da meta. */
  asked: number;
  /** Pontos acima ou abaixo disso. */
  gap: number;
  /** Quanto ainda sobe. */
  growth: number;
  /** O lance em que ele rende mais que a própria média, e os pontos de chance que isso dá no duelo. */
  best: { in: Situation; pp: number };
}
const SITUATIONS = Object.keys(SITUATION_WEIGHTS) as Situation[];

export function readPlayer(state: FmCareerState, player: RealPlayer): SquadRead {
  const asked = Math.round(levelOf(goalLineup(state).filter((p) => p.role === player.role)));
  // Perto dos 50%, um logit vale 25 pontos de chance.
  const best = SITUATIONS.map((s) => ({ in: s, pp: Math.round(attributeEdge(player.attributes, s) * 250) / 10 })).reduce((a, b) => (b.pp > a.pp ? b : a));
  return { player, asked, gap: player.overall - asked, growth: Math.max(0, player.potential - player.overall), best };
}

export type FindingCode = 'ACIMA' | 'MAPA_BOM' | 'MELHOR' | 'ABAIXO' | 'MAPA_RUIM' | 'SAIDA' | 'VAGA' | 'CONTRATO' | 'IDADE';
export interface Finding { code: FindingCode; player: RealPlayer | null; role: PlayerRole | null; mapId: MapId | null; value: number }

/** Meses que já pedem conversa, ainda que o fim caia na temporada que vem, e a idade em que o nível começa a cair. */
export const SHORT_CONTRACT = 6;
const VETERAN = 31;

export interface SquadReport {
  goal: number;
  level: { ours: number; asked: number };
  /** Titulares na ordem das funções, com quem já foi embora na frente; depois o banco. */
  starters: SquadRead[];
  bench: SquadRead[];
  strength: Finding;
  weak: Finding;
  risk: Finding;
}

/** O que o analista leu: o time inteiro, cada um, a força, o ponto fraco e o risco. */
export function squadReport(state: FmCareerState): SquadReport {
  const user = getUserClub(state);
  const order = (p: RealPlayer) => (hasLeft(p) ? -1 : PLAYER_ROLES.indexOf(p.role));
  const starters = startersOf(user).sort((a, b) => order(a) - order(b)).map((p) => readPlayer(state, p));
  const bench = benchOf(user).map((p) => readPlayer(state, p));
  const maps = [...MAP_IDS].sort((a, b) => user.mapWinrates[b] - user.mapWinrates[a]);
  const finding = (code: FindingCode, value: number, read?: SquadRead, more: Partial<Finding> = {}): Finding =>
    ({ code, value, player: read?.player ?? null, role: read?.player.role ?? null, mapId: null, ...more });
  // Quem já foi embora não é força nem fraqueza de ninguém: é a primeira vaga a resolver.
  const gone = starters.find((r) => hasLeft(r.player)), staying = starters.filter((r) => !hasLeft(r.player));
  const by = (rank: (r: SquadRead) => number) => (staying.length ? staying : starters).reduce((a, b) => (rank(b) < rank(a) ? b : a));
  const top = by((r) => -r.gap), best = by((r) => -r.player.overall), low = by((r) => r.gap), short = by((r) => (r.player.loan ? 99 : r.player.contractMonths)), old = by((r) => -r.player.age);
  const open = PLAYER_ROLES.find((role) => !starters.some((r) => r.player.role === role));
  return {
    goal: goalRank(state), starters, bench,
    level: { ours: levelOf(startersOf(user)), asked: levelOf(goalLineup(state)) },
    // Mapa em que se perde mais do que se ganha não é força de ninguém.
    strength: top.gap >= 1 ? finding('ACIMA', top.gap, top) : user.mapWinrates[maps[0]] > 50 ? finding('MAPA_BOM', user.mapWinrates[maps[0]], undefined, { mapId: maps[0] })
      : finding('MELHOR', best.player.overall, best),
    weak: low.gap <= -1 ? finding('ABAIXO', -low.gap, low) : finding('MAPA_RUIM', user.mapWinrates[maps.at(-1)!], undefined, { mapId: maps.at(-1)! }),
    risk: gone ? finding('SAIDA', monthEnd(state), gone) : open ? finding('VAGA', 0, undefined, { role: open }) : short.player.contractMonths > SHORT_CONTRACT && old.player.age >= VETERAN
      ? finding('IDADE', old.player.age, old) : finding('CONTRATO', short.player.contractMonths, short),
  };
}

// ─── O primeiro campeonato ───────────────────────────────────────────────────

export interface RivalOdds { clubId: string; /** 0..1. */ chance: number; next: boolean }
export interface EventOdds {
  eventId: string;
  name: string;
  /** Dias até o jogo. 0 = hoje. */
  days: number;
  /** Do mais fácil ao mais difícil. */
  rivals: RivalOdds[];
}
/** Quem está no campeonato da semana e a chance de hoje contra cada um. null em semana sem evento do clube. */
export function eventOdds(state: FmCareerState): EventOdds | null {
  const event = weekEvents(state).find((e) => e.edition.field.some((f) => f.clubId === state.userClubId));
  if (!event) return null;
  return {
    eventId: event.edition.id, name: event.tournament.name, days: Math.max(0, MATCH_DAY - getDiary(state).day),
    rivals: event.edition.field.flatMap((f): RivalOdds[] => {
      const club = f.clubId === state.userClubId ? undefined : state.clubs.find((c) => c.id === f.clubId);
      return club ? [{ clubId: club.id, chance: rivalChance(state, club), next: club.id === state.nextOpponentId }] : [];
    }).sort((a, b) => b.chance - a.chance),
  };
}

// ─── A decisão ───────────────────────────────────────────────────────────────

/** Fechar com os cinco: o entrosamento chega ao normal do circuito de uma vez, e o conselho gosta de quem não pede dinheiro. */
export const CLOSE_TEAM = { chemistry: 8, board: 4 } as const;
/** Semanas em que a palavra vale, no mínimo: o prazo normal é o corte do ranking. */
const WORD_WEEKS = 4;
/** O que o olheiro descobre dos melhores nomes da função que o time procura. */
const HUNT_NAMES = 3;
const HUNT_KNOWLEDGE = 20;

export type SquadCalls = Record<string, SquadCall>;
/** Dá para pôr à venda hoje? Quem já está na vitrine continua nela. */
export const canCallSale = (state: FmCareerState, player: RealPlayer): boolean => isListed(state, player.id) || canList(state, player);
/** Uma decisão por jogador, já respondida: o que foi dito antes, a vitrine, o que o clube já tinha decidido ou "fica". */
export function currentCalls(state: FmCareerState): SquadCalls {
  const hunted = new Set(huntsOf(state).map((h) => h.id));
  const callOf = (p: RealPlayer): SquadCall => {
    if (isListed(state, p.id)) return 'VENDA';
    const note = inheritedNote(state, p);
    if (note?.reason === 'A_VENDA' && canCallSale(state, p)) return 'VENDA';
    return p.isStarter && (note || hasLeft(p) || hunted.has(p.id)) ? 'OUTRO' : 'FICA';
  };
  return Object.fromEntries(getUserClub(state).players.map((p) => [p.id, callOf(p)]));
}

/** Quem o Mercado mostra quando o time procura esta função: cabe no caixa e aceita conversar, hoje ou quando o evento dele acabar. */
export const huntable = (targets: MarketTarget[], role: PlayerRole): MarketTarget[] =>
  targets.filter((x) => x.player.role === role && x.fits && (!x.blocker || opensLater(x.blocker)));

export interface CallsPreview {
  /** Quem ouve "fica" agora, o que isso dá e até que semana a palavra vale. */
  keep: { ids: string[]; morale: number; until: number };
  /** Os cinco titulares ficam. null quando alguém sai, ou quando isso já foi dito nesta carreira. */
  close: typeof CLOSE_TEAM | null;
  sales: { player: RealPlayer; morale: number; clubs: number; lowK: number; highK: number }[];
  hunts: { player: RealPlayer; names: number; best: MarketTarget | null }[];
  /** Chance contra o próximo adversário, hoje e com o que foi decidido. null sem jogo marcado. */
  chance: [today: number, after: number] | null;
}

const wordEnd = (state: FmCareerState) => absWeek(state) + Math.max(WORD_WEEKS, getMarketWindow(state.week).weeks) - 1;
/** A decisão anterior ainda vale? */
const running = (state: FmCareerState): FirstDay | null => {
  const first = getDepth(state).firstDay;
  return first && first.day !== null && absWeek(state) <= first.until ? first : null;
};
/** Todo mundo com resposta. Sem ninguém para comprar, ou com o mercado fechado, "à venda" não existe: ele fica. A vaga de quem já foi embora só tem uma: procurar outro. */
const settled = (state: FmCareerState, calls: SquadCalls): SquadCalls =>
  Object.fromEntries(getUserClub(state).players.map((p) => [p.id, hasLeft(p) && p.isStarter ? 'OUTRO' : calls[p.id] === 'VENDA' && !canCallSale(state, p) ? 'FICA' : calls[p.id] ?? 'FICA']));
/** Ouve "fica" quem é nosso, ainda está no clube e não ouviu nesta janela. */
const hears = (state: FmCareerState, p: RealPlayer, calls: SquadCalls) => calls[p.id] === 'FICA' && !p.loan && !hasLeft(p) && stayUntil(state, p.id) === null;
const closes = (state: FmCareerState, calls: SquadCalls) => {
  const starters = startersOf(getUserClub(state));
  return !getDepth(state).firstDay?.closed && starters.length === 5 && starters.every((p) => calls[p.id] === 'FICA');
};

/** O que cada escolha abre, antes de confirmar. */
export function previewCalls(state: FmCareerState, chosen: SquadCalls): CallsPreview {
  const calls = settled(state, chosen);
  const user = getUserClub(state);
  const [low, high] = LISTED_PRICE;
  const wanted = startersOf(user).filter((p) => calls[p.id] !== 'FICA');
  const targets = wanted.length ? marketTargets(state) : [];
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId);
  return {
    keep: { ids: user.players.filter((p) => hears(state, p, calls)).map((p) => p.id), morale: STAY.morale, until: running(state)?.until ?? wordEnd(state) },
    close: closes(state, calls) ? CLOSE_TEAM : null,
    sales: user.players.filter((p) => calls[p.id] === 'VENDA').map((player) => {
      const worth = saleValueK(state, player);
      return { player, morale: isListed(state, player.id) ? 0 : listingMorale(player), clubs: listingClubs(state, player).length, lowK: Math.round(worth * low), highK: Math.round(worth * high) };
    }),
    hunts: wanted.map((player) => {
      const names = huntable(targets, player.role);
      return { player, names: names.length, best: names[0] ?? null };
    }),
    chance: rival ? [rivalChance(state, rival), rivalChance(decideSquad(state, calls), rival)] : null,
  };
}

/**
 * Fecha a análise. "Fica" anima e vira palavra; "à venda" vai para a vitrine; "procurar outro" põe o olheiro na função.
 * Fechar com os cinco rende uma vez por carreira.
 */
export function decideSquad(state: FmCareerState, chosen: SquadCalls): FmCareerState {
  const calls = settled(state, chosen);
  const user = getUserClub(state);
  const { players } = user;
  const old = getDepth(state).firstDay;
  const live = running(state);
  const heard = players.filter((p) => hears(state, p, calls)).map((p) => p.id);
  const close = closes(state, calls);
  const roles = [...new Set(startersOf(user).filter((p) => calls[p.id] !== 'FICA').map((p) => p.role))];
  const fresh = roles.filter((r) => !live?.scouted.includes(r));
  const first: FirstDay = {
    ...old, day: absDay(state), calls, starters: startersOf(user).map((p) => p.id),
    word: [...players.filter((p) => stayUntil(state, p.id) !== null).map((p) => p.id), ...heard], until: live?.until ?? wordEnd(state),
    scouted: [...(live?.scouted ?? []), ...fresh], ...(close && { closed: true as const }),
  };
  delete first.skipped;
  let next = closeInherited(withDepth(state, { firstDay: first }));
  for (const p of players) next = calls[p.id] === 'VENDA' ? listPlayer(next, p.id) : unlistPlayer(next, p.id);
  if (heard.length) next = updateUserPlayers(next, (p) => (heard.includes(p.id) ? { ...p, morale: Math.min(100, p.morale + STAY.morale) } : p));
  if (close) next = shiftBoard(shiftChemistry(next, CLOSE_TEAM.chemistry, 'FECHADO'), CLOSE_TEAM.board);
  if (fresh.length) {
    const targets = marketTargets(state);
    next = raiseKnowledge(next, Object.fromEntries(fresh.flatMap((r) => huntable(targets, r).slice(0, HUNT_NAMES).map((x) => [x.player.id, HUNT_KNOWLEDGE]))));
  }
  next = addNote(next, { code: 'SQUAD_CALLS', refId: roles.length ? 'MERCADO' : 'FECHOU' });
  if (old && old.day !== null) return next;
  return pushNews(next, roles.length ? { category: 'Mercado', title: `${user.name} vai ao mercado`, body: roles.length === 1 ? 'O clube procura uma peça para o time titular.' : `O clube procura ${roles.length} peças para o time titular.` }
    : { category: 'Equipe', title: `${user.name} fecha com o elenco`, body: 'O técnico manteve os cinco titulares.' });
}

// ─── A primeira coletiva ─────────────────────────────────────────────────────

/** Véspera do primeiro jogo da carreira: a imprensa pergunta do que foi decidido. Uma vez, e só para quem fez a análise. */
export function sendFirstPress(state: FmCareerState): FmCareerState {
  const first = getDepth(state).firstDay;
  const rival = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!first || first.day === null || first.asked || state.matchHistory.length || getDiary(state).day !== MATCH_DAY - 1 || !rival) return state;
  const { players } = getUserClub(state);
  const newcomer = players.find((p) => p.isStarter && !(p.id in first.calls));
  const gone = players.find((p) => p.isStarter && hasLeft(p));
  const listed = players.find((p) => p.isStarter && isListed(state, p.id));
  const [hunt] = huntsOf(state);
  const question = first.broke ? (first.broke.sold ? `Você garantiu que ${first.broke.nick} ficava e vendeu antes da estreia. O que o grupo ouve agora?` : `Você garantiu a vaga de ${first.broke.nick} e já deu para outro. O que o grupo ouve agora?`)
    : newcomer ? `${newcomer.nick} chegou esta semana e estreia contra ${rival.name}. Deu tempo de encaixar?`
    : gone ? `${gone.nick} já foi embora e ainda joga amanhã. Quem fica com a vaga depois?`
    : listed ? `${listed.nick} está à venda e joga amanhã. Com que cabeça entra em campo?`
    : hunt ? `Você procurou outro para o lugar de ${hunt.nick} e não fechou com ninguém. Como fica o clima para amanhã?`
    : 'Você podia ir ao mercado e fechou com os cinco que encontrou. Este time chega pronto à estreia?';
  return askFirstPress(withDepth(state, { firstDay: { ...first, asked: true } }), question, rival);
}
