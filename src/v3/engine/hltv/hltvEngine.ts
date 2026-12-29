// Portal HLTV do save: manchetes, ranking, líderes, entrevistas e cobertura. Tudo sai do que aconteceu na carreira.
// Serve à carreira de técnico e à solo: recebe a história da partida, nunca o save inteiro.
import { makeRng, pick } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import type { BenchReason } from '../../data/marketNow.ts';
import type { RealClub, RealPlayer, RegionId } from '../../data/realTeams.ts';
import type { Tournament, VenueThemeId } from '../../data/tournaments.ts';
import { getCalendarWeek, SEASON_CALENDAR, SEASON_WEEKS, seriesOf, VENUE_THEMES } from '../../data/tournaments.ts';
import type { FormResult, LiveMatchState, MapId, PlayerStats, RoundResult } from '../../types.ts';
import { ATTR, clamp, formatMoneyK, hashSeed, mapDisplayName } from '../career.ts';
import { firstDayOf, MATCH_DAY } from '../career/diary.ts';
import { FORMATS } from '../career/formats.ts';
import { ROUNDS_TO_WIN } from '../overtime.ts';
import { angleOf, bodyOf, gapTo, leadOf, scoreText, standingText, theEvent, UPSET_GAP } from './newsroom.ts';
import type { MatchTable } from './newsroom.ts';
import { openingNews } from './opening.ts';
import type { OpeningWorld } from './opening.ts';
import { noteDown, rankShorts, shortsOf, smallClubs } from './shorts.ts';
import type { HltvShort } from './shorts.ts';
import { talkOf } from './talk.ts';
import { nextVersion, plainTitle, says } from './tale.ts';
import type { HltvTale, HltvTrust, TaleWords } from './tale.ts';

// ─── Contrato ────────────────────────────────────────────────────────────────

export type HltvArticleKind =
  | 'VIRADA' | 'COLAPSO' | 'CLUTCH' | 'ACE' | 'MVP' | 'ZEBRA' | 'ATROPELO' | 'RESULTADO' | 'TITULO' | 'RANKING'
  | 'CIRCUITO' | 'MERCADO' | 'ENTREVISTA' | 'META' | 'EDITORIAL' | 'CURTAS';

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
  /** Quem o clube deixou de lado, sem outro clube à vista. LIVRE: já está sem contrato. */
  | { kind: 'SAIDA'; playerIds: string[]; clubId: string; to: 'LIVRE' | BenchReason }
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
  /** O dia de verdade (AAAA-MM-DD) do que aconteceu antes de a carreira começar. Chega ao leitor na primeira edição. */
  date?: string;
  kind: HltvArticleKind;
  /** O fato, os nomes e os números: a tela monta o texto com eles. Quem lê passa por storyText. */
  tale?: HltvTale;
  /** Texto pronto, em matéria que não guarda o fato. A da partida guarda o fato no título e traz o corpo pronto. */
  headline?: string;
  lead?: string;
  paragraphs?: string[];
  /** Só no que pode mudar de ideia. Sem ela, é coisa que já aconteceu. */
  trust?: HltvTrust;
  byline: string;
  /** 3 = capa, 1 = nota. */
  weight: 1 | 2 | 3;
  clubIds: string[];
  matchId?: string;
  /** Saiu com a semana já fechada: chega ao leitor na edição seguinte. */
  late?: true;
  comments: HltvComment[];
  /** Quantos comentários ela junta ao todo. Matéria antiga não tem. */
  talk?: number;
  fact?: HltvFact;
  /** De quem é a foto. */
  star?: { nick: string; clubId: string | null };
  /** As notas de uma edição das curtas, da mais nova à mais velha. */
  shorts?: HltvShort[];
}

/** [jogador, nick, é do primeiro lado (na partida do usuário, o dele), abates, assistências, mortes, adr, kast, rating, % de tiro na cabeça] */
export type HltvReportLine = [string, string, 0 | 1, number, number, number, number, number, number, number?];
/** A tabela de uma partida do usuário, para a página dela. */
export interface HltvReport {
  matchId: string;
  mvpId: string;
  /** Vencedor de cada round, em partida de um mapa. A série guarda os seus no histórico. */
  rounds?: string;
  /** O clube começou esse mapa de CT. */
  start?: 'CT';
  lines: HltvReportLine[];
  /** Série: a tabela de cada mapa, na ordem. */
  maps?: HltvReportLine[][];
}
/** O placar de um jogo entre rivais, mapa a mapa. `id` é o endereço da partida no portal. */
export interface HltvBoard {
  id: string;
  maps: { mapId: MapId; score: [number, number]; lines: HltvReportLine[] }[];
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
  /** O caderno: o que clube pequeno fez desde as últimas curtas e sai nas próximas. */
  shorts?: HltvShort[];
  /** Placares dos outros jogos, do mais novo ao mais antigo. */
  boards?: HltvBoard[];
  nextId: number;
}

const ARTICLE_LIMIT = 60;
const REPORT_LIMIT = 12;
/** A edição da semana e as três de antes. */
const SHORTS_LIMIT = 4;
/** Umas duas semanas de circuito, ou um Major inteiro. */
const BOARD_LIMIT = 56;
/** Quantos resultados da semana o portal guarda. */
export const SHOWN_RESULTS = 24;
/** O endereço de um jogo fora de chave: a semana e o lugar dele na lista. */
export const looseId = (absWeek: number, i: number) => `rodada-${absWeek}-${i}`;
const INTERVIEW_LIMIT = 12;
const INTERVIEW_WEEKS = 2;

