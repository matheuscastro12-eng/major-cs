// A história da carta: o que esta cópia fez pelo clube e os selos que ganhou jogando. Selo vale em campo contra a casa;
// online o servidor reconstrói a carta pelo catálogo, sem a história.
import { makeRng, pick } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import type { MapId } from '../../types.ts';
import { hashSeed } from '../career.ts';
import { BOT_CLUBS } from './bots.ts';
import { getUtTemplate } from './cards.ts';
import type { UtMatchLine } from './performance.ts';
import type { UtCard, UtMatchRecord } from './types.ts';

interface Counts {
  games: number;
  kills: number;
  clutches: number;
  mvps: number;
}
export interface UtCardLog extends Counts {
  /** O que a última partida somou. */
  last?: Counts;
  /** A partida de mais abates. */
  best?: { kills: number; rival: string; mapId: MapId; score: [us: number, them: number] };
  /** Partidas ao lado de cada jogador. */
  mates?: Record<string, number>;
}

export type UtSealId = 'VETERAN' | 'CLUTCH' | 'MVP';
export interface UtSeal {
  id: UtSealId;
  counts: Exclude<keyof Counts, 'kills'>;
  target: number;
}
/** Para o titular que joga três partidas por dia, o primeiro sai em uma semana. */
export const UT_SEALS: readonly UtSeal[] = [
  { id: 'VETERAN', counts: 'games', target: 20 },
  { id: 'CLUTCH', counts: 'clutches', target: 6 },
  { id: 'MVP', counts: 'mvps', target: 5 },
];
/** Pontos de overall que cada selo põe na carta dentro da partida. */
export const SEAL_BOOST = 1;

type Logged = Pick<UtCard, 'log'>;
export const EMPTY_LOG: UtCardLog = { games: 0, kills: 0, clutches: 0, mvps: 0 };
export const sealsOf = ({ log = EMPTY_LOG }: Logged): UtSeal[] => UT_SEALS.filter((s) => log[s.counts] >= s.target);
export const sealBoostOf = (card: Logged): number => sealsOf(card).length * SEAL_BOOST;

/** Soma a partida à história de quem jogou. As linhas vêm da melhor nota para a pior: na vitória, a primeira é o MVP. */
export function logMatch(cards: UtCard[], record: UtMatchRecord, lines: UtMatchLine[]): UtCard[] {
  const won = record.result === 'V';
  const lineOf = (card: UtCard) => lines.find((l) => l.cardId === card.id);
  const five = cards.filter(lineOf);
  return cards.map((card) => {
    const line = lineOf(card);
    if (!line) return card;
    const { log = EMPTY_LOG } = card;
    const mates = { ...log.mates };
    for (const mate of five) if (mate !== card) mates[mate.playerId] = (mates[mate.playerId] ?? 0) + 1;
    const last: Counts = { games: 1, kills: line.kills, clutches: line.clutches, mvps: Number(won && line === lines[0]) };
    return {
      ...card, log: {
        games: log.games + 1, kills: log.kills + last.kills, clutches: log.clutches + last.clutches, mvps: log.mvps + last.mvps, last, mates,
        best: log.best && log.best.kills >= line.kills ? log.best
          : { kills: line.kills, rival: record.opponentName, mapId: record.mapId, score: [record.scoreUser, record.scoreOpponent] },
      },
    };
  });
}

/** Com quem ela mais jogou. Quinteto que nunca mudou empata, e são os quatro. */
export function matesOf({ log }: Logged): string[] {
  const mates = Object.entries(log?.mates ?? {});
  const most = Math.max(...mates.map(([, games]) => games));
  return mates.flatMap(([id, games]) => (games === most ? (getUtTemplate(`base-${id}`) ?? getUtTemplate(id))?.nick ?? [] : []));
}

/** Uma em cada tantas cartas de outro clube chega ao leilão com história. */
const PAST_EVERY = 4;
/** O que um titular faz por partida, em média de 160 partidas simuladas. */
const USUAL = { kills: 14.5, clutches: 0.15, mvps: 0.14 };

/** O que a carta à venda fez no clube de quem vende. A mesma semente dá sempre a mesma história. */
export function pastLog(seed: string): UtCardLog | undefined {
  const rng = makeRng(hashSeed(`historia-${seed}`));
  if (rng() * PAST_EVERY >= 1) return undefined;
  const games = 4 + Math.floor(rng() ** 2 * 60);
  const count = (perGame: number) => Math.round(games * perGame * (0.6 + rng() * 0.8));
  const [rival] = pick(rng, BOT_CLUBS);
  return {
    games, kills: count(USUAL.kills), clutches: count(USUAL.clutches), mvps: count(USUAL.mvps),
    best: { kills: 22 + Math.floor(rng() * 11), rival, mapId: pick(rng, MAP_IDS), score: [13, 3 + Math.floor(rng() * 9)] },
  };
}

/** O que a partida escreveu na história do quinteto. */
export interface LogNews {
  /** Os selos que saíram nela, cada um com quem ganhou. */
  seals: { seal: UtSeal; cards: UtCard[] }[];
  /** A carta que passou do próprio recorde de abates. */
  record: { card: UtCard; from: number; kills: number } | null;
  /** O selo mais perto de sair, entre os que ela fez andar. */
  next: { card: UtCard; seal: UtSeal; from: number; count: number } | null;
}

/** Recorde de quem jogou pouco sai quase toda partida, e selo longe não chama ninguém. */
const RECORD_FROM = 5, NEAR = 0.5;

export function logNews(before: UtCard[], after: UtCard[]): LogNews {
  const played = after.flatMap((card) => {
    const old = card.log && before.find((c) => c.id === card.id);
    return card.log && old && old.log !== card.log ? [{ card, now: card.log, was: old.log ?? EMPTY_LOG }] : [];
  });
  const seals = UT_SEALS.flatMap((seal) => {
    const cards = played.filter(({ now, was }) => now[seal.counts] >= seal.target && was[seal.counts] < seal.target).map((p) => p.card);
    return cards.length ? [{ seal, cards }] : [];
  });
  const [record = null] = played.flatMap(({ card, now, was }) => (
    was.best && now.best && was.games >= RECORD_FROM && now.best.kills > was.best.kills ? [{ card, from: was.best.kills, kills: now.best.kills }] : []
  )).sort((a, b) => b.kills - a.kills);
  const [next = null] = played.flatMap(({ card, now, was }) => UT_SEALS.map((seal) => ({ card, seal, from: was[seal.counts], count: now[seal.counts] })))
    .filter(({ seal, from, count }) => count > from && count < seal.target && count >= seal.target * NEAR)
    .sort((a, b) => b.count / b.seal.target - a.count / a.seal.target);
  return { seals, record, next };
}
