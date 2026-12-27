// A mesa do portal: partidas, ranking, mercado, campeonatos e capa num formato só, seja qual for a carreira.
// Aqui só se lê: quem publica é hltvEngine, e número que o save não guardou fica em branco.
import { FREE_AGENTS } from '../../data/realTeams.ts';
import type { ClubTier, RealClub, RealPlayer } from '../../data/realTeams.ts';
import { getCalendarWeek, SEASON_CALENDAR, SEASON_WEEKS } from '../../data/tournaments.ts';
import type { Tournament, VenueThemeId } from '../../data/tournaments.ts';
import type { ColdCause, MoveReason } from '../career/depth/types.ts';
import { CLOSING_DAY, firstDayOf } from '../career/diary.ts';
import type { StageKey, StageKind } from '../career/formats.ts';
import type { FmRound } from '../career/types.ts';
import { editionOf, isInField, looseId, pickCover } from './hltvEngine.ts';
import type { HltvArticle, HltvFact, HltvMetric, HltvPortal, HltvRankingRow } from './hltvEngine.ts';
import type { HltvTrust } from './tale.ts';

// ─── Partidas ────────────────────────────────────────────────────────────────

export interface PortalSide {
  clubId: string;
  name: string;
  tag: string;
  /** Posição no dia do jogo. null quando ela já se perdeu. */
  rank: number | null;
}

export interface PortalMatch {
  /** Endereço da página da partida. */
  id: string;
  absWeek: number;
  /** Dia da semana, contando de 0. */
  day?: number;
  status: 'AGENDA' | 'AO_VIVO' | 'FIM';
  /** competitionId: a edição com chave, quando existe. */
  event: { name: string; tier: ClubTier; major: boolean; competitionId: string | null };
  stage: { key: StageKey; kind: StageKind; round: FmRound } | null;
  bestOf: number;
  /** O clube do usuário vem sempre primeiro. */
  sides: [PortalSide, PortalSide];
  /** Mapas da série, ou rounds quando é um mapa só. */
  score: [number, number] | null;
  won: 0 | 1 | null;
  mine: boolean;
  /** Rodada fora de chave: não tem página. */
  loose?: true;
  /** O mesmo jogo na chave, quando a partida é nossa. */
  nodeId?: string;
}

/** Quantas posições o vencedor estava atrás. 0 quando ganhou o favorito ou não se sabe. */
export const upsetGap = (m: Pick<PortalMatch, 'sides' | 'won'>): number => {
  if (m.won === null) return 0;
  const [winner, loser] = [m.sides[m.won].rank, m.sides[1 - m.won].rank];
  return winner && loser ? Math.max(0, winner - loser) : 0;
};

/** Mais perto da taça vale mais. */
const DEPTH: Partial<Record<FmRound, number>> = { F: 6, SF: 5, QF: 4, UBF: 4, LBF: 4, R16: 3, DECIDER: 3, UB2: 2, LB2: 2, R5: 2, R4: 2, ELIM: 2, WINNERS: 2 };
/** O jogo do usuário na frente, depois o peso do evento, a fase e o tamanho da surpresa. */
const worth = (m: PortalMatch) =>
  Number(m.mine) * 1000 + Number(m.event.major) * 60 + (4 - m.event.tier) * 20 + (m.stage ? DEPTH[m.stage.round] ?? 1 : 0) * 12
  + Math.min(12, upsetGap(m)) - Math.min(...m.sides.map((s) => s.rank ?? 99)) / 10;

export interface MatchGroup { event: PortalMatch['event']; matches: PortalMatch[] }

/** Junta por campeonato: o do usuário e os maiores primeiro. O que vem sai do maior jogo para o menor; o que acabou, na ordem em que chega. */
export function byEvent(matches: PortalMatch[]): MatchGroup[] {
  const groups = new Map<string, MatchGroup>();
  for (const m of matches) {
    const group = groups.get(m.event.name);
    if (group) group.matches.push(m);
    else groups.set(m.event.name, { event: m.event, matches: [m] });
  }
  const best = (g: MatchGroup) => Math.max(...g.matches.map(worth));
  return [...groups.values()].sort((a, b) => best(b) - best(a))
    .map((g) => (g.matches[0].status === 'FIM' ? g : { ...g, matches: [...g.matches].sort((a, b) => worth(b) - worth(a)) }));
}

