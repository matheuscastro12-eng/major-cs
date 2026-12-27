// O que o técnico decide e o que os campeonatos da semana entregam, contado no portal. Publica e devolve o save: nenhuma regra mora aqui.
import type { BenchReason } from '../../data/marketNow.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import { MAJOR_FIELD, SEASON_CALENDAR, seriesOf } from '../../data/tournaments.ts';
import { publishArticle, publishWeekday, streakFact } from '../hltv/hltvEngine.ts';
import type { ReigningOf } from '../hltv/hltvEngine.ts';
import { scoreText, standingText } from '../hltv/newsroom.ts';
import { noteDown, smallClubs } from '../hltv/shorts.ts';
import { aboutPlayer, again, isStar, ratingOf, says, whoLine } from '../hltv/tale.ts';
import type { TaleCode, TaleWords } from '../hltv/tale.ts';
import { likelyEvent } from './balance.ts';
import { weekEvents } from './competition.ts';
import type { LeakEffect, ShelfNote } from './depth/types.ts';
import { CLOSING_DAY, firstDayOf, getDiary, MATCH_DAY } from './diary.ts';
import { championOf, finalOf, FORMATS, isAlive, loserOf, prizeShare } from './formats.ts';
import { absWeek, getUserClub, startersOf, weekOfYear } from './shared.ts';
import type { FmCareerState, FmMatchRecord, TransferNegotiation } from './types.ts';

type Publish = Parameters<typeof publishArticle>;

export const tell = (state: FmCareerState, draft: Publish[2], mood: Publish[3] = 'NEUTRO', day: number = getDiary(state).day): FmCareerState =>
  ({ ...state, hltv: publishArticle(state.hltv, { season: state.season, week: state.week, day }, draft, mood) });

/** Quem chega a cada campeonato com a taça da última edição. */
export const reigningOf = ({ honours = [] }: FmCareerState): ReigningOf => (eventId) => {
  const past = honours.filter((h) => seriesOf(h.tournamentId) === seriesOf(eventId));
  const [last] = past;
  if (!last) return null;
  const other = past.findIndex((h) => h.championId !== last.championId);
  return { championId: last.championId, runnerUpId: last.runnerUpId, times: other < 0 ? past.length : other };
};

/** A pauta fixa do dia da semana. */
export function tellWeekday(state: FmCareerState, day: number): FmCareerState {
  const hltv = publishWeekday(state.hltv, { season: state.season, week: state.week, day }, state.clubs, state.userClubId, reigningOf(state));
  return hltv === state.hltv ? state : { ...state, hltv };
}

const standing = (club: RealClub) => standingText(club.vrsRank, club.vrsPoints);

// ─── Mercado ─────────────────────────────────────────────────────────────────

interface Side { id: string; name: string }
interface Deal {
  player: RealPlayer;
  /** null: estava sem clube. */
  from: Side | null;
  to: Side;
  priceK: number;
  weight: 1 | 2 | 3;
  loan?: boolean;
  /** Quem perdeu a vaga para ele. back: foi para o outro lado no mesmo negócio. */
  out?: { nick: string; back: boolean };
  day?: number;
}

/** Vagas que o ranking de hoje pode perder até lá, para o clube do usuário ou para quem ganhou a sua num qualificatório. */
const FIELD_SLACK = 2;
/** O próximo campeonato em que o clube entra com o ranking de hoje, contado do dia da notícia. null quando nada garante a vaga. */
export function debutOf(state: FmCareerState, clubId: string, day: number): TaleWords | null {
  const club = state.clubs.find((c) => c.id === clubId);
  // Time pela metade não tem estreia marcada.
  if (club?.building) return null;
  const rank = club?.vrsRank ?? Infinity;
  const { majorInvites } = state;
  for (const { week, tournaments } of SEASON_CALENDAR) {
    if (week < state.week + Number(day >= MATCH_DAY)) continue;
    const event = clubId === state.userClubId ? likelyEvent(state, week) : tournaments.find((t) => t.tier === 1 && !!t.format && !t.opensAt && t.majorStage !== 'LEGENDS'
      && (t.kind !== 'MAJOR' ? rank <= FORMATS[t.format].size - FIELD_SLACK : majorInvites?.cycle === t.majorCycle ? majorInvites!.clubIds.includes(clubId) : rank <= MAJOR_FIELD - FIELD_SLACK));
    if (event) return { event: event.name, debut: week };
  }
  return null;
}

