// Portal HLTV do save: manchetes, ranking, líderes, entrevistas e cobertura. Tudo sai do que aconteceu na carreira.
// Serve à carreira de técnico e à solo: recebe a história da partida, nunca o save inteiro.
import { makeRng, pick } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import type { RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import type { Tournament, VenueThemeId } from '../../data/tournaments.ts';
import { getCalendarWeek, SEASON_WEEKS, VENUE_THEMES } from '../../data/tournaments.ts';
import type { FormResult, LiveMatchState, MapId, PlayerStats, RoundResult } from '../../types.ts';
import { ATTR, clamp, decimalText, hashSeed, mapDisplayName } from '../career.ts';

// ─── Contrato ────────────────────────────────────────────────────────────────

export type HltvArticleKind =
  | 'VIRADA' | 'COLAPSO' | 'CLUTCH' | 'ACE' | 'MVP' | 'ZEBRA' | 'ATROPELO' | 'RESULTADO' | 'TITULO' | 'RANKING'
  | 'CIRCUITO' | 'MERCADO' | 'ENTREVISTA' | 'META' | 'EDITORIAL';

export interface HltvComment {
  user: string;
  text: string;
}

/** O fato da notícia em número, para a tela desenhar em cima do título. */
export type HltvFact =
  /** ranks: as posições no dia, quando a surpresa é a notícia. trophy: valeu taça. */
  | { kind: 'PLACAR'; clubIds: [string, string]; score: [number, number]; ranks: [number, number] | null; trophy?: true }
  /** from null: estava sem clube. priceK 0: sem taxa. */
  | { kind: 'NEGOCIO'; playerId: string; from: string | null; to: string; priceK: number; rumor?: true }
  | { kind: 'POSICAO'; clubId: string; from: number; to: number }
  /** Do jogo mais novo ao mais antigo. */
  | { kind: 'SEQUENCIA'; clubId: string; form: FormResult[] }
  | { kind: 'PATCH'; version: string }
  /** O campeonato é a notícia: vale a arena dele. */
  | { kind: 'EVENTO'; venue: VenueThemeId };

export interface HltvArticle {
  id: string;
  season: number;
  week: number;
  /** Dia da semana, contando de 0. Matéria antiga não tem. */
  day?: number;
  kind: HltvArticleKind;
  headline: string;
  lead: string;
  paragraphs: string[];
  byline: string;
  /** 3 = capa, 1 = nota. */
  weight: 1 | 2 | 3;
  clubIds: string[];
  matchId?: string;
  /** Saiu com a semana já fechada: chega ao leitor na edição seguinte. */
  late?: true;
  comments: HltvComment[];
  fact?: HltvFact;
  /** De quem é a foto. */
  star?: { nick: string; clubId: string | null };
}

/** [jogador, nick, é do usuário, abates, assistências, mortes, adr, kast, rating] */
export type HltvReportLine = [string, string, 0 | 1, number, number, number, number, number, number];
/** A tabela de uma partida do usuário, para a página dela. */
export interface HltvReport {
  matchId: string;
  mvpId: string;
  /** Vencedor de cada round, em partida de um mapa. A série guarda os seus no histórico. */
  rounds?: string;
  lines: HltvReportLine[];
}

export type HltvInterviewTopic =
  | 'APRESENTACAO' | 'ESTREIA' | 'VIRADA' | 'COLAPSO' | 'CLUTCH' | 'ZEBRA' | 'MAJOR' | 'VITORIA' | 'DERROTA';

export interface HltvEffects {
  morale: number;
  /** Apoio da torcida. */
  fans: number;
  /** Diretoria na carreira de técnico, confiança do coach na solo. */
  board: number;
}

export interface HltvInterviewOption {
  id: string;
  /** A resposta, como vai para a matéria. */
  quote: string;
  effects: HltvEffects;
  /** Manchete que a resposta rende. */
  headline: string;
}

export interface HltvInterview {
  id: string;
  season: number;
  week: number;
  topic: HltvInterviewTopic;
  outlet: string;
  reporter: string;
  question: string;
  options: HltvInterviewOption[];
  status: 'ABERTA' | 'RESPONDIDA' | 'EXPIRADA';
  answeredId: string | null;
  /** Última semana absoluta em que dá para responder. */
  expiresAbsWeek: number;
}

/** Soma da temporada: [mapas, rating, adr, kast, impact, clutches]. Tupla porque são centenas no save. */
export type HltvStatTally = [number, number, number, number, number, number];

export interface HltvResult {
  aId: string;
  bId: string;
  scoreA: number;
  scoreB: number;
  eventName: string;
  /** Jogo do usuário: já tem matéria própria. */
  mine?: true;
}

export interface HltvPortal {
  /** Mais recente primeiro. */
  articles: HltvArticle[];
  /** Mais recente primeiro. */
  interviews: HltvInterview[];
  /** 0..100. */
  fanSupport: number;
  /** Ranking na virada anterior, base das setas. */
  previousRanks: Record<string, number>;
  /** Ranking no começo desta semana. */
  weekRanks: Record<string, number>;
  /** Números da temporada por jogador. */
  tallies: Record<string, HltvStatTally>;
  /** Resultados da última rodada, do circuito e do usuário. */
  lastResults: HltvResult[];
  /** Última semana absoluta fechada: notícia com a data dela já não alcança a edição. */
  closedWeek?: number;
  /** Mais recente primeiro. Só as últimas: cada tabela pesa perto de 1 KB no save. */
  reports?: HltvReport[];
  nextId: number;
}

const ARTICLE_LIMIT = 60;
const REPORT_LIMIT = 12;
const INTERVIEW_LIMIT = 12;
const INTERVIEW_WEEKS = 2;

const BYLINES = ['Redação HLTV', 'Lia Sandoval', 'Tomás Brandt', 'Ivo Marchetti', 'Nora Kessler'];
const OUTLETS = ['HLTV', 'Dust2 Brasil', 'Mesa-redonda do CS', 'Rádio Clutch'];

type When = { season: number; week: number; /** Dia da semana, quando a carreira tem um. */ day?: number };
/** others: outras manchetes para a mesma notícia, usadas quando a primeira já está na lista. */
type Draft = Pick<HltvArticle, 'kind' | 'headline' | 'lead' | 'paragraphs' | 'weight' | 'clubIds' | 'matchId' | 'fact' | 'star'> & { others?: string[] };

const CROWD = ['xerife_do_mid', 'pixel_perdido', 'eco_eterna', 'smoke_torta', 'nvg_enjoyer', 'tr_de_natal', 'banana_king', 'coach_de_sofa'];
const COMMENTS: Record<'BOM' | 'RUIM' | 'NEUTRO', string[]> = {
  BOM: ['Eu avisei na página 1.', 'Agora vai. Ou não. Mas agora vai.', 'Assisti com o volume no talo, vizinho reclamou.', 'Salvem este tópico para o Major.', 'Time mais divertido do circuito.'],
  RUIM: ['Troquem o servidor, o mapa e o esporte.', 'Dói, mas a semana que vem tem mais.', 'Fui otimista e olha no que deu.', 'Faltou smoke, sobrou coragem.', 'Dormi no 3–9 e acordei no mesmo placar.'],
  NEUTRO: ['O ranking não mente. Às vezes cochila.', 'Alguém tem o link da demo?', 'Interessante. Discordo de tudo.', 'Página 1.', 'Isso muda o chaveamento inteiro.'],
};

const absOf = ({ season, week }: When) => (season - 1) * SEASON_WEEKS + week;
/** Semana em que a matéria chega ao leitor. */
export const editionOf = (a: HltvArticle) => absOf(a) + Number(!!a.late);

/** O público só comenta o que mexe com ele: o jogo do time da pessoa e a contratação grande. */
export const hasCrowd = (a: Pick<HltvArticle, 'matchId' | 'kind' | 'weight' | 'clubIds'>, clubId: string | null): boolean =>
  !!a.matchId || (a.kind === 'MERCADO' && a.weight >= 2) || (a.weight === 3 && !!clubId && a.clubIds.includes(clubId));

/** Manchete que a lista ainda não tem: outra versão, depois "De novo", e no fim o número da semana. */
const freshHeadline = (articles: HltvArticle[], options: string[], week: number): string =>
  [...options, ...options.map((h) => `De novo: ${h}`)].find((h) => articles.every((a) => a.headline !== h)) ?? `Semana ${week}: ${options[0]}`;

export function publishArticle(portal: HltvPortal, when: When, { others = [], ...draft }: Draft, mood: keyof typeof COMMENTS = 'NEUTRO'): HltvPortal {
  const id = `hltv-${portal.nextId}`;
  const rng = makeRng(hashSeed(`${id}-${draft.headline}`));
  const first = Math.floor(rng() * CROWD.length);
  const line = Math.floor(rng() * COMMENTS[mood].length);
  const article: HltvArticle = {
    id, season: when.season, week: when.week, ...(when.day !== undefined && { day: when.day }), ...draft, ...(portal.closedWeek === absOf(when) && { late: true as const }), headline: freshHeadline(portal.articles, [draft.headline, ...others], when.week), byline: pick(rng, BYLINES),
    comments: [0, 1].map((i) => ({
      user: CROWD[(first + i * 3) % CROWD.length], text: COMMENTS[mood][(line + i) % COMMENTS[mood].length],
    })),
  };
  const articles = [article, ...portal.articles];
  // Save antigo pode trazer manchete repetida: fica a mais nova.
  const unique = articles.filter((a, i) => articles.findIndex((b) => b.headline === a.headline) === i);
  return { ...portal, nextId: portal.nextId + 1, articles: unique.slice(0, ARTICLE_LIMIT) };
}

export const keepReport = (portal: HltvPortal, report: HltvReport): HltvPortal =>
  ({ ...portal, reports: [report, ...(portal.reports ?? []).filter((r) => r.matchId !== report.matchId)].slice(0, REPORT_LIMIT) });

/** O que saiu na edição da semana. Cada matéria pertence a uma edição só: lista feita com isto não repete a semana anterior. */
export const weekArticles = (articles: HltvArticle[], absWeek: number) => articles.filter((a) => editionOf(a) === absWeek);

/**
 * Capa do portal: a maior notícia da edição da semana, então duas semanas seguidas nunca têm a mesma. A partida do usuário
 * (só ela tem matchId) ganha de notícia do mesmo tamanho, e o patch perde: capa é de gente. Sem edição nova (save antigo, categoria parada), vale a mais
 * forte da lista, com um ponto a menos por semana que passou.
 */
export function pickCover(articles: HltvArticle[], absWeek: number): HltvArticle | null {
  const pull = (a: HltvArticle) => a.weight - (absWeek - editionOf(a)) + (a.matchId ? 1.5 : a.kind === 'META' ? -1.5 : 0);
  const edition = weekArticles(articles, absWeek);
  return (edition.length ? edition : articles).reduce<HltvArticle | null>((best, a) => (!best || pull(a) > pull(best) ? a : best), null);
}

// ─── Ranking mundial ─────────────────────────────────────────────────────────

/** Pontos dentro de frase: 2064 → "2.064". A tradução troca o separador. */
const pointsText = (points: number) => points.toLocaleString('pt-BR');

type RankedClub = Pick<RealClub, 'id' | 'vrsRank' | 'vrsPoints'>;

export interface HltvRankingRow {
  rank: number;
  previousRank: number;
  /** Positivo = subiu. */
  move: number;
  trend: 'UP' | 'DOWN' | 'SAME';
  clubId: string;
  name: string;
  tag: string;
  region: RegionId;
  points: number;
  form: FormResult[];
  isUser: boolean;
}

export const ranksOf = (clubs: RankedClub[]): Record<string, number> => Object.fromEntries(clubs.map((c) => [c.id, c.vrsRank]));

/** Ranking de antes da forma recente: dá setas verdadeiras já na primeira semana. */
function ranksBeforeForm(clubs: (RankedClub & { form: FormResult[] })[]): Record<string, number> {
  const before = (c: { vrsPoints: number; form: FormResult[] }) => c.vrsPoints - c.form.reduce((s, r) => s + (r === 'V' ? 14 : -14), 0);
  return Object.fromEntries([...clubs].sort((a, b) => before(b) - before(a) || a.vrsRank - b.vrsRank).map((c, i) => [c.id, i + 1]));
}

/** Todos os clubes do mundo, com setas em relação à semana passada. */
export function buildWorldRanking(portal: HltvPortal, clubs: RealClub[], userClubId: string | null): HltvRankingRow[] {
  return [...clubs].sort((a, b) => a.vrsRank - b.vrsRank).map((c) => {
    const previousRank = portal.previousRanks[c.id] ?? c.vrsRank;
    const move = previousRank - c.vrsRank;
    return {
      rank: c.vrsRank, previousRank, move, trend: move > 0 ? 'UP' : move < 0 ? 'DOWN' : 'SAME',
      clubId: c.id, name: c.name, tag: c.tag, region: c.region, points: c.vrsPoints, form: c.form, isUser: c.id === userClubId,
    };
  });
}

const RANK_LINES = [1, 3, 5, 10, 15, 20, 30];
const moved = (r: HltvRankingRow): HltvFact => ({ kind: 'POSICAO', clubId: r.clubId, from: r.previousRank, to: r.rank });

/** Vira a semana do ranking e publica o que mudou de verdade. */
export function rollRankingWeek(portal: HltvPortal, when: When, clubs: RealClub[], userClubId: string | null): HltvPortal {
  let next: HltvPortal = { ...portal, previousRanks: portal.weekRanks, weekRanks: ranksOf(clubs) };
  const rows = buildWorldRanking(next, clubs, userClubId);
  const [leader] = rows;
  if (leader && leader.move > 0) {
    const old = rows.find((r) => r.previousRank === 1 && r !== leader);
    next = publishArticle(next, when, {
      kind: 'RANKING', weight: 3, clubIds: [leader.clubId], fact: moved(leader), headline: `${leader.name} assume o topo do mundo`,
      others: old && [`${leader.name} passa ${old.name} e vira o número 1`],
      lead: `A equipe chega a ${pointsText(leader.points)} pontos de VRS e abre a semana ${when.week} na liderança.`,
      paragraphs: [`Era a número ${leader.previousRank} na atualização anterior.`],
    }, leader.isUser ? 'BOM' : 'NEUTRO');
  }
  const mine = rows.find((r) => r.isUser);
  const crossed = mine && RANK_LINES.find((line) => line > 1 && mine.previousRank > line && mine.rank <= line);
  if (mine && crossed) {
    next = publishArticle(next, when, {
      kind: 'RANKING', weight: crossed <= 15 ? 3 : 2, clubIds: [mine.clubId], fact: moved(mine), headline: `${mine.name} entra no top ${crossed}`,
      lead: `Salto de ${mine.move} ${mine.move === 1 ? 'posição' : 'posições'}: do #${mine.previousRank} para o #${mine.rank}.`,
      paragraphs: [`São ${pointsText(mine.points)} pontos de VRS. O próximo degrau costuma ser o mais caro.`],
    }, 'BOM');
  } else if (mine && mine.move <= -3) {
    next = publishArticle(next, when, {
      kind: 'RANKING', weight: 2, clubIds: [mine.clubId], fact: moved(mine), headline: `${mine.name} perde ${-mine.move} posições no ranking`,
      lead: `Queda do #${mine.previousRank} para o #${mine.rank} em uma semana.`, paragraphs: ['O convite dos próximos campeonatos sai dessa lista.'],
    }, 'RUIM');
  }
  const climber = [...rows].filter((r) => !r.isUser).sort((a, b) => b.move - a.move || a.rank - b.rank)[0];
  if (climber && climber.move >= 3 && climber !== leader) {
    next = publishArticle(next, when, {
      kind: 'RANKING', weight: 1, clubIds: [climber.clubId], fact: moved(climber), headline: `${climber.name} é quem mais sobe na semana`,
      others: [`${climber.name} sobe ${climber.move} posições e já é #${climber.rank}`],
      lead: `Do #${climber.previousRank} para o #${climber.rank}.`, paragraphs: [],
    });
  }
  // Semana parada: a agenda abre a edição, ou a capa seria a da semana passada.
  if (leader && !weekArticles(next.articles, absOf(when)).length) {
    const { tournaments: [main] } = getCalendarWeek(when.week);
    next = publishArticle(next, when, {
      kind: 'EDITORIAL', weight: 1, clubIds: [leader.clubId], ...(main.kind !== 'PAUSA' && { fact: { kind: 'EVENTO' as const, venue: main.venue } }),
      headline: main.kind === 'PAUSA' ? `Semana ${when.week} sem campeonato: os times descansam` : `Em cartaz na semana ${when.week}: ${main.name}`,
      lead: `${leader.name} segue na ponta do ranking mundial.`, paragraphs: [],
    });
  }
  return next;
}

// ─── Líderes de estatísticas ─────────────────────────────────────────────────

export type HltvMetric = 'RATING' | 'ADR' | 'KAST' | 'IMPACT' | 'CLUTCHES';

/** O que o TAB mostra. */
export interface KillLine {
  kills: number;
  assists: number;
  deaths: number;
  /** % de tiro na cabeça. */
  hs: number;
}

/** Relatório de save antigo não tem a parte do TAB: quem mostra passa por withKills. */
export interface HltvStatLine extends PlayerStats, Partial<KillLine> {
  playerId: string;
  clutches: number;
}

export interface HltvStatLeader {
  rank: number;
  playerId: string;
  nick: string;
  clubId: string | null;
  clubName: string;
  nationality: string;
  maps: number;
  value: number;
  isUserClub: boolean;
}

export interface HltvLeaderboard {
  metric: HltvMetric;
  /** Antes de haver mapas suficientes valem os números da carreira, projetados. */
  basis: 'TEMPORADA' | 'CARREIRA';
  leaders: HltvStatLeader[];
}

/** Chance de um clutch vencido por mapa, pelo atributo. */
const clutchRate = (p: Pick<RealPlayer, 'attributes'>) => clamp((p.attributes[ATTR.CLUTCH] - 55) / 110, 0.03, 0.45);

/** Números de uma partida que ninguém assistiu em 3D: a média do jogador, o resultado e a noite de cada um. */
export function simulateStatLines(players: Pick<RealPlayer, 'id' | 'stats' | 'attributes'>[], won: boolean, rng: Rng): HltvStatLine[] {
  return players.map((p) => {
    const rating = clamp(p.stats.rating + (won ? 0.07 : -0.07) + (rng() + rng() - 1) * 0.22, 0.4, 2.2);
    const factor = rating / Math.max(0.5, p.stats.rating);
    return {
      playerId: p.id, rating, adr: p.stats.adr * factor, kast: clamp(p.stats.kast + (rating - p.stats.rating) * 24, 40, 95),
      impact: p.stats.impact * factor, clutches: Number(rng() < clutchRate(p) * (won ? 1.3 : 0.7)),
    };
  });
}

export function tallyStatLines(portal: HltvPortal, lines: HltvStatLine[]): HltvPortal {
  if (!lines.length) return portal;
  const round = (v: number) => Math.round(v * 100) / 100;
  const tallies = { ...portal.tallies };
  for (const l of lines) {
    const [maps, rating, adr, kast, impact, clutches] = tallies[l.playerId] ?? [0, 0, 0, 0, 0, 0];
    tallies[l.playerId] = [
      maps + 1, round(rating + l.rating), round(adr + l.adr), round(kast + l.kast), round(impact + l.impact), clutches + l.clutches,
    ];
  }
  return { ...portal, tallies };
}

/** Rating médio na temporada, ou null sem mapas. */
export function seasonRatingOf(portal: HltvPortal, playerId: string): number | null {
  const t = portal.tallies[playerId];
  return t?.[0] ? Math.round((t[1] / t[0]) * 100) / 100 : null;
}

/** Quem não está em clubs, como o jogador da carreira solo. */
export type HltvExtraPlayer = Pick<RealPlayer, 'id' | 'nick' | 'nationality' | 'stats' | 'attributes'> & { clubId: string | null; clubName: string };

const METRIC_AT: Record<HltvMetric, 1 | 2 | 3 | 4 | 5> = { RATING: 1, ADR: 2, KAST: 3, IMPACT: 4, CLUTCHES: 5 };
/** Mapas da projeção de carreira para a contagem de clutches. */
const PROJECTED_MAPS = 26;

export function getStatLeaders(
  portal: HltvPortal, clubs: RealClub[], metric: HltvMetric, userClubId: string | null, limit = 10, extra: HltvExtraPlayer[] = [],
): HltvLeaderboard {
  const people = [
    ...clubs.flatMap((c) => c.players.filter((p) => p.isStarter).map((p) => ({ p, clubId: c.id as string | null, clubName: c.name }))),
    ...extra.map((p) => ({ p, clubId: p.clubId, clubName: p.clubName })),
  ];
  const mapsOf = (id: string) => portal.tallies[id]?.[0] ?? 0;
  // O corte é a mediana do circuito: pelo máximo, o clube do usuário, que joga todo mapa, tirava os outros 39 da lista.
  const played = people.map(({ p }) => mapsOf(p.id)).filter(Boolean).sort((a, b) => a - b);
  const minMaps = Math.max(3, played[Math.floor(played.length / 2)] ?? 0);
  const seasoned = people.filter(({ p }) => mapsOf(p.id) >= minMaps);
  const basis = seasoned.length >= limit ? 'TEMPORADA' : 'CARREIRA';
  const at = METRIC_AT[metric];
  const digits = metric === 'RATING' || metric === 'IMPACT' ? 2 : metric === 'CLUTCHES' ? 0 : 1;
  const valueOf = (p: (typeof people)[number]['p']) => {
    if (basis === 'TEMPORADA') return metric === 'CLUTCHES' ? portal.tallies[p.id][5] : portal.tallies[p.id][at] / mapsOf(p.id);
    if (metric === 'CLUTCHES') return clutchRate(p) * PROJECTED_MAPS;
    return p.stats[({ RATING: 'rating', ADR: 'adr', KAST: 'kast', IMPACT: 'impact' } as const)[metric]];
  };
  const leaders = (basis === 'TEMPORADA' ? seasoned : people)
    .map(({ p, clubId, clubName }) => ({ p, clubId, clubName, value: Math.round(valueOf(p) * 10 ** digits) / 10 ** digits }))
    .sort((a, b) => b.value - a.value || a.p.id.localeCompare(b.p.id)).slice(0, limit)
    .map(({ p, clubId, clubName, value }, i): HltvStatLeader => ({
      rank: i + 1, playerId: p.id, nick: p.nick, nationality: p.nationality, clubId, clubName, value, maps: mapsOf(p.id),
      isUserClub: !!clubId && clubId === userClubId,
    }));
  return { metric, basis, leaders };
}

// ─── História da partida ─────────────────────────────────────────────────────

export interface MatchStory {
  matchId: string;
  season: number;
  week: number;
  tournamentName: string;
  mapId: MapId;
  lan: boolean;
  major: boolean;
  /** A vitória valeu taça. */
  trophy: boolean;
  user: { clubId: string | null; name: string; rank: number };
  opponent: { clubId: string | null; name: string; rank: number };
  /** Série de mais de um mapa: o placar é em mapas. */
  bestOf?: number;
  scoreUser: number;
  scoreOpponent: number;
  /** 0..100: quanto do mundo apostou no usuário. */
  crowdPct: number;
  /** Só existe em partida jogada ao vivo. Sem ele, nada de inventar virada. */
  roundLog?: RoundResult[];
  mvp?: { nick: string; rating: number; mine: boolean };
  clutch?: { nick: string; against: number; mine: boolean };
  ace?: { nick: string; mine: boolean };
  /** O melhor de quem venceu: é dele a foto. */
  star?: { nick: string; clubId: string | null };
}

export interface MatchDrama {
  won: boolean;
  /** Maior desvantagem, em rounds, de quem venceu de virada. 0 = não houve. */
  comebackFrom: number;
  /** Maior vantagem desperdiçada na derrota. */
  collapseFrom: number;
  upset: 'AZARAO' | 'FAVORITO_CAIU' | null;
  stomp: boolean;
  close: boolean;
}

export const UPSET_PCT = 35;
const COMEBACK_ROUNDS = 4;

export function readMatchDrama(story: MatchStory): MatchDrama {
  const won = story.scoreUser > story.scoreOpponent;
  let diff = 0;
  let low = 0;
  let high = 0;
  for (const r of story.roundLog ?? []) {
    diff += r.winner === 'USER' ? 1 : -1;
    low = Math.min(low, diff);
    high = Math.max(high, diff);
  }
  const margin = Math.abs(story.scoreUser - story.scoreOpponent);
  return {
    won, comebackFrom: won && -low >= COMEBACK_ROUNDS ? -low : 0, collapseFrom: !won && high >= COMEBACK_ROUNDS ? high : 0,
    upset: won && story.crowdPct <= UPSET_PCT ? 'AZARAO' : !won && story.crowdPct >= 100 - UPSET_PCT ? 'FAVORITO_CAIU' : null,
    stomp: story.bestOf ? margin > 1 : margin >= 8, close: story.bestOf ? margin === 1 : margin <= 2,
  };
}

/** Partida que merece entrevista própria no portal. */
export const isNotableMatch = (story: MatchStory): boolean => {
  const d = readMatchDrama(story);
  return !!(d.comebackFrom || d.collapseFrom || d.upset || story.trophy || story.major || (story.clutch?.mine && story.clutch.against >= 3));
};

/** "pelo Major", "pela Liga", "na IEM": circuito, campeonato e classificatório são masculinos; liga, copa e a marca do organizador, femininas. */
const MASCULINE_EVENT = /^(Major|CCT|CBCS|Circuito|Open Qualifier|Closed Qualifier|Thunderpick)/;
const theEvent = (before: 'pel' | 'n', name: string) => `${before}${MASCULINE_EVENT.test(name) ? 'o' : 'a'} ${name}`;

function mainArticle(s: MatchStory, d: MatchDrama, rng: Rng): Draft {
  const score = `${Math.max(s.scoreUser, s.scoreOpponent)}–${Math.min(s.scoreUser, s.scoreOpponent)}`;
  const [winner, loser] = d.won ? [s.user, s.opponent] : [s.opponent, s.user];
  const map = mapDisplayName(s.mapId);
  const base = {
    clubIds: [s.user.clubId, s.opponent.clubId].filter((id): id is string => !!id), matchId: s.matchId, ...(s.star && { star: s.star }),
    ...(s.user.clubId && s.opponent.clubId && { fact: {
      kind: 'PLACAR', clubIds: [s.user.clubId, s.opponent.clubId], score: [s.scoreUser, s.scoreOpponent], ranks: d.upset ? [s.user.rank, s.opponent.rank] : null,
      ...(s.trophy && { trophy: true }),
    } satisfies HltvFact }),
  };
  const lead = `${winner.name} fez ${score} em ${loser.name}${s.bestOf ? '' : ` na ${map}`}, ${theEvent('pel', s.tournamentName)}.`;
  const context = [
    `${winner.name} é #${winner.rank} no VRS; ${loser.name}, #${loser.rank}.`,
    `Antes do jogo, ${s.crowdPct}% dos palpites estavam com ${s.user.name}.`,
    ...(s.mvp ? [`${s.mvp.nick} foi o melhor em campo, com rating ${decimalText(s.mvp.rating)}.`] : []),
  ];
  const write = (kind: HltvArticleKind, weight: Draft['weight'], headlines: string[], extra: string[] = []): Draft => {
    const headline = pick(rng, headlines);
    return { ...base, kind, weight, headline, others: headlines.filter((h) => h !== headline), lead, paragraphs: [...extra, ...context] };
  };

  if (s.trophy && d.won) return write('TITULO', 3, [`${s.user.name} é campeão: ${s.tournamentName}`, `A taça é de ${s.user.name}`], ['O nome vai para a base do troféu.']);
  if (d.comebackFrom) {
    return write('VIRADA', d.comebackFrom >= 6 || s.major ? 3 : 2,
      [`${s.user.name} volta dos mortos e vira na ${map}`, `De ${d.comebackFrom} rounds atrás: ${s.user.name} vira sobre ${s.opponent.name}`],
      [`O time chegou a estar ${d.comebackFrom} rounds atrás.`]);
  }
  if (d.upset === 'AZARAO') {
    return write('ZEBRA', s.major ? 3 : 2, [`ZEBRA: ${s.user.name} derruba ${s.opponent.name}`, `Quase ninguém apostou, e ${s.user.name} venceu`]);
  }
  if (d.collapseFrom) {
    return write('COLAPSO', 2, [`${s.user.name} deixa escapar vantagem de ${d.collapseFrom} rounds`, `${s.opponent.name} vira um jogo que era de ${s.user.name}`],
      [`A vantagem chegou a ${d.collapseFrom} rounds.`]);
  }
  if (d.upset === 'FAVORITO_CAIU') return write('ZEBRA', 2, [`${s.user.name} cai para ${s.opponent.name} e estraga os palpites`, `Favorito no chão: ${s.opponent.name} passa por ${s.user.name}`]);
  if (s.bestOf) {
    return write('RESULTADO', s.major ? 2 : 1, d.close ? [`${winner.name} sobrevive a ${loser.name} no detalhe`, `Série no último mapa: ${winner.name} passa por ${loser.name}`]
      : [`${winner.name} vence e segue ${theEvent('n', s.tournamentName)}`, `${winner.name} fecha em ${score} sem dar chance`]);
  }
  if (d.stomp) return write('ATROPELO', 2, [`${winner.name} atropela ${loser.name} na ${map}`, `${winner.name} fecha em ${score} sem dar chance`]);
  return write('RESULTADO', s.major ? 2 : 1, d.close
    ? [`${winner.name} sobrevive a ${loser.name} no detalhe`, `Dois rounds de distância: ${winner.name} leva a ${map}`]
    : [`${winner.name} supera ${loser.name} na ${map}`, `${winner.name} vence e segue ${theEvent('n', s.tournamentName)}`]);
}

/** Publica a partida: a matéria principal e, se houve, o lance e o MVP. */
export function publishMatch(portal: HltvPortal, story: MatchStory): HltvPortal {
  const drama = readMatchDrama(story);
  const rng = makeRng(hashSeed(`${story.matchId}-manchete`));
  const mood = drama.won ? 'BOM' : 'RUIM';
  let next = portal;
  const clubIds = [story.user.clubId].filter((id): id is string => !!id);
  if (story.mvp?.mine && story.mvp.rating >= 1.35) {
    next = publishArticle(next, story, {
      kind: 'MVP', weight: story.major ? 2 : 1, clubIds, matchId: story.matchId, star: { nick: story.mvp.nick, clubId: story.user.clubId }, headline: `${story.mvp.nick} joga em outra rotação: rating ${decimalText(story.mvp.rating)}`,
      lead: `O melhor em campo contra ${story.opponent.name} carregou o servidor na ${mapDisplayName(story.mapId)}.`, paragraphs: [],
    }, mood);
  }
  if (story.ace) {
    next = publishArticle(next, story, {
      kind: 'ACE', weight: story.ace.mine && story.major ? 3 : 2, clubIds, matchId: story.matchId, star: { nick: story.ace.nick, clubId: (story.ace.mine ? story.user : story.opponent).clubId }, headline: `ACE de ${story.ace.nick} incendeia a ${mapDisplayName(story.mapId)}`,
      lead: `Cinco abates em um round, ${theEvent('pel', story.tournamentName)}.`, paragraphs: [],
    }, story.ace.mine ? 'BOM' : 'RUIM');
  }
  if (story.clutch && story.clutch.against >= 2) {
    next = publishArticle(next, story, {
      kind: 'CLUTCH', weight: story.clutch.against >= 3 ? 2 : 1, clubIds, matchId: story.matchId, star: { nick: story.clutch.nick, clubId: (story.clutch.mine ? story.user : story.opponent).clubId }, headline: `${story.clutch.nick} fecha um 1v${story.clutch.against} que ninguém fecharia`,
      lead: `O lance saiu em ${story.user.name} contra ${story.opponent.name}.`, paragraphs: [],
    }, story.clutch.mine ? 'BOM' : 'RUIM');
  }
  return publishArticle(next, story, mainArticle(story, drama, rng), mood);
}

/** Maior zebra da rodada do circuito. */
export function publishCircuitRound(portal: HltvPortal, when: When, results: HltvResult[], clubs: RealClub[]): HltvPortal {
  const next = { ...portal, lastResults: results.slice(0, 24), closedWeek: absOf(when) };
  const club = (id: string) => clubs.find((c) => c.id === id);
  const [shock] = results.filter((r) => !r.mine).flatMap((r) => {
    const [w, l] = r.scoreA > r.scoreB ? [r.aId, r.bId] : [r.bId, r.aId];
    const [winner, loser] = [club(w), club(l)];
    // Ranking de antes da rodada: é dele que a zebra saiu.
    const gap = (portal.weekRanks[w] ?? 0) - (portal.weekRanks[l] ?? 0);
    return winner && loser && gap >= 3 ? [{ r, winner, loser, gap }] : [];
  }).sort((a, b) => b.gap - a.gap || a.winner.id.localeCompare(b.winner.id));
  if (!shock) return next;
  const { r, winner, loser } = shock;
  return publishArticle(next, when, {
    kind: 'CIRCUITO', weight: 1, clubIds: [winner.id, loser.id],
    fact: { kind: 'PLACAR', clubIds: [winner.id, loser.id], score: [Math.max(r.scoreA, r.scoreB), Math.min(r.scoreA, r.scoreB)], ranks: [portal.weekRanks[winner.id], portal.weekRanks[loser.id]] }, headline: `${winner.name} surpreende ${loser.name}`,
    others: [`Zebra no circuito: ${winner.name} passa por ${loser.name}`],
    lead: `${Math.max(r.scoreA, r.scoreB)}–${Math.min(r.scoreA, r.scoreB)} ${theEvent('pel', r.eventName)}.`, paragraphs: [],
  });
}

// ─── Entrevistas ─────────────────────────────────────────────────────────────

type OptionRow = [id: string, quote: string, morale: number, fans: number, board: number, headline: string];

const INTERVIEWS: Record<HltvInterviewTopic, { questions: string[]; options: OptionRow[] }> = {
  APRESENTACAO: {
    questions: ['Primeira entrevista pela {time}. O que muda a partir de hoje?', 'A torcida da {time} acordou curiosa. O que você diz a ela?'],
    options: [
      ['promessa', 'Vim para ganhar. Podem cobrar.', 2, 6, 2, '“Podem cobrar”: a promessa na {time}'],
      ['trabalho', 'Promessa não segura bomb. Trabalho segura.', 3, 1, 1, 'Pés no chão na {time}'],
      ['torcida', 'Encham o chat. A gente precisa de vocês.', 1, 8, -1, '{time} chama a torcida para jogar junto'],
    ],
  },
  // A mesma conversa quando quem responde é o jogador, e não o técnico de um clube.
  ESTREIA: {
    questions: ['Primeira entrevista da sua carreira. O que muda a partir de hoje?', 'Tem gente perguntando quem é {time}. O que você responde?'],
    options: [
      ['promessa', 'Vim para ganhar. Podem cobrar.', 2, 6, 2, '“Podem cobrar”: a promessa de {time}'],
      ['trabalho', 'Promessa não segura bomb. Trabalho segura.', 3, 1, 1, '{time} com os pés no chão'],
      ['torcida', 'Encham o chat. A gente precisa de vocês.', 1, 8, -1, '{time} chama a torcida para jogar junto'],
    ],
  },
  VIRADA: {
    questions: ['Estava perdido. O que foi dito na pausa contra {rival}?', 'Como se vira um jogo daqueles contra {rival}?'],
    options: [
      ['calma', 'Ninguém gritou. A gente só parou de correr.', 4, 2, 1, 'A calma que virou o jogo'],
      ['raca', 'Olhei no olho de cada um. Ninguém queria ir embora.', 3, 6, 0, '“Ninguém queria ir embora”'],
      ['erro', 'Virar é bonito. Não precisar virar é melhor.', -1, 0, 4, 'Vitória com puxão de orelha'],
    ],
  },
  COLAPSO: {
    questions: ['O jogo estava na mão. O que aconteceu contra {rival}?', 'Faltou perna ou cabeça para fechar contra {rival}?'],
    options: [
      ['assumo', 'Eu demorei a mexer. Essa é minha.', 4, 2, -3, '“Essa é minha”'],
      ['cabeca', 'Faltou cabeça, e isso se treina.', -3, 1, 3, 'Recado direto depois do tropeço'],
      ['futuro', 'Prefiro aprender hoje do que no Major.', 1, 0, 0, '{time} tenta virar a página'],
    ],
  },
  CLUTCH: {
    questions: ['Que clutch foi aquele contra {rival}?', 'Dá para treinar um lance como o de hoje?'],
    options: [
      ['heroi', 'Quem tem gelo assim decide campeonato.', 3, 6, 0, 'Nasce um herói na {time}'],
      ['grupo', 'O clutch começa nos quatro que caíram trocando.', 4, 2, 1, 'O clutch é dos cinco'],
      ['susto', 'Lindo. Mas não era para ter chegado ali.', -2, -1, 4, 'Nem o clutch salvou da bronca'],
    ],
  },
  ZEBRA: {
    questions: ['Quase ninguém apostava nesse resultado contra {rival}. Você apostava?', 'O mundo errou o palpite. O que ele não viu?'],
    options: [
      ['provocar', 'Guardem os palpites. A gente vai colar na parede.', 4, 8, -1, 'Palpites na parede'],
      ['respeito', 'Respeito por {rival}. Hoje foi o nosso dia.', 1, 3, 2, 'Respeito antes da festa'],
      ['estudo', 'A demo estava lá para quem quisesse ver.', 2, 1, 3, 'A lição de casa que ninguém fez'],
    ],
  },
  MAJOR: {
    questions: ['É Major. O que pesa mais: a camisa, a arena ou o sonho?', 'O que passa na cabeça depois de {placar} num Major?'],
    options: [
      ['sonho', 'Eu assistia a isso de madrugada. Agora é a gente ali.', 4, 7, 0, 'O sonho que era de madrugada'],
      ['servico', 'Ninguém comemora no meio do caminho.', 0, 0, 4, 'Sem festa antes da hora'],
      ['grupo', 'Quem está no palco hoje já venceu muita coisa.', 5, 2, -1, 'O grupo acima da taça'],
    ],
  },
  VITORIA: {
    questions: ['{placar} em cima de {rival}. Onde o jogo foi ganho?', 'Qual foi a chave contra {rival}?'],
    options: [
      ['preparo', 'Na terça, no servidor vazio.', 2, 1, 2, 'O jogo que se ganha na terça'],
      ['talento', 'Quando a mira encaixa, o quadro branco ajuda pouco.', 3, 4, -1, 'Mira quente na {time}'],
      ['humilde', 'Ganhamos um mapa. Só isso.', 0, -1, 3, '“Só um mapa”'],
    ],
  },
  DERROTA: {
    questions: ['{placar} para {rival}. O que a torcida pode esperar?', 'Dá para tirar algo bom da derrota para {rival}?'],
    options: [
      ['escudo', 'Se for para bater em alguém, batam em mim.', 5, 1, -2, '“Batam em mim”'],
      ['cobranca', 'Teve gente abaixo do que pode. Eles sabem.', -5, 2, 3, 'Cobrança em público'],
      ['paciencia', 'Processo não aparece no placar toda semana.', 1, -3, 0, 'A {time} pede paciência'],
    ],
  },
};

const fill = (text: string, words: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, key: string) => words[key] ?? '');