const BYLINES = ['Redação DRAFT5', 'Lia Sandoval', 'Tomás Brandt', 'Ivo Marchetti', 'Nora Kessler'];
const OUTLETS = ['DRAFT5', 'Dust2 Brasil', 'Mesa-redonda do CS', 'Rádio Clutch'];

type When = { season: number; week: number; /** Dia da semana, quando a carreira tem um. */ day?: number; /** Antes da carreira, a data. */ date?: string };
type Written = { headline: string; lead: string; paragraphs: string[]; /** Outras manchetes para a mesma notícia, usadas quando a primeira já está na lista. */ others?: string[] };
/** Com v, a versão do título já vem escolhida. Sem ele, sai a seguinte à última. */
type Fact = { tale: Omit<HltvTale, 'v'> & Partial<Pick<HltvTale, 'v'>> } & Partial<Pick<Written, 'lead' | 'paragraphs'>>;
type Draft = Pick<HltvArticle, 'kind' | 'weight' | 'clubIds' | 'matchId' | 'fact' | 'star' | 'trust' | 'shorts'> & (Written | Fact);

const CROWD = ['xerife_do_mid', 'pixel_perdido', 'eco_eterna', 'smoke_torta', 'nvg_enjoyer', 'tr_de_natal', 'banana_king', 'coach_de_sofa'];
const COMMENTS: Record<'BOM' | 'RUIM' | 'NEUTRO' | 'MERCADO', string[]> = {
  BOM: ['Eu avisei na página 1.', 'Agora vai. Ou não. Mas agora vai.', 'Assisti com o volume no talo, vizinho reclamou.', 'Salvem este tópico para o Major.', 'Time mais divertido do circuito.'],
  RUIM: ['Troquem o servidor, o mapa e o esporte.', 'Dói, mas a semana que vem tem mais.', 'Fui otimista e olha no que deu.', 'Faltou smoke, sobrou coragem.', 'Dormi no 3–9 e acordei no mesmo placar.'],
  NEUTRO: ['O ranking não mente. Às vezes cochila.', 'Alguém tem o link da demo?', 'Interessante. Discordo de tudo.', 'Página 1.', 'Isso muda o chaveamento inteiro.'],
  MERCADO: ['Pagaram caro, mas eu pagaria também.', 'Quem é que vai fechar o bomb agora?', 'Quero ver esse time jogando junto.', 'Janela boa é janela que dá briga.'],
};

const absOf = ({ season, week }: When) => (season - 1) * SEASON_WEEKS + week;
/** O dia, contado do começo da carreira, onde ela anda por dia. */
const dayAt = (when: When) => (when.day === undefined ? undefined : firstDayOf(absOf(when)) + when.day);
/** Semana em que a matéria chega ao leitor. */
export const editionOf = (a: HltvArticle) => absOf(a) + Number(!!a.late);

/** O público só comenta o que mexe com ele: o jogo do time da pessoa e a contratação grande. */
export const hasCrowd = (a: Pick<HltvArticle, 'matchId' | 'kind' | 'weight' | 'clubIds'>, clubId: string | null): boolean =>
  !!a.matchId || (a.kind === 'MERCADO' && a.weight >= 2) || (a.weight === 3 && !!clubId && a.clubIds.includes(clubId));

/** Manchete que a lista ainda não tem: outra versão, depois "De novo", e no fim o número da semana. */
const freshHeadline = (told: string[], options: string[], week: number): string =>
  [...options, ...options.map((h) => `De novo: ${h}`)].find((h) => !told.includes(h)) ?? `Semana ${week}: ${options[0]}`;

export function publishArticle(portal: HltvPortal, when: When, draft: Draft, mood: keyof typeof COMMENTS = 'NEUTRO'): HltvPortal {
  const id = `hltv-${portal.nextId}`;
  const rng = makeRng(hashSeed(`${id}-${'tale' in draft ? draft.tale.code : draft.headline}`));
  const first = Math.floor(rng() * CROWD.length);
  const lines = COMMENTS[draft.kind === 'MERCADO' ? 'MERCADO' : mood];
  const line = Math.floor(rng() * lines.length);
  const { kind, weight, clubIds, matchId, fact, star, trust, shorts } = draft;
  const article: HltvArticle = {
    id, season: when.season, week: when.week, ...(when.date ? { date: when.date } : when.day !== undefined && { day: when.day }), kind, weight, clubIds, ...(matchId && { matchId }), ...(fact && { fact }), ...(star && { star }), ...(trust && { trust }), ...(shorts && { shorts }),
    ...('tale' in draft ? { tale: { ...draft.tale, v: nextVersion(portal.articles, draft.tale, Math.floor(rng() * 12)) } }
      : { headline: freshHeadline(portal.articles.map(plainTitle), [draft.headline, ...(draft.others ?? [])], when.week) }),
    ...(draft.lead && { lead: draft.lead, paragraphs: draft.paragraphs }),
    ...(portal.closedWeek === absOf(when) && { late: true as const }), byline: pick(rng, BYLINES),
    // O que é de antes da carreira, e o boato que veio com ela, não tem torcida inventada.
    comments: !when.date && trust !== 'BOATO' && (weight === 3 || hasCrowd(draft, null))
      ? [0, 1].map((i) => ({ user: CROWD[(first + i * 3) % CROWD.length], text: lines[(line + i) % lines.length] })) : [],
  };
  const articles = [{ ...article, talk: talkOf(article, portal.weekRanks) }, ...portal.articles];
  // Save antigo pode trazer manchete repetida: fica a mais nova.
  const unique = articles.filter((a, i) => a.headline === undefined || articles.findIndex((b) => b.headline === a.headline) === i);
  return { ...portal, nextId: portal.nextId + 1, articles: unique.slice(0, ARTICLE_LIMIT) };
}