/** Negócio fechado, nosso ou dos outros. */
export function tellDeal(state: FmCareerState, { player, from, to, priceK, weight, loan, out, day = getDiary(state).day }: Deal): FmCareerState {
  const code: TaleCode = !from ? 'LIVRE' : loan ? 'EMPRESTIMO' : priceK ? 'TROCA' : 'TROCA_SECA';
  const debut = player.isStarter || out ? debutOf(state, to.id, day) : null;
  return tell(state, {
    kind: 'MERCADO', weight, trust: 'OFICIAL', clubIds: from ? [to.id, from.id] : [to.id], star: { nick: player.nick, clubId: to.id },
    fact: { kind: 'NEGOCIO', playerId: player.id, from: from?.id ?? null, to: to.id, priceK },
    tale: {
      code, say: says([from ? (out ? 'chegaNaVaga' : 'chega') : out ? 'livreNaVaga' : 'livre'], [whoLine(player), priceK > 0 && 'custou', out?.back && 'inverso'], [debut && 'estreia']),
      w: { ...aboutPlayer(player), to: to.name, ...(from && { from: from.name }), ...(priceK > 0 && { priceK }), ...(out && { out: out.nick }), ...debut },
    },
  }, 'NEUTRO', day);
}

/** Reforço nosso, no dia em que assina. */
export function tellSigning(state: FmCareerState, player: RealPlayer, from: Side, kind: Exclude<TransferNegotiation['kind'], 'RENOVACAO'>, offeredK: number): FmCareerState {
  const us = getUserClub(state);
  const free = kind === 'AGENTE_LIVRE';
  const best = us.players.every((p) => p.id === player.id || p.overall < player.overall);
  // De quem está livre, o valor da conversa é o salário.
  return tellDeal(state, { player, from: free ? null : from, to: us, priceK: free ? 0 : offeredK, weight: best ? 3 : 2, loan: kind === 'EMPRESTIMO' });
}

/** Venda nossa. sold é o save com o jogador já fora: comparado com o de antes, diz quem herdou a vaga. */
export function tellSale(before: FmCareerState, sold: FmCareerState, player: RealPlayer, buyer: Side, priceK: number, how: 'VENDA' | 'MULTA'): FmCareerState {
  const us = getUserClub(sold);
  const five = new Set(startersOf(getUserClub(before)).map((p) => p.id));
  const heir = startersOf(us).find((p) => !five.has(p.id));
  return tell(sold, {
    kind: 'MERCADO', weight: player.isStarter ? 3 : 2, trust: 'OFICIAL', clubIds: [us.id, buyer.id], star: { nick: player.nick, clubId: buyer.id },
    fact: { kind: 'NEGOCIO', playerId: player.id, from: us.id, to: buyer.id, priceK },
    tale: {
      code: how, say: says([heir ? 'herda' : whoLine(player)], [heir && whoLine(player), how === 'VENDA' ? 'custou' : 'multa']),
      w: { ...aboutPlayer(player), from: us.name, to: buyer.name, priceK, ...(heir && { heir: heir.nick }) },
    },
  });
}

interface Talks {
  player: RealPlayer;
  /** null: está sem clube. */
  from: Side | null;
  /** O clube já disse sim: falta o contrato dele. */
  agreed: boolean;
  /** O que oferecemos ao clube por último ou, com ele de acordo, o que ficou combinado. 0 = nada em dinheiro. */
  priceK: number;
}
interface Leak {
  /** O que a notícia provocou. */
  effect: LeakEffect;
  rival?: { name: string; priceK: number };
  /** O titular que perguntou da vaga. */
  asked?: string;
}
const LEAK_LINE = { RIVAL: 'rivalEntrou', PRECO: 'clubeEndurece', VESTIARIO: 'titularPergunta' } as const satisfies Record<LeakEffect, string>;