export interface InterviewContext extends When {
  absWeek: number;
  topic: HltvInterviewTopic;
  teamName: string;
  rivalName?: string;
  score?: string;
}

export function openInterview(portal: HltvPortal, ctx: InterviewContext): HltvPortal {
  const id = `int-${portal.nextId}`;
  const rng = makeRng(hashSeed(`${id}-${ctx.topic}-${ctx.teamName}`));
  const words = { time: ctx.teamName, rival: ctx.rivalName ?? 'o adversário', placar: ctx.score ?? 'um jogo assim' };
  const { questions, options } = INTERVIEWS[ctx.topic];
  const interview: HltvInterview = {
    id, season: ctx.season, week: ctx.week, topic: ctx.topic, outlet: pick(rng, OUTLETS), reporter: pick(rng, BYLINES.slice(1)),
    question: fill(pick(rng, questions), words),
    options: options.map(([optionId, quote, morale, fans, board, headline]) => ({
      id: optionId, quote: fill(quote, words), effects: { morale, fans, board }, headline: fill(headline, words),
    })),
    status: 'ABERTA', answeredId: null, expiresAbsWeek: ctx.absWeek + INTERVIEW_WEEKS,
  };
  return { ...portal, nextId: portal.nextId + 1, interviews: [interview, ...portal.interviews].slice(0, INTERVIEW_LIMIT) };
}

