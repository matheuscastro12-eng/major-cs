// As curtas da semana: uma peça só com o que acontece longe da capa. Cada fato vai para o caderno no dia dele, e na quinta o caderno vira notícia.
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import type { HltvArticle, HltvPortal, HltvRankingRow } from './hltvEngine.ts';
import { ratingOf } from './tale.ts';
import type { HltvTale, TaleWords } from './tale.ts';

/** Do que mais interessa a quem lê para o que menos interessa. É também de onde saem os nomes do título. */
const WORTH = [
  // Quem trocou de clube e quem ganhou o quê.
  'TROCA', 'LIVRE', 'TROCA_SECA', 'TACA', 'ZEBRA',
  // O que ainda pode acontecer, e quem sobrou.
  'CONVERSA', 'CONVERSA_LIVRE', 'DISPENSA', 'ESFRIOU',
  // O placar largo, o ranking e a fase.
  'LARGO', 'SOBE', 'VENCE', 'VOLTA', 'PERTO', 'CAI', 'PAROU', 'PERDE',
  // Quem vale a pena olhar.
  'JOVEM', 'NOTA', 'CLUTCHES', 'CONTRATO_MES', 'CONTRATO',
] as const;
export type ShortCode = (typeof WORTH)[number];

export interface HltvShort {
  code: ShortCode;
  /** O dia em que aconteceu, contado do começo da carreira. Não tem quem só vale observar, nem a carreira que anda por semana. */
  at?: number;
  /** De quem é a nota, ou onde está o jogador dela, e depois o outro lado. */
  clubIds: string[];
  /** A ficha que o clique abre. Sem ele, a do clube. */
  playerId?: string;
  /** A segunda frase, do catálogo das matérias. */
  plus?: 'perdeVaga' | 'inverso';
  w: TaleWords;
}

const WATCH = new Set<ShortCode>(['JOVEM', 'NOTA', 'CLUTCHES', 'CONTRATO_MES', 'CONTRATO']);
/** Não aconteceu num dia: é um nome para acompanhar. */
export const isWatch = (n: HltvShort): boolean => WATCH.has(n.code);

// ─── Quem é pequeno ──────────────────────────────────────────────────────────

/** Até esta posição, o que o clube faz tem matéria própria. */
const COVER_TOP = 40;
/** A liga da pessoa: a região dela, até tantas posições de distância. */
const LEAGUE_REACH = 25;

/** Os clubes que a capa não acompanha: fora do top 40 e fora da liga da pessoa. */
export function smallClubs(clubs: Pick<RealClub, 'id' | 'vrsRank' | 'region'>[], userClubId: string | null): ReadonlySet<string> {
  const mine = clubs.find((c) => c.id === userClubId);
  const inLeague = (c: (typeof clubs)[number]) => !!mine && c.region === mine.region && Math.abs(c.vrsRank - mine.vrsRank) <= LEAGUE_REACH;
  return new Set(clubs.filter((c) => c.vrsRank > COVER_TOP && !inLeague(c)).map((c) => c.id));
}

// ─── O caderno ───────────────────────────────────────────────────────────────

const subjectOf = (n: HltvShort) => n.playerId ?? n.clubIds[0];

/** Anota para as próximas curtas. Do mesmo jogador, ou do mesmo clube, fica só uma: a mais nova e, no mesmo dia, a primeira. */
export function noteDown(portal: HltvPortal, notes: HltvShort[]): HltvPortal {
  if (!notes.length) return portal;
  const now = new Map([...notes].reverse().map((n) => [subjectOf(n), n]));
  return { ...portal, shorts: [...(portal.shorts ?? []).filter((n) => !now.has(subjectOf(n))), ...notes.filter((n) => now.get(subjectOf(n)) === n)] };
}

/** O que as curtas ainda guardadas e o caderno já contaram: a mesma fase do mesmo clube não volta toda semana. */
const toldIn = (portal: HltvPortal) => new Set([...portal.articles.flatMap((a) => a.shorts ?? []), ...(portal.shorts ?? [])].map((n) => `${n.code}-${subjectOf(n)}`));
const dated = (at?: number) => (at === undefined ? {} : { at });