export const keepReport = (portal: HltvPortal, report: HltvReport): HltvPortal =>
  ({ ...portal, reports: [report, ...(portal.reports ?? []).filter((r) => r.matchId !== report.matchId)].slice(0, REPORT_LIMIT) });
export const keepBoards = (portal: HltvPortal, boards: HltvBoard[]): HltvPortal =>
  (boards.length ? { ...portal, boards: [...boards, ...(portal.boards ?? [])].slice(0, BOARD_LIMIT) } : portal);

const roundTo = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;
/** Uma linha do tamanho que cabe guardar. */
export const reportLine = (l: HltvStatLine & { nick: string }, first: boolean): HltvReportLine => [
  l.playerId, l.nick, first ? 1 : 0, l.kills ?? 0, l.assists ?? 0, l.deaths ?? 0, roundTo(l.adr, 1), Math.round(l.kast), roundTo(l.rating, 2), ...(l.hs === undefined ? [] as const : [l.hs] as const),
];
/** A série inteira: abates, assistências e mortes somados; o resto, na média dos mapas. */
export function sumReport(maps: HltvReportLine[][]): HltvReportLine[] {
  if (maps.length < 2) return maps[0] ?? [];
  const all = maps.flat();
  return [...new Set(all.map(([id]) => id))].map((id) => {
    const own = all.filter((l) => l[0] === id);
    const sum = (i: 3 | 4 | 5 | 6 | 7 | 8) => own.reduce((n, l) => n + l[i], 0);
    const kills = sum(3);
    const line: HltvReportLine = [id, own[0][1], own[0][2], kills, sum(4), sum(5), roundTo(sum(6) / own.length, 1), Math.round(sum(7) / own.length), roundTo(sum(8) / own.length, 2)];
    if (kills && own.every((l) => l[9] !== undefined)) line[9] = Math.round(own.reduce((n, l) => n + l[3] * l[9]!, 0) / kills);
    return line;
  });
}

/** O que saiu na edição da semana. Cada matéria pertence a uma edição só: lista feita com isto não repete a semana anterior. */
export const weekArticles = (articles: HltvArticle[], absWeek: number) => articles.filter((a) => editionOf(a) === absWeek);

/** Taça, vaga e vexame de sábado e de domingo. */
export const isWeekendNews = (a: HltvArticle) => a.weight === 3 && a.day !== undefined && a.day >= MATCH_DAY;

/**
 * Capa do portal: a maior notícia da edição da semana. A partida do usuário (só ela tem matchId) ganha de notícia do mesmo
 * tamanho, e o patch perde: capa é de gente. Até ele jogar de novo, o fim de semana ainda é ontem: a taça de domingo não perde
 * a capa para o rumor de segunda. Sem edição nova (save antigo, categoria parada), vale a mais forte da lista, com um ponto a
 * menos por semana que passou.
 */
export function pickCover(all: HltvArticle[], absWeek: number): HltvArticle | null {
  // As curtas nunca são a manchete.
  const articles = all.filter((a) => a.kind !== 'CURTAS');
  const pull = (a: HltvArticle) => a.weight - (absWeek - editionOf(a)) + (a.matchId ? 1.5 : a.kind === 'META' ? -1.5 : 0);
  const edition = weekArticles(articles, absWeek);
  // A que saiu com a semana já fechada é da edição de agora, e a semana dela passou.
  const weekend = edition.some((a) => a.matchId) ? [] : weekArticles(articles, absWeek - 1).filter((a) => isWeekendNews(a) && !a.late);
  const today = [...edition, ...weekend];
  return (today.length ? today : articles).reduce<HltvArticle | null>((best, a) => (!best || pull(a) > pull(best) ? a : best), null);
}

// ─── Ranking mundial ─────────────────────────────────────────────────────────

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

/** O ranking inteiro, com setas em relação à semana passada. */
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
/** As frases que existem hoje, num parágrafo. */
const paragraph = (...sentences: (string | false | null | undefined)[]): string[] => {
  const said = sentences.filter(Boolean).join(' ');
  return said ? [said] : [];
};
const winsIn = (form: FormResult[]) => form.filter((r) => r === 'V').length;
/** Do jogo mais novo ao mais antigo, como o portal desenha. O clube guarda ao contrário. */
export const streakFact = (clubId: string, form: FormResult[]): HltvFact => ({ kind: 'SEQUENCIA', clubId, form: [...form].reverse() });
const moved = (r: HltvRankingRow): HltvFact => ({ kind: 'POSICAO', clubId: r.clubId, from: r.previousRank, to: r.rank });