export function interviewTopicFor(story: MatchStory): HltvInterviewTopic {
  const d = readMatchDrama(story);
  if (story.major) return 'MAJOR';
  if (d.comebackFrom) return 'VIRADA';
  if (d.upset === 'AZARAO') return 'ZEBRA';
  if (d.collapseFrom) return 'COLAPSO';
  if (d.won && story.clutch?.mine) return 'CLUTCH';
  return d.won ? 'VITORIA' : 'DERROTA';
}

export const shiftFans = (portal: HltvPortal, delta: number): HltvPortal =>
  ({ ...portal, fanSupport: clamp(Math.round(portal.fanSupport + delta), 0, 100) });

/**
 * Responde uma vez. A torcida muda aqui; moral e diretoria voltam em effects para a carreira aplicar.
 * effects null = entrevista fechada ou resposta que não existe, e nada mudou.
 */
export function answerInterview(
  portal: HltvPortal, when: When, interviewId: string, optionId: string,
): { portal: HltvPortal; effects: HltvEffects | null } {
  const interview = portal.interviews.find((i) => i.id === interviewId);
  const option = interview?.options.find((o) => o.id === optionId);
  if (!interview || interview.status !== 'ABERTA' || !option) return { portal, effects: null };
  const answered: HltvPortal = {
    ...shiftFans(portal, option.effects.fans),
    interviews: portal.interviews.map((i) => (i.id === interviewId ? { ...i, status: 'RESPONDIDA', answeredId: optionId } : i)),
  };
  return {
    effects: option.effects,
    portal: publishArticle(answered, when, {
      kind: 'ENTREVISTA', weight: 1, clubIds: [], headline: option.headline,
      lead: `“${option.quote}”`, paragraphs: [`${interview.reporter}, para ${interview.outlet}: ${interview.question}`],
    }, option.effects.fans >= 3 ? 'BOM' : option.effects.fans < 0 ? 'RUIM' : 'NEUTRO'),
  };
}

