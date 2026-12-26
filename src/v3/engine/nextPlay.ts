// A próxima jogada, escolhida do banco no intervalo: quanto cada uma vale agora e o que pesa nela. São as contas do round: a
// ficha da semana, as vezes em que ela já saiu e a defesa que o rival vai sortear.
import { playById } from '../data/plays.ts';
import type { LiveMatchState, PlayMastery, Side } from '../types.ts';
import { fact, habitFact } from './callFacts.ts';
import type { CallFact } from './callFacts.ts';
import type { CallText } from './callStory.ts';
import { isStudied } from './coach.ts';
import { isPistolRound } from './liveMatch.ts';
import { swapsBy } from './overtime.ts';
import { addressOf, awaitedAt, awaitingAt, callOdds, timesCalled } from './playMemory.ts';
import type { Rounds } from './playMemory.ts';
import { edgeLine, playVerdict } from './playRead.ts';
import type { PlayVerdict } from './playRead.ts';
import { sideBook } from './plays.ts';
import { playPp } from './prep.ts';
import { crowdOdds, heavyAt, rivalDefence } from './tactics/demoPlaybooks.ts';
import { isOffBook, planMove } from './underdog.ts';

/** Pontos acima ou abaixo do normal do mapa em que a defesa deles já é motivo. */
const TELLING = 10;

export interface NextPlay { id: string; pp: number; mastery: PlayMastery; fact: CallFact }
export interface NextPlays {
  /** O lado em que o time joga o próximo round. */
  side: Side;
  /** Round de pistola: ninguém tem arma nem granada para executar nada. */
  shut: boolean;
  /** O plano de uma pausa, que segue valendo de TR se ninguém escolher outra coisa. null: quem decide é o IGL. */
  board: string | null;
  /** Pontos de não escolher: os do plano ou a média do sorteio do IGL. */
  igl: number;
  /** A escolhida. null: o IGL decide. */
  picked: string | null;
  rows: NextPlay[];
  /** Rounds ganhos e perdidos com as que saíram do banco neste mapa. */
  record: [won: number, lost: number];
  /** A jogada do round que acabou: se funcionou, e o motivo. */
  last: PlayVerdict | null;
  /** O costume que mudou com o round que acabou. */
  news: CallText | null;
}

/** Quantas vezes ela já saiu neste mapa. */
function timesFact(m: LiveMatchState, id: string): CallFact {
  const times = timesCalled(m, id);
  return times ? fact(times > 1 ? 'bad' : 'edge', 'live.nextPlay.times', { times }) : fact('flat', 'live.nextPlay.fresh');
}

const edgeOf = (m: LiveMatchState, id: string) => m.prep?.find((c) => c.play === id)?.edge;
/** Sem nada mudado no mapa, vale o que a semana já sabia deles. A que já saiu mais de uma vez pesa mais que isso. */
function edgeFact(m: LiveMatchState, id: string): CallFact {
  const edge = edgeOf(m, id);
  if (!edge || timesCalled(m, id) > 1) return timesFact(m, id);
  const { key, params } = edgeLine(edge);
  return fact(edge.pp > 0 ? 'good' : 'bad', key, params);
}

function factOf(m: LiveMatchState, id: string): CallFact {
  const play = playById(id)!, { side, site, kind } = play, address = addressOf(play);
  if (site && address && awaitedAt(m, side) === address) return fact('bad', side === 'TR' ? 'live.nextPlay.awaited' : 'live.nextPlay.avoided', { site });
  if (site && side === 'CT') return habitFact(m, site, 'live.nextPlay.habit') ?? edgeFact(m, id);
  // Quanta gente eles vão pôr no bomb só sabe quem estudou o time.
  if (!site || kind === 'DEFAULT' || !isStudied(m)) return edgeFact(m, id);
  const men = heavyAt(m.mapId, site);
  const [now, usual] = [crowdOdds(m.mapId, site, men, rivalDefence(m)), crowdOdds(m.mapId, site, men)];
  if (Math.abs(now - usual) < TELLING && edgeOf(m, id)) return edgeFact(m, id);
  return fact(now >= usual + TELLING ? 'bad' : now <= usual - TELLING ? 'good' : 'flat', 'live.nextPlay.men', { men, site, pct: now });
}