/** Quem levou a última edição do evento, sobre quem, e quantas levou seguidas. Recebe o id do campeonato que começa. */
export type ReigningOf = (eventId: string) => { championId: string; runnerUpId: string; times: number } | null;

/** Vira a semana do ranking e publica o que mudou de verdade. Onde a carreira anda por dia, o resto da pauta espera o dia dele. */
export function rollRankingWeek(portal: HltvPortal, when: When, clubs: RealClub[], userClubId: string | null, reigningOf?: ReigningOf): HltvPortal {
  let next: HltvPortal = { ...portal, previousRanks: portal.weekRanks, weekRanks: ranksOf(clubs) };
  const rows = buildWorldRanking(next, clubs, userClubId);
  const [leader, second] = rows;
  const old = rows.find((r) => r.previousRank === 1 && r !== leader);
  if (old && leader.move > 0) {
    const gap = leader.points - second.points;
    next = publishArticle(next, when, {
      kind: 'RANKING', weight: leader.isUser ? 3 : 2, clubIds: [leader.clubId], fact: moved(leader),
      tale: {
        code: 'LIDER', say: says(['lider'], [gap >= 2 && 'vemAtras']),
        w: { club: leader.name, rival: old.name, points: leader.points, from: leader.previousRank, ...(gap >= 2 && { second: second.name, gap }) },
      },
    }, leader.isUser ? 'BOM' : 'NEUTRO');
  }
  const mine = rows.find((r) => r.isUser);
  const crossed = mine && RANK_LINES.find((line) => line > 1 && mine.previousRank > line && mine.rank <= line);
  if (mine && (crossed || mine.move <= -BIG_FALL)) {
    const ahead = aheadOf(rows, mine);
    next = publishArticle(next, when, {
      kind: 'RANKING', weight: crossed && crossed <= 15 ? 3 : 2, clubIds: [mine.clubId], fact: moved(mine),
      tale: {
        code: crossed ? 'TOPO' : 'QUEDA', say: crossed ? says(['topo'], [ahead && 'faltam']) : says(['queda'], ['convite', ahead && 'faltam']),
        w: { club: mine.name, from: mine.previousRank, rank: mine.rank, ...(crossed ? { line: crossed, points: mine.points } : { by: -mine.move }), ...ahead },
      },
    }, crossed ? 'BOM' : 'RUIM');
  }
  const daily = when.day !== undefined;
  const small = smallClubs(clubs, userClubId);
  next = noteDown(next, rankShorts(next, rows, small, dayAt(when)));
  if (!daily) next = publishShorts(next, when, clubs, userClubId);
  const climber = daily ? null : climberNews(next, when, rows, small);
  if (climber) next = publishArticle(next, when, climber);
  const agenda = weekAgenda(next, when, rows, reigningOf);
  return agenda && !(daily && isPreview(agenda)) ? publishArticle(next, when, agenda) : next;
}

/** Quantas posições fazem a queda ou o salto da semana virar notícia. */
const BIG_FALL = 3;
const BIG_CLIMB = 3;

/** Quem mais subiu na semana, quando o salto é de notícia. Quem já ganhou uma do ranking não ganha outra pela mesma subida, e o de clube pequeno sai nas curtas. */
function climberNews(portal: HltvPortal, when: When, rows: HltvRankingRow[], small: ReadonlySet<string>): Draft | null {
  const [climber] = rows.filter((r) => !small.has(r.clubId)).sort((a, b) => b.move - a.move || a.rank - b.rank);
  if (!climber || climber.move < BIG_CLIMB || weekArticles(portal.articles, absOf(when)).some((a) => a.kind === 'RANKING' && a.clubIds[0] === climber.clubId)) return null;
  const wins = winsIn(climber.form);
  // Quem perdeu mais do que ganhou subiu por outro motivo.
  const inForm = wins * 2 > climber.form.length;
  const ahead = aheadOf(rows, climber);
  return {
    kind: 'RANKING', weight: climber.isUser ? 2 : 1, clubIds: [climber.clubId], fact: moved(climber),
    tale: {
      code: 'SALTO', say: says(['salto'], [inForm && 'saltoForma', ahead && 'faltam']),
      w: { club: climber.name, by: climber.move, from: climber.previousRank, rank: climber.rank, ...(inForm && { wins, games: climber.form.length }), ...ahead },
    },
  };
}

/** O campeonato comum que começa é assunto da véspera. Major, decisão e semana parada mandam na semana inteira. */
const isPreview = (d: Draft) => d.weight === 1 && d.fact?.kind === 'EVENTO';
const [TUESDAY, THURSDAY, FRIDAY] = [1, 3, 4];

/** A pauta que não é de segunda: na terça, quem mais subiu; na quinta, as curtas; na sexta, o campeonato que começa. Antes da primeira semana fechada não há subida. */
export function publishWeekday(portal: HltvPortal, when: When, clubs: RealClub[], userClubId: string | null, reigningOf?: ReigningOf): HltvPortal {
  if (when.day === THURSDAY) return publishShorts(portal, when, clubs, userClubId);
  if (when.day !== TUESDAY && when.day !== FRIDAY) return portal;
  const rows = buildWorldRanking(portal, clubs, userClubId);
  const draft = when.day === FRIDAY ? weekAgenda(portal, when, rows, reigningOf) : portal.closedWeek ? climberNews(portal, when, rows, smallClubs(clubs, userClubId)) : null;
  // O que é da semana inteira já saiu na segunda, e num save antigo saiu tudo nela.
  const told = (a: HltvArticle) => a.kind === draft?.kind && a.weight === draft.weight;
  return draft && !weekArticles(portal.articles, absOf(when)).some(told) ? publishArticle(portal, when, draft) : portal;
}