export const expireInterviews = (portal: HltvPortal, absWeek: number): HltvPortal => ({
  ...portal, interviews: portal.interviews.map((i) => (i.status === 'ABERTA' && i.expiresAbsWeek < absWeek ? { ...i, status: 'EXPIRADA' } : i)),
});

// ─── Cobertura dos torneios ──────────────────────────────────────────────────

export interface HltvCoverageEvent {
  tournamentId: string;
  name: string;
  venueLabel: string;
  stageLabel: string;
  tier: number;
  prizePoolK: number;
  isMajor: boolean;
  /** O usuário joga aqui esta semana. */
  isUserEvent: boolean;
  /** Quem tem ranking e região para estar no evento, do melhor para o pior. */
  field: { clubId: string; name: string; rank: number; isUser: boolean }[];
}

export interface HltvCoverage {
  /** Major primeiro, depois o evento do usuário e os de maior nível. */
  events: HltvCoverageEvent[];
  userMatch: {
    status: 'EM_BREVE' | 'AO_VIVO' | 'ENCERRADA';
    tournamentName: string;
    opponentName: string;
    scoreUser: number;
    scoreOpponent: number;
    /** Mais recente primeiro. */
    feed: { clock: string; text: string }[];
  } | null;
  /** Resultados reais da última rodada. */
  results: (HltvResult & { aName: string; bName: string })[];
}

