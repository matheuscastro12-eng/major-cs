// Os números de cada campeonato que o clube jogou: mapa a mapa os dele, e os dos outros jogos quando a semana fecha ou a taça sai.
// É daqui que saem o balanço da campanha, o ranking do evento e o melhor jogador.
import { isSundayCup } from '../../data/tournaments.ts';
import type { MapId } from '../../types.ts';
import { ACTIVE_DUTY_MAPS } from '../../data/maps.ts';
import { reportLine, simulateStatLines } from '../hltv/hltvEngine.ts';
import type { HltvBoard, HltvStatLine } from '../hltv/hltvEngine.ts';
import { weekResults, isOurGame } from './competition.ts';
import type { WeekResult } from './competition.ts';
import { championOf, finalOf, loserOf } from './formats.ts';
import { withKills } from './scoreboard.ts';
import { startersOf, worldRng } from './shared.ts';
import type { FmCareerState, FmCompetition, FmCupBest, FmCupRow, FmCupRun, FmNode } from './types.ts';

/** Campeonatos com números guardados, e quantos deles com todos os jogadores do evento. O resto fica com o clube e os primeiros. */
export const CUP_RUNS = 12;
const WHOLE_RUNS = 2;
const KEPT_LEADERS = 10;

type Sheet = { nick: string; clubId: string };
type Rows = FmCupRun['rows'];

const round2 = (v: number) => Math.round(v * 100) / 100;
function addLine(rows: Rows, who: Sheet, l: HltvStatLine): void {
  const at = rows[l.playerId] ?? [who.nick, who.clubId, 0, 0, 0, 0, 0, 0, 0, 0, 0] satisfies FmCupRow;
  const kills = l.kills ?? 0;
  rows[l.playerId] = [
    who.nick, who.clubId, at[2] + 1, round2(at[3] + l.rating), round2(at[4] + l.adr), round2(at[5] + l.kast), at[6] + l.clutches,
    at[7] + kills, at[8] + (l.assists ?? 0), at[9] + (l.deaths ?? 0), round2(at[10] + (kills * (l.hs ?? 0)) / 100),
  ];
}

const runOf = (state: FmCareerState, id: string) => state.cupRuns?.find((r) => r.id === id);
const putRun = (state: FmCareerState, run: FmCupRun): FmCareerState =>
  ({ ...state, cupRuns: [run, ...(state.cupRuns ?? []).filter((r) => r.id !== run.id)].slice(0, CUP_RUNS) });

/** Um mapa do clube entra na conta do campeonato. */
export function fileCupMap(state: FmCareerState, competitionId: string, opponentId: string, map: { mapId: MapId; lines?: HltvStatLine[] }): FmCareerState {
  if (!map.lines?.length) return state;
  const sheets = new Map(state.clubs.filter((c) => c.id === state.userClubId || c.id === opponentId)
    .flatMap((c) => c.players.map((p) => [p.id, { nick: p.nick, clubId: c.id }] as const)));
  const old = runOf(state, competitionId);
  const rows = { ...old?.rows };
  const best = { ...old?.best };
  for (const l of map.lines) {
    const who = sheets.get(l.playerId);
    if (!who) continue;
    addLine(rows, who, l);
    if (who.clubId !== state.userClubId || (best[l.playerId]?.rating ?? 0) >= l.rating) continue;
    best[l.playerId] = { mapId: map.mapId, opponentId, rating: round2(l.rating), ...(l.kills !== undefined && { kills: l.kills, deaths: l.deaths }) } satisfies FmCupBest;
  }
  // Save que atualizou no meio do evento: os jogos de antes não têm números para somar.
  const late = !old && state.matchHistory.some((m) => m.competitionId === competitionId);
  return putRun(state, { id: competitionId, season: state.season, rows, best, ...((old?.partial || late) && { partial: true }), ...(isSundayCup(state) && { side: true }) });
}

interface RivalMap { mapId: MapId; score: [number, number]; lines: HltvStatLine[] }
type Pair = { id: string; slots: FmNode['slots']; won: [number, number]; /** O placar, quando é um mapa só. */ score?: [number, number] };

