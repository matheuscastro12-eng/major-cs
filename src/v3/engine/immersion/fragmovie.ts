// Hall da Fama e documentário da carreira: camisas vestidas, maior carrasco, capas da HLTV e os cinco maiores lances,
// guardados com o que a cena 3D precisa para o replay.
import type { ClubInfo, HighlightClip, LiveMatchState, PlayerRole } from '../../types.ts';
import { createLiveMatchFromLineups } from '../liveMatch.ts';
import type { HltvArticle, HltvArticleKind } from '../hltv/hltvEngine.ts';
import type { HltvTale } from '../hltv/tale.ts';
import { clutchSizeOf } from './graffiti.ts';

export interface CareerJersey {
  clubId: string;
  clubName: string;
  tag: string;
  primaryColor: string;
  secondaryColor: string;
  fromSeason: number;
  toSeason: number;
  /** Jogos com a camisa: a série inteira conta uma vez. */
  maps: number;
  wins: number;
  /** Soma do rating: do jogador na solo, da média do time na carreira de técnico. */
  ratingSum: number;
  trophies: string[];
}

export interface CareerRivalry {
  clubId: string;
  name: string;
  played: number;
  lost: number;
  /** Placar da pior derrota, no formato usuário–rival. */
  worst: string | null;
}

export interface SavedPlay {
  id: string;
  clip: HighlightClip;
  /** Nota de grandeza: tamanho do lance, palco e taça. */
  score: number;
  season: number;
  week: number;
  tournamentName: string;
  scoreline: string;
  opponent: ClubInfo;
  /** Os dez, na ordem da partida: é a ordem dos quadros do clipe. */
  lineup: { id: string; nick: string; role: PlayerRole }[];
}

export interface HltvCover {
  id: string;
  season: number;
  week: number;
  kind: HltvArticleKind;
  tale?: HltvTale;
  headline?: string;
}

export interface HallOfFameState {
  /** Na ordem em que foram vestidas. */
  jerseys: CareerJersey[];
  rivalries: CareerRivalry[];
  /** Mais recente primeiro. */
  covers: HltvCover[];
  /** Do maior para o menor. */
  plays: SavedPlay[];
}

export const MAX_PLAYS = 5;
const COVER_LIMIT = 24;
const RIVALRY_LIMIT = 60;

export const createHallOfFame = (): HallOfFameState => ({ jerseys: [], rivalries: [], covers: [], plays: [] });

type JerseyClub = Pick<ClubInfo, 'id' | 'name' | 'tag' | 'primaryColor' | 'secondaryColor'>;

/** Veste a camisa. A do clube atual fica no fim da lista. */
export function wearJersey(hall: HallOfFameState, club: JerseyClub, season: number): HallOfFameState {
  const known = hall.jerseys.find((j) => j.clubId === club.id);
  const last = hall.jerseys[hall.jerseys.length - 1];
  if (known && known === last && known.toSeason === season) return hall;
  const jersey: CareerJersey = known ? { ...known, toSeason: season } : {
    clubId: club.id, clubName: club.name, tag: club.tag, primaryColor: club.primaryColor, secondaryColor: club.secondaryColor,
    fromSeason: season, toSeason: season, maps: 0, wins: 0, ratingSum: 0, trophies: [],
  };
  return { ...hall, jerseys: [...hall.jerseys.filter((j) => j.clubId !== club.id), jersey] };
}

export interface HallMatch {
  season: number;
  week: number;
  tournamentName: string;
  major: boolean;
  trophy: boolean;
  won: boolean;
  scoreUser: number;
  scoreOpponent: number;
  rating: number;
  /** null em mix: não há camisa oficial. */
  club: JerseyClub | null;
  opponent: { id: string; name: string } | null;
  match?: LiveMatchState;
  /** De quem os lances contam. */
  playerIds: string[];
}

const KIND_SCORE = { ACE: 60, CLUTCH: 34, '4K': 36, '3K': 18 } as const;

export function playScore(clip: HighlightClip, m: Pick<HallMatch, 'major' | 'trophy' | 'won'>): number {
  return KIND_SCORE[clip.kind] + clutchSizeOf(clip) * 11 + clip.kills.length * 2 + (m.major ? 25 : 0) + (m.trophy ? 15 : 0) + (m.won ? 5 : 0);
}