export interface CoverageInput {
  tournaments: Tournament[];
  clubs: RealClub[];
  userClubId: string | null;
  userTournament: { id: string; name: string } | null;
  opponentName: string | null;
  liveMatch: LiveMatchState | null;
  finished: { scoreUser: number; scoreOpponent: number; opponentName: string } | null;
}

export function isInField(t: Tournament, club: Pick<RealClub, 'vrsRank' | 'region'>): boolean {
  return (!t.regions.length || t.regions.includes(club.region)) && club.vrsRank <= t.maxVrsRank
    && (t.kind === 'MAJOR' || club.vrsRank >= t.minVrsRank);
}

export function buildCoverage(portal: HltvPortal, input: CoverageInput): HltvCoverage {
  const { clubs, userClubId, userTournament, liveMatch, finished } = input;
  const name = (id: string) => clubs.find((c) => c.id === id)?.name ?? id;
  const events = input.tournaments.filter((t) => t.kind !== 'PAUSA').map((t): HltvCoverageEvent => {
    const isUserEvent = userTournament?.id === t.id;
    const venue = VENUE_THEMES[t.venue];
    return {
      tournamentId: t.id, name: t.name, venueLabel: t.lan ? `${venue.arena}, ${venue.city}` : 'Online', tier: t.tier, prizePoolK: t.prizePoolK,
      stageLabel: t.majorStage === 'LEGENDS' ? 'Playoffs' : t.majorStage === 'CHALLENGERS' ? 'Fase suíça' : t.opensAt ? 'Playoffs' : 'Evento da semana',
      isMajor: t.kind === 'MAJOR', isUserEvent,
      field: clubs.filter((c) => (c.id === userClubId ? isUserEvent : isInField(t, c))).sort((a, b) => a.vrsRank - b.vrsRank)
        .slice(0, 16).map((c) => ({ clubId: c.id, name: c.name, rank: c.vrsRank, isUser: c.id === userClubId })),
    };
  }).sort((a, b) => Number(b.isMajor) - Number(a.isMajor) || Number(b.isUserEvent) - Number(a.isUserEvent) || a.tier - b.tier);
  const userSide = liveMatch?.userSide === 'TR';
  const userMatch: HltvCoverage['userMatch'] = liveMatch && !finished ? {
    status: liveMatch.finished ? 'ENCERRADA' : 'AO_VIVO', tournamentName: userTournament?.name ?? liveMatch.stageLabel, opponentName: liveMatch.opponent.name,
    scoreUser: userSide ? liveMatch.scoreTR : liveMatch.scoreCT, scoreOpponent: userSide ? liveMatch.scoreCT : liveMatch.scoreTR,
    feed: (liveMatch.liveComms ?? []).filter((c) => c.speaker === 'CASTER').slice(0, 8).map((c) => ({ clock: `R${c.round} • ${c.clock}`, text: c.text })),
  } : userTournament && (finished || input.opponentName) ? {
    status: finished ? 'ENCERRADA' : 'EM_BREVE', tournamentName: userTournament.name, opponentName: finished?.opponentName ?? input.opponentName!,
    scoreUser: finished?.scoreUser ?? 0, scoreOpponent: finished?.scoreOpponent ?? 0, feed: [],
  } : null;
  return { events, userMatch, results: portal.lastResults.map((r) => ({ ...r, aName: name(r.aId), bName: name(r.bId) })) };
}

