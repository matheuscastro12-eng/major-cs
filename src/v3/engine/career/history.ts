// A história da carreira: cada campeonato terminado vira um capítulo pequeno, que o save guarda para sempre.
import { cupLine } from './cupRun.ts';
import { getCompetitionView } from './competition.ts';
import type { FmCareerState, FmChapter, FmCupRun, FmMatchRecord } from './types.ts';

/** Mapas do clube numa série: numa de um mapa só, o placar é em rounds. */
const mapsOf = (m: FmMatchRecord): [number, number] => ((m.bestOf ?? 1) > 1 ? [m.scoreUser, m.scoreOpponent] : m.result === 'V' ? [1, 0] : [0, 1]);
const round2 = (v: number) => Math.round(v * 100) / 100;

function chapterOf(state: FmCareerState, run: FmCupRun): FmChapter | null {
  const v = getCompetitionView(state, run.id);
  const club = state.clubs.find((c) => c.id === state.userClubId);
  if (!v || !v.matches.length || !club) return null;
  const maps = v.matches.map(mapsOf);
  const won = v.matches.filter((m) => m.result === 'V').length;
  const five = Object.entries(run.rows).map(([id, row]) => cupLine(id, row)).filter((l) => l.clubId === club.id)
    .sort((a, b) => b.maps - a.maps || b.rating - a.rating).slice(0, 5).sort((a, b) => b.rating - a.rating);
  const mvp = run.mvpId ? run.rows[run.mvpId] : undefined;
  const champion = v.championId && v.championId !== club.id ? state.clubs.find((c) => c.id === v.championId)?.name : undefined;
  return {
    id: run.id, season: run.season, week: v.matches.at(-1)!.week, name: v.name, venue: v.tournament.venue, ...(v.tournament.kind === 'MAJOR' && { major: true as const }),
    clubId: club.id, clubName: club.name, place: v.place, series: [won, v.matches.length - won],
    maps: [maps.reduce((n, [w]) => n + w, 0), maps.reduce((n, [, l]) => n + l, 0)], ...(champion && { champion }),
    five: five.map((l) => ({ id: l.playerId, nick: l.nick, maps: l.maps, rating: round2(l.rating), kills: l.kills })), ...(mvp && mvp[1] === club.id && { mvp: mvp[0] }),
  };
}

/** Os campeonatos fechados que ainda não têm capítulo ganham o deles. A copa de domingo não conta. Sem novidade, o save volta na mesma referência. */
export function noteHistory(state: FmCareerState): FmCareerState {
  const told = new Set(state.history?.map((c) => c.id));
  const fresh = (state.cupRuns ?? []).filter((r) => r.done && !r.side && !told.has(r.id)).flatMap((r) => chapterOf(state, r) ?? []);
  return fresh.length ? { ...state, history: [...fresh, ...(state.history ?? [])] } : state;
}

/** Quem jogou pelo técnico, somando todos os campeonatos. */
export interface FmVeteran { id: string; nick: string; cups: number; titles: number; maps: number; rating: number; kills: number }
export interface FmHistory {
  chapters: FmChapter[];
  titles: number;
  finals: number;
  series: [number, number];
  maps: [number, number];
  /** Clubes diferentes, do primeiro ao atual. */
  clubs: string[];
  /** Mais campeonatos primeiro. */
  veterans: FmVeteran[];
  /** A melhor nota de alguém do time num campeonato só. */
  best: { nick: string; rating: number; chapter: FmChapter } | null;
}
export const wonIt = (c: Pick<FmChapter, 'place'>) => c.place?.[1] === 1;

export function historyOf(state: Pick<FmCareerState, 'history'>): FmHistory {
  const chapters = state.history ?? [];
  const sum = (by: 'series' | 'maps'): [number, number] => chapters.reduce<[number, number]>(([w, l], c) => [w + c[by][0], l + c[by][1]], [0, 0]);
  const people = new Map<string, FmVeteran>();
  let best: FmHistory['best'] = null;
  for (const c of chapters) for (const p of c.five) {
    const at = people.get(p.id) ?? { id: p.id, nick: p.nick, cups: 0, titles: 0, maps: 0, rating: 0, kills: 0 };
    people.set(p.id, { ...at, cups: at.cups + 1, titles: at.titles + Number(wonIt(c)), maps: at.maps + p.maps, rating: at.rating + p.rating * p.maps, kills: at.kills + p.kills });
    if (!best || p.rating > best.rating) best = { nick: p.nick, rating: p.rating, chapter: c };
  }
  return {
    chapters, best, titles: chapters.filter(wonIt).length, finals: chapters.filter((c) => c.place && c.place[1] <= 2).length, series: sum('series'), maps: sum('maps'),
    clubs: [...new Set([...chapters].reverse().map((c) => c.clubName))],
    veterans: [...people.values()].map((p) => ({ ...p, rating: round2(p.rating / Math.max(1, p.maps)) })).sort((a, b) => b.cups - a.cups || b.titles - a.titles || b.rating - a.rating),
  };
}
