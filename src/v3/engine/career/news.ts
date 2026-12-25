// O que o técnico decide e o que os campeonatos da semana entregam, contado no portal. Publica e devolve o save: nenhuma regra mora aqui.
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import { formatMoneyK } from '../career.ts';
import { publishArticle, streakFact } from '../hltv/hltvEngine.ts';
import { playerFacts, scoreText, standingText, titleLines } from '../hltv/newsroom.ts';
import { weekEvents } from './competition.ts';
import { CLOSING_DAY, getDiary } from './diary.ts';
import { championOf, finalOf, isAlive, loserOf, prizeShare } from './formats.ts';
import { getUserClub, startersOf, weekOfYear } from './shared.ts';
import type { FmCareerState, FmMatchRecord, TransferNegotiation } from './types.ts';

type Publish = Parameters<typeof publishArticle>;

const tell = (state: FmCareerState, draft: Publish[2], mood: Publish[3] = 'NEUTRO', day: number = getDiary(state).day): FmCareerState =>
  ({ ...state, hltv: publishArticle(state.hltv, { season: state.season, week: state.week, day }, draft, mood) });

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

/** Negócio fechado, nosso ou dos outros. */
export function tellDeal(state: FmCareerState, { player, from, to, priceK, weight, loan, out, day }: Deal): FmCareerState {
  const move = !from ? `${player.nick} assina com ${to.name}` : loan ? `${player.nick} reforça ${to.name} por empréstimo` : `${player.nick} troca ${from.name} por ${to.name}`;
  return tell(state, {
    kind: 'MERCADO', weight, clubIds: from ? [to.id, from.id] : [to.id], star: { nick: player.nick, clubId: to.id },
    fact: { kind: 'NEGOCIO', playerId: player.id, from: from?.id ?? null, to: to.id, priceK },
    headline: priceK && !loan ? `${to.name} paga ${formatMoneyK(priceK)} por ${player.nick}` : move, others: [move],
    lead: from ? `Chega de ${from.name}${out ? ` e entra na vaga de ${out.nick}` : ''}.` : out ? `Chega livre. ${out.nick} perde a vaga.` : 'Estava livre no mercado.',
    paragraphs: [`${playerFacts(player)}${out?.back ? ` ${out.nick} faz o caminho inverso.` : ''}`],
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
    kind: 'MERCADO', weight: player.isStarter ? 3 : 2, clubIds: [us.id, buyer.id], star: { nick: player.nick, clubId: buyer.id },
    fact: { kind: 'NEGOCIO', playerId: player.id, from: us.id, to: buyer.id, priceK },
    headline: how === 'VENDA' ? `${us.name} vende ${player.nick} para ${buyer.name}` : `${buyer.name} paga a multa e leva ${player.nick}`,
    others: [`${player.nick} troca ${us.name} por ${buyer.name}`],
    lead: `${buyer.name} pagou ${formatMoneyK(priceK)} por ${player.nick}.`,
    paragraphs: [`${playerFacts(player)}${heir ? ` A vaga fica com ${heir.nick}.` : ''}`],
  });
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
export function tellDeadline(state: FmCareerState, news: 'NOVO' | 'VENCIDO' | 'CUMPRIDO', deadline: { winsNeeded: number; startedAbsWeek: number; deadlineAbsWeek: number }): FmCareerState {
  const us = getUserClub(state);
  const met = news === 'CUMPRIDO';
  return tell(state, {
    kind: 'EDITORIAL', weight: met ? 2 : 3, clubIds: [us.id], fact: streakFact(us.id, us.form),
    headline: met ? `Técnico de ${us.name} cumpre o prazo e segue no cargo` : news === 'VENCIDO' ? `Prazo vence em ${us.name}, e o patrocínio cai 10%`
      : `Diretoria de ${us.name} dá ${deadline.deadlineAbsWeek - deadline.startedAbsWeek} semanas ao técnico`,
    lead: met ? `As ${deadline.winsNeeded} vitórias vieram antes do prazo.` : `O conselho quer ${deadline.winsNeeded} vitórias até a semana ${weekOfYear(deadline.deadlineAbsWeek)}.`,
    paragraphs: [standing(us)],
  }, met ? 'BOM' : 'RUIM', met ? undefined : 0);
}

// ─── Sequência ───────────────────────────────────────────────────────────────

/** Os tamanhos em que a sequência vira assunto. */
const RUN_MARKS = { V: [5, 8, 12, 16], D: [3, 5, 8, 12] } as const satisfies Record<FmMatchRecord['result'], readonly number[]>;
const LONG_RUN = { V: 8, D: 5 };

/** A sequência do clube, na semana em que ela passa de uma marca. Pede o último jogo da semana já no histórico. */
export function tellRun(state: FmCareerState): FmCareerState {
  const [last] = state.matchHistory;
  if (!last) return state;
  const { result } = last;
  const end = state.matchHistory.findIndex((m) => m.result !== result);
  const run = end < 0 ? state.matchHistory.length : end;
  const played = state.matchHistory.filter((m) => m.season === last.season && m.week === last.week).length;
  if (!RUN_MARKS[result].some((mark) => run >= mark && run - played < mark)) return state;
  const us = getUserClub(state);
  const before = state.matchHistory[end];
  const won = result === 'V';
  return tell(state, {
    kind: 'EDITORIAL', weight: run >= LONG_RUN[result] ? 3 : 2, clubIds: [us.id], fact: streakFact(us.id, us.form), headline: `${us.name} chega a ${run} ${won ? 'vitórias' : 'derrotas'} seguidas`,
    lead: before?.season === last.season ? (won ? `A última derrota foi na semana ${before.week}, para ${before.opponentName}.` : `A última vitória foi na semana ${before.week}, contra ${before.opponentName}.`) : standing(us),
    paragraphs: before?.season === last.season ? [standing(us)] : [],
  }, won ? 'BOM' : 'RUIM');
}

// ─── Campeonatos ─────────────────────────────────────────────────────────────

/** Quem ganhou os campeonatos da semana e quem chega vivo à decisão dos que continuam. Pede a rodada já fechada: é notícia de domingo. */
export function tellChampions(state: FmCareerState): FmCareerState {
  const nameOf = (id: string) => state.clubs.find((c) => c.id === id)?.name ?? id;
  const rankOf = (id: string) => state.clubs.find((c) => c.id === id)?.vrsRank ?? 0;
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
    if (champion === s.userClubId || (tournament.tier > 1 && !mine)) return s;
    const final = finalOf(edition)!;
    const runnerUp = loserOf(final)!;
    const score = final.score && (final.slots[0] === champion ? final.score : [final.score[1], final.score[0]] as [number, number]);
    const [headline, ...others] = titleLines(nameOf(champion), nameOf(runnerUp), tournament.name);
    const games = edition.nodes.filter((n) => n.winnerId && n.slots.includes(champion));
    const won = games.filter((n) => n.winnerId === champion).length;
    const titles = (s.honours ?? []).filter((h) => h.season === s.season && h.championId === champion).length;
    return tell(s, {
      kind: 'CIRCUITO', weight: tournament.tier === 1 ? 3 : 2, clubIds: [champion, runnerUp], headline, others,
      ...(score && { fact: { kind: 'PLACAR', clubIds: [champion, runnerUp], score, ranks: null, trophy: true } }),
      lead: score ? `${nameOf(champion)} fez ${scoreText(...score)} em ${nameOf(runnerUp)} na final e leva ${formatMoneyK(tournament.prizePoolK * prizeShare([1, 1]))}.` : `A campanha fecha em ${won}–${games.length - won}.`,
      paragraphs: [[...(score ? [`A campanha fecha em ${won}–${games.length - won}.`] : []), ...(titles > 1 ? [`Já são ${titles} títulos na temporada.`] : [])].join(' ')].filter(Boolean),
    }, 'NEUTRO', CLOSING_DAY);
  }, state);
}
