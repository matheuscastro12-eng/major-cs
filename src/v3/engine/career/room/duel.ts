// Jogo entre dois técnicos: um veto e um placar só, com a mesma conta para os dois lados. Quem pergunta primeiro não muda nada.
import { MAP_IDS } from '../../../data/maps.ts';
import { getActiveTournamentForWeek } from '../../../data/tournaments.ts';
import { makeRng } from '../../../../engine/rng.ts';
import type { MapId } from '../../../types.ts';
import { clamp, hashSeed } from '../../career.ts';
import { simulateStatLines } from '../../hltv/hltvEngine.ts';
import type { HltvStatLine } from '../../hltv/hltvEngine.ts';
import { mapScore } from '../../overtime.ts';
import { userSkillDelta } from '../depth/index.ts';
import type { SettledSeries } from '../fmCareer.ts';
import { winsNeeded } from '../formats.ts';
import { livingMoraleShift, livingSkillBonus } from '../living.ts';
import { prepStrength } from '../prepCards.ts';
import { drawRounds } from '../quickMatch.ts';
import { withKills } from '../scoreboard.ts';
import { absWeek, getUserClub, mean, startersOf, teamRatingParts, winProbability } from '../shared.ts';
import type { FmBestOf, FmCareerState } from '../types.ts';
import { paperParts } from '../upset.ts';
import type { DuelOrders, DuelStyle } from './state.ts';

export interface DuelSide { view: FmCareerState; orders: DuelOrders }
export interface DuelStep { clubId: string | null; action: 'BAN' | 'PICK' | 'DECIDER'; mapId: MapId }
export interface DuelMap {
  mapId: MapId;
  /** Na ordem de `clubIds`. */
  score: [number, number];
  /** Um caractere por round: 'A' para o primeiro clube, 'B' para o segundo. */
  rounds: string;
  lines: HltvStatLine[];
}
export interface DuelResult {
  clubIds: [string, string];
  bestOf: FmBestOf;
  steps: DuelStep[];
  picks: MapId[];
  maps: DuelMap[];
  score: [number, number];
  winnerId: string;
  styles: [DuelStyle, DuelStyle];
  mvp: { playerId: string; nick: string; clubId: string; rating: number };
}

/** Cada plano ganha de um e perde de outro. O padrão não ganha nem perde. */
const BEATS: Partial<Record<DuelStyle, DuelStyle>> = { AGRESSIVO: 'LENTO', LENTO: 'ANTI_STRAT', ANTI_STRAT: 'AGRESSIVO' };
/** Pontos de força do plano que encaixou. */
export const STYLE_EDGE = 2;
export const styleEdge = (us: DuelStyle, them: DuelStyle): number => (BEATS[us] === them ? STYLE_EDGE : BEATS[them] === us ? -STYLE_EDGE : 0);

/** O que o técnico pôs no time além do papel: entrosamento, moral, corpo, comissão e o preparo do mapa. */
function ownStrength(us: FmCareerState, them: FmCareerState, mapId: MapId): number {
  const { chemistry, morale, fatigue } = teamRatingParts(us);
  const lan = getActiveTournamentForWeek(us)?.lan ?? false;
  return chemistry + morale + fatigue + livingMoraleShift(us) * 0.04 + livingSkillBonus(us)
    + mean(startersOf(getUserClub(us)).map((p) => userSkillDelta(us, p, lan))) + prepStrength(us, getUserClub(them), mapId, false);
}

/** Pontos de força a favor de `a`. Trocar os lados troca só o sinal. */
export function duelGap(a: DuelSide, b: DuelSide, mapId: MapId): number {
  const paper = (us: FmCareerState, them: FmCareerState) => {
    const { SQUAD, MAP } = paperParts(us, getUserClub(them), mapId);
    return SQUAD + MAP;
  };
  return (paper(a.view, b.view) - paper(b.view, a.view)) / 2 + ownStrength(a.view, b.view, mapId) - ownStrength(b.view, a.view, mapId) + styleEdge(a.orders.style, b.orders.style);
}

const SCRIPT: Record<FmBestOf, ('BAN' | 'PICK')[]> = {
  1: ['BAN', 'BAN', 'BAN', 'BAN', 'BAN', 'BAN'],
  3: ['BAN', 'BAN', 'PICK', 'PICK', 'BAN', 'BAN'],
  5: ['BAN', 'BAN', 'PICK', 'PICK', 'PICK', 'PICK'],
};