/** A partir de tantas posições numa semana, o salto e a queda de um clube pequeno são notícia. */
const BIG_MOVE = 5;
const RUN = 5;
/** Até esta distância, dá para dizer que o clube está chegando ao top 40. */
const NEAR = 10;

/** Com o ranking novo: quem saltou, quem caiu, a fase de quem só ganha, só perde ou acabou de mudar, e quem está chegando ao top 40. Quem já está no caderno não entra de novo. */
export function rankShorts(portal: HltvPortal, rows: HltvRankingRow[], small: ReadonlySet<string>, at?: number): HltvShort[] {
  const told = toldIn(portal);
  const busy = new Set((portal.shorts ?? []).flatMap((n) => n.clubIds));
  const list = rows.filter((r) => small.has(r.clubId));
  const take = (code: ShortCode, from: HltvRankingRow[], limit: number, words: (r: HltvRankingRow) => TaleWords) =>
    from.filter((r) => !busy.has(r.clubId) && !told.has(`${code}-${r.clubId}`)).slice(0, limit).map((r): HltvShort => {
      busy.add(r.clubId);
      return { code, ...dated(at), clubIds: [r.clubId], w: { club: r.name, rank: r.rank, ...words(r) } };
    });
  const formed = (last: string) => list.filter((r) => r.form.slice(-RUN).join('') === last);
  const climb = (r: HltvRankingRow) => ({ by: Math.abs(r.move), from: r.previousRank });
  const run = () => ({ run: RUN });
  const turned = () => ({ run: RUN - 1 });
  return [
    ...take('SOBE', list.filter((r) => r.move >= BIG_MOVE).sort((a, b) => b.move - a.move || a.rank - b.rank), 2, climb),
    ...take('VENCE', formed('V'.repeat(RUN)), 1, run),
    ...take('VOLTA', formed(`${'D'.repeat(RUN - 1)}V`), 1, turned),
    ...take('PERTO', list.filter((r) => r.rank > COVER_TOP + 1 && r.rank <= COVER_TOP + NEAR), 1, (r) => ({ gap: r.rank - COVER_TOP, top: COVER_TOP, points: Math.round(r.points) })),
    ...take('CAI', list.filter((r) => r.move <= -BIG_MOVE).sort((a, b) => a.move - b.move || a.rank - b.rank), 1, climb),
    ...take('PAROU', formed(`${'V'.repeat(RUN - 1)}D`), 1, turned),
    ...take('PERDE', formed('D'.repeat(RUN)), 1, run),
  ];
}

// ─── Quem vale a pena olhar ──────────────────────────────────────────────────

const YOUNG = 19;
/** Nos últimos meses de contrato, o jogador já pode ouvir proposta. */
const LAST_MONTHS = 2;
/** Com menos que isto, o rating e os clutches da temporada ainda não dizem nada. */
const MIN_MAPS = 3;
const MIN_CLUTCHES = 3;