const STAGE_ORDER: StageKey[] = ['STAGE_1', 'STAGE_2', 'STAGE_3', 'GROUPS', 'BRACKET', 'PLAYOFFS'];
const ROUND_ORDER: FmRound[] = ['R1', 'R2', 'R3', 'R4', 'R5', 'OPEN', 'WINNERS', 'ELIM', 'DECIDER', 'UB1', 'LB1', 'UB2', 'LB2', 'UBF', 'LBF', 'R16', 'QF', 'SF', 'F'];

/** Dentro de um campeonato, quem veio antes: a fase e, nela, a rodada. */
export const turnOf = (m: PortalMatch) => (m.stage ? STAGE_ORDER.indexOf(m.stage.key) * 100 + ROUND_ORDER.indexOf(m.stage.round) : -1);

/** Um campeonato aberto em fases e cada fase em rodadas, a mais nova na frente. */
export function byRound(matches: PortalMatch[]): PortalMatch[][][] {
  const stages = new Map<number, Map<number, PortalMatch[]>>();
  for (const m of matches) {
    const [stage, round] = m.stage ? [STAGE_ORDER.indexOf(m.stage.key), ROUND_ORDER.indexOf(m.stage.round)] : [-1, -1];
    const rounds = stages.get(stage) ?? new Map<number, PortalMatch[]>();
    stages.set(stage, rounds.set(round, [...(rounds.get(round) ?? []), m]));
  }
  const down = <T>(map: Map<number, T>) => [...map].sort(([a], [b]) => b - a).map(([, v]) => v);
  return down(stages).map(down);
}

/** Corta a lista para caber: ficam os jogos que mais importam. */
export function topMatches(matches: PortalMatch[], limit: number): MatchGroup[] {
  const kept = new Set([...matches].sort((a, b) => worth(b) - worth(a)).slice(0, limit));
  return byEvent(matches.filter((m) => kept.has(m)));
}

// ─── Mercado ─────────────────────────────────────────────────────────────────

export interface PortalDeal {
  id: string;
  absWeek: number;
  status: 'FECHADO' | 'RUMOR' | 'MELOU';
  kind: 'COMPRA' | 'TROCA' | 'EMPRESTIMO' | 'LIVRE';
  player: { id: string; nick: string };
  /** clubId null: estava sem clube. */
  from: { clubId: string | null; name: string };
  to: { clubId: string; name: string };
  /** 0 = sem taxa. */
  priceK: number;
  /** Do lado de quem comanda. */
  mine: 'ENTROU' | 'SAIU' | null;
  /** Quem perdeu a vaga. back: foi junto, no caminho inverso. */
  out: { id: string; nick: string; back: boolean } | null;
  reason: MoveReason | null;
  /** O quanto se sabe do que ainda não fechou. */
  trust?: HltvTrust;
  /** Por que não saiu. Negócio de save antigo não diz. */
  cold?: ColdCause;
}

/** Os negócios que a capa mostra: o nosso, os fechados mais novos e o rumor da semana. */
export const frontDeals = (deals: PortalDeal[], limit: number): PortalDeal[] =>
  deals.filter((d) => d.status !== 'MELOU').map((d) => ({ d, v: d.absWeek * 10 + (d.mine ? 25 : 0) + (d.status === 'FECHADO' ? 6 : 0) + Math.min(8, d.priceK / 100) }))
    .sort((a, b) => b.v - a.v).slice(0, limit).map(({ d }) => d);

/** Os fechados que mais custaram na temporada de agora. */
export const biggestDeals = (deals: PortalDeal[], absWeek: number, limit: number): PortalDeal[] =>
  deals.filter((d) => d.status === 'FECHADO' && d.priceK > 0 && seasonWeekOf(d.absWeek).season === seasonWeekOf(absWeek).season)
    .sort((a, b) => b.priceK - a.priceK).slice(0, limit);

// ─── Campeonatos ─────────────────────────────────────────────────────────────