/** Conversa nossa contada pelo portal: quem é, de onde sai e quanto já se falou. */
const aboutTalks = (state: FmCareerState, { player, from, priceK }: Talks) => {
  const us = getUserClub(state);
  return {
    kind: 'MERCADO', clubIds: from ? [us.id, from.id] : [us.id], star: { nick: player.nick, clubId: from?.id ?? null },
    fact: { kind: 'NEGOCIO', playerId: player.id, from: from?.id ?? null, to: us.id, priceK, rumor: true },
    words: { ...aboutPlayer(player), to: us.name, ...(from && { from: from.name }), ...(priceK > 0 && { priceK }) } as TaleWords,
  } as const;
};

/** A nossa conversa saiu na imprensa: com quem, por quanto, e o que isso já mexeu. */
export function tellTalks(state: FmCareerState, { effect, rival, asked, ...talks }: Talks & Leak): FmCareerState {
  const { from, agreed, priceK } = talks;
  const { words, ...about } = aboutTalks(state, talks);
  const lead = !from ? 'motivoLIVRE' : agreed ? (priceK ? 'clubeAceitou' : 'clubeDisseSim') : priceK ? 'ultimaProposta' : 'semValor';
  return tell(state, {
    ...about, weight: 3, trust: 'APURACAO',
    tale: {
      code: !from ? 'MESA_LIVRE' : agreed ? 'MESA_JOGADOR' : 'MESA_CLUBE', say: says([lead], [effect === 'PRECO' && (!from || agreed) ? 'agenteEndurece' : LEAK_LINE[effect]], [whoLine(talks.player)]),
      w: { ...words, ...(rival && { rival: rival.name, rivalK: rival.priceK }), ...(asked && { out: asked }) },
    },
  });
}

/** A conversa que tinha saído na imprensa acabou sem assinatura. */
export function tellNoDeal(state: FmCareerState, talks: Talks): FmCareerState {
  const { from, agreed, priceK } = talks;
  const { words, ...about } = aboutTalks(state, talks);
  const lead = !from ? 'segueLivre' : priceK ? (agreed ? 'tinhaAceitado' : 'ultimaProposta') : 'segueEm';
  return tell(state, { ...about, weight: 2, trust: 'OFICIAL', tale: { code: 'SEM_ACORDO', say: says([lead], [whoLine(talks.player)]), w: words } });
}

const SHELF_CODE = {
  BANCO: ['FORA_DO_TIME', 'FORA_DO_TIME_DOIS'], A_VENDA: ['A_VENDA', 'A_VENDA_DOIS'], SAINDO: ['DESPEDIDA', 'DESPEDIDA_DOIS'],
} as const satisfies Record<BenchReason, readonly [TaleCode, TaleCode]>;
interface Shelved { club: RealClub; note: ShelfNote; players: RealPlayer[] }

/** Um anúncio por notícia. O time inteiro no banco é uma história só; fora isso, cabem dois nomes em cada uma. */
function announcements(clubs: RealClub[], shelf: Record<string, ShelfNote>): Shelved[] {
  const groups = new Map<string, Shelved>();
  for (const club of clubs) for (const player of club.players) {
    const note = shelf[player.id];
    if (!note) continue;
    const key = `${club.id}-${note.since}-${note.reason}`;
    groups.set(key, { club, note, players: [...(groups.get(key)?.players ?? []), player].sort((a, b) => b.overall - a.overall) });
  }
  return [...groups.values()].flatMap((g) => (isWholeTeam(g) ? [g] : g.players.flatMap((_, i) => (i % 2 ? [] : [{ ...g, players: g.players.slice(i, i + 2) }]))));
}
const isWholeTeam = ({ club, note, players }: Shelved) => note.reason === 'BANCO' && startersOf(club).every((p) => players.includes(p));

/**
 * Quem os clubes já tinham deixado de lado no primeiro dia da carreira: sai com a data do anúncio e o que muda para quem quer
 * contratar. O nome mais forte sai por último, que é o lugar da frente. askK: por quanto o clube começa a conversa.
 */