/** Soma a partida ao Hall: camisa, rivalidade e lances. */
export function recordHallMatch(hall: HallOfFameState, m: HallMatch): HallOfFameState {
  let next = m.club ? wearJersey(hall, m.club, m.season) : hall;
  if (m.club) {
    const { id } = m.club;
    next = {
      ...next,
      jerseys: next.jerseys.map((j) => (j.clubId === id ? {
        ...j, maps: j.maps + 1, wins: j.wins + Number(m.won), ratingSum: Math.round((j.ratingSum + m.rating) * 100) / 100,
        trophies: m.trophy ? [...j.trophies, `${m.tournamentName} T${m.season}`] : j.trophies,
      } : j)),
    };
  }
  if (m.opponent) {
    const { id, name } = m.opponent;
    const old = next.rivalries.find((r) => r.clubId === id) ?? { clubId: id, name, played: 0, lost: 0, worst: null };
    const margin = (s: string | null) => (s ? s.split('–').map(Number).reduce((a, b) => b - a) : 0);
    const line = `${m.scoreUser}–${m.scoreOpponent}`;
    const updated: CareerRivalry = {
      ...old, name, played: old.played + 1, lost: old.lost + Number(!m.won), worst: !m.won && margin(line) > margin(old.worst) ? line : old.worst,
    };
    next = { ...next, rivalries: [updated, ...next.rivalries.filter((r) => r.clubId !== id)].slice(0, RIVALRY_LIMIT) };
  }
  return savePlays(next, m);
}

/** Lances do mapa que merecem ficar. Sem partida ao vivo, nada muda. */
export function savePlays(hall: HallOfFameState, m: Omit<HallMatch, 'rating' | 'club' | 'opponent'>): HallOfFameState {
  const { match } = m;
  if (!match) return hall;
  const fresh = (match.highlights ?? []).filter((c) => m.playerIds.includes(c.playerId) && c.frames.length >= 2).map((clip): SavedPlay => ({
    id: clip.id, clip, score: playScore(clip, m), season: m.season, week: m.week, tournamentName: m.tournamentName,
    scoreline: `${m.scoreUser}–${m.scoreOpponent}`, opponent: match.opponent, lineup: match.units.map(({ id, nick, role }) => ({ id, nick, role })),
  }));
  const known = new Set(hall.plays.map((p) => p.id));
  const plays = [...hall.plays, ...fresh.filter((p) => !known.has(p.id))].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, MAX_PLAYS);
  return { ...hall, plays };
}

/** Guarda as capas novas do portal: a lista de matérias gira, a história fica. O que aconteceu antes da carreira não é capa dela. */
export function archiveCovers(hall: HallOfFameState, articles: HltvArticle[]): HallOfFameState {
  const known = new Set(hall.covers.map((c) => c.id));
  const fresh = articles.filter((a) => a.weight === 3 && !a.date && !known.has(a.id)).map(({ id, season, week, kind, tale, headline }): HltvCover => ({ id, season, week, kind, ...(tale ? { tale: { ...tale, say: [] } } : { headline }) }));
  return fresh.length ? { ...hall, covers: [...fresh, ...hall.covers].slice(0, COVER_LIMIT) } : hall;
}

/** Quem mais venceu o usuário. No empate, quem precisou de menos jogos. */
export function getNemesisClub(hall: HallOfFameState): CareerRivalry | null {
  const [worst] = hall.rivalries.filter((r) => r.lost > 0).sort((a, b) => b.lost - a.lost || a.played - b.played || a.clubId.localeCompare(b.clubId));
  return worst ?? null;
}

// ─── Replay ──────────────────────────────────────────────────────────────────

/**
 * Partida de mentira que serve de palco para o clipe: mesmos ids, nicks e ordem de unidades. Entregue o resultado como
 * match e play.clip como replay ao viewport 3D.
 */
export function createReplayMatch(play: SavedPlay): LiveMatchState {
  const unit = ({ id, nick, role }: SavedPlay['lineup'][number]) => ({ id, nick, role, skill: 80 });
  const stage = createLiveMatchFromLineups({
    id: `replay-${play.id}`, mapId: play.clip.mapId, opponent: play.opponent, stageLabel: play.tournamentName.toUpperCase(),
    user: play.lineup.slice(0, 5).map(unit), rival: play.lineup.slice(5).map(unit), userMorale: 70, startRound: 1,
  });
  // A ordem dos quadros manda, mesmo que a escalação tenha funções repetidas.
  const units = play.lineup.map((l, i) => ({ ...stage.units.find((u) => u.id === l.id)!, side: play.clip.unitSides[i] }));
  return { ...stage, units, userSide: play.clip.unitSides[0], round: play.clip.round, paused: true, highlights: [play.clip] };
}

