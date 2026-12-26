// As páginas do portal: o time, o jogador e a partida, com o que o save guardou de cada um.
import { FREE_AGENTS } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { MapId } from '../../types.ts';
import { opensHalf, swapsBy } from '../overtime.ts';
import { dealtIn, factOf, isNamed, newestFirst, nicksOf, turnOf } from './desk.ts';
import type { PortalDeal, PortalDesk, PortalMatch } from './desk.ts';
import { editionOf, sumReport } from './hltvEngine.ts';
import type { HltvArticle, HltvPortal, HltvReportLine } from './hltvEngine.ts';
import { shortOn } from './shorts.ts';

export interface PlayerNumbers {
  /** TEMPORADA: média dos mapas jogados nela. Sem mapa, os números com que ele chegou. */
  basis: 'TEMPORADA' | 'CARREIRA';
  maps: number;
  rating: number;
  adr: number;
  kast: number;
  impact: number;
  clutches: number | null;
}

export function numbersOf(portal: HltvPortal, p: Pick<RealPlayer, 'id' | 'stats'>): PlayerNumbers {
  const [maps, rating, adr, kast, impact, clutches] = portal.tallies[p.id] ?? [0, 0, 0, 0, 0, 0];
  return maps
    ? { basis: 'TEMPORADA', maps, rating: rating / maps, adr: adr / maps, kast: kast / maps, impact: impact / maps, clutches }
    : { basis: 'CARREIRA', maps: 0, rating: p.stats.rating, adr: p.stats.adr, kast: p.stats.kast, impact: p.stats.impact, clutches: null };
}

/** A partida vista do lado de um time: ele vem primeiro. */
export const facing = (m: PortalMatch, clubId: string): PortalMatch =>
  m.sides[0].clubId === clubId ? m : { ...m, sides: [m.sides[1], m.sides[0]], score: m.score && [m.score[1], m.score[0]], won: m.won === null ? null : m.won === 0 ? 1 : 0 };

const plays = (m: PortalMatch, clubId: string) => m.sides.some((s) => s.clubId === clubId);

/** Notícias de um clube, com as curtas em que ele aparece. Rodada antiga e nota sem ele no centro ficam para o arquivo. */
export const newsOf = (articles: HltvArticle[], clubId: string) => newestFirst(articles.filter((a) => a.clubIds.includes(clubId) || !!shortOn(a, clubId)));

/** A posição entre os clubes de um recorte, contada pelo ranking. */
export const placeAmong = (clubs: RealClub[], club: RealClub, same: 'region' | 'country'): number =>
  1 + clubs.filter((c) => c.id !== club.id && c[same] === club[same] && c.vrsRank < club.vrsRank).length;

/** Uma taça do clube nesta carreira. */
export interface ClubTitle { id: string; name: string; season: number; week: number; major: boolean; runnerUpId: string }

export interface TeamSheet {
  club: RealClub;
  places: { world: number; region: number; country: number };
  /** Média dos titulares. guess: alguém deles tem a idade estimada. null sem titular. */
  age: { mean: number; guess: boolean } | null;
  starters: { player: RealPlayer; numbers: PlayerNumbers }[];
  bench: RealPlayer[];
  next: PortalMatch | null;
  /** Do mais novo ao mais antigo, com o time sempre na frente. */
  results: PortalMatch[];
  /** Vitórias e derrotas das partidas listadas. */
  record: [won: number, lost: number];
  deals: PortalDeal[];
  news: HltvArticle[];
}

/** Os titulares do clube, do melhor rating ao pior. */
export const fiveOf = (clubs: RealClub[], clubId: string, portal: HltvPortal): TeamSheet['starters'] =>
  (clubs.find((c) => c.id === clubId)?.players ?? []).filter((p) => p.isStarter).map((player) => ({ player, numbers: numbersOf(portal, player) })).sort((a, b) => b.numbers.rating - a.numbers.rating);