export function tellShelf(state: FmCareerState, shelf: Record<string, ShelfNote>, askK: (player: RealPlayer) => number): FmCareerState {
  const list = announcements(state.clubs, shelf).sort((a, b) => a.players[0].overall - b.players[0].overall || a.note.since.localeCompare(b.note.since));
  return list.reduce((s, group) => {
    const { club, note, players } = group;
    const ours = club.id === state.userClubId;
    const team = isWholeTeam(group);
    const [one, two] = team ? [...players].sort((a, b) => ratingOf(b) - ratingOf(a)) : (players as [RealPlayer, RealPlayer?]);
    // A frase para um nome, para dois ou para o time.
    const of = (single: string, both: string, all: string) => (team ? all : two ? both : single);
    const lead = note.reason === 'SAINDO' ? (ours ? of('ateOMesFechar', 'ateOMesFecharDois', '') : of('saindoMes', 'saindoMesDois', ''))
      : ours ? of('tecnicoDecide', 'tecnicoDecideDois', 'tecnicoDecideTodos') : of('aceitaConversar', 'aceitaConversarDois', 'ouveTodos');
    const asks = ours || note.reason === 'SAINDO' ? null : team ? { priceK: Math.min(...players.map(askK)) } : { priceK: askK(one), ...(two && { price2K: askK(two) }) };
    return { ...s, hltv: publishArticle(s.hltv, { season: s.season, week: s.week, date: note.since }, {
      kind: 'MERCADO', weight: ours ? 3 : isStar(players[0]) ? 2 : 1, trust: 'OFICIAL', clubIds: [club.id], star: { nick: one.nick, clubId: club.id },
      fact: { kind: 'SAIDA', playerIds: players.map((p) => p.id), clubId: club.id, to: note.reason },
      tale: {
        code: team ? 'TIME_NO_BANCO' : SHELF_CODE[note.reason][two ? 1 : 0],
        say: says([lead], [of(whoLine(one), 'notaDois', 'melhoresDois')], [note.reason === 'BANCO' && of('segueJogando', 'seguemJogando', 'seguemTodos')]),
        w: { ...(two ? { nick: one.nick, rating: ratingOf(one), nick2: two.nick, rating2: ratingOf(two) } : aboutPlayer(one)), club: club.name, ...asks },
      },
    }) };
  }, state);
}

// ─── Vestiário e cargo ───────────────────────────────────────────────────────

/** Promessa quebrada que vazou, com a frase que foi dita. */
export function tellBrokenWord(state: FmCareerState, promise: { playerNick: string; madeAbsWeek: number }, label: string, loud: boolean): FmCareerState {
  const us = getUserClub(state);
  return tell(state, {
    kind: 'ENTREVISTA', weight: 2, clubIds: [us.id], star: { nick: promise.playerNick, clubId: us.id }, headline: `${promise.playerNick} cobra a promessa do técnico`,
    lead: `“${label}”: foi o combinado na semana ${weekOfYear(promise.madeAbsWeek)}, e não aconteceu.`, paragraphs: loud ? ['O vestiário inteiro está comentando.'] : [],
  }, 'RUIM');
}

/** O prazo da diretoria: quando sai, quando vence e quando é cumprido. Os dois primeiros saem na segunda. */
export function tellDeadline(state: FmCareerState, news: 'NOVO' | 'VENCIDO' | 'CUMPRIDO' | 'DEMITIDO', deadline: { winsNeeded: number; wins: number; startedAbsWeek: number; deadlineAbsWeek: number }): FmCareerState {
  const us = getUserClub(state);
  const met = news === 'CUMPRIDO', out = news === 'DEMITIDO';
  return tell(state, {
    kind: 'EDITORIAL', weight: met ? 2 : 3, clubIds: [us.id], fact: streakFact(us.id, us.form),
    headline: met ? `Técnico de ${us.name} cumpre o prazo do conselho` : out ? `${us.name} demite o técnico` : news === 'VENCIDO' ? `Prazo vence em ${us.name}, e o patrocínio cai 10%`
      : `Diretoria de ${us.name} dá ${deadline.deadlineAbsWeek - deadline.startedAbsWeek + 1} semanas ao técnico`,
    lead: met ? `As ${deadline.winsNeeded} vitórias vieram antes do prazo.` : out ? `O conselho pediu ${deadline.winsNeeded} vitórias, e vieram ${deadline.wins}.`
      : `O conselho quer ${deadline.winsNeeded} vitórias até a semana ${weekOfYear(deadline.deadlineAbsWeek)}.`,
    paragraphs: [standing(us)],
  }, met ? 'BOM' : 'RUIM', met ? undefined : 0);
}