/** Fecha as curtas da semana e abre o caderno da próxima. O portal guarda só as últimas edições: cada uma pesa perto de 2 KB no save. */
function publishShorts(portal: HltvPortal, when: When, clubs: RealClub[], userClubId: string | null): HltvPortal {
  if (weekArticles(portal.articles, absOf(when)).some((a) => a.kind === 'CURTAS')) return portal;
  const draft = shortsOf(portal, when.week, clubs, userClubId);
  if (!draft && !portal.shorts?.length) return portal;
  const next = { ...portal, shorts: [] };
  if (!draft) return next;
  const told = publishArticle(next, when, draft);
  const old = told.articles.filter((a) => a.kind === 'CURTAS').slice(SHORTS_LIMIT);
  return { ...told, articles: told.articles.filter((a) => !old.includes(a)) };
}

/** Quem está logo acima e quantos pontos faltam para passar. Com a diferença no fim, não há o que contar. */
function aheadOf(rows: HltvRankingRow[], mine: HltvRankingRow): { above: string; aboveRank: number; gap: number } | null {
  const above = rows[rows.indexOf(mine) - 1];
  const gap = above ? above.points - mine.points + 1 : 0;
  return gap >= 2 ? { above: above.name, aboveRank: above.rank, gap } : null;
}

const opens = (t: Tournament) => !!t.format && !t.opensAt && t.majorStage !== 'LEGENDS';
/** As semanas da temporada em que o maior campeonato é uma edição deste e está começando. */
const stopsOf = ({ id }: Tournament) => SEASON_CALENDAR.filter(({ tournaments: [t] }) => seriesOf(t.id) === seriesOf(id) && opens(t)).map((w) => w.week);