export function teamSheet(clubId: string, { clubs, desk, portal }: { clubs: RealClub[]; desk: PortalDesk; portal: HltvPortal }, limit = 10): TeamSheet | null {
  const club = clubs.find((c) => c.id === clubId);
  if (!club) return null;
  const results = desk.results.filter((m) => plays(m, clubId)).slice(0, limit).map((m) => facing(m, clubId));
  const next = desk.agenda.find((m) => plays(m, clubId));
  const ages = club.players.filter((p) => p.isStarter);
  return {
    places: { world: club.vrsRank, region: placeAmong(clubs, club, 'region'), country: placeAmong(clubs, club, 'country') },
    age: ages.length ? { mean: ages.reduce((sum, p) => sum + p.age, 0) / ages.length, guess: ages.some((p) => p.ageGuess) } : null,
    club, results, next: next ? facing(next, clubId) : null,
    starters: fiveOf(clubs, clubId, portal),
    bench: club.players.filter((p) => !p.isStarter && !p.academy),
    record: [results.filter((m) => m.won === 0).length, results.filter((m) => m.won === 1).length],
    deals: desk.deals.filter((d) => d.status !== 'MELOU' && (d.to.clubId === clubId || d.from.clubId === clubId)).slice(0, 6),
    news: newsOf(portal.articles, clubId).slice(0, 6),
  };
}

/** A linha do jogador numa partida, com o time dele na frente. */
export interface PlayerGame { match: PortalMatch; kills: number; assists: number | null; deaths: number; adr: number; rating: number }

/** games: de quem tem registro próprio, como o atleta da solo. */
export interface FoundPlayer { player: RealPlayer; club: RealClub | null; games?: PlayerGame[] }
/** Onde o mercado não anda: num clube do circuito ou entre os que estão sem clube. */
export function findIn(clubs: RealClub[], id: string): FoundPlayer | null {
  const club = clubs.find((c) => c.players.some((p) => p.id === id)) ?? null;
  const player = (club?.players ?? FREE_AGENTS).find((p) => p.id === id);
  return player ? { player, club } : null;
}

export interface PlayerSheet {
  player: RealPlayer;
  club: RealClub | null;
  numbers: PlayerNumbers;
  /** Contra ou pelo clube do usuário: só dessas partidas o save guarda a tabela. */
  games: PlayerGame[];
  /** Sem tabela dele, o que o clube jogou. */
  results: PortalMatch[];
  /** Os outros titulares do clube. */
  mates: TeamSheet['starters'];
  deals: PortalDeal[];
  /** As dele e, depois, as do clube. */
  news: HltvArticle[];
}

export function playerSheet(found: FoundPlayer | null, { clubs, desk, portal }: { clubs: RealClub[]; desk: PortalDesk; portal: HltvPortal }): PlayerSheet | null {
  if (!found) return null;
  const { player, club } = found;
  const about = (a: HltvArticle) =>
    a.star?.nick === player.nick || !!shortOn(a, player.id) || dealtIn({ fact: factOf(a, desk) ?? undefined }).includes(player.id) || (club ? isNamed(a, player.nick, club.id) : nicksOf(a).includes(player.nick));
  const games = found.games ?? [...(portal.reports ?? []), ...(portal.boards ?? []).map((b) => ({ matchId: b.id, lines: sumReport(b.maps.map((x) => x.lines)) }))].flatMap((r): PlayerGame[] => {
    const line = r.lines.find(([id]) => id === player.id);
    const match = desk.results.find((m) => m.id === r.matchId);
    if (!line || !match) return [];
    const [, , mine, kills, assists, deaths, adr, , rating] = line;
    return [{ match: facing(match, match.sides[mine ? 0 : 1].clubId), kills, assists, deaths, adr, rating }];
  }).slice(0, 8);
  const own = newestFirst(portal.articles.filter(about));
  return {
    player, club, numbers: numbersOf(portal, player), games,
    results: club && !games.length ? desk.results.filter((m) => plays(m, club.id)).slice(0, 8).map((m) => facing(m, club.id)) : [],
    mates: club ? fiveOf(clubs, club.id, portal).filter((x) => x.player.id !== player.id) : [],
    deals: desk.deals.filter((d) => d.player.id === player.id).slice(0, 6),
    news: [...own, ...(club ? newsOf(portal.articles, club.id).filter((a) => !own.includes(a)) : [])].slice(0, 6),
  };
}

