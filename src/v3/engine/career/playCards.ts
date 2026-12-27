// O que cada jogada do mapa vale contra este adversário, e por quê: o domínio, o homem de quem ela depende, o costume
// deles e o quanto ela já foi vista. A partida, o jogo do assistente e as telas leem a mesma conta.
import { MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { isOwnPlay } from '../../data/plays.ts';
import type { Play, PlayKind } from '../../data/plays.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { BoardPlay, MapId, PlayEdge, PlayerRole, PlayMastery, Side, TeamStyle } from '../../types.ts';
import { ATTR, clamp } from '../career.ts';
import { addressOf, AGAIN, averageRepeat } from '../playMemory.ts';
import { designPp, sameIdea } from '../playDesign.ts';
import { masteryOf, playWay } from '../plays.ts';
import { demoAttackShare } from '../tactics/demoPlaybooks.ts';
import { readHeatmap, usualDefense, zoneOf } from './demo.ts';
import { getRevealedVices } from './depthMechanics.ts';
import { ownPlays, playOf, poolOf } from './depth/ownPlays.ts';
import { getMapPlaybook, hasStudied, levelOf, playCast } from './depth/playbook.ts';
import type { MapPlaybook } from './depth/types.ts';
import { bookShare, rivalStyle } from './prepCards.ts';
import type { WeekCard } from './prepCards.ts';
import { seenInScrims } from './scrim/play.ts';
import { getUserClub, mean, startersOf } from './shared.ts';
import type { FmCareerState, MapZone, OpponentHeatmap, ViceKind } from './types.ts';

export type Bomb = 'A' | 'B';
const SIDES: Side[] = ['TR', 'CT'];
const round1 = (n: number) => Math.round(n * 10) / 10 + 0;

/**
 * Cada parcela do valor da jogada, em pontos nos rounds em que ela sai. LEVEL: o domínio. STAR: o homem de quem ela depende.
 * LIGHT: TR entrando onde eles deixam pouca gente. LEAN: CT com gente a mais no bomb para onde eles vão. HABIT e STYLE: o
 * que a demo mostrou deles. DESIGN: o que o desenho do técnico tem de torto. FRESH: quanto os rivais já viram. REPEAT: quantas vezes ela deve sair no mesmo mapa, e quantas o
 * time deve entrar no mesmo bomb.
 */
export type PlayReasonId = 'LEVEL' | 'DESIGN' | 'STAR' | 'LIGHT' | 'LEAN' | 'HABIT' | 'STYLE' | 'FRESH' | 'REPEAT';
export interface PlayReason {
  of: PlayReasonId;
  pp: number;
  /** STAR: quem é. */
  playerId?: string;
  /** LIGHT e LEAN: o bomb, o que eles fazem nele e o normal do mapa, em porcentagem. */
  site?: Bomb;
  theirs?: number;
  usual?: number;
  habit?: ViceKind;
  style?: TeamStyle;
}

/** Uma jogada do mapa, no livro ou fora dele, com o que ela vale hoje. */
export interface PlayOn {
  play: Play;
  inBook: boolean;
  /** Domínio, 0..100, e como ela sai em campo com ele. */
  level: number;
  mastery: PlayMastery;
  /** Pontos nos rounds em que ela sai. Fora do livro, os que ela teria nele. */
  pp: number;
  reasons: PlayReason[];
  /** Quanto o IGL a chama a mais do que as outras. */
  weight: number;
  /** Vezes que ela deve sair num mapa. Zero fora do livro. */
  calls: number;
}

// ─── Régua ───────────────────────────────────────────────────────────────────

/** Rounds de cada lado em que há compra para jogar uma jogada, e a parte dos rounds do mapa que eles são. */
const CALLED_ROUNDS = 9.4;
const CALLED_SHARE = 0.39;
/** Cada ponto de domínio acima ou abaixo do neutro. Da crua à afiada são perto de oito pontos no round. */
export const LEVEL_PP = 0.12;
const NEUTRAL = 50;
/** Diferença de nota na função que vale um ponto, e o máximo que o homem certo dá ou tira. */
const STAR_SPAN = 4;
const STAR_MAX = 1.5;
/** O que o titular da própria função já rende, em pontos, na média dos 160 clubes: a jogada nas mãos dele vale zero. */
const STAR_USUAL: Record<PlayerRole, number> = { IGL: 2.9, AWP: 1, ENTRY: 0.6, LURKER: 0.7, ANCHOR: 0.1 };
/** Por ponto percentual de defesa que falta, ou sobra, no bomb em que a jogada entra. */
const LIGHT_PP = 0.35;
const LIGHT_MAX = 4;
/** Pontos por round que um homem a mais dá no bomb reforçado, e os que o outro bomb perde. O segundo ajuda menos e custa mais. */
const HELD = [0, 10, 14] as const;
const OPENED = [0, 10, 22] as const;
/** Parte dos rounds de CT em que eles entram num bomb. */
const ENTERED = 0.8;
/** Costume estudado que a jogada pune, em pontos. */
const HABIT_PP: Partial<Record<ViceKind, Partial<Record<PlayKind, number>>>> = {
  ROTACIONA_CEDO: { FAKE: 3, SPLIT: 1 }, MEIO_ABANDONADO: { SPLIT: 3, DEFAULT: 1 }, RETAKE_EM_FILA: { EXEC: 1.5, RUSH: 1 },
  ENTRADA_SEM_FLASH: { HOLD: 1.5, STACK: 1 }, LURK_TARDIO: { PUSH: 2, RETAKE: 1 }, AWP_REPETE: { RUSH: 1.5, EXEC: 1, DEFAULT: -1.5 },
};
/** O jeito deles, pelo quinteto em campo. */
const STYLE_PP: Record<TeamStyle, Partial<Record<PlayKind, number>>> = {
  PADRAO: {},
  AGRESSIVO: { HOLD: 1.5, STACK: 1, RETAKE: 1, SPLIT: 0.5, PUSH: -1, RUSH: -1 },
  LENTO: { PUSH: 2, RUSH: 2, HOLD: -1, RETAKE: -1, FAKE: -1 },
  ANTI_STRAT: { FAKE: 1.5, DEFAULT: 1, EXEC: -1, SPLIT: -0.5 },
};
/**
 * Vezes que os rivais viram a jogada há pouco. `usual` é a de um livro que joga o mapa a cada três semanas: vale zero.
 * Nunca vista, surpreende; de `known` em diante, está decorada.
 */
const SEEN = { usual: 0.7, known: 4 } as const;
const FRESH_PP = 1.5;
/** Parte das chamadas do lado num bomb só em que o livro já conta para eles aonde o time vai. */
const CROWDED = 0.6;
/** Quanto a chamada pende para a jogada que mais rende, e até onde. */
const CALL_PP = 6;
const CALL_RANGE = [0.5, 2] as const;

// ─── Parcelas ────────────────────────────────────────────────────────────────

/** O que cada função pede de quem a jogada depende. */
const JOB: Record<PlayerRole, [attr: number, weight: number][]> = {
  IGL: [[ATTR.LIDERANCA, 0.6], [ATTR.COMUNICACAO, 0.4]],
  AWP: [[ATTR.AIM, 0.6], [ATTR.REFLEXO, 0.4]],
  ENTRY: [[ATTR.AIM, 0.4], [ATTR.REFLEXO, 0.4], [ATTR.UTILITARIO, 0.2]],
  LURKER: [[ATTR.POSICIONAMENTO, 0.5], [ATTR.CLUTCH, 0.5]],
  ANCHOR: [[ATTR.POSICIONAMENTO, 0.65], [ATTR.AIM, 0.35]],
};
/** Nota de um jogador numa função da jogada. */
export const jobRating = ({ attributes }: RealPlayer, job: PlayerRole): number => JOB[job].reduce((sum, [attr, weight]) => sum + attributes[attr] * weight, 0);

function starReason(starters: readonly RealPlayer[], play: Play, cast: Record<PlayerRole, string>): PlayReason {
  const star = starters.find((p) => p.id === cast[play.star]);
  // Só quem joga de AWP compra uma.
  if (!star || (play.star === 'AWP' && star.role !== 'AWP')) return { of: 'STAR', pp: -STAR_MAX, ...(star && { playerId: star.id }) };
  const others = mean(starters.map((p) => jobRating(p, play.star)));
  return { of: 'STAR', pp: round1(clamp((jobRating(star, play.star) - others) / STAR_SPAN - STAR_USUAL[play.star], -STAR_MAX, STAR_MAX)), playerId: star.id };
}

const zones = new Map<string, MapZone>();
/** A zona de um ponto do mapa, guardada: ela não muda, e a conta percorre o mapa inteiro. */
export function zoneAt(mapId: MapId, spot: string): MapZone {
  const key = `${mapId} ${spot}`;
  const zone = zones.get(key) ?? zoneOf(mapId, spot);
  zones.set(key, zone);
  return zone;
}
const menIn = (mapId: MapId, spots: readonly string[]): Record<MapZone, number> => {
  const men = { A: 0, MID: 0, B: 0 };
  for (const spot of spots) men[zoneAt(mapId, spot)]++;
  return men;
};
const usualAttack = (mapId: MapId, site: Bomb): number => (site === 'A' ? demoAttackShare(mapId) : 1 - demoAttackShare(mapId));
/** Entre um homem e outro, em linha reta: quem está no meio cobre metade de cada bomb. */
const along = (steps: readonly number[], men: number): number => {
  const n = Math.min(men, steps.length - 1), low = Math.floor(n);
  return steps[low] + (n - low) * ((steps[low + 1] ?? steps[low]) - steps[low]);
};

/** CT: reforçar um bomb abre o outro. Contra um time que ataca como o normal do mapa a troca empata. */
function leanReason({ attackRates }: OpponentHeatmap, { mapId }: Play, spots: string[]): PlayReason | null {
  const [men, base] = [menIn(mapId, spots), menIn(mapId, MAP_UNIT_POSITIONS[mapId].ct)];
  const tilt = (men.A - men.B - (base.A - base.B)) / 2;
  if (!tilt) return null;
  const site: Bomb = tilt > 0 ? 'A' : 'B';
  const theirs = attackRates[site] / (attackRates.A + attackRates.B), usual = usualAttack(mapId, site), more = Math.abs(tilt);
  const pp = ENTERED * 2 * (theirs * along(HELD, more) * (1 - usual) - (1 - theirs) * along(OPENED, more) * usual);
  return { of: 'LEAN', pp: round1(pp), site, theirs: Math.round(100 * theirs), usual: Math.round(100 * usual) };
}

/** TR: a entrada rende onde eles deixam menos gente do que o normal do mapa. */
function lightReason({ defenseRates }: OpponentHeatmap, { mapId, site }: Play): PlayReason | null {
  if (!site) return null;
  const theirs = defenseRates[site], usual = usualDefense(mapId)[site];
  return { of: 'LIGHT', pp: round1(clamp((usual - theirs) * LIGHT_PP, -LIGHT_MAX, LIGHT_MAX)), site, theirs, usual };
}

/** O que o estudo mostrou deles e esta jogada pune, ou alimenta. Sem estudo ninguém sabe a hora de chamar. */
function readReasons(state: FmCareerState, opponent: RealClub, { kind, mapId }: Play): PlayReason[] {
  if (!hasStudied(state, opponent.id)) return [];
  const { style } = rivalStyle(opponent);
  const habits = getRevealedVices(state, 'ADVERSARIO').filter((v) => v.mapId === null || v.mapId === mapId);
  return [
    ...habits.map(({ kind: habit }): PlayReason => ({ of: 'HABIT', pp: HABIT_PP[habit]?.[kind] ?? 0, habit })),
    { of: 'STYLE' as const, pp: STYLE_PP[style][kind] ?? 0, style },
  ].filter((r) => r.pp);
}

/** Novidade vale mais. A que sai todo jogo está na demo de todo mundo. */
const freshReason = (times: number): PlayReason => {
  const over = times - SEEN.usual;
  return { of: 'FRESH', pp: round1(-FRESH_PP * (over < 0 ? over / SEEN.usual : Math.min(1, over / (SEEN.known - SEEN.usual)))) };
};

/** Uma coisa que o outro time faz e a jogada pune, ou alimenta. */
/** Quantas de cada a ficha da jogada mostra. */
const EDGES = 3;
/** Contra o que esta jogada é boa e o que a quebra, antes de saber quem é o adversário: as mesmas tabelas da conta. */
export function playEdges({ side, kind, site }: Play): Record<'good' | 'bad', PlayEdge[]> {
  const all: PlayEdge[] = [
    // Seis pontos de defesa a menos, ou a mais, do que o normal do mapa.
    ...(side === 'TR' && site ? [1, -1].map((way) => ({ of: 'LIGHT' as const, site, pp: way * 6 * LIGHT_PP })) : []),
    ...(side === 'CT' && kind === 'STACK' && site ? [{ of: 'LEAN' as const, site, pp: 2 }, { of: 'LEAN' as const, site: site === 'A' ? 'B' as const : 'A' as const, pp: -2 }] : []),
    ...(Object.keys(HABIT_PP) as ViceKind[]).map((habit) => ({ of: 'HABIT' as const, habit, pp: HABIT_PP[habit]![kind] ?? 0 })),
    ...(Object.keys(STYLE_PP) as TeamStyle[]).map((style) => ({ of: 'STYLE' as const, style, pp: STYLE_PP[style][kind] ?? 0 })),
  ];
  const those = (sign: 1 | -1) => all.filter((e) => e.pp * sign > 0).sort((a, b) => Math.abs(b.pp) - Math.abs(a.pp)).slice(0, EDGES);
  return { good: those(1), bad: those(-1) };
}

// ─── O livro contra eles ─────────────────────────────────────────────────────

/** Vezes que cada jogada sai em `rounds` de um lado do mapa, com o IGL variando: cada vez que uma sai, a chance de ela voltar cai. */
function spreadCalls(weights: readonly number[], rounds: number): number[] {
  const calls = weights.map(() => 0);
  for (let round = 0; round < rounds; round++) {
    const step = Math.min(1, rounds - round);
    const odds = weights.map((w, i) => w * AGAIN ** calls[i]);
    const sum = odds.reduce((a, b) => a + b, 0);
    odds.forEach((o, i) => { calls[i] += (o / sum) * step; });
  }
  return calls;
}
/** A resposta ensaiada muda o que o time chama: a jogada que a põe em campo sai mais. */
export type RehearsedCall = (play: Play) => boolean;
const REHEARSED_WEIGHT = 2.5;
/** Domínio com que entra a jogada que só veio para responder a este adversário. */
const REHEARSED_LEVEL = 45;

/**
 * Todas as jogadas deste mapa contra este adversário, na ordem do catálogo, de TR e de CT. Sem adversário, só o que é
 * nosso conta. `rehearsed`: a resposta ensaiada, que faz a jogada dela sair mais e entrar no livro nesta partida.
 */
export function mapPlays(state: FmCareerState, opponent: RealClub | null, mapId: MapId, rehearsed?: RehearsedCall, book: MapPlaybook = getMapPlaybook(state, mapId)): PlayOn[] {
  const starters = startersOf(getUserClub(state));
  const heat = opponent && readHeatmap(state, opponent, mapId);
  const shown = opponent ? seenInScrims(state, opponent.id, mapId) : {};
  const rounds = CALLED_ROUNDS * (opponent ? bookShare(state, opponent.id) : 1);
  // Copiar uma jogada batida não a deixa nova: quem viu a original já conhece a cópia.
  const twins = ownPlays(state).some((p) => p.mapId === mapId);
  const known = Object.entries(shown).reduce<Record<string, number>>((all, [id, times]) => ({ ...all, [id]: (all[id] ?? 0) + times }), { ...book.seen });
  const seenOf = (play: Play) => Object.entries(known).reduce((most, [id, times]) => (id === play.id || (twins && (isOwnPlay(id) || isOwnPlay(play.id)) && sameIdea(playOf(state, id), play)) ? Math.max(most, times) : most), 0);
  return SIDES.flatMap((side) => {
    const all = poolOf(state, mapId, side);
    const answer = rehearsed && all.filter(rehearsed);
    const extra = answer?.length && !answer.some((p) => book.plays[side].includes(p.id)) ? answer[0].id : null;
    const list = all.map((play) => {
      const inBook = book.plays[side].includes(play.id) || play.id === extra;
      const level = play.id === extra ? Math.max(REHEARSED_LEVEL, levelOf(book, play.id)) : levelOf(book, play.id);
      const spots = Object.values(playSpotsNow(play, book));
      const reasons = [
        { of: 'LEVEL' as const, pp: round1((level - NEUTRAL) * LEVEL_PP) },
        starReason(starters, play, playCast(state, play, book)),
        ...(heat ? [side === 'CT' ? leanReason(heat, play, spots) : lightReason(heat, play), ...readReasons(state, opponent, play)] : []),
        { of: 'DESIGN' as const, pp: designPp(play) },
        freshReason(seenOf(play)),
      ].filter((r): r is PlayReason => !!r && (r.of !== 'DESIGN' || r.pp !== 0));
      const pp = reasons.reduce((sum, r) => sum + r.pp, 0);
      const [low, high] = CALL_RANGE;
      return { play, inBook, level, mastery: masteryOf(level), pp, reasons, weight: clamp(2 ** (pp / CALL_PP), low, high) * (answer?.includes(play) ? REHEARSED_WEIGHT : 1), calls: 0 };
    });
    const inBook = list.filter((p) => p.inBook);
    const calls = spreadCalls(inBook.map((p) => p.weight), rounds);
    // Quanto do livro bate em cada bomb: é o que eles passam a esperar.
    const into = (site: Bomb) => inBook.reduce((sum, p, i) => sum + (addressOf(p.play) === site ? calls[i] : 0), 0);
    return list.map((p): PlayOn => {
      const at = inBook.indexOf(p);
      // Fora do livro, a conta é a de quem entra nele: uma a mais para dividir os rounds.
      const times = at < 0 ? rounds / (inBook.length + 1) : calls[at];
      const site = addressOf(p.play);
      const part = site ? Math.min(1, (into(site) + (at < 0 ? times : 0)) / rounds) : 0;
      // Duas quase iguais no livro cansam juntas.
      const kin = twins ? inBook.reduce((sum, q, i) => sum + (q !== p && sameIdea(q.play, p.play) ? calls[i] : 0), times) : times;
      const repeat: PlayReason = { of: 'REPEAT', pp: round1(averageRepeat(p.play, p.pp, kin, part, rounds)), ...(site && part >= CROWDED && { site }) };
      return { ...p, weight: round1(p.weight), calls: at < 0 ? 0 : times, pp: round1(p.pp + repeat.pp), reasons: [...p.reasons, repeat] };
    });
  });
}

/** Onde cada posição da jogada espera, com o que o técnico arrastou. */
export const playSpotsNow = (play: Play, { moves }: Pick<MapPlaybook, 'moves'>): Record<PlayerRole, string> =>
  Object.fromEntries(Object.keys(play.men).map((slot) => [slot, playWay(play, slot as PlayerRole, moves?.[play.id]?.spots)[0]])) as Record<PlayerRole, string>;

/** Pontos a partir dos quais um motivo já marca a jogada. */
const TELLING_PP = 1;
/** O que mais pesa nela contra este adversário, a favor ou, sem nada a favor, contra. */
export function mainEdge(reasons: readonly PlayReason[]): PlayEdge | undefined {
  const tells = reasons.filter((r) => Math.abs(r.pp) >= TELLING_PP && (r.of === 'LIGHT' || r.of === 'LEAN' || r.of === 'HABIT' || r.of === 'STYLE')).sort((a, b) => b.pp - a.pp);
  const top = tells[0]?.pp > 0 ? tells[0] : tells[tells.length - 1];
  return top && { of: top.of as PlayEdge['of'], pp: top.pp, ...(top.site && { site: top.site }), ...(top.habit && { habit: top.habit }), ...(top.style && { style: top.style }) };
}

/** Uma ficha por jogada do livro: acende no round em que ela sai. */
export const playCards = (state: FmCareerState, plays: readonly PlayOn[], mapId: MapId): WeekCard[] =>
  plays.filter((p) => p.inBook).map(({ play, pp, calls, reasons }) => ({ play, pp, calls, reasons, edge: mainEdge(reasons) })).map(({ play, pp, calls, reasons, edge }): WeekCard => ({
    id: `play-${play.id}`, source: 'BOOK', when: 'PLAY', play: play.id, pp, label: play.name,
    share: Math.round((calls / CALLED_ROUNDS) * CALLED_SHARE * 1e4) / 1e4, repeat: reasons.find((r) => r.of === 'REPEAT')!.pp, ...(edge && { edge }),
    ...(state.prepDays?.[`book-${mapId}`] !== undefined && { day: state.prepDays[`book-${mapId}`] }),
  }));

/** O livro como o time o leva para dentro do servidor. */
export const boardPlays = (plays: readonly PlayOn[], { moves }: Pick<MapPlaybook, 'moves'>): BoardPlay[] =>
  plays.filter((p) => p.inBook).map(({ play, mastery, weight }) => ({ id: play.id, mastery, weight, ...moves?.[play.id] }));