/** Um jogo entre rivais, mapa a mapa. Só depende da semana e do jogo: quem perguntar duas vezes lê o mesmo. */
function rivalMaps(state: FmCareerState, { id, slots, won, score }: Pair, played?: HltvStatLine[]): RivalMap[] {
  const rng = worldRng(state, `numeros-${id}`);
  const fives = slots.map((slot) => startersOf(state.clubs.find((c) => c.id === slot)!));
  const ours = new Set(fives[0].map((p) => p.id));
  // Quem fecha a série vence o último mapa; os do outro lado caem em qualquer um antes dele.
  const first = won[0] > won[1];
  const order = Array.from({ length: won[0] + won[1] - 1 }, (_, i) => (i < Math.min(...won) ? !first : first));
  for (let i = order.length - 1; i > 0; i--) {
    const k = Math.floor(rng() * (i + 1));
    [order[i], order[k]] = [order[k], order[i]];
  }
  const pool = ACTIVE_DUTY_MAPS.map((m) => m.id);
  return [...order, first].map((mine) => {
    const [mapId] = pool.splice(Math.floor(rng() * pool.length), 1);
    const lost = 4 + Math.floor(rng() * 8);
    const at = score ?? (mine ? [13, lost] : [lost, 13]);
    const lines = played ?? [...simulateStatLines(fives[0], mine, rng), ...simulateStatLines(fives[1], !mine, rng)];
    return { mapId, score: at, lines: withKills(lines, (l) => ours.has(l.playerId), at[0] + at[1], rng) };
  });
}
const pairOf = ({ node }: Pick<WeekResult, 'node'>): Pair => {
  const series = (node.bestOf ?? 1) > 1 && !!node.score;
  return { id: node.id, slots: node.slots, won: series ? node.score! : node.winnerId === node.slots[0] ? [1, 0] : [0, 1], ...(!series && node.score && { score: node.score }) };
};
const boardFrom = (state: FmCareerState, pair: Pair, played?: HltvStatLine[]): HltvBoard => {
  const nicks = new Map(state.clubs.filter((c) => pair.slots.includes(c.id)).flatMap((c) => c.players.map((p) => [p.id, { nick: p.nick, first: c.id === pair.slots[0] }] as const)));
  return {
    id: pair.id,
    maps: rivalMaps(state, pair, played).map(({ lines, ...map }) => ({ ...map, lines: lines.map((l) => reportLine({ ...l, nick: nicks.get(l.playerId)!.nick }, nicks.get(l.playerId)!.first)) })),
  };
};

/** Os números de um jogo entre rivais, todos os mapas. */
export const nodeLines = (state: FmCareerState, game: Pick<WeekResult, 'node'>): HltvStatLine[] => rivalMaps(state, pairOf(game)).flatMap((m) => m.lines);
/** O placar dele, para guardar. */
export const nodeBoard = (state: FmCareerState, game: Pick<WeekResult, 'node'>): HltvBoard => boardFrom(state, pairOf(game));
/** O de um jogo fora de chave, que já tem placar e números. */
export const looseBoard = (state: FmCareerState, id: string, slots: [string, string], score: [number, number], lines: HltvStatLine[]): HltvBoard =>
  boardFrom(state, { id, slots, won: score[0] > score[1] ? [1, 0] : [0, 1], score }, lines);
/** O placar de um jogo entre rivais: o guardado ou, na semana que ainda corre, o que vai ser guardado. */
export function boardOf(state: FmCareerState, id: string): HltvBoard | null {
  const kept = state.hltv.boards?.find((b) => b.id === id);
  const game = kept ? undefined : weekResults(state).find(({ node }) => node.id === id && !isOurGame(state, node));
  return kept ?? (game ? nodeBoard(state, game) : null);
}

/** Depois de dois eventos, ficam o clube inteiro e os primeiros do ranking: o save não cresce com o que ninguém relê. */
function slim(run: FmCupRun, userClubId: string): FmCupRun {
  if (run.slim) return run;
  const top = new Set((['rating', 'kills', 'adr', 'clutches'] as const).flatMap((by) => leadersOf(run, by).slice(0, KEPT_LEADERS)).map((l) => l.playerId));
  const mvp = run.mvpId;
  return { ...run, slim: true, rows: Object.fromEntries(Object.entries(run.rows).filter(([id, r]) => r[1] === userClubId || top.has(id) || id === mvp)) };
}