export interface MapSheet {
  mapId: MapId;
  score: [number, number];
  /** Metade a metade: de que lado jogou o primeiro time e o placar dela. null quando os rounds não foram guardados. */
  halves: { side: 'TR' | 'CT'; score: [number, number] }[] | null;
  /** A tabela só deste mapa. */
  lines?: HltvReportLine[];
}

/** "UOUU…" em metades: doze, doze e, na prorrogação, de três em três. */
export function halvesOf(rounds: string): MapSheet['halves'] {
  const out: NonNullable<MapSheet['halves']> = [];
  [...rounds].forEach((winner, i) => {
    // O clube começa de TR em todo mapa.
    if (i === 0 || opensHalf(i + 1)) out.push({ side: swapsBy(i + 1) % 2 ? 'CT' : 'TR', score: [0, 0] });
    out[out.length - 1].score[winner === 'U' ? 0 : 1]++;
  });
  return out.length ? out : null;
}

export interface MatchSheet {
  match: PortalMatch;
  maps: MapSheet[];
  /** A tabela da partida inteira, enquanto o save ainda a guarda. */
  lines: HltvReportLine[];
  mvpId: string | null;
  /** Solo: a linha do atleta, a única que o registro dele tem. */
  athlete?: { nick: string; kills: number; deaths: number; adr: number; kast: number; rating: number; mvp: boolean };
  prizeK?: number;
  vrsDelta?: number;
  /** O que cada um vinha fazendo, do mais novo ao mais antigo: neste campeonato ou, antes de jogar, em qualquer um. */
  path: [PortalMatch[], PortalMatch[]];
  /** Os outros encontros dos dois, vistos do primeiro. */
  meetings: PortalMatch[];
  /** Os outros jogos da mesma rodada. */
  others: PortalMatch[];
  news: HltvArticle[];
}

/** Uma partida por inteiro. `ours` traz o que só o registro do usuário tem. */
export function matchSheet(match: PortalMatch, { desk, portal }: { desk: PortalDesk; portal: HltvPortal }, ours: Pick<MatchSheet, 'maps' | 'lines' | 'mvpId' | 'athlete' | 'prizeK' | 'vrsDelta'> = { maps: [], lines: [], mvpId: null }): MatchSheet {
  const all = [...desk.agenda, ...desk.results];
  const inEvent = all.filter((m) => m !== match && m.event.name === match.event.name && (match.event.competitionId ? m.event.competitionId === match.event.competitionId : m.absWeek === match.absWeek));
  // Na mesma semana e no mesmo campeonato, a final vem depois da semifinal: ela não faz parte do caminho.
  const played = desk.results.filter((m) => m !== match && (m.absWeek < match.absWeek || (m.absWeek === match.absWeek && (!inEvent.includes(m) || turnOf(m) < turnOf(match)))));
  const before = (clubId: string) => played.filter((m) => plays(m, clubId) && (match.status !== 'FIM' || inEvent.includes(m))).slice(0, 5).map((m) => facing(m, clubId));
  const pair = match.sides.map((s) => s.clubId);
  return {
    ...ours, match, path: [before(pair[0]), before(pair[1])],
    meetings: played.filter((m) => pair.every((id) => plays(m, id))).slice(0, 5).map((m) => facing(m, pair[0])),
    others: inEvent.filter((m) => m.absWeek === match.absWeek && (!match.stage || (m.stage?.key === match.stage.key && m.stage.round === match.stage.round))),
    news: newestFirst(portal.articles.filter((a) => a.matchId === match.id || (!a.matchId && pair.every((id) => a.clubIds.includes(id)) && Math.abs(editionOf(a) - match.absWeek) <= 1))).slice(0, 4),
  };
}