export interface PortalEvent {
  id: string;
  name: string;
  tier: ClubTier;
  kind: Tournament['kind'];
  major: boolean;
  venue: VenueThemeId;
  lan: boolean;
  prizePoolK: number;
  /** Primeira e última semana da temporada. */
  weeks: [number, number];
  status: 'AGORA' | 'DEPOIS' | 'FIM';
  champion: { clubId: string; name: string } | null;
  runnerUp: { clubId: string; name: string } | null;
  /** O clube do usuário joga ou jogou. Nos que vêm, é onde o ranking de hoje o coloca. place: a colocação dele. */
  mine: boolean;
  place: [number, number] | null;
  /** Quem está dentro, do melhor ao pior no ranking. */
  field: { clubId: string; name: string; rank: number }[];
}

export interface EventNews {
  /** Por edição. */
  id: string;
  champion?: string | null;
  runnerUp?: string | null;
  place?: [number, number] | null;
  mine?: boolean;
  field?: string[];
}

/** Os campeonatos da temporada: os desta semana, os que vêm e os que acabaram com campeão conhecido. */
export function seasonEvents(input: {
  week: number; clubs: RealClub[]; idOf: (t: Tournament) => string; news: EventNews[];
  /** O clube do usuário joga um evento por semana: nos outros o nome dele não entra. */
  clubId: string | null;
  /** Edição que o usuário joga agora. */
  mineNow: string | null;
  /** Evento do calendário que o ranking de hoje daria a ele numa semana. */
  ahead: (week: number) => string | null;
}): PortalEvent[] {
  const { week, clubs, idOf, mineNow, ahead } = input;
  const byId = new Map(input.news.map((n) => [n.id, n]));
  const clubBy = new Map(clubs.map((c) => [c.id, c]));
  const named = (id?: string | null) => (id ? { clubId: id, name: clubBy.get(id)?.name ?? id } : null);
  const out = new Map<string, PortalEvent>();
  // Um clube joga um evento por semana: o da chave em que está ou, sem chave, o maior que o aceita.
  const busy = new Set(getCalendarWeek(week).tournaments.flatMap((t) => byId.get(idOf(t))?.field ?? []));
  for (const { week: at, tournaments } of SEASON_CALENDAR) {
    const expected = at > week ? ahead(at) : null;
    for (const t of at === week ? [...tournaments].sort((a, b) => a.tier - b.tier) : tournaments) {
      if (t.kind === 'PAUSA') continue;
      const id = idOf(t);
      const seen = out.get(id);
      if (seen) { seen.weeks[1] = at; continue; }
      const news = byId.get(id);
      const mine = news?.mine ?? (id === mineNow || t.id === expected);
      const own = (c: RealClub) => c.id === input.clubId;
      const inside = clubs.filter((c) => (news?.field ? news.field.includes(c.id) : own(c) ? mine : isInField(t, c) && !(at === week && busy.has(c.id)))).sort((a, b) => a.vrsRank - b.vrsRank);
      const limit = news?.field ? 32 : 16;
      const field = inside.filter((c, i) => i < limit - Number(mine && inside.findIndex(own) >= limit) || own(c));
      if (at === week) {
        // Todo mundo do porte dele está em evento maior: nesta semana ele não acontece.
        if (!mine && field.length < 4) continue;
        for (const c of field) busy.add(c.id);
      }
      out.set(id, {
        id, name: t.name, tier: t.tier, kind: t.kind, major: t.kind === 'MAJOR', venue: t.venue, lan: t.lan, prizePoolK: t.prizePoolK, weeks: [at, at], status: 'DEPOIS',
        champion: named(news?.champion), runnerUp: named(news?.runnerUp), place: news?.place ?? null, mine,
        field: field.map((c) => ({ clubId: c.id, name: c.name, rank: c.vrsRank })),
      });
    }
  }
  const rank = (e: PortalEvent) => Number(e.id === mineNow) * 100 + Number(e.major) * 10 + (4 - e.tier) * 2 + e.prizePoolK / 10_000;
  return [...out.values()].map((e): PortalEvent => ({ ...e, status: e.champion || e.weeks[1] < week ? 'FIM' : e.weeks[0] <= week ? 'AGORA' : 'DEPOIS' }))
    .sort((a, b) => (a.status === 'AGORA' && b.status === 'AGORA' ? rank(b) - rank(a) : a.weeks[0] - b.weeks[0] || rank(b) - rank(a)));
}

