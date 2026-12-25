// O que cada carta fez numa partida: a conta que EVO, missões e passe consomem, e o lance que mais pesou.
import type { LiveMatchState, MapId } from '../../types.ts';
import { clutchSizeOf } from '../immersion/graffiti.ts';
import { computeHltvPostMatchSummary } from '../liveMatch.ts';
import { raceChance } from '../matchStory.ts';

export interface UtMatchLine {
  cardId: string;
  kills: number;
  /** Primeiro abate do round. */
  entryKills: number;
  clutches: number;
  flashAssists: number;
  headshots: number;
  awpKills: number;
}

export interface UtMatchReport {
  matchId: string;
  mapId: MapId;
  won: boolean;
  /** Da melhor nota para a pior. Vazio quando não há resumo: abandono, por exemplo. */
  lines: UtMatchLine[];
}

interface SourceLine {
  kills: number;
  openingKills?: number;
  headshots?: number;
  flashAssists?: number;
  awpKills?: number;
}

/** Aceita a linha da Arena, da HLTV e a de um servidor antigo, sem os campos novos. */
export const toMatchLine = (cardId: string, clutches: number, l: SourceLine): UtMatchLine => ({
  cardId, clutches, kills: l.kills, entryKills: l.openingKills ?? 0, headshots: l.headshots ?? 0, flashAssists: l.flashAssists ?? 0, awpKills: l.awpKills ?? 0,
});

/** As cinco cartas do lado do usuário. O id da carta vem depois do prefixo de dois caracteres. */
export const linesOfMatch = (match: LiveMatchState): UtMatchLine[] =>
  computeHltvPostMatchSummary(match).players.filter((p) => p.team === 'USER').map((p) => toMatchLine(p.id.slice(2), p.clutchesWon, p));

/** Um lance de uma carta nossa, num round que a gente ganhou. */
export interface UtMoment {
  cardId: string;
  nick: string;
  round: number;
  kind: 'ACE' | 'CLUTCH' | 'MULTI' | 'OPEN';
  /** Quantos ele derrubou. No clutch, contra quantos sobrou. */
  n: number;
  /** Nosso placar e o deles depois do round. */
  score: [us: number, them: number];
}

/** Abrir o round só conta a história quando ninguém fez mais do que isso. */
const OPEN_WEIGHT = 0.1;

/**
 * O lance que mais pesou: o quanto o round mexeu na chance da partida, vezes quantos a carta encarou. null sem round ganho, ou
 * sem o histórico inteiro, como numa partida que começou em versão antiga.
 */
export function momentOf({ roundLog, highlights, units, userSide, scoreTR, scoreCT }: LiveMatchState): UtMoment | null {
  if (roundLog.length < scoreTR + scoreCT) return null;
  const nicks = new Map(units.filter((u) => u.side === userSide).map((u) => [u.id, u.nick]));
  let us = 0;
  return roundLog.flatMap(({ round, winner, facts }, i) => {
    if (winner !== 'USER') return [];
    const score: UtMoment['score'] = [++us, i + 1 - us];
    const stake = raceChance(...score) - raceChance(us - 1, i + 2 - us);
    const play = (id: string, kind: UtMoment['kind'], n: number, weight: number) => {
      const nick = nicks.get(id);
      return nick ? [{ weight: weight * stake, moment: { cardId: id.slice(2), nick, round, kind, n, score } }] : [];
    };
    return [
      ...highlights.filter((h) => h.round === round).flatMap((h) => (h.kind === 'CLUTCH'
        ? play(h.playerId, 'CLUTCH', clutchSizeOf(h), clutchSizeOf(h) + 1) : play(h.playerId, h.kind === 'ACE' ? 'ACE' : 'MULTI', h.kills.length, h.kills.length))),
      ...(facts?.opener ? play(facts.opener.killerId, 'OPEN', 1, OPEN_WEIGHT) : []),
    ];
  }).sort((a, b) => b.weight - a.weight)[0]?.moment ?? null;
}
