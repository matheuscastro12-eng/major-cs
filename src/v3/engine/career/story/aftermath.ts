// O que a semana de jogo deixa no ar: a taça, a queda que dói e a provocação de quem estava do outro lado.
import type { RealPlayer } from '../../../data/realTeams.ts';
import { getCalendarWeek } from '../../../data/tournaments.ts';
import { getDepth, hash01 } from '../depth/state.ts';
import { absWeek } from '../shared.ts';
import type { FmCareerState, FmMatchRecord } from '../types.ts';
import type { ArcKind, StoryParams } from './types.ts';

export interface Moment { kind: Extract<ArcKind, 'TITULO' | 'QUEDA' | 'PROVOCA'>; facts: StoryParams }

/** Diferença de rounds num mapa que ninguém esquece: 13 a 6. Perder assim dói mais do que ganhar assim, que pede um round a mais. */
const CRUSHED = 7;
/** Rivalidade que já basta para alguém falar. */
const SPARK = 25;
const FALL_GAP = 6;
const TAUNT_GAP = 6;
/** Time que levanta taça toda semana não dá a mesma entrevista toda semana: no intervalo, fica a coletiva comum. */
const TITLE_GAP = 5;
const VOICES = 3;

const mapsOf = (m: FmMatchRecord) => (m.maps?.length ? m.maps : m.bestOf && m.bestOf > 1 ? [] : [m]);
const gapOf = (x: { scoreUser: number; scoreOpponent: number }) => x.scoreUser - x.scoreOpponent;
const text = (x: { scoreUser: number; scoreOpponent: number }) => `${x.scoreUser}–${x.scoreOpponent}`;
const heatOf = (state: FmCareerState, clubId: string) => getDepth(state).clubRivalries[clubId]?.heat ?? 0;
const rested = (state: FmCareerState, kind: ArcKind, gap: number) =>
  !getDepth(state).arcs.some((a) => a.kind === kind && (a.status === 'ATIVA' || absWeek(state) - a.openedAbsWeek < gap));

/** Quem fala pelo outro lado: o melhor deles na partida ou, sem a tabela, o de maior nível. */
function mouthOf(state: FmCareerState, clubId: string, matchId?: string): RealPlayer | undefined {
  const players = state.clubs.find((c) => c.id === clubId)?.players ?? [];
  const line = state.hltv.reports?.find((r) => r.matchId === matchId)?.lines.filter((l) => l[2] === 0).sort((a, b) => b[8] - a[8]).find((l) => players.some((p) => p.id === l[0]));
  return players.find((p) => p.id === line?.[0]) ?? players.filter((p) => p.isStarter).sort((a, b) => b.overall - a.overall)[0];
}
function tauntOf(state: FmCareerState, v: string, clubId: string, name: string, score: string, matchId?: string): Moment | null {
  const rival = mouthOf(state, clubId, matchId);
  return rival ? { kind: 'PROVOCA', facts: { v, clubId, club: name, rival: rival.nick, rivalId: rival.id, score } } : null;
}

/** O assunto da semana que acabou de ser jogada, se há um. Um só, e a taça vem antes de tudo. */
export function momentOf(state: FmCareerState): Moment | null {
  const [last] = state.matchHistory;
  if (!last || absWeek(last) !== absWeek(state)) return null;
  const facts = { club: last.opponentName, clubId: last.opponentId, event: last.tournamentName, score: text(last) };
  if (last.place?.[1] === 1) {
    const before = state.matchHistory.slice(1).filter((m) => m.place?.[1] === 1).length;
    const major = getCalendarWeek(last.week).tournaments.some((t) => t.id === last.tournamentId && t.kind === 'MAJOR');
    if (!major && getDepth(state).arcs.some((a) => a.kind === 'TITULO' && absWeek(state) - a.openedAbsWeek < TITLE_GAP)) return null;
    return { kind: 'TITULO', facts: { ...facts, v: major ? 'MAJOR' : before ? `DE_NOVO${1 + ((before - 1) % VOICES)}` : 'PRIMEIRO', titles: before + 1 } };
  }
  const played = state.matchHistory.filter((m) => absWeek(m) === absWeek(state));
  const luck = hash01(`${last.id}-depois`);
  const [worst] = played.filter((m) => m.result === 'D').flatMap((m) => mapsOf(m).map((map) => ({ m, map }))).sort((a, b) => gapOf(a.map) - gapOf(b.map));
  const crushed = worst && gapOf(worst.map) <= -CRUSHED ? worst : undefined;
  const mayTalk = rested(state, 'PROVOCA', TAUNT_GAP);
  if (crushed && mayTalk && luck < 0.5) return tauntOf(state, 'HUMILHOU', crushed.m.opponentId, crushed.m.opponentName, text(crushed.map), crushed.m.id);
  if (last.result === 'D' && rested(state, 'QUEDA', FALL_GAP)) {
    if (last.place?.[0] === 2) return { kind: 'QUEDA', facts: { ...facts, v: 'FINAL' } };
    if (crushed) return { kind: 'QUEDA', facts: { ...facts, club: crushed.m.opponentName, clubId: crushed.m.opponentId, score: text(crushed.map), v: 'HUMILHADO' } };
    if (played.length > 1 && played.every((m) => m.result === 'D')) return { kind: 'QUEDA', facts: { ...facts, v: 'CEDO' } };
  }
  if (!mayTalk || luck >= 0.6) return null;
  const hot = played.find((m) => heatOf(state, m.opponentId) >= SPARK) ?? played.find((m) => m.result === 'V' && mapsOf(m).some((x) => gapOf(x) > CRUSHED));
  return hot ? tauntOf(state, hot.result === 'V' ? 'INVEJA' : 'CLASSICO', hot.opponentId, hot.opponentName, text(hot), hot.id) : null;
}

/** Taça, final perdida e goleada tomam a sala inteira. O resto espera se já há coletiva. */
export const takesTheRoom = (m: Moment | null): boolean => !!m && (m.kind === 'TITULO' || ['FINAL', 'HUMILHADO', 'HUMILHOU'].includes(String(m.facts.v)));

/** No meio da semana, quem vai jogar contra nós fala antes. */
export function tauntBefore(state: FmCareerState): Moment | null {
  const next = state.nextOpponentId;
  const club = next && heatOf(state, next) >= SPARK && rested(state, 'PROVOCA', TAUNT_GAP) ? state.clubs.find((c) => c.id === next) : undefined;
  return club ? tauntOf(state, 'ANTES', club.id, club.name, '') : null;
}