/** Veto alternado pelas ordens de cada um. Acabou a lista, o assistente segue pelo domínio dos mapas. */
function runVeto(sides: [DuelSide, DuelSide], bestOf: FmBestOf, first: 0 | 1): Pick<DuelResult, 'steps' | 'picks'> {
  let left = [...MAP_IDS];
  const steps = SCRIPT[bestOf].map((action, i): DuelStep => {
    const who = ((first + i) % 2) as 0 | 1;
    const [us, them] = [sides[who], sides[1 - who]].map((s) => getUserClub(s.view));
    const edge = (id: MapId) => us.mapWinrates[id] - them.mapWinrates[id];
    const wish = sides[who].orders[action === 'BAN' ? 'bans' : 'picks'].find((id) => left.includes(id));
    const ranked = [...left].sort((x, y) => edge(x) - edge(y) || (x < y ? -1 : 1));
    const mapId = wish ?? (action === 'BAN' ? ranked[0] : ranked[ranked.length - 1]);
    left = left.filter((id) => id !== mapId);
    return { clubId: us.id, action, mapId };
  });
  steps.push({ clubId: null, action: 'DECIDER', mapId: left[0] });
  return { steps, picks: steps.filter((s) => s.action !== 'BAN').map((s) => s.mapId) };
}

/** Decide o jogo. `topic` diz qual jogo é: o mesmo assunto na mesma semana dá o mesmo resultado. */
export function resolveDuel(x: DuelSide, y: DuelSide, bestOf: FmBestOf, topic: string): DuelResult {
  const sides = [x, y].sort((p, q) => (p.view.userClubId < q.view.userClubId ? -1 : 1)) as [DuelSide, DuelSide];
  const [a, b] = sides;
  const clubs = sides.map((s) => getUserClub(s.view));
  const rng = makeRng(hashSeed(`${a.view.seed}-duelo-${absWeek(a.view)}-${topic}-${clubs[0].id}-${clubs[1].id}`));
  const veto = runVeto(sides, bestOf, rng() < 0.5 ? 0 : 1);
  const fives = clubs.map(startersOf);
  const first = new Set(fives[0].map((p) => p.id));
  const score: [number, number] = [0, 0];
  const maps: DuelMap[] = [];
  while (Math.max(...score) < winsNeeded(bestOf)) {
    const mapId = veto.picks[maps.length];
    const p = winProbability(duelGap(a, b, mapId));
    const won = rng() < p;
    const loser = clamp(Math.round(11 - Math.abs(p - 0.5) * (won === p > 0.5 ? 10 : 2) - rng() * 4), 2, 11);
    const [high, low] = mapScore(rng, loser);
    const at: [number, number] = won ? [high, low] : [low, high];
    const rounds = drawRounds(rng, at[0], at[1]).replaceAll('U', 'A').replaceAll('O', 'B');
    const lines = withKills([...simulateStatLines(fives[0], won, rng), ...simulateStatLines(fives[1], !won, rng)], (l) => first.has(l.playerId), rounds.length, rng);
    maps.push({ mapId, score: at, rounds, lines });
    score[won ? 0 : 1]++;
  }
  const winner = score[0] > score[1] ? 0 : 1;
  const best = fives[winner].map((p) => ({ p, rating: mean(maps.map((m) => m.lines.find((l) => l.playerId === p.id)!.rating)) })).sort((m, n) => n.rating - m.rating)[0];
  return {
    clubIds: [clubs[0].id, clubs[1].id], bestOf, ...veto, maps, score, winnerId: clubs[winner].id, styles: [a.orders.style, b.orders.style],
    mvp: { playerId: best.p.id, nick: best.p.nick, clubId: clubs[winner].id, rating: Math.round(best.rating * 100) / 100 },
  };
}

/** O mesmo resultado, contado por um dos clubes: é assim que ele entra na carreira. */
export function sideOf({ clubIds, picks, maps }: DuelResult, clubId: string): SettledSeries {
  const me = clubIds.indexOf(clubId);
  return {
    picks, maps: maps.map(({ mapId, score, rounds, lines }) => ({
      mapId, scoreUser: score[me], scoreOpponent: score[1 - me], rounds: [...rounds].map((r) => ((r === 'A') === (me === 0) ? 'U' : 'O')).join(''), lines,
    })),
  };
}