/** O campeonato da semana. Sai em toda edição: com ela, a capa nunca é a da semana passada. */
function weekAgenda(portal: HltvPortal, when: When, rows: HltvRankingRow[], reigningOf?: ReigningOf): Draft | null {
  const { tournaments: [main] } = getCalendarWeek(when.week);
  const [first, second, third] = rows;
  if (!first || !third) return null;
  if (!main.format) {
    return {
      kind: 'EDITORIAL', weight: 1, clubIds: [first.clubId], headline: `Semana ${when.week} sem campeonato: os times descansam`,
      lead: `A volta é na semana ${when.week + 1}, com ${getCalendarWeek(when.week + 1).tournaments[0].name}.`,
      paragraphs: paragraph(!first.move && `${first.name} segue na ponta do ranking mundial.`),
    };
  }
  const base = { kind: 'EDITORIAL' as const, clubIds: [], fact: { kind: 'EVENTO' as const, venue: main.venue } };
  if (!opens(main)) {
    // Quem conta quem segue vivo já anunciou a decisão.
    return weekArticles(portal.articles, absOf(when)).some((a) => a.fact?.kind === 'EVENTO') ? null : {
      ...base, weight: main.kind === 'MAJOR' ? 3 : 2, headline: `${main.name} chega à semana de decisão`, lead: `São ${formatMoneyK(main.prizePoolK)} em prêmios e só um campeão.`, paragraphs: [],
    };
  }
  const teams = FORMATS[main.format].size;
  const last = reigningOf?.(main.id);
  const [champ, rival] = [last?.championId, last?.runnerUpId].map((id) => rows.find((r) => r.clubId === id));
  // Só defende a taça quem tem ranking para estar lá.
  const holder = last && champ && rival && champ.rank <= teams ? { champ: champ.name, rival: rival.name, times: last.times } : null;
  const stops = stopsOf(main);
  const stop = stops.indexOf(when.week) + 1;
  // "Stage 2" já diz a etapa no nome.
  const returns = !holder && stop > 1 && !/\d$/.test(main.name);
  return {
    ...base, weight: main.kind === 'MAJOR' ? 3 : 1,
    tale: {
      code: holder ? (holder.times > 1 ? 'ABRE_TRI' : 'ABRE_DEFESA') : returns ? 'ABRE_VOLTA' : 'ABRE',
      // O campeonato volta na mesma temporada, às vezes com o mesmo campeão: cada etapa tem o seu título.
      ...(holder && { v: stops[0] + stop }),
      say: holder ? says(['ultimaFinal'], ['abreLista', 'abreLider']) : returns ? says(['abreLider'], ['abreLista']) : says(['abre']),
      w: { event: main.name, teams, prizeK: main.prizePoolK, club: first.name, second: second.name, third: third.name, ...holder, ...(returns && { stop, stops: stops.length }) },
    },
  };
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

/** Mapas da projeção de carreira para a contagem de clutches. */
const PROJECTED_MAPS = 26;

/** Recorte da lista de jogadores: os maiores clubes, o circuito inteiro ou uma região. */
export type HltvSlice = 'TOP' | 'ALL' | RegionId;
/** Até que posição vai o recorte dos maiores. Contra times pequenos qualquer um tem número de craque. */
export const TOP_CLUBS = 30;

export interface HltvStatRow {
  playerId: string;
  nick: string;
  nationality: string;
  clubId: string | null;
  clubName: string;
  region: RegionId | null;
  /** Entra no recorte dos maiores. O clube da pessoa entra sempre. */
  top: boolean;
  maps: number;
  isUserClub: boolean;
  /** Já jogou o bastante para disputar a ponta. */
  ranked: boolean;
  /** null: sem mapa na temporada. */
  values: Record<HltvMetric, number> | null;
}
export interface HltvStatTable extends Pick<HltvLeaderboard, 'basis'> { rows: HltvStatRow[] }

/** Tamanho das listas dos melhores: sem gente bastante para uma, valem os números da carreira. */
const BOARD = 10;

/** Os cinco números de todo titular do circuito. */
export function getStatTable(portal: HltvPortal, clubs: RealClub[], userClubId: string | null, extra: HltvExtraPlayer[] = []): HltvStatTable {
  const clubBy = new Map(clubs.map((c) => [c.id, c]));
  const people = [
    ...clubs.flatMap((c) => c.players.filter((p) => p.isStarter).map((p) => ({ p, clubId: c.id as string | null, clubName: c.name, own: c.id === userClubId }))),
    ...extra.map((p) => ({ p, clubId: p.clubId, clubName: p.clubName, own: true })),
  ];
  const mapsOf = (id: string) => portal.tallies[id]?.[0] ?? 0;
  // O corte é a mediana do circuito: pelo máximo, o clube do usuário, que joga todo mapa, tirava os outros da lista.
  const played = people.map(({ p }) => mapsOf(p.id)).filter(Boolean).sort((a, b) => a - b);
  const minMaps = Math.max(3, played[Math.floor(played.length / 2)] ?? 0);
  const basis = people.filter(({ p }) => mapsOf(p.id) >= minMaps).length >= BOARD ? 'TEMPORADA' : 'CARREIRA';
  const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;
  const valuesOf = (p: (typeof people)[number]['p']): HltvStatRow['values'] => {
    const { rating, adr, kast, impact } = p.stats;
    const [maps, ...sums] = portal.tallies[p.id] ?? [0, 0, 0, 0, 0, 0];
    if (basis === 'TEMPORADA' && !maps) return null;
    const [r, a, k, i] = basis === 'TEMPORADA' ? sums.map((v) => v / maps) : [rating, adr, kast, impact];
    return { RATING: round(r, 2), ADR: round(a, 1), KAST: round(k, 1), IMPACT: round(i, 2), CLUTCHES: basis === 'TEMPORADA' ? sums[4] : round(clutchRate(p) * PROJECTED_MAPS, 0) };
  };
  return {
    basis,
    rows: people.map(({ p, clubId, clubName, own }) => {
      const club = clubId ? clubBy.get(clubId) : undefined;
      return {
        playerId: p.id, nick: p.nick, nationality: p.nationality, clubId, clubName, region: club?.region ?? null, top: own || (!!club && club.vrsRank <= TOP_CLUBS),
        maps: mapsOf(p.id), isUserClub: !!clubId && clubId === userClubId, ranked: basis === 'CARREIRA' || mapsOf(p.id) >= minMaps, values: valuesOf(p),
      };
    }),
  };
}

/** Um recorte na ordem de um número. Quem jogou pouco vem depois e sem posição. */
export function rankStats({ rows }: HltvStatTable, metric: HltvMetric, slice: HltvSlice = 'TOP'): (HltvStatRow & { rank: number | null })[] {
  const inside = rows.filter((r) => (slice === 'ALL' ? true : slice === 'TOP' ? r.top : r.region === slice));
  const value = (r: HltvStatRow) => r.values?.[metric] ?? -1;
  return inside.sort((a, b) => Number(b.ranked) - Number(a.ranked) || value(b) - value(a) || a.playerId.localeCompare(b.playerId))
    .map((r, i) => ({ ...r, rank: r.ranked ? i + 1 : null }));
}

/** Os melhores de um número entre os maiores clubes. */
export function getStatLeaders(
  portal: HltvPortal, clubs: RealClub[], metric: HltvMetric, userClubId: string | null, limit = BOARD, extra: HltvExtraPlayer[] = [],
): HltvLeaderboard {
  const table = getStatTable(portal, clubs, userClubId, extra);
  return {
    metric, basis: table.basis,
    leaders: rankStats(table, metric).filter((r) => r.ranked).slice(0, limit).map(({ playerId, nick, nationality, clubId, clubName, maps, isUserClub, rank, values }): HltvStatLeader =>
      ({ rank: rank!, playerId, nick, nationality, clubId, clubName, value: values![metric], maps, isUserClub })),
  };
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
  mvp?: { nick: string; rating: number; mine: boolean; kills: number; deaths: number; adr: number };
  clutch?: { nick: string; against: number; mine: boolean };
  ace?: { nick: string; mine: boolean };
  /** O melhor de quem venceu: é dele a foto. */
  star?: { nick: string; clubId: string | null };
  /** O que o resultado mexeu no campeonato e no ranking. */
  table?: MatchTable;
  /** Frase que estava no ar contra este adversário. Sem `by`, quem disse foi o técnico. */
  said?: { by?: string; quote: string };
  /** O jogador da carreira solo, quando o destaque foi outro. */
  athlete?: { nick: string; rating: number };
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

/** O título pelo código do fato ou, sem ele, uma das versões prontas. */
function titleFor(s: MatchStory, d: MatchDrama, rng: Rng) {
  const angle = angleOf(s, d);
  const { kind, weight } = angle;
  if ('code' in angle) return { kind, weight, tale: { code: angle.code, say: [], w: angle.w } };
  const headline = pick(rng, angle.headlines);
  return { kind, weight, headline, others: [...angle.headlines, angle.plain].filter((h) => h !== headline) };
}

function mainArticle(s: MatchStory, d: MatchDrama, rng: Rng): Draft {
  return {
    ...titleFor(s, d, rng), lead: leadOf(s), paragraphs: bodyOf(s, d),
    clubIds: [s.user.clubId, s.opponent.clubId].filter((id): id is string => !!id), matchId: s.matchId, ...(s.star && { star: s.star }),
    ...(s.user.clubId && s.opponent.clubId && { fact: {
      kind: 'PLACAR', clubIds: [s.user.clubId, s.opponent.clubId], score: [s.scoreUser, s.scoreOpponent], ranks: d.upset ? [s.user.rank, s.opponent.rank] : null,
      ...(s.trophy && { trophy: true }),
    } satisfies HltvFact }),
  };
}

/** Publica a partida: a matéria principal e, se houve, o lance e o MVP. */
export function publishMatch(portal: HltvPortal, story: MatchStory): HltvPortal {
  const drama = readMatchDrama(story);
  const rng = makeRng(hashSeed(`${story.matchId}-manchete`));
  const mood = drama.won ? 'BOM' : 'RUIM';
  const { user, opponent, mvp, ace, clutch } = story;
  const map = mapDisplayName(story.mapId);
  const base = { clubIds: [user.clubId].filter((id): id is string => !!id), matchId: story.matchId };
  const starOf = (p: { nick: string; mine: boolean }) => ({ nick: p.nick, clubId: (p.mine ? user : opponent).clubId });
  let next = portal;
  if (mvp?.mine && mvp.rating >= 1.35) {
    const [winner, loser] = drama.won ? [user, opponent] : [opponent, user];
    next = publishArticle(next, story, {
      ...base, kind: 'MVP', weight: story.major ? 2 : 1, star: starOf(mvp),
      tale: {
        code: 'MVP', say: says(['mvp'], [story.bestOf ? 'jogo' : 'jogoNoMapa']),
        w: {
          nick: mvp.nick, club: user.name, rival: opponent.name, rating: Math.round(mvp.rating * 100) / 100, kills: mvp.kills, deaths: mvp.deaths, adr: Math.round(mvp.adr * 10) / 10,
          winner: winner.name, loser: loser.name, score: scoreText(story.scoreUser, story.scoreOpponent), event: story.tournamentName, ...(!story.bestOf && { map }),
        },
      },
    }, mood);
  }
  if (ace) {
    next = publishArticle(next, story, {
      ...base, kind: 'ACE', weight: ace.mine && story.major ? 3 : 2, star: starOf(ace), headline: `ACE de ${ace.nick} na ${map}`,
      others: [`ACE de ${ace.nick} incendeia a ${map}`], lead: `Cinco abates em um round, ${theEvent('pel', story.tournamentName)}.`, paragraphs: [leadOf(story)],
    }, ace.mine ? 'BOM' : 'RUIM');
  }
  if (clutch && clutch.against >= 2) {
    next = publishArticle(next, story, {
      ...base, kind: 'CLUTCH', weight: clutch.against >= 3 ? 2 : 1, star: starOf(clutch), headline: `${clutch.nick} vence um 1v${clutch.against} contra ${(clutch.mine ? opponent : user).name}`,
      others: [`${clutch.nick} fecha um 1v${clutch.against} que ninguém fecharia`], lead: leadOf(story), paragraphs: [],
    }, clutch.mine ? 'BOM' : 'RUIM');
  }
  return publishArticle(next, story, mainArticle(story, drama, rng), mood);
}

/** Quantas zebras de clube pequeno entram nas curtas, e a partir de quantas posições de diferença. */
const SHORT_UPSETS = 4;
const SHORT_UPSET_GAP = 10;
/** Quem perde um mapa com até tantos rounds foi atropelado. */
const ROUTED = 5;

/** A rodada do circuito: a maior zebra com alguém que a capa acompanha vira matéria. As dos clubes pequenos e o placar mais largo entre eles vão para as curtas. */
export function publishCircuitRound(portal: HltvPortal, when: When, results: HltvResult[], clubs: RealClub[], userClubId: string | null = null): HltvPortal {
  const club = (id: string) => clubs.find((c) => c.id === id);
  const small = smallClubs(clubs, userClubId);
  const games = results.filter((r) => !r.mine).flatMap((r) => {
    const [w, l] = r.scoreA > r.scoreB ? [r.aId, r.bId] : [r.bId, r.aId];
    const [winner, loser] = [club(w), club(l)];
    // Ranking de antes da rodada: é dele que a zebra saiu.
    const ranks: [number, number] = [portal.weekRanks[w] ?? 0, portal.weekRanks[l] ?? 0];
    return winner && loser && ranks[0] ? [{ r, winner, loser, ranks, gap: ranks[0] - ranks[1], lost: Math.min(r.scoreA, r.scoreB) }] : [];
  }).sort((a, b) => b.gap - a.gap || a.winner.id.localeCompare(b.winner.id));
  type Game = (typeof games)[number];
  const upsets = games.filter((g) => g.gap >= UPSET_GAP);
  const wordsFor = ({ r, winner, loser, ranks, gap }: Game) => ({ club: winner.name, rival: loser.name, rank: ranks[0], rivalRank: ranks[1], gap, score: scoreText(r.scoreA, r.scoreB) });
  const shock = upsets.find(({ winner, loser }) => !small.has(winner.id) || !small.has(loser.id));
  const minor = upsets.filter((u) => u !== shock && small.has(u.winner.id) && u.gap >= SHORT_UPSET_GAP).slice(0, SHORT_UPSETS);
  // Num mapa só: em série o placar é de mapas.
  const [rout] = games.filter((g) => !minor.includes(g) && small.has(g.winner.id) && small.has(g.loser.id) && g.lost <= ROUTED && g.r.scoreA + g.r.scoreB - g.lost >= ROUNDS_TO_WIN).sort((a, b) => a.lost - b.lost);
  const at = dayAt(when);
  const noteFor = (code: 'ZEBRA' | 'LARGO', g: Game, w: TaleWords): HltvShort => ({ code, ...(at !== undefined && { at }), clubIds: [g.winner.id, g.loser.id], w });
  const next = noteDown({ ...portal, lastResults: results.slice(0, SHOWN_RESULTS), closedWeek: absOf(when) }, [
    ...minor.map((u) => noteFor('ZEBRA', u, wordsFor(u))),
    ...(rout ? [noteFor('LARGO', rout, { club: rout.winner.name, rival: rout.loser.name, rank: rout.ranks[0], score: scoreText(rout.r.scoreA, rout.r.scoreB), lost: rout.lost })] : []),
  ]);
  if (!shock) return next;
  const { r, winner, loser, ranks } = shock;
  return publishArticle(next, when, {
    kind: 'CIRCUITO', weight: 1, clubIds: [winner.id, loser.id],
    fact: { kind: 'PLACAR', clubIds: [winner.id, loser.id], score: [Math.max(r.scoreA, r.scoreB), Math.min(r.scoreA, r.scoreB)], ranks },
    tale: { code: 'ZEBRA', say: says(['zebra']), w: { ...wordsFor(shock), event: r.eventName } },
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

export interface CreatePortalInput extends When, Pick<OpeningWorld, 'debutOf'> {
  absWeek: number;
  clubs: RealClub[];
  userClubId: string | null;
  /** Clube na carreira de técnico, nick na solo. */
  protagonist: string;
}

/** Portal que já nasce com capa, ranking com setas, líderes e uma entrevista para responder. No primeiro dia, a capa é o que o mundo real deixou. */
export function createHltvPortal(input: CreatePortalInput): HltvPortal {
  const { clubs, userClubId, protagonist, debutOf } = input;
  const speaksForClub = clubs.some((c) => c.id === userClubId && c.name === protagonist);
  let portal: HltvPortal = {
    articles: [], interviews: [], fanSupport: 50, previousRanks: ranksBeforeForm(clubs), weekRanks: ranksOf(clubs), tallies: {}, lastResults: [], nextId: 1,
  };
  const rows = buildWorldRanking(portal, clubs, userClubId);
  const [first, second, third] = rows;
  const standing = (r: HltvRankingRow) => standingText(r.rank, r.points);
  const publish = (draft: Draft | null) => { if (draft) portal = publishArticle(portal, input, draft); };

  const before = input.absWeek === 1 ? openingNews({ clubs, userClubId, coached: speaksForClub, debutOf }) : [];
  for (const { date, ...draft } of before) portal = publishArticle(portal, { ...input, date }, draft);
  publish(weekAgenda(portal, input, rows));
  const mine = rows.find((r) => r.isUser);
  if (mine && mine !== first) {
    const ahead = aheadOf(rows, mine);
    publish({
      kind: 'RANKING', weight: 2, clubIds: [mine.clubId], fact: streakFact(mine.clubId, mine.form), headline: `${mine.name} abre a temporada em #${mine.rank} do mundo`,
      lead: standing(mine), paragraphs: paragraph(ahead && gapTo(ahead.gap, { name: ahead.above, rank: ahead.aboveRank })),
    });
  }
  publish({
    kind: 'RANKING', weight: before.length ? 2 : 3, clubIds: [first, second, third].map((r) => r.clubId), fact: streakFact(first.clubId, first.form),
    headline: first.points - second.points >= 2 ? `${first.name} lidera o ranking, com ${second.name} a ${first.points - second.points} pontos` : `${first.name} abre a temporada em #1 do mundo`,
    lead: standing(first),
    paragraphs: [
      `${third.name} fecha o pódio. Três Majors esperam quem chegar vivo ao fim do ano.`,
      // Na carreira de técnico o clube já tem a matéria dele.
      ...paragraph(!mine || mine.name !== protagonist ? `E uma história para acompanhar de perto: ${protagonist}.` : ''),
    ],
  });
  return openInterview(portal, { ...input, topic: speaksForClub ? 'APRESENTACAO' : 'ESTREIA', teamName: protagonist });
}

/** Temporada nova: os números individuais recomeçam. */
export const resetSeasonTallies = (portal: HltvPortal): HltvPortal => ({ ...portal, tallies: {} });