/** O técnico demitido assina com outro clube. */
export function tellNewJob(state: FmCareerState, old: Side): FmCareerState {
  const us = getUserClub(state);
  return tell(state, {
    kind: 'EDITORIAL', weight: 3, clubIds: [us.id, old.id], trust: 'OFICIAL', headline: `${us.name} anuncia novo técnico`, lead: `O último trabalho foi em ${old.name}.`, paragraphs: [standing(us)],
  }, 'NEUTRO', 0);
}

// ─── Sede ────────────────────────────────────────────────────────────────────

const BASE_LEAD: Record<BaseTale, string> = {
  SEDE_ANUNCIA: 'sedePrazo', SEDE_CHEGA: 'sedeCircuito', SEDE_RETORNO: 'sedePrazo', SEDE_CASA: 'sedeVolta', SEDE_VITORIA: 'sedePrimeira', SEDE_TITULO: 'sedeTaca',
};
type BaseTale = Extract<TaleCode, `SEDE_${string}`>;
/** A mudança de sede, do anúncio à primeira taça na casa nova. */
export function tellBase(state: FmCareerState, code: BaseTale, words: TaleWords): FmCareerState {
  const us = getUserClub(state);
  return tell(state, {
    kind: 'EDITORIAL', weight: code === 'SEDE_VITORIA' ? 2 : 3, clubIds: [us.id], trust: 'OFICIAL',
    tale: { code, say: says([BASE_LEAD[code]], ['posicao']), w: { club: us.name, rank: us.vrsRank, points: us.vrsPoints, ...words } },
  }, code === 'SEDE_ANUNCIA' ? 'NEUTRO' : 'BOM');
}

// ─── Sequência ───────────────────────────────────────────────────────────────

/** Os tamanhos em que a sequência vira assunto. */
const RUN_MARKS = { V: [5, 8, 12, 16], D: [3, 5, 8, 12] } as const satisfies Record<FmMatchRecord['result'], readonly number[]>;
const LONG_RUN = { V: 8, D: 5 };
/** O título de cada marca: desde quando, desde quem ou contra quem. Assim duas sequências do mesmo tamanho não saem iguais. */
const RUN_TITLE = [1, 2, 0, 2];

/** A sequência do clube, na semana em que ela passa de uma marca. Pede o último jogo da semana já no histórico. */
export function tellRun(state: FmCareerState): FmCareerState {
  const [last] = state.matchHistory;
  if (!last) return state;
  const { result } = last;
  const end = state.matchHistory.findIndex((m) => m.result !== result);
  const run = end < 0 ? state.matchHistory.length : end;
  const played = state.matchHistory.filter((m) => m.season === last.season && m.week === last.week).length;
  const at = RUN_MARKS[result].findLastIndex((mark) => run >= mark);
  if (at < 0 || run - played >= RUN_MARKS[result][at]) return state;
  const us = getUserClub(state);
  const won = result === 'V';
  // O jogo que acabou diferente. Sem nenhum na temporada, a notícia é essa.
  const before = state.matchHistory[end]?.season === last.season ? state.matchHistory[end] : null;
  return tell(state, {
    kind: 'EDITORIAL', weight: run >= LONG_RUN[result] ? 3 : 2, clubIds: [us.id], fact: streakFact(us.id, us.form),
    tale: {
      code: before ? `SEQ_${result}` : won ? 'SEM_PERDER' : 'SEM_VENCER', say: says([before && (won ? 'ultimaDerrota' : 'ultimaVitoria')], ['posicao']),
      // Na que começou nesta semana, desde quando não diz nada.
      ...(before && { v: before.week === last.week ? 0 : RUN_TITLE[at] }),
      w: { club: us.name, rival: last.opponentName, run, rank: us.vrsRank, points: us.vrsPoints, ...(before && { week: before.week, last: before.opponentName }) },
    },
  }, won ? 'BOM' : 'RUIM');
}