/** Os jogos dos outros na semana entram na conta. Com o campeão conhecido, a conta fecha e o balanço espera por quem joga. */
export function fileCupWeek(state: FmCareerState, only?: string): FmCareerState {
  const groups = new Map<string, WeekResult[]>();
  for (const x of weekResults(state)) if (!only || x.edition.id === only) groups.set(x.edition.id, [...(groups.get(x.edition.id) ?? []), x]);
  let next = state;
  for (const [id, games] of groups) {
    const run = runOf(next, id);
    // Sem jogo do clube não há balanço; fechada, a conta não muda mais.
    if (!run || run.done) continue;
    const rows = { ...run.rows };
    for (const game of games) {
      if (isOurGame(state, game.node)) continue;
      const sheets = new Map(state.clubs.filter((c) => game.node.slots.includes(c.id)).flatMap((c) => c.players.map((p) => [p.id, { nick: p.nick, clubId: c.id }] as const)));
      for (const l of nodeLines(state, game)) addLine(rows, sheets.get(l.playerId)!, l);
    }
    const { edition } = games[0];
    const filed: FmCupRun = { ...run, rows };
    if (edition.phase !== 'CLOSED') {
      next = putRun(next, filed);
      continue;
    }
    const mvp = mvpOf(edition, filed);
    next = putRun(next, { ...filed, done: true, ...(mvp && { mvpId: mvp.playerId }) });
    next = { ...next, cupRuns: next.cupRuns!.map((r, i) => (i < WHOLE_RUNS || !r.done ? r : slim(r, state.userClubId))) };
  }
  return next;
}

// ─── Leitura ─────────────────────────────────────────────────────────────────

export interface CupLine {
  playerId: string;
  nick: string;
  clubId: string;
  maps: number;
  rating: number;
  adr: number;
  kast: number;
  clutches: number;
  kills: number;
  assists: number;
  deaths: number;
  hs: number;
}
export type CupStat = 'rating' | 'kills' | 'adr' | 'clutches';

export const cupLine = (playerId: string, [nick, clubId, maps, rating, adr, kast, clutches, kills, assists, deaths, heads]: FmCupRow): CupLine => ({
  playerId, nick, clubId, maps, rating: rating / maps, adr: adr / maps, kast: kast / maps, clutches, kills, assists, deaths, hs: kills ? Math.round((heads / kills) * 100) : 0,
});

/** Do primeiro ao último. Média só vale para quem jogou pelo menos um terço dos mapas de quem jogou mais. */
export function leadersOf(run: Pick<FmCupRun, 'rows'>, by: CupStat): CupLine[] {
  const all = Object.entries(run.rows).map(([id, row]) => cupLine(id, row));
  const least = Math.max(...all.map((l) => l.maps), 0) / 3;
  return all.filter((l) => by === 'kills' || by === 'clutches' || l.maps >= least).sort((a, b) => b[by] - a[by] || b.rating - a.rating || (a.playerId < b.playerId ? -1 : 1));
}

/** O campeão leva vantagem: para o prêmio sair do time da taça, o vice precisa ter jogado bem mais. */
const CHAMPION_EDGE = 0.08;
function mvpOf(edition: FmCompetition, run: FmCupRun): CupLine | null {
  const champion = championOf(edition);
  const finalists = [champion, finalOf(edition) && loserOf(finalOf(edition)!)];
  const score = (l: CupLine) => l.rating + (l.clubId === champion ? CHAMPION_EDGE : 0);
  return leadersOf(run, 'rating').filter((l) => finalists.includes(l.clubId)).sort((a, b) => score(b) - score(a))[0] ?? null;
}

export const cupRunOf = (state: FmCareerState, id: string): FmCupRun | null => runOf(state, id) ?? null;
/** O balanço do último campeonato, enquanto ninguém o abriu. Os anteriores não fazem fila: ficam na página de cada torneio. A copa de domingo nunca abre sozinha nem passa na frente do evento da semana. */
export function cupWaits(state: FmCareerState): string | null {
  const last = state.liveMatch ? undefined : state.cupRuns?.find((r) => r.done && !r.side);
  return last && !last.seen ? last.id : null;
}
/** Quem leu (ou pulou) não recebe de novo: ele fica na página do torneio. */
export const seeCup = (state: FmCareerState, id: string): FmCareerState =>
  (runOf(state, id)?.seen !== undefined || !runOf(state, id) ? state : { ...state, cupRuns: state.cupRuns!.map((r) => (r.id === id ? { ...r, seen: true } : r)) });