/** O costume que mudou com o round que acabou, deles ou nosso: um fato por vez, e o mesmo não volta no round seguinte. */
function newsOf(m: LiveMatchState): CallText | null {
  const before: Rounds = { roundLog: m.roundLog.slice(0, -1) };
  const turned = (read: (log: Rounds) => 'A' | 'B' | null) => { const now = read(m); return now === read(before) ? null : now; };
  if (m.userSide === 'TR') {
    const [last, told] = [m, before].map(({ roundLog }) => roundLog[roundLog.length - 1]?.facts?.waited);
    if (last && last.site !== told?.site) return { key: 'live.nextPlay.news.waited', params: last };
    const next = turned((log) => awaitedAt(log, 'TR'));
    if (next) return { key: 'live.nextPlay.news.next', params: { site: next } };
    return last && !awaitedAt(m, 'TR') ? { key: 'live.nextPlay.news.gone', params: { site: last.site } } : null;
  }
  const full = turned((log) => awaitedAt(log, 'CT')), theirs = turned(awaitingAt);
  if (full) return { key: 'live.nextPlay.news.avoid', params: { site: full === 'A' ? 'B' : 'A' } };
  // O deles muda toda hora: vale a primeira vez de cada bomb nesta metade.
  const known = before.roundLog.some((r, i) => r.facts?.side === 'CT' && awaitingAt({ roundLog: before.roundLog.slice(0, i + 1) }) === theirs);
  return theirs && !known ? { key: 'live.nextPlay.news.ours', params: { site: theirs } } : null;
}

/** O que dá para escolher para o próximo round. null fora do intervalo, sem livro, e no round em que o plano já tem outra coisa. */
export function nextPlays(m: LiveMatchState): NextPlays | null {
  if (!m.coach || m.finished || m.roundPhase !== 'ended') return null;
  const round = m.round + 1;
  const side: Side = swapsBy(round) === swapsBy(m.round) ? m.userSide : m.userSide === 'TR' ? 'CT' : 'TR';
  const book = sideBook(m, side);
  const { plan } = m, board = side === 'TR' && side === m.userSide && m.activePlanId ? m.activeCalloutLabel : null;
  // Na correria o time larga o livro, e no round da jogada escondida ela já está marcada.
  const ahead: LiveMatchState = { ...m, round, userSide: side, roundPhase: 'setup' };
  const busy = plan && plan.dropped === undefined && (plan.path === 'CHAOS' || isOffBook({ plan: { ...plan, move: planMove(ahead) } }));
  if (!book.length || busy) return null;
  const [done] = m.roundLog.slice(-1), last = done ? playVerdict(done) : null;
  const list = book.map((p) => ({ id: p.id, mastery: p.mastery, chance: callOdds(m, p), pp: playPp(m, p.id) }));
  const all = list.reduce((n, p) => n + p.chance, 0);
  const mine = m.roundLog.filter((r) => r.facts?.picked), won = mine.filter((r) => r.winner === 'USER').length;
  return {
    side, shut: isPistolRound(round), board, igl: board ? m.tacticalBonus : Math.round(list.reduce((n, p) => n + (p.chance / all) * p.pp, 0) * 10) / 10,
    picked: book.find((p) => p.id === m.coach!.play)?.id ?? null, record: [won, mine.length - won],
    // Com a troca de lado o costume dos dois recomeça.
    news: side === m.userSide ? newsOf(m) : null, last,
    // Na ordem do livro: a tecla de cada uma não troca de um round para o outro.
    rows: list.map(({ id, pp, mastery }) => ({ id, pp, mastery, fact: factOf(m, id) })),
  };
}

/** A escolhida que ficou para depois: na eco não há arma para ela. */
export const heldPlay = (m: LiveMatchState): string | null => (!m.play && m.roundPhase !== 'ended' && m.roundBuy?.[m.userSide] === 'eco' && m.coach?.play) || null;