// ─── Campeonatos ─────────────────────────────────────────────────────────────

/** Quem ganhou os campeonatos da semana e quem chega vivo à decisão dos que continuam. Pede a rodada já fechada: é notícia de domingo. */
export function tellChampions(state: FmCareerState): FmCareerState {
  const nameOf = (id: string) => state.clubs.find((c) => c.id === id)?.name ?? id;
  const rankOf = (id: string) => state.clubs.find((c) => c.id === id)?.vrsRank ?? 0;
  const small = smallClubs(state.clubs, state.userClubId);
  return weekEvents(state).reduce((s, { edition, tournament, continues }) => {
    const mine = edition.field.some((f) => f.clubId === s.userClubId);
    const major = tournament.kind === 'MAJOR';
    const champion = edition.phase === 'CLOSED' ? championOf(edition) : null;
    if (!champion) {
      const alive = edition.field.map((f) => f.clubId).filter((id) => isAlive(edition, id)).sort((a, b) => rankOf(a) - rankOf(b));
      return !continues || !alive.length ? s : tell(s, {
        kind: 'EDITORIAL', weight: major ? 3 : 2, clubIds: [], fact: { kind: 'EVENTO', venue: tournament.venue }, headline: `${tournament.name} chega à decisão com ${alive.length} times`,
        lead: `Seguem vivos: ${alive.map(nameOf).join(', ')}.`, paragraphs: [],
      }, 'NEUTRO', CLOSING_DAY);
    }
    // O nosso título já é a matéria da final.
    if (champion === s.userClubId) return s;
    const final = finalOf(edition)!;
    const runnerUp = loserOf(final)!;
    const prizeK = tournament.prizePoolK * prizeShare([1, 1]);
    // Campeonato menor sem a gente: a taça de clube pequeno sai nas curtas.
    if (tournament.tier > 1 && !mine) {
      return !small.has(champion) ? s : { ...s, hltv: noteDown(s.hltv, [{
        code: 'TACA', at: firstDayOf(absWeek(s)) + CLOSING_DAY, clubIds: [champion, runnerUp],
        w: { club: nameOf(champion), rival: nameOf(runnerUp), rank: rankOf(champion), event: tournament.name, prizeK },
      }]) };
    }
    const score = final.score && (final.slots[0] === champion ? final.score : [final.score[1], final.score[0]] as [number, number]);
    const games = edition.nodes.filter((n) => n.winnerId && n.slots.includes(champion));
    const won = games.filter((n) => n.winnerId === champion).length;
    const theirs = (s.honours ?? []).filter((h) => h.season === s.season && h.championId === champion);
    const [titles, times] = [theirs.length, theirs.filter((h) => h.name === tournament.name).length];
    return tell(s, {
      kind: 'CIRCUITO', weight: tournament.tier === 1 ? 3 : 2, clubIds: [champion, runnerUp],
      ...(score && { fact: { kind: 'PLACAR', clubIds: [champion, runnerUp], score, ranks: null, trophy: true } }),
      tale: {
        code: times > 1 ? 'CAMPEAO_BIS' : 'CAMPEAO',
        say: says([score ? 'campeaoFinal' : 'campeaoCampanha'], [score && 'campeaoCampanha', titles > 1 && 'campeaoTitulos'], ['vrsDosDois']),
        w: {
          club: nameOf(champion), rival: nameOf(runnerUp), event: tournament.name, rank: rankOf(champion), rivalRank: rankOf(runnerUp), won, lost: games.length - won, games: games.length,
          ...(score && { score: scoreText(...score), prizeK }), ...(titles > 1 && { titles }), ...(times > 1 && again(times)),
        },
      },
    }, 'NEUTRO', CLOSING_DAY);
  }, state);
}