// ─── Documentário ────────────────────────────────────────────────────────────

export type FragmovieChapter =
  | { kind: 'ABERTURA'; title: string; text: string; durationSec: number }
  | { kind: 'CAMISAS'; title: string; jerseys: (CareerJersey & { averageRating: number; winPct: number })[]; durationSec: number }
  | { kind: 'CAPAS'; title: string; covers: HltvCover[]; durationSec: number }
  | { kind: 'CARRASCO'; title: string; text: string; rivalry: CareerRivalry; durationSec: number }
  | { kind: 'LANCE'; title: string; text: string; play: SavedPlay; durationSec: number }
  | { kind: 'FECHAMENTO'; title: string; text: string; durationSec: number };

export interface Fragmovie {
  title: string;
  chapters: FragmovieChapter[];
  /** Os lances em ordem de exibição: do quinto maior até o maior. */
  playlist: { match: LiveMatchState; clip: HighlightClip }[];
  totalSec: number;
}

const clipSeconds = (clip: HighlightClip) => Math.max(3, Math.ceil(clip.frames[clip.frames.length - 1].t - clip.frames[0].t));

/** Monta o documentário com o que o save tem hoje. Capítulo sem história não entra. */
export function buildFragmovie(hall: HallOfFameState, protagonist: string): Fragmovie {
  const games = hall.jerseys.reduce((s, j) => s + j.maps, 0);
  const trophies = hall.jerseys.reduce((s, j) => s + j.trophies.length, 0);
  const chapters: FragmovieChapter[] = [{
    kind: 'ABERTURA', title: protagonist, durationSec: 5,
    text: games ? `${games} ${games === 1 ? 'jogo' : 'jogos'}, ${hall.jerseys.length} ${hall.jerseys.length === 1 ? 'camisa' : 'camisas'} e uma história.` : 'Toda história começa com o servidor vazio.',
  }];
  if (hall.jerseys.length) {
    chapters.push({
      kind: 'CAMISAS', title: 'As camisas', durationSec: 3 + hall.jerseys.length * 2,
      jerseys: hall.jerseys.map((j) => ({
        ...j, averageRating: j.maps ? Math.round((j.ratingSum / j.maps) * 100) / 100 : 0, winPct: j.maps ? Math.round((100 * j.wins) / j.maps) : 0,
      })),
    });
  }
  if (hall.covers.length) chapters.push({ kind: 'CAPAS', title: 'Nas capas', covers: hall.covers.slice(0, 6), durationSec: 3 + Math.min(6, hall.covers.length) * 2 });
  const nemesis = getNemesisClub(hall);
  if (nemesis) {
    chapters.push({
      kind: 'CARRASCO', title: `O carrasco: ${nemesis.name}`, rivalry: nemesis, durationSec: 5,
      text: `${nemesis.lost} ${nemesis.lost === 1 ? 'derrota' : 'derrotas'} em ${nemesis.played} ${nemesis.played === 1 ? 'jogo' : 'jogos'}${nemesis.worst ? `. A pior: ${nemesis.worst}` : ''}.`,
    });
  }
  const show = [...hall.plays].reverse();
  for (const play of show) {
    chapters.push({
      kind: 'LANCE', title: play.clip.label, play, durationSec: clipSeconds(play.clip),
      text: `${play.tournamentName}, temporada ${play.season}, contra ${play.opponent.name}.`,
    });
  }
  chapters.push({
    kind: 'FECHAMENTO', title: trophies ? `${trophies} ${trophies === 1 ? 'taça' : 'taças'} na estante` : 'A estante ainda espera', durationSec: 4,
    text: 'O próximo capítulo começa no próximo round.',
  });
  return {
    title: `${protagonist}: o documentário`, chapters, playlist: show.map((p) => ({ match: createReplayMatch(p), clip: p.clip })),
    totalSec: chapters.reduce((s, c) => s + c.durationSec, 0),
  };
}