// ─── Mesa ────────────────────────────────────────────────────────────────────

/** Tudo que o portal mostra além das notícias, do ranking e dos números. */
export interface PortalDesk {
  absWeek: number;
  /** Os desta semana e os que já têm par marcado. */
  agenda: PortalMatch[];
  /** Mais recente primeiro. */
  results: PortalMatch[];
  deals: PortalDeal[];
  events: PortalEvent[];
}

export const absOf = ({ season, week }: { season: number; week: number }) => (season - 1) * SEASON_WEEKS + week;
/** Semana da temporada de uma semana absoluta. */
export const seasonWeekOf = (abs: number) => ({ season: Math.floor((abs - 1) / SEASON_WEEKS) + 1, week: ((abs - 1) % SEASON_WEEKS) + 1 });

/** Uma partida pelo endereço: o registro dela ou o jogo na chave. */
export const findMatch = (desk: PortalDesk, id: string): PortalMatch | null =>
  [...desk.agenda, ...desk.results].find((m) => !m.loose && (m.id === id || m.nodeId === id)) ?? null;

/** A última semana com jogo encerrado, contando a de agora. */
export const lastRound = (desk: PortalDesk): number | null => desk.results.reduce<number | null>((w, m) => Math.max(w ?? 0, m.absWeek), null);

/** O jogo do usuário que vem, ou o que está em andamento. */
export const nextOf = (desk: PortalDesk): PortalMatch | null => desk.agenda.find((m) => m.mine) ?? null;

/** Resultado do circuito fora de chave: par, placar e o nome do evento, e mais nada. */
export function looseResults(portal: HltvPortal, side: (id: string) => PortalSide, known: PortalMatch[]): PortalMatch[] {
  const at = portal.closedWeek;
  if (!at) return [];
  const { tournaments } = getCalendarWeek(at);
  const seen = new Set(known.filter((m) => m.absWeek === at).map((m) => [...m.sides.map((s) => s.clubId)].sort().join()));
  return portal.lastResults.flatMap((r, i): PortalMatch[] => {
    if (seen.has([r.aId, r.bId].sort().join())) return [];
    const t = tournaments.find((x) => x.name === r.eventName);
    return [{
      id: looseId(at, i), absWeek: at, status: 'FIM', stage: null, bestOf: 1, sides: [side(r.aId), side(r.bId)], score: [r.scoreA, r.scoreB],
      won: r.scoreA > r.scoreB ? 0 : 1, mine: false, ...(!portal.boards?.some((b) => b.id === looseId(at, i)) && { loose: true as const }),
      event: { name: r.eventName, tier: t?.tier ?? 3, major: t?.kind === 'MAJOR', competitionId: null },
    }];
  });
}

/** Posição no dia do jogo: o portal guarda a desta semana e a da anterior. */
export const rankAt = (portal: HltvPortal, now: number, abs: number, clubId: string): number | null =>
  (abs === now ? portal.weekRanks[clubId] : abs === now - 1 ? portal.previousRanks[clubId] : undefined) ?? null;

// ─── Ranking ─────────────────────────────────────────────────────────────────

export interface RankingBoard {
  top: HltvRankingRow[];
  /** O usuário com quem está em volta. Vazio quando ele já aparece no topo. */
  near: HltvRankingRow[];
  mine: HltvRankingRow | null;
  /** Quem está logo acima e quantos pontos faltam para passar. */
  next: { row: HltvRankingRow; gap: number } | null;
}

export function rankingBoard(rows: HltvRankingRow[], top = 10): RankingBoard {
  const at = rows.findIndex((r) => r.isUser);
  const mine = rows[at] ?? null;
  const from = Math.max(top, Math.min(at - 1, rows.length - 3));
  const above = rows[at - 1];
  return {
    top: rows.slice(0, top), mine, near: at < top ? [] : rows.slice(from, from + 3),
    next: mine && above ? { row: above, gap: above.points - mine.points + 1 } : null,
  };
}

// ─── O dia da notícia ────────────────────────────────────────────────────────