/** Nos clubes pequenos: o rating mais alto da temporada, o de até 19 anos, quem mais decide sem ninguém do lado e o contrato que acaba. */
function watchShorts(portal: HltvPortal, clubs: RealClub[], small: ReadonlySet<string>): HltvShort[] {
  const told = toldIn(portal);
  const busy = new Set((portal.shorts ?? []).flatMap((n) => [n.playerId, ...n.clubIds]));
  const people = clubs.filter((c) => small.has(c.id)).flatMap((club) => club.players.filter((p) => p.isStarter).map((p) => {
    const [maps, sum, , , , clutches] = portal.tallies[p.id] ?? [0, 0, 0, 0, 0, 0];
    return { p, club, maps, clutches, rating: maps >= MIN_MAPS ? Math.round((sum / maps) * 100) / 100 : ratingOf(p) };
  })).sort((a, b) => b.rating - a.rating || a.p.id.localeCompare(b.p.id));
  const played = people.map((x) => x.maps).filter(Boolean).sort((a, b) => a - b);
  const enough = Math.max(MIN_MAPS, played[Math.floor(played.length / 2)] ?? 0);
  type Person = (typeof people)[number];
  const pickOne = (code: ShortCode, from: Person[], fits: (x: Person) => boolean, words: (x: Person) => TaleWords): HltvShort[] => {
    const found = from.find((x) => fits(x) && !busy.has(x.p.id) && !busy.has(x.club.id) && !told.has(`${code}-${x.p.id}`));
    if (!found) return [];
    busy.add(found.club.id);
    return [{ code, clubIds: [found.club.id], playerId: found.p.id, w: { nick: found.p.nick, club: found.club.name, ...words(found) } }];
  };
  // Idade que ninguém publicou não vira notícia.
  const isYoung = (p: RealPlayer) => p.age <= YOUNG && !p.ageGuess;
  const endsIn = (left: number) => (x: Person) => x.p.contractMonths === left;
  const cold = [...people].sort((a, b) => b.clutches - a.clutches || a.maps - b.maps || a.p.id.localeCompare(b.p.id));
  return [
    ...pickOne('NOTA', people, (x) => x.maps >= enough, ({ rating, maps }) => ({ rating, maps })),
    ...pickOne('JOVEM', people, (x) => isYoung(x.p) && x.maps >= enough, ({ p, rating, maps }) => ({ age: p.age, rating, maps })),
    ...pickOne('CLUTCHES', cold, (x) => x.clutches >= MIN_CLUTCHES, ({ clutches, maps }) => ({ count: clutches, maps })),
    ...(people.some(endsIn(1)) ? pickOne('CONTRATO_MES', people, endsIn(1), ({ rating }) => ({ rating }))
      : pickOne('CONTRATO', people, endsIn(LAST_MONTHS), ({ rating }) => ({ rating, months: LAST_MONTHS }))),
  ];
}

// ─── A peça ──────────────────────────────────────────────────────────────────

/** Palavras que os dois nomes somam no título, no máximo. */
const NAME_WORDS = 3;
const wordsIn = (name: string) => name.split(' ').length;
/** Os dois nomes do título: os que mais interessam entre os que cabem nele. */
function headliners(notes: HltvShort[]): [string, string] {
  const names = [...new Set([...notes].sort((a, b) => WORTH.indexOf(a.code) - WORTH.indexOf(b.code)).map((n) => String(n.w.nick ?? n.w.club)))];
  const one = names.find((n) => wordsIn(n) < NAME_WORDS) ?? names[0];
  const rest = names.filter((n) => n !== one);
  return [one, rest.find((n) => wordsIn(n) + wordsIn(one) <= NAME_WORDS) ?? rest[0]];
}

/** Menos que isto não é uma peça: a semana fica sem curtas. */
const MIN_SHORTS = 4;
const MAX_SHORTS = 20;

/** O caderno e os nomes para acompanhar viram a peça da semana, da nota mais nova à mais velha. null quando não há o que contar. */
export function shortsOf(portal: HltvPortal, week: number, clubs: RealClub[], userClubId: string | null):
  Pick<HltvArticle, 'kind' | 'weight' | 'clubIds' | 'shorts'> & { tale: Omit<HltvTale, 'v'> } | null {
  const worth = (n: HltvShort) => WORTH.indexOf(n.code);
  const shorts = [...(portal.shorts ?? []), ...watchShorts(portal, clubs, smallClubs(clubs, userClubId))].sort((a, b) => worth(a) - worth(b)).slice(0, MAX_SHORTS)
    .sort((a, b) => Number(isWatch(a)) - Number(isWatch(b)) || (b.at ?? 0) - (a.at ?? 0));
  if (shorts.length < MIN_SHORTS) return null;
  const [one, two] = headliners(shorts);
  return { kind: 'CURTAS', weight: 1, clubIds: [], shorts, tale: { code: 'CURTAS', say: ['curtas'], w: { week, one, two, count: shorts.length, top: COVER_TOP } } };
}

/** O que as curtas dizem de um clube ou de um jogador. */
export const shortOn = (a: Pick<HltvArticle, 'shorts'>, id: string): HltvShort | undefined => a.shorts?.find((n) => n.playerId === id || n.clubIds.includes(id));