// ─── Criação e temporada ─────────────────────────────────────────────────────

export interface CreatePortalInput extends When {
  absWeek: number;
  clubs: RealClub[];
  userClubId: string | null;
  /** Clube na carreira de técnico, nick na solo. */
  protagonist: string;
}

/** Portal que já nasce com capa, ranking com setas, líderes e uma entrevista para responder. */
export function createHltvPortal(input: CreatePortalInput): HltvPortal {
  const { clubs, userClubId, protagonist } = input;
  let portal: HltvPortal = {
    articles: [], interviews: [], fanSupport: 50, previousRanks: ranksBeforeForm(clubs), weekRanks: ranksOf(clubs), tallies: {}, lastResults: [], nextId: 1,
  };
  const rows = buildWorldRanking(portal, clubs, userClubId);
  const [first, second, third] = rows;
  const climber = [...rows].sort((a, b) => b.move - a.move || a.rank - b.rank)[0];
  const best = getStatLeaders(portal, clubs, 'RATING', userClubId, 3).leaders;
  portal = publishArticle(portal, input, {
    kind: 'RANKING', weight: 1, clubIds: [climber.clubId], headline: `Olho em ${climber.name}: a forma recente empurra o time`,
    lead: `#${climber.rank} no VRS, com ${pointsText(climber.points)} pontos.`, paragraphs: [],
  });
  portal = publishArticle(portal, input, {
    kind: 'EDITORIAL', weight: 2, clubIds: best.flatMap((b) => (b.clubId ? [b.clubId] : [])), headline: `${best[0].nick} abre a temporada como o homem a ser batido`,
    lead: `Rating ${decimalText(best[0].value)} pela ${best[0].clubName}. Logo atrás: ${best[1].nick} e ${best[2].nick}.`, paragraphs: [],
  });
  portal = publishArticle(portal, input, {
    kind: 'EDITORIAL', weight: 3, clubIds: [first, second, third].map((r) => r.clubId), headline: `Ranking mundial: ${first.name} na frente, ${second.name} na cola`,
    lead: `${third.name} fecha o pódio. Três Majors esperam quem chegar vivo ao fim do ano.`,
    paragraphs: [`E uma história para acompanhar de perto: ${protagonist}.`],
  });
  const speaksForClub = clubs.some((c) => c.id === userClubId && c.name === protagonist);
  return openInterview(portal, { ...input, topic: speaksForClub ? 'APRESENTACAO' : 'ESTREIA', teamName: protagonist });
}

/** Temporada nova: os números individuais recomeçam. */
export const resetSeasonTallies = (portal: HltvPortal): HltvPortal => ({ ...portal, tallies: {} });