/** Quando a pessoa está lendo. Onde a carreira não anda por dia, o portal conta em semanas. */
export interface Today { absWeek: number; day?: number }
export type NewsAge = 'HOJE' | 'ONTEM' | 'ANTES';
const AGES: NewsAge[] = ['HOJE', 'ONTEM', 'ANTES'];

/** O dia em que saiu, contado do começo da carreira. Sem dia guardado, é da abertura da semana ou, com ela já fechada, do domingo. */
export const dayOf = (a: HltvArticle): number => firstDayOf(absOf(a)) + (a.day ?? (a.late ? CLOSING_DAY : 0));
/** Há quantos dias saiu. */
export const daysAgo = (a: HltvArticle, { absWeek, day = 0 }: Today): number => firstDayOf(absWeek) + day - dayOf(a);
/** Hoje, ontem ou antes. Sem dia: esta semana, a passada ou antes. O que é de antes da carreira nunca é de hoje. */
export function ageOf(a: HltvArticle, today: Today): NewsAge {
  const ago = a.date ? Infinity : today.day === undefined ? today.absWeek - editionOf(a) : daysAgo(a, today);
  return AGES[Math.min(Math.max(ago, 0), 2)];
}
/** A lista aberta em hoje, ontem e antes, só com o que tem notícia. */
export const byAge = (articles: HltvArticle[], today: Today): { age: NewsAge; list: HltvArticle[] }[] =>
  AGES.map((age) => ({ age, list: articles.filter((a) => ageOf(a, today) === age) })).filter((g) => g.list.length > 0);

/** A conversa cresce: metade no dia em que a notícia sai, quase toda no seguinte. */
const TALK_SHARE: Record<NewsAge, number> = { HOJE: 0.5, ONTEM: 0.8, ANTES: 1 };
/** Quantos comentários ela tem agora. null em matéria antiga, que não guardou. */
export const talkNow = (a: HltvArticle, today: Today): number | null =>
  a.talk === undefined ? null : Math.max(2, Math.round(a.talk * (today.day === undefined ? 1 : TALK_SHARE[ageOf(a, today)])));

// ─── Capa ────────────────────────────────────────────────────────────────────

export interface FrontPage {
  lead: HltvArticle | null;
  /** Com foto. */
  medium: HltvArticle[];
  /** Só o título. */
  briefs: HltvArticle[];
}

/** De quem é a história de mercado: o jogador do negócio, ou quem o clube deixou de lado. */
export const dealtIn = ({ fact }: Pick<HltvArticle, 'fact'>): string[] => (fact?.kind === 'NEGOCIO' ? [fact.playerId] : fact?.kind === 'SAIDA' ? fact.playerIds : []);
/** O mesmo assunto não sai duas vezes na capa: uma partida, um negócio, uma pessoa ou um clube no mesmo tipo de notícia. */
export const topicOf = (a: HltvArticle) => (a.matchId ? `p-${a.matchId}` : dealtIn(a).length ? `n-${dealtIn(a)[0]}` : `${a.kind}-${a.star?.nick ?? a.clubIds[0] ?? a.id}-${editionOf(a)}`);

/** Um mês sem notícia encerra a história: a próxima sobre ele é outra. */
const STORY_GAP = 4;
/** Os outros capítulos do mesmo negócio, do mais novo ao mais antigo. As curtas de uma semana seguem as da outra. */
export function chaptersOf(articles: HltvArticle[], a: HltvArticle): { after: HltvArticle[]; before: HltvArticle[] } {
  const who = dealtIn(a);
  const told = articles.filter((x) => (a.kind === 'CURTAS' ? x.kind === a.kind : dealtIn(x).some((id) => who.includes(id))));
  if (!told.length) return { after: [], before: [] };
  const at = told.indexOf(a);
  const reach = (step: 1 | -1) => {
    let i = at;
    while (told[i + step] && Math.abs(absOf(told[i]) - absOf(told[i + step])) <= STORY_GAP) i += step;
    return i;
  };
  return { after: told.slice(reach(-1), at), before: told.slice(at + 1, reach(1) + 1) };
}

