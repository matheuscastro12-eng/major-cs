// A próxima jogada, escolhida do banco no intervalo: quanto cada uma vale agora e o que pesa nela. São as contas do round: a
// ficha da semana, as vezes em que ela já saiu e a defesa que o rival vai sortear.
import { playById } from '../data/plays.ts';
import type { LiveMatchState, Side } from '../types.ts';
import { fact, habitFact } from './callFacts.ts';
import type { CallFact } from './callFacts.ts';
import { isStudied } from './coach.ts';
import { isPistolRound } from './liveMatch.ts';
import { swapsBy } from './overtime.ts';
import { addressOf, awaitedAt, callOdds, timesCalled } from './playMemory.ts';
import { sideBook } from './plays.ts';
import { playPp } from './prep.ts';
import { crowdOdds, heavyAt, rivalDefence } from './tactics/demoPlaybooks.ts';
import { isOffBook, planMove } from './underdog.ts';

/** Quantas jogadas do livro aparecem ao lado do IGL. */
const SHOWN = 3;
/** Pontos acima ou abaixo do normal do mapa em que a defesa deles já é motivo. */
const TELLING = 10;

export interface NextPlay { id: string; pp: number; fact: CallFact }
export interface NextPlays {
  /** O lado em que o time joga o próximo round. */
  side: Side;
  /** Round de pistola: ninguém tem arma nem granada para executar nada. */
  shut: boolean;
  /** Pontos de deixar com o IGL, na média do sorteio dele. */
  igl: number;
  /** A escolhida. null: o IGL decide. */
  picked: string | null;
  rows: NextPlay[];
  /** Rounds ganhos e perdidos com as que saíram do banco neste mapa. */
  record: [won: number, lost: number];
}

/** Quantas vezes ela já saiu neste mapa. */
function timesFact(m: LiveMatchState, id: string): CallFact {
  const times = timesCalled(m, id);
  return times ? fact(times > 1 ? 'bad' : 'edge', 'live.nextPlay.times', { times }) : fact('flat', 'live.nextPlay.fresh');
}

function factOf(m: LiveMatchState, id: string): CallFact {
  const play = playById(id)!, { side, site, kind } = play;
  if (site && awaitedAt(m, side) === addressOf(play)) return fact('bad', side === 'TR' ? 'live.nextPlay.awaited' : 'live.nextPlay.avoided', { site });
  if (site && side === 'CT') return habitFact(m, site, 'live.nextPlay.habit') ?? timesFact(m, id);
  // Quanta gente eles vão pôr no bomb só sabe quem estudou o time.
  if (!site || kind === 'DEFAULT' || !isStudied(m)) return timesFact(m, id);
  const men = heavyAt(m.mapId, site);
  const [now, usual] = [crowdOdds(m.mapId, site, men, rivalDefence(m)), crowdOdds(m.mapId, site, men)];
  return fact(now >= usual + TELLING ? 'bad' : now <= usual - TELLING ? 'good' : 'flat', 'live.nextPlay.men', { men, site, pct: now });
}

/** O que dá para escolher para o próximo round. null fora do intervalo, sem livro, e no round em que o plano já tem outra coisa. */
export function nextPlays(m: LiveMatchState): NextPlays | null {
  if (!m.coach || m.finished || m.roundPhase !== 'ended') return null;
  const round = m.round + 1;
  const side: Side = swapsBy(round) === swapsBy(m.round) ? m.userSide : m.userSide === 'TR' ? 'CT' : 'TR';
  const book = sideBook(m, side);
  const { plan } = m;
  // Na correria o time larga o livro, e no round da jogada escondida ela já está marcada.
  const ahead: LiveMatchState = { ...m, round, userSide: side, roundPhase: 'setup' };
  const busy = plan && plan.dropped === undefined && (plan.path === 'CHAOS' || isOffBook({ plan: { ...plan, move: planMove(ahead) } }));
  if (!book.length || busy) return null;
  const list = book.map((p) => ({ id: p.id, weight: p.weight ?? 1, chance: callOdds(m, p), pp: playPp(m, p.id) }));
  const all = list.reduce((n, p) => n + p.chance, 0);
  const top = [...list].sort((a, b) => b.weight - a.weight).slice(0, SHOWN);
  const mine = m.roundLog.filter((r) => r.facts?.picked), won = mine.filter((r) => r.winner === 'USER').length;
  return {
    side, shut: isPistolRound(round), igl: Math.round(list.reduce((n, p) => n + (p.chance / all) * p.pp, 0) * 10) / 10,
    picked: book.find((p) => p.id === m.coach!.play)?.id ?? null, record: [won, mine.length - won],
    // Na ordem do livro: a tecla de cada uma não troca de um round para o outro.
    rows: list.filter((p) => top.includes(p)).map(({ id, pp }) => ({ id, pp, fact: factOf(m, id) })),
  };
}