/** Prévia de campeonato e semana parada: quando a semana fecha, o que elas anunciam já aconteceu. */
const isAgenda = (a: HltvArticle) => a.kind === 'EDITORIAL' && !a.matchId && !a.date && (a.weight === 1 || a.fact?.kind === 'EVENTO');

/** Mil comentários valem um quarto de ponto: entre notícias do mesmo tamanho, a foto é da mais comentada. */
const TALK_PULL = 1 / 4000;
/** Uma manchete, as médias e a lista. As médias vêm das últimas semanas, com o que é mais forte na frente e um tipo de cada vez. */
export function frontPage(all: HltvArticle[], today: Today, clubId: string | null = null, mediumCount = 3, briefCount = 8): FrontPage {
  const { absWeek } = today;
  // De uma história a capa conta o capítulo mais novo: o anterior está dentro dele. Prévia, só a desta semana.
  const articles = all.filter((a) => !chaptersOf(all, a).after.length && !(isAgenda(a) && editionOf(a) < absWeek));
  const lead = pickCover(articles, absWeek);
  const used = new Set<string>();
  const kinds = new Map<string, number>();
  // Do ranking dos outros, uma de cada tamanho, a mais nova: "assume a ponta" de duas semanas seguidas se desmente na mesma página.
  const placeOf = (a: HltvArticle) => (a.kind === 'RANKING' && !(clubId && a.clubIds[0] === clubId) ? `ranking-${a.weight}` : '');
  const take = (a: HltvArticle) => { used.add(topicOf(a)).add(placeOf(a)); kinds.set(a.kind, (kinds.get(a.kind) ?? 0) + 1); return a; };
  if (lead) take(lead);
  // Save antigo conta o jogo do usuário outra vez como surpresa da rodada.
  const twice = (a: HltvArticle) => a.kind === 'CIRCUITO' && !!clubId && a.clubIds.includes(clubId);
  const fresh = (a: HltvArticle) => a !== lead && !used.has(topicOf(a)) && !twice(a) && !(placeOf(a) && used.has(placeOf(a)));
  const pull = (a: HltvArticle) => a.weight * 1.5 - (absWeek - editionOf(a)) - (kinds.get(a.kind) ?? 0) * 1.2 + (a.talk ?? 0) * TALK_PULL;
  const medium: HltvArticle[] = [];
  while (medium.length < mediumCount) {
    // As curtas não têm foto: ficam na lista.
    const best = articles.filter((a) => fresh(a) && a.kind !== 'CURTAS').reduce<HltvArticle | null>((top, a) => (!top || pull(a) > pull(top) ? a : top), null);
    if (!best) break;
    medium.push(take(best));
  }
  // O que saiu hoje e ontem entra primeiro. Do resto, o que pesa mais em cada edição; na página, a lista segue a data.
  const turn = (a: HltvArticle) => AGES.indexOf(ageOf(a, today));
  const briefs: HltvArticle[] = [];
  for (const a of [...articles].sort((x, y) => turn(x) - turn(y) || editionOf(y) - editionOf(x) || y.weight - x.weight)) if (briefs.length < briefCount && fresh(a)) briefs.push(take(a));
  return { lead, medium, briefs: newestFirst(briefs) };
}

/** Sem data de verdade, é da temporada: vem na frente do que aconteceu antes dela. */
const IN_SEASON = '9';
/** Pelo dia, pela data do que é de antes da carreira e, no mesmo dia, pelo peso e pela conversa. */
export const newestFirst = (articles: HltvArticle[]) =>
  [...articles].sort((x, y) => dayOf(y) - dayOf(x) || (y.date ?? IN_SEASON).localeCompare(x.date ?? IN_SEASON) || y.weight - x.weight || (y.talk ?? 0) - (x.talk ?? 0));

/** O número que a capa destaca muda toda semana. */
const SPOTLIGHT: HltvMetric[] = ['RATING', 'ADR', 'IMPACT', 'KAST', 'CLUTCHES'];
export const spotlightMetric = (absWeek: number): HltvMetric => SPOTLIGHT[absWeek % SPOTLIGHT.length];

// ─── Quem aparece na notícia ─────────────────────────────────────────────────

export interface Star { nick: string; clubId: string | null }

/** O que a notícia cita: os nomes que ela guarda ou, com o texto pronto, as palavras do título. */
const wordsOf = (a: HltvArticle) => new Set(a.tale ? Object.values(a.tale.w).map(String) : a.headline?.split(/[\s:,.“”"!?()]+/));
/** A notícia fala dele. O clube tem de ser um dos da notícia: há apelido que é palavra comum, e "assume o topo" não é sobre o topo. */
export const isNamed = (a: HltvArticle, nick: string, clubId: string) => a.clubIds.includes(clubId) && wordsOf(a).has(nick);

/** O que a notícia desenha em cima do título. Matéria de save antigo tem o que a partida ou o negócio dela contam. */
export function factOf(a: HltvArticle, desk: PortalDesk): HltvFact | null {
  if (a.fact) return a.fact;
  const m = a.matchId ? findMatch(desk, a.matchId) : null;
  if (m?.score) return { kind: 'PLACAR', clubIds: [m.sides[0].clubId, m.sides[1].clubId], score: m.score, ranks: null };
  const patch = a.kind === 'META' && /\d+(\.\d+)+/.exec(a.headline ?? '')?.[0];
  if (patch) return { kind: 'PATCH', version: patch };
  if (a.kind !== 'MERCADO') return null;
  const words = wordsOf(a);
  const deal = desk.deals.find((d) => words.has(d.player.nick));
  return deal ? { kind: 'NEGOCIO', playerId: deal.player.id, from: deal.from.clubId, to: deal.to.clubId, priceK: deal.priceK, ...(deal.status === 'RUMOR' && { rumor: true }) } : null;
}

/**
 * De quem é a foto: quem a notícia diz, o jogador citado no título ou o principal de quem venceu. `used` evita a mesma cara
 * duas vezes na página, e `hasPhoto` passa a vez de quem não tem foto. null = vale o escudo.
 */
export function starOf(a: HltvArticle, clubs: RealClub[], desk: PortalDesk, used: ReadonlySet<string> = new Set(), hasPhoto: (nick: string) => boolean = () => true): Star | null {
  if (a.star && !used.has(a.star.nick)) return a.star;
  for (const club of clubs) for (const p of club.players) if (p.nick.length > 2 && isNamed(a, p.nick, club.id)) return { nick: p.nick, clubId: club.id };
  const fact = factOf(a, desk);
  const winner = fact?.kind === 'PLACAR' ? fact.clubIds[fact.score[0] > fact.score[1] ? 0 : 1] : null;
  for (const id of [winner, ...a.clubIds]) {
    const best = clubs.find((c) => c.id === id)?.players.filter((p) => p.isStarter && !used.has(p.nick) && hasPhoto(p.nick)).sort((x, y) => y.overall - x.overall)[0];
    if (best) return { nick: best.nick, clubId: id };
  }
  return null;
}

/** Um nome da notícia, para levar à página dele. O clube dela desempata o apelido; quem já saiu dele é achado onde estiver, com ou sem clube. */
export function playerOf(nick: string, clubIds: (string | null)[], clubs: RealClub[]): RealPlayer | null {
  const named = clubs.flatMap((c) => c.players.filter((p) => p.nick === nick).map((p) => ({ p, clubId: c.id })));
  return (named.find((x) => clubIds.includes(x.clubId)) ?? named[0])?.p ?? FREE_AGENTS.find((p) => p.nick === nick) ?? null;
}

/** Os apelidos que o texto de uma notícia guarda. */
export const nicksOf = ({ tale }: Pick<HltvArticle, 'tale'>): string[] => Object.entries(tale?.w ?? {}).flatMap(([k, v]) => (/^(?:nick\d?|out|heir|cover)$/.test(k) ? [String(v)] : []));
/** Quem a notícia cita, pela chave de cada um: o dono da foto, de quem é a história e os outros nomes do texto. */
export function castIn(a: HltvArticle, star: Star | null, clubs: RealClub[]): string[] {
  const photo = star && playerOf(star.nick, [star.clubId], clubs)?.id;
  return [...new Set([...(photo ? [photo] : []), ...dealtIn(a), ...nicksOf(a).flatMap((nick) => playerOf(nick, a.clubIds, clubs)?.id ?? [])])];
}
